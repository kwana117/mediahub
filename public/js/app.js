// Media Hub: arranque, navegação, ecrãs e acções.
import { sessao, entrar, sair, faceId, biblioteca, paraVer, preferencias, imagem } from "./api.js";
import { leitor, visual, artistaDe, fmt } from "./audio.js";
import { SKINS, ORDEM, controlos, tempos, barraTempo } from "./skins.js";
import * as musica from "./musica.js";
import { abrirVideo, ESTILOS } from "./video.js";
import { abrirMenu, avisar, toqueLongo } from "./menu.js";
import { ic, esc, cartaz, capaFaixa, duracao, falta, progresso, titulo, normalizar } from "./ui.js";

const $ = (s, r = document) => r.querySelector(s);
const vista = $("#vista");

const estado = {
  skin: localStorage.mhSkin || "estante", visual: localStorage.mhVisual || "auto", estiloVideo: localStorage.mhLeitor || "cinema",
  estiloMusica: musica.ESTILOS_MUSICA[localStorage.mhMusica] ? localStorage.mhMusica : "montra",
  modo: "ver", humor: "", carregado: false,
  contagens: { MovieCount: 0, SeriesCount: 0, SongCount: 0 },
  continuar: [], filmes: [], series: [], faixas: [], paraVer: [], humores: [], artistas: [],
};

// ---------- skin ----------
function aplicarSkin(nome) {
  if (!SKINS[nome]) nome = "estante";
  estado.skin = nome; localStorage.mhSkin = nome;
  document.body.dataset.skin = nome;
  $('meta[name="theme-color"]').content = { sala: "#0D0E10", estante: "#EFEFEC", radio: "#2A0F0A" }[nome];
}
const skin = () => SKINS[estado.skin];
const modoVisual = () => (estado.visual === "auto" ? skin().visual : estado.visual);

// ---------- dados ----------
async function carregar() {
  const cfg = await fetch("/api/config").then((r) => r.json()).catch(() => ({}));
  estado.temLista = !!cfg.paraVer;
  const [contagens, continuar, filmes, series, faixas, lista] = await Promise.all([
    biblioteca.contagens(), biblioteca.continuar(), biblioteca.itens("Movie", { SortBy: "DateCreated", SortOrder: "Descending" }),
    biblioteca.itens("Series"), musica.carregar(), estado.temLista ? paraVer().catch(() => []) : [],
  ]);
  Object.assign(estado, { contagens, continuar, filmes, series, faixas, carregado: true });
  // Liga a lista para ver aos filmes que já tens no disco, pelo título.
  const noDisco = new Map(filmes.concat(series).map((f) => [normalizar(titulo(f)), f]));
  estado.paraVer = lista.map((l) => ({ ...l, noDisco: noDisco.get(normalizar(l.title)) }));
  const conta = {};
  for (const l of lista) for (const t of l.tags || []) conta[t] = (conta[t] || 0) + 1;
  estado.humores = Object.entries(conta).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([n, c]) => ({ nome: n[0].toUpperCase() + n.slice(1), n: c }));
  const art = {};
  for (const f of faixas) { const a = artistaDe(f); art[a] = (art[a] || 0) + 1; }
  estado.artistas = Object.entries(art).filter(([a]) => a !== "Sem artista").sort((a, b) => b[1] - a[1]).map(([nome, n]) => ({ nome, n }));
}

// ---------- casca ----------
const NAV = [["#/", "casa", "Início"], ["#/filmes", "filme", "Filmes", "MovieCount"], ["#/series", "tv", "Séries", "SeriesCount"],
  ["#/musica", "musica", "Música", "SongCount"], ["#/para-ver", "marcador", "Para ver", "paraVer"]];

