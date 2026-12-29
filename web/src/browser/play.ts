// The house of nefas.app/inside: answers the window from a recording, the way app/src/door/house.ts answers it at home.
import type { Beat, Character, Chat, ChatLine, House, Paper, Piece, Shelf, Task } from "../../../app/ui/types.ts";
import type { Guide } from "../../../app/ui/state.ts";
import type { Reply } from "../../../app/ui/talk.ts";

export interface Turn { ask: string; beats: [number, Beat][]; lines: ChatLine[] }
export interface Talk { shelf: string | null; character: string | null; chat: Chat; turns: Turn[] }
export interface Record {
  made: number; house: { version: string; model: { id: string; name: string }; folders: { [name: string]: number } };
  shelves: Shelf[]; papers: (Paper & { pieces: Piece[] })[]; people: (Character & { memories: unknown[] })[]; talks: Talk[];
  tasks: { folder: string; wish: string; planned: Task; done: Task; undone: Task }[];
}
/** An answer on its way. It belongs to the house and not to the room that asked, so it goes on when you walk to another room. */
interface Job { beats: Beat[]; stop: AbortController; over: boolean; ring: Set<() => void> }
interface Room { chat: Chat; talk: Talk | null; lines: ChatLine[] }

const HOME = "/home/you", words = new TextEncoder();
/** The wait before an answer is cut short and the writing is quicker than it was. The page says so. */
export const WAIT = 900, PACE = 26;
const same = (a: string, b: string) => a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();
const no = (code: string, what: string, next: string, status = 409) => Object.assign(new Error(what), { code, what, next, status });
const ONLY = ["inside", "This page plays back a recording.", "On your own computer this works. Type npx nefas in the terminal."] as const;

