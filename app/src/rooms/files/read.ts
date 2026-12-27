// Turning a file into pages of plain text. Runs in its own small process (reader.ts), because these files come from
// strangers: a broken one can only stop that process.
import { readFile } from "node:fs/promises";
import { Zip } from "../../parts/unpack.ts";
import { Trouble } from "../../base/trouble.ts";
import type { Kind } from "./kinds.ts";
import { readable, unescapeHtml } from "../web-text.ts";

export interface Page { page: number; spot: string; text: string }
const MOST_TEXT = 12_000_000;
const MOST_PAGES = 3000;

const tidy = (s: string) => s.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ").replace(/[ \t\u00a0]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

export async function readPages(path: string, kind: Kind): Promise<Page[]> {
  const p = kind === "pdf" ? await pdf(path) : kind === "word" ? await word(path) : kind === "sheet" ? await sheet(path) : kind === "slides" ? await slides(path)
    : kind === "table" ? table(await text(path), path) : kind === "page" ? [{ page: 1, spot: "", text: readable(await text(path)).text }] : kind === "text" ? lines(await text(path)) : [];
  let n = 0;
  return p.map((x) => ({ ...x, text: tidy(x.text) })).filter((x) => x.text && (n += x.text.length) < MOST_TEXT);
}

async function text(path: string): Promise<string> {
  const b = await readFile(path);
  if (b[0] === 0xff && b[1] === 0xfe) return b.subarray(2).toString("utf16le");
  if (b[0] === 0xfe && b[1] === 0xff) return Buffer.from(b.subarray(2, 2 + ((b.length - 2) & ~1))).swap16().toString("utf16le");
  if (b.subarray(0, 4000).includes(0)) throw new Trouble("not-text", "This file is not text.", "");
  try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { /* older files, or one damaged letter in a long text */ }
  const u = b.toString("utf8");
  return u.match(/\ufffd/g)!.length > u.length / 2000 ? new TextDecoder("windows-1252").decode(b) : u;
}

function lines(t: string): Page[] {
  const l = t.split(/\r\n?|\n/), out: Page[] = [];
  for (let i = 0; i < l.length;) {
    let j = i, n = 0;
    while (j < l.length && (n < 3500 || j === i) && j - i < 90) n += l[j++].length + 1;
    out.push({ page: 1, spot: i === 0 && j >= l.length ? "" : `line ${i + 1}`, text: l.slice(i, j).join("\n") });
    i = j;
  }
  return out;
}

export function cells(t: string, sep = ","): string[][] {
  const out: string[][] = [];
  let r: string[] = [], c = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const x = t[i];
    if (q) { if (x === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += x; }
    else if (x === '"' && !c) q = true;
    else if (x === sep) { r.push(c); c = ""; }
    else if (x === "\n" || x === "\r") { if (x === "\r" && t[i + 1] === "\n") i++; r.push(c); c = ""; if (r.some(Boolean)) out.push(r); r = []; }
    else c += x;
  }
  r.push(c);
  if (r.some(Boolean)) out.push(r);
  return out;
}

/** Rows with their column names next to each value, so that a piece can be understood by itself. */
function rowsAsText(rows: string[][], page: number, where: string): Page[] {
  if (!rows.length) return [];
  const head = rows[0].map((h, i) => h.trim() || `column ${i + 1}`), out: Page[] = [];
  const named = rows.length > 1 && rows[0].filter((x) => x && !/^[\d.,%$€£ -]+$/.test(x)).length >= Math.max(1, rows[0].filter(Boolean).length / 2);
  const body = named ? rows.slice(1) : rows;
  for (let i = 0; i < body.length; i += 12) {
    const part = body.slice(i, i + 12);
    const a = i + (named ? 2 : 1);
    out.push({ page, spot: `${where ? `${where}, ` : ""}rows ${a} to ${a + part.length - 1}`, text: part.map((r) => r.map((v, k) => (v.trim() ? (named ? `${head[k] ?? `column ${k + 1}`}: ${v.trim()}` : v.trim()) : "")).filter(Boolean).join(" | ")).join("\n") });
    if (out.length > 20_000) break;
  }
  return out;
}

