// Fichas de filmes e séries a partir da Wikipédia: resumo em português quando existe, cartaz, ano.
// Escolhida em vez da TMDB porque não precisa de chave nem de conta: a app funciona no Mac de um amigo sem configurar nada.
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

const AGENTE = "MediaHub/0.1 (app pessoal de biblioteca de filmes)";
const pedir = async (url) => {
  const r = await fetch(url, { headers: { "User-Agent": AGENTE, Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) return null;
  return r.json();
};
const resumo = (lingua, titulo) => pedir(`https://${lingua}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(titulo.replace(/ /g, "_"))}`);
const procurar = async (lingua, texto) => (await pedir(`https://${lingua}.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=5&srsearch=${encodeURIComponent(texto)}`))?.query?.search || [];

const PALAVRAS = {
  filme: /\b(film|movie|filme|longa-metragem|animated short|curta-metragem)\b/i,
  serie: /\b(television series|tv series|miniseries|sitcom|série|seriado|telenovela|web series|anime)\b/i,
};
const normal = (s) => (s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

// Confere se a página é mesmo a obra: o tipo bate certo, o título parece o mesmo e, havendo ano, o ano aparece.
function bate(pagina, { titulo, ano, tipo }) {
  if (!pagina || pagina.type === "disambiguation") return false;
  const desc = `${pagina.description || ""} ${(pagina.extract || "").slice(0, 300)}`;
  if (!PALAVRAS[tipo].test(desc)) return false;
  if (ano && !desc.includes(String(ano)) && !(tipo === "serie")) return false;
  const t = normal(pagina.title).replace(/\b(\d{4} )?(film|filme|tv series|serie de televisao|miniseries|serie)\b/g, "").trim();
  const n = normal(titulo);
  return t === n || t.startsWith(n) || n.startsWith(t);
}

async function acharPagina(lingua, alvo) {
  const { titulo, ano, tipo } = alvo;
  // Primeiro os nomes que a Wikipédia costuma usar, depois a pesquisa.
  const sufixos = tipo === "filme"
    ? (lingua === "en" ? [ano && ` (${ano} film)`, " (film)", ""] : [ano && ` (filme de ${ano})`, " (filme)", ""])
    : (lingua === "en" ? [ano && ` (${ano} TV series)`, " (TV series)", ""] : [" (série de televisão)", " (série)", ""]);
  for (const s of sufixos.filter((x) => x !== undefined && x !== null && x !== false)) {
    const p = await resumo(lingua, titulo + s).catch(() => null);
    if (bate(p, alvo)) return p;
  }
  const termos = `${titulo} ${ano || ""} ${tipo === "filme" ? (lingua === "en" ? "film" : "filme") : (lingua === "en" ? "television series" : "série")}`;
  for (const r of (await procurar(lingua, termos).catch(() => [])).slice(0, 3)) {
    const p = await resumo(lingua, r.title).catch(() => null);
    if (bate(p, alvo)) return p;
  }
  return null;
}

async function paginaPortuguesa(en) {
  const d = await pedir(`https://en.wikipedia.org/w/api.php?action=query&prop=langlinks&lllang=pt&format=json&titles=${encodeURIComponent(en.title)}`).catch(() => null);
  const pag = d && Object.values(d.query?.pages || {})[0];
  const pt = pag?.langlinks?.[0]?.["*"];
  return pt ? resumo("pt", pt).catch(() => null) : null;
}

async function guardarImagem(url, pasta, nome) {
  const r = await fetch(url, { headers: { "User-Agent": AGENTE }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) return null;
  const tipo = r.headers.get("content-type") || "";
  if (!/^image\/(jpeg|png|webp)/.test(tipo)) return null;
  const f = `${nome}.jpg`;
  await writeFile(join(pasta, f), Buffer.from(await r.arrayBuffer()));
  return f;
}

export async function procurarFicha({ titulo, ano, tipo, pastaImagens, nomeImagem }) {
  const alvo = { titulo, ano, tipo };
  const en = await acharPagina("en", alvo);
  const pt = (en && await paginaPortuguesa(en)) || await acharPagina("pt", alvo);
  const base = pt || en;
  if (!base) return null;
  const img = pt?.originalimage?.source || pt?.thumbnail?.source || en?.originalimage?.source || en?.thumbnail?.source;
  // O original pode ser enorme; a miniatura de 600 px chega para um cartaz.
  const imgPequena = img && (en?.thumbnail?.source || pt?.thumbnail?.source) ? img.replace(/\/(\d+)px-/, "/600px-") : img;
  let imagem = null;
  if (img) imagem = await guardarImagem(imgPequena, pastaImagens, nomeImagem).catch(() => null) || await guardarImagem(img, pastaImagens, nomeImagem).catch(() => null);
  const anoAchado = Number(((en || pt).description || "").match(/\b(19|20)\d{2}\b/)?.[0]) || undefined;
  return { resumo: (pt?.extract || en?.extract || "").trim(), imagem, ano: ano || anoAchado, original: en?.title?.replace(/\s*\([^)]*\)$/, ""), fonte: (pt || en).content_urls?.desktop?.page };
}
