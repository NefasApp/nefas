// The local server. It listens on 127.0.0.1 and nowhere else.
import { randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isFree } from "../base/inside.ts";
import { places, makePlaces } from "../base/places.ts";
import { pref } from "../base/prefs.ts";
import { isStop, plain, Trouble } from "../base/trouble.ts";
import { answerWith, phoneStart, phoneStop } from "../phone/host.ts";
import { sweep } from "../base/run.ts";
import { settleTasks } from "../rooms/tasks/tasks.ts";
import { run as sql } from "../base/store.ts";
import { note } from "../brain/engine.ts";
import { go, Raw, type Out } from "./desk.ts";
import { tidyCopies } from "../rooms/chats.ts";
import { deleteEverything, houseAt, onGoodbye } from "./house.ts";
import { bearer, enter, isCode, isWindow, newCode, readToken, rightHost, rightPlace, same } from "./rules.ts";
import { askFor, knows, SITE_BYTES, siteFor, stateFor } from "./sites.ts";
import { Events, v1 } from "./v1.ts";
import { VERSION } from "../version.ts";

const POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; media-src blob:; font-src 'self'; connect-src 'self'; worker-src 'self'; frame-src blob:; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'";
const HEADERS = { "content-security-policy": POLICY, "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "cross-origin-opener-policy": "same-origin", "cross-origin-resource-policy": "same-origin", "x-frame-options": "DENY", "permissions-policy": "microphone=(self), camera=(), geolocation=(), payment=(), usb=()", "cache-control": "no-store" };
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".json": "application/json" };

/** The files of the window are read once, by name. A question can only name one of them, so there is no path to play with. */
function windowFiles(): Map<string, { data: Buffer; type: string }> {
  const here = dirname(fileURLToPath(import.meta.url)), at = [join(here, "ui"), join(here, "..", "..", "dist", "ui")].find((p) => existsSync(p)), out = new Map<string, { data: Buffer; type: string }>();
  if (at) for (const f of readdirSync(at, { recursive: true, withFileTypes: true })) if (f.isFile() && TYPES[extname(f.name)]) { const full = join(f.parentPath, f.name); out.set("/" + full.slice(at.length + 1).replaceAll("\\", "/"), { data: readFileSync(full), type: TYPES[extname(f.name)] }); }
  const index = out.get("/index.html");
  if (index) out.set("/", index);
  return out;
}

export interface House { port: number; address: string; hand: string; server: Server; stop: () => Promise<void>; gone: Promise<void> }

async function pickPort(): Promise<number> {
  const first = pref("port");
  // another program on [::1] with the same number would get the visits meant for "localhost"
  for (let p = first; p < first + 20; p++) if ((await isFree(p)) && (await isFree(p, "::1").catch(() => true))) return p;
  throw new Trouble("no-port", `The addresses ${first} to ${first + 19} are all in use.`, 'Close another program, or type "npx nefas --port 5000".');
}

