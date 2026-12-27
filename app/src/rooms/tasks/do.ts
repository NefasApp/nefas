// Doing the plan, step by step, with a journal that is written before and after each step. Undo reads it backwards.
import { createHash } from "node:crypto";
import { link, lstat, mkdir, open, readFile, rename, rmdir, unlink } from "node:fs/promises";
import { dirname } from "node:path";
import { plain, Trouble } from "../../base/trouble.ts";
import { inGround } from "./ground.ts";
import type { Change } from "./plan.ts";

export interface Entry { n: number; do: Change["do"]; from?: string; to: string; state: "doing" | "done" | "skipped" | "undone" | "kept"; print?: string; what?: string }

const there = async (p: string) => (await lstat(p).catch(() => null)) !== null;
const print = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

/** Move without ever writing over something. A second name is made first (the system refuses if the name is taken), then the old one goes. */
async function carry(from: string, to: string): Promise<void> {
  if (from.toLowerCase() === to.toLowerCase()) return rename(from, to);
  try { await link(from, to); } catch (e) {
    const c = (e as { code?: string }).code ?? "";
    if (c === "EEXIST") throw new Trouble("name-taken", "Something with that name is there already.", "It was left where it was.");
    if (await there(to)) throw new Trouble("name-taken", "Something with that name is there already.", "It was left where it was.");
    return rename(from, to); // disks that do not know second names
  }
  await unlink(from);
}

async function one(root: string, c: Change): Promise<string | undefined> {
  const to = await inGround(root, c.to);
  if (c.do === "make_folder") { await mkdir(to); return; }
  if (c.do === "write_file" || c.do === "make_table") {
    const f = await open(to, "wx").catch((e) => { throw e.code === "EEXIST" ? new Trouble("name-taken", "Something with that name is there already.", "Nothing was written.") : e; });
    try { await f.writeFile(c.text ?? "", "utf8"); } finally { await f.close(); }
    return print(c.text ?? "");
  }
  const from = await inGround(root, c.from!);
  const s = await lstat(from).catch(() => null);
  if (!s?.isFile()) throw new Trouble("no-file", "This file is not there any more.", "It was left out.");
  if (s.size !== c.size || Math.floor(s.mtimeMs) !== c.mtime) throw new Trouble("changed", "This file was changed after you saw the plan.", "It was left where it is.");
  await carry(from, to);
  return;
}

export async function doAll(root: string, changes: Change[], save: (j: Entry[]) => void, signal: AbortSignal): Promise<Entry[]> {
  const j: Entry[] = [];
  for (const c of changes) {
    if (c.off) continue;
    if (signal.aborted) break;
    const e: Entry = { n: c.n, do: c.do, from: c.from, to: c.to, state: "doing" };
    j.push(e);
    save(j);
    try { e.print = await one(root, c); e.state = "done"; } catch (x) { e.state = "skipped"; const p = plain(x); e.what = `${p.what} ${p.next}`; }
    save(j);
  }
  return j;
}

/** Backwards. Files go home, files Nefas wrote go away if nobody touched them, folders it made go away if they are empty. */
export async function undoAll(root: string, j: Entry[], save: (j: Entry[]) => void): Promise<Entry[]> {
  for (const e of [...j].reverse()) {
    if (e.state !== "done" && e.state !== "doing") continue;
    try {
      const to = await inGround(root, e.to);
      if (e.do === "make_folder") { await rmdir(to).catch((x) => { if (x.code !== "ENOENT") throw new Trouble("not-empty", "There are other things in this folder now.", "It was kept."); }); }
      else if (e.do === "write_file" || e.do === "make_table") {
        const b = await readFile(to).catch(() => null);
        if (b && print(b) !== e.print) throw new Trouble("changed", "This file was changed since.", "It was kept.");
        if (b) await unlink(to);
      } else {
        const from = await inGround(root, e.from!);
        if (e.state === "doing" && await there(from)) { e.state = "undone"; save(j); continue; }
        if (!(await there(to))) throw new Trouble("no-file", "This file is not there any more.", "");
        if (from.toLowerCase() !== to.toLowerCase() && await there(from)) throw new Trouble("name-taken", "Its old place is taken by another file.", "It was left where it is.");
        await mkdir(dirname(from), { recursive: true });
        await carry(to, from);
      }
      e.state = "undone"; e.what = undefined;
    } catch (x) { e.state = "kept"; const p = plain(x); e.what = `${p.what} ${p.next}`.trim(); }
    save(j);
  }
  return j;
}
