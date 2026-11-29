// Peças de interface partilhadas pelas três skins.
import { imagem } from "./api.js";
import { artistaDe } from "./audio.js";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const P = {
  legendas: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 12h4M13 12h4M7 15.5h7"/>',
  som: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12"/>',
  mudo: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="m22 9-6 6M16 9l6 6"/>',
  recuar: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  avancar: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  rapido: '<path d="M12 13l4-4"/><path d="M3.5 18a9 9 0 1 1 17 0"/>',
  cheio: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  episodios: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M7 20h10"/>',
  rosto: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M9 9v1M15 9v1M12 9v4h-1M9 16c1.5 1 4.5 1 6 0"/>',
  casa: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  filme: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4M3 12h18"/>',
  tv: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="m17 2-5 5-5-5"/>',
  musica: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  marcador: '<path d="M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
  play: '<path d="M7 4v16l13-8z" fill="currentColor"/>',
  pausa: '<rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor"/><rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor"/>',
  anterior: '<path d="M19 20 9 12l10-8z" fill="currentColor"/><path d="M5 19V5"/>',
  seguinte: '<path d="m5 4 10 8-10 8z" fill="currentColor"/><path d="M19 5v14"/>',
  procurar: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  aleatorio: '<path d="M2 18h1.4a4 4 0 0 0 3.3-1.7l6.6-8.6A4 4 0 0 1 16.6 6H22"/><path d="m18 2 4 4-4 4"/><path d="M2 6h1.9a4 4 0 0 1 3.2 1.6"/><path d="M22 18h-5.4a4 4 0 0 1-3.2-1.6"/><path d="m18 14 4 4-4 4"/>',
  repetir: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
  coracao: '<path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z"/>',
  amigos: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  lista: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  onda: '<path d="M2 12h2l2-6 3 12 3-15 3 18 3-12 2 3h2"/>',
  disco: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/>',
  relogio: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  estrela: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z" fill="currentColor" stroke="none"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  seta: '<path d="m9 18 6-6-6-6"/>',
  voltar: '<path d="m15 18-6-6 6-6"/>',
  baixo: '<path d="m6 9 6 6 6-6"/>',
  fechar: '<path d="M18 6 6 18M6 6l12 12"/>',
  mais: '<path d="M12 5v14M5 12h14"/>',
  ecra: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
  definicoes: '<path d="M12.2 2h-.4a2 2 0 0 0-2 2v.2a2 2 0 0 1-1 1.7l-.4.3a2 2 0 0 1-2 0l-.2-.1a2 2 0 0 0-2.7.7l-.2.4a2 2 0 0 0 .7 2.7l.2.1a2 2 0 0 1 1 1.7v.5a2 2 0 0 1-1 1.8l-.2.1a2 2 0 0 0-.7 2.7l.2.4a2 2 0 0 0 2.7.7l.2-.1a2 2 0 0 1 2 0l.4.3a2 2 0 0 1 1 1.7v.2a2 2 0 0 0 2 2h.4a2 2 0 0 0 2-2v-.2a2 2 0 0 1 1-1.7l.4-.3a2 2 0 0 1 2 0l.2.1a2 2 0 0 0 2.7-.7l.2-.4a2 2 0 0 0-.7-2.7l-.2-.1a2 2 0 0 1-1-1.8v-.5a2 2 0 0 1 1-1.7l.2-.1a2 2 0 0 0 .7-2.7l-.2-.4a2 2 0 0 0-2.7-.7l-.2.1a2 2 0 0 1-2 0l-.4-.3a2 2 0 0 1-1-1.7V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  sair: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  pincel: '<path d="m9.06 11.9 8.07-8.06a2.85 2.85 0 1 1 4.03 4.03l-8.06 8.08"/><path d="M7.07 14.94c-1.66 0-3 1.35-3 3.02 0 1.33-2.5 1.52-2 2.02 1.08 1.1 2.49 2.02 4 2.02 2.2 0 4-1.8 4-4.04a3.01 3.01 0 0 0-3-3.02z"/>',
  disco2: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 8h.01M6 16h.01"/>',
  ok: '<path d="M20 6 9 17l-5-5"/>',
};
export const ic = (nome, t = 20) => `<svg width="${t}" height="${t}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[nome] || ""}</svg>`;

// Cor estável por nome (artista): a mesma pessoa tem sempre a mesma cor.
const PALETA = [["#E8B04B", "#2B1A0A"], ["#6FB58A", "#0D2418"], ["#D9634C", "#2A0F0A"], ["#5BA4C9", "#0A1C28"],
  ["#B9A27A", "#1E1810"], ["#B78AD9", "#1E1028"], ["#E58FB0", "#2A0F1C"], ["#9DC45B", "#16230A"]];
export function coresDe(nome = "") {
  let h = 0; for (const ch of nome) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETA[h % PALETA.length];
}

export function capaGerada(nome, t, raio = 8) {
  const [cor, fundo] = coresDe(nome);
  const ini = esc((nome || "?").trim()[0] || "?").toUpperCase();
  return `<div class="capa-g" style="width:${t};height:${t};border-radius:${raio}px;background:${fundo}">
    <svg viewBox="0 0 100 100"><circle cx="78" cy="22" r="46" fill="${cor}" opacity=".9"/><circle cx="20" cy="86" r="30" fill="${cor}" opacity=".35"/></svg>
    <span style="color:${fundo}">${ini}</span></div>`;
}

// Capa de faixa: a do álbum se houver, senão a gerada a partir do artista.
export function capaFaixa(f, t = "48px", raio = 8) {
  const src = imagem(f, "Primary", 400);
  const a = artistaDe(f), nome = a === "Sem artista" ? f.Name : a;
  // A capa gerada fica por baixo; se a imagem falhar, some e vê-se a gerada.
  return `<div class="capa-f" style="width:${t};height:${t};border-radius:${raio}px">${capaGerada(nome, "100%", raio)}${
    src ? `<img src="${src}" alt="" loading="lazy" onerror="this.remove()">` : ""}</div>`;
}

export const cartaz = (item) => {
  const src = imagem(item, "Primary", 480);
  return src ? `<img src="${src}" alt="" loading="lazy">` : capaGerada(item.Name, "100%", 8);
};

export const duracao = (ticks) => {
  const m = Math.round((ticks || 0) / 6e8); if (!m) return "";
  return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}min` : `${m} min`;
};
export const falta = (item) => {
  const tot = item.RunTimeTicks || 0, pos = item.UserData?.PlaybackPositionTicks || 0;
  return tot ? duracao(tot - pos) : "";
};
export const progresso = (item) => (item.RunTimeTicks ? (item.UserData?.PlaybackPositionTicks || 0) / item.RunTimeTicks : 0);

// Títulos com o nome do ficheiro ("Hostile.Planet.S01E01") ficam legíveis.
export const titulo = (item) => {
  const n = item?.Name || "";
  return /\.[A-Za-z0-9]/.test(n) && !/\s/.test(n) ? n.replace(/\./g, " ").replace(/\s(S\d+E\d+).*$/i, " · $1") : n;
};

export function saudacao() {
  const d = new Date(), dia = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"][d.getDay()];
  const h = d.getHours(), p = h < 6 ? "à noite" : h < 13 ? "de manhã" : h < 20 ? "à tarde" : "à noite";
  return `${dia} ${p}`;
}

export const normalizar = (s) => (s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