export async function openHouse(): Promise<House> {
  makePlaces();
  void sweep();
  settleTasks();
  tidyCopies();
  sql("UPDATE lines SET state='stopped' WHERE state='writing'");
  const files = windowFiles(), hand = randomBytes(32).toString("base64url"), port = await pickPort();
  houseAt(port);
  const server = createServer((q, r) => void visit(q, r).catch((e) => trouble(r, e, (q.url ?? "").startsWith("/v1/"))));
  server.requestTimeout = 0; server.headersTimeout = 20_000; server.keepAliveTimeout = 30_000; server.maxHeadersCount = 60;
  await new Promise<void>((ok, no) => { server.once("error", no); server.listen(port, "127.0.0.1", ok); });
  const address = `http://localhost:${port}`;
  await readToken(); // made on the first start, so that code on this computer finds it
  await writeFile(places.running, JSON.stringify({ pid: process.pid, port, hand, version: VERSION, started: Date.now() }), { mode: 0o600 });
  let left!: () => void;
  const gone = new Promise<void>((ok) => { left = ok; });
  const stop = async () => { phoneStop(); await rm(places.running, { force: true }); await new Promise<void>((ok) => { server.close(() => ok()); server.closeAllConnections(); }); left(); };
  onGoodbye(() => void stop());

  answerWith(async (q, phone) => {
    try {
      const u = new URL(q.path, "http://phone");
      const out = await go({ method: q.method, path: u.pathname, query: u.searchParams, body: (q.body && typeof q.body === "object" ? q.body : {}) as Record<string, unknown>, bytes: q.bytes ? Buffer.from(q.bytes) : null, signal: q.signal, from: "phone", who: phone.id });
      if (out instanceof Raw) return { status: 200, type: out.type, body: out.data };
      if (isStream(out)) return { status: 200, type: "application/x-ndjson", body: (async function* () { for await (const x of out) yield Buffer.from(JSON.stringify(x) + "\n"); })() };
      return { status: 200, type: "application/json", body: Buffer.from(JSON.stringify(out ?? null)) };
    } catch (e) { const p = plain(e); return { status: e instanceof Trouble ? e.status : 500, type: "application/json", body: Buffer.from(JSON.stringify(p)) }; }
  });
  phoneStart();
  return { port, address, hand, server, stop, gone };

  async function visit(q: IncomingMessage, r: ServerResponse): Promise<void> {
    for (const [k, v] of Object.entries(HEADERS)) r.setHeader(k, v);
    const u = new URL(q.url ?? "/", address), path = u.pathname, code = path === "/v1" || path.startsWith("/v1/");
    if (path.startsWith("/site/")) return visitSite(q, r, path);
    // somebody may click a link to Nefas on another site: that shows the empty page, and nothing more
    const page = q.method === "GET" && !code && !path.startsWith("/door/") && !path.startsWith("/hand/");
    if (page && q.headers["sec-fetch-mode"] === "navigate") rightPlace({ host: q.headers.host }, port); else rightPlace(q.headers, port);
    const ctl = new AbortController();
    r.on("close", () => { if (!r.writableFinished) ctl.abort(); });

    if (page) {
      const f = files.get(path === "/connect" ? "/connect.html" : path);
      // the small window that a site opens with Connect Nefas has to be able to answer that site. It shows a question and nothing of yours
      if (path === "/connect") r.setHeader("cross-origin-opener-policy", "unsafe-none");
      if (!f) { r.writeHead(404, { "content-type": "text/plain; charset=utf-8" }); r.end(files.size ? "There is no page here." : "The window of Nefas is not built. Run: npm run build"); return; }
      r.writeHead(200, { "content-type": f.type, "content-length": f.data.length, ...(path.startsWith("/fonts/") ? { "cache-control": "max-age=604800" } : {}) });
      r.end(f.data);
      return;
    }
    if (path.startsWith("/hand/")) {
      if (!same(bearer(q.headers), hand)) throw new Trouble("no-token", "Nefas did not recognise this caller.", "", 401);
      if (q.method === "GET" && path === "/hand/state") return json(r, { version: VERSION, port });
      if (q.method === "POST" && path === "/hand/code") return json(r, { code: newCode() });
      if (q.method === "POST" && path === "/hand/stop") { json(r, { ok: true }); setTimeout(() => void stop(), 100); return; }
      if (q.method === "POST" && path === "/hand/delete") { json(r, { ok: true }); setTimeout(() => void deleteEverything().finally(() => void stop()), 100); return; }
      throw new Trouble("no-door", "There is nothing at that address.", "", 404);
    }
    if (path === "/door/enter" && q.method === "POST") { const { body } = await take(q); json(r, { token: enter(String(body.code ?? "")) }); return; }
    const t = bearer(q.headers);
    if (code) {
      if (!(await isCode(t))) throw new Trouble("no-token", "The access token is missing or wrong.", 'Copy it from Settings, or type "npx nefas token", and send it as "Authorization: Bearer ...".', 401);
      const { body, bytes } = await take(q);
      return give(r, await v1({ method: q.method ?? "GET", path: path.slice(3), query: u.searchParams, body, bytes, signal: ctl.signal, from: "code", v: {} }), ctl.signal, true);
    }
    if (!isWindow(t)) throw new Trouble("no-window", "This window has not been let in.", 'Type "npx nefas" in the terminal. It opens Nefas for you.', 401);
    const { body, bytes } = await take(q);
    return give(r, await go({ method: q.method ?? "GET", path: path.slice(5), query: u.searchParams, body, bytes, signal: ctl.signal, from: "window" }), ctl.signal);
  }

  /** The one door for other websites. A site nobody said yes to gets the same bare no as before, without a word it could read. */
  async function visitSite(q: IncomingMessage, r: ServerResponse, path: string): Promise<void> {
    rightHost(q.headers, port);
    const origin = q.headers.origin ?? "";
    if (!origin || !knows(origin)) throw new Trouble("wrong-origin", "Another website asked for this, so Nefas said no.", "", 403);
    r.setHeader("access-control-allow-origin", origin); r.setHeader("vary", "origin"); r.setHeader("cross-origin-resource-policy", "cross-origin");
    if (q.method === "OPTIONS") {
      r.writeHead(204, { "access-control-allow-methods": "GET, POST", "access-control-allow-headers": "authorization, content-type", "access-control-max-age": "600", ...(q.headers["access-control-request-private-network"] ? { "access-control-allow-private-network": "true" } : {}) });
      r.end(); return;
    }
    const site = siteFor(q.headers, bearer(q.headers)), ctl = new AbortController();
    r.on("close", () => { if (!r.writableFinished) ctl.abort(); });
    if (q.method === "GET" && path === "/site/state") return json(r, await stateFor());
    if (q.method === "POST" && path === "/site/chat") { const { body } = await take(q, SITE_BYTES); return give(r, await askFor(site, { method: "POST", path, query: new URLSearchParams(), body, bytes: null, signal: ctl.signal, from: "code", v: {} }), ctl.signal); }
    throw new Trouble("no-door", "There is nothing at that address.", "", 404);
  }
}

