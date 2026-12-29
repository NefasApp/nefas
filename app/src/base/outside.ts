// The only way out. Nothing else in Nefas may open a connection to another computer (tests/outside.test.ts reads every
// source file to make sure). Each trip needs a reason, the reason decides which addresses are allowed, and each trip is
// written down so the person can read in Settings what left the computer.
import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { isIP } from "node:net";
import { WebSocket } from "ws";
import { Trouble } from "./trouble.ts";
import { pref } from "./prefs.ts";
import { run } from "./store.ts";

export type Reason = "download" | "look-up" | "search" | "page" | "phone";

const HUB = ["huggingface.co", ".huggingface.co", ".hf.co"];
const PLACES: Record<"download" | "look-up", string[]> = {
  download: [...HUB, "github.com", ".githubusercontent.com", "registry.npmjs.org"],
  "look-up": [...HUB, "registry.npmjs.org"],
};
const SEARCH: Record<string, string[]> = { tavily: ["api.tavily.com"], wikipedia: [".wikipedia.org"] };

const fits = (host: string, list: string[]) => list.some((p) => (p.startsWith(".") ? host.endsWith(p) : host === p));

/** Addresses inside the person's own computer or home. A web page must never make Nefas read those. */
export function isInside(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b, c] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 198 && (b === 18 || b === 19)) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113) || a >= 224;
  }
  if (v === 6) {
    const n = ip.toLowerCase().split("%")[0];
    const mapped = n.match(/(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isInside(mapped[1]);
    // written out in full, so that no short form slips past
    const [head, tail] = n.includes("::") ? n.split("::") : [n, null];
    const h = head ? head.split(":") : [], t = tail ? tail.split(":") : [];
    const full = tail === null ? h : [...h, ...Array(8 - h.length - t.length).fill("0"), ...t];
    const g = full.map((x) => parseInt(x || "0", 16));
    if (g.slice(0, 7).every((x) => x === 0) && g[7] <= 1) return true;
    if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) return isInside([g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255].join("."));
    if (g[0] === 0x64 && g[1] === 0xff9b) return isInside([g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255].join("."));
    return (g[0] & 0xfe00) === 0xfc00 || (g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xff00) === 0xff00 || g[0] === 0x2002 || (g[0] === 0x2001 && (g[1] === 0 || g[1] === 0xdb8));
  }
  return true;
}

function mayGo(url: URL, why: Reason): void {
  const no = (what: string, next: string): never => { throw new Trouble("not-allowed-out", what, next, 403); };
  if (process.env.NEFAS_STAY_IN === "1") no("Nefas was started with the internet off.", "Start it without NEFAS_STAY_IN to download or search.");
  const own = why === "search" && pref("searchWith") === "searxng";
  const ownRelay = why === "phone" && /^(localhost|127\.0\.0\.1)$/.test(url.hostname); // somebody's own relay on this same computer
  if (url.protocol !== "https:" && url.protocol !== "wss:" && !own && !ownRelay) no("That address is not encrypted.", "Only https addresses are opened.");
  if (url.username || url.password) no("That address has a name or password in it.", "Remove it and try again.");
  if (why === "download" || why === "look-up") { if (!fits(url.hostname, PLACES[why])) no(`Nefas does not download from ${url.hostname}.`, "Models come from huggingface.co, engines from their own release pages."); return; }
  if (why === "search" || why === "page") {
    if (!pref("web")) no("Web search is switched off.", "Switch it on next to the question first.");
    if (why === "search" && !own && !fits(url.hostname, SEARCH[pref("searchWith")] ?? [])) no("That is not the search service you picked.", "Check the search service in Settings.");
    if (own && url.host !== safeHost(pref("searchAddress"))) no("That is not your own search address.", "Check the search address in Settings.");
    return;
  }
  if (why === "phone") {
    if (!pref("phone")) no("The phone connection is switched off.", "Switch it on in Phone.");
    if (url.host !== safeHost(pref("relay"))) no("That is not the relay from your settings.", "Check the relay address in Settings.");
    return;
  }
  no("That way out does not exist.", "");
}

const safeHost = (a: string) => { try { return new URL(a).host; } catch { return ""; } };

export function writeDown(why: Reason, host: string, what: string): void {
  try {
    run("INSERT INTO went_out(at,why,host,what) VALUES(?,?,?,?)", Date.now(), why, host, what.slice(0, 300));
    run("DELETE FROM went_out WHERE id < (SELECT MAX(id) FROM went_out) - 2000");
  } catch { /* the list must never stop the work */ }
}

export interface Trip { why: Reason; what: string; method?: "GET" | "POST"; headers?: Record<string, string>; body?: string; signal?: AbortSignal; wait?: number; quiet?: boolean }

const AGENT = "nefas (local app)";

