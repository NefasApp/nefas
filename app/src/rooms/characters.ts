// Characters: a name, a way of talking, things to remember. The person can read and delete every memory.
import { createHash } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { newId, row, rows, run } from "../base/store.ts";
import { places } from "../base/places.ts";
import { Trouble } from "../base/trouble.ts";
import { tell } from "../base/events.ts";
import { careful, look, type Judge } from "../brain/careful.ts";
import { shaped, type Awake } from "../brain/runner.ts";
import READY from "./ready-characters.json" with { type: "json" };

export interface Character { id: string; name: string; line: string; manner: string; opening: string; voice: string | null; face: string | null; learns: number; ready: string | null; made: number; changed: number }
export interface Memory { id: string; character: string; text: string; by: "you" | "character"; made: number }

const clean = (s: unknown, max: number) => (typeof s === "string" ? s.replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, max) : "");

export const characters = () => {
  if (!row("SELECT 1 FROM prefs WHERE name='characters-ready'")) {
    let t = Date.now();
    for (const r of READY) run("INSERT INTO characters(id,name,line,manner,opening,voice,learns,ready,made,changed) VALUES(?,?,?,?,?,?,1,?,?,?)", newId(), r.name, r.line, r.manner, r.opening, r.voice, r.ready, --t, t);
    run("INSERT INTO prefs(name,value) VALUES('characters-ready','true')");
  }
  return rows<Character & { memories: number }>("SELECT c.*, (SELECT count(*) FROM memories WHERE character=c.id) AS memories FROM characters c ORDER BY made DESC");
};

export function character(id: string): Character {
  const c = row<Character>("SELECT * FROM characters WHERE id=?", id);
  if (!c) throw new Trouble("no-character", "That character is not here any more.", "Pick another one.", 404);
  return c;
}

export interface Draft { name?: string; line?: string; manner?: string; opening?: string; voice?: string | null; learns?: boolean }
const whole = (d: Draft) => [d.name, d.line, d.manner, d.opening].filter(Boolean).join(". ");

export async function newCharacter(d: Draft, judge: Judge | null): Promise<Character> {
  const name = clean(d.name, 60);
  if (!name) throw new Trouble("no-name", "The character has no name yet.", "Give it one.");
  await careful(whole(d), "character", judge);
  const id = newId(), t = Date.now();
  run("INSERT INTO characters(id,name,line,manner,opening,voice,learns,made,changed) VALUES(?,?,?,?,?,?,?,?,?)", id, name, clean(d.line, 120), clean(d.manner, 4000), clean(d.opening, 1000), clean(d.voice, 40) || null, d.learns === false ? 0 : 1, t, t);
  tell("characters");
  return character(id);
}

export async function changeCharacter(id: string, d: Draft, judge: Judge | null): Promise<Character> {
  const c = character(id);
  const n = { name: d.name ?? c.name, line: d.line ?? c.line, manner: d.manner ?? c.manner, opening: d.opening ?? c.opening };
  await careful(whole(n), "character", judge);
  if (!clean(n.name, 60)) throw new Trouble("no-name", "The character has no name yet.", "Give it one.");
  run("UPDATE characters SET name=?, line=?, manner=?, opening=?, voice=?, learns=?, changed=? WHERE id=?", clean(n.name, 60), clean(n.line, 120), clean(n.manner, 4000), clean(n.opening, 1000), "voice" in d ? clean(d.voice, 40) || null : c.voice, d.learns === undefined ? c.learns : d.learns ? 1 : 0, Date.now(), id);
  tell("characters");
  return character(id);
}

export async function dropCharacter(id: string): Promise<void> {
  const c = character(id);
  if (c.face) await rm(join(places.faces, c.face), { force: true });
  run("DELETE FROM characters WHERE id=?", id);
  run("UPDATE chats SET character=NULL WHERE character=?", id);
  tell("characters");
}

// ---- memory ----
export const memories = (id: string) => rows<Memory>("SELECT * FROM memories WHERE character=? ORDER BY made", id);
export async function remember(id: string, text: string, by: Memory["by"], judge: Judge | null = null): Promise<Memory> {
  character(id);
  const t = clean(text, 400);
  if (!t) throw new Trouble("empty", "There is nothing to remember yet.", "Write it down first.");
  await careful(t, "character", judge);
  const m: Memory = { id: newId(), character: id, text: t, by, made: Date.now() };
  run("INSERT INTO memories VALUES(?,?,?,?,?)", m.id, id, t, by, m.made);
  run("DELETE FROM memories WHERE character=? AND by='character' AND id NOT IN (SELECT id FROM memories WHERE character=? ORDER BY made DESC LIMIT 200)", id, id);
  tell("characters");
  return m;
}
export async function changeMemory(id: string, text: string): Promise<void> { const t = clean(text, 400); await careful(t, "character", null); run("UPDATE memories SET text=? WHERE id=?", t, id); tell("characters"); }
export function forget(id: string): void { run("DELETE FROM memories WHERE id=?", id); tell("characters"); }
export function forgetAll(character: string): void { run("DELETE FROM memories WHERE character=?", character); tell("characters"); }

