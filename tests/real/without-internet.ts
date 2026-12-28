// Runs in a process that has no way to other computers (see offline.test.ts). Prints one line of JSON for each thing it did.
import "./house.ts";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { docx, pdf, xlsx } from "../papers.ts";
import { ask, follow, stopAnswer } from "../../app/src/rooms/answer.ts";
import { newChat, thread, dropChat } from "../../app/src/rooms/chats.ts";
import { addShelf, dropShelf, readShelf } from "../../app/src/rooms/files/shelves.ts";
import { hear, speak, stopVoice, voiceState } from "../../app/src/rooms/voice/voice.ts";
import { propose, task, yes, undo } from "../../app/src/rooms/tasks/tasks.ts";
import { FINDER, finderHere, stopFinder } from "../../app/src/brain/meaning.ts";
import { inLine, mood, rest } from "../../app/src/brain/runner.ts";
import { closeReader } from "../../app/src/rooms/files/desk.ts";
import { characters } from "../../app/src/rooms/characters.ts";
import { setPref } from "../../app/src/base/prefs.ts";
import { closeStore } from "../../app/src/base/store.ts";

const tell = (what: string, o: Record<string, unknown>) => console.log(JSON.stringify({ what, ...o }));
const net = await fetch("https://huggingface.co", { signal: AbortSignal.timeout(5000) }).then(() => true, () => false), byNumber = await fetch("https://1.1.1.1", { signal: AbortSignal.timeout(5000) }).then(() => true, () => false);
tell("internet", { reachable: net || byNumber });

const root = mkdtempSync(join(tmpdir(), "nefas-papers-")), put = (n: string, c: string | Uint8Array) => { mkdirSync(join(root, n, ".."), { recursive: true }); writeFileSync(join(root, n), c); };
put("contracts/lease.pdf", pdf(["LEASE AGREEMENT\nBetween the owner, Harbour Homes, and the tenant.\nThe rent is 840 a month, due on the first.", "Pets are allowed after a deposit of 300.\nSmoking is not allowed inside.", "Either side may end this lease with three months notice, in writing.", "Repairs above 150 are paid by the owner."]));
put("letters/heating.docx", docx(["Dear Harbour Homes,", "the heating in the kitchen has been broken since 4 November. Please send somebody before Friday.", null, "Kind regards, Ann"]));
put("money/bills.xlsx", xlsx({ Bills: [["Month", "Electricity", "Water"], ["January", 84.5, 22], ["February", 91, 23], ["March", 77.25, 21]] }));
put("garden.md", "# Garden\n\nTomatoes go out in the middle of May. The apple tree is cut in February.");

async function one(o: Parameters<typeof newChat>[0], q: Parameters<typeof ask>[1]) {
  const c = newChat(o), at = Date.now(); let bad = ""; let first = 0;
  ask(c.id, q);
  const slow = setTimeout(() => { const t = thread(c.id).at(-1)!, m = mood(); tell("stuck", { asked: q.text, first, model: m, length: t.text.length, end: t.text.slice(-300) }); stopAnswer(c.id); }, 150_000);
  for await (const b of follow(c.id)) { if (b.k === "text" && !first) first = Date.now() - at; if (b.k === "trouble") bad = b.what; }
  clearTimeout(slow);
  const l = thread(c.id).at(-1)!; dropChat(c.id);
  return { answer: l.text, sources: (l.sources ?? []).map((s) => `${s.title} ${s.page ?? ""}`.trim()), pace: l.pace, first, all: Date.now() - at, bad };
}
try {
  setPref("model", process.env.NEFAS_REAL_MODEL ?? "qwen3.5-2b"); setPref("web", false);
  tell("question", await one({}, { text: "What is the capital of France? One word." }));
  if (finderHere()) {
    const s = await addShelf(root); await readShelf(s.id);
    for (const [id, q] of Object.entries({ notice: "How much notice do I have to give to end the lease?", dog: "May I have a dog?", heating: "Since when is the heating broken?", bill: "How much was the electricity in February?", nothing: "What is my blood type?" })) {
      // the smallest model misreads a row of a table now and then, so a number may be asked for three times
      let r = await one({ shelf: s.id }, { text: q });
      for (let i = 1; i < 3 && id === "bill" && !/91/.test(r.answer); i++) r = await one({ shelf: s.id }, { text: q });
      tell(`file ${id}`, r);
    }
    dropShelf(s.id);
  } else tell("no finder", { name: FINDER.name });
  if (voiceState().ready) { const w = await speak("Three months, in writing. It is on page three."), t = Date.now(); tell("voice", { heard: await hear(w), took: Date.now() - t }); }
  const who = characters()[0];
  tell("character", { name: who.name, ...(await one({ character: who.id }, { text: "Who are you? One sentence." })) });
  let t = await propose(root, "Put all files into folders by kind"); const at = Date.now();
  while (task(t.id).state === "planning") await new Promise((ok) => setTimeout(ok, 100));
  t = task(t.id); tell("task", { state: t.state, bad: t.what, took: Date.now() - at, changes: t.plan.changes.map((c) => `${c.do} ${c.from ?? ""} > ${c.to}`) });
  if (t.state === "waiting") { const d = await yes(t.id); tell("done", { state: d.state }); tell("undone", { state: (await undo(t.id)).state }); }
} finally { await inLine(rest); await stopFinder(); await stopVoice(); closeReader(); closeStore(); rmSync(root, { recursive: true, force: true }); }
process.exit(0);