function casca() {
  const rota = location.hash || "#/";
  const n = (k) => (k === "paraVer" ? estado.paraVer.length : k ? estado.contagens[k] ?? "" : "");
  const itens = NAV.filter(([h]) => h !== "#/para-ver" || estado.temLista).map(([h, i, t, k]) => `<a href="${h}" class="${rota === h || (h !== "#/" && rota.startsWith(h)) ? "on" : ""}">${ic(i, 18)}<span>${t}</span>${k ? `<b>${n(k)}</b>` : ""}</a>`).join("");
  $("#lado").innerHTML = `<a class="marca" href="#/"><i>${ic("disco", 16)}</i>Media Hub</a><nav>${itens}</nav>
    <div class="sec">Conta</div><a href="#/definicoes" class="${rota === "#/definicoes" ? "on" : ""}">${ic("definicoes", 18)}<span>Definições</span></a>
    <div class="quem">${ic("amigos", 16)}${esc(sessao.nome)}</div>`;
  const radioModo = estado.skin === "radio" && (rota === "#/" || rota === "");
  $("#topo").innerHTML = `<a class="marca" href="#/"><i>${ic("play", 14)}</i>Media Hub</a>
    ${radioModo ? `<div class="modo-r"><button class="${estado.modo !== "ver" ? "on" : ""}" data-acao="modo" data-modo="ouvir">Ouvir</button><button class="${estado.modo === "ver" ? "on" : ""}" data-acao="modo" data-modo="ver">Ver</button></div>` : ""}
    <nav>${itens}</nav>
    <div class="dir"><a href="#/definicoes" aria-label="Definições">${ic("definicoes", 20)}</a><span class="av">${esc((sessao.nome || "?")[0].toUpperCase())}</span></div>`;
  $("#tabs").innerHTML = NAV.slice(0, 4).map(([h, i, t]) => `<a href="${h}" class="${rota === h || (h !== "#/" && rota.startsWith(h)) ? "on" : ""}">${ic(i, 22)}<span>${t}</span></a>`).join("") +
    `<a href="#/definicoes" class="${rota === "#/definicoes" ? "on" : ""}">${ic("definicoes", 22)}<span>Ajustes</span></a>`;
  barraLeitor();
}

function barraLeitor() {
  const f = leitor.faixa, b = $("#barra");
  const escondida = !f || (estado.skin !== "sala" && (location.hash || "#/") === "#/");
  b.hidden = escondida;
  if (escondida) return;
  b.innerHTML = `<button class="info" data-acao="abrir-leitor">${capaFaixa(f, "40px", 6)}<span class="tt"><b>${esc(f.Name)}</b><span>${esc(artistaDe(f))}</span></span></button>
    <canvas class="vis" data-vis></canvas>
    <div class="ctl"><button data-acao="anterior">${ic("anterior", 18)}</button><button class="pp" data-acao="alternar">${ic(leitor.tocando ? "pausa" : "play", 18)}</button><button data-acao="seguinte">${ic("seguinte", 18)}</button></div>`;
  ligarVisuais(b);
}

// ---------- visuais (canvas) ----------
let paragens = [];
function ligarVisuais(raiz = document) {
  for (const c of raiz.querySelectorAll("canvas[data-vis]")) {
    if (c._ligado) continue; c._ligado = true;
    const sk = skin(), modo = c.dataset.vis || modoVisual();
    const cs = getComputedStyle(document.body);
    paragens.push(visual(c, { modo, cor: cs.getPropertyValue("--vis").trim() || sk.cor, corFundo: cs.getPropertyValue("--vis-fundo").trim() || sk.corFundo }));
  }
}

const ENDERECO_SEGURO = location.origin;

