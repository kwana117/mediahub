// Assistente da app de Mac: escolher o modo (servidor ou disco no router), ligar e abrir a biblioteca.
// Também abre pelas Definições ("Mudar de modo", "Trocar pastas", "Trocar de servidor").
const mh = window.mediaHub;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const IC = {
  servidor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  router: '<rect x="2" y="13" width="20" height="7" rx="2"/><path d="M6 13V9M18 13V9M9 6a4 4 0 0 1 6 0M6.5 3.5a8 8 0 0 1 11 0"/><path d="M6 16.5h.01M10 16.5h.01"/>',
  filmes: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4M3 12h18"/>',
  series: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="m17 2-5 5-5-5"/>',
  musica: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  seta: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  ok: '<path d="M5 12l5 5L20 7"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  capas: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
  abrir: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
};
const ic = (n, t = 20, w = 1.75) => `<svg width="${t}" height="${t}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[n]}</svg>`;

const cfg = mh.config();
const jaTem = !!cfg.modo; // aberto pelas Definições: há sempre como voltar à biblioteca
const estado = {
  modo: cfg.modo,
  pastas: { filmes: cfg.pastas?.filmes?.[0] || "", series: cfg.pastas?.series?.[0] || "", musica: cfg.pastas?.musica?.[0] || "" },
  contagens: {}, router: "192.168.1.1", endereco: cfg.servidor?.endereco || "", nome: cfg.sessao?.nome || "",
};
// Caminho curto para caber numa linha: "Disco/Filmes" ou "…/biblioteca/Filmes".
const curto = (p) => { const x = p.replace(/^\/Volumes\//, "").split("/").filter(Boolean); return (x.length > 3 ? "…/" : p.startsWith("/Volumes/") ? "" : "/") + x.slice(-3).join("/"); };
const NOMES = { filmes: "Filmes", series: "Séries", musica: "Música" };
const pontos = (n) => `<div class="pontos">${[1, 2, 3].map((i) => `<i class="${i <= n ? "on" : ""}"></i>`).join("")}</div>`;
const etiqueta = (t, n) => `<div class="eti"><b>${t}</b>· ${n} de 3</div>`;
const sair = jaTem ? `<button class="bt s" data-a="cancelar">Cancelar</button>` : "";

const ecras = {
  pergunta() {
    return `${etiqueta(jaTem ? "Biblioteca" : "Primeiro arranque", 1)}
      <h1>Tens um computador sempre ligado em casa?</h1>
      <p class="lead">É o que decide de onde vêm os filmes. Podes mudar isto mais tarde nas Definições.</p>
      <div class="ops" role="radiogroup">
        <button class="op ${estado.modo === "servidor" ? "on" : ""}" data-a="modo" data-modo="servidor" role="radio" aria-checked="${estado.modo === "servidor"}">
          <span class="ic">${ic("servidor", 24)}</span><div><h2>Sim, tenho</h2><p>Um Mac ou PC com o Jellyfin, sempre ligado.</p></div>
          <div class="chips"><span>Servidor</span><span>Vê fora de casa</span></div></button>
        <button class="op ${estado.modo === "disco" ? "on" : ""}" data-a="modo" data-modo="disco" role="radio" aria-checked="${estado.modo === "disco"}">
          <span class="ic">${ic("router", 24)}</span><div><h2>Não, o disco está no router</h2><p>A app lê as pastas pelo Wi-Fi, sem servidor.</p></div>
          <div class="chips"><span>Sem computador ligado</span><span>Só em casa</span></div></button>
      </div>
      <div class="rod">${pontos(1)}${sair}<button class="bt p" data-a="continuar" ${estado.modo ? "" : "disabled"}>Continuar${ic("seta", 18, 2)}</button></div>`;
  },
  pastas() {
    const linha = (k) => {
      const p = estado.pastas[k], c = estado.contagens[k];
      const st = !p ? `<span class="bt s mini">Escolher pasta</span>`
        : !c ? `<span class="estado contar">A contar…</span>`
        : c.n === 0 ? `<span class="estado nada">Nada encontrado</span>`
        : `<span class="estado">${ic("ok", 16, 2.25)}${k === "series" ? `${c.series} ${c.series === 1 ? "série" : "séries"} · ${c.n} ep.` : `${c.n} ${k === "filmes" ? (c.n === 1 ? "filme" : "filmes") : c.n === 1 ? "faixa" : "faixas"}`}</span>`;
      return `<button class="pasta" data-a="pasta" data-k="${k}"><span class="ic">${ic(k)}</span>
        <span><b>${NOMES[k]}</b><small class="${p ? "" : "vazia"}">${p ? `<span class="mono">${esc(curto(p))}</span>` : k === "musica" ? "Opcional" : "Ainda por escolher"}</small></span>${st}</button>`;
    };
    const algum = Object.values(estado.pastas).some(Boolean);
    return `${etiqueta("Disco no router", 2)}
      <h1>Escolhe as pastas</h1>
      <div class="passos"><span class="n">1</span><span class="tecla">Finder</span><span class="seta">›</span><span class="tecla">Go</span><span class="seta">›</span>
        <span class="tecla">Connect to Server</span><span class="seta">›</span><span class="tecla mono">smb://${esc(estado.router)}</span>
        <span class="n dois">2</span><span class="tecla">Connect</span>
        <button class="bt s mini" data-a="router">${ic("abrir", 16)}Abrir no Finder</button></div>
      <div class="pastas">${["filmes", "series", "musica"].map(linha).join("")}</div>
      <p class="nota">${ic("info", 16)}Também serve um disco ligado ao Mac, uma pasta deste Mac ou do iCloud Drive.</p>
      <div class="rod">${pontos(2)}<button class="bt s" data-a="voltar">Voltar</button><button class="bt p" data-a="ler" ${algum ? "" : "disabled"}>Ler a biblioteca${ic("seta", 18, 2)}</button></div>`;
  },
  servidor() {
    return `${etiqueta("Servidor", 2)}
      <h1>Liga ao servidor</h1>
      <p class="lead">O endereço do computador que tem os filmes, e a tua conta nele.</p>
      <form class="campos" id="f-serv" autocomplete="on">
        <label>Endereço<input name="endereco" placeholder="nome-do-computador:8096" value="${esc(estado.endereco)}" autocomplete="url" spellcheck="false" required></label>
        <div class="achado" id="achado"></div>
        <label>Nome<input name="nome" value="${esc(estado.nome)}" autocomplete="username" spellcheck="false" required></label>
        <label>Senha<input name="senha" type="password" autocomplete="current-password"></label>
        <p class="erro" id="erro"></p>
        <button type="submit" hidden></button>
      </form>
      <div class="rod">${pontos(2)}<button class="bt s" data-a="voltar">Voltar</button><button class="bt p" data-a="entrar">Entrar${ic("seta", 18, 2)}</button></div>`;
  },
  ler() {
    const p = estado.progresso || { fase: "a ler", vistos: 0, total: 0 };
    const pronto = p.fase === "pronto", c = estado.final || {};
    const linhas = [
      estado.pastas.filmes && ["filmes", `${c.MovieCount ?? "…"} ${c.MovieCount === 1 ? "filme" : "filmes"}`],
      estado.pastas.series && ["series", `${c.SeriesCount ?? "…"} ${c.SeriesCount === 1 ? "série" : "séries"} · ${c.EpisodeCount ?? "…"} ep.`],
      estado.pastas.musica && ["musica", `${c.SongCount ?? "…"} ${c.SongCount === 1 ? "faixa" : "faixas"}`],
    ].filter(Boolean);
    const fichas = p.fichasTotal ? `<div class="pasta"><span class="ic">${ic("capas")}</span><span><b>Capas e resumos</b><small class="vazia">Da Wikipédia, continuam a chegar depois de abrires</small></span>
      <span class="estado ${p.fichas < p.fichasTotal ? "contar" : ""}">${p.fichas < p.fichasTotal ? `${p.fichas} de ${p.fichasTotal}` : `${ic("ok", 16, 2.25)}${p.fichasTotal}`}</span></div>` : "";
    return `${etiqueta("Disco no router", 3)}
      <h1>${pronto ? "A biblioteca está pronta" : "A ler a biblioteca"}</h1>
      <div class="barra"><i style="width:${pronto ? 100 : p.total ? Math.round((p.vistos / p.total) * 100) : 4}%"></i></div>
      <p class="conta">${pronto ? "Tudo lido." : p.total ? `${p.vistos} de ${p.total} ficheiros` : "A procurar ficheiros…"}${p.erro ? ` <span class="erro">${esc(p.erro)}</span>` : ""}</p>
      <div class="pastas res">${linhas.map(([k, t]) => `<div class="pasta"><span class="ic">${ic(k)}</span><span><b>${NOMES[k]}</b><small><span class="mono">${esc(curto(estado.pastas[k]))}</span></small></span>
        <span class="estado ${pronto ? "" : "contar"}">${pronto ? ic("ok", 16, 2.25) : ""}${t}</span></div>`).join("")}${fichas}</div>
      <div class="rod">${pontos(3)}<button class="bt s" data-a="voltar" ${pronto ? "" : "disabled"}>Voltar</button><button class="bt p" data-a="abrir" ${pronto ? "" : "disabled"}>Abrir a biblioteca${ic("seta", 18, 2)}</button></div>`;
  },
};

function mostrar() {
  const passo = location.hash.slice(1) || "pergunta";
  $("#ecra").innerHTML = (ecras[passo] || ecras.pergunta)();
  $("#ecra").dataset.passo = passo;
  if (passo === "servidor") ligarServidor();
}

function ligarServidor() {
  const f = $("#f-serv"), achado = $("#achado");
  const sondar = async () => {
    const e = f.endereco.value.trim();
    if (!e) { achado.className = "achado"; achado.textContent = ""; return; }
    achado.className = "achado"; achado.textContent = "A procurar…";
    const s = await mh.sondarServidor(e);
    achado.className = `achado ${s.ok ? "ok" : "mal"}`;
    achado.innerHTML = s.ok ? `${ic("ok", 16, 2.25)}${esc(s.nome)} · ${s.tipo === "hub" ? "Media Hub" : "Jellyfin"} ${esc(s.versao || "")}` : esc(s.erro);
  };
  f.endereco.addEventListener("change", sondar);
  if (f.endereco.value) sondar();
  f.addEventListener("submit", (ev) => { ev.preventDefault(); acoes.entrar(); });
  (f.endereco.value ? (f.nome.value ? f.senha : f.nome) : f.endereco).focus();
}

const contarPasta = async (k) => {
  const p = estado.pastas[k];
  if (!p) return;
  estado.contagens[k] = null;
  mostrar();
  const c = await mh.contar(k, p).catch(() => ({ n: 0 }));
  if (estado.pastas[k] === p) { estado.contagens[k] = c; if (location.hash === "#pastas") mostrar(); }
};

const acoes = {
  modo(b) { estado.modo = b.dataset.modo; mostrar(); },
  continuar() { if (estado.modo) location.hash = estado.modo === "disco" ? "pastas" : "servidor"; },
  voltar() { location.hash = location.hash === "#ler" ? "pastas" : ""; },
  cancelar() { mh.abrirBiblioteca(); },
  router() { mh.abrirRouter(estado.router); },
  async pasta(b) {
    const k = b.dataset.k;
    const p = await mh.escolherPasta(`Pasta de ${NOMES[k]}`);
    if (!p) return;
    estado.pastas[k] = p;
    contarPasta(k);
  },
  async ler() {
    location.hash = "ler";
    estado.progresso = { fase: "a ler", vistos: 0, total: 0 };
    estado.final = null;
    const pastas = Object.fromEntries(Object.entries(estado.pastas).map(([k, v]) => [k, v ? [v] : []]));
    estado.final = await mh.usarPastas(pastas);
    estado.progresso = { ...(await mh.progresso()), fase: "pronto" };
    mostrar();
  },
  async entrar() {
    const f = $("#f-serv"), erro = $("#erro"), b = $('[data-a="entrar"]');
    erro.textContent = "";
    if (!f.endereco.value.trim() || !f.nome.value.trim()) { erro.textContent = "Falta o endereço ou o nome."; return; }
    b.disabled = true; b.firstChild.textContent = "A entrar…";
    const deviceId = localStorage.mhDevice || (localStorage.mhDevice = "mh-" + crypto.randomUUID());
    const r = await mh.entrarServidor({ endereco: f.endereco.value.trim(), nome: f.nome.value.trim(), senha: f.senha.value, deviceId });
    if (!r.ok) { erro.textContent = r.erro; b.disabled = false; b.firstChild.textContent = "Entrar"; return; }
    mh.abrirBiblioteca();
  },
  abrir() { mh.abrirBiblioteca(); },
};

document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-a]");
  if (!b || b.disabled) return;
  ev.preventDefault();
  acoes[b.dataset.a]?.(b);
});
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Enter" && !ev.target.closest("input,button")) $('.rod .bt.p:not(:disabled)')?.click();
  if (ev.key === "Escape" && jaTem) mh.abrirBiblioteca();
});
mh.aoProgresso((p) => { estado.progresso = p; if (location.hash === "#ler") mostrar(); });
window.addEventListener("hashchange", mostrar);

mh.enderecoRouter().then((r) => { estado.router = r; if (location.hash === "#pastas") mostrar(); });
for (const k of Object.keys(estado.pastas)) if (estado.pastas[k]) contarPasta(k);
mostrar();
