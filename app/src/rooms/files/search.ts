// Finding the right pages for a question: by words and by meaning, the two lists woven together.
import { basename } from "node:path";
import { rows } from "../../base/store.ts";
import type { Source } from "../chats.ts";
import { words } from "../chats.ts";
import { finderHere, meanings } from "../../brain/meaning.ts";
import { papers, readShelf, shelf, vectors } from "./shelves.ts";

interface Piece { id: number; paper: number; path: string; page: number; spot: string; text: string; kind: string }

const COMMON = new Set("the a an of in on at to for from with and or is are was were be been do does did what which who whom when where why how can could should would will shall may might must it its this that these those my your our their his her i you we they he she me us them about there have has had not no yes if then than as by into over under file files folder document documents tell show give find look please".split(" "));

export async function searchShelf(id: string, question: string, earlier?: string, signal?: AbortSignal, most = 6): Promise<Source[]> {
  await readShelf(id).catch(() => {});
  const s = shelf(id), list = papers(id);
  const q = question.length < 60 && earlier ? `${earlier.slice(0, 300)}\n${question}` : question;
  const score = new Map<number, number>();
  const add = (pid: number, rank: number, weight: number) => score.set(pid, (score.get(pid) ?? 0) + weight / (20 + rank));

  const w = [...new Set(words(q).map((x) => x.toLowerCase()).filter((x) => x.length > 1 && !COMMON.has(x)))];
  const byWords = w.length ? rows<{ id: number; s: number }>(`SELECT p.id, f.rank AS s FROM pieces_find f JOIN pieces p ON p.id=f.rowid JOIN papers a ON a.id=p.paper WHERE pieces_find MATCH ? AND a.shelf=? ORDER BY f.rank LIMIT 30`, w.map((x) => (x.length > 4 ? `"${x}"*` : `"${x}"`)).join(" OR "), id) : [];
  // a rare word that stands in one piece only (a name, a number) must win from pieces that are merely about the same thing
  byWords.forEach((r, i) => add(r.id, i, 1 + (r.s / byWords[0].s) ** 2));

  if (finderHere()) {
    const [v] = await meanings([q.slice(0, 1200)], signal);
    const { ids, m, n } = vectors(id);
    const top: { id: number; c: number }[] = [];
    for (let i = 0; i < ids.length; i++) { let c = 0; for (let k = 0, o = i * n; k < n; k++) c += m[o + k] * v[k]; if (c > 0.35) top.push({ id: ids[i], c }); }
    top.sort((a, b) => b.c - a.c);
    top.slice(0, 30).forEach((t, i) => add(t.id, i, 1.2));
  }

  // a file named in the question goes first, from its beginning
  const ql = question.toLowerCase();
  const named = list.filter((p) => { const b = basename(p.path).toLowerCase(); return ql.includes(b) || (b.replace(/\.[a-z0-9]+$/, "").length > 4 && ql.includes(b.replace(/\.[a-z0-9]+$/, ""))); });
  for (const p of named.slice(0, 3)) rows<{ id: number }>("SELECT id FROM pieces WHERE paper=? ORDER BY id LIMIT 6", p.id).forEach((r, i) => add(r.id, i, 2));

  const best = [...score].sort((a, b) => b[1] - a[1]).slice(0, most * 3).map(([pid]) => pid);
  const found = best.length ? new Map(rows<Piece>(`SELECT p.id, p.paper, a.path, p.page, p.spot, p.text, a.kind FROM pieces p JOIN papers a ON a.id=p.paper WHERE p.id IN (${best.map(() => "?").join(",")})`, ...best).map((p) => [p.id, p])) : new Map<number, Piece>();
  const out: Source[] = [], each = new Map<number, number>();
  for (const pid of best) {
    const p = found.get(pid);
    if (!p || (each.get(p.paper) ?? 0) >= Math.max(2, Math.ceil(most * 0.6)) && !named.some((n) => n.id === p.paper)) continue;
    each.set(p.paper, (each.get(p.paper) ?? 0) + 1);
    out.push({ n: out.length + 1, kind: "file", title: p.path.replaceAll("\\", "/"), where: p.spot, page: ["pdf", "word"].includes(p.kind) ? p.page : undefined, piece: p.id, paper: p.paper, text: p.spot && p.spot !== "picture" ? `(${p.spot})\n${p.text}` : p.text });
    if (out.length >= most) break;
  }
  // questions about the folder itself: what is in here, how many, which ones
  if (list.length && (/\b(what|which|how many|list)\b.*\b(files?|documents?|in (here|this|the) ?(folder)?|folder)\b/i.test(question) || !out.length)) {
    const names = list.slice(0, 120).map((p) => `${p.path}${p.pages > 1 && p.kind === "pdf" ? ` (${p.pages} pages)` : ""}${p.state === "ready" ? "" : " (no text read)"}`).join("\n");
    out.unshift({ n: 0, kind: "file", title: `The list of files in ${s.name}`, where: "", text: `${list.length} files:\n${names}${list.length > 120 ? `\n… and ${list.length - 120} more` : ""}` });
    out.forEach((x, i) => { x.n = i + 1; });
  }
  return out;
}