// ---------- ecrãs ----------
const rotas = {
  entrar() {
    return `<div class="entrar"><form id="f-entrar">
      <div class="marca grande"><i>${ic("disco", 22)}</i>Media Hub</div>
      <p>A tua biblioteca de filmes, séries e música, em casa.</p>
      ${faceId.possivel() ? `<button class="bt p" type="button" data-acao="entrar-faceid">${ic("rosto", 18)}Entrar com Face ID</button><p class="ou">ou com a senha</p>` : ""}
      <label>Utilizador<input name="u" autocomplete="username" required></label>
      <label>Senha<input name="p" type="password" autocomplete="current-password"></label>
      <button class="bt ${faceId.possivel() ? "s" : "p"}" type="submit">${ic("seta", 18)}Entrar</button><p class="erro" id="erro"></p></form></div>`;
  },
  inicio: () => `<div class="inicio">${skin().inicio(estado)}</div>`,
  filmes: () => grelha("Filmes", "filme", estado.filmes, "Ainda não há filmes. Copia-os para a pasta dos filmes que escolheste na instalação."),
  series: () => grelha("Séries", "tv", estado.series, "Ainda não há séries. Copia-as para a pasta das séries que escolheste na instalação (uma pasta por série)."),
  "para-ver"() {
    const l = estado.paraVer;
    return `<div class="pagina"><div class="cab-pag"><div><div class="eti">${ic("marcador", 14)}A tua lista</div><h1>Para ver</h1></div>
      <div class="resumo"><span><b>${l.length}</b> guardados</span><span><b>${l.filter((f) => f.noDisco).length}</b> no disco</span></div></div>
      ${l.length ? `<div class="grelha-c">${l.map((f) => `<button class="cartaz" data-acao="${f.noDisco ? "abrir" : "para-ver"}" data-id="${f.noDisco?.Id || f.id}">
        <span class="img">${f.cover_url ? `<img src="${esc(f.cover_url)}" alt="" loading="lazy">` : ""}${f.noDisco ? `<i class="selo">${ic("ok", 12)}No disco</i>` : ""}</span>
        <span class="nome">${esc(f.title)}</span><em>${esc((f.tags || []).slice(0, 2).join(" · "))}</em></button>`).join("")}</div>`
      : `<p class="nada">A lista não respondeu.</p>`}</div>`;
  },
  definicoes() {
    return `<div class="pagina defs"><div class="cab-pag"><div><div class="eti">${ic("definicoes", 14)}Conta de ${esc(sessao.nome)}</div><h1>Definições</h1></div></div>
      <section><h2>${ic("pincel", 18)}Skin</h2><p class="ajuda">Muda o aspecto da app. Fica guardada na tua conta e segue-te para o telemóvel.</p>
        <div class="skins">${ORDEM.map((k) => `<button class="skin ${estado.skin === k ? "on" : ""}" data-acao="skin" data-skin="${k}">
          <span class="prev pv-skin pv-${k}">${previsaoSkin(k)}</span>
          <span class="tx"><b>${SKINS[k].nome}</b><span>${SKINS[k].descricao}</span></span>
          <span class="marca-on">${estado.skin === k ? ic("ok", 16) + "Em uso" : "Usar"}</span></button>`).join("")}</div></section>
      <section><h2>${ic("musica", 18)}Desenho da música</h2><p class="ajuda">Como se arrumam os álbuns, os artistas e as músicas, e o aspecto do leitor. As cores vêm da skin.</p>
        <div class="skins">${Object.entries(musica.ESTILOS_MUSICA).map(([k, e]) => `<button class="skin ${estado.estiloMusica === k ? "on" : ""}" data-acao="estilo-musica" data-estilo="${k}">
          <span class="prev m-prev m-prev-${k}">${previsao(k)}</span>
          <span class="tx"><b>${e.nome}${k === "montra" ? " <small>por defeito</small>" : ""}</b><span>${e.descricao}</span></span>
          <span class="marca-on">${estado.estiloMusica === k ? ic("ok", 16) + "Em uso" : "Usar"}</span></button>`).join("")}</div></section>
      <section><h2>${ic("onda", 18)}Visual da música</h2><p class="ajuda">O que mexe com o som no leitor.</p>
        <div class="opcoes">${[["auto", `Da skin (${{ barras: "Barras", espelho: "Espelho", liquido: "Líquido" }[skin().visual]})`], ["barras", "Barras"], ["espelho", "Espelho"], ["liquido", "Líquido"]].map(([v, t]) =>
          `<button class="op ${estado.visual === v ? "on" : ""}" data-acao="visual" data-v="${v}">${t}</button>`).join("")}</div>
        <div class="amostra"><canvas data-vis></canvas></div></section>
      <section><h2>${ic("filme", 18)}Leitor de vídeo</h2><p class="ajuda">O aspecto do leitor quando vês um filme ou uma série. Fica guardado na tua conta.</p>
        <div class="skins">${Object.entries(ESTILOS).map(([k, e]) => `<button class="skin ${estado.estiloVideo === k ? "on" : ""}" data-acao="estilo-video" data-estilo="${k}">
          <span class="prev pv-leitor pv-l-${k}">${previsaoLeitor(k)}</span>
          <span class="tx"><b>${e.nome}${k === "cinema" ? " <small>por defeito</small>" : ""}</b><span>${e.descricao}</span></span>
          <span class="marca-on">${estado.estiloVideo === k ? ic("ok", 16) + "Em uso" : "Usar"}</span></button>`).join("")}</div></section>
      <section><h2>${ic("rosto", 18)}Face ID</h2>${faceId.possivel()
        ? `<p class="ajuda">Entra com a cara ou o dedo neste aparelho, sem escrever a senha.</p><div class="linha-def"><span>${faceId.activo() ? "Activo neste aparelho" : "Ainda não activado neste aparelho"}</span><button class="bt ${faceId.activo() ? "s" : "p"}" data-acao="activar-faceid">${ic("rosto", 16)}${faceId.activo() ? "Activar outra vez" : "Activar"}</button></div><p class="erro" id="erro-faceid"></p>`
        : `<p class="ajuda">O Face ID só funciona no endereço seguro do hub. Abre <a href="${ENDERECO_SEGURO}">${ENDERECO_SEGURO.replace("https://", "")}</a>, entra uma vez com a senha e activa-o aqui.</p>`}</section>
      <section><h2>${ic("amigos", 18)}Conta</h2><div class="linha-def"><span>Entraste como <b>${esc(sessao.nome)}</b></span><button class="bt s" data-acao="sair">${ic("sair", 16)}Sair</button></div></section></div>`;
  },
};

