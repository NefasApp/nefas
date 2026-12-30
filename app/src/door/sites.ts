// Websites the person said yes to with Connect Nefas. Such a site may ask the model, and that is all: no chats, no files,
// no folders, no pictures, no settings. The browser itself says which site is asking, and a yes is good for that one address.
import { createHash, randomBytes } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";
import { allPrefs } from "../base/prefs.ts";
import { newId, row, rows, run, together } from "../base/store.ts";
import { Trouble } from "../base/trouble.ts";
import { allModels, hasEyes, isHere } from "../parts/shelf.ts";
import type { Call, Out } from "./desk.ts";
import { completions, type Events } from "./v1.ts";

export interface Site { id: string; origin: string; name: string; made: number; seen: number; asked: number }
const print = (s: string) => createHash("sha256").update(s).digest("hex");
const DAYS = 90 * 86400_000, HOME = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
/** One answer at a time for each site, and this many that wait. The person's own questions should not stand behind a hundred others. */
const WAITING = 3, LONGEST = 4096, LETTERS = 200_000, PICTURES = 4;
/** What a site may set. No model, no grammar and nothing that reaches deeper into the engine. */
const MAY = ["temperature", "top_p", "stop", "seed", "frequency_penalty", "presence_penalty", "stream", "stream_options", "reasoning_effort"];
export const SITE_BYTES = 16_000_000;

/** Only real addresses: https, or a page on this computer for people who build one. Never Nefas itself, a file, or a page without a name. */
export function originOf(x: unknown, port: number): string {
  let o = "";
  try { const u = new URL(String(x)); if (u.origin === x && (u.protocol === "https:" || HOME.test(u.origin))) o = u.origin; } catch { /* below */ }
  if (!o || o.length > 260 || [`http://localhost:${port}`, `http://127.0.0.1:${port}`].includes(o)) throw new Trouble("odd-site", "Nefas cannot connect to this page.", "A site needs an address that starts with https://", 403);
  return o;
}
const clean = (x: unknown) => (typeof x === "string" ? x.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "").replace(/\s+/g, " ").trim().slice(0, 60) : "");

export const sites = () => rows<Site>("SELECT id, origin, name, made, seen, asked FROM sites ORDER BY seen DESC");
export const knows = (origin: string) => row<Site>("SELECT id, origin, name, made, seen, asked FROM sites WHERE origin=?", origin) ?? null;

/** The yes. Only the window can bring it. Each browser gets a key of its own; what is kept here is only the print of it. */
export function letIn(origin: string, name: unknown): { key: string; site: Site } {
  const key = `s_${randomBytes(32).toString("base64url")}`, now = Date.now();
  return together(() => {
    run("INSERT INTO sites(id,origin,name,made,seen) VALUES(?,?,?,?,?) ON CONFLICT(origin) DO UPDATE SET name=excluded.name, seen=excluded.seen", newId(), origin, clean(name), now, now);
    const site = knows(origin)!;
    run("DELETE FROM site_keys WHERE seen < ?", now - DAYS);
    run("DELETE FROM site_keys WHERE site=? AND print NOT IN (SELECT print FROM site_keys WHERE site=? ORDER BY seen DESC LIMIT 9)", site.id, site.id);
    run("INSERT INTO site_keys(print,site,seen) VALUES(?,?,?)", print(key), site.id, now);
    return { key, site };
  });
}
const going = new Map<string, Set<AbortController>>();
/** Taken back: the keys end, and an answer that is being written for the site stops in the middle. */
export function sendAway(id: string): void {
  run("DELETE FROM sites WHERE id=?", id);
  for (const c of going.get(id) ?? []) c.abort();
}

