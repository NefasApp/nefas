// nefas.app/inside: the recording and the house that plays it back.
import { repo } from "./kit.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { play, type Record } from "../web/src/browser/play.ts";
import { told, type Said } from "../web/src/browser/fit.ts";
import type { Beat, Chat, ChatLine, Task } from "../app/ui/types.ts";
import type { Reply } from "../app/ui/talk.ts";

const text = readFileSync(join(repo, "web/inside/record.json"), "utf8"), r = JSON.parse(text) as Record;
const all = async (x: Reply) => { let s = ""; const d = new TextDecoder(); for await (const c of x.body) s += d.decode(c, { stream: true }); return s; };
const house = () => { const p = play(r, Date.now, async (_ms, s) => { if (s?.aborted) throw new DOMException("", "AbortError"); await new Promise((ok) => setImmediate(ok)); }); return { p, json: async <T>(m: string, path: string, body?: unknown) => { const x = await p.call(m, path, body); return { status: x.status, d: JSON.parse(await all(x)) as T }; }, beats: async (id: string, body: unknown) => (await all(await p.call("POST", `/chats/${id}/ask`, body))).trim().split("\n").map((l) => JSON.parse(l) as Beat) }; };

test("the recording is whole and says nothing about the computer it was made on", () => {
  assert.doesNotMatch(text, /\/Users\/|\/private\/|\/var\/folders|[A-Z]:\\\\/);
  for (const t of r.talks) for (const x of t.turns) { const l = x.lines.at(-1)!; assert.equal(l.state, "done", x.ask); assert.equal(l.model, r.house.model.id); assert.equal(x.beats.filter(([, b]) => b.k === "text").map(([, b]) => (b as { t: string }).t).join("").trim(), l.text.trim(), x.ask); }
  for (const t of r.talks.filter((x) => x.shelf)) for (const x of t.turns) { const l = x.lines.at(-1)!, cited = [...l.text.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])); assert.ok(cited.length, `${x.ask} names its source`); for (const n of cited) assert.ok(l.sources!.some((s) => s.n === n && r.papers.some((p) => p.id === s.paper)), x.ask); }
});

test("every question that is offered has its answer, word for word, down to the last follow-up", async () => {
  const { p, json, beats } = house();
  for (const t of r.talks) {
    const c = (await json<Chat>("POST", "/chats", { shelf: t.shelf, character: t.character })).d, said: string[] = [];
    for (const x of t.turns) {
      assert.ok(p.guide.asks({ shelf: t.shelf, character: t.character, said }).includes(x.ask), `${x.ask} is offered`);
      const b = await beats(c.id, { text: x.ask }), done = b.find((e): e is Extract<Beat, { k: "done" }> => e.k === "done")!;
      assert.equal(done.line.text, x.lines.at(-1)!.text); assert.equal(b.at(-1)!.k, "end"); said.push(x.ask);
    }
    const lines = (await json<{ lines: ChatLine[]; busy: boolean }>("GET", `/chats/${c.id}`)).d;
    assert.equal(lines.busy, false); assert.deepEqual(lines.lines.map((l) => l.role), t.turns.flatMap(() => ["user", "assistant"]));
    lines.lines.forEach((l, i) => assert.equal(l.above, lines.lines[i - 1]?.id ?? null)); assert.equal(new Set(lines.lines.map((l) => l.id)).size, lines.lines.length);
  }
});

test("an answer goes on when the window walks away, and can be stopped", async () => {
  const { p, json } = house(), c = (await json<Chat>("POST", "/chats", {})).d, away = new AbortController(), q = r.talks[0].turns[0];
  const it = (await p.call("POST", `/chats/${c.id}/ask`, { text: q.ask }, away.signal)).body; await it.next(); away.abort();
  assert.equal((await json<{ busy: boolean }>("GET", `/chats/${c.id}`)).d.busy, true);
  const rest = (await all(await p.call("GET", `/chats/${c.id}/follow`))).trim().split("\n").map((l) => JSON.parse(l) as Beat);
  assert.equal(rest.filter((b) => b.k === "text").map((b) => (b as { t: string }).t).join("").trim(), q.lines[1].text.trim());
  const again = (await p.call("POST", `/chats/${c.id}/ask`, { text: r.talks[1].turns[0].ask })).body; for (let i = 0; i < 12; i++) await again.next();
  await json("POST", `/chats/${c.id}/stop`); for await (const _ of again);
  const l = (await json<{ lines: ChatLine[] }>("GET", `/chats/${c.id}`)).d.lines.at(-1)!; assert.equal(l.state, "stopped"); assert.ok(l.text.length < r.talks[1].turns[0].lines[1].text.length);
});

