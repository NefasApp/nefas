// Who may come in. The server listens on this computer only, but every website open in a browser on this computer can try
// to talk to it too. So a caller has to pass all of these: the right Host, no foreign Origin, and a token.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { chmod, readFile, writeFile } from "node:fs/promises";
import type { IncomingHttpHeaders } from "node:http";
import { places, makePlaces } from "../base/places.ts";
import { row, run } from "../base/store.ts";
import { Trouble } from "../base/trouble.ts";

const print = (s: string) => createHash("sha256").update(s).digest("hex");
export const same = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
export const bearer = (h: IncomingHttpHeaders) => h.authorization?.match(/^Bearer ([\w.-]{10,200})$/i)?.[1] ?? "";

/** A website can point its own name at 127.0.0.1. Its name then stands in Host, and it stops here. */
export function rightHost(h: IncomingHttpHeaders, port: number): string[] {
  const mine = [`localhost:${port}`, `127.0.0.1:${port}`];
  if (!h.host || !mine.includes(h.host.toLowerCase())) throw new Trouble("wrong-host", "Nefas only answers at its own local address.", `Open http://localhost:${port}`, 403);
  return mine;
}
export function rightPlace(h: IncomingHttpHeaders, port: number): void {
  const mine = rightHost(h, port);
  if (h.origin !== undefined && !mine.some((m) => h.origin === `http://${m}`)) throw new Trouble("wrong-origin", "Another website asked for this, so Nefas said no.", "", 403);
  const site = h["sec-fetch-site"];
  if (site !== undefined && site !== "same-origin" && site !== "none") throw new Trouble("wrong-origin", "Another website asked for this, so Nefas said no.", "", 403);
}

// ---- the window ----
const codes = new Map<string, number>();
/** Works once, for two minutes. It travels behind the # of the address, which is never sent and never logged. */
export function newCode(): string { const c = randomBytes(24).toString("base64url"), t = Date.now(); for (const [k, v] of codes) if (v < t) codes.delete(k); codes.set(print(c), t + 120_000); return c; }
export function enter(code: string): string {
  const p = print(code), until = codes.get(p);
  codes.delete(p);
  if (!until || until < Date.now()) throw new Trouble("old-code", "This address was used already.", 'Type "npx nefas" in the terminal again. It opens a fresh one.', 403);
  run("DELETE FROM windows WHERE seen < ?", Date.now() - 90 * 86400_000);
  return ticket();
}
function ticket(): string { const t = `w_${randomBytes(32).toString("base64url")}`, now = Date.now(); run("INSERT INTO windows(print,made,seen) VALUES(?,?,?)", print(t), now, now); return t; }
/** Every ticket ends, and the window that asked gets a fresh one. */
export function onlyThisWindow(): string { run("DELETE FROM windows"); return ticket(); }
export function isWindow(token: string): boolean {
  if (!token.startsWith("w_")) return false;
  const p = print(token), r = row<{ seen: number }>("SELECT seen FROM windows WHERE print=?", p), now = Date.now();
  if (!r || r.seen < now - 90 * 86400_000) return false;
  if (r.seen < now - 3600_000) run("UPDATE windows SET seen=? WHERE print=?", now, p);
  return true;
}

// ---- code of your own ----
export async function readToken(): Promise<string> {
  const t = (await readFile(places.token, "utf8").catch(() => "")).trim();
  return /^n_[\w-]{40,}$/.test(t) ? t : newToken();
}
export async function newToken(): Promise<string> { makePlaces(); const t = `n_${randomBytes(32).toString("base64url")}`; await writeFile(places.token, `${t}\n`, { mode: 0o600 }); await chmod(places.token, 0o600).catch(() => {}); return t; }
export const isCode = async (token: string) => token.startsWith("n_") && same(token, await readToken());
