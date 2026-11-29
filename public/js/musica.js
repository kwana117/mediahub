// Música como biblioteca, ao estilo do iTunes: álbuns, artistas e músicas, e o leitor cheio.
// Três desenhos escolhidos em Definições (Montra por defeito, Gaveta, Colunas); cores e letras vêm da skin.
import { biblioteca, imagem } from "./api.js";
import { leitor, artistaDe, fmt } from "./audio.js";
import { ic, esc, capaGerada, normalizar } from "./ui.js";

export const ESTILOS_MUSICA = {
  montra: { nome: "Montra", descricao: "Capas grandes, o álbum abre numa página com a cor da capa. Como a app Música." },
  gaveta: { nome: "Gaveta", descricao: "Capas por letra, o álbum abre por baixo da capa. Como o iTunes 11." },
  colunas: { nome: "Colunas", descricao: "Álbuns por década e músicas filtradas em colunas. Como o iTunes antigo." },
};

export const m = {
  estilo: "montra", albuns: [], porChave: new Map(), artistas: [], porArtista: new Map(), faixas: [], soltas: [],
  ordem: "az", filtro: "", vistaMus: "todas", gaveta: "", limite: 200, col: { artista: "", album: "", genero: "" },
};

// ---------- dados ----------
// "Barulhinho Bom (Disc 2)", "Cd 2 - Cheap Thrills" e "Assini (CD)" juntam-se ao álbum de que fazem parte.
const DISCO_FIM = /\s*[([]\s*(?:disc|disco|cd)\s*(\d*)\s*[)\]]\s*$/i, DISCO_INI = /^\s*cd\s*(\d+)\s*[-–]\s*/i;
function semDisco(nome = "") {
  let d = 0, n = nome;
  const a = n.match(DISCO_FIM); if (a) { d = Number(a[1]) || 0; n = n.replace(DISCO_FIM, ""); }
  const b = n.match(DISCO_INI); if (b) { d = Number(b[1]) || 0; n = n.replace(DISCO_INI, ""); }
  return { nome: n.trim() || nome, disco: d };
}
// Arruma pelo nome sem "O", "Os", "The" à frente, como o iTunes.
export const chave = (s = "") => normalizar(s).replace(/^(the|os|as|o|a|el|la|los|le|les)\s+/, "");
const artistaAlbum = (a) => (a.AlbumArtist || a.AlbumArtists?.[0]?.Name || a.Artists?.[0] || "Vários artistas").trim();
const seg = (f) => Math.round((f.RunTimeTicks || 0) / 1e7);

export async function carregar() {
  const base = "Recursive=true&SortBy=SortName&SortOrder=Ascending&EnableImageTypes=Primary";
  const [ra, rf] = await Promise.all([
    biblioteca.pedirItens(`IncludeItemTypes=MusicAlbum&${base}&Fields=ProductionYear,Genres,DateCreated,AlbumArtist,AlbumArtists&Limit=10000`),
    biblioteca.pedirItens(`IncludeItemTypes=Audio&${base}&Fields=Genres,ProductionYear,DateCreated,AlbumArtist,Artists,Album,AlbumId&Limit=50000`),
  ]);
  const porId = new Map(), porChave = new Map();
  for (const a of ra.Items) {
    const { nome, disco } = semDisco(a.Name), art = artistaAlbum(a), k = normalizar(art) + "|" + normalizar(nome);
    let al = porChave.get(k);
    if (!al) porChave.set(k, al = { chave: k, nome, artista: art, ano: a.ProductionYear || 0, generos: a.Genres || [], criado: a.DateCreated || "", capa: null, faixas: [] });
    if (!al.capa && a.ImageTags?.Primary) al.capa = a;
    if (!al.ano && a.ProductionYear) al.ano = a.ProductionYear;
    if ((a.DateCreated || "") > al.criado) al.criado = a.DateCreated;
    porId.set(a.Id, { al, disco });
  }
  const soltas = [];
  for (const f of rf.Items) {
    const x = f.AlbumId && porId.get(f.AlbumId);
    if (!x) { soltas.push(f); continue; }
    f._disco = f.ParentIndexNumber || x.disco || 1;
    x.al.faixas.push(f);
  }
  for (const al of porChave.values()) {
    al.faixas.sort((a, b) => a._disco - b._disco || (a.IndexNumber || 999) - (b.IndexNumber || 999) || chave(a.Name).localeCompare(chave(b.Name)));
    // A mesma faixa copiada duas vezes (mesmo nome e mesma duração) aparece uma vez só.
    const vistas = new Set();
    al.faixas = al.faixas.filter((f) => { const k = normalizar(f.Name) + "|" + Math.round(seg(f) / 3); if (vistas.has(k)) return false; vistas.add(k); return true; });
    al.discos = new Set(al.faixas.map((f) => f._disco)).size;
    al.segundos = al.faixas.reduce((t, f) => t + seg(f), 0);
    if (!al.generos.length) al.generos = al.faixas.find((f) => f.Genres?.length)?.Genres || [];
  }
  m.albuns = [...porChave.values()].filter((a) => a.faixas.length);
  m.porChave = new Map(m.albuns.map((a) => [a.chave, a]));
  m.soltas = soltas;
  m.faixas = m.albuns.flatMap((a) => a.faixas).concat(soltas).sort((a, b) => chave(a.Name).localeCompare(chave(b.Name)));
  const arts = new Map();
  const doArtista = (nome) => { const k = chave(nome); let x = arts.get(k); if (!x) arts.set(k, x = { nome, k, albuns: [], soltas: [] }); return x; };
  for (const a of m.albuns) doArtista(a.artista).albuns.push(a);
  // Faixas soltas só entram num artista quando têm a etiqueta de artista (o nome do ficheiro não chega).
  for (const f of soltas) { const a = (f.AlbumArtist || f.Artists?.[0] || "").trim(); if (a) doArtista(a).soltas.push(f); }
  for (const x of arts.values()) { x.albuns.sort((a, b) => (a.ano || 9999) - (b.ano || 9999)); x.n = x.albuns.reduce((t, a) => t + a.faixas.length, 0) + x.soltas.length; }
  m.artistas = [...arts.values()].sort((a, b) => a.k.localeCompare(b.k));
  m.porArtista = arts;
  return m.faixas;
}