const no = () => new Trouble("not-connected", "This site is not connected to Nefas.", "Press Connect Nefas again.", 401);
/** The site from its key AND from the address the browser reports. A key that was carried to another site opens nothing. */
export function siteFor(h: IncomingHttpHeaders, key: string): Site {
  if (!key.startsWith("s_") || !h.origin) throw no();
  const k = row<{ site: string; seen: number; origin: string }>("SELECT k.site, k.seen, s.origin FROM site_keys k JOIN sites s ON s.id=k.site WHERE k.print=?", print(key));
  if (!k || k.origin !== h.origin || k.seen < Date.now() - DAYS) throw no();
  if (k.seen < Date.now() - 3600_000) run("UPDATE site_keys SET seen=? WHERE print=?", Date.now(), print(key));
  return knows(k.origin)!;
}

/** What a connected site learns about this computer: the name of the model, and whether it can look at pictures. */
export async function stateFor(): Promise<{ ready: boolean; model: string; sees: boolean }> {
  const here = (await allModels()).filter(isHere), m = here.find((x) => x.id === allPrefs().model) ?? here[0];
  return { ready: !!m, model: m?.name ?? "", sees: !!m && hasEyes(m) };
}

export async function askFor(site: Site, c: Call): Promise<Out | Events> {
  const b = c.body, list = Array.isArray(b.messages) ? b.messages as { role?: unknown; content?: unknown }[] : [];
  if (!list.length || list.length > 400) throw new Trouble("missing", '"messages" is missing.', "Send a list with at least one message.");
  let letters = 0, pictures = 0;
  const messages = list.map((m) => {
    if (!m || !["system", "user", "assistant"].includes(m.role as string)) throw new Trouble("odd-message", "A message has a role Nefas does not know.", "Use system, user or assistant.");
    if (typeof m.content === "string") { letters += m.content.length; return { role: m.role, content: m.content }; }
    const parts = (Array.isArray(m.content) ? m.content : []).map((x: { type?: string; text?: unknown; image_url?: { url?: unknown } }) => {
      if (x?.type === "text" && typeof x.text === "string") { letters += x.text.length; return { type: "text", text: x.text }; }
      if (x?.type === "image_url" && typeof x.image_url?.url === "string" && /^data:image\/(png|jpeg|webp);base64,/.test(x.image_url.url)) { pictures++; return { type: "image_url", image_url: { url: x.image_url.url } }; }
      throw new Trouble("odd-message", "A message has a part Nefas does not know.", "Send text, or a picture as a data address.");
    });
    if (!parts.length) throw new Trouble("odd-message", "A message is empty.", "Send text.");
    return { role: m.role, content: parts };
  });
  if (letters > LETTERS || pictures > PICTURES) throw new Trouble("too-long", "That is too much for one question.", "Send less.", 413);
  const most = Number(b.max_tokens ?? b.max_completion_tokens), body: Record<string, unknown> = { ...Object.fromEntries(MAY.filter((k) => b[k] !== undefined).map((k) => [k, b[k]])), messages, max_tokens: Number.isFinite(most) && most >= 1 ? Math.min(LONGEST, Math.floor(most)) : 2048 };

  const mine = going.get(site.id) ?? new Set<AbortController>();
  if (mine.size > WAITING) throw new Trouble("busy", "This site asked a lot at once.", "Wait until an answer is finished.", 429);
  const ctl = new AbortController(), stop = () => ctl.abort();
  going.set(site.id, mine); mine.add(ctl);
  if (c.signal.aborted) ctl.abort(); else c.signal.addEventListener("abort", stop, { once: true });
  const over = () => { mine.delete(ctl); if (!mine.size) going.delete(site.id); c.signal.removeEventListener("abort", stop); };
  // the person took the yes back while the answer was written: the site hears that, and not that something broke
  const why = (e: unknown) => (ctl.signal.aborted && !c.signal.aborted ? no() : e);
  run("UPDATE sites SET asked=asked+1, seen=? WHERE id=?", Date.now(), site.id);
  try {
    const out = await completions({ ...c, body, signal: ctl.signal });
    if (body.stream !== true) { over(); return out; }
    const e = out as Events;
    return new (e.constructor as typeof Events)((async function* () { try { yield* e.from; if (ctl.signal.aborted) throw why(null); } catch (x) { throw why(x); } finally { over(); } })(), true);
  } catch (e) { over(); throw why(e); }
}
