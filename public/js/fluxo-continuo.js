// Vídeo contínuo para quem recebe mp4 feito no momento (Chrome, app de Mac).
// Em vez de trocar o vídeo a cada salto (o que deixava o ecrã negro um instante), o mesmo vídeo vai
// recebendo os pedaços: num salto, larga-se o que estava a chegar e pede-se a partir do novo ponto,
// sempre com o tempo verdadeiro do filme. O que já chegou fica, e saltar para lá é imediato.
const CODECS = {
  h264: "avc1.640029", hevc: "hvc1.1.6.L150.90", av1: "av01.0.08M.08", vp9: "vp09.00.40.08",
};

export function tipoMse(codecVideo) {
  if (!window.MediaSource) return null;
  const t = `video/mp4; codecs="${CODECS[codecVideo] || CODECS.h264},mp4a.40.2"`;
  return MediaSource.isTypeSupported(t) ? t : null;
}

const uma = (alvo, ev) => new Promise((ok) => alvo.addEventListener(ev, ok, { once: true }));
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));

// O Jellyfin escreve os pedaços do mp4 com o endereço absoluto de cada bloco (base-data-offset), que o
// leitor contínuo não aceita. Este arrumador corta o fluxo em caixas e reescreve cada "moof" para contar
// a partir de si próprio (default-base-is-moof), como o ffmpeg faz quando se lhe pede.
function arrumador() {
  let resto = new Uint8Array(0), lidos = 0; // lidos = posição no fluxo original do início de "resto"
  const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  const p32 = (b, o, x) => { b[o] = x >>> 24; b[o + 1] = (x >>> 16) & 255; b[o + 2] = (x >>> 8) & 255; b[o + 3] = x & 255; };
  const tipo = (b, o) => String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7]);
  function moof(caixa, inicioOrig) {
    // 1.ª passagem: quanto encolhe (8 bytes por cada tfhd com endereço absoluto).
    const trafs = [];
    for (let o = 8; o + 8 <= caixa.length; o += u32(caixa, o)) if (tipo(caixa, o) === "traf") trafs.push(o);
    const comBase = (t) => { for (let o = t + 8; o + 8 <= t + u32(caixa, t); o += u32(caixa, o)) if (tipo(caixa, o) === "tfhd") return (u32(caixa, o + 8) & 1) ? o : -1; return -1; };
    const tfhds = trafs.map(comBase);
    if (tfhds.every((x) => x < 0)) return caixa;
    const encolhe = 8 * tfhds.filter((x) => x >= 0).length;
    const novo = new Uint8Array(caixa.length - encolhe);
    let w = 0, r = 0;
    const copiar = (ate) => { novo.set(caixa.subarray(r, ate), w); w += ate - r; r = ate; };
    const ajustes = []; // [posição no novo, valor] a escrever no fim
    trafs.forEach((t, i) => {
      const f = tfhds[i];
      if (f < 0) return;
      const base = u32(caixa, f + 16) * 2 ** 32 + u32(caixa, f + 20);
      // trun desta traf: data_offset passa a contar do início do moof novo.
      for (let o = t + 8; o + 8 <= t + u32(caixa, t); o += u32(caixa, o)) {
        if (tipo(caixa, o) === "trun" && (u32(caixa, o + 8) & 1)) {
          const d = u32(caixa, o + 16) | 0;
          ajustes.push([o + 16, base + d - inicioOrig - encolhe]);
        }
      }
      copiar(f + 12); // até às flags do tfhd, inclusive
      p32(novo, w - 4, (u32(caixa, f + 8) & ~1) | 0x020000);
      copiar(f + 16); r += 8; // salta o base-data-offset
      ajustes.push(["traf", t]); ajustes.push(["tfhd", f]);
    });
    copiar(caixa.length);
    // Tamanhos: moof, cada traf e cada tfhd encolhem; posições no novo = posição antiga menos o que já foi cortado antes.
    const antes = (pos) => 8 * tfhds.filter((x) => x >= 0 && x + 16 < pos).length;
    p32(novo, 0, novo.length);
    for (const [a, b] of ajustes) {
      if (a === "traf") p32(novo, b - antes(b), u32(caixa, b) - 8);
      else if (a === "tfhd") p32(novo, b - antes(b), u32(caixa, b) - 8);
      else p32(novo, a - antes(a), b >>> 0);
    }
    return novo;
  }
  return (pedaco) => {
    const junto = new Uint8Array(resto.length + pedaco.length);
    junto.set(resto); junto.set(pedaco, resto.length);
    const saida = [];
    let o = 0;
    while (o + 8 <= junto.length) {
      const t = u32(junto, o);
      if (t < 8 || o + t > junto.length) break;
      const caixa = junto.subarray(o, o + t);
      saida.push(tipo(junto, o) === "moof" ? moof(caixa.slice(), lidos + o) : caixa);
      o += t;
    }
    resto = junto.slice(o); lidos += o;
    if (!saida.length) return null;
    const n = saida.reduce((a, b) => a + b.length, 0), tudo = new Uint8Array(n);
    let w = 0; for (const c of saida) { tudo.set(c, w); w += c.length; }
    return tudo;
  };
}