// ---------- peças ----------
const plural = (n, um, varios) => `${n.toLocaleString("pt-PT")} ${n === 1 ? um : varios}`;
const minutos = (s) => { const mm = Math.round(s / 60); return mm >= 60 ? `${Math.floor(mm / 60)} h ${mm % 60} min` : `${mm} min`; };
const url = (k) => encodeURIComponent(k);
export const albumDe = (f) => m.albuns.find((a) => a.faixas.includes(f));
function capaAlbum(a, raio = 8) {
  const src = a?.capa ? imagem(a.capa, "Primary", 480) : "";
  return `<span class="m-capa" style="border-radius:${raio}px">${capaGerada(a?.nome || "?", "100%", raio)}${src ? `<img src="${src}" alt="" loading="lazy" onerror="this.remove()">` : ""}</span>`;
}
const capaDaFaixa = (f, raio = 6) => { const a = albumDe(f); return a ? capaAlbum(a, raio) : `<span class="m-capa sem" style="border-radius:${raio}px">${ic("musica", 16)}</span>`; };
const aTocar = (f) => leitor.faixa?.Id === f.Id;
const onda = () => leitor.tocando ? `<span class="mini-onda"><i></i><i></i><i></i></span>` : ic("som", 16);

function cartao(a) {
  return `<button class="m-alb ${m.gaveta === a.chave ? "aberto" : ""}" data-acao="m-album" data-k="${esc(a.chave)}" data-cor-k="${esc(a.chave)}">
    ${capaAlbum(a)}<b>${esc(a.nome)}</b><span>${esc(a.artista)}</span></button>`;
}

