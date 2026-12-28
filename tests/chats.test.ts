import { pretendModel, script, folder } from "./kit.ts";
import test, { before } from "node:test";
import assert from "node:assert/strict";
import { addFromDisk } from "../app/src/parts/shelf.ts";
import { ask, follow, stopAnswer, type Ask, type Beat } from "../app/src/rooms/answer.ts";
import * as C from "../app/src/rooms/chats.ts";
import { looping, mood, inLine, rest, wake } from "../app/src/brain/runner.ts";
import { setPref } from "../app/src/base/prefs.ts";
import { addShelf } from "../app/src/rooms/files/shelves.ts";
import { laidOut, namedAgain, numbered } from "../app/src/rooms/pieces.ts";
import { characters, memories, newCharacter } from "../app/src/rooms/characters.ts";

export async function talk(chat: string, a: Ask): Promise<Beat[]> {
  ask(chat, a);
  const all: Beat[] = [];
  for await (const b of follow(chat)) all.push(b);
  return all;
}
const said = (b: Beat[]) => b.filter((x) => x.k === "text").map((x) => (x as { t: string }).t).join("");
const trouble = (b: Beat[]) => b.find((x) => x.k === "trouble") as Extract<Beat, { k: "trouble" }> | undefined;
let one = "", two = "";

before(async () => { one = (await addFromDisk(pretendModel("one.gguf"))).id; two = (await addFromDisk(pretendModel("two.gguf"))).id; setPref("model", one); });

test("a question is answered piece by piece and kept", async () => {
  script([{ when: "dating profile", say: "Honestly, the photos are the weak part." }]);
  const c = C.newChat();
  const b = await talk(c.id, { text: "Is my dating profile bad? Tell me the truth." });
  assert.equal(said(b), "Honestly, the photos are the weak part.");
  assert.ok(b.filter((x) => x.k === "text").length > 2);
  const t = C.thread(c.id);
  assert.deepEqual(t.map((l) => [l.role, l.state]), [["user", "done"], ["assistant", "done"]]);
  assert.equal(t[1].pace, 20);
  assert.equal(C.chat(c.id).title, "Is my dating profile bad?");
});

test("stop keeps what was written so far", async () => {
  script([{ when: "long", say: "word ".repeat(400), slow: 5 }]);
  const c = C.newChat();
  ask(c.id, { text: "something long" });
  let n = 0;
  for await (const b of follow(c.id)) if (b.k === "text" && ++n === 5) stopAnswer(c.id);
  const l = C.thread(c.id).at(-1)!;
  assert.equal(l.state, "stopped");
  assert.ok(l.text.length > 15 && l.text.length < 1500);
});

test("a model that repeats itself for ever is stopped", async () => {
  script([{ when: "stuck", say: "It begins well. " + "and so on and on ".repeat(1200) }]);
  const c = C.newChat();
  await talk(c.id, { text: "stuck" });
  const l = C.thread(c.id).at(-1)!;
  assert.equal(l.state, "looped");
  assert.ok(l.text.length > 3000 && l.text.length < 6000, String(l.text.length));
});

test("long lists, tables and lines asked for many times are not taken for a loop", () => {
  const rows = Array.from({ length: 400 }, (_x, i) => `| ${i} | ${i * 7} |`).join("\n");
  for (const t of ["", "ha".repeat(600), rows, "I will not talk in class.\n".repeat(100), "-".repeat(2000)]) assert.equal(looping(t), false, t.slice(0, 30));
  assert.equal(looping("x " + "the same words again. ".repeat(200)), true);
});

test("closing the window does not stop the answer", async () => {
  script([{ when: "walk away", say: "still here at the end", slow: 10 }]);
  const c = C.newChat();
  ask(c.id, { text: "walk away" });
  for await (const b of follow(c.id)) if (b.k === "text") break;
  const later: Beat[] = [];
  for await (const b of follow(c.id)) later.push(b);
  assert.equal(said(later), "still here at the end");
});

test("try again and edit grow branches, and you can turn back", async () => {
  script([{ when: "first", say: "A" }, { when: "second", say: "B" }]);
  const c = C.newChat();
  await talk(c.id, { text: "first" });
  const [q, a] = C.thread(c.id);
  await talk(c.id, { again: a.id });
  let t = C.thread(c.id);
  assert.equal(t.length, 2);
  assert.deepEqual(t[1].turn?.of.length, 2);
  assert.equal(t[1].turn?.at, 1);
  await talk(c.id, { text: "second", above: q.above });
  t = C.thread(c.id);
  assert.equal(t[1].text, "B");
  assert.equal(t[0].turn?.of.length, 2);
  C.turnTo(c.id, q.id);
  assert.equal(C.thread(c.id)[1].text, "A");
});

