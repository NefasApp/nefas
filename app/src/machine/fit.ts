// Which model fits this computer. Plain arithmetic, tested against many kinds of computers in tests/fit.test.ts.
import type { Machine } from "./look.ts";

export interface Sized { id: string; bytes: number; touchGB: number; rank: number; memoryGB: number }
export type Fit = "good" | "slow" | "too-big" | "no-room";

export interface Verdict { id: string; fit: Fit; needsGB: number; where: "graphics" | "processor" | "both"; why: string }

/** What a model takes while it works: its file, the memory of the conversation, and working space. */
export const needs = (m: Sized, roomTokens = 8192) => m.bytes / 1e9 + 0.7 + (roomTokens / 8192) * 0.35 + (m.bytes / 1e9) * 0.03;

/** How much memory a model may use without making the rest of the computer crawl. */
export function usable(c: Machine): number {
  if (c.graphics?.shared) return c.memoryGB * (c.memoryGB > 36 ? 0.75 : 2 / 3);
  return Math.max(1.5, c.memoryGB - Math.max(3, c.memoryGB * 0.25));
}

export function judge(c: Machine, m: Sized): Verdict {
  const n = needs(m);
  const base = { id: m.id, needsGB: Math.round(n * 10) / 10 };
  const card = c.graphics && !c.graphics.shared ? c.graphics.memoryGB - 0.8 : 0;
  if (card >= n) return room({ ...base, fit: "good", where: "graphics", why: `Fits on the ${c.graphics!.name}.` });
  if (usable(c) < n && (usable(c) + Math.max(0, card - 1)) * 0.85 < n) return { ...base, fit: "too-big", where: "processor", why: `Needs a computer with ${m.memoryGB} GB of memory.` };
  if (c.graphics?.shared) return room({ ...base, fit: m.touchGB > 12 ? "slow" : "good", where: "graphics", why: m.touchGB > 12 ? "Fits, but answers slowly here." : "Fits this computer." });
  // no graphics chip that helps: how much has to be read for every word decides the pace
  const helped = card >= 3;
  const limit = helped ? 6 : c.cores >= 6 ? 3.1 : c.cores >= 4 ? 2.8 : 1.5;
  const heavy = m.touchGB > limit || (!helped && m.bytes > 9e9);
  return room({ ...base, fit: heavy ? "slow" : "good", where: helped ? "both" : "processor", why: heavy ? "Fits, but answers slowly here." : "Fits this computer." });

  function room(v: Verdict): Verdict {
    return c.freeGB * 1e9 < m.bytes + 1.5e9 ? { ...v, fit: "no-room", why: `Needs ${Math.ceil((m.bytes + 1.5e9) / 1e9)} GB of free space on the disk.` } : v;
  }
}

/** The one to suggest: the best that is comfortable, else the smallest that works at all. */
export function suggest<T extends Sized>(c: Machine, list: T[]): { pick: T | null; verdicts: Verdict[] } {
  const verdicts = list.map((m) => judge(c, m));
  const of = (f: Fit) => list.filter((_, i) => verdicts[i].fit === f);
  const pick = of("good").sort((a, b) => b.rank - a.rank)[0] ?? of("slow").sort((a, b) => a.bytes - b.bytes)[0] ?? null;
  return { pick, verdicts };
}

/** How long a conversation the model may keep in mind, by memory left over. */
export function roomTokens(c: Machine, m: Sized): number {
  const pool = c.graphics && !c.graphics.shared && c.graphics.memoryGB - 0.8 >= needs(m) ? c.graphics.memoryGB - 0.8 : usable(c);
  const left = pool - needs(m, 0);
  return left > 6 ? 32768 : left > 2 ? 16384 : left > 0.5 ? 8192 : 4096;
}
