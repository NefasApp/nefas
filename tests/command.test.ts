// The command itself, run as a program of its own in an empty folder.
import { pretendModel, repo, temp } from "./kit.ts";
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const home = join(temp, "stranger"), port = 3580 + (process.pid % 15), env = { ...process.env, NEFAS_HOME: home, NEFAS_PORT: "", NO_COLOR: "1" };
const left: ChildProcess[] = [];
after(() => { for (const p of left) p.kill("SIGKILL"); });
const start = (...a: string[]) => { const p = spawn(process.execPath, [join(repo, "app/src/nefas.ts"), ...a], { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }); left.push(p); return p; };
const nefas = (...a: string[]) => new Promise<{ code: number | null; out: string }>((ok) => { const p = start(...a); let out = ""; p.stdout!.on("data", (d) => { out += d; }); p.stderr!.on("data", (d) => { out += d; }); p.on("exit", (code) => ok({ code, out })); });
const heard = (p: ChildProcess, w: RegExp) => new Promise<string>((ok, no) => { let t = ""; const f = (d: Buffer) => { t += d; if (w.test(t)) ok(t); }; p.stdout!.on("data", f); p.stderr!.on("data", f); p.on("exit", () => no(new Error(`it stopped: ${t}`))); });

test("help, version, and a word it does not know", async () => {
  assert.match((await nefas("help")).out, /nefas doctor/);
  assert.equal((await nefas("--version")).out.trim(), JSON.parse(readFileSync(join(repo, "app/package.json"), "utf8")).version);
  const r = await nefas("dance"); assert.equal(r.code, 1); assert.match(r.out, /no command called "dance"[\s\S]*nefas help/);
  assert.equal((await nefas("--port", "80")).code, 1);
});

test("asking it things before it was ever started", async () => {
  const s = await nefas("status"); assert.equal(s.code, 1); assert.match(s.out, /not running/);
  assert.match((await nefas("stop")).out, /not running/);
});