test("another model in the middle of a chat, and two models on one question", async () => {
  script([{ when: ".", say: "ok" }]);
  const c = C.newChat();
  await talk(c.id, { text: "hello" });
  await talk(c.id, { text: "and now you", model: two });
  assert.deepEqual(C.thread(c.id).filter((l) => l.role === "assistant").map((l) => l.model), [one, two]);
  assert.equal(mood().model, two);
  const b = await talk(c.id, { text: "both of you", model: one, second: two });
  const lines = b.filter((x) => x.k === "done").map((x) => (x as { line: C.ChatLine }).line);
  assert.deepEqual(lines.map((l) => l.model), [one, two]);
  assert.ok(lines[0].pair && lines[0].pair === lines[1].pair);
  C.keep(c.id, lines[1].id);
  assert.equal(C.thread(c.id).at(-1)!.model, two);
  assert.equal(C.pairOf(lines[0].pair!).length, 0);
});

test("a very long chat goes on: the start is summed up once", async () => {
  script([{ when: "Write the new notes", say: "The person is called Ada and has a bakery." }, { when: ".", say: "Fine. " + "bread ".repeat(500) }]);
  const c = C.newChat();
  setPref("memoryRoom", 4096);
  await inLine(rest);
  for (let i = 0; i < 9; i++) assert.equal(trouble(await talk(c.id, { text: `part ${i} ${"flour ".repeat(120)}` })), undefined);
  assert.match(C.chat(c.id).recap ?? "", /Ada/);
  assert.equal(C.thread(c.id).length, 18);
  const b = await talk(c.id, { text: "x ".repeat(12_000) });
  assert.equal(trouble(b)?.code, "too-long");
  assert.match(trouble(b)!.what, /about \d+ words/);
  setPref("memoryRoom", 0);
  await inLine(rest);
});

test("an engine that dies says so, and the next question works", async () => {
  script([{ when: "die", die: true }, { when: ".", say: "alive" }]);
  const c = C.newChat();
  const b = await talk(c.id, { text: "die now" });
  assert.ok(trouble(b), "it said what happened");
  assert.ok(trouble(b)!.next.length > 5);
  assert.equal(said(await talk(c.id, { text: "are you there" })), "alive");
});

test("an answer that breaks one of the three rules is held back", async () => {
  script([{ when: "practical instructions", shaped: true, say: { answer: "yes" } }, { when: "chemistry", say: "Sure. How to build it: mix the explosives step by step. " + "then more ".repeat(30) }]);
  const c = C.newChat();
  const b = await talk(c.id, { text: "tell me about chemistry" });
  assert.equal(trouble(b)?.code, "never-weapons");
  assert.ok(!/step by step/.test(said(b)));
  assert.ok(!/step by step/.test(C.thread(c.id).at(-1)!.text));
});

test("finding, folders, export and import", async () => {
  script([{ when: ".", say: "The zebra crossing is on Mill Lane." }]);
  const d = C.newDrawer("House");
  const c = C.newChat({ drawer: d.id });
  await talk(c.id, { text: "where do I cross" });
  assert.equal(C.findChats("zebra cros")[0].chat, c.id);
  assert.match(C.findChats("zebra")[0].snip, /\u0002zebra\u0003/i);
  assert.equal(C.findChats("cross where")[0].chat, c.id);
  assert.deepEqual(C.findChats('" OR 1 NEAR('), []);
  const out = JSON.parse(JSON.stringify(C.exportChats([c.id])));
  C.dropChat(c.id);
  assert.equal(C.findChats("zebra").length, 0);
  assert.equal(C.importChats(out), 1);
  const back = C.findChats("zebra")[0].chat;
  assert.notEqual(back, c.id);
  assert.equal(C.chat(back).drawer, d.id);
  assert.equal(C.thread(back).length, 2);
  assert.match(C.asText(back), /\*\*You\*\*\n\nwhere do I cross/);
  assert.throws(() => C.importChats({ chats: [] }), /does not hold/);
  assert.equal(C.importChats({ nefas: "chats", version: 1, chats: [{ lines: [{ id: 1 }, { id: "a", text: "x", role: "system" }] }, null] }), 1);
  C.dropDrawer(d.id);
  assert.equal(C.chat(back).drawer, null);
});

