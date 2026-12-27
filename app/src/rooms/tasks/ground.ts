// The picked folder, as a task sees it. Every path a task uses goes through here.
import { lstat, readdir, realpath } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { SKIP_FOLDERS } from "../files/kinds.ts";
import { Trouble } from "../../base/trouble.ts";

export interface Thing { path: string; size: number; mtime: number }
export interface Ground { root: string; files: Thing[]; folders: string[]; more: boolean }

const MOST = 5000, DEEP = 6;

export async function lookAround(root: string, signal?: AbortSignal): Promise<Ground> {
  const g: Ground = { root, files: [], folders: [], more: false };
  const todo: [string, number][] = [["", 0]];
  while (todo.length) {
    signal?.throwIfAborted();
    const [at, deep] = todo.shift()!;
    const list = (await readdir(join(root, at), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
    for (const d of list) {
      if (d.name.startsWith(".") || d.name.startsWith("~$") || /^(desktop\.ini|thumbs\.db)$/i.test(d.name)) continue;
      const p = at ? `${at}/${d.name}` : d.name;
      if (d.isDirectory()) {
        if (SKIP_FOLDERS.has(d.name) || /\.(app|photoslibrary|framework|bundle)$/i.test(d.name)) continue;
        g.folders.push(p);
        if (deep + 1 < DEEP) todo.push([p, deep + 1]); else g.more = true;
      } else if (d.isFile()) {
        if (g.files.length >= MOST) { g.more = true; continue; }
        const s = await lstat(join(root, p)).catch(() => null);
        if (s) g.files.push({ path: p, size: s.size, mtime: Math.floor(s.mtimeMs) });
      }
    }
  }
  return g;
}

/** The full path of something in the folder. Refuses anything that points outside, also through a link on the way. */
export async function inGround(root: string, path: string): Promise<string> {
  const no = () => new Trouble("outside", "That step points outside the folder you picked.", "Nothing was changed.", 403);
  if (!path || path.includes("\0") || path.startsWith("/") || /^[a-z]:/i.test(path) || path.split(/[/\\]/).some((x) => x === ".." || x === "")) throw no();
  const base = await realpath(root), full = join(base, path);
  const rel = relative(base, full);
  if (!rel || rel.startsWith("..") || rel.startsWith(sep)) throw no();
  let at = base;
  for (const part of rel.split(sep)) {
    at = join(at, part);
    const s = await lstat(at).catch(() => null);
    if (!s) break;
    if (s.isSymbolicLink()) throw no();
  }
  return full;
}
