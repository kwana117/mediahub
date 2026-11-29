// Entrar com Face ID / Touch ID (passkeys, WebAuthn) sem guardar senhas.
// Ao activar, o servidor pede ao Jellyfin uma sessão própria para essa pessoa (Quick Connect) e guarda-a
// fora do git. Ao entrar com a cara, essa sessão autoriza uma sessão nova para o aparelho que pediu.
// Só funciona em endereço seguro (https), por isso o hub é servido pela Tailscale em :8497.
import { createHash, createPublicKey, verify, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";

const FICHEIRO = process.env.PASSKEYS_FILE || join(homedir(), ".media-hub", "passkeys.json");
const b64u = (b) => Buffer.from(b).toString("base64url");
const deB64u = (s) => Buffer.from(String(s || ""), "base64url");
const sha256 = (b) => createHash("sha256").update(b).digest();

function ler() {
  if (!existsSync(FICHEIRO)) return { credenciais: [], sessoes: {} };
  try { return JSON.parse(readFileSync(FICHEIRO, "utf8")); } catch { return { credenciais: [], sessoes: {} }; }
}
function gravar(d) {
  mkdirSync(dirname(FICHEIRO), { recursive: true, mode: 0o700 });
  const tmp = FICHEIRO + ".tmp";
  writeFileSync(tmp, JSON.stringify(d, null, 2), { mode: 0o600 });
  renameSync(tmp, FICHEIRO);
}

// Desafios de uso único, válidos 5 minutos.
const desafios = new Map();
function novoDesafio(dados) {
  const c = b64u(randomBytes(32));
  desafios.set(c, { ...dados, exp: Date.now() + 5 * 60_000 });
  for (const [k, v] of desafios) if (v.exp < Date.now()) desafios.delete(k);
  return c;
}
function gastarDesafio(c, tipo) {
  const d = desafios.get(c);
  desafios.delete(c);
  return d && d.tipo === tipo && d.exp > Date.now() ? d : null;
}

// Tentativas de entrada por endereço: no máximo 20 por minuto.
const tentativas = new Map();
function travao(ip) {
  const agora = Date.now(), t = (tentativas.get(ip) || []).filter((x) => agora - x < 60_000);
  t.push(agora); tentativas.set(ip, t);
  return t.length > 20;
}

function origemDe(req) { return `https://${req.headers.host}`; }
function rpIdDe(req) { return String(req.headers.host || "").replace(/:\d+$/, ""); }

function confirmarCliente(clientDataB64, tipo, req) {
  const cd = JSON.parse(deB64u(clientDataB64).toString("utf8"));
  if (cd.type !== tipo) throw new Error("tipo errado");
  if (cd.origin !== origemDe(req)) throw new Error("origem errada");
  return cd;
}
function confirmarAutenticador(authData, req) {
  if (authData.length < 37) throw new Error("dados curtos");
  if (!authData.subarray(0, 32).equals(sha256(rpIdDe(req)))) throw new Error("endereço errado");
  const flags = authData[32];
  if (!(flags & 0x01) || !(flags & 0x04)) throw new Error("sem confirmação da pessoa");
  return authData.readUInt32BE(33);
}

function cabecalhoCliente(deviceId, aparelho, token) {
  const limpo = (s) => String(s || "").replace(/["\\\r\n]/g, "").slice(0, 60);
  let a = `MediaBrowser Client="Media Hub", Device="${limpo(aparelho) || "browser"}", DeviceId="${limpo(deviceId) || "mh-passkey"}", Version="0.2.0"`;
  if (token) a += `, Token="${token}"`;
  return { Authorization: a, "Content-Type": "application/json" };
}

// Quick Connect: uma sessão já válida (tokenQueAutoriza) autoriza uma sessão nova para deviceId.
async function sessaoNova(JF, tokenQueAutoriza, deviceId, aparelho) {
  const h = cabecalhoCliente(deviceId, aparelho);
  const ini = await fetch(`${JF}/QuickConnect/Initiate`, { method: "POST", headers: h });
  if (!ini.ok) throw new Error(`Quick Connect ${ini.status}`);
  const { Code, Secret } = await ini.json();
  const ok = await fetch(`${JF}/QuickConnect/Authorize?code=${encodeURIComponent(Code)}`, { method: "POST", headers: cabecalhoCliente("mh-passkey-servidor", "Media Hub servidor", tokenQueAutoriza) });
  if (!ok.ok) throw new Error(`autorizar ${ok.status}`);
  const r = await fetch(`${JF}/Users/AuthenticateWithQuickConnect`, { method: "POST", headers: h, body: JSON.stringify({ Secret }) });
  if (!r.ok) throw new Error(`entrar ${r.status}`);
  return r.json();
}

async function quemE(JF, auth) {
  if (!auth) return null;
  const r = await fetch(`${JF}/Users/Me`, { headers: { Authorization: auth } });
  return r.ok ? r.json() : null;
}

export async function rotaPasskey(req, res, corpo, JF, ip) {
  try { return await tratar(req, res, corpo, JF, ip); }
  catch (e) { res.writeHead(400, { "Content-Type": "application/json" }); res.end(JSON.stringify({ erro: "Pedido de Face ID inválido." })); }
}

async function tratar(req, res, corpo, JF, ip) {
  const responder = (st, o) => { res.writeHead(st, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(o)); };
  const url = req.url.split("?")[0];
  if (!String(req.headers["x-forwarded-proto"] || "").includes("https") && !req.socket.encrypted) return responder(400, { erro: "Face ID só funciona no endereço seguro do hub." });

  if (url === "/api/passkey/registo/opcoes") {
    const u = await quemE(JF, req.headers.authorization);
    if (!u) return responder(401, { erro: "sem sessão" });
    const d = ler();
    return responder(200, {
      challenge: novoDesafio({ tipo: "registo", userId: u.Id }),
      rp: { id: rpIdDe(req), name: "Media Hub" },
      user: { id: b64u(Buffer.from(u.Id)), name: u.Name, displayName: u.Name },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      excludeCredentials: d.credenciais.filter((c) => c.userId === u.Id).map((c) => ({ type: "public-key", id: c.id })),
      timeout: 120000, attestation: "none",
    });
  }

  if (url === "/api/passkey/registo") {
    const u = await quemE(JF, req.headers.authorization);
    if (!u) return responder(401, { erro: "sem sessão" });
    const c = JSON.parse(corpo || "{}");
    const cd = confirmarCliente(c.clientDataJSON, "webauthn.create", req);
    const des = gastarDesafio(cd.challenge, "registo");
    if (!des || des.userId !== u.Id) return responder(400, { erro: "pedido expirou, tenta outra vez" });
    const ad = deB64u(c.authenticatorData);
    const contador = confirmarAutenticador(ad, req);
    // O id da credencial tem de ser o que o próprio autenticador declarou, não um escolhido por quem pede.
    if (!(ad[32] & 0x40) || ad.length < 55) return responder(400, { erro: "dados da chave em falta" });
    const tam = ad.readUInt16BE(53);
    if (b64u(ad.subarray(55, 55 + tam)) !== c.id) return responder(400, { erro: "chave não confere" });
    if (![-7, -257].includes(c.publicKeyAlgorithm)) return responder(400, { erro: "tipo de chave não suportado" });
    createPublicKey({ key: deB64u(c.publicKey), format: "der", type: "spki" }); // falha se a chave vier estragada
    const d = ler();
    if (d.credenciais.some((x) => x.id === c.id && x.userId !== u.Id)) return responder(409, { erro: "Esta chave já pertence a outra pessoa." });
    const actual = d.sessoes[u.Id] && await quemE(JF, cabecalhoCliente("mh-passkey-servidor", "Media Hub servidor", d.sessoes[u.Id]).Authorization);
    if (!actual) {
      // Sessão do servidor para esta pessoa, autorizada pela sessão que ela tem agora aberta.
      const token = req.headers.authorization.match(/Token="([^"]+)"/)?.[1];
      const s = await sessaoNova(JF, token, "mh-passkey-servidor", "Media Hub servidor");
      d.sessoes[u.Id] = s.AccessToken;
    }
    d.credenciais = d.credenciais.filter((x) => !(x.id === c.id && x.userId === u.Id));
    d.credenciais.push({ id: c.id, chave: c.publicKey, alg: c.publicKeyAlgorithm, userId: u.Id, nome: u.Name,
      contador, aparelho: String(c.aparelho || "").slice(0, 60), criada: new Date().toISOString() });
    gravar(d);
    return responder(200, { ok: true });
  }

  if (url === "/api/passkey/entrar/opcoes") {
    if (travao(ip)) return responder(429, { erro: "demasiadas tentativas" });
    return responder(200, { challenge: novoDesafio({ tipo: "entrar" }), rpId: rpIdDe(req), userVerification: "required", timeout: 120000 });
  }

  if (url === "/api/passkey/entrar") {
    if (travao(ip)) return responder(429, { erro: "demasiadas tentativas" });
    const c = JSON.parse(corpo || "{}");
    const cd = confirmarCliente(c.clientDataJSON, "webauthn.get", req);
    if (!gastarDesafio(cd.challenge, "entrar")) return responder(400, { erro: "pedido expirou, tenta outra vez" });
    const d = ler();
    const cred = d.credenciais.find((x) => x.id === c.id);
    if (!cred) return responder(401, { erro: "Este Face ID não está activado no hub. Entra com a senha e activa-o nas Definições." });
    const authData = deB64u(c.authenticatorData);
    const contador = confirmarAutenticador(authData, req);
    const chave = createPublicKey({ key: deB64u(cred.chave), format: "der", type: "spki" });
    const assinado = Buffer.concat([authData, sha256(deB64u(c.clientDataJSON))]);
    if (!verify("sha256", assinado, cred.alg === -7 ? { key: chave, dsaEncoding: "der" } : chave, deB64u(c.signature))) return responder(401, { erro: "Face ID não confirmado" });
    if (cred.contador && contador && contador <= cred.contador) return responder(401, { erro: "chave copiada?" });
    const tokenServidor = d.sessoes[cred.userId];
    let s;
    try { s = await sessaoNova(JF, tokenServidor, c.deviceId, c.aparelho); }
    catch { return responder(401, { erro: "A ligação ao Jellyfin caducou. Entra com a senha e volta a activar o Face ID." }); }
    cred.contador = contador; cred.usada = new Date().toISOString();
    gravar(d);
    return responder(200, s);
  }

  return responder(404, { erro: "não existe" });
}
