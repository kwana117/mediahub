// Leitor de vídeo próprio. Um só motor com três estilos (cinema, vidro, sala), escolhidos nas Definições.
// Safari e iPhone recebem HLS e saltam dentro do ficheiro; os outros recebem mp4 convertido no momento,
// e cada salto pede um mp4 novo a partir desse ponto ("desvio" = segundos do filme onde o mp4 começa).
import { biblioteca, fluxo, reproducao, ticks, imagem, novoId } from "./api.js";
import { abrirMenu } from "./menu.js";
import { tipoMse, criarFluxoContinuo } from "./fluxo-continuo.js";
import { ic, esc, titulo } from "./ui.js";

export const ESTILOS = {
  cinema: { nome: "Cinema", descricao: "O filme ocupa tudo, controlos que desaparecem, miniatura ao passar na barra." },
  vidro: { nome: "Vidro", descricao: "Cápsula de vidro ao centro; em pausa aparece a ficha do filme." },
  sala: { nome: "Sala de casa", descricao: "Com o verde do hub e os episódios sempre ao lado." },
};

const fmt = (s) => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`;
};
const falta = (s) => { const m = Math.round(s / 60); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`; };
const LINGUA = { por: "Português", pt: "Português", eng: "Inglês", en: "Inglês", spa: "Espanhol", fre: "Francês", fra: "Francês",
  ita: "Italiano", jpn: "Japonês", ger: "Alemão", deu: "Alemão", dan: "Dinamarquês", nor: "Norueguês", swe: "Sueco" };
const nomeFaixa = (s) => LINGUA[s.Language] || s.Language?.toUpperCase() || s.Title || `Faixa ${s.Index}`;

function lerVtt(txt) {
  const t = (x) => { const p = x.trim().split(":").map(Number); return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1]; };
  const cues = [];
  for (const bloco of txt.replace(/\r/g, "").split("\n\n")) {
    const l = bloco.split("\n"), i = l.findIndex((x) => x.includes("-->"));
    if (i < 0) continue;
    const [a, b] = l[i].split("-->");
    // Texto escapado; só se repõem itálico, negrito e sublinhado.
    const html = esc(l.slice(i + 1).join("\n")).replace(/&lt;(\/?)([biu])&gt;/g, "<$1$2>").replace(/&lt;[^&]*?&gt;/g, "").replace(/\n/g, "<br>");
    cues.push({ i: t(a), f: t(b.trim().split(" ")[0]), html });
  }
  return cues;
}

