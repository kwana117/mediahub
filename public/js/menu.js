// Menu do botão direito (e do toque longo no telemóvel), partilhado pela app e pelo leitor de vídeo.
import { ic, esc } from "./ui.js";

let aberto = null;

// itens: [{ rotulo, icone, fazer, on, perigo }] ou "-" para uma linha a separar. titulo é opcional.
export function abrirMenu(x, y, itens, { titulo, dentro = document.body } = {}) {
  fecharMenu();
  const m = document.createElement("div");
  m.className = "mc"; m.setAttribute("role", "menu");
  m.innerHTML = (titulo ? `<div class="mc-tit">${esc(titulo)}</div>` : "") + itens.map((it, i) => it === "-" ? `<hr>`
    : `<button role="menuitem" data-i="${i}" class="${it.on ? "on" : ""} ${it.perigo ? "perigo" : ""}">${ic(it.icone || "ok", 18)}<span>${esc(it.rotulo)}</span>${it.nota ? `<em>${esc(it.nota)}</em>` : ""}</button>`).join("");
  dentro.append(m);
  const r = m.getBoundingClientRect(), W = innerWidth, H = innerHeight;
  m.style.left = `${Math.max(8, Math.min(x, W - r.width - 8))}px`;
  m.style.top = `${Math.max(8, y + r.height > H - 8 ? y - r.height : y)}px`;
  m.addEventListener("click", (ev) => {
    const b = ev.target.closest("button[data-i]"); if (!b) return;
    ev.stopPropagation(); const it = itens[b.dataset.i]; fecharMenu(); it.fazer?.();
  });
  m.addEventListener("contextmenu", (ev) => ev.preventDefault());
  const bts = [...m.querySelectorAll("button")];
  m.addEventListener("keydown", (ev) => {
    const i = bts.indexOf(document.activeElement);
    if (ev.key === "ArrowDown") { ev.preventDefault(); bts[(i + 1) % bts.length].focus(); }
    else if (ev.key === "ArrowUp") { ev.preventDefault(); bts[(i - 1 + bts.length) % bts.length].focus(); }
  });
  aberto = m;
  requestAnimationFrame(() => bts[0]?.focus({ preventScroll: true }));
  return m;
}

export function fecharMenu() { aberto?.remove(); aberto = null; }

// Clicar fora fecha o menu e só isso: esse clique não abre nem pausa nada por baixo.
let engolirClique = false;
addEventListener("pointerdown", (ev) => { if (aberto && !aberto.contains(ev.target)) { fecharMenu(); engolirClique = ev.button === 0; } }, true);
addEventListener("click", (ev) => { if (engolirClique) { engolirClique = false; ev.stopPropagation(); ev.preventDefault(); } }, true);
addEventListener("keydown", (ev) => { if (aberto && ev.key === "Escape") { ev.stopPropagation(); ev.preventDefault(); fecharMenu(); } }, true);
addEventListener("blur", fecharMenu);
addEventListener("resize", fecharMenu);
addEventListener("scroll", fecharMenu, true);

// Aviso curto no fundo do ecrã depois de uma acção do menu.
export function avisar(texto) {
  let a = document.querySelector(".mc-aviso");
  if (!a) { a = document.createElement("div"); a.className = "mc-aviso"; a.setAttribute("role", "status"); document.body.append(a); }
  a.textContent = texto; a.classList.add("on");
  clearTimeout(avisar.t); avisar.t = setTimeout(() => a.classList.remove("on"), 2200);
}

// No telemóvel não há botão direito: segurar o dedo meio segundo abre o mesmo menu.
export function toqueLongo(seletor, abrir) {
  let t = null, x0 = 0, y0 = 0, alvo = null, engolir = false;
  addEventListener("pointerdown", (ev) => {
    if (ev.pointerType !== "touch") return;
    alvo = ev.target.closest(seletor); if (!alvo) return;
    x0 = ev.clientX; y0 = ev.clientY;
    t = setTimeout(() => { engolir = true; navigator.vibrate?.(10); abrir(alvo, x0, y0); }, 520);
  }, true);
  const parar = () => { clearTimeout(t); t = null; };
  addEventListener("pointermove", (ev) => { if (t && Math.hypot(ev.clientX - x0, ev.clientY - y0) > 10) parar(); }, true);
  addEventListener("pointerup", parar, true);
  addEventListener("pointercancel", parar, true);
  // O toque que abriu o menu não pode também abrir o filme.
  addEventListener("click", (ev) => { if (engolir) { engolir = false; ev.stopPropagation(); ev.preventDefault(); } }, true);
}
