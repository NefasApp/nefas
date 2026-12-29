// What a model has read of a chat is work: on a small computer a long chat takes a minute or more. When the model goes to
// sleep, or turns to another chat, that work is put on disk, and it is there again when the person comes back. A copy only
// ever saves time. The engine compares it word for word with the chat, and reads again whatever is different.
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, renameSync, rmSync, statfsSync, statSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { insideJson } from "../base/inside.ts";
import { places } from "../base/places.ts";
import { pref } from "../base/prefs.ts";
import { ANSWERING } from "../parts/engines.ts";
import { fileOf, type Model } from "../parts/shelf.ts";
import type { Engine } from "./engine.ts";

interface Mind { model: Model; engine: Engine; eyes: boolean }
/** Fewer tokens than this are read again faster than it is worth the space. */
const WORTH = 600;
const END = ".read";

/** The chat the model read last. `there`: it is still in the model. `fresh`: the disk does not have it like this yet. */
let last: { chat: string; engine: Engine; name: string; there: boolean; fresh: boolean; tokens: number } | null = null;
/** The chat whose question is being worked on. Small side questions of its own do not send it to disk. */
let asking: string | null = null;
const cannot = new WeakSet<Engine>();

const list = () => { try { return readdirSync(places.read); } catch { return []; } };
const drop = (f: string) => rmSync(join(places.read, f), { force: true });
const sizeOf = (f: string) => { try { const s = statSync(join(places.read, f)); return { f, size: s.size, used: s.mtimeMs }; } catch { return { f, size: 0, used: 0 }; } };

/** Another model, another file of the same model or another engine never gets this copy. */
function nameFor(chat: string, a: Mind): string {
  const s = statSync(fileOf(a.model));
  return `${chat}-${createHash("sha256").update(JSON.stringify([a.model.id, s.size, Math.round(s.mtimeMs), ANSWERING.version, a.eyes])).digest("hex").slice(0, 16)}${END}`;
}

/** How much disk the copies may use: the setting, and never more than a tenth of what is free. */
function room(): number {
  const have = list().reduce((n, f) => n + sizeOf(f).size, 0), s = statfsSync(places.read);
  return Math.min(pref("keepRead") * 1e9, (Number(s.bavail) * Number(s.bsize) + have) / 10);
}

/** The chats used longest ago go first. */
function trim(max: number): void {
  const l = list().map(sizeOf).sort((a, b) => b.used - a.used);
  let n = 0;
  for (const x of l) if ((n += x.size) > max) drop(x.f);
}

const slot = (e: Engine, what: "save" | "restore", filename: string, wait: number) => insideJson<{ n_restored?: number }>(e.port, `/slots/0?action=${what}`, { secret: e.secret, body: { filename }, wait }).catch(() => ({ status: 0, data: {} as { n_restored?: number } }));

/** Before the model turns away from a chat: put what it has read on disk. */
export async function putAway(): Promise<void> {
  const l = last;
  if (!l?.there || !l.fresh || !l.engine.alive || cannot.has(l.engine) || l.tokens < WORTH || pref("keepRead") <= 0) return;
  l.fresh = false;
  try {
    mkdirSync(places.read, { recursive: true, mode: 0o700 });
    const max = room(), half = `${l.name}.new`;
    if (max < 5e7) return;
    const r = await slot(l.engine, "save", half, 30_000);
    if (r.status === 501) cannot.add(l.engine);
    // the chat can be deleted while it is written
    if (r.status !== 200 || last !== l) { drop(half); return; }
    renameSync(join(places.read, half), join(places.read, l.name));
    trim(max);
  } catch { /* the copy is a help, never a need */ }
}

/** A question in this chat begins. Whatever other chat the model still holds goes to disk first. */
export async function turnToChat(chat: string): Promise<void> {
  if (last && last.chat !== chat) await putAway();
  asking = chat;
}
export function questionOver(chat: string): void { if (asking === chat) asking = null; }

/** Right before the model reads a chat: give it back what it had read. */
export async function takeBack(chat: string, a: Mind): Promise<boolean> {
  if (pref("keepRead") <= 0 || cannot.has(a.engine) || (last?.chat === chat && last.engine === a.engine)) return false;
  try {
    const name = nameFor(chat, a);
    if (!list().includes(name)) return false;
    const r = await slot(a.engine, "restore", name, 60_000);
    if (r.status === 501) { cannot.add(a.engine); return false; }
    if (r.status !== 200 || !r.data.n_restored) { drop(name); return false; }
    utimesSync(join(places.read, name), new Date(), new Date());
    last = { chat, engine: a.engine, name, there: true, fresh: false, tokens: r.data.n_restored };
    return true;
  } catch { return false; }
}

/** From here until the answer is there, nobody knows what the model holds. */
export function reading(): void { if (last) last.there = false; }

/** The model has just answered in this chat. */
export function hasRead(chat: string, a: Mind, tokens: number): void {
  try { last = { chat, engine: a.engine, name: nameFor(chat, a), there: true, fresh: true, tokens }; } catch { last = null; }
}

/** The model is about to read something that belongs to no chat. */
export async function somethingElse(): Promise<void> {
  if (!last?.there) return;
  if (asking !== last.chat) await putAway();
  if (last) last.there = false;
}

/** A chat is deleted, and so is every copy of it. */
export function forget(chat: string): void {
  if (last?.chat === chat) last = null;
  for (const f of list()) if (f.startsWith(`${chat}-`)) drop(f);
}

/** At the start, and when the setting changes: only whole copies of chats that are still here, and not too many. */
export function tidyRead(chats: Set<string>): void {
  for (const f of list()) if (!f.endsWith(END) || !chats.has(f.slice(0, f.lastIndexOf("-")))) drop(f);
  try { trim(pref("keepRead") > 0 ? room() : 0); } catch { /* no folder yet */ }
}