export async function abrirVideo(id, { doInicio = false, estilo = "cinema", aoFechar } = {}) {
  const item = await biblioteca.item(id);
  const fonte = item.MediaSources?.[0] || { Id: id, MediaStreams: [] };
  const streams = fonte.MediaStreams || [];
  const audios = streams.filter((s) => s.Type === "Audio");
  const legs = streams.filter((s) => s.Type === "Subtitle" && (s.IsTextSubtitleStream ?? true));
  const dur = (item.RunTimeTicks || fonte.RunTimeTicks || 0) / 1e7;
  const hls = fluxo.nativoHls();
  const sid = novoId().replace(/-/g, "");
  let sidFluxo = null;
  // Vídeo contínuo (sem trocar de vídeo nos saltos) onde a janela o permite; o tipo de imagem é o que o servidor manda:
  // sem servidor copia-se o original (HEVC, AV1, VP9), o Jellyfin converte para H.264.
  const codecFonte = (item.MediaSources?.[0]?.MediaStreams || []).find((x) => x.Type === "Video")?.Codec;
  const tipoContinuo = !hls && tipoMse(window.__mhModo === "disco" && ["hevc", "av1", "vp9"].includes(codecFonte) ? codecFonte : "h264");
  let continuo = null, extraAtual = {};
  const serie = item.Type === "Episode";
  const eps = serie && item.SeriesId ? await biblioteca.episodios(item.SeriesId).catch(() => []) : [];
  const iEp = eps.findIndex((e) => e.Id === id), proximo = iEp >= 0 ? eps[iEp + 1] : null;

  // Escolhas iniciais: áudio por defeito do ficheiro; legenda em português se houver, senão inglês quando o som não é PT nem EN.
  let audio = (audios.find((a) => a.IsDefault) || audios[0])?.Index;
  const somLingua = audios.find((a) => a.Index === audio)?.Language || "";
  let leg = (legs.find((s) => ["por", "pt"].includes(s.Language)) || (!["por", "pt", "eng", "en"].includes(somLingua) ? legs.find((s) => ["eng", "en"].includes(s.Language)) : null))?.Index ?? -1;

  const caixa = document.getElementById("video");
  const nome = serie ? (item.SeriesName || "") : titulo(item);
  const sub = serie ? `T${item.ParentIndexNumber ?? 1} · E${item.IndexNumber ?? "?"} · ${esc(item.Name)}` : [item.OriginalTitle && item.OriginalTitle !== item.Name ? esc(item.OriginalTitle) : "", item.ProductionYear, dur ? falta(dur) : ""].filter(Boolean).join(" · ");
  const fundo = imagem(item, "Backdrop", 1080) || imagem(item, "Primary", 1080);
  caixa.hidden = false;
  caixa.innerHTML = `<div class="vp" data-estilo="${estilo}" ${serie && eps.length > 1 ? "data-serie" : ""}>
    <div class="vp-palco">
      <video playsinline ${fundo ? `poster="${fundo}"` : ""}></video>
      <div class="vp-leg" aria-live="off"></div>
      <div class="vp-ui">
        <div class="vp-topo"><button class="vp-bt" data-v="fechar" aria-label="Voltar">${ic("voltar", 24)}</button>
          <div class="vp-tit"><b>${esc(nome)}</b><span>${sub}</span></div>
          <div class="vp-chips">${fonte.MediaStreams?.find((s) => s.Type === "Video")?.Height ? `<em>${fonte.MediaStreams.find((s) => s.Type === "Video").Height >= 1000 ? "1080p" : fonte.MediaStreams.find((s) => s.Type === "Video").Height >= 700 ? "720p" : "SD"}</em>` : ""}<em data-chip-leg></em></div></div>
        <div class="vp-centro"><button class="vp-bt" data-v="recuar" aria-label="Recuar 10 segundos">${ic("recuar", 32)}<small>10</small></button>
          <button class="vp-bt grande" data-v="play" aria-label="Tocar ou pausar">${ic("play", 40)}</button>
          <button class="vp-bt" data-v="avancar" aria-label="Avançar 10 segundos">${ic("avancar", 32)}<small>10</small></button></div>
        <div class="vp-ficha"><div class="eti">${ic("pausa", 14)}Em pausa</div><h1>${esc(nome)}</h1>
          <div class="meta">${sub}</div>${item.Overview ? `<p>${esc(item.Overview)}</p>` : ""}<div class="vp-fprog"><i><b></b></i><span></span></div></div>
        ${proximo ? `<div class="vp-seg" hidden>${imagem(proximo, "Primary", 240) ? `<img src="${imagem(proximo, "Primary", 240)}" alt="" onerror="this.style.visibility='hidden'">` : `<i class="vp-sem"></i>`}<div><small>A seguir · E${proximo.IndexNumber ?? ""}</small><b>${esc(proximo.Name)}</b>
          <button class="vp-ver" data-v="proximo"><em>8</em>Ver agora</button></div></div>` : ""}
        <div class="vp-base">
          <div class="vp-barra" data-v="barra"><div class="vp-prev" hidden><div class="vp-mini"></div><b>0:00</b></div>
            <div class="vp-trilho"><i class="buf"></i><i class="vis"></i><i class="bola"></i></div></div>
          <div class="vp-linha">
            <button class="vp-bt" data-v="play" aria-label="Tocar ou pausar">${ic("play", 28)}</button>
            <button class="vp-bt" data-v="recuar" aria-label="Recuar 10 segundos">${ic("recuar", 26)}</button>
            <button class="vp-bt" data-v="avancar" aria-label="Avançar 10 segundos">${ic("avancar", 26)}</button>
            <span class="vp-vol"><button class="vp-bt" data-v="mudo" aria-label="Som">${ic("som", 26)}</button><input type="range" min="0" max="1" step="0.05" value="1" aria-label="Volume"></span>
            <span class="vp-tempo">0:00 / ${fmt(dur)}</span>
            <span class="vp-nome"><b>${esc(nome)}</b>${serie ? ` · ${esc(item.Name)}` : ""}</span>
            <span class="vp-dir">
              ${legs.length || audios.length > 1 ? `<button class="vp-bt" data-v="menu" aria-label="Legendas e áudio">${ic("legendas", 26)}</button>` : ""}
              ${serie && eps.length > 1 ? `<button class="vp-bt" data-v="lado" aria-label="Episódios">${ic("episodios", 26)}</button>` : ""}
              ${proximo ? `<button class="vp-bt" data-v="proximo" aria-label="Episódio seguinte">${ic("seguinte", 26)}</button>` : ""}
              <button class="vp-bt" data-v="cheio" aria-label="Ecrã inteiro">${ic("cheio", 26)}</button></span>
          </div>
        </div>
        <div class="vp-menu" hidden>
          ${legs.length ? `<h3>Legendas</h3>${[{ Index: -1 }, ...legs].map((s) => `<button data-v="leg" data-i="${s.Index}">${s.Index === -1 ? "Desligadas" : esc(nomeFaixa(s))}${s.IsExternal ? "<span>ficheiro</span>" : ""}${ic("ok", 18)}</button>`).join("")}` : ""}
          ${audios.length > 1 ? `<h3>Áudio</h3>${audios.map((s) => `<button data-v="audio" data-i="${s.Index}">${esc(nomeFaixa(s))}<span>${s.Channels > 2 ? "5.1" : "estéreo"}</span>${ic("ok", 18)}</button>`).join("")}` : ""}
        </div>
      </div>
    </div>
    ${serie && eps.length > 1 ? `<aside class="vp-lado"><div class="eti">Série${item.ProductionYear ? ` · ${item.ProductionYear}` : ""}</div><h2>${esc(item.SeriesName || "")}</h2><p>${eps.length} episódios</p>
      ${eps.map((e) => `<button class="vp-ep ${e.Id === id ? "on" : ""}" data-v="ep" data-id="${e.Id}">${imagem(e, "Primary", 160) ? `<img src="${imagem(e, "Primary", 160)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">` : `<i class="vp-sem"></i>`}
        <span><small>E${e.IndexNumber ?? "?"}${e.RunTimeTicks ? ` · ${Math.round(e.RunTimeTicks / 6e8)}m` : ""}${e.Id === id ? " · a ver" : ""}</small><b>${esc(e.Name)}</b>
        <i><i style="width:${e.UserData?.Played ? 100 : e.RunTimeTicks ? Math.round(((e.UserData?.PlaybackPositionTicks || 0) / e.RunTimeTicks) * 100) : 0}%"></i></i></span></button>`).join("")}</aside>` : ""}
  </div>`;

  const raiz = caixa.querySelector(".vp"), $ = (s) => raiz.querySelector(s);
  let v = raiz.querySelector("video");
  let desvio = 0, cues = [], vivo = true, paradoT, pausaT, segT, contagem = 0;
  const agora = () => (hls ? v.currentTime : desvio + v.currentTime) || 0;
  const pos = () => ticks.deSeg(agora());

  // Num salto sem servidor de HLS o vídeo é pedido outra vez a partir desse ponto. Para não haver ecrã negro,
  // o vídeo novo carrega escondido por trás do antigo (parado na última imagem) e só troca quando já está a tocar.
  function trocarVideo(src, tocar) {
    const velho = v, novo = velho.cloneNode(false);
    novo.removeAttribute("src");
    novo.muted = velho.muted; novo.volume = velho.volume; novo.playbackRate = velho.playbackRate;
    novo.style.visibility = "hidden";
    velho.after(novo);
    velho.pause();
    v = novo; ligar(novo);
    const mostrar = () => {
      if (v !== novo) return;
      novo.style.visibility = ""; velho.removeAttribute("src"); velho.load(); velho.remove();
    };
    novo.addEventListener(tocar ? "playing" : "loadeddata", mostrar, { once: true });
    novo.src = src;
    if (tocar) novo.play().catch(() => {});
  }

  function carregar(s, tocar = true) {
    const extra = audio != null ? { AudioStreamIndex: audio } : {};
    if (hls) {
      v.src = fluxo.video(id, 0, sid, extra);
      if (s) v.addEventListener("loadedmetadata", () => { v.currentTime = s; }, { once: true });
    } else if (tipoContinuo) {
      desvio = 0; extraAtual = extra;
      continuo ||= criarFluxoContinuo(v, { tipo: tipoContinuo, duracao: dur, urlDe: (x) => {
        if (sidFluxo) fluxo.parar(sidFluxo);
        sidFluxo = novoId().replace(/-/g, "");
        return fluxo.video(id, ticks.deSeg(x), sidFluxo, extraAtual);
      } });
      continuo.then((c) => c.ir(s, tocar));
      return;
    } else {
      // O Jellyfin reaproveita a conversão da mesma sessão e ignora o novo ponto de partida:
      // cada salto leva uma sessão de fluxo nova, e a antiga é mandada parar.
      if (sidFluxo) fluxo.parar(sidFluxo);
      sidFluxo = novoId().replace(/-/g, "");
      desvio = s;
      const src = fluxo.video(id, ticks.deSeg(s), sidFluxo, extra);
      if (v.getAttribute("src")) return trocarVideo(src, tocar);
      v.src = src;
    }
    if (tocar) v.play().catch(() => {});
  }
  function irPara(s) {
    s = Math.min(Math.max(0, s), Math.max(0, dur - 1));
    if (hls) v.currentTime = s;
    else {
      // Se essa parte já chegou (os 10 segundos para trás quase sempre), salta-se lá dentro sem pedir o vídeo outra vez.
      const local = s - desvio;
      let dentro = false;
      // Só conta se o fluxo deixar saltar (o mp4 feito no momento normalmente não deixa: aí pede-se a partir desse ponto).
      for (let i = 0; i < v.seekable.length; i++) if (local >= v.seekable.start(i) && local <= v.seekable.end(i) - 0.5) dentro = true;
      let chegou = false;
      for (let i = 0; dentro && i < v.buffered.length; i++) if (local >= v.buffered.start(i) && local <= v.buffered.end(i) - 0.5) chegou = true;
      dentro = dentro && chegou;
      if (dentro) v.currentTime = local; else carregar(s, !v.paused);
    }
    desenhar();
  }
  async function porLegenda(i) {
    leg = Number(i); cues = [];
    $("[data-chip-leg]").textContent = leg === -1 ? "" : nomeFaixa(legs.find((s) => s.Index === leg) || {});
    marcarMenu();
    if (leg === -1) return;
    try { cues = lerVtt(await (await fetch(fluxo.legenda(id, fonte.Id, leg))).text()); } catch { cues = []; }
  }
  function marcarMenu() {
    for (const b of raiz.querySelectorAll('[data-v="leg"]')) b.classList.toggle("on", Number(b.dataset.i) === leg);
    for (const b of raiz.querySelectorAll('[data-v="audio"]')) b.classList.toggle("on", Number(b.dataset.i) === audio);
  }

  // Miniaturas da barra, quando o Jellyfin já as gerou para este filme.
  const tp = item.Trickplay?.[fonte.Id], larg = tp ? Object.keys(tp).map(Number).sort((a, b) => a - b)[0] : null, info = tp?.[larg];
  function previa(f) {
    const s = f * dur, p = $(".vp-prev");
    p.hidden = false; p.style.left = `${Math.min(Math.max(f * 100, 6), 94)}%`;
    p.querySelector("b").textContent = fmt(s);
    const m = p.querySelector(".vp-mini");
    if (!info) { m.hidden = true; return; }
    const n = Math.min(info.ThumbnailCount - 1, Math.floor((s * 1000) / info.Interval)), porFolha = info.TileWidth * info.TileHeight;
    const folha = Math.floor(n / porFolha), k = n % porFolha;
    m.hidden = false; m.style.width = `${info.Width}px`; m.style.height = `${info.Height}px`;
    m.style.backgroundImage = `url("${fluxo.miniatura(id, fonte.Id, larg, folha)}")`;
    m.style.backgroundPosition = `-${(k % info.TileWidth) * info.Width}px -${Math.floor(k / info.TileWidth) * info.Height}px`;
  }

  function desenhar() {
    if (!vivo) return;
    const t = agora(), f = dur ? t / dur : 0;
    $(".vis").style.width = `${f * 100}%`; $(".bola").style.left = `${f * 100}%`;
    const b = v.buffered.length ? (hls ? 0 : desvio) + v.buffered.end(v.buffered.length - 1) : t;
    $(".buf").style.width = `${Math.min(100, (b / (dur || 1)) * 100)}%`;
    $(".vp-tempo").textContent = `${fmt(t)} / ${fmt(dur)}`;
    $(".vp-fprog b").style.width = `${f * 100}%`;
    $(".vp-fprog span").textContent = `${fmt(t)} vistos · faltam ${falta(dur - t)}`;
    const c = leg === -1 ? null : cues.filter((x) => t >= x.i && t <= x.f);
    const html = c?.length ? c.map((x) => `<span>${x.html}</span>`).join("") : "";
    if ($(".vp-leg").dataset.h !== html) { $(".vp-leg").innerHTML = html; $(".vp-leg").dataset.h = html; }
    // Cartão "a seguir" nos últimos 40 segundos do episódio.
    const seg = $(".vp-seg");
    if (seg && dur && dur - t < 40 && !v.paused) {
      if (seg.hidden) { seg.hidden = false; contagem = 8; clearInterval(segT); segT = setInterval(() => { contagem--; seg.querySelector("em").textContent = contagem; if (contagem <= 0) { clearInterval(segT); seguinte(); } }, 1000); }
    }
  }
  const ciclo = () => { if (!vivo) return; desenhar(); requestAnimationFrame(ciclo); };

  function mostrarControlos() {
    raiz.classList.remove("parado"); clearTimeout(paradoT);
    paradoT = setTimeout(() => { if (!v.paused && $(".vp-menu").hidden) raiz.classList.add("parado"); }, 3000);
  }
  function estadoPlay() {
    for (const b of raiz.querySelectorAll('[data-v="play"]')) b.innerHTML = ic(v.paused ? "play" : "pausa", b.classList.contains("grande") ? 40 : 28);
    raiz.classList.toggle("pausa", v.paused); clearTimeout(pausaT);
    raiz.classList.remove("pausa-longa");
    if (v.paused) pausaT = setTimeout(() => raiz.classList.add("pausa-longa"), 5000);
    mostrarControlos();
  }
  function alternar() { v.paused ? v.play().catch(() => {}) : v.pause(); }
  function cheio() {
    if (document.fullscreenElement) return document.exitFullscreen();
    if (raiz.requestFullscreen) raiz.requestFullscreen().catch(() => v.webkitEnterFullscreen?.());
    else v.webkitEnterFullscreen?.();
  }
  function seguinte() { if (proximo) { fechar(false); abrirVideo(proximo.Id, { doInicio: true, estilo, aoFechar }); } }
  function fechar(avisar = true) {
    if (!vivo) return;
    vivo = false; clearInterval(rel); clearInterval(segT); clearTimeout(paradoT); clearTimeout(pausaT);
    reproducao.fim(id, sid, pos());
    continuo?.then((c) => c.parar());
    if (sidFluxo) fluxo.parar(sidFluxo);
    document.removeEventListener("keydown", teclas, true);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    v.pause(); v.removeAttribute("src"); v.load();
    caixa.hidden = true; caixa.innerHTML = "";
    if (avisar) aoFechar?.();
  }

  // Barra: arrastar com o rato ou o dedo; passar por cima mostra o tempo e a miniatura.
  const barra = $(".vp-barra");
  let arrasto = false;
  const fr = (ev) => { const r = barra.getBoundingClientRect(); return Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)); };
  barra.addEventListener("pointerdown", (ev) => { arrasto = true; barra.setPointerCapture(ev.pointerId); previa(fr(ev)); raiz.classList.add("a-arrastar"); });
  barra.addEventListener("pointermove", (ev) => { previa(fr(ev)); if (arrasto) { const f = fr(ev); $(".vis").style.width = `${f * 100}%`; $(".bola").style.left = `${f * 100}%`; } });
  barra.addEventListener("pointerup", (ev) => { if (arrasto) irPara(fr(ev) * dur); arrasto = false; raiz.classList.remove("a-arrastar"); $(".vp-prev").hidden = true; });
  barra.addEventListener("pointerleave", () => { if (!arrasto) $(".vp-prev").hidden = true; });

  raiz.addEventListener("pointermove", mostrarControlos);
  raiz.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-v]");
    const menu = $(".vp-menu");
    if (!b) {
      if (!menu.hidden) { menu.hidden = true; return; }
      if (ev.target.closest(".vp-palco") && !ev.target.closest(".vp-base,.vp-topo,.vp-seg,.vp-ficha")) alternar();
      return;
    }
    const a = b.dataset.v;
    if (a === "barra") return;
    ev.stopPropagation();
    if (a === "play") alternar();
    else if (a === "recuar") irPara(agora() - 10);
    else if (a === "avancar") irPara(agora() + 10);
    else if (a === "mudo") { v.muted = !v.muted; b.innerHTML = ic(v.muted ? "mudo" : "som", 26); }
    else if (a === "menu") { menu.hidden = !menu.hidden; marcarMenu(); }
    else if (a === "leg") { porLegenda(b.dataset.i); menu.hidden = true; }
    else if (a === "audio") { audio = Number(b.dataset.i); menu.hidden = true; marcarMenu(); carregar(agora()); }
    else if (a === "lado") raiz.classList.toggle("com-lado");
    else if (a === "proximo") seguinte();
    else if (a === "ep") { if (b.dataset.id !== id) { fechar(false); abrirVideo(b.dataset.id, { estilo, aoFechar }); } }
    else if (a === "cheio") cheio();
    else if (a === "fechar") fechar();
  });
  // Botão direito no leitor: as mesmas acções dos botões, mais a velocidade.
  raiz.addEventListener("contextmenu", (ev) => {
    ev.preventDefault(); ev.stopPropagation();
    const vel = (r) => ({ rotulo: r === 1 ? "Velocidade normal" : `Velocidade ${String(r).replace(".", ",")}×`, icone: "rapido", on: v.playbackRate === r, fazer: () => { v.playbackRate = r; } });
    abrirMenu(ev.clientX, ev.clientY, [
      { rotulo: v.paused ? "Tocar" : "Pausar", icone: v.paused ? "play" : "pausa", nota: "espaço", fazer: alternar },
      { rotulo: "Recuar 10 segundos", icone: "recuar", nota: "←", fazer: () => irPara(agora() - 10) },
      { rotulo: "Avançar 10 segundos", icone: "avancar", nota: "→", fazer: () => irPara(agora() + 10) },
      "-", vel(0.75), vel(1), vel(1.25), vel(1.5), "-",
      ...(legs.length || audios.length > 1 ? [{ rotulo: "Legendas e áudio", icone: "legendas", fazer: () => { $(".vp-menu").hidden = false; marcarMenu(); mostrarControlos(); } }] : []),
      ...(proximo ? [{ rotulo: "Episódio seguinte", icone: "seguinte", fazer: seguinte }] : []),
      { rotulo: v.muted ? "Ligar o som" : "Tirar o som", icone: v.muted ? "som" : "mudo", nota: "m", fazer: () => { v.muted = !v.muted; const b = $('[data-v="mudo"]'); if (b) b.innerHTML = ic(v.muted ? "mudo" : "som", 26); } },
      { rotulo: document.fullscreenElement ? "Sair do ecrã inteiro" : "Ecrã inteiro", icone: "cheio", nota: "f", fazer: cheio },
      "-", { rotulo: "Fechar o vídeo", icone: "voltar", nota: "esc", fazer: () => fechar() },
    ], { dentro: document.fullscreenElement || document.body });
  });
  raiz.addEventListener("dblclick", (ev) => { if (!ev.target.closest("[data-v],.vp-base")) cheio(); });
  $(".vp-vol input").addEventListener("input", (ev) => { v.volume = Number(ev.target.value); v.muted = v.volume === 0; });

  function teclas(ev) {
    if (!vivo || ev.target.tagName === "INPUT") return;
    const k = ev.key;
    if (k === " " || k === "k") { ev.preventDefault(); ev.stopPropagation(); alternar(); }
    else if (k === "ArrowLeft" || k === "j") { ev.preventDefault(); irPara(agora() - 10); }
    else if (k === "ArrowRight" || k === "l") { ev.preventDefault(); irPara(agora() + 10); }
    else if (k === "ArrowUp") { ev.preventDefault(); v.volume = Math.min(1, v.volume + 0.1); $(".vp-vol input").value = v.volume; }
    else if (k === "ArrowDown") { ev.preventDefault(); v.volume = Math.max(0, v.volume - 0.1); $(".vp-vol input").value = v.volume; }
    else if (k === "f") cheio();
    else if (k === "m") { v.muted = !v.muted; }
    else if (k === "Escape" && !document.fullscreenElement) { ev.stopPropagation(); fechar(); }
    mostrarControlos();
  }
  document.addEventListener("keydown", teclas, true);

  // Os eventos só contam do vídeo em uso (o antigo, num salto, ainda está no ecrã uns instantes).
  function ligar(el) {
    const so = (f) => (ev) => { if (el === v) f(ev); };
    el.addEventListener("timeupdate", so(desenhar)); // além do ciclo de imagem, que pára quando a janela não está à vista
    el.addEventListener("play", so(estadoPlay));
    el.addEventListener("pause", so(() => { estadoPlay(); reproducao.progresso(id, sid, pos(), true); }));
    el.addEventListener("ended", so(() => (proximo ? seguinte() : fechar())));
    el.addEventListener("waiting", so(() => raiz.classList.add("a-carregar")));
    el.addEventListener("playing", so(() => raiz.classList.remove("a-carregar")));
  }
  ligar(v);

  const inicio = doInicio ? 0 : ticks.paraSeg(item.UserData?.PlaybackPositionTicks || 0);
  reproducao.inicio(id, sid, ticks.deSeg(inicio));
  const rel = setInterval(() => reproducao.progresso(id, sid, pos(), v.paused), 10000);
  porLegenda(leg);
  marcarMenu();
  carregar(inicio);
  estadoPlay();
  requestAnimationFrame(ciclo);
  return { fechar };
}
