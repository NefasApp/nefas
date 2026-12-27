// How the window reaches the house: straight on this computer, or through the line when it runs on a phone.
export interface Reply { status: number; type: string; body: AsyncGenerator<Uint8Array> }
export interface Carrier { far: boolean; call(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Reply> }

export class Trouble extends Error {
  code: string; what: string; next: string; status: number;
  constructor(code: string, what: string, next = "", status = 0) { super(what); this.code = code; this.what = what; this.next = next; this.status = status; }
}
export const plain = (e: unknown): Trouble => (e instanceof Trouble ? e : new Trouble("line", "Nefas does not answer.", "Is it still running? Type npx nefas in the terminal."));

const KEEP = "nefas-window";
let token = "";
try { token = localStorage.getItem(KEEP) ?? ""; } catch { /* this browser keeps nothing: the window works until it is closed */ }

export function keepTicket(t: string): void { token = t; try { localStorage.setItem(KEEP, t); } catch { /* see above */ } }

async function* chunks(r: Response): AsyncGenerator<Uint8Array> {
  if (!r.body) return;
  const reader = r.body.getReader();
  try { for (;;) { const { done, value } = await reader.read(); if (done) return; yield value; } } finally { reader.cancel().catch(() => {}); }
}

export const near: Carrier = {
  far: false,
  async call(method, path, body, signal) {
    const raw = body instanceof Blob || body instanceof Uint8Array;
    const r = await fetch(`/door${path}`, { method, signal, headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": raw ? (body instanceof Blob ? body.type : "application/octet-stream") : "application/json" }) }, body: body === undefined ? undefined : raw ? (body as BodyInit) : JSON.stringify(body) });
    return { status: r.status, type: r.headers.get("content-type") ?? "", body: chunks(r) };
  },
};

/** The address that the command opens carries a code that works once. It is taken out of the address bar at once. */
export async function comeIn(): Promise<boolean> {
  const code = new URLSearchParams(location.hash.slice(1)).get("in");
  if (code) {
    history.replaceState(null, "", location.pathname);
    const r = await fetch("/door/enter", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
    if (r.ok) keepTicket((await r.json()).token);
  }
  return !!token;
}

let carrier: Carrier = near;
export const carryWith = (c: Carrier) => { carrier = c; };
export const isFar = () => carrier.far;

async function whole(b: AsyncGenerator<Uint8Array>): Promise<Uint8Array<ArrayBuffer>> {
  const parts: Uint8Array[] = []; let n = 0;
  for await (const p of b) { parts.push(p); n += p.length; }
  const out = new Uint8Array(n); let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
const words = (b: Uint8Array) => new TextDecoder().decode(b);

async function reach(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Reply> {
  const r = await carrier.call(method, path, body, signal);
  if (r.status < 400) return r;
  let t: Partial<Trouble> = {};
  try { t = JSON.parse(words(await whole(r.body))); } catch { /* not our words */ }
  throw new Trouble(t.code ?? "odd", t.what ?? "Something went wrong.", t.next ?? "Try again.", r.status);
}
export async function call<T = { ok: true }>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> { return JSON.parse(words(await whole((await reach(method, path, body, signal)).body))) as T; }
export const get = <T>(path: string, signal?: AbortSignal) => call<T>("GET", path, undefined, signal);
export const post = <T = { ok: true }>(path: string, body: unknown = {}, signal?: AbortSignal) => call<T>("POST", path, body, signal);
export const patch = <T = { ok: true }>(path: string, body: unknown) => call<T>("PATCH", path, body);
export const drop = (path: string) => call("DELETE", path);
export async function data(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Blob> { const r = await reach(method, path, body, signal); return new Blob([await whole(r.body)], { type: r.type }); }
export async function* beats<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): AsyncGenerator<T> {
  const r = await reach(method, path, body, signal), d = new TextDecoder();
  let rest = "";
  for await (const c of r.body) {
    rest += d.decode(c, { stream: true });
    for (let i = rest.indexOf("\n"); i >= 0; i = rest.indexOf("\n")) { const l = rest.slice(0, i); rest = rest.slice(i + 1); if (l) yield JSON.parse(l) as T; }
  }
}

/** Pictures come through the same door as everything else, so they are fetched and shown from memory. */
const held = new Map<string, Promise<string>>();
export function shown(path: string): Promise<string> {
  let p = held.get(path);
  if (!p) { p = data("GET", path).then((b) => URL.createObjectURL(b)); p.catch(() => held.delete(path)); held.set(path, p); if (held.size > 300) { const [k, v] = held.entries().next().value!; held.delete(k); v.then((u) => URL.revokeObjectURL(u)).catch(() => {}); } }
  return p;
}
export const forgetShown = (start: string) => { for (const [k, v] of held) if (k.startsWith(start)) { held.delete(k); v.then((u) => setTimeout(() => URL.revokeObjectURL(u), 5000)).catch(() => {}); } };

export function saveAs(b: Blob, name: string): void {
  const a = document.createElement("a"), u = URL.createObjectURL(b);
  a.href = u; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(u), 10_000);
}