/** One connection, no redirect followed. The address is looked up once and that same number is dialled, so a name cannot change its answer in between. */
async function once(url: URL, trip: Trip): Promise<IncomingMessage> {
  const own = trip.why === "search" && pref("searchWith") === "searxng";
  const found = await dnsLookup(url.hostname.replace(/^\[|\]$/g, ""), { all: true }).catch(() => {
    throw new Trouble("no-internet", `Nefas could not reach ${url.hostname}.`, "Check that this computer is online and try again.", 502);
  });
  const good = own ? found : found.filter((a) => !isInside(a.address));
  if (!good.length) throw new Trouble("inside-address", "That address points inside your own computer or home network.", "Nefas only opens addresses on the public web.", 403);
  const go = url.protocol === "http:" ? httpRequest : httpsRequest;
  return await new Promise<IncomingMessage>((done, fail) => {
    const r = go(url, {
      method: trip.method ?? "GET",
      headers: { "user-agent": AGENT, accept: "*/*", ...trip.headers, ...(trip.body ? { "content-length": String(Buffer.byteLength(trip.body)) } : {}) },
      signal: trip.signal,
      // answered a moment later, like a real lookup. Answered at once, a network that refuses at once (Wi-Fi off) fails before anybody listens, and that ended the whole program
      lookup: (_h, o, cb) => { setImmediate(() => { (o as { all?: boolean }).all ? (cb as (e: null, a: typeof good) => void)(null, good) : cb(null, good[0].address, good[0].family); }); },
    }, done);
    r.setTimeout(trip.wait ?? 30_000, () => r.destroy(new Trouble("slow-internet", `${url.hostname} did not answer in time.`, "Check your connection and try again.", 504)));
    r.on("error", (e) => fail(e instanceof Trouble || e.name === "AbortError" ? e : new Trouble("no-internet", `The connection to ${url.hostname} broke.`, "Check that this computer is online and try again.", 502)));
    r.end(trip.body);
  });
}

export async function goOut(address: string, trip: Trip): Promise<{ res: IncomingMessage; url: URL }> {
  let url: URL;
  try { url = new URL(address); } catch { throw new Trouble("bad-address", "That is not a web address.", "Check it and try again."); }
  for (let hop = 0; hop < 6; hop++) {
    mayGo(url, trip.why);
    if (!trip.quiet && hop === 0) writeDown(trip.why, url.hostname, trip.what);
    const res = await once(url, trip);
    const code = res.statusCode ?? 0;
    if (code >= 300 && code < 400 && res.headers.location) {
      res.resume();
      const to = new URL(res.headers.location, url);
      if (to.host !== url.host && trip.headers) trip = { ...trip, headers: Object.fromEntries(Object.entries(trip.headers).filter(([k]) => k.toLowerCase() !== "authorization")) };
      if (code === 303) trip = { ...trip, method: "GET", body: undefined };
      url = to;
      continue;
    }
    return { res, url };
  }
  throw new Trouble("too-many-turns", "That address keeps sending Nefas somewhere else.", "Try another address.");
}

export async function readAll(res: IncomingMessage, max: number): Promise<Buffer> {
  const parts: Buffer[] = [];
  let n = 0;
  for await (const p of res) {
    n += (p as Buffer).length;
    if (n > max) { res.destroy(); throw new Trouble("too-big", "That answer was too big to read.", "Try another page."); }
    parts.push(p as Buffer);
  }
  return Buffer.concat(parts);
}

export async function goOutJson<T>(address: string, trip: Trip): Promise<T> {
  const { res, url } = await goOut(address, { ...trip, headers: { accept: "application/json", ...trip.headers } });
  const body = await readAll(res, 8_000_000);
  if ((res.statusCode ?? 0) >= 400) throw new Trouble(`http-${res.statusCode}`, `${url.hostname} answered with an error (${res.statusCode}).`, "Try again in a minute.", 502);
  try { return JSON.parse(body.toString("utf8")) as T; } catch { throw new Trouble("odd-answer", `${url.hostname} sent something Nefas could not read.`, "Try again in a minute.", 502); }
}

/** The line to the relay, for the phone. Only bytes that are encrypted already go over it. */
export function phoneLine(): WebSocket {
  const url = new URL(pref("relay"));
  mayGo(url, "phone");
  writeDown("phone", url.hostname, "the line for your phone");
  return new WebSocket(url, { headers: { "user-agent": AGENT }, handshakeTimeout: 15_000, maxPayload: 100_000, perMessageDeflate: false });
}

/** Questions to the same relay over plain https: is a wallet needed, and the wallet check itself. */
export async function askRelay<T>(path: "about" | "words" | "pass", body?: unknown): Promise<{ status: number; data: T }> {
  const url = new URL(pref("relay").replace(/^ws/, "http").replace(/\/$/, "") + "/" + path);
  mayGo(url, "phone");
  const own = url.protocol === "http:";
  const res = await new Promise<IncomingMessage>((ok, fail) => {
    const text = body === undefined ? undefined : JSON.stringify(body);
    const r = (own ? httpRequest : httpsRequest)(url, { method: text ? "POST" : "GET", headers: { "user-agent": AGENT, ...(text ? { "content-type": "application/json", "content-length": String(Buffer.byteLength(text)) } : {}) }, timeout: 15_000 }, ok);
    r.on("timeout", () => r.destroy(new Error("slow")));
    r.on("error", () => fail(new Trouble("no-relay", "The relay did not answer.", "Check that this computer is online and try again.", 502)));
    r.end(text);
  });
  try { return { status: res.statusCode ?? 0, data: JSON.parse((await readAll(res, 100_000)).toString("utf8")) as T }; } catch { throw new Trouble("no-relay", "The relay sent something Nefas could not read.", "Try again in a minute.", 502); }
}
