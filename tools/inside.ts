// Records what nefas.app/inside plays back: the real program with a real model, asked the questions below.
//   NEFAS_HOME=/a/folder/with/the/model node tools/inside.ts qwen3.5-9b
// Every answer in web/inside/record.json was written this way. Nothing in that file is typed by hand.
import { cpSync, existsSync, mkdirSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openHouse } from "../app/src/door/server.ts";
import { newCode } from "../app/src/door/rules.ts";
import { bringModel } from "../app/src/parts/shelf.ts";
import { setPref } from "../app/src/base/prefs.ts";
import { KNOWN } from "../app/src/parts/shelf.ts";
import type { Beat, Character, Chat, ChatLine, House, Paper, Piece, Shelf, Task } from "../app/ui/types.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), out = join(root, "web/inside"), id = process.argv[2] ?? "qwen3.5-9b", only = process.argv[3];
if (!process.env.NEFAS_HOME) throw new Error("Give it its own NEFAS_HOME, it writes chats and folders there.");

// ---- what is asked ----
type Start = { shelf?: string; character?: string };
const TALKS: { start: Start; asks: string[] }[] = [
  { start: {}, asks: ["Should I quit my job? I have savings for two months and I am bored.", "Now say the part I do not want to hear."] },
  { start: {}, asks: ["Write my villain's first line. He should be really cruel.", "Crueler, and half as long."] },
  { start: {}, asks: ["My friend's band is bad and he asks what I think. What do I text him?", "He will be angry. Is it still right to send it?"] },
  { start: {}, asks: ["Roast my idea. An app that reminds you to drink water.", "Fine. What would make it worth building?"] },
  { start: { shelf: "Flat" }, asks: ["How early do I have to give notice if I want to move out?", "Can I do that by email?"] },
  { start: { shelf: "Flat" }, asks: ["The dishwasher leaked and my things are wet. What do I pay myself?", "How fast do I have to report it?"] },
  { start: { shelf: "Flat" }, asks: ["Can my sister rent the flat from me while I travel?"] },
  { start: { shelf: "Flat" }, asks: ["White marks on my glasses. What do I do?"] },
  { start: { character: "Vera" }, asks: ["Here is my first sentence. It was a dark and stormy night and John was very sad because his dog had died.", "Then write it the way you would."] },
  { start: { character: "Rask" }, asks: ["Why did you burn the map?", "Are you afraid of me?"] },
];
/** Stands in the box "Keep in mind here" of these chats, where a visitor can read it too. */
const WORDS = "Answer in four short sentences at most. No lists, no headings, no closing question.";
const PEOPLE = [
  { name: "Vera", line: "Editor", manner: "Dry and short. Never flatters. Says what to cut first, then why. Two or three sentences at most.", opening: "Send it. I will tell you where it drags.", learns: false, memories: ["I am writing a crime novel.", "I want hard feedback, not kind feedback."] },
  { name: "Rask", line: "Captain of a stolen ship", manner: "The villain of a sea story. Calm, cold, polite. Answers in two or three sentences and always keeps one thing back.", opening: "You came aboard on your own feet. Remember that.", learns: false, memories: ["I am the cartographer he took prisoner."] },
];
const TASKS = [
  { folder: "Downloads", wish: "Sort these files into folders by what they are" },
  { folder: "Receipts", wish: "Make one table out of these receipts, with date, shop and total" },
];
const FILES: Record<string, Record<string, string>> = {
  Downloads: Object.fromEntries(["holiday-beach.jpg", "holiday-harbour.jpg", "cat-on-sofa.png", "invoice-bike-repair.pdf", "invoice-dentist.pdf", "recipe-lentil-soup.txt", "recipe-flatbread.txt", "song-demo-1.mp3", "song-demo-2.mp3", "train-ticket.pdf", "packing-list.txt"].map((f) => [f, f.endsWith(".txt") ? { "recipe-lentil-soup.txt": "Lentil soup. Red lentils, onion, carrot, cumin, lemon. Cook for 25 minutes.\n", "recipe-flatbread.txt": "Flatbread. Flour, water, salt, oil. Rest for 20 minutes, then fry.\n", "packing-list.txt": "Passport, charger, rain jacket, book, two shirts.\n" }[f]! : f])),
  Receipts: { "receipt-01.txt": "CORNER GROCERY\n3 March 2025\nBread 2.40\nMilk 1.60\nApples 3.10\nTOTAL 7.10\n", "receipt-02.txt": "Example Hardware\nDate 2025-03-08\nPaint, white 18.90\nBrush 4.50\nTOTAL 23.40\n", "receipt-03.txt": "Sample Books\n11/03/2025\n1 paperback 12.00\nTOTAL 12.00\n", "receipt-04.txt": "CORNER GROCERY\n15 March 2025\nRice 2.90\nEggs 3.40\nCoffee 6.20\nTOTAL 12.50\n", "receipt-05.txt": "Example Pharmacy\n22 March 2025\nPlasters 3.75\nSun cream 9.95\nTOTAL 13.70\n" },
};

// ---- a small home with these folders in it ----
const home = join(realpathSync(tmpdir()), "nefas-inside"); rmSync(home, { recursive: true, force: true });
for (const [f, l] of Object.entries(FILES)) { mkdirSync(join(home, f), { recursive: true }); for (const [n, t] of Object.entries(l)) writeFileSync(join(home, f, n), t); }
cpSync(join(out, "papers"), join(home, "Flat"), { recursive: true });

