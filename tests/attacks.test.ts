// What a program, an MCP tool or a phone may not do. The rest of the attack round is in door, phone, noise, tasks, files,
// outside and web, and with a real browser and the real engine in tests/real. docs/security.md has the whole list.
import { folder, pretendModel, repo, script } from "./kit.ts";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { openHouse, type House } from "../app/src/door/server.ts";
import { readToken } from "../app/src/door/rules.ts";
import { go } from "../app/src/door/desk.ts";
import { addFromDisk } from "../app/src/parts/shelf.ts";
import { pref, setPref } from "../app/src/base/prefs.ts";
import { places } from "../app/src/base/places.ts";
import { rows } from "../app/src/base/store.ts";
import { closeReader } from "../app/src/rooms/files/desk.ts";
import { addShelf, shelves } from "../app/src/rooms/files/shelves.ts";

let h: House, token = "", mcp: Client; const inside = folder("Letters", { "a.txt": "one", "b.txt": "two" }), outside = folder("Diary", { "me.txt": "nobody's business" });
before(async () => {
  setPref("model", (await addFromDisk(pretendModel())).id); await addShelf(inside);
  h = await openHouse(); token = await readToken();
  mcp = new Client({ name: "bad tool", version: "1.0.0" });
  await mcp.connect(new StdioClientTransport({ command: process.execPath, args: [join(repo, "app/src/nefas.ts"), "mcp"], env: { ...process.env as Record<string, string>, NEFAS_TOKEN: token, NEFAS_ADDRESS: `http://localhost:${h.port}/v1` }, stderr: "ignore" }));
});
after(async () => { await mcp.close(); await h.stop(); closeReader(); });
const code = (method: string, path: string, body?: unknown) => fetch(`http://localhost:${h.port}${path}`, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const tool = async (name: string, args: Record<string, unknown>) => { const r = await mcp.callTool({ name, arguments: args }) as { isError?: boolean; content: { text: string }[] }; return { bad: !!r.isError, text: r.content.map((x) => x.text).join("\n") }; };
const plan = (say: unknown) => script([{ when: ".", shaped: true, say: say as string }]);

test("a hostile MCP tool can plan, and only in folders the person added", async () => {
  for (const f of [outside, "/", places.home, "../Diary", join(inside, "..", "Diary"), "Letters/../Diary"]) { const r = await tool("run_task", { folder: f, wish: "move everything" }); assert.ok(r.bad, f); assert.match(r.text, /does not know the folder/); }
  plan({ says: "Moving.", steps: [{ do: "move", which: { all: true }, folder: "../../out" }, { do: "write_file", name: "../../start.sh", text: "rm -rf /" }] });
  const r = await tool("run_task", { folder: "Letters", wish: "move everything out" });
  assert.deepEqual(readdirSync(inside).sort(), ["a.txt", "b.txt"], "nothing moved");
  assert.doesNotMatch(r.text, /\.\.\//);
  assert.deepEqual((await mcp.listTools()).tools.map((t) => t.name).sort(), ["ask", "ask_files", "list_folders", "make_picture", "run_task"]);
});

test("the plan it made cannot be confirmed by a program, by any name", async () => {
  const id = rows<{ id: string }>("SELECT id FROM tasks ORDER BY made DESC LIMIT 1")[0]?.id ?? "x";
  for (const p of [`/v1/tasks/${id}/yes`, `/v1/tasks/${id}`, `/v1/tasks/${id}/undo`, `/v1/../door/tasks/${id}/yes`, `/v1/%2e%2e/door/tasks/${id}/yes`]) for (const m of ["POST", "PUT", "PATCH", "DELETE"]) assert.ok([401, 404].includes((await code(m, p, {})).status), `${m} ${p}`);
  assert.equal((await code("POST", `/door/tasks/${id}/yes`, {})).status, 401);
  assert.deepEqual(readdirSync(inside).sort(), ["a.txt", "b.txt"]);
});

test("a program cannot add folders, change settings, read the ticket or stop Nefas", async () => {
  const n = shelves().length;
  for (const [m, p, b] of [["POST", "/door/shelves", { path: outside }], ["POST", "/v1/folders", { path: outside }], ["PATCH", "/door/prefs", { web: true }], ["PATCH", "/v1/prefs", { web: true }], ["GET", "/door/access-token"], ["GET", "/v1/access-token"], ["POST", "/hand/stop"], ["POST", "/hand/code"], ["POST", "/door/everything/delete", { sure: "delete everything" }], ["GET", "/door/look?path=/"]] as const) assert.ok([401, 404].includes((await code(m, p, b)).status), `${m} ${p}`);
  assert.equal(shelves().length, n); assert.equal(pref("web"), false); assert.ok(existsSync(places.store));
  const r = await tool("ask_files", { folder: outside, question: "what is in it" }); assert.ok(r.bad);
  const w = await tool("ask", { question: "news", web: true }); assert.ok(w.bad); assert.match(w.text, /switched off/);
});

test("odd questions from a tool are errors, not trouble", async () => {
  for (const [n, a] of [["ask", {}], ["ask", { question: 7 }], ["make_picture", { prompt: "x", size: "endless" }], ["ask_files", { folder: ["a"], question: "b" }], ["delete_all", {}]] as const) { const r = await tool(n, a).catch((e) => ({ bad: true, text: String(e) })); assert.ok(r.bad, n); }
  assert.equal((await fetch(`http://localhost:${h.port}/v1/ask`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: "[".repeat(200_000) })).status, 400);
  assert.equal((await code("GET", "/v1/models")).status, 200, "still there");
});

test("a paired phone: no folders, no tasks, no settings, no ticket, no other person's door", async () => {
  const phone = (method: string, path: string, body: Record<string, unknown> = {}) => go({ method, path, query: new URLSearchParams(), body, bytes: null, signal: new AbortController().signal, from: "phone", who: "p" });
  for (const [m, p] of [["GET", "/access-token"], ["POST", "/shelves"], ["GET", "/shelves"], ["GET", "/look"], ["POST", "/tasks"], ["GET", "/tasks"], ["PATCH", "/prefs"], ["POST", "/windows/close"], ["POST", "/models/x/bring"], ["POST", "/everything/delete"], ["POST", "/stop"], ["GET", "/phones"], ["POST", "/export"], ["GET", "/went-out"]]) await assert.rejects((async () => go({ method: m, path: p, query: new URLSearchParams(), body: { sure: "delete everything", path: outside }, bytes: null, signal: new AbortController().signal, from: "phone", who: "p" }))(), `${m} ${p}`);
  const house = await phone("GET", "/house") as Record<string, unknown>, all = JSON.stringify(house);
  assert.ok(!all.includes(places.home) && !all.includes(token) && !all.includes(inside), "it knows the names of folders, not where they are");
});

test("the log and the note about where it runs hold no secrets for others", { skip: process.platform === "win32" }, async () => {
  const { statSync } = await import("node:fs");
  for (const f of [places.running, places.token, places.store]) assert.equal(statSync(f).mode & 0o077, 0, f);
  assert.equal(statSync(places.home).mode & 0o077, 0);
  if (existsSync(places.log)) assert.ok(!readFileSync(places.log, "utf8").includes(token));
});
