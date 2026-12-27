// The computer's side of the phone connection: waiting in its room at the relay, pairing, and answering paired phones.
import type { WebSocket } from "ws";
import { askRelay, phoneLine } from "../base/outside.ts";
import { pref, quiet, setPref, setQuiet } from "../base/prefs.ts";
import { newId, row, rows, run } from "../base/store.ts";
import { tell } from "../base/events.ts";
import { Trouble } from "../base/trouble.ts";
import { Handshake, newPair, randomBytes, sha256, shortNumber, toBytes, toText, utf8ToBytes, type Pair } from "./wire/noise.ts";
import { Answerer, parse, type Answered, type Question } from "./wire/tunnel.ts";

export interface PhoneRow { id: string; name: string; their_key: string; pair_secret: string; made: number; seen: number | null }
interface Line { c: number; shake: Handshake; answerer: Answerer | null; phone: PhoneRow | null; asking: boolean }
interface Pairing { secret: Uint8Array; until: number; link: string; state: "waiting" | "check"; number?: string; name?: string; line?: Line; next?: Uint8Array; key?: string }

const MINUTES = 60_000;
let ws: WebSocket | null = null, state: "off" | "connecting" | "ready" | "no-pass" | "offline" = "off", what = "", rule: { mint: string; amount: string } | null | undefined;
let tries = 0, again: NodeJS.Timeout | null = null, quietSince = 0, watch: NodeJS.Timeout | null = null, pairing: Pairing | null = null;
let answer: (q: Question, phone: PhoneRow) => Promise<Answered> = async () => ({ status: 503, type: "application/json", body: utf8ToBytes("{}") });
const lines = new Map<number, Line>();
export const answerWith = (f: typeof answer) => { answer = f; };

function house(): { pair: Pair; room: string; id: string } {
  let k = quiet("house-key"), r = quiet("room-secret");
  if (!k) { k = toText(randomBytes(32)); setQuiet("house-key", k); }
  if (!r) { r = toText(randomBytes(32)); setQuiet("room-secret", r); }
  return { pair: newPair(toBytes(k)), room: r, id: Buffer.from(sha256(utf8ToBytes(`nefas room ${r}`))).toString("hex").slice(0, 32) };
}

export const phones = () => rows<PhoneRow>("SELECT * FROM phones ORDER BY made");
export function phoneState() {
  const here = new Set([...lines.values()].filter((l) => l.phone && l.answerer).map((l) => l.phone!.id));
  const p = pairing && pairing.until > Date.now() ? pairing : (pairing = null);
  return { on: pref("phone"), state, what, holder: rule ?? null, room: pref("phone") ? house().id : null, phones: phones().map(({ id, name, made, seen }) => ({ id, name, made, seen, here: here.has(id) })), pairing: p ? { state: p.state, link: p.link, until: p.until, number: p.number ?? null, name: p.name ?? null } : null };
}
const show = () => tell("phone");

export function phoneOn(): void { setPref("phone", true); tries = 0; connect(); }
export function phoneOff(): void { setPref("phone", false); pairing = null; hangUp(); state = "off"; what = ""; show(); }
export function phoneStart(): void { if (pref("phone")) connect(); }
export function phoneStop(): void { hangUp(); state = "off"; }

function hangUp(): void {
  if (again) clearTimeout(again); again = null;
  if (watch) clearInterval(watch); watch = null;
  const w = ws; ws = null;
  w?.terminate();
  for (const l of lines.values()) l.answerer?.end();
  lines.clear();
}