function separadores(on) {
  const t = [["#/musica", "grelha", "Álbuns"], ["#/musica/artistas", "amigos", "Artistas"], ["#/musica/musicas", "lista", "Músicas"]];
  return `<nav class="m-sep">${t.map(([h, i, n]) => `<a href="${h}" class="${n === on ? "on" : ""}">${ic(i, 16)}<span>${n}</span></a>`).join("")}</nav>`;
}
const numeros = () => `<div class="m-num"><div><b>${m.albuns.length.toLocaleString("pt-PT")}</b><span>álbuns</span></div><div><b>${m.artistas.length.toLocaleString("pt-PT")}</b><span>artistas</span></div><div><b>${m.faixas.length.toLocaleString("pt-PT")}</b><span>músicas</span></div></div>`;
function cabecalho(titulo, on, extra = "") {
  return `<div class="m-cab"><div><div class="eti">${ic("musica", 14)}Biblioteca</div><h1>${titulo}</h1></div>${separadores(on)}${numeros()}</div>${extra}`;
}
const procura = (ph) => `<label class="m-procura">${ic("procurar", 16)}<input id="m-filtro" placeholder="${ph}" value="${esc(m.filtro)}" autocomplete="off"></label>`;
const btsTocar = (ctx) => `<button class="bt s" data-acao="m-aleatorio" data-ctx="${esc(ctx)}">${ic("aleatorio", 16)}<span>Aleatório</span></button><button class="bt p" data-acao="m-tocar" data-ctx="${esc(ctx)}">${ic("play", 16)}<span>Tocar</span></button>`;
const linhaFaixa = (f, i, ctx, comCapa) => `<button class="m-fx ${aTocar(f) ? "on" : ""}" data-acao="m-tocar" data-ctx="${esc(ctx)}" data-i="${i}" data-id="${f.Id}" data-n="${f.IndexNumber || i + 1}">
  ${comCapa ? capaDaFaixa(f) : `<span class="n">${aTocar(f) ? onda() : f.IndexNumber || i + 1}</span>`}
  <span class="tt"><b>${esc(f.Name)}</b>${comCapa ? `<span>${esc(artistaDe(f))}</span>` : ""}</span><em>${fmt(seg(f))}</em></button>`;

function faixasDoAlbum(a, ctx) {
  let html = "", disco = 0;
  a.faixas.forEach((f, i) => {
    if (a.discos > 1 && f._disco !== disco) { disco = f._disco; html += `<div class="m-disco">${ic("disco", 14)}Disco ${disco}</div>`; }
    html += linhaFaixa(f, i, ctx);
  });
  return html;
}
const meta = (a) => [a.ano || "", plural(a.faixas.length, "música", "músicas"), minutos(a.segundos), a.generos[0] || ""].filter(Boolean).map((t) => `<span class="tag">${esc(t)}</span>`).join("");

// ---------- listas que se tocam ----------
export function listaDe(ctx) {
  const [t, v] = ctx.split(/:(.*)/s);
  if (t === "album") return m.porChave.get(v)?.faixas || [];
  if (t === "artista") { const x = m.porArtista.get(v); return x ? x.albuns.flatMap((a) => a.faixas).concat(x.soltas) : []; }
  if (t === "musicas") return musicasFiltradas();
  if (t === "colunas") return colunasFiltradas();
  return m.faixas;
}

// ---------- ÁLBUNS ----------
function ordenados() {
  const l = m.albuns.slice();
  if (m.ordem === "recentes") l.sort((a, b) => b.criado.localeCompare(a.criado));
  else if (m.ordem === "artista") l.sort((a, b) => chave(a.artista).localeCompare(chave(b.artista)) || (a.ano - b.ano));
  else if (m.ordem === "ano") l.sort((a, b) => (b.ano || 0) - (a.ano || 0));
  else l.sort((a, b) => chave(a.nome).localeCompare(chave(b.nome)));
  const q = normalizar(m.filtro);
  return q ? l.filter((a) => normalizar(a.nome + " " + a.artista).includes(q)) : l;
}
const ordens = () => `<div class="m-ordem">${[["az", "A a Z"], ["artista", "Artista"], ["ano", "Ano"], ["recentes", "Recentes"]].map(([k, t]) =>
  `<button class="chip ${m.ordem === k ? "on" : ""}" data-acao="m-ordem" data-o="${k}">${t}</button>`).join("")}</div>`;

function albuns() {
  const l = ordenados();
  const barra = `<div class="m-ferr">${procura("Procurar álbum ou artista")}${m.estilo === "colunas" ? "" : ordens()}<div class="m-bts">${btsTocar("todas")}</div></div>`;
  let corpo;
  if (!l.length) corpo = `<p class="nada">Nada encontrado.</p>`;
  else if (m.estilo === "gaveta") {
    // Prateleiras por letra (ou por artista/ano, conforme a ordem escolhida).
    const grupo = (a) => m.ordem === "ano" ? (a.ano ? String(a.ano) : "Sem ano") : m.ordem === "artista" ? a.artista : m.ordem === "recentes" ? "" : (chave(a.nome)[0] || "#").toUpperCase().replace(/[^A-Z]/, "#");
    corpo = grupos(l, grupo).map(([g, xs]) => `${g ? `<div class="m-letra">${esc(g)}</div>` : ""}<div class="m-grelha">${xs.map(cartao).join("")}</div>`).join("");
  } else if (m.estilo === "colunas") {
    const dec = (a) => a.ano > 1900 ? `${Math.floor(a.ano / 10) * 10}` : "";
    const ano = (a) => (a.ano > 1900 ? a.ano : 9999);
    const gs = grupos(l.slice().sort((a, b) => ano(a) - ano(b)), dec);
    corpo = gs.map(([g, xs]) => `<section class="m-dec"><div class="rot"><b>${g ? `${g.slice(2)}s` : "?"}</b><span>${g ? `anos ${g.slice(2)}` : "sem ano"} · ${plural(xs.length, "álbum", "álbuns")}</span></div><div class="m-grelha">${xs.map(cartao).join("")}</div></section>`).join("");
  } else corpo = `<div class="m-grelha">${l.map(cartao).join("")}</div>`;
  return `<div class="pagina musica m-${m.estilo}">${cabecalho("Álbuns", "Álbuns", barra)}${corpo}</div>`;
}
function grupos(l, f) {
  const out = []; let atual;
  for (const x of l) { const g = f(x); if (!atual || atual[0] !== g) out.push(atual = [g, []]); atual[1].push(x); }
  return out;
}