// Desenhos pequenos das skins e dos leitores de vídeo, em HTML (sem imagens: nada da biblioteca de ninguém aparece).
function previsaoSkin(k) {
  const q = (n, c = "") => Array.from({ length: n }, () => `<i class="${c}"></i>`).join("");
  if (k === "estante") return `<span class="pv-lado">${q(5)}</span><span class="pv-corpo"><b></b><span class="pv-duas"><span class="pv-cart">${q(1, "cap")}<span>${q(3)}</span></span><span class="pv-vinil"><u></u></span></span><span class="pv-fila">${q(6)}</span></span>`;
  if (k === "radio") return `<span class="pv-corpo"><span class="pv-orb"><u></u></span><span class="pv-fila">${q(5)}</span></span><span class="pv-lado dir">${q(5)}</span>`;
  return `<span class="pv-heroi"><b></b><span>${q(3)}</span></span><span class="pv-fila">${q(7)}</span>`;
}
function previsaoLeitor(k) {
  const q = (n) => Array.from({ length: n }, () => "<i></i>").join("");
  if (k === "vidro") return `<span class="pv-capsula"><u></u>${q(3)}</span>`;
  if (k === "sala") return `<span class="pv-ecra"><span class="pv-barra"><u></u></span></span><span class="pv-eps">${q(4)}</span>`;
  return `<span class="pv-ecra"><span class="pv-play"></span><span class="pv-barra"><u></u></span></span>`;
}

// Desenho pequeno de cada estilo da música, feito em HTML (sem imagens).
function previsao(k) {
  const q = (n) => Array.from({ length: n }, () => "<i></i>").join("");
  if (k === "gaveta") return `<span class="pv-l">A</span><span class="pv-g g7">${q(7)}</span><span class="pv-gav"><span class="pv-ls">${q(6)}</span><b></b></span><span class="pv-l">B</span><span class="pv-g g7">${q(7)}</span>`;
  if (k === "colunas") return `<span class="pv-cols">${q(3)}</span><span class="pv-dec"><b></b><span class="pv-g g6">${q(6)}</span></span><span class="pv-dec"><b></b><span class="pv-g g6">${q(6)}</span></span>`;
  return `<span class="pv-num">${q(3)}</span><span class="pv-g g5 grande">${q(10)}</span>`;
}

function grelha(nome, icone, itens, vazio) {
  return `<div class="pagina"><div class="cab-pag"><div><div class="eti">${ic(icone, 14)}Biblioteca</div><h1>${nome}</h1></div><div class="resumo"><span><b>${itens.length}</b> no disco</span></div></div>
    ${itens.length ? `<div class="grelha-c">${itens.map((f) => `<button class="cartaz" data-acao="abrir" data-id="${f.Id}"><span class="img">${cartaz(f)}${progresso(f) ? `<span class="prog"><i style="width:${(progresso(f) * 100).toFixed(1)}%"></i></span>` : ""}</span><span class="nome">${esc(titulo(f))}</span><em>${f.ProductionYear || ""}</em></button>`).join("")}</div>`
    : `<p class="nada">${vazio}</p>`}</div>`;
}