const isStream = (x: unknown): x is AsyncGenerator<unknown> => typeof (x as AsyncGenerator)?.[Symbol.asyncIterator] === "function";
function json(r: ServerResponse, o: unknown, status = 200): void { r.writeHead(status, { "content-type": "application/json" }); r.end(JSON.stringify(o ?? null)); }

async function give(r: ServerResponse, out: Out | Events, signal: AbortSignal, code = false): Promise<void> {
  if (out instanceof Raw) { r.writeHead(200, { "content-type": out.type, "content-length": out.data.length, ...(out.name ? { "content-disposition": `attachment; filename="${out.name}"` } : {}) }); r.end(out.data); return; }
  const events = out instanceof Events;
  if (!events && !isStream(out)) return json(r, out);
  r.writeHead(200, { "content-type": events ? "text/event-stream" : "application/x-ndjson", "x-accel-buffering": "no" });
  r.flushHeaders();
  const put = async (s: string) => { if (!r.write(s) && !signal.aborted) await new Promise<void>((ok) => { const f = () => { r.off("drain", f); r.off("close", f); ok(); }; r.on("drain", f); r.on("close", f); }); };
  try {
    for await (const x of events ? out.from : out as AsyncGenerator<unknown>) { if (signal.aborted) break; await put(events ? `data: ${JSON.stringify(x)}\n\n` : `${JSON.stringify(x)}\n`); }
    if (events && out.done) await put("data: [DONE]\n\n");
  } catch (e) { if (!isStop(e)) { const p = plain(e); await put(events ? `data: ${JSON.stringify(code ? { error: { message: `${p.what} ${p.next}`.trim(), type: "nefas", code: p.code } } : p)}\n\n` : `${JSON.stringify({ k: "trouble", ...p })}\n`); } }
  r.end();
}

function trouble(r: ServerResponse, e: unknown, code: boolean): void {
  if (r.headersSent || r.destroyed) { r.end(); return; }
  const p = plain(e), status = e instanceof Trouble ? e.status : 500;
  if (p.code === "unexpected") note(`\n${(e as Error)?.stack ?? e}\n`);
  json(r, code ? { error: { message: `${p.what} ${p.next}`.trim(), type: "nefas", code: p.code } } : p, status);
}

async function take(q: IncomingMessage, most = 120_000_000): Promise<{ body: Record<string, unknown>; bytes: Buffer | null }> {
  if (q.method === "GET" || q.method === "HEAD") return { body: {}, bytes: null };
  const kind = (q.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase(), raw = /^(audio\/wav|image\/(png|jpeg|webp)|application\/octet-stream)$/.test(kind), parts: Buffer[] = [];
  let n = 0;
  for await (const c of q) { n += (c as Buffer).length; if (n > most) { q.destroy(); throw new Trouble("too-big", "That is too big.", "Send it in parts.", 413); } parts.push(c as Buffer); }
  if (!n) return { body: {}, bytes: null };
  if (raw) return { body: {}, bytes: Buffer.concat(parts) };
  // a form on another site can only send forms and plain text, never this type
  if (kind !== "application/json") throw new Trouble("wrong-type", "Send this as application/json.", "", 415);
  try { const b = JSON.parse(Buffer.concat(parts).toString("utf8")); if (b && typeof b === "object" && !Array.isArray(b)) return { body: b, bytes: null }; } catch { /* below */ }
  throw new Trouble("odd-json", "That is not readable JSON.", "Send one object.", 400);
}
