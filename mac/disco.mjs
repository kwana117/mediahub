// Modo disco: lê pastas (disco no router, disco externo, pasta do Mac, iCloud Drive) e responde
// como o Jellyfin responde à app web, para os mesmos ecrãs servirem os dois modos sem saberem a diferença.
// Só fala o pedaço da API do Jellyfin que a app usa (public/js/api.js).
import { readdir, stat, readFile, writeFile, mkdir, rename } from "node:fs/promises";
import { createReadStream, existsSync } from "node:fs";
import { spawn, execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { join, extname, basename, dirname } from "node:path";
import { procurarFicha } from "./metadados.mjs";

const VIDEO = new Set([".mkv", ".mp4", ".m4v", ".mov", ".avi", ".wmv", ".ts", ".m2ts", ".mts", ".webm", ".mpg", ".mpeg", ".flv", ".vob", ".3gp", ".ogv", ".divx"]);
const AUDIO = new Set([".mp3", ".m4a", ".aac", ".flac", ".wav", ".ogg", ".oga", ".opus", ".wma", ".aif", ".aiff", ".ape", ".mka", ".alac"]);
// Formatos de áudio que a janela toca sem conversão (o ALAC dentro de .m4a converte-se; vê-se pelo codec).
const AUDIO_DIRECTO = new Set(["mp3", "aac", "flac", "pcm_s16le", "pcm_s24le", "vorbis", "opus"]);
const VIDEO_COPIA = new Set(["h264", "hevc", "av1", "vp9"]);
const AUDIO_COPIA = new Set(["aac"]); // só AAC: o leitor contínuo anuncia vídeo + AAC
const LEGENDA_TEXTO = new Set(["subrip", "srt", "ass", "ssa", "webvtt", "mov_text", "text"]);
const CAPAS = ["poster.jpg", "poster.png", "folder.jpg", "folder.png", "cover.jpg", "cover.png", "capa.jpg"];
const LIXO = /^(sample|trailer|extras?|featurettes?|behind the scenes)$/i;

const hash = (s) => createHash("sha1").update(s).digest("hex").slice(0, 32);
const ticks = (seg) => Math.round((seg || 0) * 1e7);

// "The.Matrix.1999.1080p.BluRay.x264" -> { titulo: "The Matrix", ano: 1999 }
export function lerNome(nome) {
  let s = nome.replace(/[._]+/g, " ").replace(/\s+/g, " ").trim();
  let ano;
  const m = s.match(/^(.+?)[\s(\[]+((?:19|20)\d{2})(?:[)\]\s]|$)/);
  if (m) { s = m[1]; ano = Number(m[2]); }
  s = s.replace(/\b(2160p|1080p|720p|480p|4k|uhd|bluray|blu ray|brrip|bdrip|webrip|web dl|web|hdtv|dvdrip|x264|x265|h264|h265|hevc|xvid|aac|dts|ac3|remux|hdr|10bit)\b.*$/i, "");
  s = s.replace(/[\[(][^\])]*[\])]/g, "").replace(/[\s-]+$/, "").trim();
  return { titulo: s || nome, ano };
}

// "Twin Peaks S01E02 Traces to Nowhere" -> { temporada: 1, episodio: 2, nome: "Traces to Nowhere", serie: "Twin Peaks" }
export function lerEpisodio(nome) {
  const s = nome.replace(/[._]+/g, " ");
  const m = s.match(/^(.*?)\bS(\d{1,2})\s*E(\d{1,3})(?:\s*-?\s*E\d{1,3})?(.*)$/i) || s.match(/^(.*?)\b(\d{1,2})x(\d{2,3})(.*)$/i);
  if (!m) return null;
  const resto = lerNome(m[4].replace(/^[\s-]+/, "")).titulo;
  return { serie: lerNome(m[1].replace(/[\s-]+$/, "")).titulo, temporada: Number(m[2]), episodio: Number(m[3]), nome: /^\d+$/.test(resto) ? "" : resto };
}

async function* andar(dir, prof = 0) {
  if (prof > 6) return;
  let ents;
  try { ents = await readdir(dir, { withFileTypes: true }); } catch { return; }
  ents.sort((a, b) => a.name.localeCompare(b.name, "pt", { numeric: true }));
  for (const e of ents) {
    if (e.name.startsWith(".") || e.name.startsWith("@") || e.name === "#recycle" || e.name === "$RECYCLE.BIN") continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (!LIXO.test(e.name)) yield* andar(p, prof + 1); }
    else yield p;
  }
}

async function guardarJson(f, dados) {
  await writeFile(f + ".tmp", JSON.stringify(dados));
  await rename(f + ".tmp", f);
}
async function lerJson(f, base) {
  try { return JSON.parse(await readFile(f, "utf8")); } catch { return base; }
}

// Corre um programa e devolve o que escreveu (ou null se falhou).
const correr = (bin, args, max = 32 << 20) => new Promise((ok) =>
  execFile(bin, args, { maxBuffer: max, timeout: 120_000, encoding: "buffer" }, (e, out) => ok(e ? null : out)));