async function detalhe(id) {
  const i = await biblioteca.item(id);
  const eps = i.Type === "Series" ? await biblioteca.episodios(id) : [];
  const fundo = imagem(i, "Backdrop", 1080);
  const primeiro = eps.find((e) => !e.UserData?.Played) || eps[0];
  return `<div class="detalhe">${fundo ? `<div class="fundo"><img src="${fundo}" alt=""></div>` : ""}
    <div class="corpo"><span class="img poster">${cartaz(i)}</span><div class="tx">
      <a class="voltar" href="javascript:history.back()">${ic("voltar", 16)}Voltar</a>
      <h1>${esc(titulo(i))}</h1>
      <div class="meta">${[i.ProductionYear, duracao(i.RunTimeTicks), ...(i.Genres || []).slice(0, 3)].filter(Boolean).map((t) => `<span class="tag">${esc(t)}</span>`).join("")}${i.CommunityRating ? `<span class="tag">${ic("estrela", 12)}${i.CommunityRating.toFixed(1).replace(".", ",")}</span>` : ""}</div>
      ${i.Overview ? `<p>${esc(i.Overview)}</p>` : ""}
      ${(i.People || []).filter((p) => p.Type === "Director").slice(0, 2).map((p) => `<p class="quem">Realização: ${esc(p.Name)}</p>`).join("")}
      <div class="bts">${i.Type === "Series" ? (primeiro ? `<button class="bt p" data-acao="ver" data-id="${primeiro.Id}">${ic("play", 18)}${esc(titulo(primeiro))}</button>` : "")
        : `<button class="bt p" data-acao="ver" data-id="${i.Id}">${ic("play", 18)}${progresso(i) ? `Continuar · faltam ${falta(i)}` : "Ver agora"}</button>${progresso(i) ? `<button class="bt s" data-acao="ver" data-id="${i.Id}" data-inicio="1">Desde o início</button>` : ""}`}</div>
      ${eps.length ? `<h2>${ic("tv", 18)}Episódios</h2><div class="eps">${eps.map((e) => `<button class="ep" data-acao="ver" data-id="${e.Id}"><b>${e.ParentIndexNumber ? `T${e.ParentIndexNumber} · ` : ""}E${e.IndexNumber || "?"}</b><span>${esc(e.Name)}</span><em>${duracao(e.RunTimeTicks)}</em>${progresso(e) ? `<span class="prog"><i style="width:${(progresso(e) * 100).toFixed(1)}%"></i></span>` : ""}</button>`).join("")}</div>` : ""}
    </div></div></div>`;
}

async function navegar() {
  paragens.forEach((p) => p()); paragens = [];
  const rota = location.hash || "#/";
  if (!sessao.token && rota !== "#/entrar") { location.hash = "#/entrar"; return; }
  document.body.classList.toggle("sem-sessao", rota === "#/entrar");
  if (rota === "#/entrar") { vista.innerHTML = rotas.entrar(); ligarEntrar(); if (faceId.possivel()) faceId.preparar("entrar"); return; }
  if (!estado.carregado) {
    vista.innerHTML = `<div class="a-carregar">${ic("disco", 28)}<span>A abrir a biblioteca…</span></div>`;
    try {
      const pref = await preferencias.ler();
      if (pref.skin) aplicarSkin(pref.skin);
      if (pref.visual) { estado.visual = pref.visual; localStorage.mhVisual = pref.visual; }
      if (pref.leitor && ESTILOS[pref.leitor]) { estado.estiloVideo = pref.leitor; localStorage.mhLeitor = pref.leitor; }
      if (pref.musica && musica.ESTILOS_MUSICA[pref.musica]) { estado.estiloMusica = pref.musica; localStorage.mhMusica = pref.musica; }
      await carregar();
    } catch (e) { vista.innerHTML = `<div class="a-carregar">${ic("info", 28)}<span>O Jellyfin não respondeu. ${esc(e.message)}</span></div>`; return; }
  }
  casca();
  let html;
  musica.m.estilo = estado.estiloMusica;
  if (rota.startsWith("#/item/")) html = await detalhe(rota.slice(7));
  else if (rota.startsWith("#/musica")) html = musica.ecra(rota);
  else html = (rotas[{ "#/": "inicio", "#/filmes": "filmes", "#/series": "series", "#/para-ver": "para-ver", "#/definicoes": "definicoes" }[rota] || "inicio"])();
  vista.innerHTML = html;
  if (rota === "#/definicoes" && faceId.possivel()) faceId.preparar("registo");
  if (!manterScroll) { vista.scrollTop = 0; window.scrollTo(0, 0); }
  ligarVisuais(vista);
  if (rota.startsWith("#/musica")) musica.depois(redesenhar);
}
// Volta a desenhar o ecrã actual sem saltar para o topo (procura, filtros, mais linhas).
let manterScroll = false;
async function redesenhar() { const y = window.scrollY; manterScroll = true; try { await navegar(); } finally { manterScroll = false; } window.scrollTo(0, y); }

