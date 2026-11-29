// Conversa com o Jellyfin através da ponte /jf do nosso servidor.
const CLIENTE = "Media Hub", VERSAO = "0.1.0";
// randomUUID só existe no endereço seguro; no endereço antigo (http) a app ficava em branco.
export const novoId = () => crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, "0")).join("");
const deviceId = localStorage.mhDevice || (localStorage.mhDevice = "mh-" + novoId());

export const sessao = {
  get token() { return localStorage.mhToken || ""; },
  get uid() { return localStorage.mhUser || ""; },
  get nome() { return localStorage.mhNome || ""; },
  guardar(a) { localStorage.mhToken = a.AccessToken; localStorage.mhUser = a.User.Id; localStorage.mhNome = a.User.Name; },
  limpar() { delete localStorage.mhToken; delete localStorage.mhUser; delete localStorage.mhNome; },
};

function cabecalho() {
  let a = `MediaBrowser Client="${CLIENTE}", Device="${navigator.platform || "browser"}", DeviceId="${deviceId}", Version="${VERSAO}"`;
  if (sessao.token) a += `, Token="${sessao.token}"`;
  return { Authorization: a, "Content-Type": "application/json" };
}

export async function jf(caminho, { metodo = "GET", corpo } = {}) {
  const r = await fetch("/jf" + caminho, { method: metodo, headers: cabecalho(), body: corpo ? JSON.stringify(corpo) : undefined });
  if (r.status === 401) { sessao.limpar(); location.hash = "#/entrar"; throw new Error("sessão terminou"); }
  if (!r.ok) throw new Error(`Jellyfin ${r.status}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

export async function entrar(nome, senha) {
  const a = await jf("/Users/AuthenticateByName", { metodo: "POST", corpo: { Username: nome, Pw: senha } });
  sessao.guardar(a);
  return a;
}

// ---------- Face ID / Touch ID (passkeys) ----------
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const deB64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const nomeAparelho = () => /iPhone/.test(navigator.userAgent) ? "iPhone" : /iPad/.test(navigator.userAgent) ? "iPad" : /Mac/.test(navigator.userAgent) ? "Mac" : "browser";

async function pedir(caminho, corpo, comSessao) {
  const h = { "Content-Type": "application/json" };
  if (comSessao) h.Authorization = cabecalho().Authorization;
  const r = await fetch(caminho, { method: "POST", headers: h, body: JSON.stringify(corpo || {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || `erro ${r.status}`);
  return j;
}

// O Safari só abre o Face ID se o pedido sair logo no toque: as opções vêm do servidor antes,
// quando o ecrã aparece, e o toque chama o Face ID sem esperar pela rede.
const preparadas = {};
function preparar(tipo) {
  const caminho = tipo === "registo" ? "/api/passkey/registo/opcoes" : "/api/passkey/entrar/opcoes";
  const p = pedir(caminho, {}, tipo === "registo");
  p.catch(() => {});
  preparadas[tipo] = { p, t: Date.now() };
}
async function opcoes(tipo) {
  const x = preparadas[tipo];
  delete preparadas[tipo];
  if (x && Date.now() - x.t < 4 * 60_000) { try { return await x.p; } catch {} }
  const caminho = tipo === "registo" ? "/api/passkey/registo/opcoes" : "/api/passkey/entrar/opcoes";
  return pedir(caminho, {}, tipo === "registo");
}

export const faceId = {
  // Só há Face ID no endereço seguro; no endereço antigo a app manda para lá.
  possivel: () => !!(window.isSecureContext && window.PublicKeyCredential),
  activo: () => localStorage.mhFaceId === "1",
  preparar,
  async activar() {
    const o = await opcoes("registo");
    const c = await navigator.credentials.create({ publicKey: { ...o, challenge: deB64u(o.challenge),
      user: { ...o.user, id: deB64u(o.user.id) }, excludeCredentials: o.excludeCredentials.map((x) => ({ ...x, id: deB64u(x.id) })) } });
    const r = c.response;
    await pedir("/api/passkey/registo", { id: c.id, clientDataJSON: b64u(r.clientDataJSON), authenticatorData: b64u(r.getAuthenticatorData()),
      publicKey: b64u(r.getPublicKey()), publicKeyAlgorithm: r.getPublicKeyAlgorithm(), aparelho: nomeAparelho() }, true);
    localStorage.mhFaceId = "1";
  },
  async entrar() {
    const o = await opcoes("entrar");
    const c = await navigator.credentials.get({ publicKey: { ...o, challenge: deB64u(o.challenge) } });
    const r = c.response;
    const a = await pedir("/api/passkey/entrar", { id: c.id, clientDataJSON: b64u(r.clientDataJSON), authenticatorData: b64u(r.authenticatorData),
      signature: b64u(r.signature), deviceId, aparelho: nomeAparelho() });
    sessao.guardar(a); localStorage.mhFaceId = "1";
    return a;
  },
};

export async function sair() {
  try { await jf("/Sessions/Logout", { metodo: "POST" }); } catch {}
  sessao.limpar();
}

const CAMPOS = "Overview,Genres,ProductionYear,RunTimeTicks,UserData,CommunityRating,People,ParentId,AlbumArtist,Artists,Album";
const q = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== "")).toString();

export const biblioteca = {
  vistas: () => jf(`/Users/${sessao.uid}/Views`).then((r) => r.Items),
  continuar: () => jf(`/Users/${sessao.uid}/Items/Resume?${q({ MediaTypes: "Video", Limit: 12, Fields: CAMPOS })}`).then((r) => r.Items),
  itens: (tipo, extra = {}) => jf(`/Users/${sessao.uid}/Items?${q({ IncludeItemTypes: tipo, Recursive: true, Fields: CAMPOS,
    SortBy: "SortName", SortOrder: "Ascending", Limit: 1000, ...extra })}`).then((r) => r.Items),
  item: (id) => jf(`/Users/${sessao.uid}/Items/${id}`),
  episodios: (serie) => jf(`/Shows/${serie}/Episodes?${q({ UserId: sessao.uid, Fields: CAMPOS })}`).then((r) => r.Items),
  contagens: () => jf(`/Items/Counts?UserId=${sessao.uid}`),
  // Pedido de itens com a pergunta já escrita (a música pede todos os álbuns e faixas de uma vez).
  pedirItens: (pergunta) => jf(`/Users/${sessao.uid}/Items?${pergunta}`),
  favorito: (id, sim) => jf(`/Users/${sessao.uid}/FavoriteItems/${id}`, { metodo: sim ? "POST" : "DELETE" }),
  visto: (id, sim) => jf(`/Users/${sessao.uid}/PlayedItems/${id}`, { metodo: sim ? "POST" : "DELETE" }),
};

export async function paraVer() {
  const r = await fetch("/api/para-ver", { headers: { Authorization: cabecalho().Authorization } });
  return r.ok ? r.json() : [];
}

// Imagens: sem tag pedimos na mesma; o Jellyfin devolve 404 e a app mostra a capa gerada.
export function imagem(item, tipo = "Primary", altura = 600) {
  if (!item) return "";
  const id = tipo === "Primary" && !item.ImageTags?.Primary && item.AlbumId && item.AlbumPrimaryImageTag ? item.AlbumId : item.Id;
  const tem = tipo === "Backdrop" ? item.BackdropImageTags?.length : (item.ImageTags?.[tipo] || id !== item.Id);
  if (!tem) return "";
  return `/jf/Items/${id}/Images/${tipo}${tipo === "Backdrop" ? "/0" : ""}?maxHeight=${altura}&quality=90`;
}

export const fluxo = {
  audio: (id) => `/jf/Audio/${id}/stream?${q({ static: true, ApiKey: sessao.token, DeviceId: deviceId })}`,
  // iPhone e Safari tocam HLS de origem; o resto recebe mp4 convertido no momento.
  video(id, inicioTicks = 0, sessaoId, extra = {}) {
    const base = { ApiKey: sessao.token, DeviceId: deviceId, MediaSourceId: id, PlaySessionId: sessaoId,
      VideoCodec: "h264", AudioCodec: "aac", TranscodingMaxAudioChannels: 2, StartTimeTicks: inicioTicks || undefined,
      // Sem tecto de qualidade o Jellyfin manda a 0,25 Mbps; com ele copia a imagem original quando pode.
      MaxStreamingBitrate: 40000000, VideoBitrate: 20000000, AudioBitrate: 192000, ...extra };
    const hls = document.createElement("video").canPlayType("application/vnd.apple.mpegurl");
    return hls ? `/jf/Videos/${id}/master.m3u8?${q({ ...base, SegmentContainer: "ts" })}`
               : `/jf/Videos/${id}/stream.mp4?${q({ ...base, Container: "mp4", Static: false })}`;
  },
  // Legenda em WebVTT (o Jellyfin converte srt e legendas embutidas); os tempos são do filme inteiro.
  legenda: (id, fonte, indice) => `/jf/Videos/${id}/${fonte}/Subtitles/${indice}/0/Stream.vtt?${q({ ApiKey: sessao.token })}`,
  // Miniaturas para a barra (trickplay): cada imagem é uma grelha de miniaturas.
  miniatura: (id, fonte, largura, folha) => `/jf/Videos/${id}/Trickplay/${largura}/${folha}.jpg?${q({ MediaSourceId: fonte, ApiKey: sessao.token })}`,
  // Manda o Jellyfin parar uma conversão que já não se vê (depois de um salto ou ao fechar).
  parar: (sessaoId) => fetch(`/jf/Videos/ActiveEncodings?${q({ DeviceId: deviceId, PlaySessionId: sessaoId })}`, { method: "DELETE", headers: cabecalho() }).catch(() => {}),
  nativoHls: () => !!document.createElement("video").canPlayType("application/vnd.apple.mpegurl"),
};

export const reproducao = {
  inicio: (ItemId, PlaySessionId, PositionTicks = 0) => jf("/Sessions/Playing", { metodo: "POST", corpo: { ItemId, PlaySessionId, PositionTicks, CanSeek: true } }).catch(() => {}),
  progresso: (ItemId, PlaySessionId, PositionTicks, IsPaused) => jf("/Sessions/Playing/Progress", { metodo: "POST", corpo: { ItemId, PlaySessionId, PositionTicks, IsPaused } }).catch(() => {}),
  fim: (ItemId, PlaySessionId, PositionTicks) => jf("/Sessions/Playing/Stopped", { metodo: "POST", corpo: { ItemId, PlaySessionId, PositionTicks } }).catch(() => {}),
};

// Preferências que seguem a pessoa entre aparelhos (guardadas no próprio Jellyfin).
export const preferencias = {
  async ler() {
    try {
      const p = await jf(`/DisplayPreferences/mediahub?${q({ userId: sessao.uid, client: "mediahub" })}`);
      return p.CustomPrefs || {};
    } catch { return {}; }
  },
  async gravar(custom) {
    try {
      const p = await jf(`/DisplayPreferences/mediahub?${q({ userId: sessao.uid, client: "mediahub" })}`);
      p.CustomPrefs = { ...(p.CustomPrefs || {}), ...custom };
      await jf(`/DisplayPreferences/mediahub?${q({ userId: sessao.uid, client: "mediahub" })}`, { metodo: "POST", corpo: p });
    } catch {}
  },
};

export const ticks = { paraSeg: (t) => (t || 0) / 1e7, deSeg: (s) => Math.round((s || 0) * 1e7) };
