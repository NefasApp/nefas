import { pretendModel, repo, script } from "./kit.ts";
import test, { before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addFromDisk } from "../app/src/parts/shelf.ts";
import { ask, dated, follow } from "../app/src/rooms/answer.ts";
import * as C from "../app/src/rooms/chats.ts";
import { inLine, rest, say, wake } from "../app/src/brain/runner.ts";
import { setPref } from "../app/src/base/prefs.ts";
import { places } from "../app/src/base/places.ts";

const long = (w: string) => `${w} `.repeat(900);
const copies = (chat = "") => (existsSync(places.read) ? readdirSync(places.read).filter((f) => f.startsWith(chat)) : []);
async function talk(chat: string, text: string): Promise<void> { ask(chat, { text }); for await (const b of follow(chat)) if (b.k === "trouble") throw new Error(b.what); }
/** How many tokens the engine has to read when this chat is asked on, straight from the engine. */
async function reads(chat: string, text: string): Promise<number> {
  return inLine(async () => {
    const a = await wake();
    const t = C.thread(chat).map((l) => l.text);
    const r = await say(a, { chat, lines: [{ role: "system", content: "s" }, ...t.map((x, i) => ({ role: i % 2 ? "assistant" as const : "user" as const, content: x })), { role: "user", content: text }] });
    return r.read;
  });
}
before(async () => { setPref("model", (await addFromDisk(pretendModel("one.gguf"))).id); setPref("memoryRoom", 32768); script([]); });

test("after the model slept, a long chat is not read again", async () => {
  const c = C.newChat();
  await reads(c.id, long("lease"));
  assert.equal(copies(c.id).length, 0, "nothing is written while the model still knows it");
  await inLine(rest);
  assert.equal(copies(c.id).length, 1);
  if (process.platform !== "win32") assert.equal(statSync(places.read).mode & 0o777, 0o700);
  const again = await reads(c.id, long("lease"));
  assert.ok(again < 100, `${again} tokens were read again`);
});

test("without the copy it would read everything, and Off means no copies", async () => {
  const c = C.newChat();
  await reads(c.id, long("boiler"));
  await inLine(rest);
  assert.equal(copies(c.id).length, 1);
  setPref("keepRead", 0); C.tidyCopies();
  assert.equal(copies().length, 0);
  assert.ok((await reads(c.id, long("boiler"))) > 1000);
  await inLine(rest);
  assert.equal(copies().length, 0);
  setPref("keepRead", 4);
});

test("going back and forth between two chats keeps both", async () => {
  const a = C.newChat(), b = C.newChat();
  await talk(a.id, long("garden"));
  await talk(b.id, long("kitchen"));
  assert.equal(copies(a.id).length, 1, "the first went to disk when the second began");
  await talk(a.id, "And then?");
  assert.equal(copies(b.id).length, 1);
  assert.deepEqual(C.thread(a.id).map((l) => l.state), ["done", "done", "done", "done"]);
});

test("a side question that belongs to no chat does not lose the chat", async () => {
  const c = C.newChat();
  await reads(c.id, long("window"));
  await inLine(async () => say(await wake(), { lines: [{ role: "user", content: "A question from somebody's own code" }] }));
  assert.equal(copies(c.id).length, 1);
});

test("a short chat is not worth a file", async () => {
  const c = C.newChat();
  await reads(c.id, "Hello");
  await inLine(rest);
  assert.equal(copies(c.id).length, 0);
});

test("a broken copy is thrown away and the chat is simply read", async () => {
  const c = C.newChat();
  await reads(c.id, long("receipt"));
  await inLine(rest);
  const [f] = copies(c.id);
  writeFileSync(join(places.read, f), "broken");
  assert.ok((await reads(c.id, long("receipt"))) > 1000);
  await inLine(rest);
  assert.ok(statSync(join(places.read, copies(c.id)[0])).size > 1000);
});

test("another model never gets the copy", async () => {
  const c = C.newChat(), first = await reads(c.id, long("ladder"));
  await inLine(rest);
  const old = copies(c.id);
  setPref("model", (await addFromDisk(pretendModel("two.gguf"))).id);
  assert.equal(await reads(c.id, long("ladder")), first);
  await inLine(rest);
  assert.equal(copies(c.id).length, 2);
  assert.ok(copies(c.id).includes(old[0]));
});

test("a deleted chat takes its copies with it, also when the model still holds it", async () => {
  const c = C.newChat();
  await reads(c.id, long("secret"));
  await inLine(rest);
  await reads(c.id, long("secret"));
  C.dropChat(c.id);
  assert.equal(copies(c.id).length, 0);
  await inLine(rest);
  assert.equal(copies(c.id).length, 0);
});

test("half written files and copies of chats that are gone are swept at the start", async () => {
  const c = C.newChat();
  await reads(c.id, long("fence"));
  await inLine(rest);
  const good = copies(c.id)[0];
  writeFileSync(join(places.read, `${good}.new`), "half");
  writeFileSync(join(places.read, "nobody-0123456789abcdef.read"), "old");
  C.tidyCopies();
  assert.deepEqual(copies(c.id), [good]);
  assert.equal(copies("nobody").length, 0);
});

test("the start of a chat stays the same on the next day, and the model still learns what day it is", () => {
  const d = (day: number) => new Date(2026, 11, day, 12).getTime(), l = (id: string, day: number) => ({ id, role: "user" as const, made: d(day) });
  const list = [l("a", 28), l("b", 28), l("c", 29), l("d", 29), l("e", 31)], on = dated(list, d(28));
  assert.equal(on({ id: "a" }, "x"), "x");
  assert.equal(on({ id: "b" }, "x"), "x");
  assert.match(on({ id: "c" }, "x"), /^\(It is Tuesday,? 29 December 2026 now\.\)\n\nx$/);
  assert.equal(on({ id: "d" }, "x"), "x");
  assert.match(on({ id: "e" }, "x"), /Thursday,? 31 December 2026/);
  // asking on never changes a line that was read already
  const later = dated([...list, l("f", 31)], d(28));
  for (const x of list) assert.equal(later(x, "x"), on(x, "x"));
});

test("a network that refuses at once is an error with words, not the end of Nefas", { skip: process.platform !== "darwin" }, () => {
  const code = `import dns from "node:dns/promises"; import { syncBuiltinESMExports } from "node:module";
    dns.lookup = async () => ["65.9.106.48", "65.9.106.95", "65.9.106.9"].map((address) => ({ address, family: 4 })); syncBuiltinESMExports();
    const { goOut } = await import(${JSON.stringify(join(repo, "app/src/base/outside.ts"))});
    await goOut("https://huggingface.co/x", { why: "download", what: "x", quiet: true }).catch((e) => console.log("caught", e.code));`;
  let out: string;
  try { out = execFileSync("/usr/bin/sandbox-exec", ["-p", '(version 1)(allow default)(deny network-outbound (remote ip "*:*"))', process.execPath, "--no-warnings", "--input-type=module", "-e", code], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); }
  catch (e) { const x = e as { stderr?: string; message: string }; if (/sandbox_apply/.test(x.stderr ?? "")) return; throw new Error((x.stderr ?? x.message).slice(0, 400)); }
  assert.equal(out.trim(), "caught no-internet");
});