function ligarEntrar() {
  $("#f-entrar").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const d = new FormData(ev.target);
    $("#erro").textContent = "";
    try { await entrar(d.get("u").trim(), d.get("p")); estado.carregado = false; location.hash = "#/"; }
    catch { $("#erro").textContent = "Utilizador ou senha errados."; }
  });
}

// ---------- leitor cheio ----------
function abrirLeitor() {
  const l = $("#leitor-cheio");
  l.hidden = false; l.className = `lc-${estado.estiloMusica}`;
  l.innerHTML = musica.leitorCheio(controlos, barraTempo, tempos);
  ligarVisuais(l); musica.pintar(l);
}
function fecharLeitor() { const l = $("#leitor-cheio"); l.hidden = true; l.innerHTML = ""; }

// ---------- vídeo ----------
let video = null;
async function ver(id, doInicio) {
  leitor.tocando && leitor.alternar();
  video = await abrirVideo(id, { doInicio, estilo: estado.estiloVideo, aoFechar: () => { video = null; estado.carregado = false; navegar(); } });
}

// ---------- acções ----------
const acoes = {
  async "tocar-faixa"(b) { const i = estado.faixas.findIndex((f) => f.Id === b.dataset.id); leitor.tocarLista(estado.faixas, Math.max(0, i)); },
  "tocar-fila"(b) {
    const i = Number(b.dataset.i);
    if (leitor.fila.length) { leitor.pos = i; leitor.carregar(); leitor.alternar(); if (!leitor.tocando) leitor.alternar(); }
    else leitor.tocarLista(estado.faixas, i);
  },
  "tocar-tudo"() { leitor.aleatorio = false; leitor.tocarLista(estado.faixas, 0); },
  "tocar-aleatorio"() { const l = estado.faixas.slice().sort(() => Math.random() - 0.5); leitor.tocarLista(l, 0); },
  "tocar-artista"(b) { leitor.tocarLista(estado.faixas.filter((f) => artistaDe(f) === b.dataset.nome), 0); },
  "m-tocar"(b) { leitor.aleatorio = false; leitor.tocarLista(musica.listaDe(b.dataset.ctx), Number(b.dataset.i || 0)); },
  "m-aleatorio"(b) { const l = musica.listaDe(b.dataset.ctx).slice().sort(() => Math.random() - 0.5); leitor.tocarLista(l, 0); },
  "m-album"(b) {
    if (estado.estiloMusica !== "gaveta") { location.hash = `#/musica/album/${encodeURIComponent(b.dataset.k)}`; return; }
    musica.m.gaveta = musica.m.gaveta === b.dataset.k ? "" : b.dataset.k;
    document.querySelectorAll(".m-alb.aberto").forEach((x) => x.classList.remove("aberto"));
    if (musica.m.gaveta) b.classList.add("aberto");
    musica.porGaveta();
  },
  "m-fechar-gaveta"() { musica.m.gaveta = ""; document.querySelectorAll(".m-alb.aberto").forEach((x) => x.classList.remove("aberto")); musica.porGaveta(); },
  "m-ordem"(b) { musica.m.ordem = b.dataset.o; redesenhar(); },
  "m-vista"(b) { musica.m.vistaMus = b.dataset.v; musica.m.limite = 200; redesenhar(); },
  "m-col"(b) { const c = musica.m.col; c[b.dataset.c] = b.dataset.v; if (b.dataset.c === "artista") c.album = ""; musica.m.limite = 200; redesenhar(); },
  "m-letra"(b) { musica.irParaLetra(b.dataset.l, redesenhar); },
  async "estilo-musica"(b) { estado.estiloMusica = b.dataset.estilo; localStorage.mhMusica = estado.estiloMusica; musica.m.gaveta = ""; await preferencias.gravar({ musica: estado.estiloMusica }); navegar(); },
  alternar() { leitor.alternar(); },
  seguinte() { leitor.seguinte(); },
  anterior() { leitor.anterior(); },
  aleatorio() { leitor.alternarAleatorio(); },
  repetir() { leitor.ciclarRepetir(); },
  "abrir-leitor"() { abrirLeitor(); },
  "fechar-leitor"() { fecharLeitor(); },
  favorito(b) { if (leitor.faixa) { const sim = !b.classList.contains("liga"); biblioteca.favorito(leitor.faixa.Id, sim); b.classList.toggle("liga", sim); } },
  abrir(b) { location.hash = `#/item/${b.dataset.id}`; },
  ver(b) { ver(b.dataset.id, b.dataset.inicio === "1"); },
  "fechar-video"() { video?.fechar(); },
  "para-ver"() { alert("Este filme está na tua lista mas ainda não está no disco. Copia o ficheiro para a pasta dos filmes e aparece aqui sozinho."); },
  modo(b) { estado.modo = b.dataset.modo; navegar(); },
  humor(b) { estado.humor = b.dataset.nome; navegar(); },
  ir(b) { fecharLeitor(); location.hash = b.dataset.para; },
  async skin(b) { aplicarSkin(b.dataset.skin); estado.modo = b.dataset.skin === "radio" ? "ouvir" : "ver"; await preferencias.gravar({ skin: estado.skin }); navegar(); },
  async visual(b) { estado.visual = b.dataset.v; localStorage.mhVisual = estado.visual; await preferencias.gravar({ visual: estado.visual }); navegar(); },
  async "entrar-faceid"() {
    $("#erro").textContent = "";
    try { await faceId.entrar(); estado.carregado = false; location.hash = "#/"; }
    catch (e) { faceId.preparar("entrar"); $("#erro").textContent = e.name === "NotAllowedError" ? "O Face ID foi cancelado ou não abriu. Toca outra vez." : (e.message || "Não deu para entrar com Face ID."); }
  },
  async "activar-faceid"() {
    $("#erro-faceid").textContent = "";
    try { await faceId.activar(); navegar(); }
    catch (e) { faceId.preparar("registo"); $("#erro-faceid").textContent = e.name === "InvalidStateError" ? "Já está activo neste aparelho." : e.name === "NotAllowedError" ? "O Face ID foi cancelado ou não abriu. Toca outra vez." : (e.message || "Não deu para activar."); }
  },
  async "estilo-video"(b) { estado.estiloVideo = b.dataset.estilo; localStorage.mhLeitor = estado.estiloVideo; await preferencias.gravar({ leitor: estado.estiloVideo }); navegar(); },
  async sair() { await sair(); estado.carregado = false; location.hash = "#/entrar"; },
};

