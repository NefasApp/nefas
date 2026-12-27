// Runs every sample of docs/code.md against a real Nefas (with the stand-in engine), as somebody would who copies it.
import { folder, pretendModel, repo, script, temp } from "./kit.ts";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { join } from "node:path";
import { openHouse, type House } from "../app/src/door/server.ts";
import { readToken } from "../app/src/door/rules.ts";
import { addFromDisk } from "../app/src/parts/shelf.ts";
import { setPref } from "../app/src/base/prefs.ts";
import { closeReader } from "../app/src/rooms/files/desk.ts";
import * as S from "../app/src/rooms/files/shelves.ts";
import { pdf } from "./papers.ts";
import { pictureParts } from "./pictures.ts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

let h: House, token = "", env: Record<string, string> = {};
const doc = readFileSync(join(repo, "docs", "code.md"), "utf8"), work = join(temp, "work");
interface Block { lang: string; tags: string[]; code: string; line: number }
const blocks: Block[] = [...doc.matchAll(/^```(\w+)([^\n]*)\n([\s\S]*?)^```$/gm)].map((m) => ({ lang: m[1], tags: m[2].trim().split(/\s+/).filter(Boolean), code: m[3], line: doc.slice(0, m.index).split("\n").length }));
const run = (cmd: string, args: string[], input?: string) => new Promise<{ code: number | null; out: string; err: string }>((ok) => {
  const p = spawn(cmd, args, { cwd: work, env: { ...process.env, ...env }, windowsHide: true }); let out = "", err = "";
  p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { err += d; }); p.on("error", (e) => { err += e.message; ok({ code: -1, out, err }); }); p.on("exit", (code) => ok({ code, out, err })); p.stdin.end(input);
});

before(async () => {
  setPref("model", (await addFromDisk(pretendModel())).id);
  await pictureParts();
  const lease = await S.addShelf(folder("Lease", { "lease.pdf": pdf(["Lease agreement", "Pets are allowed.", "The notice period is three months."]) })), receipts = await S.addShelf(folder("Receipts", { "a.txt": "Paid on 3 January 2026", "b.txt": "Paid on 9 February 2026" }));
  await Promise.all([S.readShelf(lease.id), S.readShelf(receipts.id)]);
  script([
    { when: "notice", say: "Three months [1]." },
    { when: "Sort these files", shaped: true, say: { says: "Two folders by month.", steps: [{ do: "sort_by", which: { all: true }, by: "month" }] } },
  ]);
  h = await openHouse(); token = await readToken();
  env = { NEFAS_TOKEN: token, NEFAS_ADDRESS: `http://localhost:${h.port}/v1` };
  // the package as npm would put it there
  const at = join(work, "node_modules", "nefas-sdk"); mkdirSync(at, { recursive: true });
  writeFileSync(join(at, "package.json"), JSON.stringify({ name: "nefas-sdk", type: "module", exports: "./index.js" }));
  writeFileSync(join(at, "index.js"), stripTypeScriptTypes(readFileSync(join(repo, "packages/sdk/src/index.ts"), "utf8")));
});
after(async () => { await h.stop(); closeReader(); });

test("there are samples, and each is either run here or is a line for the terminal", () => {
  assert.ok(blocks.filter((b) => b.tags.includes("run")).length >= 11);
  for (const b of blocks.filter((x) => !x.tags.includes("run"))) assert.match(b.code, /^(npx nefas token|export NEFAS_TOKEN="\$\(npx nefas token\)"|npm install nefas-sdk)\n$/, `line ${b.line}`);
});

for (const [i, b] of blocks.entries()) if (b.tags.includes("run")) test(`line ${b.line}: ${b.lang} ${b.tags.slice(1).join(" ")}`, async (t) => {
  if (b.lang === "json") {
    const { nefas } = JSON.parse(b.code).mcpServers;
    assert.deepEqual([nefas.command, nefas.args], ["npx", ["nefas", "mcp"]]);
    const c = new Client({ name: "somebody", version: "1.0.0" });
    await c.connect(new StdioClientTransport({ command: process.execPath, args: [join(repo, "app/src/nefas.ts"), ...nefas.args.slice(1)], env: { ...process.env as Record<string, string>, ...env }, stderr: "ignore" }));
    const tools = (await c.listTools()).tools.map((x) => x.name).sort(), told = [...doc.slice(doc.indexOf("| Tool |")).split("\n\n")[0].matchAll(/^\| `(\w+)`/gm)].map((m) => m[1]).sort();
    assert.deepEqual(tools, told);
    await c.close();
    return;
  }
  if (b.lang === "sh") {
    if (process.platform === "win32") return t.skip("the shell lines are for Mac and Linux");
    const r = await run("sh", ["-c", b.code.replaceAll("localhost:4747", `localhost:${h.port}`)]);
    assert.equal(r.code, 0, r.err); assert.doesNotMatch(r.out, /"error"/); assert.ok(r.out.length > 20, r.out);
    if (b.code.includes('"stream": true')) assert.match(r.out, /data: \{[\s\S]+data: \[DONE\]\s*$/); else JSON.parse(r.out);
    return;
  }
  const file = join(work, `sample-${i}.mjs`); writeFileSync(file, b.code);
  const r = await run(process.execPath, [file]);
  assert.equal(r.code, 0, r.err || r.out);
  if (b.tags.includes("folder")) assert.equal(r.out, "Three months [1].\nlease.pdf 3\n");
  else if (b.tags.includes("pictures")) assert.equal(readFileSync(join(work, "staircase.png")).subarray(1, 4).toString(), "PNG");
  else if (b.tags.includes("events")) assert.equal(r.out, "hello\n");
  else if (b.tags.includes("task")) assert.match(r.out, /^waiting\nmake_folder  20[\s\S]*move a\.txt 20/);
  else if (b.code.includes("NefasError")) assert.match(r.out, /^no-folder Nefas does not know the folder/);
  else assert.match(r.out, /You said: /);
});

test("every address in the table is there", async () => {
  const l = [...doc.slice(doc.indexOf("| Request |")).split("\n\n")[0].matchAll(/^\| `(GET|POST) (\/v1\/[^`]+)`/gm)];
  assert.ok(l.length >= 11);
  for (const [, method, path] of l) {
    const c = new AbortController(), r = await fetch(`http://localhost:${h.port}${path.replace("{id}", "nothere")}`, { method, signal: c.signal, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: method === "POST" ? "{}" : undefined });
    if (path !== "/v1/events") { const x = await r.json() as { error?: { code: string } }; assert.notEqual(x.error?.code, "no-door", path); }
    c.abort();
  }
});

test("links between the docs lead somewhere", () => {
  for (const f of readdirSync(join(repo, "docs")).filter((x) => x.endsWith(".md"))) for (const [, to] of readFileSync(join(repo, "docs", f), "utf8").matchAll(/\]\((?!https?:|#)([^)#\s]+)/g)) assert.ok(existsSync(join(repo, "docs", to)), `${f} -> ${to}`);
});
