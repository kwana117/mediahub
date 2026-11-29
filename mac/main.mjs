// Media Hub para Mac: uma janela com a app web dentro, ícone na Dock e teclas de música do teclado.
// Dois modos, escolhidos no assistente do primeiro arranque e trocáveis nas Definições:
//   servidor -> um computador sempre ligado com o Jellyfin (ou o hub);
//   disco    -> pastas lidas directamente (disco no router, disco externo, pasta do Mac, iCloud Drive).
import { app, BrowserWindow, Menu, dialog, ipcMain, shell, nativeTheme, session } from "electron";
import { isIP } from "node:net";
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync, renameSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { criarDisco, novoToken, contar } from "./disco.mjs";
import { criarServidor, criarPonte, sondarServidor } from "./servidor.mjs";

app.setName("Media Hub");
// Sem opções do motor de vídeo: as que estavam (HEVC, camadas do Mac) não ajudavam e a app web no Chrome, sem elas, salta sem pisca.

const AQUI = dirname(fileURLToPath(import.meta.url));
// app.isPackaged diz "não" quando o executável se chama Electron (é o caso aqui); conta onde está o código.
const EMPACOTADA = AQUI.startsWith(process.resourcesPath);
const PUBLICO = EMPACOTADA ? join(AQUI, "public") : join(AQUI, "..", "public");
const BIN = (nome) => {
  const dentro = join(process.resourcesPath, "bin", nome);
  if (EMPACOTADA && existsSync(dentro)) return dentro;
  for (const p of ["/opt/homebrew/bin", "/usr/local/bin"]) if (existsSync(join(p, nome))) return join(p, nome);
  return nome;
};
const DADOS = process.env.MEDIAHUB_DADOS || app.getPath("userData");
if (process.env.MEDIAHUB_DADOS) app.setPath("userData", DADOS);
if (!app.requestSingleInstanceLock()) app.quit(); // uma janela por pasta de dados
mkdirSync(DADOS, { recursive: true });

// ---------- configuração ----------
const FICHEIRO = join(DADOS, "config.json");
const BASE = { modo: null, pastas: { filmes: [], series: [], musica: [] }, servidor: null, sessao: null, tokenDisco: novoToken() };
let config = { ...BASE };
try { config = { ...BASE, ...JSON.parse(readFileSync(FICHEIRO, "utf8")) }; } catch {}
const gravar = () => { writeFileSync(FICHEIRO + ".tmp", JSON.stringify(config, null, 2)); renameSync(FICHEIRO + ".tmp", FICHEIRO); };
gravar();

// ---------- motor ----------
let janela = null, discoAberto = null;
const disco = () => {
  if (!discoAberto) {
    discoAberto = criarDisco({ dados: DADOS, ffmpeg: BIN("ffmpeg"), ffprobe: BIN("ffprobe"), token: config.tokenDisco,
      aoMudar: (p) => janela?.webContents.send("progresso", { ...p }) });
  }
  return discoAberto;
};
async function lerPastas() {
  const d = disco();
  await d.abrir();
  return d.varrer(config.pastas);
}

const ponte = criarPonte(() => ({ base: config.servidor?.base }));