test("start in front, a second start opens the same one, Ctrl+C ends it", async () => {
  const p = start("--port", String(port)), t = await heard(p, /#in=\S+/), link = /http:\/\/localhost:(\d+)\/#in=\S+/.exec(t)!;
  assert.equal(Number(link[1]), port);
  assert.equal((await fetch(`http://localhost:${port}/hand/state`)).status, 401);
  const again = await nefas(); assert.equal(again.code, 0); assert.match(again.out, new RegExp(`localhost:${port}/#in=`)); assert.notEqual(/#in=(\S+)/.exec(again.out)![1], /#in=(\S+)/.exec(t)![1]);
  const gone = new Promise((ok) => p.on("exit", ok));
  p.kill("SIGINT"); await gone;
  if (process.platform !== "win32") { assert.equal(p.exitCode, 0); assert.ok(!existsSync(join(home, "running.json"))); }
});

test("start in the background, status, doctor, token, stop", async () => {
  const s = await nefas("start", "--port", String(port)); assert.equal(s.code, 0, s.out); assert.match(s.out, /keeps running/);
  assert.match((await nefas("status")).out, new RegExp(`running at http://localhost:${port}`));
  const token = (await nefas("token")).out.trim(); assert.match(token, /^n_/);
  const r = await fetch(`http://localhost:${port}/v1/models`, { headers: { authorization: `Bearer ${token}` } }); assert.equal(r.status, 200);
  const d = await nefas("doctor"); assert.match(d.out, /Node \d+[\s\S]*GB memory[\s\S]*chats are readable[\s\S]*running at/); assert.equal(d.code, 0, d.out);
  const n = (await nefas("token", "--new")).out.trim(); assert.notEqual(n, token);
  assert.match((await nefas("stop")).out, /has stopped/); assert.equal((await nefas("status")).code, 1);
});

test("a newer version takes the place of an older one that still runs, and an older one never does", async () => {
  const { DatabaseSync } = await import("node:sqlite"), note = join(home, "running.json"), says = (version: string) => { const r = JSON.parse(readFileSync(note, "utf8")); writeFileSync(note, JSON.stringify({ ...r, version })); return r.pid as number; };
  const now = JSON.parse(readFileSync(join(repo, "app/package.json"), "utf8")).version, first = start("--port", String(port)); await heard(first, /#in=\S+/);
  const pid = says("99.0.0"); assert.match((await nefas()).out, /#in=/); assert.equal(first.exitCode, null, "a newer one that runs is left alone");
  // it is in the middle of something and nobody is there to say yes: it goes on, and the person hears why
  const db = new DatabaseSync(join(home, "nefas.sqlite")); db.exec("PRAGMA busy_timeout=4000; INSERT INTO chats(id,title,made,changed) VALUES('c1','Kept',1,1); INSERT INTO lines(id,chat,role,text,state,made) VALUES('l1','c1','assistant','Half an','writing',1)");
  says("0.1.3"); const busy = await nefas(); assert.match(busy.out, /Nefas 0\.1\.3 is still running, and it is working on an answer[\s\S]*keeps running[\s\S]*#in=/); assert.equal(first.exitCode, null);
  db.exec("UPDATE lines SET state='done'"); db.close();
  const gone = new Promise((ok) => first.on("exit", ok)), next = start("--port", String(port)), t = await heard(next, /#in=\S+/); await gone;
  assert.match(t, new RegExp(`Nefas 0\\.1\\.3 has stopped, ${now.replaceAll(".", "\\.")} takes its place`)); assert.match(t, new RegExp(`localhost:${port}/`), "at the same address");
  const r = JSON.parse(readFileSync(note, "utf8")); assert.equal(r.version, now); assert.notEqual(r.pid, pid);
  const after = new DatabaseSync(join(home, "nefas.sqlite"), { readOnly: true }); assert.equal((after.prepare("SELECT text FROM lines").get() as { text: string }).text, "Half an"); after.close();
  // the same from the background
  says("0.1.3"); const end = new Promise((ok) => next.on("exit", ok)), b = await nefas("start", "--port", String(port)); await end; assert.equal(b.code, 0, b.out); assert.match(b.out, /takes its place[\s\S]*keeps running/); assert.equal(JSON.parse(readFileSync(note, "utf8")).version, now);
  assert.match((await nefas("stop")).out, /has stopped/);
});

test("which version is newer", async () => {
  const { newer } = await import("../app/src/command/takeover.ts");
  for (const [a, b, more] of [["0.1.4", "0.1.3", 1], ["0.1.10", "0.1.9", 1], ["0.2.0", "0.1.99", 1], ["0.1.3", "0.1.4", -1], ["0.1.4", "0.1.4", 0]] as const) assert.equal(Math.sign(newer(a, b)), more, `${a} ${b}`);
});

test("a port that is taken: it takes the next one", async () => {
  const { createServer } = await import("node:net"), s = createServer(); await new Promise<void>((ok) => s.listen(port, "127.0.0.1", ok));
  const p = start("--port", String(port)), t = await heard(p, /#in=\S+/); assert.match(t, new RegExp(`localhost:${port + 1}/`));
  s.close(); const gone = new Promise((ok) => p.on("exit", ok)); p.kill(); await gone;
});

test("remove asks first, and then nothing is left", async () => {
  pretendModel(); writeFileSync(join(home, "models", "x.gguf"), "x");
  const no = await nefas("remove"); assert.equal(no.code, 1); assert.match(no.out, /Nothing was deleted/); assert.ok(existsSync(join(home, "models", "x.gguf")));
  const yes = await nefas("remove", "--yes"); assert.equal(yes.code, 0, yes.out); assert.match(yes.out, /Done/);
  assert.deepEqual(existsSync(home) ? readdirSync(home) : [], []);
});

test("ended by force, it leaves nothing running: the next start ends what was left, and only that", async () => {
  const { sweep } = await import("../app/src/base/run.ts"), { places, makePlaces } = await import("../app/src/base/places.ts"); makePlaces();
  const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } }, url = JSON.stringify(new URL("../app/src/base/run.ts", import.meta.url).href);
  const p = spawn(process.execPath, ["--input-type=module", "-e", `const { begin } = await import(${url}); console.log(begin(process.execPath, ["-e", "setTimeout(() => {}, 60000)", "nefas-left-behind"]).pid); setInterval(() => {}, 1000);`], { env: process.env, stdio: ["ignore", "pipe", "pipe"] }); left.push(p);
  const pid = Number(await heard(p, /\d+\n/)); assert.ok(alive(pid));
  const gone = new Promise((ok) => p.on("exit", ok)); p.kill("SIGKILL"); await gone;
  const other = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" }); left.push(other);
  const l = JSON.parse(readFileSync(places.children, "utf8")); l.push({ pid: other.pid, words: ["nefas-left-behind"] }, { pid: process.pid, words: [] }, { pid: "1", words: ["x"] }, { pid: 1, words: ["launchd"] }); writeFileSync(places.children, JSON.stringify(l));
  assert.equal(await sweep(), process.platform === "win32" ? 0 : 1); // Windows ends the programs of a program that is gone by itself
  for (let i = 0; i < 40 && alive(pid); i++) await new Promise((ok) => setTimeout(ok, 50));
  assert.ok(!alive(pid)); assert.ok(alive(other.pid!)); assert.equal(await sweep(), 0);
});
