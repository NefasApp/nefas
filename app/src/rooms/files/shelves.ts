// Folders the person pointed at. Nefas reads them, notices what changed, and never writes in them.
import { readdir, realpath, stat } from "node:fs/promises";
import { basename, join, relative, resolve, sep, parse } from "node:path";
import { homedir } from "node:os";
import { newId, row, rows, run, together } from "../../base/store.ts";
import { Trouble, plain } from "../../base/trouble.ts";
import { tell } from "../../base/events.ts";
import { places } from "../../base/places.ts";
import { finderHere, meanings } from "../../brain/meaning.ts";
import { kindOf, MOST_BYTES, SKIP_FOLDERS, type Kind } from "./kinds.ts";
import { pagesOf } from "./desk.ts";
import type { Page } from "./read.ts";

export interface Shelf { id: string; path: string; name: string; made: number; seen: number | null }
export interface Paper { id: number; shelf: string; path: string; kind: Kind; size: number; mtime: number; pages: number; state: "ready" | "no-text" | "failed" | "waiting"; note: string | null }

export function shelf(id: string): Shelf {
  const s = row<Shelf>("SELECT * FROM shelves WHERE id=?", id);
  if (!s) throw new Trouble("no-folder", "That folder is not in Nefas any more.", "Add it again in Files.", 404);
  return s;
}
export const shelves = () => rows<Shelf & { files: number; ready: number; pieces: number }>(`SELECT s.*, (SELECT count(*) FROM papers WHERE shelf=s.id) AS files, (SELECT count(*) FROM papers WHERE shelf=s.id AND state='ready') AS ready,
  (SELECT count(*) FROM pieces p JOIN papers a ON a.id=p.paper WHERE a.shelf=s.id) AS pieces FROM shelves s ORDER BY name COLLATE NOCASE`);
export const papers = (id: string) => rows<Paper>("SELECT * FROM papers WHERE shelf=? ORDER BY path COLLATE NOCASE", id);
export function paper(id: number): Paper {
  const p = row<Paper>("SELECT * FROM papers WHERE id=?", id);
  if (!p) throw new Trouble("no-file", "That file is not in the list any more.", "Read the folder again.", 404);
  return p;
}

/** ~ is the home folder, the way people write it. */
export const fromHome = (t: string) => (t === "~" || t.startsWith("~/") || t.startsWith("~\\") ? join(homedir(), t.slice(1)) : t);

