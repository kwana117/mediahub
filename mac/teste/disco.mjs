// Ensaio do modo disco sem janela: varre a biblioteca de ensaio e pede à API o que a app web pede.
// Uso: node teste/disco.mjs <pasta-da-biblioteca> [pasta-de-dados]
import http from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { criarDisco, lerNome, lerEpisodio } from "../disco.mjs";

const B = process.argv[2], D = process.argv[3] || mkdtempSync(join(tmpdir(), "mh-"));
let falhas = 0;
const ver = (nome, cond, extra = "") => { console.log(`${cond ? "ok  " : "FALHA"} ${nome}${extra ? "  " + extra : ""}`); if (!cond) falhas++; };

ver("nome com pontos", JSON.stringify(lerNome("The.Matrix.1999.1080p.BluRay.x264")) === '{"titulo":"The Matrix","ano":1999}');
ver("nome com parênteses", lerNome("Big Buck Bunny (2008)").ano === 2008);
ver("episódio SxxEyy", lerEpisodio("Twin.Peaks.S01E02.Traces.to.Nowhere.720p")?.episodio === 2);
ver("episódio 1x03", lerEpisodio("Show 1x03 Nome")?.temporada === 1);

const T = "teste";
const disco = criarDisco({ dados: D, ffmpeg: "ffmpeg", ffprobe: "ffprobe", token: T });
await disco.abrir();
const c = await disco.varrer({ filmes: [join(B, "Filmes")], series: [join(B, "Series")], musica: [join(B, "Musica")] });
ver("contagens", c.MovieCount === 2 && c.SeriesCount === 1 && c.EpisodeCount === 2 && c.SongCount === 2, JSON.stringify(c));

const srv = http.createServer((req, res) => disco.api(req, res, req.url)).listen(0);
const porta = srv.address().port;
const H = { Authorization: `MediaBrowser Client="x", Token="${T}"` };
const get = (p, o = {}) => fetch(`http://127.0.0.1:${porta}${p}`, { headers: H, ...o });

ver("sem token não entra", (await fetch(`http://127.0.0.1:${porta}/Items/Counts`)).status === 401);
const filmes = (await (await get("/Users/local/Items?IncludeItemTypes=Movie&SortBy=SortName")).json()).Items;
ver("filmes por nome", filmes.map((f) => f.Name).join("|") === "Big Buck Bunny|Sintel", filmes.map((f) => `${f.Name} ${f.ProductionYear}`).join(", "));
const bbb = filmes[0];
const streams = bbb.MediaSources[0].MediaStreams;
ver("faixas do mkv", streams.some((s) => s.Type === "Audio" && s.Codec === "dts" && s.Channels === 6) && streams.some((s) => s.Type === "Subtitle" && s.Language === "por"));
const series = (await (await get("/Users/local/Items?IncludeItemTypes=Series")).json()).Items;
const eps = (await (await get(`/Shows/${series[0].Id}/Episodes`)).json()).Items;
ver("série e episódios", series[0].Name === "Twin Peaks" && eps.map((e) => `T${e.ParentIndexNumber}E${e.IndexNumber}`).join(",") === "T1E1,T1E2");
const faixas = (await (await get("/Users/local/Items?IncludeItemTypes=Audio")).json()).Items;
ver("etiquetas das faixas", faixas[0].Name === "Primeira Luz" && faixas[0].AlbumArtist === "Banda de Ensaio" && faixas[1].Name === "Maré Baixa", faixas.map((f) => f.Name).join(", "));
ver("capa embutida", (await get(`/Items/${faixas[0].Id}/Images/Primary`)).headers.get("content-type") === "image/jpeg");
// A música da app web navega por álbuns: o modo disco tem de os dar como itens, com capa e faixas.
const albs = (await (await get("/Users/local/Items?IncludeItemTypes=MusicAlbum&Recursive=true&SortBy=SortName&Limit=10000")).json()).Items;
ver("álbuns como itens", albs.length >= 1 && albs[0].Type === "MusicAlbum" && albs[0].AlbumArtist === "Banda de Ensaio" && faixas.every((f) => albs.some((a) => a.Id === f.AlbumId)), albs.map((a) => `${a.Name} (${a.ChildCount})`).join(", "));
ver("capa do álbum", !albs[0].ImageTags?.Primary || (await get(`/Items/${albs[0].Id}/Images/Primary`)).headers.get("content-type") === "image/jpeg");
ver("capa do álbum na 2.ª faixa", faixas[1].AlbumPrimaryImageTag === "album");