function table(t: string, path: string): Page[] {
  const first = t.slice(0, 4000);
  const n = (s: string) => first.split(s).length;
  const sep = /\.tsv$/i.test(path) ? "\t" : n(";") > n(",") ? ";" : n("\t") > n(",") ? "\t" : ",";
  return rowsAsText(cells(t, sep), 1, "");
}

const xml = (b: Buffer | null) => b?.toString("utf8") ?? "";

async function word(path: string): Promise<Page[]> {
  const z = await Zip.open(path);
  try {
    const d = xml(await z.read("word/document.xml", 80_000_000));
    if (!d) throw new Trouble("odd-file", "This does not look like a Word file.", "Save it again as docx.");
    const out: Page[] = [];
    let page = 1, held = "";
    const flush = () => { if (held.trim()) out.push({ page, spot: "", text: held }); held = ""; };
    const marked = /lastRenderedPageBreak/.test(d);
    for (const m of d.matchAll(/<w:lastRenderedPageBreak\/>|<w:br\b[^>]*w:type="page"[^>]*\/>|<w:t\b[^>]*>([^<]*)<\/w:t>|<w:tab\/>|<w:br\b[^>]*\/>|<\/w:p>|<\/w:tc>/g)) {
      const s = m[0];
      if (s.startsWith("<w:lastRendered")) { flush(); page++; }
      else if (s.includes('type="page"')) { if (!marked) { flush(); page++; } }
      else if (s.startsWith("<w:t>") || s.startsWith("<w:t ")) held += unescapeHtml(m[1]);
      else if (s === "<w:tab/>") held += " ";
      else if (s === "</w:tc>") held += " | ";
      else held += "\n";
    }
    flush();
    return out;
  } finally { await z.close(); }
}

const inOrder = (z: Zip, re: RegExp) => [...z.entries.keys()].map((n) => ({ n, i: Number(n.match(re)?.[1]) })).filter((x) => x.i > 0).sort((a, b) => a.i - b.i);

async function slides(path: string): Promise<Page[]> {
  const z = await Zip.open(path);
  try {
    const out: Page[] = [];
    for (const { n, i } of inOrder(z, /^ppt\/slides\/slide(\d+)\.xml$/)) {
      const t = [...xml(await z.read(n)).matchAll(/<a:t>([^<]*)<\/a:t>|<\/a:p>/g)].map((m) => (m[1] === undefined ? "\n" : unescapeHtml(m[1]))).join("");
      out.push({ page: i, spot: `slide ${i}`, text: t });
    }
    return out;
  } finally { await z.close(); }
}

const column = (ref: string) => [...ref.replace(/\d+$/, "")].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