export function criarDisco({ dados, ffmpeg, ffprobe, token, aoMudar = () => {} }) {
  const F = { sondas: join(dados, "sondagem.json"), fichas: join(dados, "fichas.json"), estado: join(dados, "estado.json"), imagens: join(dados, "imagens"), legendas: join(dados, "legendas") };
  let sondas = {}, fichas = {}, estado = { itens: {}, prefs: {} };
  let itens = new Map(), filmes = [], series = [], episodios = new Map(), faixas = [], albuns = new Map();
  const progresso = { fase: "parado", vistos: 0, total: 0, fichas: 0, fichasTotal: 0, erro: "" };
  let pastas = { filmes: [], series: [], musica: [] };
  const UID = "local", NOME = process.env.USER || "eu";

  async function abrir() {
    await mkdir(F.imagens, { recursive: true });
    await mkdir(F.legendas, { recursive: true });
    [sondas, fichas, estado] = await Promise.all([lerJson(F.sondas, {}), lerJson(F.fichas, {}), lerJson(F.estado, { itens: {}, prefs: {} })]);
  }

  let gravarT;
  const gravarEstado = () => { clearTimeout(gravarT); gravarT = setTimeout(() => guardarJson(F.estado, estado).catch(() => {}), 300); };

  async function sondar(f) {
    let st;
    try { st = await stat(f); } catch { return null; }
    const chave = `${st.size}|${Math.round(st.mtimeMs)}`;
    if (sondas[f]?.chave === chave) return { ...sondas[f].d, mtime: st.mtimeMs };
    const out = await correr(ffprobe, ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", f]);
    let d = null;
    try { d = out ? JSON.parse(out.toString("utf8")) : null; } catch {}
    const curto = d ? { duracao: Number(d.format?.duration) || 0, formato: d.format?.format_name || "", tags: d.format?.tags || {},
      streams: (d.streams || []).map((s) => ({ index: s.index, tipo: s.codec_type, codec: s.codec_name, canais: s.channels, altura: s.height, largura: s.width,
        lingua: s.tags?.language, titulo: s.tags?.title, defeito: !!s.disposition?.default, capa: !!s.disposition?.attached_pic, perfil: s.profile, pix: s.pix_fmt })) } : null;
    sondas[f] = { chave, d: curto };
    return curto && { ...curto, mtime: st.mtimeMs };
  }

  // Legendas em ficheiro ao lado do vídeo: "Filme.srt", "Filme.pt.srt", "Filme.por.forced.srt".
  async function legendasAoLado(f) {
    const dir = dirname(f), base = basename(f, extname(f));
    let nomes = [];
    try { nomes = await readdir(dir); } catch {}
    return nomes.filter((n) => /\.(srt|vtt|ass|ssa)$/i.test(n) && n.startsWith(base)).map((n, k) => {
      const partes = n.slice(base.length).split(".").filter(Boolean);
      return { index: 1000 + k, tipo: "subtitle", codec: partes.at(-1).toLowerCase(), lingua: partes.find((p) => /^[a-z]{2,3}$/i.test(p) && !/srt|vtt|ass|ssa/i.test(p)), externo: join(dir, n) };
    });
  }

  function fontes(id, f, sonda, externas) {
    const todas = [...(sonda?.streams || []).filter((s) => !s.capa), ...externas];
    return [{ Id: id, Path: f, Container: extname(f).slice(1), RunTimeTicks: ticks(sonda?.duracao), MediaStreams: todas.map((s) => ({
      Index: s.index, Type: { video: "Video", audio: "Audio", subtitle: "Subtitle" }[s.tipo] || "Data", Codec: s.codec, Language: s.lingua, Title: s.titulo,
      Channels: s.canais, Height: s.altura, Width: s.largura, IsDefault: s.defeito, IsExternal: !!s.externo,
      IsTextSubtitleStream: s.tipo === "subtitle" ? LEGENDA_TEXTO.has(s.codec) : undefined })) }];
  }

  // Miniaturas da barra no formato do Jellyfin (trickplay): uma imagem a cada 10 segundos, feita na hora
  // em que se passa por cima da barra e guardada depois. Uma miniatura por "folha".
  function miniaturas(id, sonda) {
    const v = sonda?.streams?.find((y) => y.tipo === "video" && !y.capa);
    if (!v?.largura || !sonda.duracao) return undefined;
    const alt = Math.round((320 * v.altura) / v.largura / 2) * 2;
    return { [id]: { 320: { Width: 320, Height: alt, TileWidth: 1, TileHeight: 1, ThumbnailCount: Math.max(1, Math.ceil(sonda.duracao / 10)), Interval: 10000, Bandwidth: 0 } } };
  }

  async function capaNaPasta(dir, tambem = []) {
    for (const n of [...tambem, ...CAPAS]) { const p = join(dir, n); if (existsSync(p)) return p; }
    return null;
  }

  // ---------- varrer ----------
  let aVarrer = null;
  const varrer = (novas) => (aVarrer = varrerAgora(novas).finally(() => { aVarrer = null; }));
  async function varrerAgora(novas = pastas) {
    pastas = { filmes: [], series: [], musica: [], ...novas };
    Object.assign(progresso, { fase: "a ler", vistos: 0, total: 0, erro: "" });
    aoMudar(progresso);
    const nItens = new Map(), nFilmes = [], nSeries = new Map(), nEps = new Map(), nFaixas = [], nAlbuns = new Map();
    const ficheiros = { filmes: [], series: [], musica: [] };
    for (const tipo of ["filmes", "series", "musica"]) {
      for (const raiz of pastas[tipo]) {
        if (!existsSync(raiz)) { progresso.erro = `Não encontro a pasta ${raiz}. O disco está ligado?`; continue; }
        for await (const f of andar(raiz)) {
          const ext = extname(f).toLowerCase();
          if ((tipo === "musica" ? AUDIO : VIDEO).has(ext) && !/\bsample\b/i.test(basename(f))) ficheiros[tipo].push({ f, raiz });
        }
      }
    }
    progresso.total = ficheiros.filmes.length + ficheiros.series.length + ficheiros.musica.length;
    aoMudar(progresso);

    // Vários ficheiros ao mesmo tempo, mas poucos: num disco pelo Wi-Fi mais do que isto só atrasa.
    const fila = [...ficheiros.filmes.map((x) => ["filmes", x]), ...ficheiros.series.map((x) => ["series", x]), ...ficheiros.musica.map((x) => ["musica", x])];
    const resultados = new Array(fila.length);
    let k = 0;
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (k < fila.length) {
        const i = k++;
        const [tipo, { f }] = fila[i];
        resultados[i] = { sonda: await sondar(f), externas: tipo === "musica" ? [] : await legendasAoLado(f) };
        progresso.vistos++;
        if (progresso.vistos % 10 === 0) aoMudar(progresso);
      }
    }));
    guardarJson(F.sondas, sondas).catch(() => {});

    fila.forEach(([tipo, { f, raiz }], i) => {
      const { sonda, externas } = resultados[i];
      const id = hash(f), base = basename(f, extname(f));
      const comum = { Id: id, ServerId: "disco", DateCreated: new Date(sonda?.mtime || Date.now()).toISOString(), RunTimeTicks: ticks(sonda?.duracao), _f: f, _sonda: sonda };
      if (tipo === "filmes") {
        // O nome vem da pasta quando o filme tem pasta própria ("Filme (2008)/filme.mkv"), senão do ficheiro.
        const pasta = dirname(f) !== raiz ? basename(dirname(f)) : "";
        const n = lerNome(pasta && lerNome(pasta).ano ? pasta : base);
        const item = { ...comum, Name: n.titulo, SortName: n.titulo.replace(/^(the|a|o|os|as|um|uma)\s+/i, "").toLowerCase(), Type: "Movie", MediaType: "Video", IsFolder: false,
          ProductionYear: n.ano, MediaSources: fontes(id, f, sonda, externas), Trickplay: miniaturas(id, sonda), _pastaPropria: pasta ? dirname(f) : null, _chave: `filme|${n.titulo}|${n.ano || ""}` };
        nItens.set(id, item); nFilmes.push(item);
      } else if (tipo === "series") {
        // A série é a primeira pasta dentro da pasta Séries; ficheiros soltos agrupam-se pelo nome antes do SxxEyy.
        const rel = f.slice(raiz.length + 1).split("/");
        const ep = lerEpisodio(base) || { temporada: Number((rel.slice(1, -1).join(" ").match(/(?:season|temporada|s)\s*(\d+)/i) || [])[1] || 1), episodio: 0, nome: lerNome(base).titulo };
        const nomeSerie = rel.length > 1 ? rel[0] : ep.serie || lerNome(base).titulo;
        const pastaSerie = rel.length > 1 ? join(raiz, rel[0]) : null;
        const ns = lerNome(nomeSerie), sid = hash(join(raiz, ns.titulo.toLowerCase()));
        if (!nSeries.has(sid)) {
          const s = { Id: sid, ServerId: "disco", Name: ns.titulo, SortName: ns.titulo.toLowerCase(), Type: "Series", IsFolder: true, ProductionYear: ns.ano,
            DateCreated: comum.DateCreated, _pastaPropria: pastaSerie, _chave: `serie|${ns.titulo}|${ns.ano || ""}` };
          nSeries.set(sid, s); nItens.set(sid, s); nEps.set(sid, []);
        }
        const s = nSeries.get(sid);
        if (comum.DateCreated > s.DateCreated) s.DateCreated = comum.DateCreated;
        const e = { ...comum, Name: ep.nome || `Episódio ${ep.episodio || nEps.get(sid).length + 1}`, Type: "Episode", MediaType: "Video", IsFolder: false,
          SeriesId: sid, SeriesName: s.Name, ParentIndexNumber: ep.temporada, IndexNumber: ep.episodio || nEps.get(sid).length + 1,
          ImageTags: { Primary: "imagem" }, MediaSources: fontes(id, f, sonda, externas), Trickplay: miniaturas(id, sonda) };
        nItens.set(id, e); nEps.get(sid).push(e);
      } else {
        const t = Object.fromEntries(Object.entries(sonda?.tags || {}).map(([a, b]) => [a.toLowerCase(), b]));
        const artista = t.artist || t.album_artist || "", album = t.album || basename(dirname(f));
        const albumId = hash(`album|${album}|${t.album_artist || artista}`);
        const temCapa = sonda?.streams?.some((s) => s.capa);
        const audioCodec = sonda?.streams?.find((s) => s.tipo === "audio")?.codec;
        const faixa = { ...comum, Name: t.title || base.replace(/^\d+[\s.-]+/, ""), Type: "Audio", MediaType: "Audio", IsFolder: false,
          Album: album, AlbumArtist: t.album_artist || artista, Artists: artista ? [artista] : [], AlbumId: albumId,
          IndexNumber: Number(String(t.track || "").split("/")[0]) || undefined, ProductionYear: Number(String(t.date || "").slice(0, 4)) || undefined,
          ImageTags: temCapa ? { Primary: "capa" } : {}, _directo: AUDIO_DIRECTO.has(audioCodec), _codec: audioCodec };
        nItens.set(id, faixa); nFaixas.push(faixa);
        if (!nAlbuns.has(albumId)) nAlbuns.set(albumId, { id: albumId, dir: dirname(f), faixas: [] });
        nAlbuns.get(albumId).faixas.push(faixa);
      }
    });

    // Capa do álbum: imagem na pasta, senão a primeira faixa com capa embutida.
    for (const a of nAlbuns.values()) {
      const naPasta = await capaNaPasta(a.dir);
      const comCapa = a.faixas.find((x) => x.ImageTags.Primary);
      a.capa = naPasta || (comCapa ? { faixa: comCapa } : null);
      if (a.capa) for (const x of a.faixas) x.AlbumPrimaryImageTag = "album";
      a.faixas.sort((x, y) => (x.IndexNumber || 0) - (y.IndexNumber || 0));
      // O álbum como item, no formato do Jellyfin (a música da app web navega por álbuns).
      const f0 = a.faixas[0];
      a.item = { Id: a.id, ServerId: "disco", Name: f0.Album, SortName: f0.Album.toLowerCase(), Type: "MusicAlbum", IsFolder: true,
        AlbumArtist: f0.AlbumArtist, AlbumArtists: f0.AlbumArtist ? [{ Name: f0.AlbumArtist }] : [], ProductionYear: a.faixas.find((x) => x.ProductionYear)?.ProductionYear,
        DateCreated: a.faixas.reduce((m, x) => (x.DateCreated > m ? x.DateCreated : m), ""), ChildCount: a.faixas.length, ImageTags: a.capa ? { Primary: "album" } : {} };
      nItens.set(a.id, a.item);
    }
    nFaixas.sort((a, b) => (a.AlbumArtist || "").localeCompare(b.AlbumArtist || "", "pt") || (a.Album || "").localeCompare(b.Album || "", "pt") || (a.IndexNumber || 0) - (b.IndexNumber || 0));
    for (const l of nEps.values()) l.sort((a, b) => a.ParentIndexNumber - b.ParentIndexNumber || a.IndexNumber - b.IndexNumber);
    for (const [sid, l] of nEps) { const s = nSeries.get(sid); s.ChildCount = l.length; s.RecursiveItemCount = l.length; }

    // Capas e fichas: primeiro o que está na pasta, depois o que já foi buscado antes.
    for (const x of [...nFilmes, ...nSeries.values()]) {
      x._capaLocal = x._pastaPropria ? await capaNaPasta(x._pastaPropria) : await capaNaPasta(dirname(x._f || ""), [basename(x._f || "", extname(x._f || "")) + ".jpg", basename(x._f || "", extname(x._f || "")) + "-poster.jpg"]).catch(() => null);
      if (x.Type === "Movie" && !x._pastaPropria) x._capaLocal = null; // numa pasta com muitos filmes, poster.jpg não é deste
      aplicarFicha(x);
    }

    itens = nItens; filmes = nFilmes; series = [...nSeries.values()]; episodios = nEps; faixas = nFaixas; albuns = nAlbuns;
    Object.assign(progresso, { fase: "pronto" });
    aoMudar(progresso);
    buscarFichas(); // em fundo
    return contagens();
  }

  function aplicarFicha(x) {
    const fi = fichas[x._chave]?.d;
    if (fi) {
      x.Overview = fi.resumo || x.Overview;
      if (fi.generos?.length) x.Genres = fi.generos;
      if (fi.ano && !x.ProductionYear) x.ProductionYear = fi.ano;
      if (fi.original && fi.original !== x.Name) x.OriginalTitle = fi.original;
    }
    const temImg = x._capaLocal || (fi?.imagem && existsSync(join(F.imagens, fi.imagem)));
    x.ImageTags = temImg ? { Primary: "capa" } : {};
    x.BackdropImageTags = [];
  }

  let aBuscar = false;
  async function buscarFichas() {
    if (aBuscar) return;
    aBuscar = true;
    const faltam = [...filmes, ...series].filter((x) => {
      const fi = fichas[x._chave];
      return !fi || (!fi.d && Date.now() - fi.t > 7 * 864e5); // o que não se encontrou tenta-se outra vez ao fim de uma semana
    });
    Object.assign(progresso, { fichas: 0, fichasTotal: faltam.length });
    aoMudar(progresso);
    let k = 0;
    await Promise.all(Array.from({ length: 2 }, async () => {
      while (k < faltam.length) {
        const x = faltam[k++];
        let d = null;
        try { d = await procurarFicha({ titulo: x.Name, ano: x.ProductionYear, tipo: x.Type === "Series" ? "serie" : "filme", pastaImagens: F.imagens, nomeImagem: hash(x._chave) }); } catch {}
        fichas[x._chave] = { t: Date.now(), d };
        for (const y of [...filmes, ...series]) if (y._chave === x._chave) aplicarFicha(y);
        progresso.fichas++;
        aoMudar(progresso);
      }
    }));
    await guardarJson(F.fichas, fichas).catch(() => {});
    aBuscar = false;
  }

  // ---------- dados de quem vê ----------
  function userData(x) {
    const u = estado.itens[x.Id] || {};
    if (x.Type === "Series") {
      const eps = episodios.get(x.Id) || [];
      const vistos = eps.filter((e) => estado.itens[e.Id]?.visto).length;
      return { Played: eps.length > 0 && vistos === eps.length, UnplayedItemCount: eps.length - vistos, IsFavorite: !!u.fav, PlaybackPositionTicks: 0, Key: x.Id };
    }
    return { PlaybackPositionTicks: u.pos || 0, Played: !!u.visto, IsFavorite: !!u.fav, PlayCount: u.vezes || 0, LastPlayedDate: u.ultima, Key: x.Id };
  }
  const publico = (x) => {
    if (!x) return null;
    const o = {};
    for (const [k, v] of Object.entries(x)) if (!k.startsWith("_")) o[k] = v;
    o.UserData = userData(x);
    if (x.Type === "Episode") { const s = itens.get(x.SeriesId); o.ProductionYear = s?.ProductionYear; }
    return o;
  };
  const marcar = (id, mudar) => { estado.itens[id] = { ...(estado.itens[id] || {}), ...mudar }; gravarEstado(); };

  function contagens() {
    let eps = 0;
    for (const l of episodios.values()) eps += l.length;
    return { MovieCount: filmes.length, SeriesCount: series.length, EpisodeCount: eps, SongCount: faixas.length, AlbumCount: albuns.size, ArtistCount: new Set(faixas.map((f) => f.AlbumArtist)).size };
  }

  function listar(q) {
    const tipos = (q.get("IncludeItemTypes") || "").split(",").filter(Boolean);
    let l = [];
    for (const t of tipos.length ? tipos : ["Movie", "Series", "Audio"]) {
      if (t === "Movie") l.push(...filmes);
      else if (t === "Series") l.push(...series);
      else if (t === "Audio") l.push(...faixas);
      else if (t === "MusicAlbum") for (const a of albuns.values()) l.push(a.item);
      else if (t === "Episode") for (const e of episodios.values()) l.push(...e);
    }
    const pai = q.get("ParentId");
    if (pai) l = itens.get(pai)?.Type === "Series" ? (episodios.get(pai) || []) : albuns.has(pai) ? albuns.get(pai).faixas : l.filter((x) => x.SeriesId === pai);
    const termo = (q.get("SearchTerm") || "").toLowerCase();
    if (termo) l = l.filter((x) => `${x.Name} ${x.AlbumArtist || ""} ${x.Album || ""}`.toLowerCase().includes(termo));
    if (q.get("IsFavorite") === "true" || /IsFavorite/.test(q.get("Filters") || "")) l = l.filter((x) => estado.itens[x.Id]?.fav);
    if (/IsPlayed/.test(q.get("Filters") || "")) l = l.filter((x) => userData(x).Played);
    if (/IsUnplayed/.test(q.get("Filters") || "")) l = l.filter((x) => !userData(x).Played);
    const por = (q.get("SortBy") || "SortName").split(",")[0], desc = (q.get("SortOrder") || "").startsWith("Desc");
    const chave = { SortName: (x) => x.SortName || x.Name.toLowerCase(), DateCreated: (x) => x.DateCreated, ProductionYear: (x) => x.ProductionYear || 0,
      DatePlayed: (x) => estado.itens[x.Id]?.ultima || "", Runtime: (x) => x.RunTimeTicks || 0, Random: () => Math.random() }[por];
    if (chave && !(por === "SortName" && tipos.length === 1 && tipos[0] === "Audio" && !q.get("SortBy"))) {
      l = l.slice().sort((a, b) => { const x = chave(a), y = chave(b); return (x < y ? -1 : x > y ? 1 : 0) * (desc ? -1 : 1); });
    }
    const total = l.length, ini = Number(q.get("StartIndex") || 0), lim = Number(q.get("Limit") || 0);
    l = l.slice(ini, lim ? ini + lim : undefined);
    return { Items: l.map(publico), TotalRecordCount: total, StartIndex: ini };
  }

  function continuar(q) {
    const l = [...filmes, ...[...episodios.values()].flat()]
      .filter((x) => { const u = estado.itens[x.Id]; return u?.pos > 0 && !u.visto; })
      .sort((a, b) => (estado.itens[b.Id].ultima || "").localeCompare(estado.itens[a.Id].ultima || ""));
    const lim = Number(q.get("Limit") || 0);
    return { Items: (lim ? l.slice(0, lim) : l).map(publico), TotalRecordCount: l.length };
  }

  // ---------- ficheiros ----------
  async function servirFicheiro(req, res, f, tipo) {
    let st;
    try { st = await stat(f); } catch { res.writeHead(404); return res.end(); }
    const r = /bytes=(\d*)-(\d*)/.exec(req.headers.range || "");
    const cab = { "Content-Type": tipo, "Accept-Ranges": "bytes", "Cache-Control": "no-store" };
    if (r && (r[1] || r[2])) {
      const a = r[1] ? Number(r[1]) : Math.max(0, st.size - Number(r[2]));
      const b = r[1] && r[2] ? Math.min(Number(r[2]), st.size - 1) : st.size - 1;
      if (a >= st.size) { res.writeHead(416, { "Content-Range": `bytes */${st.size}` }); return res.end(); }
      res.writeHead(206, { ...cab, "Content-Range": `bytes ${a}-${b}/${st.size}`, "Content-Length": b - a + 1 });
      if (req.method === "HEAD") return res.end();
      return createReadStream(f, { start: a, end: b }).pipe(res);
    }
    res.writeHead(200, { ...cab, "Content-Length": st.size });
    if (req.method === "HEAD") return res.end();
    createReadStream(f).pipe(res);
  }

  // Um processo do ffmpeg que escreve para a resposta e morre quando a janela deixa de ouvir.
  function canal(req, res, args, tipo) {
    const p = spawn(ffmpeg, ["-hide_banner", "-loglevel", "error", "-nostdin", ...args], { stdio: ["ignore", "pipe", "pipe"] });
    let erro = "";
    p.stderr.on("data", (c) => { erro = (erro + c).slice(-2000); });
    res.writeHead(200, { "Content-Type": tipo, "Cache-Control": "no-store" });
    p.stdout.pipe(res);
    const parar = () => { if (p.exitCode === null) p.kill("SIGKILL"); };
    res.on("close", parar);
    p.on("close", (c) => { if (c && c !== 255 && erro) console.error("[ffmpeg]", erro.trim()); res.end(); });
  }

  // Vídeo: o contentor muda no momento para mp4 fragmentado; a imagem copia-se tal e qual quando a janela a sabe tocar
  // (H.264, HEVC, AV1, VP9) e o som só se converte quando não é AAC nem MP3 (DTS, AC3, TrueHD, FLAC...).
  function video(req, res, x, q) {
    const s = x._sonda || { streams: [] };
    const v = s.streams.find((y) => y.tipo === "video" && !y.capa);
    const pedido = q.get("AudioStreamIndex");
    const a = s.streams.find((y) => y.tipo === "audio" && String(y.index) === pedido) || s.streams.find((y) => y.tipo === "audio" && y.defeito) || s.streams.find((y) => y.tipo === "audio");
    const ini = Number(q.get("StartTimeTicks") || 0) / 1e7;
    const args = [];
    if (ini > 0) args.push("-ss", ini.toFixed(3));
    args.push("-i", x._f);
    if (v) args.push("-map", `0:${v.index}`);
    if (a) args.push("-map", `0:${a.index}`);
    const dezBits = /10/.test(v?.pix || "") && v?.codec === "h264"; // H.264 a 10 bits não toca em lado nenhum
    if (v && VIDEO_COPIA.has(v.codec) && !dezBits) args.push("-c:v", "copy", ...(v.codec === "hevc" ? ["-tag:v", "hvc1"] : []));
    else if (v) args.push("-c:v", "h264_videotoolbox", "-b:v", "12M", "-pix_fmt", "yuv420p");
    if (a && AUDIO_COPIA.has(a.codec) && (a.canais || 2) <= 2) args.push("-c:a", "copy");
    else if (a) args.push("-c:a", "aac", "-b:a", "256k", "-ac", "2");
    args.push("-sn", "-dn", "-map_chapters", "-1", "-movflags", "frag_keyframe+empty_moov+default_base_moof", "-f", "mp4", "pipe:1");
    canal(req, res, args, "video/mp4");
  }

  function audio(req, res, x) {
    if (x._directo) {
      const tipo = { ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".aac": "audio/aac", ".flac": "audio/flac", ".wav": "audio/wav", ".ogg": "audio/ogg", ".oga": "audio/ogg", ".opus": "audio/ogg" }[extname(x._f).toLowerCase()] || "application/octet-stream";
      return servirFicheiro(req, res, x._f, tipo);
    }
    canal(req, res, ["-i", x._f, "-map", "0:a:0", "-c:a", "libmp3lame", "-b:a", "256k", "-f", "mp3", "pipe:1"], "audio/mpeg");
  }

  async function legenda(req, res, x, indice) {
    const st = x.MediaSources?.[0]?.MediaStreams?.find((s) => s.Type === "Subtitle" && s.Index === indice);
    if (!st) { res.writeHead(404); return res.end(); }
    const cache = join(F.legendas, `${x.Id}-${indice}.vtt`);
    if (!existsSync(cache)) {
      const entrada = st.IsExternal ? (await legendasAoLado(x._f)).find((s) => s.index === indice)?.externo : x._f;
      if (!entrada) { res.writeHead(404); return res.end(); }
      // Legendas antigas vêm muitas vezes em Windows-1252: se não forem UTF-8 válido, diz-se ao ffmpeg.
      let carSet = [];
      if (st.IsExternal) { const b = await readFile(entrada); if (Buffer.from(b.toString("utf8"), "utf8").length !== b.length || b.toString("utf8").includes("�")) carSet = ["-sub_charenc", "CP1252"]; }
      const out = await correr(ffmpeg, ["-hide_banner", "-loglevel", "error", ...carSet, "-i", entrada, ...(st.IsExternal ? [] : ["-map", `0:${indice}`]), "-f", "webvtt", "pipe:1"]);
      if (!out) { res.writeHead(500); return res.end("legenda ilegível"); }
      await writeFile(cache, out);
    }
    servirFicheiro(req, res, cache, "text/vtt; charset=utf-8");
  }

  async function imagemDe(req, res, x) {
    const cacheF = join(F.imagens, `${x.Id}.jpg`);
    if (x.Type === "Movie" || x.Type === "Series") {
      if (x._capaLocal) return servirFicheiro(req, res, x._capaLocal, x._capaLocal.endsWith(".png") ? "image/png" : "image/jpeg");
      const fi = fichas[x._chave]?.d;
      if (fi?.imagem) return servirFicheiro(req, res, join(F.imagens, fi.imagem), "image/jpeg");
    } else if (x.Type === "Audio") {
      if (!existsSync(cacheF)) {
        const out = await correr(ffmpeg, ["-hide_banner", "-loglevel", "error", "-i", x._f, "-map", "0:v:0", "-frames:v", "1", "-c:v", "mjpeg", "-f", "image2pipe", "pipe:1"]);
        if (out?.length) await writeFile(cacheF, out);
      }
      if (existsSync(cacheF)) return servirFicheiro(req, res, cacheF, "image/jpeg");
    } else if (x.Type === "Episode") {
      // Imagem do episódio: um fotograma a 15% do episódio, guardado depois da primeira vez.
      if (!existsSync(cacheF)) {
        const t = Math.max(1, (x._sonda?.duracao || 60) * 0.15);
        const out = await correr(ffmpeg, ["-hide_banner", "-loglevel", "error", "-ss", t.toFixed(1), "-i", x._f, "-frames:v", "1", "-vf", "scale=480:-2", "-c:v", "mjpeg", "-q:v", "4", "-f", "image2pipe", "pipe:1"]);
        if (out?.length) await writeFile(cacheF, out);
      }
      if (existsSync(cacheF)) return servirFicheiro(req, res, cacheF, "image/jpeg");
    }
    res.writeHead(404); res.end();
  }

  // ---------- API ----------
  const json = (res, d, c = 200) => { res.writeHead(c, { "Content-Type": "application/json; charset=utf-8" }); res.end(JSON.stringify(d)); };
  const lerCorpo = (req) => new Promise((ok) => { let t = ""; req.on("data", (c) => { t += c; if (t.length > 1e6) req.destroy(); }); req.on("end", () => { try { ok(JSON.parse(t || "{}")); } catch { ok({}); } }); });
  const autorizado = (req, q) => {
    const a = String(req.headers.authorization || req.headers["x-emby-authorization"] || "");
    return a.includes(`Token="${token}"`) || q.get("ApiKey") === token || q.get("api_key") === token;
  };
  const utilizador = () => ({ Id: UID, Name: NOME, ServerId: "disco", HasPassword: false, Policy: { IsAdministrator: true }, Configuration: {} });

  async function api(req, res, caminhoCompleto) {
    const u = new URL(caminhoCompleto, "http://x"), q = u.searchParams, p = u.pathname, m = req.method;
    if (p === "/System/Info/Public") return json(res, { ServerName: "Este Mac", Version: "disco", Id: "disco", ProductName: "Media Hub (pastas)" });
    const img = p.match(/^\/Items\/([0-9a-f]{32})\/Images\/\w+/);
    if (img) {
      const al = albuns.get(img[1]);
      if (al?.capa) return typeof al.capa === "string" ? servirFicheiro(req, res, al.capa, al.capa.endsWith(".png") ? "image/png" : "image/jpeg") : imagemDe(req, res, al.capa.faixa);
      const x = itens.get(img[1]);
      if (!x) { res.writeHead(404); return res.end(); }
      return imagemDe(req, res, x);
    }
    if (!autorizado(req, q)) return json(res, { erro: "sem sessão" }, 401);
    // Sem servidor não há senha: a janela já recebe a chave pela app de Mac. Entrar só confirma quem já a tem,
    // para nenhum outro programa deste Mac conseguir obtê-la a pedir.
    if (p === "/Users/AuthenticateByName" && m === "POST") return json(res, { AccessToken: token, ServerId: "disco", User: utilizador(), SessionInfo: {} });
    if (aVarrer) await aVarrer.catch(() => {}); // a janela espera pela primeira leitura das pastas em vez de ver a biblioteca vazia

    let r;
    if (p === "/Users/Me" || p === `/Users/${UID}`) return json(res, utilizador());
    if (p === "/Sessions/Logout") { res.writeHead(204); return res.end(); }
    if (p === "/Videos/ActiveEncodings") { res.writeHead(204); return res.end(); } // aqui cada fluxo pára sozinho quando a janela o larga
    if (p === `/Users/${UID}/Views`) return json(res, { Items: [
      ...(pastas.filmes.length ? [{ Id: "filmes", Name: "Filmes", CollectionType: "movies", Type: "CollectionFolder" }] : []),
      ...(pastas.series.length ? [{ Id: "series", Name: "Séries", CollectionType: "tvshows", Type: "CollectionFolder" }] : []),
      ...(pastas.musica.length ? [{ Id: "musica", Name: "Música", CollectionType: "music", Type: "CollectionFolder" }] : []) ] });
    if (p === "/Items/Counts") return json(res, contagens());
    if (p === `/Users/${UID}/Items/Resume`) return json(res, continuar(q));
    if (p === `/Users/${UID}/Items` || p === "/Items") return json(res, listar(q));
    if ((r = p.match(/^\/(?:Users\/local\/)?Items\/([0-9a-f]{32})$/))) { const x = itens.get(r[1]); return x ? json(res, publico(x)) : json(res, { erro: "não existe" }, 404); }
    if ((r = p.match(/^\/Shows\/([0-9a-f]{32})\/Episodes$/))) {
      let l = episodios.get(r[1]) || [];
      if (q.get("Season")) l = l.filter((e) => e.ParentIndexNumber === Number(q.get("Season")));
      return json(res, { Items: l.map(publico), TotalRecordCount: l.length });
    }
    if ((r = p.match(/^\/Shows\/([0-9a-f]{32})\/Seasons$/))) {
      const temps = [...new Set((episodios.get(r[1]) || []).map((e) => e.ParentIndexNumber))];
      return json(res, { Items: temps.map((t) => ({ Id: `${r[1]}-${t}`, Name: `Temporada ${t}`, IndexNumber: t, Type: "Season", SeriesId: r[1] })) });
    }
    if ((r = p.match(/^\/Users\/local\/(FavoriteItems|PlayedItems)\/([0-9a-f]{32})$/))) {
      const x = itens.get(r[2]); if (!x) return json(res, {}, 404);
      const sim = m === "POST";
      if (r[1] === "FavoriteItems") marcar(x.Id, { fav: sim });
      else for (const y of x.Type === "Series" ? episodios.get(x.Id) || [] : [x]) marcar(y.Id, { visto: sim, pos: 0, ...(sim ? { ultima: new Date().toISOString() } : {}) });
      return json(res, userData(x));
    }
    if (p.startsWith("/Sessions/Playing")) {
      const c = await lerCorpo(req);
      const x = itens.get(c.ItemId);
      if (x && c.PositionTicks != null) {
        const pos = Number(c.PositionTicks) || 0, dur = x.RunTimeTicks || 0;
        const agora = new Date().toISOString();
        // Como o Jellyfin: ao parar depois de 90% conta como visto.
        if (p.endsWith("/Stopped") && dur && pos > dur * 0.9) marcar(x.Id, { visto: true, pos: 0, ultima: agora, vezes: (estado.itens[x.Id]?.vezes || 0) + 1 });
        else if (pos > 10e7) marcar(x.Id, { pos, ultima: agora }); // só guarda depois dos primeiros 10 segundos
      }
      res.writeHead(204); return res.end();
    }
    if (p.startsWith("/DisplayPreferences/")) {
      const chave = p.split("/")[2];
      if (m === "POST") { const c = await lerCorpo(req); estado.prefs[chave] = c.CustomPrefs || {}; gravarEstado(); res.writeHead(204); return res.end(); }
      return json(res, { Id: chave, Client: q.get("client") || chave, CustomPrefs: estado.prefs[chave] || {} });
    }
    if ((r = p.match(/^\/Audio\/([0-9a-f]{32})\/(?:stream|universal)/))) { const x = itens.get(r[1]); return x ? audio(req, res, x) : json(res, {}, 404); }
    if ((r = p.match(/^\/Videos\/([0-9a-f]{32})\/Trickplay\/\d+\/(\d+)\.jpg$/))) {
      const x = itens.get(r[1]); if (!x) return json(res, {}, 404);
      const n = Number(r[2]), cache = join(F.imagens, `tp-${x.Id}-${n}.jpg`);
      if (!existsSync(cache)) {
        const out = await correr(ffmpeg, ["-hide_banner", "-loglevel", "error", "-ss", String(n * 10 + 5), "-i", x._f, "-frames:v", "1", "-vf", "scale=320:-2", "-c:v", "mjpeg", "-q:v", "5", "-f", "image2pipe", "pipe:1"]);
        if (!out?.length) { res.writeHead(404); return res.end(); }
        await writeFile(cache, out);
      }
      return servirFicheiro(req, res, cache, "image/jpeg");
    }
    if ((r = p.match(/^\/Videos\/([0-9a-f]{32})\/stream/))) { const x = itens.get(r[1]); return x ? video(req, res, x, q) : json(res, {}, 404); }
    if ((r = p.match(/^\/Videos\/([0-9a-f]{32})\/[^/]+\/Subtitles\/(\d+)\//))) { const x = itens.get(r[1]); return x ? legenda(req, res, x, Number(r[2])) : json(res, {}, 404); }
    return json(res, { erro: `O modo disco não tem ${p}` }, 404);
  }

  return { abrir, varrer, api, progresso, contagens, get pastas() { return pastas; } };
}

export const novoToken = () => randomUUID().replace(/-/g, "");

// Conta o que há numa pasta antes de a ler a sério, para o assistente mostrar "48 filmes" logo ao escolher.
export async function contar(tipo, raiz) {
  const ext = tipo === "musica" ? AUDIO : VIDEO;
  let n = 0;
  const series = new Set();
  for await (const f of andar(raiz)) {
    if (!ext.has(extname(f).toLowerCase()) || /\bsample\b/i.test(basename(f))) continue;
    n++;
    if (tipo === "series") { const rel = f.slice(raiz.length + 1).split("/"); series.add(rel.length > 1 ? rel[0] : (lerEpisodio(basename(f, extname(f)))?.serie || rel[0])); }
  }
  return tipo === "series" ? { n, series: series.size } : { n };
}
