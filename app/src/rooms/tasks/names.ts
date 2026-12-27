// Names for files and folders that work on every system, and that can never lead out of the picked folder.
import { extname, basename } from "node:path";

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

export function safeName(s: string, most = 120): string {
  let t = s.normalize("NFC").replace(/[\u0000-\u001f\u007f<>:"/\\|?*\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim().replace(/^[. ]+|[. ]+$/g, "");
  if (t.length > most) t = t.slice(0, most).trim().replace(/[. ]+$/, "");
  return !t || RESERVED.test(t.split(".")[0]) ? `${t || "unnamed"}_`.replace(/^unnamed_$/, "unnamed") : t;
}

/** "A/B" becomes at most three folders deep, every part cleaned. Empty means the picked folder itself. */
export const safeFolder = (s: string) => s.split(/[/\\]+/).map((x) => x.trim()).filter((x) => x && x !== "." && x !== "..").slice(0, 3).map((x) => safeName(x, 60)).join("/");

/** Only plain writing. The kind of file cannot be chosen freely: a program can never be written. */
export function newFileName(s: string, table: boolean): string {
  const b = basename(s.replaceAll("\\", "/")), end = extname(b).toLowerCase();
  const stem = safeName(end ? b.slice(0, -end.length) : b, 100);
  return stem + (table ? ".csv" : [".txt", ".md", ".csv"].includes(end) ? end : ".txt");
}

export interface Facts { name: string; n: number; digits: number; date: string; title?: string; day?: string; from?: string }

/** {name} {n} {date} {title} {day} {from}. The ending of the file always stays what it was. */
export function fill(pattern: string, f: Facts, end: string): string {
  const p = pattern.trim().toLowerCase().endsWith(end.toLowerCase()) && end ? pattern.trim().slice(0, -end.length) : pattern.replace(/\.?\{ext\}$/i, "");
  const out = p.replace(/\{(\w+)\}/g, (_m, k: string) => ({ name: f.name, n: String(f.n).padStart(f.digits, "0"), date: f.date, title: f.title ?? f.name, day: f.day || f.date, from: f.from ?? "" })[k.toLowerCase()] ?? "");
  const clean = safeName(out.replace(/\s*[-_,]\s*(?=[-_,]|$)|^\s*[-_,]\s*/g, "").replace(/\(\s*\)/g, ""), 110);
  return (clean === "unnamed" ? safeName(f.name) : clean) + end;
}

/** The first free name: "a.pdf", "a (2).pdf", "a (3).pdf". Compared without case, as Mac and Windows do. */
export function free(path: string, taken: Set<string>): string {
  const end = extname(path), stem = end ? path.slice(0, -end.length) : path;
  let p = path;
  for (let i = 2; taken.has(p.toLowerCase()); i++) p = `${stem} (${i})${end}`;
  return p;
}