// Gaveta: o álbum abre logo abaixo da fila onde está a capa.
function gaveta(a) {
  const ctx = "album:" + a.chave;
  return `<div class="m-gav" data-cor-k="${esc(a.chave)}"><div class="tx"><h2>${esc(a.nome)}</h2>
    <div class="sub"><a href="#/musica/artista/${url(chave(a.artista))}">${esc(a.artista)}</a>${a.ano ? ` · ${a.ano}` : ""} · ${plural(a.faixas.length, "música", "músicas")} · ${minutos(a.segundos)}</div>
    <div class="cols">${faixasDoAlbum(a, ctx)}</div>
    <div class="bts">${btsTocar(ctx)}<a class="bt s" href="#/musica/album/${url(a.chave)}">${ic("seta", 16)}<span>Abrir</span></a></div></div>
    <div class="capa">${capaAlbum(a, 8)}</div><button class="fechar" data-acao="m-fechar-gaveta" aria-label="Fechar">${ic("fechar", 18)}</button></div>`;
}
export function porGaveta() {
  const g = document.querySelector(".m-gav"); g?.remove();
  if (!m.gaveta || m.estilo !== "gaveta") return;
  const a = m.porChave.get(m.gaveta), c = document.querySelector(`.m-alb[data-k="${CSS.escape(m.gaveta)}"]`);
  if (!a || !c) return;
  let ult = c;
  for (let n = c.nextElementSibling; n && n.offsetTop === c.offsetTop; n = n.nextElementSibling) ult = n;
  ult.insertAdjacentHTML("afterend", gaveta(a));
  const nova = document.querySelector(".m-gav");
  nova.style.setProperty("--x", `${c.offsetLeft - c.parentElement.offsetLeft + c.offsetWidth / 2 - 10}px`);
  pintar(nova);
  const r = nova.getBoundingClientRect();
  if (r.bottom > innerHeight - 96 || r.top < 0) scrollBy({ top: r.top - c.getBoundingClientRect().height - 120, behavior: "smooth" });
}

