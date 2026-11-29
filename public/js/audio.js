// Leitor de música: fila, controlos e o visual que reage ao som.
import { fluxo } from "./api.js";

const el = new Audio();
el.preload = "auto";
el.crossOrigin = "anonymous";

export const leitor = {
  fila: [], pos: -1, repetir: "nao", aleatorio: false,
  ouvintes: new Set(),
  get faixa() { return this.fila[this.pos]; },
  get tocando() { return !el.paused; },
  get tempo() { return el.currentTime || 0; },
  get duracao() { return el.duration || (this.faixa?.RunTimeTicks || 0) / 1e7; },
  avisar() { this.ouvintes.forEach((f) => f()); },
  aoMudar(f) { this.ouvintes.add(f); return () => this.ouvintes.delete(f); },

  tocarLista(faixas, inicio = 0) {
    this.fila = faixas.slice(); this.pos = inicio;
    this.carregar(); el.play().catch(() => {}); ligarAnalise();
  },
  carregar() {
    const f = this.faixa; if (!f) return;
    el.src = fluxo.audio(f.Id);
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: f.Name, artist: artistaDe(f), album: f.Album || "" });
    }
    this.avisar();
  },
  alternar() { if (!this.faixa) return; el.paused ? el.play() : el.pause(); ligarAnalise(); },
  seguinte() {
    if (!this.fila.length) return;
    if (this.aleatorio) this.pos = Math.floor(Math.random() * this.fila.length);
    else if (this.pos < this.fila.length - 1) this.pos++;
    else if (this.repetir === "todas") this.pos = 0;
    else { el.pause(); return this.avisar(); }
    this.carregar(); el.play().catch(() => {});
  },
  anterior() {
    if (el.currentTime > 3 || this.pos === 0) { el.currentTime = 0; return; }
    this.pos--; this.carregar(); el.play().catch(() => {});
  },
  // Do menu do botão direito: entra logo a seguir à faixa actual, ou no fim da fila.
  porASeguir(f) { if (!this.fila.length) return this.tocarLista([f], 0); this.fila.splice(this.pos + 1, 0, f); this.avisar(); },
  porNoFim(f) { if (!this.fila.length) return this.tocarLista([f], 0); this.fila.push(f); this.avisar(); },
  irPara(s) { if (isFinite(s)) el.currentTime = s; },
  ciclarRepetir() { this.repetir = { nao: "todas", todas: "esta", esta: "nao" }[this.repetir]; this.avisar(); },
  alternarAleatorio() { this.aleatorio = !this.aleatorio; this.avisar(); },
};

el.addEventListener("ended", () => { if (leitor.repetir === "esta") { el.currentTime = 0; el.play(); } else leitor.seguinte(); });
["play", "pause", "loadedmetadata"].forEach((e) => el.addEventListener(e, () => leitor.avisar()));
el.addEventListener("timeupdate", () => leitor.ouvintes.forEach((f) => f.tempo && f.tempo()));

if ("mediaSession" in navigator) {
  navigator.mediaSession.setActionHandler("play", () => el.play());
  navigator.mediaSession.setActionHandler("pause", () => el.pause());
  navigator.mediaSession.setActionHandler("nexttrack", () => leitor.seguinte());
  navigator.mediaSession.setActionHandler("previoustrack", () => leitor.anterior());
}

export const artistaDe = (f) => f?.AlbumArtist || f?.Artists?.[0] || adivinharArtista(f?.Name) || "Sem artista";
function adivinharArtista(nome = "") {
  const m = nome.match(/^\d*\.?\s*([^-–]+?)\s*[-–]\s+/);
  return m && m[1].length < 40 ? m[1].trim() : "";
}

// Análise do som (WebAudio). Liga-se no primeiro toque, porque o browser só deixa depois de um gesto.
let ctx, analisador, dados;
function ligarAnalise() {
  if (ctx) { ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    const src = ctx.createMediaElementSource(el);
    analisador = ctx.createAnalyser(); analisador.fftSize = 256; analisador.smoothingTimeConstant = 0.82;
    src.connect(analisador); analisador.connect(ctx.destination);
    dados = new Uint8Array(analisador.frequencyBinCount);
  } catch { ctx = null; }
}

// Valores entre 0 e 1 por barra. Sem som a tocar, uma respiração lenta para o visual não morrer.
export function niveis(n) {
  const out = new Array(n);
  if (analisador && !el.paused) {
    analisador.getByteFrequencyData(dados);
    const usar = Math.floor(dados.length * 0.7);
    for (let i = 0; i < n; i++) {
      const a = Math.floor((i / n) * usar), b = Math.max(a + 1, Math.floor(((i + 1) / n) * usar));
      let s = 0; for (let k = a; k < b; k++) s += dados[k];
      out[i] = Math.min(1, (s / (b - a) / 255) * 1.25);
    }
  } else {
    const t = performance.now() / 1400;
    for (let i = 0; i < n; i++) out[i] = 0.12 + 0.1 * Math.abs(Math.sin(i * 0.5 + t)) * (el.paused ? 0.6 : 1);
  }
  return out;
}

// Desenha o visual num canvas. modo: barras | espelho | liquido
export function visual(canvas, { modo = "barras", cor = "#F2A93B", corFundo = "rgba(255,255,255,.18)" } = {}) {
  const c = canvas.getContext("2d");
  let vivo = true;
  function quadro() {
    if (!vivo || !canvas.isConnected) return;
    const dpr = window.devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== w * dpr) { canvas.width = w * dpr; canvas.height = h * dpr; }
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
    const prog = leitor.duracao ? leitor.tempo / leitor.duracao : 0;
    if (modo === "liquido") {
      const v = niveis(32), med = v.reduce((a, b) => a + b, 0) / v.length, cx = w / 2, cy = h / 2, base = Math.min(w, h) / 2;
      const t = performance.now() / 1000;
      for (let k = 0; k < 5; k++) {
        const r = base * (0.62 + k * 0.075);
        c.beginPath();
        for (let a = 0; a <= 360; a += 3) {
          const rad = (a * Math.PI) / 180, i = Math.floor((a / 360) * 31);
          const w2 = r * (1 + (0.03 + v[i] * 0.09) * Math.sin(rad * (4 + k) + t * (0.6 + k * 0.2)) + med * 0.04);
          const x = cx + w2 * Math.cos(rad), y = cy + w2 * Math.sin(rad);
          a ? c.lineTo(x, y) : c.moveTo(x, y);
        }
        c.closePath(); c.strokeStyle = cor; c.globalAlpha = 0.85 - k * 0.15; c.lineWidth = 2.2 - k * 0.3; c.stroke();
      }
      c.globalAlpha = 1;
    } else {
      const n = Math.max(24, Math.floor(w / 7)), v = niveis(n), gap = 3, bw = (w - gap * (n - 1)) / n;
      for (let i = 0; i < n; i++) {
        const tocado = i / n <= prog;
        c.fillStyle = tocado ? cor : corFundo;
        const bh = Math.max(3, v[i] * h * (modo === "espelho" ? 1 : 0.95));
        const x = i * (bw + gap), y = modo === "espelho" ? (h - bh) / 2 : h - bh;
        c.beginPath(); c.roundRect ? c.roundRect(x, y, bw, bh, 1.5) : c.rect(x, y, bw, bh); c.fill();
      }
    }
    requestAnimationFrame(quadro);
  }
  requestAnimationFrame(quadro);
  return () => { vivo = false; };
}

export const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