test("a question that was not recorded is never answered with something else", async () => {
  const { json, beats } = house(), c = (await json<Chat>("POST", "/chats", {})).d, b = await beats(c.id, { text: "What is the capital of France?" });
  assert.equal(b.some((e) => e.k === "text"), false); assert.ok(b.some((e) => e.k === "trouble")); assert.equal(b.at(-1)!.k, "end");
  const flat = (await json<Chat>("POST", "/chats", { shelf: r.shelves[0].id })).d; assert.ok((await beats(flat.id, { text: r.talks[0].turns[0].ask })).some((e) => e.k === "trouble"), "an answer without files is not passed off as one about files");
  for (const [m, w] of [["POST", "/shelves"], ["POST", "/drawers"], ["PATCH", "/characters/x"], ["GET", "/access-token"], ["POST", "/everything/delete"], ["GET", "/chats/none"]]) assert.ok((await json(m, w, {})).status >= 400, w);
});

test("a plan waits for the yes, leaves out what is not ticked and can be taken back", async () => {
  const { json } = house();
  for (const t of r.tasks) {
    const n = (await json<Task>("POST", "/tasks", { folder: `/home/you/${t.folder}`, wish: t.wish })).d, until = async (s: string) => { for (let i = 0; i < 4000; i++) { const x = (await json<Task>("GET", `/tasks/${n.id}`)).d; if (x.state === s) return x; await new Promise((ok) => setImmediate(ok)); } throw new Error(`never ${s}`); };
    const w = await until("waiting"); assert.equal(w.journal.length, 0); const off = w.plan.changes.length > 1 ? [w.plan.changes.at(-1)!.n] : [];
    await json("POST", `/tasks/${n.id}/yes`, { off }); const d = await until("done"); assert.equal(d.journal.length, w.plan.changes.length - off.length); assert.ok(!d.journal.some((e) => off.includes(e.n)));
    await json("POST", `/tasks/${n.id}/undo`); assert.ok((await until("undone")).journal.every((e) => e.state === "undone"));
  }
  assert.ok((await json("POST", "/tasks", { folder: "/home/you/Downloads", wish: "Delete everything" })).status >= 400);
});

test("the computer check on the start page gives the answers of the program", () => {
  const s = (o: Partial<Said>) => told({ kind: "pc", memory: 16, card: 0, free: 100, ...o }, 12), name = (o: Partial<Said>) => s(o).pick?.id;
  assert.equal(name({ memory: 8 }), "qwen3.5-4b"); assert.ok(["qwen3.5-9b", "gemma-4-e4b", "qwen3.5-4b"].includes(name({})!));
  assert.equal(name({ card: 24, memory: 32 }), "qwen3.8-27b"); assert.equal(name({ kind: "apple", memory: 16 }), "gemma-4-12b");
  assert.equal(name({ free: 2 }), undefined); assert.match(s({ free: 2 }).why, /Free some space/); assert.equal(name({ free: 5, kind: "apple" }), "qwen3.5-4b");
  for (const memory of [8, 16, 24, 32, 48, 64]) for (const kind of ["apple", "intel", "pc"] as const) for (const card of [0, 6, 8, 12, 16, 24]) for (const free of [5, 10, 20, 100]) { const a = s({ memory, kind, card, free }); assert.ok(a.pick, JSON.stringify({ memory, kind, card, free })); assert.equal(a.rows.length, 8); }
});
