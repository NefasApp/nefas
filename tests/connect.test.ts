// Connect Nefas: what a website with a yes may do, and everything it may not.
import { pretendModel, script } from "./kit.ts";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { openHouse, type House } from "../app/src/door/server.ts";
import { newCode, readToken } from "../app/src/door/rules.ts";
import { addFromDisk } from "../app/src/parts/shelf.ts";
import { setPref } from "../app/src/base/prefs.ts";
import { rows, run } from "../app/src/base/store.ts";
import { closeReader } from "../app/src/rooms/files/desk.ts";
import { doors } from "../app/src/door/desk.ts";

const A = "https://recipes.example", B = "https://other.example";
let h: House, win = "", code = "", key = "";
interface Got { status: number; headers: Record<string, string | undefined>; text: string }
const raw = (method: string, path: string, headers: Record<string, string> = {}, body?: string | Buffer, look?: (t: string, end: () => void) => void) => new Promise<Got>((ok, no) => {
  const r = request({ host: "127.0.0.1", port: h.port, method, path, headers: { host: `localhost:${h.port}`, ...headers } }, (s) => { let t = ""; const end = () => ok({ status: s.statusCode!, headers: s.headers as never, text: t }); s.on("data", (c) => { t += c; look?.(t, () => { r.destroy(); end(); }); }); s.on("end", end); s.on("error", end); });
  r.on("error", (e) => (look ? undefined : no(e))); r.end(body);
});
const W = async (method: string, path: string, body?: unknown) => { const r = await raw(method, `/door${path}`, { authorization: `Bearer ${win}`, ...(body === undefined ? {} : { "content-type": "application/json" }) }, body === undefined ? undefined : JSON.stringify(body)); return { ...r, data: JSON.parse(r.text || "null") }; };
/** What a browser sends when a page of `origin` asks. */
const site = (origin: string, k: string, method: string, path: string, body?: unknown) => raw(method, path, { origin, "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors", authorization: `Bearer ${k}`, ...(body === undefined ? {} : { "content-type": "application/json" }) }, body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body));
const chat = (o: object = {}) => ({ messages: [{ role: "user", content: "Say hello" }], ...o });

before(async () => {
  script([{ when: "hello", say: "Hello from this computer." }, { when: "long story", say: "word ".repeat(400), slow: 20 }]);
  setPref("model", (await addFromDisk(pretendModel())).id);
  h = await openHouse();
  win = JSON.parse((await raw("POST", "/door/enter", { "content-type": "application/json" }, JSON.stringify({ code: newCode() }))).text).token;
  code = await readToken();
});
after(async () => { await h.stop(); closeReader(); });

test("a site nobody said yes to gets a bare no, and cannot even read it", async () => {
  for (const [m, p] of [["OPTIONS", "/site/chat"], ["GET", "/site/state"], ["POST", "/site/chat"]] as const) {
    const r = await site(A, "s_" + "x".repeat(43), m, p, m === "POST" ? chat() : undefined);
    assert.equal(r.status, 403); assert.equal(r.headers["access-control-allow-origin"], undefined);
  }
  assert.equal((await raw("GET", "/site/state", { authorization: "Bearer s_x" })).status, 403, "and nobody comes in without an address");
});

test("only the window can say yes", async () => {
  for (const headers of [{}, { authorization: `Bearer ${code}` }, { authorization: `Bearer ${win}`, origin: A }, { authorization: `Bearer ${win}`, "sec-fetch-site": "cross-site" }] as Record<string, string>[]) {
    const r = await raw("POST", "/door/sites", { "content-type": "application/json", ...headers }, JSON.stringify({ origin: A }));
    assert.ok([401, 403].includes(r.status), JSON.stringify(headers));
  }
  assert.ok(doors().filter((d) => d.line.includes("/sites")).every((d) => !d.phone), "a phone cannot either");
  assert.equal(rows("SELECT * FROM sites").length, 0);
});

test("odd addresses are refused", async () => {
  for (const origin of ["http://recipes.example", "null", "file://", "https://recipes.example/", "https://recipes.example/page", "recipes.example", "javascript:1", "https://a@recipes.example", "HTTPS://RECIPES.EXAMPLE", `http://localhost:${h.port}`, `http://127.0.0.1:${h.port}`, "", 5, null, `https://${"a".repeat(300)}.example`]) assert.equal((await W("POST", "/sites", { origin })).status, 403, String(origin));
  assert.equal(rows("SELECT * FROM sites").length, 0);
});

