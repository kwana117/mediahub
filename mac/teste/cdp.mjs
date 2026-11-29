// Comanda a janela da app pelo protocolo de depuração do Chromium (só em ensaio, com --remote-debugging-port).
// Uso: node teste/cdp.mjs <porta> eval "<js>" | shot <ficheiro.png>
const [porta, cmd, arg] = process.argv.slice(2);
const alvos = await (await fetch(`http://127.0.0.1:${porta}/json`)).json();
const pag = alvos.find((t) => t.type === "page");
const ws = new WebSocket(pag.webSocketDebuggerUrl);
let n = 0;
const pedir = (method, params = {}) => new Promise((ok, falha) => {
  const id = ++n;
  const f = (ev) => { const m = JSON.parse(ev.data); if (m.id === id) { ws.removeEventListener("message", f); m.error ? falha(new Error(m.error.message)) : ok(m.result); } };
  ws.addEventListener("message", f);
  ws.send(JSON.stringify({ id, method, params }));
});
await new Promise((ok) => ws.addEventListener("open", ok));
if (cmd === "eval") {
  const r = await pedir("Runtime.evaluate", { expression: arg, awaitPromise: true, returnByValue: true, userGesture: true });
  console.log(r.exceptionDetails ? "ERRO " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text) : JSON.stringify(r.result.value, null, 1));
} else if (cmd === "shot") {
  const r = await pedir("Page.captureScreenshot", { format: "png" });
  (await import("node:fs")).writeFileSync(arg, Buffer.from(r.data, "base64"));
  console.log("print em", arg);
}
ws.close();
