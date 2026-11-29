// Ponte entre a página e o Mac: só estas funções, nada mais, chegam à página.
const { contextBridge, ipcRenderer } = require("electron");
const chamar = (canal) => (...a) => ipcRenderer.invoke(canal, ...a);
contextBridge.exposeInMainWorld("mediaHub", {
  mac: true,
  config: () => ipcRenderer.sendSync("config"),
  escolherPasta: chamar("escolher-pasta"),
  sondarServidor: chamar("sondar-servidor"),
  entrarServidor: chamar("entrar-servidor"),
  contar: chamar("contar"),
  guardarSessao: chamar("guardar-sessao"),
  usarPastas: chamar("usar-pastas"),
  lerOutraVez: chamar("ler-outra-vez"),
  progresso: chamar("progresso"),
  guardarSkin: chamar("guardar-skin"),
  abrirRouter: chamar("abrir-router"),
  enderecoRouter: chamar("endereco-router"),
  discos: chamar("discos"),
  pastaIcloud: chamar("pasta-icloud"),
  abrirBiblioteca: chamar("abrir-biblioteca"),
  abrirAssistente: chamar("abrir-assistente"),
  aoProgresso: (f) => ipcRenderer.on("progresso", (_e, p) => f(p)),
});