export async function criarFluxoContinuo(v, { tipo, duracao, urlDe }) {
  const ms = new MediaSource();
  const objecto = URL.createObjectURL(ms);
  v.src = objecto;
  await uma(ms, "sourceopen");
  if (duracao) ms.duration = duracao;
  const sb = ms.addSourceBuffer(tipo);
  let geracao = 0, ctrl = null, vivo = true;

  const livre = async () => { while (sb.updating) await uma(sb, "updateend"); };
  const aFrente = () => {
    for (let i = 0; i < sb.buffered.length; i++) if (v.currentTime >= sb.buffered.start(i) - 0.5 && v.currentTime <= sb.buffered.end(i)) return sb.buffered.end(i) - v.currentTime;
    return 0;
  };
  async function anexar(pedaco, g) {
    for (let tentativa = 0; tentativa < 3 && g === geracao; tentativa++) {
      await livre();
      if (g !== geracao) return;
      try { sb.appendBuffer(pedaco); await uma(sb, "updateend"); return; }
      catch (e) {
        if (e.name !== "QuotaExceededError") throw e;
        // Memória cheia: deita fora o que ficou para trás (menos os últimos 10 segundos).
        await livre();
        if (v.currentTime > 15) { sb.remove(0, v.currentTime - 10); await uma(sb, "updateend"); } else await dormir(1000);
      }
    }
  }

  // Vai buscar o filme a partir de s e põe-no no sítio certo da linha do tempo.
  async function ir(s, tocar) {
    const g = ++geracao;
    ctrl?.abort();
    ctrl = new AbortController();
    await livre();
    if (g !== geracao) return;
    if (ms.readyState === "open") sb.abort(); // recomeça a leitura (vem um cabeçalho novo)
    if (sb.buffered.length) { sb.remove(0, Math.max(ms.duration || 0, 1e7)); await uma(sb, "updateend"); }
    if (g !== geracao) return;
    sb.timestampOffset = s;
    v.currentTime = s;
    if (tocar) v.play().catch(() => {});
    let r;
    try { r = await fetch(urlDe(s), { signal: ctrl.signal }); } catch { return; }
    if (!r.ok || !r.body) return;
    const leitor = r.body.getReader(), arrumar = arrumador();
    try {
      for (;;) {
        const { done, value } = await leitor.read();
        if (done || g !== geracao || !vivo) break;
        const pronto = arrumar(value);
        if (pronto) await anexar(pronto, g);
        // Não pede mais do que 2 minutos à frente: poupa memória e rede.
        while (g === geracao && vivo && aFrente() > 120) await dormir(500);
      }
    } catch { /* largado por um salto */ }
    if (g === geracao && vivo && ms.readyState === "open") { await livre(); try { ms.endOfStream(); } catch {} }
  }

  // Já está cá? Então é só mudar a posição.
  const temAqui = (s) => {
    for (let i = 0; i < sb.buffered.length; i++) if (s >= sb.buffered.start(i) && s <= sb.buffered.end(i) - 1) return true;
    return false;
  };

  return {
    ir,
    saltar(s, tocar) { if (temAqui(s)) v.currentTime = s; else ir(s, tocar); },
    parar() { vivo = false; geracao++; ctrl?.abort(); URL.revokeObjectURL(objecto); },
  };
}
