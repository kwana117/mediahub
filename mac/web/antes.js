// Corre antes da app web. Prepara a sessão a partir do que a app de Mac guardou, e diz ao leitor de vídeo
// que esta janela recebe mp4 (a app web pediria HLS a quem o sabe tocar; o modo disco só fala mp4).
(function () {
  const mh = window.mediaHub;
  if (!mh) return;
  const c = mh.config();
  window.__mhModo = c.modo;
  if (c.modo === "disco") {
    localStorage.mhToken = c.tokenDisco; localStorage.mhUser = "local"; localStorage.mhNome = c.nome;
  } else if (c.modo === "servidor" && c.sessao?.token) {
    localStorage.mhToken = c.sessao.token; localStorage.mhUser = c.sessao.uid; localStorage.mhNome = c.sessao.nome;
    if (c.sessao.deviceId) localStorage.mhDevice = c.sessao.deviceId; // o mesmo aparelho com que o assistente entrou
  }
  const original = HTMLMediaElement.prototype.canPlayType;
  HTMLMediaElement.prototype.canPlayType = function (t) { return /mpegurl/i.test(t) ? "" : original.call(this, t); };
})();
