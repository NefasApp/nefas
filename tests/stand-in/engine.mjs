// Stands in for llama-server in the quick tests: same addresses, same shapes, answers from a script. The tests in
// tests/real use the real engine and a real model.
import { createServer } from "node:http";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const arg = (n) => process.argv[process.argv.indexOf(n) + 1];
const secret = process.env.LLAMA_API_KEY;
const room = Number(arg("-c") || 4096);
const script = () => { try { return JSON.parse(readFileSync(process.env.NEFAS_SCRIPT, "utf8")); } catch { return []; } };
const tokens = (t) => Math.ceil(t.length / 4);
const textOf = (c) => (typeof c === "string" ? c : c.map((x) => x.text ?? "[picture]").join(" "));
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

function vector(t) {
  const v = new Array(384).fill(0);
  for (const w of t.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []) { let h = 7; for (const c of w.slice(0, 5)) h = (h * 31 + c.charCodeAt(0)) >>> 0; v[h % 384] += 1; }
  return v;
}

/** What this engine has read last, word for word, the way the real one keeps it in a slot. */
let mind = "";
const sameStart = (a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return i; };

createServer(async (q, r) => {
  const json = (code, o) => { r.writeHead(code, { "content-type": "application/json" }); r.end(JSON.stringify(o)); };
  if (q.headers.authorization !== `Bearer ${secret}`) return json(401, { error: { message: "no" } });
  if (q.url === "/health") return json(200, { status: "ok" });
  if (q.url === "/props") return json(200, { default_generation_settings: { n_ctx: room } });
  const parts = [];
  for await (const p of q) parts.push(p);
  const b = JSON.parse(Buffer.concat(parts).toString() || "{}");
  if (q.url === "/tokenize") return json(200, { tokens: new Array(tokens(b.content)).fill(1) });
  if (q.url === "/v1/embeddings") return json(200, { data: b.input.map((t, index) => ({ index, embedding: vector(t) })) });
  if (q.url.startsWith("/slots/0")) {
    const f = join(arg("--slot-save-path"), b.filename);
    if (q.url.endsWith("=save")) { writeFileSync(f, mind); return json(200, { n_saved: tokens(mind) }); }
    try { const t = readFileSync(f, "utf8"); if (t.startsWith("broken")) throw new Error(); mind = t; return json(200, { n_restored: tokens(mind) }); } catch { return json(400, { error: { message: "no" } }); }
  }
  const all = b.messages.map((m) => textOf(m.content)).join("\n"), last = textOf(b.messages.at(-1).content);
  if (tokens(all) > room) return json(400, { error: { message: "the request exceeds the available context size", type: "exceed_context_size_error" } });
  const hit = script().find((s) => (!s.shaped || b.response_format) && new RegExp(s.when, "is").test(s.where === "system" ? all : last));
  const knew = sameStart(mind, all);
  mind = all;
  let say = hit?.say ?? (b.response_format ? '{"answer":"no"}' : `You said: ${last.slice(0, 300)}`);
  if (typeof say !== "string") say = JSON.stringify(say);
  if (hit?.die) process.exit(1);
  r.writeHead(200, { "content-type": "text/event-stream" });
  const send = (o) => r.write(`data: ${JSON.stringify(o)}\n\n`);
  if (b.chat_template_kwargs?.enable_thinking) send({ choices: [{ delta: { reasoning_content: "Thinking it over." } }] });
  for (const w of say.match(/\S+\s*|\s+/g) ?? []) { send({ choices: [{ delta: { content: w } }] }); await wait(hit?.slow ?? 1); if (r.destroyed) return; }
  send({ choices: [{ delta: {}, finish_reason: hit?.long ? "length" : "stop" }], timings: { predicted_per_second: 20, prompt_n: tokens(all.slice(knew)) } });
  send({ choices: [], usage: { prompt_tokens: tokens(all), completion_tokens: tokens(say) } });
  mind = `${all}\n${say}`;
  r.end("data: [DONE]\n\n");
}).listen(Number(arg("--port")), "127.0.0.1");