function connect(): void {
  hangUp();
  let w: WebSocket;
  try { w = phoneLine(); } catch (e) { state = "offline"; what = (e as Trouble).what ?? ""; show(); return; }
  ws = w;
  state = "connecting"; show();
  const alive = () => { quietSince = Date.now(); };
  alive();
  w.on("ping", alive);
  w.on("open", () => w.send(JSON.stringify({ t: "home", secret: house().room, pass: quiet("pass") ?? undefined })));
  w.on("message", (d, binary) => { if (ws !== w) return; alive(); if (binary) bytes(d as Buffer); else { try { word(JSON.parse(String(d))); } catch { /* not for us */ } } });
  w.on("error", () => {});
  w.on("close", (code) => {
    if (ws !== w) return;
    hangUp();
    if (code === 4000 && state === "offline") { show(); return; } // another copy of this house is there: do not fight over the room
    state = "offline"; what = "The relay cannot be reached. Nefas keeps trying."; show();
    again = setTimeout(connect, Math.min(60_000, 1000 * 2 ** tries++) * (0.7 + Math.random() * 0.6));
    again.unref();
  });
  // a laptop that slept has a dead line that looks alive: the relay says something every 25 seconds
  watch = setInterval(() => { if (Date.now() - quietSince > 70_000) w.terminate(); }, 10_000);
  watch.unref();
}

function word(m: Record<string, unknown>): void {
  if (m.t === "welcome") {
    tries = 0; rule = (m.holder as typeof rule) ?? null;
    if (typeof m.pass === "string") setQuiet("pass", m.pass);
    state = m.open ? "ready" : "no-pass"; what = m.open ? "" : String((m.why as { what?: string })?.what ?? "");
    show();
  } else if (m.t === "pass") { setQuiet("pass", String(m.pass)); state = "ready"; what = ""; show(); }
  else if (m.t === "closed") { state = "no-pass"; what = String(m.what ?? ""); show(); }
  else if (m.t === "no") { state = "offline"; what = String(m.what ?? ""); show(); }
  else if (m.t === "in") lines.set(Number(m.c), { c: Number(m.c), shake: new Handshake({ first: false, self: house().pair }), answerer: null, phone: null, asking: false });
  else if (m.t === "out") { const l = lines.get(Number(m.c)); l?.answerer?.end(); lines.delete(Number(m.c)); if (pairing?.line === l && pairing?.state === "check") { pairing = null; } show(); }
}

const send = (c: number, b: Uint8Array): Promise<void> => new Promise((ok) => { const h = Buffer.alloc(4 + b.length); h.writeUInt32BE(c); h.set(b, 4); if (!ws || ws.readyState !== ws.OPEN) return ok(); ws.send(h, () => ok()); });
function cut(l: Line): void { l.answerer?.end(); lines.delete(l.c); if (ws?.readyState === ws?.OPEN) ws?.send(JSON.stringify({ t: "out", c: l.c })); }