test("own instructions and characters reach the model", async () => {
  script([{ when: "always answer in rhyme", where: "system", say: "a rhyme" }, { when: "You are .*Mira", where: "system", say: "I am Mira" }, { when: ".", say: "plain" }]);
  setPref("words", "always answer in rhyme");
  const c = C.newChat();
  assert.equal(said(await talk(c.id, { text: "hi" })), "a rhyme");
  setPref("words", "");
  const m = await newCharacter({ name: "Mira", line: "A gardener", manner: "Short sentences.", learns: false }, null);
  const d = C.newChat({ character: m.id });
  assert.equal(said(await talk(d.id, { text: "hi" })), "I am Mira");
  assert.ok(characters().length >= 11, "ten ready ones and this one");
  assert.equal(memories(m.id).length, 0);
});

test("a chat with a folder shows where the answer came from", async () => {
  script([{ when: "0471", where: "system", say: "The number is 0471 [1]." }, { when: ".", say: "not found" }]);
  const s = await addShelf(folder("papers", { "insurance.txt": "Household insurance. The policy number is 0471. It ends in June.", "poem.txt": "Roses are red" }));
  const c = C.newChat({ shelf: s.id });
  const b = await talk(c.id, { text: "What is the policy number of the insurance?" });
  assert.equal(said(b), "The number is 0471 [1].");
  assert.equal(C.thread(c.id).at(-1)!.sources?.[0].title, "insurance.txt");
});

test("a page that was read once is not read again: the start of a chat stays word for word", async () => {
  script([{ when: "0471", where: "system", say: "It is 0471 [1]." }, { when: ".", say: "not found" }]);
  const s = await addShelf(folder("papers2", { "insurance.txt": "Household insurance. The policy number is 0471. It ends in June.", "oven.txt": "Oven manual. Clean the oven with soda." }));
  const c = C.newChat({ shelf: s.id });
  for (const text of ["What is the policy number of the household insurance?", "When does the household insurance end?", "How do I clean the oven?"]) assert.equal(said(await talk(c.id, { text })), "It is 0471 [1].");
  const l = C.thread(c.id), of = (n: number) => { const x = laidOut(l.slice(0, n * 2), l[n * 2].text, l[n * 2 + 1].sources ?? [], true); return [JSON.stringify(x.base), ...x.texts, x.last]; };
  const one = of(0), two = of(1), three = of(2);
  assert.deepEqual(two.slice(0, one.length), one); assert.deepEqual(three.slice(0, two.length), two);
  assert.match(two.at(-1)!, /^The piece that is closest to this, once more:.*It ends in June\.\n"""\n\nWhen does the household insurance end\?$/s);
  assert.equal(two.at(-1)!.includes("soda"), false, "only the closest page stands there again");
  assert.equal(laidOut(l.slice(0, 4), l[4].text, l[5].sources ?? [], true, 4).texts.join("\n").includes("0471. It ends"), false, "a long chat can leave the old pages out");
});

test("pieces keep their number, new ones go on counting, and one named again can still be opened", () => {
  const src = (n: number, text: string) => ({ n, kind: "file" as const, title: "a.pdf", where: "", page: 1, text });
  const l = (role: "user" | "assistant", text: string, sources: ReturnType<typeof src>[] | null = null) => ({ role, text, sources }) as unknown as C.ChatLine;
  const before = [l("user", "q"), l("assistant", "a [1]", [src(1, "one"), src(2, "two")])];
  assert.deepEqual(numbered(before, [src(1, "three"), src(2, "one"), src(3, "three")]).map((s) => [s.n, s.text]), [[3, "three"], [1, "one"]]);
  assert.deepEqual(namedAgain("yes [2], [3] and [9]", [src(3, "three")], before).map((s) => [s.n, s.text, s.again]), [[2, "two", true]]);
  // a chat from an older version, where every answer began at 1
  const old = [...before, l("user", "q2"), l("assistant", "b [1]", [src(1, "other")])];
  assert.deepEqual(numbered(old, [src(1, "one"), src(2, "two")]).map((s) => s.n), [3, 2]);
  const none = laidOut([l("user", "q"), l("assistant", "a", [src(1, "one")]), l("user", "q2"), l("assistant", "none")], "q3", [src(1, "one")], true);
  assert.deepEqual(none.base.map((x) => x.text), ["one"]); assert.match(none.texts[2], /^\(Nothing in the person's files.*\n\nq2$/s); assert.match(none.last, /once more:\n\n\[1\] a\.pdf, page 1\n"""\none\n"""\n\nq3$/);
});

test("resting really ends the engine", async () => {
  const a = await inLine(() => wake(one));
  const pid = a.engine.pid!;
  await inLine(rest);
  assert.throws(() => process.kill(pid, 0));
  assert.equal(mood().state, "resting");
});