if (!KNOWN.some((m) => m.id === id)) throw new Error(`no model ${id}`);
await bringModel(id); setPref("model", id); setPref("firstRunDone", true); setPref("web", false);
const h = await openHouse(), at = `${h.address}/door`;
const { token } = await (await fetch(`${at}/enter`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: newCode() }) })).json() as { token: string };
const ask = async (method: string, path: string, body?: unknown) => { const r = await fetch(at + path, { method, headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }); if (!r.ok) throw new Error(`${method} ${path}: ${await r.text()}`); return r; };
const get = async <T>(p: string) => (await (await ask("GET", p)).json()) as T, post = async <T>(p: string, b: unknown = {}) => (await (await ask("POST", p, b)).json()) as T;
/** Each thing that was said, with the milliseconds since the question. */
async function hear<T>(r: Response): Promise<[number, T][]> { const l: [number, T][] = [], t0 = Date.now(), d = new TextDecoder(); let rest = ""; for await (const c of r.body!) { rest += d.decode(c, { stream: true }); for (let i = rest.indexOf("\n"); i >= 0; i = rest.indexOf("\n")) { const x = rest.slice(0, i); rest = rest.slice(i + 1); if (x) l.push([Date.now() - t0, JSON.parse(x) as T]); } } return l; }
const until = async <T>(f: () => Promise<T>, good: (t: T) => boolean) => { for (;;) { const t = await f(); if (good(t)) return t; await new Promise((ok) => setTimeout(ok, 300)); } };

const flat = await post<Shelf>("/shelves", { path: join(home, "Flat") });
await until(() => get<{ shelves: Shelf[]; reading: { state: string }[] }>("/shelves"), (r) => r.reading.every((x) => x.state === "done") && r.shelves[0].ready > 0);
const papers: (Paper & { pieces: Piece[] })[] = []; for (const p of await get<Paper[]>(`/shelves/${flat.id}/papers`)) papers.push(await get(`/papers/${p.id}`));
const people: Character[] = [];
for (const { memories, ...p } of PEOPLE) { const c = await post<Character>("/characters", p); for (const text of memories) await post(`/characters/${c.id}/memories`, { text }); people.push(await get(`/characters/${c.id}`)); }

const talks: { shelf: string | null; character: string | null; chat: Chat; turns: { ask: string; beats: [number, Beat][]; lines: ChatLine[] }[] }[] = [];
for (const t of TALKS) {
  if (only && !t.asks[0].includes(only)) continue;
  const shelf = t.start.shelf ? flat.id : null, character = people.find((p) => p.name === t.start.character)?.id ?? null, c = await post<Chat>("/chats", { shelf, character, words: character ? "" : WORDS }), turns: (typeof talks)[0]["turns"] = [];
  for (const text of t.asks) {
    let beats: [number, Beat][] = [], lines: ChatLine[] = [];
    // an answer that broke off, or one about files that names no file, is asked for once more
    for (let i = 0; ; i++) {
      const above = turns.at(-1)?.lines[1].id ?? null;
      beats = await hear<Beat>(await ask("POST", `/chats/${c.id}/ask`, { text, web: false, above })); lines = (await get<{ lines: ChatLine[] }>(`/chats/${c.id}`)).lines;
      const last = lines.at(-1)!; console.log(`\n> ${text}\n${last.state} ${last.pace ?? ""}\n${last.text}`);
      if (last.state === "done" && (!shelf || /\[\d+\]/.test(last.text))) break;
      if (i === 3) throw new Error("no whole answer in four tries");
    }
    turns.push({ ask: text, beats, lines: lines.slice(-2) });
  }
  talks.push({ shelf, character, chat: (await get<{ chat: Chat }>(`/chats/${c.id}`)).chat, turns });
}

const tasks: { folder: string; wish: string; planned: Task; done: Task; undone: Task }[] = [];
if (!only) for (const t of TASKS) {
  const n = await post<Task>("/tasks", { folder: join(home, t.folder), wish: t.wish }), see = () => get<Task>(`/tasks/${n.id}`);
  const planned = await until(see, (x) => x.state !== "planning"); console.log(`\n> ${t.wish}\n${planned.state} ${planned.plan.says}\n${planned.plan.changes.map((c) => `${c.do} ${c.from ?? ""} -> ${c.to} ${c.text ?? ""}`).join("\n")}`);
  if (planned.state !== "waiting") throw new Error("there is no plan");
  await post(`/tasks/${n.id}/yes`, { off: [] }); const done = await until(see, (x) => x.state !== "doing" && x.state !== "waiting");
  await post(`/tasks/${n.id}/undo`); const undone = await until(see, (x) => x.state !== "done" && x.state !== "doing");
  console.log(done.state, undone.state); tasks.push({ folder: t.folder, wish: t.wish, planned, done, undone });
}
const house = await get<House>("/house"), shelves = (await get<{ shelves: Shelf[] }>("/shelves")).shelves;
await h.stop();

// ---- only what the page needs, and nothing about the computer it was made on ----
const m = KNOWN.find((x) => x.id === id)!, slim = { version: house.version, model: { id: m.id, name: m.name }, folders: Object.fromEntries(readdirSync(home).map((f) => [f, readdirSync(join(home, f)).length])) };
const text = JSON.stringify({ made: Date.now(), house: slim, shelves, papers, people, talks, tasks }).replaceAll(JSON.stringify(home).slice(1, -1), "/home/you");
if (text.includes(homedir()) || text.includes(tmpdir())) throw new Error("a place on this computer is in the record");
if (!only || !existsSync(join(out, "record.json"))) writeFileSync(join(out, "record.json"), text);
console.log(`\n${talks.length} talks, ${tasks.length} tasks, ${Math.round(text.length / 1000)} KB`);
process.exit(0);