// ---------- ÁLBUM ABERTO ----------
function album(k) {
  const a = m.porChave.get(k);
  if (!a) return `<div class="pagina"><p class="nada">Este álbum já não está na biblioteca.</p></div>`;
  const ctx = "album:" + a.chave, outros = (m.porArtista.get(chave(a.artista))?.albuns || []).filter((x) => x !== a);
  const art = `<a class="m-art" href="#/musica/artista/${url(chave(a.artista))}">${esc(a.artista)}</a>`;
  const mais = outros.length ? `<section class="m-mais"><h2>${ic("disco", 18)}Mais de ${esc(a.artista)}</h2><div class="m-grelha">${outros.slice(0, 12).map(cartao).join("")}</div></section>` : "";
  const voltar = `<a class="m-voltar" href="javascript:history.back()">${ic("voltar", 16)}<span>Voltar</span></a>`;
  if (m.estilo === "colunas") {
    return `<div class="musica m-colunas m-split" data-cor-k="${esc(a.chave)}"><div class="palco"><canvas data-vis="liquido"></canvas>${capaAlbum(a, 24)}</div>
      <div class="lista">${voltar}<div class="eti">${a.ano ? `Anos ${String(Math.floor(a.ano / 10) * 10).slice(2)} · ` : ""}Álbum</div><h1>${esc(a.nome)}</h1>${art}
      <div class="m-meta">${meta(a)}<div class="m-bts">${btsTocar(ctx)}</div></div>${barrasDuracao(a, ctx)}${mais}</div></div>`;
  }
  return `<div class="musica m-${m.estilo} m-albumpag" data-cor-k="${esc(a.chave)}"><div class="m-heroi"></div><div class="pagina">${voltar}
    <div class="m-topo">${capaAlbum(a, 12)}<div><div class="eti">Álbum${a.ano ? ` · ${a.ano}` : ""}</div><h1>${esc(a.nome)}</h1>${art}
    <div class="m-meta">${meta(a)}</div><div class="m-bts">${btsTocar(ctx)}</div></div></div>
    <div class="m-faixas">${faixasDoAlbum(a, ctx)}</div>${mais}</div></div>`;
}
// Colunas: a duração de cada faixa em barra, para se ver de relance as longas.
function barrasDuracao(a, ctx) {
  const max = Math.max(...a.faixas.map(seg), 1);
  let disco = 0;
  return `<div class="m-faixas">${a.faixas.map((f, i) => {
    const d = a.discos > 1 && f._disco !== disco ? `<div class="m-disco">${ic("disco", 14)}Disco ${(disco = f._disco)}</div>` : "";
    return `${d}<button class="m-fx ${aTocar(f) ? "on" : ""}" data-acao="m-tocar" data-ctx="${esc(ctx)}" data-i="${i}" data-id="${f.Id}" data-n="${String(f.IndexNumber || i + 1).padStart(2, "0")}"><span class="n">${aTocar(f) ? onda() : String(f.IndexNumber || i + 1).padStart(2, "0")}</span>
      <span class="tt"><b>${esc(f.Name)}</b></span><span class="dur"><i style="width:${((seg(f) / max) * 100).toFixed(1)}%"></i></span><em>${fmt(seg(f))}</em></button>`;
  }).join("")}</div>`;
}

// ---------- ARTISTAS ----------
function artistas(k) {
  const q = normalizar(m.filtro);
  const l = q ? m.artistas.filter((x) => normalizar(x.nome).includes(q)) : m.artistas;
  const sel = k ? m.porArtista.get(k) : null;
  let letra = "";
  const lista = l.map((x) => {
    const L = (x.k[0] || "#").toUpperCase().replace(/[^A-Z]/, "#");
    const cab = L !== letra ? `<div class="m-l">${(letra = L)}</div>` : "";
    const capa = x.albuns[0] ? capaAlbum(x.albuns[0], 999) : `<span class="m-capa sem" style="border-radius:999px">${ic("amigos", 16)}</span>`;
    return `${cab}<a class="m-a ${sel === x ? "on" : ""}" href="#/musica/artista/${url(x.k)}">${capa}<span class="tt"><b>${esc(x.nome)}</b><span>${x.albuns.length ? plural(x.albuns.length, "álbum", "álbuns") + " · " : ""}${plural(x.n, "música", "músicas")}</span></span></a>`;
  }).join("");
  return `<div class="pagina musica m-${m.estilo} m-artistas ${sel ? "com-sel" : ""}">${cabecalho("Artistas", "Artistas")}
    <div class="m-duas"><div class="m-lista-art">${procura("Procurar artista")}${lista || `<p class="nada">Nada encontrado.</p>`}</div>
    <div class="m-art-det">${sel ? artista(sel) : `<p class="nada">${ic("amigos", 18)} Escolhe um artista.</p>`}</div></div></div>`;
}
function artista(x) {
  const ctx = "artista:" + x.k;
  const grupo = (a) => `<section class="m-grupo">${capaAlbum(a, 8)}<div><a class="m-gt" href="#/musica/album/${url(a.chave)}">${esc(a.nome)}</a>
    <div class="s">${[a.ano, plural(a.faixas.length, "música", "músicas"), minutos(a.segundos)].filter(Boolean).join(" · ")}</div>
    <div class="m-faixas">${faixasDoAlbum(a, "album:" + a.chave)}</div></div></section>`;
  const soltas = x.soltas.length ? `<section class="m-grupo"><span class="m-capa sem" style="border-radius:8px">${ic("musica", 24)}</span><div><span class="m-gt">Sem álbum</span><div class="s">${plural(x.soltas.length, "música", "músicas")}</div>
    <div class="m-faixas">${x.soltas.map((f, i) => linhaFaixa(f, x.albuns.reduce((t, a) => t + a.faixas.length, 0) + i, ctx)).join("")}</div></div></section>` : "";
  return `<a class="m-voltar so-tel" href="#/musica/artistas">${ic("voltar", 16)}<span>Artistas</span></a>
    <div class="m-art-cab"><div><div class="eti">Artista</div><h1>${esc(x.nome)}</h1></div>
    <div class="m-num"><div><b>${x.albuns.length}</b><span>álbuns</span></div><div><b>${x.n}</b><span>músicas</span></div></div><div class="m-bts">${btsTocar(ctx)}</div></div>
    ${x.albuns.map(grupo).join("")}${soltas}`;
}