export function play(r: Record, now = () => Date.now(), sleep = (ms: number, s?: AbortSignal) => new Promise<void>((ok, bad) => { const t = setTimeout(ok, ms); s?.addEventListener("abort", () => { clearTimeout(t); bad(new DOMException("stopped", "AbortError")); }, { once: true }); })) {
  // times are moved so that the recording ended a moment ago
  const shift = now() - r.made, later = <T extends object>(o: T): T => { const c = { ...o } as { [k: string]: unknown }; for (const k of ["made", "changed", "seen"]) if (typeof c[k] === "number") c[k] = (c[k] as number) + shift; return c as T; };
  let n = 0;
  const newId = () => `here-${++n}`, rooms = new Map<string, Room>(), tasks = new Map<string, { t: Task; of: Record["tasks"][number] }>(), jobs = new Map<string, Job>(), ears = new Set<(e: unknown) => void>();
  const tell = (e: unknown) => { for (const f of ears) f(e); };
  const people = r.people.map((p) => ({ ...later(p), memories: (p.memories as object[]).map(later) })), shelves = r.shelves.map(later);

  // ---- a talk that is already there when you come in ----
  const first = r.talks.find((t) => !t.shelf && !t.character);
  for (const t of [r.talks.filter((x) => !x.shelf && !x.character).at(-1), r.talks.find((x) => x.character)]) if (t && t !== first) rooms.set(t.chat.id, { chat: later(t.chat), talk: t, lines: t.turns.flatMap((x) => x.lines.map(later)) });

  const house = (): House => ({
    version: r.house.version, phone: false, home: `${HOME}/.nefas`, user: HOME, mood: { state: "awake", model: r.house.model.id, tokens: 0, eyes: false }, model: r.house.model.id, web: false, pick: r.house.model.id, engineBytes: 0, loads: [], port: 4747,
    prefs: { model: r.house.model.id, web: false, searchWith: "wikipedia", searchToken: "", searchAddress: "", keepRead: 4, phone: false, relay: "", words: "", idleMinutes: 10, memoryRoom: 0, graphics: "auto", threads: 0, pictureEngine: "", voice: "", voiceSpeed: 1, hearing: "english", theme: "system", firstRunDone: true, port: 4747 },
    machine: { system: "", platform: "", arch: "", chip: "", cores: 0, memoryGB: 0, freeGB: 0, graphics: null, laptop: true },
    models: [{ id: r.house.model.id, name: r.house.model.name, maker: "", says: "", licence: "", from: "", bytes: 0, sees: false, eyesBytes: 0, here: true, eyes: false, own: false, path: null, memoryGB: 0, fit: "good", why: "" }],
    voice: { can: false, ready: false, bytes: 0, hearing: "english", many: { bytes: 0, here: false }, voices: [], voice: "", speed: 1 }, pictures: { can: false, why: "", ready: false, bytes: 0, model: "", licence: "", now: null, waiting: [], seconds: {} }, finder: { here: true, bytes: 0 },
    line: { on: false, state: "off", what: "", holder: null, room: null, phones: [], pairing: null },
  });
  const list = () => [...rooms.values()].map((x) => x.chat).sort((a, b) => b.changed - a.changed);
  const room = (id: string) => { const x = rooms.get(id); if (!x) throw no("no-chat", "This chat is not there any more.", "", 404); return x; };
  const task = (id: string) => { const x = tasks.get(id); if (!x) throw no("no-task", "This task is not there any more.", "", 404); return x; };

  /** The recorded turn that answers this question at this point of this chat. */
  function find(x: Room, said: string[], q: string): { talk: Talk; turn: Turn } | null {
    for (const talk of r.talks) if (talk.shelf === x.chat.shelf && talk.character === x.chat.character && said.every((s, i) => talk.turns[i] && same(talk.turns[i].ask, s))) { const turn = talk.turns[said.length]; if (turn && same(turn.ask, q)) return { talk, turn }; }
    // a first question also works later on in a chat, the answer does not lean on what came before
    for (const talk of r.talks) if (talk.shelf === x.chat.shelf && talk.character === x.chat.character && same(talk.turns[0].ask, q)) return { talk, turn: talk.turns[0] };
    return null;
  }
  function begin(x: Room, b: { text?: string; above?: string | null; again?: string }): void {
    if (jobs.has(x.chat.id)) throw no("busy", "Nefas is still answering in this chat.", "Wait, or press Stop first.");
    const j: Job = { beats: [], stop: new AbortController(), over: false, ring: new Set() }, id = x.chat.id, ring = () => { for (const f of j.ring) f(); };
    jobs.set(id, j);
    void (async () => { for await (const e of answer(x, b, j.stop)) { if (e.k === "end") { jobs.delete(id); x.chat = { ...x.chat, changed: now() }; } j.beats.push(e); ring(); } })().catch(() => {}).finally(() => { jobs.delete(id); j.over = true; ring(); tell({ kind: "chats" }); });
  }
  async function* follow(id: string, signal?: AbortSignal): AsyncGenerator<Beat> {
    const j = jobs.get(id); if (!j) { yield { k: "end" }; return; }
    let at = 0, go = () => {}; const ring = () => go(); j.ring.add(ring); signal?.addEventListener("abort", ring, { once: true });
    try { for (;;) { while (at < j.beats.length) { if (signal?.aborted) return; yield j.beats[at++]; } if (j.over || signal?.aborted) return; await new Promise<void>((ok) => { go = ok; if (at < j.beats.length || j.over) ok(); }); } } finally { j.ring.delete(ring); }
  }
  async function* answer(x: Room, b: { text?: string; above?: string | null; again?: string }, stop: AbortController): AsyncGenerator<Beat> {
    let q = b.text ?? "";
    if (b.again) { const i = x.lines.findIndex((l) => l.id === b.again), k = x.lines[i]?.role === "assistant" ? i - 1 : i; q = x.lines[k]?.text ?? ""; x.lines = x.lines.slice(0, Math.max(0, k)); }
    else if (b.above !== undefined) x.lines = b.above === null ? [] : x.lines.slice(0, x.lines.findIndex((l) => l.id === b.above) + 1);
    const said = x.lines.filter((l) => l.role === "user").map((l) => l.text), hit = find(x, said, q);
    const up = x.lines.at(-1)?.id ?? null, chat = x.chat.id;
    if (!x.chat.title) x.chat = { ...x.chat, title: hit?.talk.turns[0] === hit?.turn && hit ? hit.talk.chat.title : q.slice(0, 60) };
    x.chat = { ...x.chat, changed: now(), words: hit ? hit.talk.chat.words : x.chat.words };
    if (!hit) {
      const line: ChatLine = { id: newId(), chat, above: up, role: "user", text: q, thought: null, model: null, sources: null, images: null, state: "done", pair: null, pace: null, made: now() };
      x.lines.push(line); tell({ kind: "chats" }); yield { k: "line", line };
      yield { k: "trouble", code: "never-here", what: "This page cannot answer that one.", next: "It only plays back what was recorded, there is no model behind it. Nefas on your own computer answers any question you type. The command is npx nefas." }; yield { k: "end" }; return;
    }
    const [mine, its] = [newId(), newId()], old = hit.turn.lines, name = (id: string | null) => (id === old[0].id ? mine : id === old[1].id ? its : id), as = (l: ChatLine): ChatLine => ({ ...l, id: name(l.id)!, chat, above: l.role === "user" ? up : mine, made: now(), turn: undefined });
    tell({ kind: "chats" });
    let text = "", wrote = false;
    try {
      const start = hit.turn.beats.find(([, e]) => e.k === "text")?.[0] ?? 0;
      let was = 0, owed = 0;
      for (const [ms, e] of hit.turn.beats) {
        const gap = Math.max(0, ms - was); was = ms;
        // before the first word: the same steps, squeezed into a moment. After it: a steady hand
        if (e.k === "text") { owed += (e.t.length * 1000) / (PACE * 5.5); if (owed > 24) { await sleep(owed, stop.signal); owed = 0; } } else if (ms < start) await sleep((gap / Math.max(1, start)) * WAIT, stop.signal);
        if (e.k === "line") { const l = as(e.line); if (l.role === "user") x.lines.push(l); yield { k: "line", line: l }; }
        else if (e.k === "text") { text += e.t; wrote = true; yield { ...e, id: its }; }
        else if (e.k === "sources" || e.k === "thought") yield { ...e, id: its };
        else if (e.k === "done") { const l = as(e.line); if (l.role === "assistant") x.lines.push(l); yield { k: "done", line: l }; }
        else yield e;
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") throw e;
      if (wrote && !x.lines.some((l) => l.id === its)) { const l: ChatLine = { ...as(old[1]), text, state: "stopped" }; x.lines.push(l); yield { k: "done", line: l }; }
      yield { k: "end" };
    }
  }
  async function* events(signal?: AbortSignal): AsyncGenerator<unknown> {
    const q: unknown[] = [{ kind: "hello" }]; let ring = () => {}; const f = (e: unknown) => { q.push(e); ring(); };
    ears.add(f); signal?.addEventListener("abort", () => ring(), { once: true });
    try { for (;;) { while (q.length) yield q.shift(); if (signal?.aborted) return; await new Promise<void>((ok) => { ring = ok; }); } } finally { ears.delete(f); }
  }
  /** A plan is written, carried out and taken back in steps, as at home. */
  async function plan(id: string): Promise<void> {
    const x = task(id), say = (stage: string) => { x.t = { ...x.t, stage }; tell({ kind: "task", id, stage }); };
    for (const s of ["Looking through the folder", "Writing the plan"]) { say(s); await sleep(WAIT); }
    if (x.t.state !== "planning") return;
    x.t = { ...x.of.planned, id, made: x.t.made, changed: now(), stage: undefined }; tell({ kind: "task", id, state: x.t.state });
  }
  async function work(id: string, off: Set<number>): Promise<void> {
    const x = task(id), all = x.of.done.journal.filter((e) => !off.has(e.n));
    for (const [i, e] of all.entries()) { await sleep(110); if (x.t.state !== "doing") return; x.t = { ...x.t, journal: all.slice(0, i + 1) }; tell({ kind: "task", id, state: "doing" }); void e; }
    x.t = { ...x.t, state: "done", changed: now() }; tell({ kind: "task", id, state: "done" });
  }

  // ---- the doors ----
  async function answerTo(method: string, path: string, body: { [k: string]: never }): Promise<unknown> {
    const u = new URL(path, "http://house"), way = u.pathname.split("/").filter(Boolean).map(decodeURIComponent), [a, id, what] = way, b = body as { [k: string]: any }, door = `${method} ${a}${id ? "/:id" : ""}${what ? `/${what}` : ""}`;
    switch (door) {
      case "GET house": return house();
      case "GET chats": return { chats: list(), drawers: [] };
      case "POST chats": { const c: Chat = { ...r.talks[0].chat, id: newId(), title: "", drawer: null, shelf: b.shelf ?? null, character: b.character ?? null, words: b.words ?? "", tip: null, made: now(), changed: now() }; rooms.set(c.id, { chat: c, talk: null, lines: [] }); tell({ kind: "chats" }); return c; }
      case "GET chats/:id": { const x = room(id); return { chat: x.chat, lines: x.lines, busy: jobs.has(id) }; }
      case "PATCH chats/:id": { const x = room(id); for (const k of ["title", "shelf", "character", "words"] as const) if (k in b) x.chat = { ...x.chat, [k]: b[k] }; tell({ kind: "chats" }); return x.chat; }
      case "DELETE chats/:id": jobs.get(id)?.stop.abort(); rooms.delete(id); tell({ kind: "chats" }); return { ok: true };
      case "POST chats/:id/stop": jobs.get(id)?.stop.abort(); return { ok: true };
      case "GET find": { const q = (u.searchParams.get("q") ?? "").toLowerCase(); return [...rooms.values()].flatMap((x) => x.lines.filter((l) => l.text.toLowerCase().includes(q)).slice(0, 2).map((l) => { const i = l.text.toLowerCase().indexOf(q); return { chat: x.chat.id, title: x.chat.title, line: l.id, snip: l.text.slice(Math.max(0, i - 30), i + 80), made: l.made }; })); }
      case "GET shelves": return { shelves, reading: [], finder: { here: true, bytes: 0 } };
      case "GET shelves/:id/papers": return r.papers.filter((p) => p.shelf === id).map(({ pieces: _p, ...p }) => later(p));
      case "GET papers/:id": { const p = r.papers.find((x) => x.id === Number(id)); if (!p) throw no("no-paper", "This file is not there.", "", 404); return later(p); }
      case "GET folders": { const top = Object.keys(r.house.folders).sort(), at = u.searchParams.get("at") || HOME, deep = at.replace(/^~/, HOME).replace(/\/$/, ""), f = top.find((x) => deep === `${HOME}/${x}`); return f ? { at: deep, up: HOME, home: HOME, folders: [], files: r.house.folders[f], whole: false } : { at: HOME, up: null, home: HOME, folders: top, files: 0, whole: false }; }
      case "GET characters": return people.map(({ memories: _m, ...p }) => p);
      case "GET characters/:id": { const p = people.find((x) => x.id === id); if (!p) throw no("no-character", "Nobody with that name lives here.", "", 404); return p; }
      case "GET tasks": return [...tasks.values()].map((x) => x.t).sort((p, q) => q.made - p.made);
      case "GET tasks/:id": return task(id).t;
      case "POST tasks": {
        const of = r.tasks.find((t) => b.folder === `${HOME}/${t.folder}` && same(t.wish, String(b.wish))), here = r.tasks.find((t) => b.folder === `${HOME}/${t.folder}`);
        if (!of) throw no("inside", "This page has no plan for that.", here ? `For ${here.folder} it plays back "${here.wish}".` : `Pick the folder ${r.tasks.map((t) => t.folder).join(" or ")}.`);
        const t: Task = { ...of.planned, id: newId(), state: "planning", plan: { says: "", changes: [], read: [], notes: [], seen: 0 }, journal: [], made: now(), changed: now() }; tasks.set(t.id, { t, of }); void plan(t.id).catch(() => {}); return t;
      }
      case "POST tasks/:id/yes": { const x = task(id), off = new Set<number>(b.off ?? []); x.t = { ...x.t, state: "doing", journal: [], plan: { ...x.t.plan, changes: x.t.plan.changes.map((c) => ({ ...c, off: off.has(c.n) || undefined })) } }; tell({ kind: "task", id, state: "doing" }); void work(id, off).catch(() => {}); return x.t; }
      case "POST tasks/:id/no": case "POST tasks/:id/stop": { const x = task(id); x.t = { ...x.t, state: x.t.state === "doing" ? "stopped" : "declined", stage: undefined, changed: now() }; tell({ kind: "task", id, state: x.t.state }); return x.t; }
      case "POST tasks/:id/undo": { const x = task(id); x.t = { ...x.t, state: "undone", journal: x.t.journal.map((e) => ({ ...e, state: "undone" as const })), changed: now() }; tell({ kind: "task", id, state: "undone" }); return x.t; }
      case "DELETE tasks/:id": tasks.delete(id); tell({ kind: "task", id, state: "gone" }); return { ok: true };
      case "PATCH prefs": if (b.web) throw no("inside", "Web search is off on this page.", "On your own computer you can switch it on. Then your search words leave it, and nothing else."); return house().prefs;
      case "POST model": return { ok: true };
      case "POST shelves": throw no("inside", "A website cannot look into your folders.", "Nefas on your own computer can, because it runs there. Type npx nefas in the terminal.");
      case "POST papers/:id": case "POST papers/:id/open": throw no("inside", "This opens the file on your own computer.", "On this page there is only its text.");
      default: throw no(ONLY[0], ONLY[1], ONLY[2]);
    }
  }
  async function* one(o: unknown): AsyncGenerator<Uint8Array> { yield words.encode(JSON.stringify(o)); }
  async function* lines(g: AsyncGenerator<unknown>): AsyncGenerator<Uint8Array> { for await (const x of g) yield words.encode(`${JSON.stringify(x)}\n`); }
  async function call(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Reply> {
    try {
      if (path === "/events") return { status: 200, type: "application/x-ndjson", body: lines(events(signal)) };
      const talk = /^\/chats\/([^/]+)\/(ask|follow)$/.exec(path);
      if (talk) { const id = decodeURIComponent(talk[1]), x = room(id); if (talk[2] === "ask") begin(x, (body ?? {}) as object); return { status: 200, type: "application/x-ndjson", body: lines(follow(id, signal)) }; }
      return { status: 200, type: "application/json", body: one(await answerTo(method, path, (body ?? {}) as never) ?? { ok: true }) };
    } catch (e) { const t = e as ReturnType<typeof no>; return { status: t.status ?? 500, type: "application/json", body: one({ code: t.code ?? "odd", what: t.what ?? "Something went wrong.", next: t.next ?? "Reload the page." }) }; }
  }

  const g: Guide = {
    asks: ({ shelf, character, said }) => {
      const mine = r.talks.filter((t) => t.shelf === shelf && t.character === character), last = said.at(-1), on = last === undefined ? null : mine.find((t) => t.turns.some((x) => same(x.ask, last)));
      const next = on?.turns[on.turns.findIndex((x) => same(x.ask, last!)) + 1]?.ask, rest = mine.map((t) => t.turns[0].ask).filter((q) => !said.some((s) => same(s, q)));
      return last === undefined ? rest : [...(next ? [next] : []), ...rest].slice(0, 3);
    },
    wishes: (folder) => r.tasks.filter((t) => !folder || folder === `${HOME}/${t.folder}`).map((t) => t.wish),
    where: "Press a question. The answer is the one the model gave on a laptop.", leaves: "On your own computer nothing, as long as web search is off. This page only plays back a recording.", chip: "Recorded on a laptop",
  };
  return { call, guide: g, model: r.house.model.name };
}
