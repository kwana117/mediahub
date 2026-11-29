// Servidor dentro da app de Mac, só para a própria janela (127.0.0.1).
// Serve a app web (public/) tal como está, e por baixo de /jf responde o modo escolhido:
//   servidor -> ponte para o Jellyfin (ou para a app web do hub, que já tem a sua ponte em /jf);
//   disco    -> disco.mjs, que lê as pastas e responde como o Jellyfin.
import http from "node:http";
import https from "node:https";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png",
  ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".json": "application/json", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2" };

// Duas peças da app de Mac entram na página da app web sem lhe mudar os ficheiros.
const INJECTAR_CABECA = `<script src="/mac/antes.js"></script><link rel="stylesheet" href="/mac/mac.css">`;
const INJECTAR_ANTES_DA_APP = `<script type="module" src="/mac/mac.js"></script>`;

export function criarServidor({ publico, pastaMac, pastaAssistente, obterModo, disco, ponteRemota, webRemota = () => null }) {
  // A app web vem do hub quando ele responde (fica sempre igual à que corre no servidor);
  // sem hub, ou se o pedido falhar, vem da cópia que vai dentro da app.
  async function lerRemoto(caminho) {
    const base = webRemota();
    if (!base) return null;
    try {
      const r = await fetch(base + caminho, { signal: AbortSignal.timeout(5000) });
      return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
    } catch { return null; }
  }
  async function ficheiro(res, raiz, caminho, injectar) {
    const f = normalize(join(raiz, caminho));
    if (!f.startsWith(raiz)) { res.writeHead(403); return res.end(); }
    try {
      let corpo = raiz === publico ? await lerRemoto(caminho.split("/").map(encodeURIComponent).join("/")) : null;
      const origemF = corpo ? "hub" : "app";
      if (!corpo) { await stat(f); corpo = await readFile(f); }
      if (injectar && f.endsWith("index.html")) {
        corpo = corpo.toString("utf8")
          .replace(/<link[^>]*fonts\.(googleapis|gstatic)\.com[^>]*>/g, "") // as letras vão dentro da app
          .replace("</head>", `<link rel="stylesheet" href="/mac/fontes/fontes.css"></head>`)
          .replace("</head>", `${INJECTAR_CABECA}</head>`).replace('<script type="module" src="/js/app.js">', `${INJECTAR_ANTES_DA_APP}<script type="module" src="/js/app.js">`);
      }
      // Nenhuma página da app pode ser metida dentro de outra (o assistente tem as funções do Mac).
      res.writeHead(200, { "Content-Type": TIPOS[extname(f)] || "application/octet-stream", "Cache-Control": "no-cache", "X-Media-Hub-Web": origemF,
        "X-Frame-Options": "DENY", "Content-Security-Policy": "frame-ancestors 'none'" });
      res.end(corpo);
    } catch (e) { if (e.code !== "ENOENT") console.error("[ficheiro]", f, e.message); res.writeHead(404); res.end("não existe"); }
  }

  return http.createServer(async (req, res) => {
    try {
      // Só a própria janela: qualquer outro nome de anfitrião (truque de DNS de uma página da internet) é recusado.
      const anfitriao = String(req.headers.host || "").replace(/:\d+$/, "");
      if (anfitriao !== "127.0.0.1" && anfitriao !== "localhost") { res.writeHead(403); return res.end(); }
      const url = new URL(req.url, "http://x");
      const modo = obterModo();
      // localhost só serve o assistente (e as letras dele); 127.0.0.1 serve tudo menos o assistente.
      const deAssistente = url.pathname.startsWith("/assistente") || url.pathname.startsWith("/mac/fontes/");
      if (anfitriao === "localhost" ? !deAssistente : url.pathname.startsWith("/assistente")) { res.writeHead(404); return res.end(); }
      if (url.pathname.startsWith("/jf/")) {
        if (modo === "disco") return await disco().api(req, res, req.url.slice(3));
        if (modo === "servidor") return ponteRemota(req, res, req.url.slice(3));
        res.writeHead(503); return res.end("ainda sem biblioteca");
      }
      if (url.pathname === "/api/config") {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ paraVer: false, mac: true, modo }));
      }
      if (url.pathname === "/api/para-ver") { res.writeHead(200, { "Content-Type": "application/json" }); return res.end("[]"); }
      if (url.pathname === "/saude") { res.writeHead(200); return res.end("ok"); }
      let caminho = decodeURIComponent(url.pathname);
      if (caminho.startsWith("/mac/")) return await ficheiro(res, pastaMac, caminho.slice(5));
      if (caminho.startsWith("/assistente")) return await ficheiro(res, pastaAssistente, caminho.slice(11) && extname(caminho) ? caminho.slice(11) : "index.html");
      if (caminho === "/" || !extname(caminho)) caminho = "/index.html";
      return await ficheiro(res, publico, caminho, true);
    } catch (e) {
      if (!res.headersSent) res.writeHead(500);
      res.end(String(e.message || e));
    }
  });
}

// Ponte para um servidor de fora: o Jellyfin directo (":8096") ou a app web do hub (":8097", que tem a ponte em /jf).
export function criarPonte(obterAlvo) {
  return (req, res, caminho) => {
    const { base } = obterAlvo();
    if (!base) { res.writeHead(503); return res.end("sem servidor"); }
    const alvo = new URL(base.replace(/\/$/, "") + caminho);
    const cab = { ...req.headers, host: alvo.host };
    for (const k of ["origin", "referer", "cookie"]) delete cab[k];
    const mod = alvo.protocol === "https:" ? https : http;
    const p = mod.request(alvo, { method: req.method, headers: cab, timeout: 30000 }, (r) => {
      res.writeHead(r.statusCode || 502, r.headers);
      r.pipe(res);
    });
    p.on("timeout", () => p.destroy(new Error("tempo esgotado")));
    p.on("error", (e) => { console.error("[ponte]", alvo.href, e.message); if (!res.headersSent) res.writeHead(502); res.end("O servidor não responde"); });
    res.on("close", () => { if (!res.writableEnded) p.destroy(); }); // a janela desistiu (ex.: saltou no vídeo)
    req.pipe(p);
  };
}

// Descobre o que está num endereço: o Jellyfin, a app web do hub, ou nada.
export async function sondarServidor(endereco) {
  let base = String(endereco || "").trim();
  if (!base) return { ok: false, erro: "Escreve o endereço do servidor." };
  if (!/^https?:\/\//i.test(base)) base = "http://" + base;
  base = base.replace(/\/+$/, "");
  const tentar = async (u) => {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(6000) });
      if (!r.ok) return null;
      const j = await r.json();
      return j?.Id || j?.ServerName ? j : null;
    } catch { return null; }
  };
  let info = await tentar(`${base}/System/Info/Public`);
  if (info) return { ok: true, base, tipo: "jellyfin", nome: info.ServerName, versao: info.Version };
  info = await tentar(`${base}/jf/System/Info/Public`);
  if (info) return { ok: true, base: `${base}/jf`, tipo: "hub", nome: info.ServerName, versao: info.Version };
  return { ok: false, erro: "Não encontrei nenhum servidor neste endereço. Confirma o endereço e se o computador está ligado." };
}