document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-acao]");
  if (!b || b.tagName === "INPUT") return;
  const f = acoes[b.dataset.acao];
  if (f) { ev.preventDefault(); f(b); }
});
// ---------- botão direito ----------
// Em filmes, séries, episódios e faixas o botão direito (ou segurar o dedo) abre um menu com as acções desse item.
const ALVO_MENU = '[data-acao="abrir"][data-id],[data-acao="ver"][data-id],[data-acao="tocar-faixa"],[data-acao="tocar-fila"],[data-acao="m-tocar"][data-id]';
async function refrescar(texto) {
  const y = window.scrollY; estado.carregado = false; await navegar(); window.scrollTo(0, y); avisar(texto);
}
async function acharItem(b) {
  if (b.dataset.acao === "tocar-fila") return (leitor.fila.length ? leitor.fila : estado.faixas)[Number(b.dataset.i)];
  const id = b.dataset.id, listas = [estado.filmes, estado.series, estado.continuar, estado.faixas];
  for (const l of listas) { const f = l.find((x) => x.Id === id); if (f) return f; }
  return biblioteca.item(id).catch(() => null);
}
function itensDoMenu(f) {
  const fav = !!f.UserData?.IsFavorite, visto = !!f.UserData?.Played;
  const favorito = { rotulo: fav ? "Tirar dos favoritos" : "Juntar aos favoritos", icone: "coracao", on: fav,
    fazer: async () => { await biblioteca.favorito(f.Id, !fav); (f.UserData ||= {}).IsFavorite = !fav; avisar(fav ? "Tirado dos favoritos" : "Juntado aos favoritos"); } };
  if (f.Type === "Audio") return [
    { rotulo: "Tocar agora", icone: "play", fazer: () => { const i = estado.faixas.findIndex((x) => x.Id === f.Id); i >= 0 ? leitor.tocarLista(estado.faixas, i) : leitor.tocarLista([f], 0); } },
    { rotulo: "Tocar a seguir", icone: "seguinte", fazer: () => { leitor.porASeguir(f); avisar("Toca a seguir"); } },
    { rotulo: "Pôr no fim da fila", icone: "lista", fazer: () => { leitor.porNoFim(f); avisar("No fim da fila"); } },
    ...(artistaDe(f) !== "Sem artista" ? [{ rotulo: `Tocar só ${artistaDe(f)}`, icone: "amigos", fazer: () => leitor.tocarLista(estado.faixas.filter((x) => artistaDe(x) === artistaDe(f)), 0) }] : []),
    "-", favorito];
  const itens = [];
  if (f.Type !== "Series") {
    itens.push({ rotulo: progresso(f) ? "Continuar" : "Ver agora", nota: progresso(f) ? `faltam ${falta(f)}` : "", icone: "play", fazer: () => ver(f.Id, false) });
    if (progresso(f)) itens.push({ rotulo: "Ver desde o início", icone: "recuar", fazer: () => ver(f.Id, true) });
  }
  if (f.Type !== "Episode" && !location.hash.startsWith(`#/item/${f.Id}`)) itens.push({ rotulo: "Abrir a ficha", icone: "info", fazer: () => { location.hash = `#/item/${f.Id}`; } });
  itens.push("-",
    { rotulo: visto ? "Marcar como por ver" : f.Type === "Series" ? "Marcar a série como vista" : "Marcar como visto", icone: "ok", on: visto,
      fazer: async () => { await biblioteca.visto(f.Id, !visto); refrescar(visto ? "Marcado como por ver" : "Marcado como visto"); } },
    favorito);
  return itens;
}
async function menuDoItem(b, x, y) {
  const f = await acharItem(b); if (!f) return;
  abrirMenu(x, y, itensDoMenu(f), { titulo: f.Type === "Audio" ? f.Name : titulo(f) });
}
document.addEventListener("contextmenu", (ev) => {
  const b = ev.target.closest(ALVO_MENU);
  if (!b || ev.target.closest(".vp")) return; // no leitor de vídeo há um menu próprio
  ev.preventDefault(); menuDoItem(b, ev.clientX, ev.clientY);
});
toqueLongo(ALVO_MENU, (b, x, y) => { if (!b.closest(".vp")) menuDoItem(b, x, y); });