// ---------- MÚSICAS ----------
function musicasFiltradas() {
  let l = m.vistaMus === "sem" ? m.soltas.slice().sort((a, b) => chave(a.Name).localeCompare(chave(b.Name))) : m.vistaMus === "fav" ? m.faixas.filter((f) => f.UserData?.IsFavorite) : m.faixas;
  const q = normalizar(m.filtro);
  return q ? l.filter((f) => normalizar(f.Name + " " + artistaDe(f) + " " + (f.Album || "")).includes(q)) : l;
}
function colunasFiltradas() {
  const c = m.col;
  let l = m.faixas;
  if (c.genero) l = l.filter((f) => (f.Genres || []).includes(c.genero));
  if (c.artista) { const x = m.porArtista.get(c.artista); const s = new Set(x ? x.albuns.flatMap((a) => a.faixas).concat(x.soltas) : []); l = l.filter((f) => s.has(f)); }
  if (c.album === "-") l = l.filter((f) => !albumDe(f)); else if (c.album) { const a = m.porChave.get(c.album); l = a ? a.faixas.filter((f) => l.includes(f)) : []; }
  const q = normalizar(m.filtro);
  return q ? l.filter((f) => normalizar(f.Name + " " + artistaDe(f)).includes(q)) : l;
}
const LETRAS = "#ABCDEFGHIJLMNOPQRSTUVXZ".split("");
const letraDe = (f) => (chave(f.Name)[0] || "#").toUpperCase().replace(/[^A-Z]/, "#");
function tabela(l, ctx) {
  const h = `<div class="m-tab-h"><span></span><span>Título</span><span>Artista</span><span>Álbum</span><span>${ic("relogio", 14)}</span></div>`;
  const linhas = l.slice(0, m.limite).map((f, i) => `<button class="m-lin ${aTocar(f) ? "on" : ""}" data-acao="m-tocar" data-ctx="${esc(ctx)}" data-i="${i}" data-id="${f.Id}" data-l="${letraDe(f)}">
    ${capaDaFaixa(f, 4)}<b>${esc(f.Name)}</b><span class="art">${esc(artistaDe(f))}</span><span class="alb ${f.Album ? "" : "sem"}">${esc(f.Album || "Sem álbum")}</span><em>${fmt(seg(f))}</em></button>`).join("");
  const resto = l.length > m.limite ? `<div class="m-mais-linhas" data-mais>${plural(l.length - m.limite, "música", "músicas")} por mostrar</div>` : "";
  return `<div class="m-tabela">${h}${linhas || `<p class="nada">Nada encontrado.</p>`}${resto}</div>`;
}
function musicas() {
  if (m.estilo === "colunas") return colunas();
  const l = musicasFiltradas();
  const chips = [["todas", "Todas", m.faixas.length], ["sem", "Sem álbum", m.soltas.length], ["fav", "Favoritas", m.faixas.filter((f) => f.UserData?.IsFavorite).length]]
    .map(([k, t, n]) => `<button class="chip ${m.vistaMus === k ? "on" : ""}" data-acao="m-vista" data-v="${k}">${k === "sem" ? ic("disco", 14) : k === "fav" ? ic("coracao", 14) : ""}${t}<em>${n.toLocaleString("pt-PT")}</em></button>`).join("");
  const az = m.vistaMus === "todas" && !m.filtro ? `<nav class="m-az">${LETRAS.map((x) => `<button data-acao="m-letra" data-l="${x}">${x}</button>`).join("")}</nav>` : "";
  return `<div class="pagina musica m-${m.estilo} m-musicas">${cabecalho("Músicas", "Músicas", `<div class="m-ferr">${procura("Procurar música, artista ou álbum")}<div class="m-ordem">${chips}</div><div class="m-bts">${btsTocar("musicas")}</div></div>`)}
    ${tabela(l, "musicas")}${az}</div>`;
}
// Colunas: artista, álbum e género lado a lado; a tabela por baixo mostra só o que ficou escolhido.
function colunas() {
  const c = m.col, l = colunasFiltradas();
  const it = (campo, v, t, n, on, extra = "") => `<button class="it ${on ? "on" : ""} ${v === "" ? "todos" : ""}" data-acao="m-col" data-c="${campo}" data-v="${esc(v)}">${extra}<span class="tx">${esc(t)}</span><em>${n.toLocaleString("pt-PT")}</em></button>`;
  const x = c.artista ? m.porArtista.get(c.artista) : null;
  const albs = x ? x.albuns : m.albuns.slice().sort((a, b) => chave(a.nome).localeCompare(chave(b.nome)));
  const generos = {}; for (const f of m.faixas) for (const g of f.Genres || []) generos[g] = (generos[g] || 0) + 1;
  const colA = it("artista", "", "Todos", m.faixas.length, !c.artista) + m.artistas.map((a) => it("artista", a.k, a.nome, a.n, c.artista === a.k)).join("");
  const colB = it("album", "", x ? `Todos de ${x.nome}` : "Todos", x ? x.n : m.faixas.length, !c.album) + albs.map((a) => it("album", a.chave, a.nome, a.faixas.length, c.album === a.chave, capaAlbum(a, 3))).join("")
    + (x ? (x.soltas.length ? it("album", "-", "Sem álbum", x.soltas.length, c.album === "-", ic("disco", 14)) : "") : it("album", "-", "Sem álbum", m.soltas.length, c.album === "-", ic("disco", 14)));
  const colG = it("genero", "", "Todos", m.faixas.length, !c.genero) + Object.entries(generos).sort((a, b) => b[1] - a[1]).map(([g, n]) => it("genero", g, g, n, c.genero === g)).join("");
  return `<div class="pagina musica m-colunas m-musicas">${cabecalho("Músicas", "Músicas", `<div class="m-ferr">${procura("Procurar música")}<div class="m-bts">${btsTocar("colunas")}</div></div>`)}
    <div class="m-cols"><div class="coluna"><h4>Artista<span>${m.artistas.length}</span></h4><div class="rol">${colA}</div></div>
    <div class="coluna"><h4>Álbum<span>${albs.length}</span></h4><div class="rol">${colB}</div></div>
    <div class="coluna"><h4>Género<span>${Object.keys(generos).length}</span></h4><div class="rol">${colG}</div></div></div>
    ${tabela(l, "colunas")}</div>`;
}