// No modo servidor, a app web vem do hub (a mesma máquina, porta 8097) para ficar sempre igual à versão web.
// Só se usa se o hub responder como o Media Hub; sem ele fica a cópia que vai dentro da app.
let webRemota = null;
async function sondarWeb() {
  const s = config.servidor;
  let b = null;
  if (config.modo === "servidor" && s?.base) b = s.tipo === "hub" ? s.base.replace(/\/jf$/, "") : s.base.replace(/:8096$/, ":8097");
  if (!b || b === s?.base) { webRemota = null; return; }
  try {
    // Só numa rede de casa ou na Tailscale, e só se o hub falar com o mesmo Jellyfin em que entraste.
    const h = new URL(b).hostname.replace(/^\[|\]$/g, "").toLowerCase();
    let privado;
    if (isIP(h) === 4) {
      const [x, y] = h.split(".").map(Number);
      privado = x === 10 || x === 127 || (x === 192 && y === 168) || (x === 172 && y >= 16 && y <= 31) || (x === 100 && y >= 64 && y <= 127);
    } else if (isIP(h) === 6) privado = h === "::1" || /^f[cd]/.test(h) || h.startsWith("fd7a:115c:a1e0:"); // rede local ou Tailscale
    else privado = h === "localhost" || /^[a-z0-9-]+$/.test(h) || /^[a-z0-9-]+(\.[a-z0-9-]+)*\.(local|ts\.net)$/.test(h);
    if (!privado) { webRemota = null; return; }
    const id = async (u) => { const r = await fetch(u, { signal: AbortSignal.timeout(3000) }); return r.ok ? (await r.json())?.Id : null; };
    const [doHub, doServidor] = await Promise.all([id(`${b}/jf/System/Info/Public`), id(`${s.base}/System/Info/Public`)]);
    // O modo pode ter mudado enquanto se esperava pela rede: só se usa o hub se ainda estiver no modo servidor.
    webRemota = config.modo === "servidor" && doHub && doHub === doServidor ? b : null;
  } catch { webRemota = null; }
}
setInterval(sondarWeb, 5 * 60_000).unref?.();

const servidor = criarServidor({ publico: PUBLICO, pastaMac: join(AQUI, "web"), pastaAssistente: join(AQUI, "assistente"), obterModo: () => config.modo, disco, ponteRemota: ponte, webRemota: () => (config.modo === "servidor" ? webRemota : null) });
// Ao mudar de modo, a origem da biblioteca perde service workers e caches (a página do hub não deixa nada para trás).
const limparBiblioteca = () => session.defaultSession.clearStorageData({ origin: origem, storages: ["serviceworkers", "cachestorage"] }).catch(() => {});

// Porta fixa para a janela guardar as suas coisas no mesmo sítio; se estiver ocupada, outra qualquer.
const PORTA = Number(process.env.MEDIAHUB_PORTA || 38097);
const escutar = (porta) => new Promise((ok, falha) => {
  servidor.once("error", falha);
  servidor.listen(porta, "127.0.0.1", () => ok(servidor.address().port));
});
// Duas origens no mesmo servidor: a biblioteca em 127.0.0.1 (pode vir do hub) e o assistente em localhost (só de dentro da app).
// Uma página não consegue mudar de origem, por isso o assistente não pode ser imitado pela página que veio do hub.
let origem, origemAssistente;

// Só páginas servidas pela própria app têm acesso às funções do Mac; o resto abre no browser, e só se for http ou https.
const daApp = (url) => { try { const o = new URL(url).origin; return o === origem || o === origemAssistente; } catch { return false; } };
// O assistente vem sempre de dentro da app (nunca do hub) e não pode ser metido noutra página:
// as funções que lêem pastas, abrem endereços ou mudam o servidor só lhe respondem a ele.
const doAssistente = (url) => { try { return new URL(url).origin === origemAssistente; } catch { return false; } };
const abrirFora = (url) => { try { if (/^https?:$/.test(new URL(url).protocol)) shell.openExternal(url); } catch {} };

