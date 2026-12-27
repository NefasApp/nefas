// A small list of doors: method, path, what it does, and whether a paired phone may use it.
import { Trouble } from "../base/trouble.ts";

export interface Call { method: string; path: string; query: URLSearchParams; body: Record<string, unknown>; bytes: Buffer | null; signal: AbortSignal; from: "window" | "phone" | "code"; who?: string; v: Record<string, string> }
/** Plain data becomes JSON. `Raw` is a file or a picture. A generator is sent line by line while it is being made. */
export class Raw { data: Uint8Array; type: string; name?: string; constructor(data: Uint8Array, type: string, name?: string) { this.data = data; this.type = type; this.name = name; } }
export type Out = unknown | Raw | AsyncGenerator<unknown>;
interface Route { method: string; parts: string[]; phone: boolean; act: (c: Call) => Out | Promise<Out> }

const list: Route[] = [];
export function door(line: string, act: Route["act"], o: { phone?: boolean } = {}): void { const [method, path] = line.split(" "); list.push({ method, parts: path.split("/"), phone: !!o.phone, act }); }
export const doors = () => list.map((r) => ({ line: `${r.method} ${r.parts.join("/")}`, phone: r.phone }));

export async function go(c: Omit<Call, "v">): Promise<Out> {
  const parts = c.path.split("/");
  let other = false;
  for (const r of list) {
    if (r.parts.length !== parts.length) continue;
    const v: Record<string, string> = {};
    if (!r.parts.every((p, i) => (p.startsWith(":") ? !!(v[p.slice(1)] = safe(parts[i])) : p === parts[i]))) continue;
    if (r.method !== c.method) { other = true; continue; }
    if (c.from === "phone" && !r.phone) throw new Trouble("not-from-phone", "This can only be done on the computer itself.", "Do it there.", 403);
    return r.act({ ...c, v });
  }
  throw new Trouble("no-door", other ? "That address does not take this kind of question." : "There is nothing at that address.", "Reload the page.", other ? 405 : 404);
}
const safe = (s: string) => { try { return decodeURIComponent(s); } catch { return ""; } };

// ---- reading what came in, one field at a time: anything of the wrong kind counts as not given ----
export const text = (x: unknown, most = 20_000): string | undefined => { if (typeof x !== "string") return undefined; if (x.length > most) throw new Trouble("too-long", "That text is too long.", "Make it shorter."); return x; };
export const need = (x: unknown, what: string, most?: number): string => { const t = text(x, most)?.trim(); if (!t) throw new Trouble("missing", `${what} is missing.`, "Fill it in and try again."); return t; };
export const yesNo = (x: unknown): boolean | undefined => (typeof x === "boolean" ? x : undefined);
export const num = (x: unknown): number | undefined => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
export const strings = (x: unknown, most = 5000): string[] | undefined => (Array.isArray(x) ? x.filter((i): i is string => typeof i === "string").slice(0, most) : undefined);
export const orNull = (x: unknown): string | null | undefined => (x === null ? null : typeof x === "string" ? x : undefined);
export const given = <T extends object>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