export async function folderAt(text: string): Promise<string> {
  const t = fromHome(text.trim().replace(/^["']|["']$/g, ""));
  if (!t) throw new Trouble("no-folder", "No folder was given.", "Pick one, or paste its path.");
  const p = await realpath(resolve(t)).catch(() => { throw new Trouble("no-folder", "There is no folder at that place.", "Check the path and try again."); });
  if (!(await stat(p)).isDirectory()) throw new Trouble("not-a-folder", "That is a file, not a folder.", "Pick the folder it is in.");
  if (p === parse(p).root) throw new Trouble("too-wide", "That is the whole disk.", "Pick a folder inside it.");
  const home = await realpath(places.home).catch(() => places.home);
  if (p === home || p.startsWith(home + sep)) throw new Trouble("own-folder", "That is the folder Nefas keeps its own things in.", "Pick another one.");
  return p;
}

export async function addShelf(path: string): Promise<Shelf> {
  const p = await folderAt(path);
  const old = row<Shelf>("SELECT * FROM shelves WHERE path=?", p);
  if (old) return old;
  const s: Shelf = { id: newId(), path: p, name: basename(p), made: Date.now(), seen: null };
  run("INSERT INTO shelves(id,path,name,made) VALUES(?,?,?,?)", s.id, s.path, s.name, s.made);
  tell("shelves");
  return s;
}

export function dropShelf(id: string): void { stops.get(id)?.abort(); run("DELETE FROM shelves WHERE id=?", id); run("UPDATE chats SET shelf=NULL WHERE shelf=?", id); forgetVectors(id); tell("shelves"); }

// ---- walking and reading ----
interface Found { path: string; kind: Kind; size: number; mtime: number }
const MOST_FILES = 30_000;

export async function walk(root: string, signal?: AbortSignal): Promise<Found[]> {
  const out: Found[] = [], todo = [root];
  while (todo.length && out.length < MOST_FILES) {
    signal?.throwIfAborted();
    const dir = todo.shift()!;
    const list = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const d of list) {
      const p = join(dir, d.name);
      if (d.isDirectory()) { if (!d.name.startsWith(".") && !SKIP_FOLDERS.has(d.name) && !/\.(app|photoslibrary|framework|bundle)$/i.test(d.name)) todo.push(p); continue; }
      if (!d.isFile()) continue; // links are not followed: they can lead out of the folder
      const kind = kindOf(d.name);
      if (!kind) continue;
      const s = await stat(p).catch(() => null);
      if (s) out.push({ path: relative(root, p), kind, size: s.size, mtime: Math.floor(s.mtimeMs) });
      if (out.length >= MOST_FILES) break;
    }
  }
  return out;
}

export function cut(pages: Page[], size = 1000, lap = 120): Page[] {
  const out: Page[] = [];
  for (const p of pages) {
    if (p.text.length <= size * 1.3) { out.push(p); continue; }
    let at = 0;
    while (at < p.text.length) {
      let end = Math.min(p.text.length, at + size);
      if (end < p.text.length) {
        const w = p.text.slice(at, end);
        const best = [w.lastIndexOf("\n\n"), w.lastIndexOf("\n"), Math.max(w.lastIndexOf(". "), w.lastIndexOf("? "), w.lastIndexOf("! ")) + 1, w.lastIndexOf(" ")].find((x) => x > size * 0.55);
        if (best) end = at + best;
      }
      const t = p.text.slice(at, end).trim();
      if (t) out.push({ ...p, text: t });
      if (end >= p.text.length) break;
      at = Math.max(end - lap, at + 1);
      const sp = p.text.indexOf(" ", at);
      if (sp > 0 && sp < end) at = sp + 1;
    }
  }
  return out;
}

export interface Reading { shelf: string; state: "looking" | "reading" | "done" | "failed"; done: number; all: number; file: string; what?: string; next?: string }
const now = new Map<string, Reading>(), runs = new Map<string, Promise<void>>(), stops = new Map<string, AbortController>();
export const readings = () => [...now.values()];

/** Read what is new or changed. Safe to call often: a second call joins the first. */
export function readShelf(id: string, see?: See): Promise<void> {
  const old = runs.get(id);
  if (old) return old;
  const stop = new AbortController();
  stops.set(id, stop);
  const r = work(shelf(id), stop.signal, see).catch((e) => { if (!stop.signal.aborted) { const p = plain(e); show({ shelf: id, state: "failed", done: 0, all: 0, file: "", what: p.what, next: p.next }); throw e; } }).finally(() => { runs.delete(id); stops.delete(id); });
  runs.set(id, r);
  return r;
}
function show(r: Reading) { now.set(r.shelf, r); tell("reading", { ...r }); if (r.state === "done") now.delete(r.shelf); }

export type See = (file: string, signal: AbortSignal) => Promise<string>;

async function work(s: Shelf, signal: AbortSignal, see?: See): Promise<void> {
  await stat(s.path).catch(() => { throw new Trouble("folder-gone", `The folder ${s.name} is not where it was.`, "Plug in the disk it is on, or add it again from its new place."); });
  show({ shelf: s.id, state: "looking", done: 0, all: 0, file: "" });
  const found = await walk(s.path, signal);
  const have = new Map(papers(s.id).map((p) => [p.path, p]));
  const fresh = found.filter((f) => { const h = have.get(f.path); return !h || h.size !== f.size || h.mtime !== f.mtime || (h.state === "waiting" && !!see) || (h.state !== "failed" && h.note === "no-meaning" && finderHere()); });
  const names = new Set(found.map((f) => f.path));
  const gone = [...have.values()].filter((p) => !names.has(p.path));
  if (gone.length) { together(() => { for (const g of gone) run("DELETE FROM papers WHERE id=?", g.id); }); forgetVectors(s.id); }
  let done = 0;
  for (const f of fresh) {
    signal.throwIfAborted();
    show({ shelf: s.id, state: "reading", done, all: fresh.length, file: f.path });
    await one(s, f, signal, see);
    done++;
  }
  run("UPDATE shelves SET seen=? WHERE id=?", Date.now(), s.id);
  if (fresh.length) forgetVectors(s.id);
  show({ shelf: s.id, state: "done", done, all: fresh.length, file: "" });
  if (fresh.length || gone.length) tell("shelves");
}

async function one(s: Shelf, f: Found, signal: AbortSignal, see?: See): Promise<void> {
  const full = join(s.path, f.path);
  let pages: Page[] = [], state: Paper["state"] = "ready", note: string | null = null;
  try {
    if (f.size > MOST_BYTES[f.kind]) throw new Trouble("too-big", "This file is too big to read.", "");
    if (f.kind === "picture") { if (see) pages = [{ page: 1, spot: "picture", text: await see(full, signal) }]; else state = "waiting"; }
    else pages = await pagesOf(full, f.kind);
    if (state === "ready" && !pages.length) { state = "no-text"; note = f.kind === "pdf" ? "This PDF holds pictures of pages and no text." : "There is no text in it."; }
  } catch (e) { if (signal.aborted) throw e; state = "failed"; note = plain(e).what; }
  const pieces = cut(pages);
  let vec: Float32Array[] = [];
  if (pieces.length && finderHere()) vec = await meanings(pieces.map((p) => `${f.path}\n${p.text}`), signal); else if (pieces.length) note = "no-meaning";
  together(() => {
    run("DELETE FROM papers WHERE shelf=? AND path=?", s.id, f.path);
    const r = run("INSERT INTO papers(shelf,path,kind,size,mtime,pages,state,note) VALUES(?,?,?,?,?,?,?,?)", s.id, f.path, f.kind, f.size, f.mtime, pages.reduce((n, p) => Math.max(n, p.page), 0), state, note);
    pieces.forEach((p, i) => run("INSERT INTO pieces(paper,page,spot,text,vec) VALUES(?,?,?,?,?)", Number(r.lastInsertRowid), p.page, p.spot, p.text, vec[i] ? new Uint8Array(vec[i].buffer) : null));
  });
}

// ---- the numbers, kept in memory while a folder is in use ----
const held = new Map<string, { ids: Int32Array; m: Float32Array; n: number }>();
export const forgetVectors = (id: string) => held.delete(id);
export function vectors(id: string) {
  const h = held.get(id);
  if (h) return h;
  const r = rows<{ id: number; vec: Uint8Array }>("SELECT p.id, p.vec FROM pieces p JOIN papers a ON a.id=p.paper WHERE a.shelf=? AND p.vec IS NOT NULL", id);
  const len = r[0] ? r[0].vec.byteLength / 4 : 0;
  const m = new Float32Array(r.length * len), ids = new Int32Array(r.length);
  r.forEach((x, i) => { ids[i] = x.id; m.set(new Float32Array(x.vec.buffer.slice(x.vec.byteOffset, x.vec.byteOffset + x.vec.byteLength)), i * len); });
  const v = { ids, m, n: len };
  held.set(id, v);
  if (held.size > 3) held.delete(held.keys().next().value!);
  return v;
}

/** The real place of a file in a folder, only if it is still inside that folder. */
export async function placeOf(p: Paper): Promise<string> {
  const s = shelf(p.shelf);
  const full = await realpath(join(s.path, p.path)).catch(() => { throw new Trouble("no-file", "That file is not there any more.", "Read the folder again.", 404); });
  if (!full.startsWith(s.path + sep)) throw new Trouble("outside", "That file is not in the folder.", "Read the folder again.", 403);
  return full;
}
