// Which lines of a found piece of text hold the answer. The words of the question and of the answer are compared with each
// sentence, right here and in a moment: no model is asked. A line is only named when it clearly fits. If none does, or too
// many do, there is no answer to give and the whole piece stays marked.

export interface Span { from: number; to: number }
interface Unit extends Span { head: boolean; para: number }

const COMMON = new Set("the a an of in on at to for from with and or is are was were be been being do does did what which who whom whose when where why how can could should would will shall may might must it its this that these those my your our their his her i you we they he she me us them about there here have has had having if then than as by into over under so but also just only very any each every all some such more most other yes ok need needs want get gets got make makes made please file files page document documents text says say said state states stated according mention mentions mentioned person user".split(" "));
const NUMBERS: Record<string, string> = Object.fromEntries([..."two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(" ").map((w, i) => [w, String(i + 2)]), ..."thirty forty fifty sixty seventy eighty ninety".split(" ").map((w, i) => [w, String((i + 3) * 10)])]);
const ODD: Record<string, string> = { paid: "pay", gave: "give", given: "give", kept: "keep", took: "take", taken: "take", sent: "send", left: "leave", broke: "break", broken: "break", stolen: "steal", stole: "steal", told: "tell", written: "write", wrote: "write", ran: "run", lent: "lend", bought: "buy", sold: "sell" };

/** The words that carry the meaning, cut down so that "pays", "paid" and "paying" are one, and "three" is 3. */
export function terms(s: string): Set<string> {
  const out = new Set<string>();
  for (const m of s.normalize("NFKC").toLowerCase().replace(/['’](s|re|ll|ve|d|m)\b/g, "").replace(/n['’]t\b/g, "").matchAll(/\p{N}+(?:[.,:]\p{N}+)*(?!\p{L})|[\p{L}\p{N}]+/gu)) {
    const w = m[0];
    if (/^\p{N}/u.test(w) && !/\p{L}/u.test(w)) { out.add(w.replace(/[.,](?=\d{3}(?!\d))/g, "").replace(/([.,]\d*?)0+$/, "$1").replace(/[.,]$/, "")); continue; }
    if (NUMBERS[w]) { out.add(NUMBERS[w]); continue; }
    if (COMMON.has(w) || w.length < 2) continue;
    const base = ODD[w] ?? w, stem = base.replace(/(?:ies|y)$/, "i").replace(/(?:ing|ed|es|s|e)$/, "");
    out.add((stem.length > 2 ? stem : base).replace(/([^aeiou])\1$/, "$1").slice(0, 7));
  }
  return out;
}

/** The numbers among them. A year beside another number is only the date. */
const figures = (t: Set<string>) => { const all = [...t].filter((w) => /^\d/.test(w)), f = all.filter((w) => !/^(?:19|20)\d\d$/.test(w)); return f.length ? f : all; };

const MARKER = /^\s*(?:[-*•\u2013]|\d{1,3}[.)]|\(?[a-z]\))\s/, GAP = /\S(?: {3,}|\t)\S| \| /;
/** Does this line go on with the sentence of the line before? A PDF breaks its lines wherever the page ends. */
const goesOn = (a: string, b: string) => !/[.!?:;{}|]\s*$/.test(a) && !/^\s/.test(b) && !MARKER.test(b) && !GAP.test(a) && !GAP.test(b)
  && (/^\p{Ll}/u.test(b) || /(?:.{24}[,\-\u2013]|\s(?:the|of|to|a|an|and|or|in|on|at|for|with|by|from|your|my|our|his|her|their|is|are))\s*$/i.test(a) || (a.length > 24 && /\p{Ll}\s*$/u.test(a) && /^\p{N}+(?:[.,]\p{N}+)*\s+\p{Ll}/u.test(b)));

/** The sentences and lines of a text, as places in it. */
export function units(text: string): Unit[] {
  const lines: Span[] = [], paras: Span[] = [];
  for (let at = 0; at <= text.length;) { let end = text.indexOf("\n", at); if (end < 0) end = text.length; lines.push({ from: at, to: end }); at = end + 1; }
  const is = (l: Span) => text.slice(l.from, l.to);
  let open = false;
  for (const l of lines) {
    if (!is(l).trim() || /^\s*(?:```|\|?[\s:|-]+\|?\s*$)/.test(is(l))) { open = false; continue; }
    const last = paras.at(-1);
    // a clause with a number of its own, "3.2 The deposit", goes on until it ends
    const clause = last && /^\s*\d+(?:\.\d+)+\.?\s/.test(is(last)) && !/[.!?:;]\s*$/.test(is(last)) && !/^\s*\d+(?:\.\d+)*\.?\s+\p{Lu}/u.test(is(l));
    if (open && last && (clause || goesOn(text.slice(text.lastIndexOf("\n", last.to - 1) + 1, last.to), is(l)))) last.to = l.to; else paras.push({ ...l });
    open = true;
  }
  const short = (p: Span | undefined) => { if (!p) return false; const s = is(p).trim(), bare = s.replace(/^[\d.)\s]+/, ""); return /^#{1,6}\s/.test(s) || (s.length < 60 && !/[.!?:;,|]$/.test(s) && !GAP.test(s) && /^\p{Lu}/u.test(bare) && !/\p{N}/u.test(bare) && !s.includes("\n")); };
  const out: Unit[] = [];
  paras.forEach((p, i) => {
    const head = short(p) && (/^\s*#/.test(is(p)) || (!!paras[i + 1] && !short(paras[i + 1])));
    let from = p.from;
    const put = (to: number) => { let a = from, b = to; while (a < b && /\s/.test(text[a])) a++; while (b > a && /\s/.test(text[b - 1])) b--; if (b > a) out.push({ from: a, to: b, head, para: i }); from = to; };
    if (!head && !/ \| |^\s*\|/.test(is(p))) for (const m of is(p).matchAll(/[.!?]+["”’)\]*]*(?=\s+["“‘(*]*[\p{Lu}\p{N}])/gu)) {
      const to = p.from + m.index + m[0].length, own = text.slice(from, to).trim();
      // "5. Notice." is the name of what follows, "R. Example" and "No. 12" are one thing
      if (own.split(/\s+/).length <= 3 && own.length < 26 && !/\d\D*\s\d|\p{L}\s+\p{L}+\s+\p{L}/u.test(own)) continue;
      if (/(?:^|[\s(])(?:\p{L}|mr|mrs|ms|dr|st|no|nr|art|vs|approx|e\.g|i\.e)\.$/iu.test(own)) continue;
      put(to);
    }
    put(p.to);
  });
  return out;
}

const CITE = /\[(\d{1,3}(?:\s*,\s*\d{1,3})*)\]/g, numbers = (s: string) => [...s.matchAll(CITE)].flatMap((m) => m[1].split(",").map(Number));

/** The sentences of an answer that can come from source `n`. What it took from another source, by number, is left out. */
export function claims(answer: string, n?: number): string[] {
  const out: string[] = [];
  for (const block of answer.replace(/```[\s\S]*?(?:```|$)/g, "\n").split(/\n+/)) {
    const cited = numbers(block);
    if (n !== undefined && cited.length && !cited.includes(n)) continue;
    const plain = block.replace(CITE, "").replace(/[*_`#>|]+/g, " ").replace(/\s+([.,!?])/g, "$1").trim();
    for (const s of plain.split(/(?<=[.!?]["”’)]*)\s+(?=["“‘(]?[\p{Lu}\p{N}])/u)) if (/[\p{L}\p{N}]/u.test(s)) out.push(s.trim());
  }
  return out;
}

/** Only the sentences that carry the number of source `n` themselves. */
export function naming(answer: string, n: number): string[] {
  return answer.replace(/```[\s\S]*?(?:```|$)/g, "\n").split(/\n+/).flatMap((block) => block.replace(/([.!?])((?:\s*\[[\d\s,]+\])+)/g, "$2$1").split(/(?<=[.!?]["”’)]*)\s+(?=["“‘(]?[\p{Lu}\p{N}])/u))
    .filter((s) => numbers(s).includes(n)).map((s) => s.replace(CITE, "").replace(/[*_`#>|]+/g, " ").replace(/\s+([.,!?])/g, "$1").trim()).filter((s) => /[\p{L}\p{N}]/u.test(s));
}

const NOTHING = /\b(?:not|no|nothing|cannot|can't|don't|doesn't|isn't|aren't|couldn't)\b[^.!?]{0,60}\b(?:mention(?:ed|s)?|list(?:ed|s)?|specif\w+|find|found|provided?|information|details?|stated?|say|see)\b/i;

/** The lines of `text` that fit the question and the answer, or nothing when no line clearly does. `within` is the found
    piece when the text around it is known too, so that a sentence cut by the edge of a piece is still marked whole. */
export function fitting(text: string, question: string, answer: string, n?: number, within: Span = { from: 0, to: text.length }): Span[] {
  // a page the answer does not name can still be the right one, but then the first sentences have to say so
  const names = numbers(answer), said = claims(answer, n).slice(0, names.length && !names.includes(n!) ? 3 : 24), whole = closest(text, question, answer, said, within);
  if (whole.length || n === undefined) return whole;
  // An answer that tells a whole section fits too many of its lines, or no line well enough. Then each sentence that carries
  // this number looks for its own line. It says where it comes from, so it may be a little further from the words there.
  const each = naming(answer, n).map((s) => closest(text, question, s, [s], within, 0.55)), out: Span[] = [];
  // the first of them is the answer itself: when its line is not found, marking only the side points would mislead
  if (!each[0]?.length) return [];
  for (const s of each.flat().sort((a, b) => a.from - b.from)) { const l = out.at(-1); if (l && s.from <= l.to) l.to = Math.max(l.to, s.to); else out.push({ ...s }); }
  return out.length > 4 || out.reduce((k, s) => k + s.to - s.from, 0) > (within.to - within.from) * 0.6 ? [] : out;
}
function closest(text: string, question: string, answer: string, said: string[], within: Span, least = 0.81): Span[] {
  if (!said.length || NOTHING.test(said[0])) return [];
  const all = units(text).filter((u) => u.to > within.from && u.from < within.to), own = all.map((u) => terms(text.slice(u.from, u.to).replace(/^(?:\d+(?:\.\d+)+|\d+[.)])\s+/, ""))); // the number of a clause is not a number in it
  const df = new Map<string, number>();
  for (const t of own) for (const w of t) df.set(w, (df.get(w) ?? 0) + 1);
  // a word that stands in one line says much, one that stands in every line says nothing. A number says more than a word
  const weight = (w: string) => Math.log(1 + all.length / (df.get(w) ?? 1)) * (/\d/.test(w) ? 1.6 : 1);
  const sum = (s: Iterable<string>) => { let n = 0; for (const w of s) n += weight(w); return n; };
  const asked = terms(question), heads = new Map<number, Set<string>>();
  let head = new Set<string>();
  all.forEach((u, i) => { if (u.head) head = own[i]; heads.set(i, head); });
  const like = (i: number, t: Set<string>) => {
    let hit = 0, n = 0;
    const near = all[i - 1]?.para === all[i].para ? own[i - 1] : null;
    for (const w of t) if (own[i].has(w)) { hit += weight(w); n++; } else if (heads.get(i)!.has(w) || near?.has(w)) hit += weight(w) * 0.25;
    return { hit, n };
  };
  // a list in an answer often takes one sentence of the page apart, so two and three in a row are tried together too.
  // Later sentences of an answer often wander off, so they count for less
  const tries = [1, 2, 3].flatMap((many) => said.slice(many - 1).map((_, k) => {
    const t = terms(said.slice(k, k + many).filter((c) => !NOTHING.test(c)).join("\n"));
    if (t.size && t.size < 3) for (const w of asked) t.add(w);
    return { t, sum: sum(t), digits: figures(t), part: Math.max(0.6, 1 - k * 0.07) };
  }));
  const wq = sum(asked) || 1;
  const score = all.map((u, i) => {
    if (u.head || !own[i].size) return 0;
    const q = like(i, asked), wu = sum(own[i]);
    let best = 0;
    for (const c of tries) {
      const r = like(i, c.t);
      if (r.n < 2) continue; // one word in common is chance
      // an answer that says 7 did not get it from a line without a 7. And when another line does have the 7, this one is even less likely
      const right = c.digits.length ? c.digits.filter((w) => own[i].has(w)).length / c.digits.length : 1;
      const part = right || !c.digits.some((w) => df.has(w)) ? 0.6 + 0.4 * right : 0.4;
      best = Math.max(best, (r.hit / Math.sqrt(c.sum * wu)) * c.part * part);
    }
    // the answer has to say it: a line that only repeats the question is not the answer
    return best < 0.4 ? 0 : best + 0.6 * (q.hit / wq);
  });
  // "White marks on glasses." repeats the question. What stands behind it is the answer, or else it is only a title
  const echo = /\b(?:what|how|where|when|who|which|why)\b/i.test(question) ? all.map((_, i) => own[i].size > 0 && [...own[i]].every((w) => asked.has(w))) : [];
  const goes = (i: number) => all[i + 1]?.para === all[i].para;
  // a line whose numbers are nowhere in the answer is mostly the row of something else
  const spoken = terms(answer), odd = own.map((o) => { const f = figures(o); return f.length > 0 && !f.some((w) => spoken.has(w)); });
  score.forEach((_, i) => { if (echo[i] && !goes(i)) score[i] = 0; else if (odd[i]) score[i] *= 0.65; });
  const top = Math.max(0, ...score);
  if (top < least) return []; // rather the whole piece than a wrong line
  const best = score.indexOf(top);
  // the first sentence of the answer names a number: then the lines with that number are the ones, and no others beside them
  const first = figures(terms(said[0])).filter((w) => !asked.has(w)), has = own.map((o) => first.some((w) => o.has(w)));
  const take = all.map((_, i) => i === best || (score[i] >= Math.max(0.5, top * (has[i] ? 0.65 : 0.85)) && (has[i] || !has[best])));
  // the sentence after the best one belongs to it when it goes on with it, "E2 means this. Do that.", and not when it says
  // the same of something else
  if (goes(best) && (echo[best] || echo[best + 1] || (score[best + 1] >= Math.max(0.5, top * 0.72) && ![...own[best + 1]].some((w) => own[best].has(w))))) take[best + 1] = true;
  // where two points of a list are marked, the others that are nearly as close are not left out
  const point = all.map((u) => MARKER.test(text.slice(u.from, u.to))), run = (i: number, by: number): number => (point[i + by] ? +take[i + by] + run(i + by, by) : 0);
  const more = all.map((_, i) => point[i] && score[i] >= Math.max(0.5, top * 0.7) && run(i, -1) + run(i, 1) > 1);
  more.forEach((m, i) => { if (m) take[i] = true; });
  const picked = all.filter((_, i) => take[i]);
  const long = picked.reduce((n, u) => n + u.to - u.from, 0);
  if (picked.length > (take.every((t, i) => !t || point[i]) ? 6 : 3) || long > (within.to - within.from) * 0.6) return [];
  // neighbours become one mark
  const out: Span[] = [];
  for (const u of picked) { const l = out.at(-1); if (l && !text.slice(l.to, u.from).trim()) l.to = u.to; else out.push({ from: u.from, to: u.to }); }
  return out;
}

/** The pieces of a file put together again, one block for each page. Pieces overlap a little so that no sentence is cut in
    two; for reading, the double part is taken out. `hit` is the place of the piece that was found. */
export function joined<P extends { id: number; page: number; text: string }>(pieces: P[], found?: number): { page: number; text: string; hit?: Span }[] {
  const out: { page: number; text: string; hit?: Span }[] = [];
  let before = "";
  for (const p of pieces) {
    const last = out.at(-1), most = last?.page === p.page ? Math.min(240, before.length, p.text.length) : 0;
    let n = most;
    while (n > 12 && !before.endsWith(p.text.slice(0, n))) n--;
    if (last && n > 12) { const from = last.text.length - n; last.text += p.text.slice(n); if (p.id === found) last.hit = { from, to: last.text.length }; }
    else out.push({ page: p.page, text: p.text, ...(p.id === found ? { hit: { from: 0, to: p.text.length } } : {}) });
    before = p.text;
  }
  return out;
}

/** What to mark in a block: the lines that fit, or the whole piece. */
export function marks(text: string, hit: Span, from?: { question: string; answer: string; n: number }): Span[] {
  if (!from) return [hit];
  // a long file is one block: only the surroundings are looked at
  const a = Math.max(0, hit.from - 600), l = fitting(text.slice(a, hit.to + 600), from.question, from.answer, from.n, { from: hit.from - a, to: hit.to - a });
  return l.length ? l.map((s) => ({ from: s.from + a, to: s.to + a })) : [hit];
}
