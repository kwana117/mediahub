// Primeira configuração do Jellyfin (conta, bibliotecas, aceleração), chamada pelo instalador.
// Recebe tudo por variáveis de ambiente, para a senha nunca aparecer na linha de comandos.
const JF = process.env.JF_URL || "http://127.0.0.1:8096";
const { MH_NOME: nome, MH_SENHA: senha, MH_FILMES: filmes = "", MH_SERIES: series = "", MH_MUSICA: musica = "" } = process.env;
const CAB = 'MediaBrowser Client="Media Hub instalador", Device="Mac", DeviceId="mh-instalador", Version="1.0"';

async function jf(caminho, { metodo = "GET", corpo, token, espera = 60 } = {}) {
  const r = await fetch(JF + caminho, {
    method: metodo,
    headers: { "Content-Type": "application/json", Authorization: CAB + (token ? `, Token="${token}"` : "") },
    body: corpo ? JSON.stringify(corpo) : undefined,
    signal: AbortSignal.timeout(espera * 1000),
  });
  if (!r.ok) throw new Error(`${metodo} ${caminho} deu ${r.status}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

// O Jellyfin responde "estou de pé" antes de acabar de arrancar: espera até 3 minutos pela resposta a sério.
let info;
for (let i = 0; i < 90; i++) {
  try { info = await jf("/System/Info/Public"); break; } catch (e) { if (i === 89) throw e; await new Promise((r) => setTimeout(r, 2000)); }
}
if (!info.StartupWizardCompleted) {
  await jf("/Startup/Configuration", { metodo: "POST", corpo: { UICulture: "pt-PT", MetadataCountryCode: "PT", PreferredMetadataLanguage: "pt" } });
  await jf("/Startup/User");
  await jf("/Startup/User", { metodo: "POST", corpo: { Name: nome, Password: senha } });
  await jf("/Startup/RemoteAccess", { metodo: "POST", corpo: { EnableRemoteAccess: true, EnableAutomaticPortMapping: false } });
  await jf("/Startup/Complete", { metodo: "POST" });
  console.log("  ✓ Conta criada: " + nome);
} else {
  console.log("  ✓ O Jellyfin já estava configurado, uso a conta que já existe.");
}

const { AccessToken: token } = await jf("/Users/AuthenticateByName", { metodo: "POST", corpo: { Username: nome, Pw: senha } });

// A app fala com o Jellyfin a partir do próprio Mac: assim ele vê o endereço verdadeiro de quem chega.
const rede = await jf("/System/Configuration/network", { token });
rede.KnownProxies = ["127.0.0.1"];
await jf("/System/Configuration/network", { metodo: "POST", corpo: rede, token });

// O chip do Mac converte o vídeo quando o telemóvel não consegue ler o formato.
const enc = await jf("/System/Configuration/encoding", { token });
Object.assign(enc, { HardwareAccelerationType: "videotoolbox", EnableHardwareEncoding: true, HardwareDecodingCodecs: ["h264", "hevc", "vp9", "av1"] });
await jf("/System/Configuration/encoding", { metodo: "POST", corpo: enc, token });

const existentes = new Set((await jf("/Library/VirtualFolders", { token })).map((f) => f.Name));
for (const [nomeB, tipo, pasta] of [["Filmes", "movies", filmes], ["Séries", "tvshows", series], ["Música", "music", musica]]) {
  if (!pasta || existentes.has(nomeB)) continue;
  const q = new URLSearchParams({ name: nomeB, collectionType: tipo, refreshLibrary: "false" });
  console.log(`  … A ligar ${nomeB}. Se o Mac perguntar se o Jellyfin pode aceder a ficheiros, carrega em Permitir.`);
  await jf(`/Library/VirtualFolders?${q}`, { metodo: "POST", token, espera: 600,
    corpo: { LibraryOptions: { PreferredMetadataLanguage: "pt", MetadataCountryCode: "PT", EnableRealtimeMonitor: true, PathInfos: [{ Path: pasta }] } } });
  console.log(`  ✓ ${nomeB}: ${pasta}`);
}
await jf("/Library/Refresh", { metodo: "POST", token });
console.log("  ✓ O Jellyfin está a procurar os teus ficheiros (as capas aparecem nos próximos minutos).");