// O visual das barras é também a barra de progresso: tocar ou arrastar nele salta para essa parte da música.
let arrastoVisual = null;
function saltarPeloVisual(ev, c) {
  const r = c.getBoundingClientRect();
  const f = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
  if (leitor.duracao) { leitor.irPara(f * leitor.duracao); ouvinte.tempo(); }
}
document.addEventListener("pointerdown", (ev) => {
  const c = ev.target.closest("canvas[data-vis]");
  if (!c || c.dataset.vis === "liquido" || !leitor.faixa) return;
  ev.preventDefault(); arrastoVisual = c; c.setPointerCapture?.(ev.pointerId); saltarPeloVisual(ev, c);
});
document.addEventListener("pointermove", (ev) => { if (arrastoVisual) saltarPeloVisual(ev, arrastoVisual); });
document.addEventListener("pointerup", () => { arrastoVisual = null; });
document.addEventListener("pointercancel", () => { arrastoVisual = null; });

document.addEventListener("input", (ev) => {
  if (ev.target.dataset.acao === "buscar") leitor.irPara((ev.target.value / 1000) * leitor.duracao);
});
document.addEventListener("keydown", (ev) => {
  if (ev.target.tagName === "INPUT") return;
  if (ev.code === "Space" && leitor.faixa && $("#video").hidden) { ev.preventDefault(); leitor.alternar(); }
  if (ev.key === "Escape") { fecharLeitor(); video?.fechar(); if (musica.m.gaveta) acoes["m-fechar-gaveta"](); }
});

// Quando o leitor muda, redesenha só o que mostra música (sem recarregar a página toda).
const ouvinte = () => {
  if (!$("#leitor-cheio").hidden) abrirLeitor();
  barraLeitor();
  if ((location.hash || "").startsWith("#/musica")) musica.marcarTocar();
  if ((location.hash || "#/") === "#/" && sessao.token && estado.carregado) {
    const y = window.scrollY; vista.innerHTML = rotas.inicio(); ligarVisuais(vista); window.scrollTo(0, y);
  }
};
ouvinte.tempo = () => {
  for (const s of document.querySelectorAll("[data-tempo]")) s.textContent = fmt(leitor.tempo);
  for (const r of document.querySelectorAll('input[data-acao="buscar"]')) if (document.activeElement !== r) r.value = leitor.duracao ? Math.round((leitor.tempo / leitor.duracao) * 1000) : 0;
};
leitor.aoMudar(ouvinte);

aplicarSkin(estado.skin);
if (estado.skin === "radio") estado.modo = "ouvir";
window.addEventListener("hashchange", navegar);
let esperaGaveta;
window.addEventListener("resize", () => { clearTimeout(esperaGaveta); esperaGaveta = setTimeout(musica.porGaveta, 150); });
navegar();
