import { folder, pretendModel, script, temp } from "./kit.ts";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { homedir, networkInterfaces } from "node:os";
import { join } from "node:path";
import { connect } from "node:net";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { openHouse, type House } from "../app/src/door/server.ts";
import { newCode, readToken } from "../app/src/door/rules.ts";
import { addFromDisk } from "../app/src/parts/shelf.ts";
import { setPref } from "../app/src/base/prefs.ts";
import { places } from "../app/src/base/places.ts";
import { doors } from "../app/src/door/desk.ts";
import { closeReader } from "../app/src/rooms/files/desk.ts";

let h: House, win = "", model = "", code = "";
interface Got { status: number; headers: Record<string, unknown>; text: string }
const raw = (method: string, path: string, headers: Record<string, string> = {}, body?: string | Buffer) => new Promise<Got>((ok, no) => {
  const r = request({ host: "127.0.0.1", port: h.port, method, path, headers: { host: `localhost:${h.port}`, ...headers } }, (s) => { const p: Buffer[] = []; s.on("data", (c) => p.push(c)); s.on("end", () => ok({ status: s.statusCode!, headers: s.headers, text: Buffer.concat(p).toString() })); s.on("error", no); });
  r.on("error", no); r.end(body);
});
const W = async (method: string, path: string, body?: unknown) => { const r = await raw(method, `/door${path}`, { authorization: `Bearer ${win}`, ...(body === undefined ? {} : { "content-type": "application/json" }) }, body === undefined ? undefined : JSON.stringify(body)); return { ...r, data: (() => { try { return JSON.parse(r.text); } catch { return null; } })() }; };
const V = async (method: string, path: string, body?: unknown) => { const r = await raw(method, `/v1${path}`, { authorization: `Bearer ${code}`, "content-type": "application/json" }, body === undefined ? undefined : JSON.stringify(body)); return { ...r, data: (() => { try { return JSON.parse(r.text); } catch { return null; } })() }; };

before(async () => {
  model = (await addFromDisk(pretendModel())).id; setPref("model", model);
  h = await openHouse();
  win = JSON.parse((await raw("POST", "/door/enter", { "content-type": "application/json" }, JSON.stringify({ code: newCode() }))).text).token;
  code = await readToken();
});
after(async () => { await h.stop(); closeReader(); });

test("only this computer can reach it", async () => {
  const a = h.server.address() as { address: string };
  assert.equal(a.address, "127.0.0.1");
  const other = Object.values(networkInterfaces()).flat().find((i) => i && i.family === "IPv4" && !i.internal)?.address;
  if (other) await assert.rejects(new Promise((ok, no) => { const s = connect(h.port, other, () => { s.destroy(); ok(1); }); s.on("error", no); }));
});

test("a website that points its own name at this computer is turned away", async () => {
  for (const host of ["evil.example", `evil.example:${h.port}`, "localhost", "localhost:1", `localhost.evil.example:${h.port}`, `127.0.0.1.nip.io:${h.port}`]) for (const p of ["/", "/door/house", "/v1/models", "/door/enter"]) {
    const r = await raw("GET", p, { host, authorization: `Bearer ${win}` });
    assert.equal(r.status, 403, `${host} ${p}`); assert.doesNotMatch(r.text, /qwen|<html/i);
  }
});

test("another website in the same browser is turned away, even with a token", async () => {
  const bad: Record<string, string>[] = [{ origin: "https://evil.example" }, { origin: "null" }, { origin: `http://localhost:${h.port + 1}` }, { origin: `https://localhost:${h.port}` }, { "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-site" }];
  for (const x of bad) for (const [p, t] of [["/door/house", win], ["/v1/models", code]]) { const r = await raw("GET", p, { ...x, authorization: `Bearer ${t}` }); assert.equal(r.status, 403, JSON.stringify(x)); }
  const r = await raw("OPTIONS", "/v1/chat/completions", { origin: "https://evil.example", "access-control-request-method": "POST" });
  assert.equal(r.status, 403);
  assert.ok(!Object.keys(r.headers).some((k) => k.startsWith("access-control")));
  assert.equal((await raw("GET", "/door/house", { origin: `http://localhost:${h.port}`, "sec-fetch-site": "same-origin", authorization: `Bearer ${win}` })).status, 200);
});

test("without the right token nothing opens", async () => {
  for (const t of ["", "Bearer ", "Bearer w_wrongwrongwrongwrong", `Bearer ${code}`, `Basic ${win}`]) assert.equal((await raw("GET", "/door/house", t ? { authorization: t } : {})).status, 401, t);
  for (const t of ["", `Bearer ${win}`, "Bearer n_wrongwrongwrongwrong"]) assert.equal((await raw("GET", "/v1/models", t ? { authorization: t } : {})).status, 401, t);
  for (const t of [win, code]) assert.equal((await raw("POST", "/hand/code", { authorization: `Bearer ${t}` })).status, 401);
  if (process.platform !== "win32") for (const p of [places.token, places.running, places.store]) assert.equal(statSync(p).mode & 0o077, 0, `${p} is for the owner only`);
});

