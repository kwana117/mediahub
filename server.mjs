// Media Hub: serve a app e faz de ponte ao Jellyfin. Sem dependências. Variáveis: PORT, JELLYFIN_URL.
// Opcional: uma lista "para ver" vinda de outro sistema, se existir o módulo lista-para-ver.mjs ao lado
// (exporta ligada e lista()). Sem ele, a secção Para ver não aparece.
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { rotaPasskey } from "./passkeys.mjs";

const PORT = Number(process.env.PORT || 8097);
const JF = (process.env.JELLYFIN_URL || "http://127.0.0.1:8096").replace(/\/$/, "");
const PUB = join(fileURLToPath(new URL(".", import.meta.url)), "public");

const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".json": "application/json", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2" };

const AQUI = fileURLToPath(new URL(".", import.meta.url));
const lista = existsSync(join(AQUI, "lista-para-ver.mjs")) ? await import("./lista-para-ver.mjs") : null;
const listaLigada = !!lista?.ligada;

// Quem chega pelo endereço seguro passa pela Tailscale no próprio Mini (127.0.0.1); só nesse caso
// se confia no endereço que ela indica. Quem chega directo à porta 8097 não pode fingir outro endereço.
function ipReal(req) {
  const tcp = req.socket.remoteAddress?.replace(/^::ffff:/, "") || "";
  const xff = req.headers["x-forwarded-for"];
  // A Tailscale acrescenta o endereço verdadeiro no fim; o que vem antes pode ter sido escrito por quem pede.
  return tcp === "127.0.0.1" && xff ? String(xff).split(",").pop().trim() : tcp;
}

function lerCorpo(req, max = 64 * 1024) {
  return new Promise((ok, falha) => {
    let t = "";
    req.on("data", (c) => { t += c; if (t.length > max) { falha(new Error("pedido grande demais")); req.destroy(); } });
    req.on("end", () => ok(t));
    req.on("error", falha);
  });
}

// Ponte ao Jellyfin: tudo o que começa por /jf/ segue tal e qual (incluindo áudio e vídeo em stream).
function ponte(req, res) {
  const alvo = new URL(JF + req.url.slice(3));
  const cab = { ...req.headers, host: alvo.host };
  delete cab.origin; delete cab.referer;
  // O Jellyfin tem de ver o endereço verdadeiro de quem pede, senão toda a gente parece "da rede de casa".
  for (const k of ["forwarded", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-real-ip"]) delete cab[k];
  cab["x-forwarded-for"] = ipReal(req);
  cab["x-forwarded-proto"] = "http";
  const p = http.request(alvo, { method: req.method, headers: cab }, (r) => {
    res.writeHead(r.statusCode || 502, r.headers);
    r.pipe(res);
  });
  p.on("error", () => { if (!res.headersSent) res.writeHead(502); res.end("Jellyfin não responde"); });
  req.pipe(p);
}

async function ficheiro(req, res) {
  let caminho;
  try { caminho = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch { res.writeHead(400); return res.end(); }
  if (caminho === "/" || !extname(caminho)) caminho = "/index.html"; // app de uma página
  const f = normalize(join(PUB, caminho));
  if (!f.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  try {
    await stat(f);
    res.writeHead(200, { "Content-Type": TIPOS[extname(f)] || "application/octet-stream",
      "Cache-Control": f.endsWith("index.html") ? "no-cache" : "public, max-age=300" });
    res.end(await readFile(f));
  } catch { res.writeHead(404); res.end("não existe"); }
}

http.createServer(async (req, res) => {
  try {
    if (req.url.startsWith("/jf/")) return ponte(req, res);
    if (req.url.startsWith("/api/passkey/") && req.method === "POST") {
      // x-forwarded-proto só conta se vier da Tailscale no próprio Mini.
      if (req.socket.remoteAddress?.replace(/^::ffff:/, "") !== "127.0.0.1") delete req.headers["x-forwarded-proto"];
      return await rotaPasskey(req, res, await lerCorpo(req), JF, ipReal(req));
    }
    if (req.url === "/api/para-ver") {
      // A lista é pessoal: só administradores do Jellyfin (ou nomes em PARA_VER_USERS) a vêem.
      const auth = req.headers.authorization;
      const me = auth ? await fetch(`${JF}/Users/Me`, { headers: { Authorization: auth } }) : null;
      if (!me?.ok) { res.writeHead(401); return res.end("sem sessão"); }
      const u = await me.json();
      const extra = (process.env.PARA_VER_USERS || "").split(",").map((x) => x.trim()).filter(Boolean);
      if (!u.Policy?.IsAdministrator && !extra.includes(u.Name)) { res.writeHead(200, { "Content-Type": "application/json" }); return res.end("[]"); }
      const d = listaLigada ? await lista.lista() : [];
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(d));
    }
    if (req.url === "/saude") { res.writeHead(200); return res.end("ok"); }
    if (req.url === "/api/config") { res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ paraVer: listaLigada })); }
    return await ficheiro(req, res);
  } catch (e) {
    res.writeHead(500); res.end(String(e.message || e));
  }
}).listen(PORT, () => console.log(`media-hub em :${PORT}, Jellyfin em ${JF}, lista ${listaLigada ? "ligada" : "desligada"}`));