test("after the yes the site can ask, and hears the answer word by word", async () => {
  const yes = await W("POST", "/sites", { origin: A, name: "  Nice\u202e\n recipes\u0000 " });
  assert.equal(yes.status, 200); key = yes.data.key; assert.match(key, /^s_[\w-]{43}$/);
  assert.equal((await W("GET", "/sites")).data.sites[0].name, "Nice recipes");
  const pre = await raw("OPTIONS", "/site/chat", { origin: A, "access-control-request-method": "POST", "access-control-request-headers": "authorization,content-type", "access-control-request-private-network": "true" });
  assert.equal(pre.status, 204); assert.equal(pre.headers["access-control-allow-origin"], A); assert.equal(pre.headers["access-control-allow-private-network"], "true"); assert.equal(pre.headers["access-control-allow-credentials"], undefined);
  const s = await site(A, key, "GET", "/site/state"); assert.deepEqual(Object.keys(JSON.parse(s.text)).sort(), ["model", "ready", "sees"]);
  const r = await site(A, key, "POST", "/site/chat", chat({ stream: true }));
  assert.equal(r.status, 200); assert.match(r.headers["content-type"]!, /event-stream/); assert.match(r.text, /\[DONE\]/);
  assert.equal([...r.text.matchAll(/"content":"([^"]*)"/g)].map((m) => m[1]).join(""), "Hello from this computer.");
  const w = JSON.parse((await site(A, key, "POST", "/site/chat", chat())).text); assert.equal(w.choices[0].message.content, "Hello from this computer.");
  assert.equal((await W("GET", "/sites")).data.sites[0].asked, 2);
  assert.equal(rows("SELECT * FROM chats").length, 0, "and it does not land in the person's chats");
});

test("the key is good for that one site only", async () => {
  await W("POST", "/sites", { origin: B });
  for (const o of [B, "https://recipes.example:444", "http://recipes.example", "https://www.recipes.example", "null"]) assert.ok([401, 403].includes((await site(o, key, "POST", "/site/chat", chat())).status), o);
  assert.doesNotMatch(JSON.stringify(rows("SELECT * FROM site_keys")), new RegExp(key), "what is kept is only the print of it");
});

test("the key opens nothing else in the house", async () => {
  for (const [m, p] of [["GET", "/door/house"], ["GET", "/door/chats"], ["GET", "/door/sites"], ["POST", "/door/sites"], ["GET", "/door/access-token"], ["GET", "/v1/models"], ["GET", "/v1/folders"], ["POST", "/v1/ask"], ["POST", "/v1/tasks"], ["POST", "/v1/chat/completions"], ["GET", "/hand/state"], ["GET", "/"], ["GET", "/site/../door/house"], ["GET", "/site/chats"], ["DELETE", "/site/chat"], ["PUT", "/site/state"]] as const) for (const from of [A, undefined]) {
    const r = await raw(m, p, { ...(from ? { origin: from, "sec-fetch-site": "cross-site" } : {}), authorization: `Bearer ${key}`, ...(m === "POST" ? { "content-type": "application/json" } : {}) }, m === "POST" ? "{}" : undefined);
    if (p === "/" && !from) continue; // the empty page, as for everybody
    assert.ok([401, 403, 404].includes(r.status), `${m} ${p} ${from}: ${r.status}`);
  }
  for (const k of [win, code]) assert.equal((await site(A, k, "POST", "/site/chat", chat())).status, 401, "and other tickets do not work at this door");
});

test("a website that points its own name at this computer is still turned away", async () => {
  for (const host of ["recipes.example", `recipes.example:${h.port}`, `localhost.recipes.example:${h.port}`]) assert.equal((await raw("POST", "/site/chat", { host, origin: A, authorization: `Bearer ${key}`, "content-type": "application/json" }, JSON.stringify(chat()))).status, 403);
});

test("what a site sends is cut down to what it may set", async () => {
  const bad = [{ messages: [] }, { messages: "x" }, { messages: [{ role: "tool", content: "x" }] }, { messages: [{ role: "user" }] }, { messages: [{ role: "user", content: [] }] }, { messages: [null] }, { messages: Array(401).fill({ role: "user", content: "x" }) }, { messages: [{ role: "user", content: [{ type: "image_url", image_url: { url: "https://evil.example/x.png" } }] }] }, { messages: [{ role: "user", content: [{ type: "input_audio" }] }] }];
  for (const b of bad) assert.equal((await site(A, key, "POST", "/site/chat", b)).status, 400, JSON.stringify(b).slice(0, 80));
  assert.equal((await site(A, key, "POST", "/site/chat", { messages: [{ role: "user", content: "x".repeat(200_001) }] })).status, 413);
  assert.equal((await site(A, key, "POST", "/site/chat", "not json")).status, 400);
  assert.equal((await raw("POST", "/site/chat", { origin: A, authorization: `Bearer ${key}`, "content-type": "text/plain" }, JSON.stringify(chat()))).status, 415);
  // another model, a grammar and tools are left out and not passed on: with an unknown model this would be a 404
  assert.equal((await site(A, key, "POST", "/site/chat", chat({ model: "somebody-else", grammar: "root ::= \"x\"", tools: [{}], n_predict: 1e9, max_tokens: 1e9 }))).status, 200);
});

test("one site cannot take the model for itself, and taking the yes back stops it in the middle", async () => {
  const story = { messages: [{ role: "user", content: "Tell a long story" }], stream: true }, id = (await W("GET", "/sites")).data.sites.find((s: { origin: string }) => s.origin === A).id;
  let sent!: () => void; const started = new Promise<void>((ok) => { sent = ok; });
  const first = raw("POST", "/site/chat", { origin: A, authorization: `Bearer ${key}`, "content-type": "application/json" }, JSON.stringify(story), (t) => { if (t.includes("word")) sent(); });
  await started;
  const more = [1, 2, 3].map(() => site(A, key, "POST", "/site/chat", story)); await new Promise((ok) => setTimeout(ok, 150));
  assert.equal((await site(A, key, "POST", "/site/chat", story)).status, 429);
  const at = Date.now(); assert.equal((await W("DELETE", `/sites/${id}`)).status, 200);
  const cut = await first; await Promise.all(more); assert.ok(Date.now() - at < 3000); assert.ok(!cut.text.includes("[DONE]") || cut.text.split("word").length < 300, "it did not get the whole story"); assert.match(cut.text, /"code":"not-connected"/, "and it hears why");
  assert.equal((await site(A, key, "POST", "/site/chat", chat())).status, 403); assert.equal(rows("SELECT * FROM site_keys k JOIN sites s ON s.id=k.site WHERE s.origin=?", A).length, 0);
  // and the model is free again for the person
  const mine = await raw("POST", "/v1/chat/completions", { authorization: `Bearer ${code}`, "content-type": "application/json" }, JSON.stringify(chat())); assert.equal(mine.status, 200);
});

test("the small window can ask for a site, but only for one with a yes", async () => {
  assert.equal((await W("POST", "/sites/ask", { origin: A, body: chat() })).status, 401);
  const r = await W("POST", "/sites/ask", { origin: B, body: chat() }); assert.equal(r.data.choices[0].message.content, "Hello from this computer.");
});

test("a yes ends after 90 days without a visit", async () => {
  const k = (await W("POST", "/sites", { origin: B })).data.key; assert.equal((await site(B, k, "GET", "/site/state")).status, 200);
  run("UPDATE site_keys SET seen=?", Date.now() - 91 * 86400_000); assert.equal((await site(B, k, "GET", "/site/state")).status, 401);
});

test("the window that asks cannot be put in a frame, and only it may talk to the site behind it", async () => {
  const nav = { "sec-fetch-mode": "navigate", "sec-fetch-site": "cross-site" }, c = await raw("GET", "/connect", nav), i = await raw("GET", "/", nav);
  if (c.status === 404) return; // the window is not built
  assert.equal(c.status, 200); assert.equal(c.headers["x-frame-options"], "DENY"); assert.match(c.headers["content-security-policy"]!, /frame-ancestors 'none'/); assert.equal(c.headers["cross-origin-opener-policy"], "unsafe-none"); assert.equal(i.headers["cross-origin-opener-policy"], "same-origin");
});