async function sheet(path: string): Promise<Page[]> {
  const z = await Zip.open(path);
  try {
    const said = (s: string) => [...s.matchAll(/<t\b[^>]*>([^<]*)<\/t>/g)].map((m) => unescapeHtml(m[1])).join("");
    const shared = [...xml(await z.read("xl/sharedStrings.xml", 80_000_000)).replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => said(m[1] ?? ""));
    const styles = xml(await z.read("xl/styles.xml"));
    const own = new Map([...styles.matchAll(/<numFmt\b[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g)].map((m) => [Number(m[1]), m[2]]));
    const isDate = [...(styles.match(/<cellXfs\b[\s\S]*?<\/cellXfs>/)?.[0] ?? "").matchAll(/<xf\b[^>]*numFmtId="(\d+)"/g)].map((m) => { const n = Number(m[1]); return (n >= 14 && n <= 22) || /[ymd]/i.test((own.get(n) ?? "").replace(/"[^"]*"|\[[^\]]*\]/g, "")); });
    const names = [...xml(await z.read("xl/workbook.xml")).matchAll(/<sheet\b[^>]*name="([^"]*)"[^>]*r:id="([^"]*)"/g)].map((m) => [m[2], unescapeHtml(m[1])] as const);
    const rel = new Map([...xml(await z.read("xl/_rels/workbook.xml.rels")).matchAll(/<Relationship\b[^>]*>/g)].map((m) => [m[0].match(/Id="([^"]*)"/)?.[1] ?? "", (m[0].match(/Target="([^"]*)"/)?.[1] ?? "").replace(/^\/?(xl\/)?/, "xl/")]));
    const out: Page[] = [];
    let k = 0;
    for (const [id, name] of names) {
      k++;
      const x = xml(await z.read(rel.get(id) ?? "", 120_000_000));
      const rows: string[][] = [];
      for (const r of x.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
        const v: string[] = [];
        for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const at = column(c[1].match(/r="([A-Z]+\d+)"/)?.[1] ?? "A1"), kind = c[1].match(/\bt="(\w+)"/)?.[1], raw = c[2]?.match(/<v>([^<]*)<\/v>/)?.[1];
          if (at < 0 || at > 500) continue;
          let s = kind === "s" ? shared[Number(raw)] ?? "" : kind === "inlineStr" ? said(c[2] ?? "") : kind === "b" ? (raw === "1" ? "yes" : "no") : unescapeHtml(raw ?? "");
          if (!kind && s && isDate[Number(c[1].match(/\bs="(\d+)"/)?.[1])] && Number(s) > 1) s = new Date(Math.round((Number(s) - 25569) * 86400_000)).toISOString().slice(0, Number(s) % 1 ? 16 : 10).replace("T", " ");
          v[at] = s;
        }
        if (v.some(Boolean)) rows.push(Array.from(v, (c) => c ?? ""));
        if (rows.length > 100_000) break;
      }
      out.push(...rowsAsText(rows, k, `sheet ${name}`));
    }
    return out;
  } finally { await z.close(); }
}

async function pdf(path: string): Promise<Page[]> {
  const lib = await import("pdfjs-dist/legacy/build/pdf.mjs");
  (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker ??= await import("pdfjs-dist/legacy/build/pdf.worker.mjs" as string);
  const job = lib.getDocument({ data: new Uint8Array(await readFile(path)), isEvalSupported: false, useSystemFonts: false, disableFontFace: true, verbosity: 0, stopAtErrors: false } as Parameters<typeof lib.getDocument>[0]);
  const doc = await job.promise.catch((e: Error) => {
    throw e.name === "PasswordException" ? new Trouble("has-password", "This PDF has a password on it.", "Save a copy without the password.") : new Trouble("broken-file", "This PDF is damaged and cannot be read.", "Open it in its own program and save it again.");
  });
  const out: Page[] = [];
  for (let i = 1; i <= Math.min(doc.numPages, MOST_PAGES); i++) {
    const page = await doc.getPage(i);
    const c = await page.getTextContent();
    let t = "", y: number | null = null, end = 0;
    for (const it of c.items as { str?: string; hasEOL?: boolean; transform?: number[]; width?: number; height?: number }[]) {
      if (it.str === undefined) continue;
      const ny = it.transform?.[5] ?? 0, nx = it.transform?.[4] ?? 0, h = it.height || 10;
      if (y !== null && it.str) {
        if (Math.abs(ny - y) > h * 0.5) t += (Math.abs(ny - y) > h * 1.9 ? "\n\n" : "\n");
        else if (nx - end > h * 0.2 && !t.endsWith(" ") && !it.str.startsWith(" ")) t += " ";
      }
      t += it.str;
      if (it.str) { y = ny; end = nx + (it.width ?? 0); }
    }
    out.push({ page: i, spot: "", text: t.replace(/(\p{Ll})-\n(\p{Ll})/gu, "$1$2").replace(/\n+(?=\n\n)/g, "") });
    page.cleanup();
  }
  await job.destroy();
  return out;
}
