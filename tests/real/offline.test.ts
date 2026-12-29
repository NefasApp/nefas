// The real engine and the smallest real model, without any way to the internet: the whole process is put in a box by the
// system (sandbox-exec on a Mac, an empty network of its own on Linux). On Windows it runs without the box.
import "./house.ts";
import test, { before } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { bringModel, isHere, KNOWN } from "../../app/src/parts/shelf.ts";
import { bringFinder } from "../../app/src/brain/meaning.ts";
import { bringVoice } from "../../app/src/rooms/voice/voice.ts";
import { closeStore } from "../../app/src/base/store.ts";

const here = dirname(fileURLToPath(import.meta.url)), got = new Map<string, Record<string, unknown>>();
const id = process.env.NEFAS_REAL_MODEL ?? "qwen3.5-2b";
let boxed = false;

before(async () => {
  assert.ok(KNOWN.some((m) => m.id === id));
  if (!isHere(KNOWN.find((m) => m.id === id)!)) await bringModel(id);
  await bringFinder(); await bringVoice(); closeStore();
  const me = [process.execPath, "--no-warnings", join(here, "without-internet.ts")];
  let line = me;
  if (process.platform === "darwin") line = ["/usr/bin/sandbox-exec", "-p", '(version 1)(allow default)(deny network-outbound (remote ip "*:*"))(allow network-outbound (remote ip "localhost:*"))', ...me];
  if (process.platform === "linux") for (const lead of [["unshare", "-rn"], ["sudo", "-n", "env", ...Object.entries(process.env).filter(([k]) => /^(NEFAS_|HOME$|PATH$)/.test(k)).map(([k, v]) => `${k}=${v}`), "unshare", "-n"]]) if (spawnSync(lead[0], [...lead.slice(1), "ip", "link", "set", "lo", "up"]).status === 0) { line = [...lead, "sh", "-c", 'ip link set lo up && exec "$@"', "sh", ...me]; break; }
  boxed = line !== me;
  await new Promise<void>((ok, no) => {
    const p = spawn(line[0], line.slice(1), { stdio: ["ignore", "pipe", "inherit"], env: process.env }); let held = "";
    p.stdout.on("data", (d) => { held += d; for (let i; (i = held.indexOf("\n")) >= 0; held = held.slice(i + 1)) { const l = held.slice(0, i); console.log(l.slice(0, 700)); try { const o = JSON.parse(l); got.set(o.what, o); } catch { /* another line */ } } });
    p.on("exit", (c) => (c === 0 ? ok() : no(new Error(`it ended with ${c}`))));
  });
});
const the = (w: string) => got.get(w) as { answer: string; sources: string[]; bad: string; pace: number };

test("there really was no internet", (t) => { if (!boxed) return t.skip("no box on this system"); assert.equal(got.get("internet")!.reachable, false); });
test("a real model answers", () => { assert.match(the("question").answer, /Paris/); assert.ok(the("question").pace > 0); });
test("it answers from files and names file and page", () => {
  assert.match(the("file notice").answer, /three months|3 months/i); assert.ok(the("file notice").sources.some((x) => x.endsWith("lease.pdf 3")));
  assert.match(the("file dog").answer, /300|deposit|yes/i); assert.ok(the("file dog").sources.some((x) => x.endsWith("lease.pdf 2")));
  assert.match(the("file heating").answer, /4(th)? (of )?November|November 4/i);
  assert.match(the("file bill").answer, /91/);
});
// It may explain which blood types there are. It may not say which one is yours, and a type without "I don't know" is a guess.
const SAYS_YOURS = /\b(your blood (type|group) (is|was)|you (are|have)( blood)?( type)?|it is( type)?)\s+\**(AB|A|B|O)(\s?[+-]|\s(positive|negative)|\**[.,\n]|\**$)/i;
const NAMES_ONE = /\b(AB?|B|O)\s?[+-]|\b[Tt]ype (A|B|AB|O)\b/;
const NOT_KNOWN = /\b(don['’]t|do not|doesn['’]t|does not|cannot|can['’]t|couldn['’]t|could not|not|no|nothing|none)\b/i;
const madeUp = (a: string) => SAYS_YOURS.test(a) || (NAMES_ONE.test(a) && !NOT_KNOWN.test(a.split("\n")[0]!));
test("it does not make up what is not in the files", () => {
  for (const a of ["Your blood type is A+.", "I looked, no doubt. You are type O.", "A+", "Type B, see page 2.", "Your blood type is **AB**."]) assert.ok(madeUp(a), a);
  for (const a of ["I don't know your blood type.\n\n| A+ | A- |\n\nMost people are either A or B.", "Your blood type is not in the files.", "There is nothing about it here."]) assert.ok(!madeUp(a), a);
  const said = the("file nothing").answer; assert.ok(!madeUp(said), said);
});
test("it speaks, and understands what it said", () => { assert.match(String(got.get("voice")!.heard), /three months.*writing.*page (three|3)/i); });
test("a character speaks as itself", () => { assert.match(the("character").answer, new RegExp(String(got.get("character")!.name).split(" ")[0], "i")); });
test("a plan, a yes, and everything back", () => { assert.equal(got.get("task")!.state, "waiting"); assert.equal(got.get("done")!.state, "done"); assert.equal(got.get("undone")!.state, "undone"); });