export function portrait(c: Character, mem: string[]): string {
  return [
    `You are ${c.name}${c.line ? `, ${c.line.charAt(0).toLowerCase()}${c.line.slice(1)}` : ""}. You are an invented character that runs on this person's own computer. Stay in character in every answer. Asked who you are, say that you are ${c.name}. Only if somebody sincerely wants to know whether a real human is writing, say that you are an AI.`,
    c.manner && `Your way of talking:\n${c.manner}`,
    mem.length && `What you remember about this person and your talks:\n${mem.slice(-60).map((m) => `- ${m}`).join("\n")}\nUse it when it fits. Do not list it.`,
  ].filter(Boolean).join("\n\n");
}

const ABOUT_ME = /\b(i|i'm|i’m|i've|i’ve|my|mine|me|we|our|remember|call me)\b/i;

/** After an answer: was there one lasting fact about the person in what they said? */
export async function learn(a: Awake, id: string, said: string, signal: AbortSignal): Promise<void> {
  if (said.length < 12 || !ABOUT_ME.test(said)) return;
  const have = memories(id).map((m) => m.text);
  const r = await shaped<{ lasting: boolean; fact: string }>(a, {
    signal, max: 80, warmth: 0,
    lines: [{ role: "system", content: "You keep a short list of lasting facts about a person: names, plans, work, family, likes, deadlines. You only write what they said themselves. Questions, moods of the moment and things already known are not lasting." }, { role: "user", content: `ALREADY KNOWN:\n${have.slice(-30).map((x) => `- ${x}`).join("\n") || "(nothing)"}\n\nTHE PERSON SAID:\n<<<\n${said.slice(0, 1500)}\n>>>\n\nIs there one new lasting fact? If so write it as a short sentence that starts with "They".` }],
    shape: { type: "object", properties: { lasting: { type: "boolean" }, fact: { type: "string", maxLength: 160 } }, required: ["lasting", "fact"] },
  });
  const f = r.fact.trim();
  if (!r.lasting || f.length < 8 || have.some((h) => h.toLowerCase() === f.toLowerCase()) || look(f, "character")) return;
  await remember(id, f, "character");
}

// ---- its own picture ----
const PICTURE: [string, (b: Buffer) => boolean][] = [["png", (b) => b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))], ["jpg", (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff], ["webp", (b) => b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP"]];
export const kindOfPicture = (b: Buffer) => PICTURE.find(([, is]) => is(b))?.[0] ?? null;

export async function setFace(id: string, data: Buffer | null): Promise<Character> {
  const c = character(id);
  if (c.face) await rm(join(places.faces, c.face), { force: true });
  let name: string | null = null;
  if (data) {
    const kind = kindOfPicture(data);
    if (!kind || data.length > 8_000_000) throw new Trouble("bad-picture", "That picture cannot be used.", "Use a PNG, JPEG or WebP under 8 MB.");
    name = `${id}-${createHash("sha256").update(data).digest("hex").slice(0, 10)}.${kind}`;
    await writeFile(join(places.faces, name), data, { mode: 0o600 });
  }
  run("UPDATE characters SET face=?, changed=? WHERE id=?", name, Date.now(), id);
  tell("characters");
  return character(id);
}
export async function face(id: string): Promise<{ data: Buffer; kind: string } | null> {
  const c = character(id);
  if (!c.face) return null;
  const data = await readFile(join(places.faces, c.face)).catch(() => null);
  return data && { data, kind: c.face.split(".").pop()! };
}

// ---- as a file ----
export async function exportCharacter(id: string, withMemory: boolean): Promise<Record<string, unknown>> {
  const c = character(id), f = await face(id);
  return { nefas: "character", version: 1, name: c.name, line: c.line, manner: c.manner, opening: c.opening, voice: c.voice, ...(withMemory ? { remembers: memories(id).map((m) => m.text) } : {}), ...(f ? { picture: f.data.toString("base64") } : {}) };
}

export async function importCharacter(data: unknown, judge: Judge | null): Promise<Character> {
  const d = data as Record<string, unknown>;
  if (d?.nefas !== "character") throw new Trouble("not-a-character", "That file does not hold a Nefas character.", "Pick a file that was saved with Export.");
  const mem = Array.isArray(d.remembers) ? d.remembers.filter((x) => typeof x === "string").slice(0, 200) as string[] : [];
  if (mem.length) await careful(mem.join("\n").slice(0, 20_000), "character", judge);
  const c = await newCharacter(d as Draft, judge);
  for (const m of mem) await remember(c.id, m, "you", judge);
  if (typeof d.picture === "string") await setFace(c.id, Buffer.from(d.picture, "base64")).catch(() => {});
  return character(c.id);
}
