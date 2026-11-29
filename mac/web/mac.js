// Peças da app de Mac dentro da app web, sem mexer nos ficheiros dela:
// Face ID desligado (no Mac entra-se pelo assistente), a sessão do servidor fica guardada na app,
// e nas Definições aparece a secção "Biblioteca neste Mac" para trocar de modo, de pastas ou de servidor.
import { faceId, sessao } from "/js/api.js";
import { ic, esc } from "/js/ui.js";

const mh = window.mediaHub;
if (mh) {
  faceId.possivel = () => false;
  const guardar = sessao.guardar.bind(sessao);
  sessao.guardar = (a) => { guardar(a); if (window.__mhModo === "servidor") mh.guardarSessao({ token: a.AccessToken, uid: a.User.Id, nome: a.User.Name }); };

  // A cor de fundo da janela segue a skin, para o arranque seguinte não piscar noutra cor.
  new MutationObserver(() => mh.guardarSkin(document.body.dataset.skin)).observe(document.body, { attributes: true, attributeFilter: ["data-skin"] });

  const curto = (p) => { const x = p.replace(/^\/Volumes\//, "").split("/").filter(Boolean); return (x.length > 3 ? "…/" : "") + x.slice(-3).join("/"); };
  const NOMES = { filmes: ["filme", "Filmes"], series: ["tv", "Séries"], musica: ["musica", "Música"] };
  function seccao() {
    const c = mh.config();
    const linhas = c.modo === "disco"
      ? Object.entries(NOMES).map(([k, [i, t]]) => `<div class="mac-linha">${ic(i, 18)}<b>${t}</b><span>${c.pastas[k]?.length ? c.pastas[k].map((p) => esc(curto(p))).join("<br>") : "Sem pasta"}</span></div>`).join("")
      : `<div class="mac-linha">${ic("casa", 18)}<b>${esc(c.servidor?.nome || "Servidor")}</b><span>${esc((c.servidor?.base || "").replace(/\/jf$/, ""))}</span></div>`;
    return `<section class="mac-bib"><h2>${ic(c.modo === "disco" ? "disco" : "casa", 18)}Biblioteca neste Mac</h2>
      <p class="ajuda">${c.modo === "disco" ? "Os filmes vêm de pastas, sem servidor. Onde paraste fica guardado neste Mac." : "Os filmes vêm do computador sempre ligado lá de casa."}</p>
      <div class="mac-modo"><span class="mac-chip">${c.modo === "disco" ? "Disco no router" : "Servidor"}</span>${linhas}</div>
      <div class="bts">${c.modo === "disco" ? `<button class="bt p" data-mac="pastas">${ic("lista", 16)}Trocar pastas</button><button class="bt s" data-mac="ler">${ic("repetir", 16)}Ler outra vez</button>` : `<button class="bt p" data-mac="servidor">${ic("casa", 16)}Trocar de servidor</button>`}
        <button class="bt s" data-mac="modo">${ic("seta", 16)}Mudar de modo</button></div><p class="ajuda mac-estado"></p></section>`;
  }
  function arrumar() {
    const defs = document.querySelector(".pagina.defs");
    if (!defs || defs.querySelector(".mac-bib")) return;
    for (const s of defs.querySelectorAll("section")) {
      const t = s.querySelector("h2")?.textContent || "";
      if (t.includes("Face ID") || (window.__mhModo === "disco" && t.includes("Conta"))) s.remove();
    }
    defs.querySelector(".cab-pag")?.insertAdjacentHTML("afterend", seccao());
  }
  new MutationObserver(arrumar).observe(document.getElementById("vista") || document.body, { childList: true, subtree: true });

  document.addEventListener("click", async (ev) => {
    const b = ev.target.closest("[data-mac]");
    if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    const a = b.dataset.mac;
    if (a === "modo") mh.abrirAssistente("");
    else if (a === "pastas") mh.abrirAssistente("pastas");
    else if (a === "servidor") mh.abrirAssistente("servidor");
    else if (a === "ler") {
      const e = document.querySelector(".mac-estado");
      e.textContent = "A ler as pastas…";
      const c = await mh.lerOutraVez();
      e.textContent = c ? `Pronto: ${c.MovieCount} filmes, ${c.SeriesCount} séries, ${c.SongCount} faixas.` : "";
      setTimeout(() => location.reload(), 800);
    }
  }, true);
}