// ---------- LEITOR CHEIO ----------
export function leitorCheio(controlos, barraTempo, tempos) {
  const f = leitor.faixa;
  if (!f) return `<div class="vazio">${ic("musica", 32)}<p>Nada a tocar.</p></div>`;
  const a = albumDe(f);
  const fecho = `<button class="lc-fechar" data-acao="fechar-leitor" aria-label="Fechar">${ic("baixo", 22)}</button>`;
  const titulo = `<div class="lc-tit"><div><h3>${esc(f.Name)}</h3><div class="art">${esc(artistaDe(f))}${a ? ` · <a data-acao="ir" data-para="#/musica/album/${url(a.chave)}">${esc(a.nome)}</a>` : ""}</div></div>
    <button data-acao="favorito" class="fav ${f.UserData?.IsFavorite ? "liga" : ""}" aria-label="Favorito">${ic("coracao", 22)}</button></div>`;
  const seguintes = leitor.fila.slice(leitor.pos + 1, leitor.pos + 30);
  const fila = `<div class="lc-fila"><h4>${ic("lista", 16)}A seguir${a ? `<span>de ${esc(a.nome)}</span>` : ""}</h4>${seguintes.length ? seguintes.map((x, i) =>
    `<button class="m-fx" data-acao="tocar-fila" data-i="${leitor.pos + 1 + i}">${capaDaFaixa(x, 4)}<span class="tt"><b>${esc(x.Name)}</b><span>${esc(artistaDe(x))}</span></span><em>${fmt(seg(x))}</em></button>`).join("") : `<p class="nada">Fim da fila.</p>`}</div>`;
  const capa = a ? capaAlbum(a, 16) : capaDaFaixa(f, 16);
  let palco;
  if (m.estilo === "gaveta") palco = `<div class="lc-prato"><div class="lc-disco ${leitor.tocando ? "gira" : ""}">${capa}</div><div class="lc-braco ${leitor.tocando ? "pousa" : ""}"><b></b><i></i><u></u></div></div>`;
  else if (m.estilo === "colunas") palco = `<div class="lc-liq"><canvas data-vis="liquido"></canvas><button class="lc-capa" data-acao="alternar">${capa}<span class="vidro">${ic(leitor.tocando ? "pausa" : "play", 30)}</span></button></div>`;
  else palco = `<div class="lc-capa">${capa}</div>`;
  const onda = m.estilo === "colunas" ? `<canvas class="vis" data-vis="espelho"></canvas>` : "";
  return `<div class="lc lc-${m.estilo}" data-cor-k="${esc(a?.chave || "")}">${fecho}<div class="lc-esq">${palco}${titulo}${onda}${barraTempo()}${tempos()}${controlos(28)}</div>${fila}</div>`;
}