// ---------- janela ----------
function criarJanela() {
  const skin = config.skin || "sala";
  janela = new BrowserWindow({
    width: 1360, height: 860, minWidth: 900, minHeight: 600, title: "Media Hub",
    backgroundColor: { sala: "#0D0E10", estante: "#EFEFEC", radio: "#2A0F0A" }[skin] || "#0D0E10",
    show: false,
    webPreferences: { preload: join(AQUI, "preload.cjs"), contextIsolation: true, sandbox: true, autoplayPolicy: "no-user-gesture-required", backgroundThrottling: false },
  });
  janela.once("ready-to-show", () => janela.show());
  // Ligações para fora abrem no browser; a janela fica sempre na app.
  janela.webContents.setWindowOpenHandler(({ url }) => { abrirFora(url); return { action: "deny" }; });
  janela.webContents.on("will-navigate", (ev, url) => { if (!daApp(url)) { ev.preventDefault(); abrirFora(url); } });
  janela.on("closed", () => { janela = null; });
  abrirInicio();
}
const abrirInicio = () => janela?.loadURL(config.modo ? `${origem}/#/` : `${origemAssistente}/assistente/`);
const abrirAssistente = (passo = "") => janela?.loadURL(`${origemAssistente}/assistente/${passo ? `#${passo}` : ""}`);

function menu() {
  const ir = (h) => () => janela?.webContents.executeJavaScript(`location.hash = ${JSON.stringify(h)}`);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: "Media Hub", submenu: [{ role: "about", label: "Acerca do Media Hub" }, { type: "separator" },
      { label: "Definições…", accelerator: "Cmd+,", click: ir("#/definicoes") },
      { label: "Mudar de biblioteca…", click: () => abrirAssistente() }, { type: "separator" },
      { role: "hide", label: "Esconder o Media Hub" }, { role: "hideOthers", label: "Esconder os outros" }, { role: "unhide", label: "Mostrar tudo" }, { type: "separator" },
      { role: "quit", label: "Sair do Media Hub" }] },
    { label: "Editar", submenu: [{ role: "undo", label: "Desfazer" }, { role: "redo", label: "Refazer" }, { type: "separator" },
      { role: "cut", label: "Cortar" }, { role: "copy", label: "Copiar" }, { role: "paste", label: "Colar" }, { role: "selectAll", label: "Seleccionar tudo" }] },
    { label: "Ver", submenu: [{ label: "Início", accelerator: "Cmd+1", click: ir("#/") }, { label: "Filmes", accelerator: "Cmd+2", click: ir("#/filmes") },
      { label: "Séries", accelerator: "Cmd+3", click: ir("#/series") }, { label: "Música", accelerator: "Cmd+4", click: ir("#/musica") }, { type: "separator" },
      { label: "Ler as pastas outra vez", accelerator: "Cmd+R", click: async () => { if (config.modo === "disco") { await lerPastas(); } janela?.webContents.reload(); } },
      { role: "togglefullscreen", label: "Ecrã inteiro" }, ...(EMPACOTADA ? [] : [{ role: "toggleDevTools" }])] },
    { label: "Janela", role: "windowMenu" },
  ]));
}