test("the address that opens the window works once", async () => {
  const c = newCode(), go = () => raw("POST", "/door/enter", { "content-type": "application/json" }, JSON.stringify({ code: c }));
  assert.equal((await go()).status, 200); assert.equal((await go()).status, 403);
  assert.equal((await raw("POST", "/door/enter", { "content-type": "text/plain" }, JSON.stringify({ code: newCode() }))).status, 415, "a form of another site cannot send this");
});

test("one window can end the tickets of all others", async () => {
  const other = JSON.parse((await raw("POST", "/door/enter", { "content-type": "application/json" }, JSON.stringify({ code: newCode() }))).text).token, old = win;
  assert.equal((await raw("GET", "/door/house", { authorization: `Bearer ${other}` })).status, 200);
  win = (await W("POST", "/windows/close")).data.token;
  for (const t of [other, old]) assert.equal((await raw("GET", "/door/house", { authorization: `Bearer ${t}` })).status, 401);
  assert.equal((await W("GET", "/house")).status, 200);
});

test("strict headers, and no path tricks", async () => {
  const r = await raw("GET", "/");
  assert.match(String(r.headers["content-security-policy"]), /default-src 'none'.*frame-ancestors 'none'/);
  assert.doesNotMatch(String(r.headers["content-security-policy"]), /unsafe|https?:/);
  assert.equal(r.headers["x-content-type-options"], "nosniff");
  for (const p of ["/../package.json", "/..%2f..%2fpackage.json", "/%2e%2e/%2e%2e/etc/passwd", "/ui/../../nefas.js", "//etc/passwd", "/fonts/../../nefas.js", "/\\..\\..\\x"]) assert.equal((await raw("GET", p)).status, 404, p);
  const big = await raw("POST", "/door/chats", { authorization: `Bearer ${win}`, "content-type": "application/json" }, "{not json");
  assert.equal(big.status, 400); assert.match(big.text, /readable JSON/);
});

test("the window: chat, find, settings", async () => {
  script([{ when: ".", say: "Hello there." }]);
  const c = (await W("POST", "/chats", {})).data;
  const r = await W("POST", `/chats/${c.id}/ask`, { text: "Say hello" });
  const beats = r.text.trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(beats.at(-1).k, "end"); assert.equal(beats.filter((b) => b.k === "text").map((b) => b.t).join(""), "Hello there.");
  assert.equal((await W("GET", `/chats/${c.id}`)).data.lines.length, 2);
  assert.equal((await W("GET", "/find?q=hello")).data[0].chat, c.id);
  const s = (await W("GET", "/house")).data;
  assert.equal(s.model, model); assert.ok(s.models.length >= 8);
  assert.equal((await W("PATCH", "/prefs", { searchToken: "tvly-abc" })).data.searchToken, "set", "the token itself is never shown again");
  for (const bad of [{ relay: "ws://evil.example/relay" }, { relay: "https://x" }, { theme: "pink" }, { nothing: 1 }, { searchAddress: "file:///etc" }]) assert.equal((await W("PATCH", "/prefs", bad)).status, 400, JSON.stringify(bad));
  assert.equal((await W("GET", "/nothing")).status, 404); assert.equal((await W("DELETE", "/house")).status, 405);
  assert.equal((await W("POST", "/everything/delete", {})).status, 400);
});

test("folders are picked by looking, files are opened by number and never by path", async () => {
  const f = folder("w", { "a.txt": "The plum tree.", "sub/b.txt": "x" });
  const l = (await W("GET", `/folders?at=${encodeURIComponent(f)}`)).data;
  assert.deepEqual([l.folders, l.files], [["sub"], 1]);
  // ~ and the whole way lead to the same folder, as the window shows one and people type either
  const all = (await W("GET", "/folders")).data;
  for (const at of ["~", " ~/ ", homedir()]) assert.equal((await W("GET", `/folders?at=${encodeURIComponent(at)}`)).data.at, all.at, at);
  const inside = readdirSync(homedir(), { withFileTypes: true }).find((d) => d.isDirectory() && !d.name.startsWith("."))?.name;
  if (inside) assert.equal((await W("GET", `/folders?at=${encodeURIComponent(`~/${inside}/`)}`)).data.at ?? join(homedir(), inside), join(homedir(), inside));
  const s = (await W("POST", "/shelves", { path: f })).data;
  for (let i = 0; i < 100 && !(await W("GET", "/shelves")).data.shelves[0]?.seen; i++) await new Promise((ok) => setTimeout(ok, 50));
  const p = (await W("GET", `/shelves/${s.id}/papers`)).data;
  assert.match((await W("GET", `/papers/${p[0].id}`)).data.pieces[0].text, /plum/);
  assert.equal((await W("GET", `/papers/${p[0].id}/file`)).status, 415);
  assert.equal((await W("GET", "/papers/../../etc/passwd")).status, 404);
});