// ---------- cor da capa ----------
// A cor média de cada capa pinta o fundo do álbum e do leitor; fica guardada no aparelho.
const cores = JSON.parse(localStorage.mhCores || "{}");
let gravar;
function corDe(a) {
  if (!a?.capa) return Promise.resolve("");
  const id = a.capa.Id;
  if (cores[id]) return Promise.resolve(cores[id]);
  return new Promise((ok) => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement("canvas"); c.width = c.height = 8;
        const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(img, 0, 0, 8, 8);
        const d = x.getImageData(0, 0, 8, 8).data; let r = 0, g = 0, b = 0;
        for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
        const h = "#" + [r, g, b].map((v) => Math.round(v / 64).toString(16).padStart(2, "0")).join("");
        cores[id] = h; clearTimeout(gravar); gravar = setTimeout(() => { localStorage.mhCores = JSON.stringify(cores); }, 500); ok(h);
      } catch { ok(""); }
    };
    img.onerror = () => ok("");
    img.src = imagem(a.capa, "Primary", 32);
  });
}
export function pintar(raiz = document) {
  const els = raiz.matches?.("[data-cor-k]") ? [raiz] : [...raiz.querySelectorAll(".m-albumpag[data-cor-k],.m-split[data-cor-k],.m-gav[data-cor-k],.lc[data-cor-k]")];
  for (const el of els) corDe(m.porChave.get(el.dataset.corK)).then((c) => c && el.style.setProperty("--cor", c));
}

// ---------- rotas ----------
export function ecra(rota) {
  const r = rota.replace(/^#\/musica\/?/, "");
  // A procura e o fim da lista valem só dentro da mesma secção.
  const secao = r.startsWith("artista") ? "artistas" : r.split("/")[0];
  if (secao !== m.secao) { m.secao = secao; m.filtro = ""; m.limite = 200; }
  if (r.startsWith("album/")) return album(decodeURIComponent(r.slice(6)));
  if (r.startsWith("artista/")) return artistas(decodeURIComponent(r.slice(8)));
  if (r === "artistas") return artistas("");
  if (r === "musicas") return musicas();
  return albuns();
}

// Depois de desenhar: cores, gaveta, procura e mais linhas ao chegar ao fim.
export function depois(redesenhar) {
  pintar();
  porGaveta();
  const i = document.getElementById("m-filtro");
  if (i) i.addEventListener("input", () => { m.filtro = i.value; m.limite = 200; const p = i.selectionStart; redesenhar().then(() => { const n = document.getElementById("m-filtro"); if (n) { n.focus(); n.setSelectionRange(p, p); } }); });
  const mais = document.querySelector("[data-mais]");
  if (mais) new IntersectionObserver((es, o) => { if (es[0].isIntersecting) { o.disconnect(); m.limite += 400; const y = scrollY; redesenhar().then(() => scrollTo(0, y)); } }, { rootMargin: "600px" }).observe(mais);
  for (const s of document.querySelectorAll(".m-cols .it.on")) s.scrollIntoView({ block: "nearest" });
}

export async function irParaLetra(l, redesenhar) {
  const lista = musicasFiltradas(), i = lista.findIndex((f) => letraDe(f) === l || (l !== "#" && letraDe(f) > l));
  if (i < 0) return;
  if (i >= m.limite) { m.limite = i + 200; await redesenhar(); }
  document.querySelectorAll(".m-lin")[i]?.scrollIntoView({ block: "start", behavior: "smooth" });
}

// Ao mudar a faixa, a página da música só troca a marca do que está a tocar (sem redesenhar tudo).
export function marcarTocar() {
  for (const b of document.querySelectorAll(".musica [data-acao='m-tocar'][data-id]")) {
    const on = leitor.faixa?.Id === b.dataset.id;
    if (b.classList.contains("on") === on) continue;
    b.classList.toggle("on", on);
    const n = b.querySelector(".n"); if (n) n.innerHTML = on ? onda() : esc(b.dataset.n || "");
  }
}