function bytes(b: Buffer): void {
  const l = lines.get(b.readUInt32BE(0));
  if (!l) return;
  const m = new Uint8Array(b.subarray(4));
  try {
    if (l.answerer) return l.answerer.take(m);
    if (!l.asking) { l.shake.read(m); l.asking = true; void send(l.c, l.shake.write()); return; }
    let phone: PhoneRow | undefined, fresh = false;
    const hello = parse<{ name?: string; pair?: boolean }>(l.shake.read(m, (them) => {
      phone = row<PhoneRow>("SELECT * FROM phones WHERE their_key=?", toText(them));
      if (phone) return toBytes(phone.pair_secret);
      if (pairing?.state === "waiting" && pairing.until > Date.now()) { fresh = true; return pairing.secret; }
      return null;
    }));
    const { out, into, next } = l.shake.split();
    const a = new Answerer((x) => send(l.c, x), out, into, (q) => (l.phone ? answer(q, l.phone) : Promise.resolve({ status: 403, type: "application/json", body: utf8ToBytes('{"code":"not-paired","what":"Say yes on the computer first.","next":""}') })));
    l.answerer = a;
    if (phone) { l.phone = phone; run("UPDATE phones SET seen=? WHERE id=?", Date.now(), phone.id); a.word({ t: "ready" }); show(); return; }
    if (!fresh || !pairing) return cut(l);
    // the link has done its work: it opens nothing a second time
    Object.assign(pairing, { state: "check", number: shortNumber(l.shake.print), name: String(hello.name ?? "Phone").replace(/[^\p{L}\p{N} .'-]/gu, "").slice(0, 40) || "Phone", line: l, next, key: toText(l.shake.them!), until: Date.now() + 5 * MINUTES });
    a.word({ t: "check" });
    show();
  } catch { cut(l); }
}

/** A link that works once and for ten minutes. The secret stands behind the # sign, which browsers never send to a website. */
export function startPairing(site?: string): { link: string; until: number } {
  if (state !== "ready") throw new Trouble("not-ready", what || "The phone connection is not ready yet.", state === "no-pass" ? "Connect your wallet first." : "Wait a moment and try again.", 409);
  if (phones().length >= 20) throw new Trouble("many", "Twenty phones are paired already.", "Remove one you do not use.");
  if (pairing?.line) cut(pairing.line);
  const h = house(), secret = randomBytes(32), base = site ?? pref("relay").replace(/^ws/, "http").replace(/\/relay\/?$/, "");
  pairing = { secret, until: Date.now() + 10 * MINUTES, state: "waiting", link: `${base}/phone#r=${h.id}&k=${toText(h.pair.open)}&s=${toText(secret)}` };
  show();
  return { link: pairing.link, until: pairing.until };
}

/** The person compared the two numbers. */
export function answerPairing(same: boolean): void {
  const p = pairing;
  if (!p || p.state !== "check" || !p.line || p.until < Date.now()) throw new Trouble("no-pairing", "There is no phone waiting.", "Show a new code and scan it.", 409);
  pairing = null;
  if (!same) { p.line.answerer?.word({ t: "refused" }); setTimeout(() => cut(p.line!), 200).unref(); show(); return; }
  const r: PhoneRow = { id: newId(), name: p.name!, their_key: p.key!, pair_secret: toText(p.next!), made: Date.now(), seen: Date.now() };
  run("INSERT INTO phones(id,name,their_key,pair_secret,made,seen) VALUES(?,?,?,?,?,?)", r.id, r.name, r.their_key, r.pair_secret, r.made, r.seen);
  p.line.phone = r;
  p.line.answerer?.word({ t: "paired" });
  show();
}
export function stopPairing(): void { if (pairing?.line) cut(pairing.line); pairing = null; show(); }

export function dropPhone(id: string): void {
  for (const l of [...lines.values()]) if (l.phone?.id === id) { l.answerer?.word({ t: "removed" }); setTimeout(() => cut(l), 200).unref(); l.phone = null; }
  run("DELETE FROM phones WHERE id=?", id);
  show();
}
export function namePhone(id: string, name: string): void { run("UPDATE phones SET name=? WHERE id=?", name.trim().slice(0, 40) || "Phone", id); show(); }

/** A new room and a new key: every phone has to be paired again. */
export function newHouse(): void { for (const p of phones()) dropPhone(p.id); for (const k of ["house-key", "room-secret", "pass"]) setQuiet(k, null); if (pref("phone")) connect(); show(); }

// ---- the wallet check, asked from the computer's own window ----
export async function walletWords(wallet: string): Promise<{ nonce: string; words: string }> { return relayed(await askRelay<{ nonce: string; words: string; what?: string }>("words", { room: house().id, wallet })); }
export async function walletPass(wallet: string, nonce: string, signature: string): Promise<void> {
  const r = relayed(await askRelay<{ pass: string; what?: string }>("pass", { room: house().id, wallet, nonce, signature }));
  setQuiet("pass", r.pass); state = "ready"; what = ""; show();
}
function relayed<T extends { what?: string; code?: string }>(r: { status: number; data: T }): T { if (r.status >= 400) throw new Trouble(r.data.code ?? "relay-said-no", r.data.what ?? "The relay said no.", "", r.status); return r.data; }