const a = await get(`/Audio/${faixas[0].Id}/stream?static=true&ApiKey=${T}`, { headers: { Range: "bytes=0-99" } });
ver("áudio com saltos (206)", a.status === 206 && (await a.arrayBuffer()).byteLength === 100);

// Vídeo: o mkv com DTS sai como mp4 com AAC, a começar aos 20 s.
const v = await get(`/Videos/${bbb.Id}/stream.mp4?ApiKey=${T}&StartTimeTicks=200000000`);
const buf = Buffer.from(await v.arrayBuffer());
ver("vídeo convertido no momento", v.headers.get("content-type") === "video/mp4" && buf.length > 50000, `${(buf.length / 1024).toFixed(0)} KB`);
const fs = await import("node:fs");
fs.writeFileSync(join(D, "saida.mp4"), buf);
const { execFileSync } = await import("node:child_process");
const sonda = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", join(D, "saida.mp4")]).toString());
ver("mp4: imagem copiada e som AAC", sonda.streams.some((s) => s.codec_name === "h264") && sonda.streams.some((s) => s.codec_name === "aac"), `${Number(sonda.format.duration).toFixed(1)} s`);
const sintel = filmes[1];
const v2 = Buffer.from(await (await get(`/Videos/${sintel.Id}/stream.mp4?ApiKey=${T}`)).arrayBuffer());
fs.writeFileSync(join(D, "sintel.mp4"), v2);
const s2 = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", join(D, "sintel.mp4")]).toString());
ver("HEVC copiado com etiqueta hvc1", s2.streams.some((s) => s.codec_name === "hevc" && s.codec_tag_string === "hvc1"));

const leg = await (await get(`/Videos/${bbb.Id}/${bbb.Id}/Subtitles/2/0/Stream.vtt?ApiKey=${T}`)).text();
ver("legenda em WebVTT", leg.startsWith("WEBVTT") && leg.includes("legenda"), JSON.stringify(leg.slice(0, 60)));
ver("imagem do episódio", (await get(`/Items/${eps[0].Id}/Images/Primary`)).headers.get("content-type") === "image/jpeg");

// Onde a pessoa parou.
await get("/Sessions/Playing/Progress", { method: "POST", headers: { ...H, "Content-Type": "application/json" }, body: JSON.stringify({ ItemId: bbb.Id, PositionTicks: 150000000 }) });
const resume = (await (await get("/Users/local/Items/Resume?MediaTypes=Video")).json()).Items;
ver("continuar a ver", resume[0]?.Id === bbb.Id && resume[0].UserData.PlaybackPositionTicks === 150000000);
await get("/Sessions/Playing/Stopped", { method: "POST", headers: { ...H, "Content-Type": "application/json" }, body: JSON.stringify({ ItemId: bbb.Id, PositionTicks: 390000000 }) });
const depois = await (await get(`/Users/local/Items/${bbb.Id}`)).json();
ver("visto depois dos 90%", depois.UserData.Played && !depois.UserData.PlaybackPositionTicks);
await get(`/Users/local/FavoriteItems/${sintel.Id}`, { method: "POST" });
ver("favorito", (await (await get(`/Users/local/Items/${sintel.Id}`)).json()).UserData.IsFavorite);
await get("/DisplayPreferences/mediahub?userId=local&client=mediahub", { method: "POST", headers: { ...H, "Content-Type": "application/json" }, body: JSON.stringify({ CustomPrefs: { skin: "radio" } }) });
ver("preferências", (await (await get("/DisplayPreferences/mediahub?userId=local&client=mediahub")).json()).CustomPrefs.skin === "radio");

// Fichas da Wikipédia (em fundo).
for (let i = 0; i < 60 && disco.progresso.fichas < disco.progresso.fichasTotal; i++) await new Promise((r) => setTimeout(r, 500));
const f2 = (await (await get("/Users/local/Items?IncludeItemTypes=Movie,Series")).json()).Items;
for (const f of f2) console.log("     ficha:", f.Name, f.ProductionYear, f.ImageTags?.Primary ? "com capa" : "sem capa", "|", (f.Overview || "").slice(0, 70));
ver("ficha e capa da Wikipédia", f2.filter((f) => f.ImageTags?.Primary && f.Overview).length >= 2);
srv.close();
console.log(falhas ? `${falhas} falha(s)` : "tudo certo", "· dados em", D);
process.exit(falhas ? 1 : 0);