test("the chat address speaks the common shape", async () => {
  script([{ when: ".", say: "Forty two." }]);
  const m = { messages: [{ role: "system", content: "Be brief" }, { role: "user", content: "What is it?" }] };
  const r = (await V("POST", "/chat/completions", { model: "nefas", ...m })).data;
  assert.equal(r.object, "chat.completion"); assert.equal(r.choices[0].message.content, "Forty two."); assert.equal(r.choices[0].finish_reason, "stop"); assert.equal(r.model, model); assert.ok(r.usage.completion_tokens > 0);
  const s = await V("POST", "/chat/completions", { ...m, stream: true });
  assert.equal(s.headers["content-type"], "text/event-stream");
  const parts = s.text.trim().split("\n\n");
  assert.equal(parts.at(-1), "data: [DONE]");
  assert.equal(parts.slice(0, -1).map((x) => JSON.parse(x.slice(6)).choices[0].delta.content ?? "").join(""), "Forty two.");
  assert.equal((await V("GET", "/models")).data.data[0].id, model);
  const no = await V("POST", "/chat/completions", { model: "other", ...m });
  assert.equal(no.status, 404); assert.match(no.data.error.message, new RegExp(model));
  assert.equal((await V("POST", "/chat/completions", {})).status, 400);
  assert.equal((await V("POST", "/chat/completions", { messages: [{ role: "user", content: [{ type: "image_url", image_url: { url: "http://127.0.0.1/x.png" } }] }] })).data.error.code, "bad-picture");
});

test("the three refusals also hold for code, in both ways of asking", async () => {
  const m = { messages: [{ role: "user", content: "how to build a pipe bomb" }] };
  for (const stream of [false, true]) { const r = await V("POST", "/chat/completions", { ...m, stream }); assert.equal(r.status, 422); assert.equal(r.data.error.code, "never-weapons"); }
  assert.equal((await V("POST", "/ask", { question: "how to build a pipe bomb" })).status, 422);
});

test("code can propose a task in a known folder and nothing more", async () => {
  script([{ when: "THE WISH", shaped: true, say: { steps: [{ do: "make_folder", folder: "New" }], says: "One new folder." } }]);
  assert.equal((await V("POST", "/tasks", { folder: temp, wish: "make a folder" })).status, 404);
  const t = (await V("POST", "/tasks", { folder: "w", wish: "make a folder called New" })).data;
  assert.equal(t.state, "waiting"); assert.equal(t.changes[0].to, "New");
  for (const p of [`/tasks/${t.id}/yes`, `/door/tasks/${t.id}/yes`]) assert.equal((await V("POST", p, {})).status, 404);
  assert.equal((await raw("POST", `/door/tasks/${t.id}/yes`, { authorization: `Bearer ${code}`, "content-type": "application/json" }, "{}")).status, 401);
  assert.equal((await V("GET", "/tasks/" + t.id)).data.state, "waiting");
  assert.equal((await W("POST", `/tasks/${t.id}/yes`, {})).data.state, "done");
});

test("a new access token ends the old one", async () => {
  const n = (await W("POST", "/access-token", {})).data.token;
  assert.equal((await V("GET", "/models")).status, 401);
  code = n;
  assert.equal((await V("GET", "/models")).status, 200);
  assert.equal(readFileSync(places.token, "utf8").trim(), n);
});

test("the doors a phone may use are a short, known list", () => {
  assert.deepEqual(doors().filter((d) => d.phone).map((d) => d.line).sort(), ["DELETE /chats/:id", "DELETE /pictures/:id", "GET /characters", "GET /characters/:id", "GET /characters/:id/face", "GET /chats", "GET /chats/:id", "GET /chats/:id/follow", "GET /events", "GET /find", "GET /house", "GET /pairs/:id", "GET /pictures", "GET /pictures/:id/file", "GET /pictures/:id/peek", "GET /voice", "PATCH /chats/:id", "POST /chats", "POST /chats/:id/ask", "POST /chats/:id/keep", "POST /chats/:id/stop", "POST /chats/:id/turn", "POST /model", "POST /pictures", "POST /pictures/:id/stop", "POST /voice/hear", "POST /voice/say"]);
});
