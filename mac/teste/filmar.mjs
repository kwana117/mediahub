// Grava os fotogramas da janela durante uma acção e diz o brilho de cada um (para apanhar flashes negros).
// Uso: node teste/filmar.mjs <porta> "<js da acção>" <segundos> <pasta-saida>
import { writeFileSync, mkdirSync } from "node:fs";
const [porta, accao, seg = "3", saida] = process.argv.slice(2);
const pag = (await (await fetch(`http://127.0.0.1:${porta}/json`)).json()).find((t) => t.type === "page");
const ws = new WebSocket(pag.webSocketDebuggerUrl);
let n = 0; const espera = new Map(); const fotos = [];
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && espera.has(m.id)) { espera.get(m.id)(m.result); espera.delete(m.id); }
  if (m.method === "Page.screencastFrame") {
    fotos.push({ t: Date.now(), data: m.params.data });
    ws.send(JSON.stringify({ id: ++n, method: "Page.screencastFrameAck", params: { sessionId: m.params.sessionId } }));
  }
});
const pedir = (method, params = {}) => new Promise((ok) => { const id = ++n; espera.set(id, ok); ws.send(JSON.stringify({ id, method, params })); });
await new Promise((ok) => ws.addEventListener("open", ok));
await pedir("Page.startScreencast", { format: "png", maxWidth: 160, maxHeight: 100, everyNthFrame: 1 });
await new Promise((r) => setTimeout(r, 500));
const t0 = Date.now();
await pedir("Runtime.evaluate", { expression: accao, userGesture: true });
await new Promise((r) => setTimeout(r, Number(seg) * 1000));
await pedir("Page.stopScreencast");
mkdirSync(saida, { recursive: true });
fotos.forEach((f, i) => writeFileSync(`${saida}/${String(i).padStart(3, "0")}_${f.t - t0}ms.png`, Buffer.from(f.data, "base64")));
console.log(fotos.length, "fotogramas em", saida);
ws.close();