// ---------- pedidos da página (assistente e Definições) ----------
ipcMain.on("config", (ev) => {
  if (!daApp(ev.senderFrame?.url)) { ev.returnValue = null; return; }
  const tudo = { modo: config.modo, pastas: config.pastas, servidor: config.servidor, sessao: config.sessao, tokenDisco: config.tokenDisco, nome: process.env.USER || "eu" };
  // A página que veio do hub só precisa do servidor e da sessão (que já são desse servidor); pastas e chave do disco ficam no Mac.
  // Decide-se pelo modo, não pelo hub: fora do modo disco, nenhuma página além do assistente precisa delas.
  if ((config.modo !== "disco" || webRemota) && !doAssistente(ev.senderFrame?.url)) { delete tudo.pastas; delete tudo.tokenDisco; }
  ev.returnValue = tudo;
});
// Todos os pedidos da página passam por aqui: quem não é da app não chega às funções.
const SO_ASSISTENTE = new Set(["escolher-pasta", "sondar-servidor", "entrar-servidor", "contar", "usar-pastas", "progresso", "abrir-router", "endereco-router", "discos", "pasta-icloud", "abrir-biblioteca"]);
const pedido = (canal, f) => ipcMain.handle(canal, (ev, ...a) => {
  const url = ev.senderFrame?.url;
  if (!daApp(url) || (SO_ASSISTENTE.has(canal) && !doAssistente(url))) throw new Error("recusado");
  return f(ev, ...a);
});
pedido("escolher-pasta", async (_e, titulo) => {
  // Só para ensaios automáticos: MEDIAHUB_ENSAIO_PASTAS='{"Pasta de Filmes":"/caminho"}' responde sem abrir a janela de escolha.
  if (process.env.MEDIAHUB_ENSAIO_PASTAS) return JSON.parse(process.env.MEDIAHUB_ENSAIO_PASTAS)[titulo] || null;
  const r = await dialog.showOpenDialog(janela, { title: titulo || "Escolher pasta", properties: ["openDirectory"], defaultPath: existsSync("/Volumes") ? "/Volumes" : undefined, buttonLabel: "Escolher" });
  return r.canceled ? null : r.filePaths[0];
});
pedido("sondar-servidor", (_e, endereco) => sondarServidor(endereco));
// Entrar num servidor: a app de Mac fala com ele directamente e só muda de modo quando a senha está certa.
pedido("entrar-servidor", async (_e, { endereco, nome, senha, deviceId }) => {
  const s = await sondarServidor(endereco);
  if (!s.ok) return s;
  const auth = `MediaBrowser Client="Media Hub", Device="Mac", DeviceId="${String(deviceId || "mac").replace(/"/g, "")}", Version="0.1.0"`;
  try {
    const r = await fetch(`${s.base}/Users/AuthenticateByName`, { method: "POST", headers: { Authorization: auth, "Content-Type": "application/json" },
      body: JSON.stringify({ Username: nome, Pw: senha }), signal: AbortSignal.timeout(15000) });
    if (r.status === 401) return { ok: false, erro: "Nome ou senha errados." };
    if (!r.ok) return { ok: false, erro: `O servidor respondeu com um erro (${r.status}).` };
    const a = await r.json();
    config.servidor = { base: s.base, tipo: s.tipo, nome: s.nome, versao: s.versao, endereco };
    config.sessao = { token: a.AccessToken, uid: a.User.Id, nome: a.User.Name, deviceId: String(deviceId || "") };
    config.modo = "servidor";
    gravar();
    await limparBiblioteca();
    await sondarWeb();
    return { ok: true, nome: a.User.Name, servidor: s.nome };
  } catch { return { ok: false, erro: "O servidor não respondeu a tempo." }; }
});
pedido("guardar-sessao", (_e, s) => { if (config.modo === "servidor") { config.sessao = s; gravar(); } return true; });
pedido("contar", (_e, tipo, pasta) => contar(tipo, pasta));
pedido("usar-pastas", async (_e, pastas) => {
  config.pastas = { filmes: [], series: [], musica: [], ...pastas };
  config.modo = "disco";
  gravar();
  webRemota = null;
  await limparBiblioteca();
  return lerPastas();
});
pedido("ler-outra-vez", () => (config.modo === "disco" ? lerPastas() : null));
pedido("progresso", () => (discoAberto ? { ...discoAberto.progresso } : null));
pedido("guardar-skin", (_e, skin) => { config.skin = skin; gravar(); });
pedido("abrir-router", (_e, endereco) => {
  const e = String(endereco).trim().replace(/^smb:\/\//i, "");
  if (!/^[\w.-]+(\/[\w .-]*)*$/.test(e)) throw new Error("endereço inválido"); // só um nome ou número de router e uma pasta
  return shell.openExternal(`smb://${e}`);
});
pedido("endereco-router", () => {
  try { return execFileSync("/sbin/route", ["-n", "get", "default"], { encoding: "utf8" }).match(/gateway:\s*(\S+)/)?.[1] || "192.168.1.1"; } catch { return "192.168.1.1"; }
});
pedido("discos", () => {
  try { return readdirSync("/Volumes").filter((n) => !n.startsWith(".") && n !== "Macintosh HD").map((n) => join("/Volumes", n)); } catch { return []; }
});
pedido("pasta-icloud", () => {
  const p = join(app.getPath("home"), "Library", "Mobile Documents", "com~apple~CloudDocs");
  return existsSync(p) ? p : null;
});
pedido("abrir-biblioteca", () => abrirInicio());
pedido("abrir-assistente", (_e, passo) => abrirAssistente(passo));

app.on("second-instance", () => { if (janela) { if (janela.isMinimized()) janela.restore(); janela.focus(); } });
app.on("window-all-closed", () => app.quit());
app.on("activate", () => { if (!janela && origem) criarJanela(); });

app.whenReady().then(async () => {
  nativeTheme.themeSource = "dark";
  let porta;
  try { porta = await escutar(PORTA); } catch { porta = await escutar(0); }
  origem = `http://127.0.0.1:${porta}`; origemAssistente = `http://localhost:${porta}`;
  // Nenhum service worker sobrevive de uma vez para a outra (a página do hub podia deixar um a servir código antigo).
  await session.defaultSession.clearStorageData({ storages: ["serviceworkers"] }).catch(() => {});
  if (config.modo === "disco") lerPastas().catch((e) => console.error("varredura:", e));
  await sondarWeb();
  menu();
  criarJanela();
});
