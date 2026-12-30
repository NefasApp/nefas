// nefas.app: the pages, the phone page, and the way to the relay. Everything is read into memory at the start, so a
// request can only name a file that is there.
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createServer, request, type IncomingMessage, type ServerResponse } from "node:http";
import { request as requestTls } from "node:https";
import type { Duplex } from "node:stream";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { createRelay, type RelayOptions } from "../../relay/src/relay.ts";
import { dateOf, due, plain, readUpdates, settle, type Setting, type Update } from "./pages.ts";

export interface SiteOptions {
  dir: string;
  /** A relay that runs somewhere else. Without it this server is the relay too. */
  relay?: string | null; relayOptions?: RelayOptions;
  token?: string | null; buy?: string | null; behindProxy?: boolean; /** Ask search engines to stay away, for a site that is not open yet. */ hidden?: boolean; fetch?: typeof fetch; now?: () => number;
}
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml", ".jpg": "image/jpeg", ".webp": "image/webp", ".avif": "image/avif", ".png": "image/png", ".woff2": "font/woff2" };
const TEXT = /^(text\/|application\/(json|xml|manifest)|image\/svg)/;
interface File { data: Buffer; type: string; tag: string; br?: Buffer; gz?: Buffer }

export function createSite(o: SiteOptions) {
  const files = new Map<string, File>(), now = o.now ?? Date.now, go = o.fetch ?? fetch;
  const pack = (data: Buffer, type: string): File => { const text = TEXT.test(type) && data.length > 900; return { data, type, tag: `"${createHash("sha256").update(data).digest("base64url").slice(0, 16)}"`, ...(text ? { br: brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } }), gz: gzipSync(data) } : {}) }; };
  const pages = new Map<string, string>();
  for (const f of readdirSync(o.dir, { recursive: true, withFileTypes: true })) if (f.isFile() && TYPES[extname(f.name)]) {
    const full = join(f.parentPath, f.name), at = "/" + full.slice(o.dir.length + 1).replaceAll("\\", "/"), data = readFileSync(full);
    if (at.endsWith(".html")) pages.set(at === "/index.html" ? "/" : at.slice(0, -5), data.toString("utf8")); else files.set(at, pack(data, TYPES[extname(f.name)]));
  }
  const updates: Update[] = readUpdates(files.get("/updates.json")?.data.toString("utf8") ?? "[]");
  files.delete("/updates.json");

  // ---- the relay: here, or somewhere else ----
  const own = o.relay ? null : createRelay({ behindProxy: o.behindProxy, ...(o.relayOptions ?? { secret: randomBytes(32).toString("hex") }) });
  let setting: Setting = { holder: o.relayOptions?.holder ?? null, token: o.token ?? o.relayOptions?.holder?.mint ?? null, buy: o.buy ?? null }, relayOk = !!own, relayAt = own ? Infinity : 0;
  async function askRelay(): Promise<void> {
    if (own || relayAt > now() - 30_000) return;
    relayAt = now();
    try { const r = await go(`${o.relay}/about`, { signal: AbortSignal.timeout(3000) }), d = await r.json() as { holder: Setting["holder"] }; relayOk = r.ok; if (r.ok && JSON.stringify(d.holder) !== JSON.stringify(setting.holder)) { setting = { ...setting, holder: d.holder, token: o.token ?? d.holder?.mint ?? null }; ready.clear(); } } catch { relayOk = false; }
  }

  // ---- the newest version, as npm says it ----
  let version: string | null = null, versionAt = 0;
  async function askNpm(): Promise<void> {
    if (versionAt > now() - 600_000) return;
    versionAt = now();
    try { const r = await go("https://registry.npmjs.org/nefas/latest", { signal: AbortSignal.timeout(3000) }); const v = r.ok ? (await r.json() as { version?: string }).version : null; version = v && /^\d+\.\d+\.\d+$/.test(v) ? v : null; } catch { /* it stays what it was */ }
  }

  // ---- pages ----
  const ready = new Map<string, File>();
  function page(at: string): File | null {
    const raw = pages.get(at);
    if (raw === undefined) return null;
    if (at === "/updates") { const l = due(updates, now()), k = `${at} ${l.length}`; return ready.get(k) ?? keep(k, raw.replace("<!--updates-->", () => l.map((u, i) => post(u, i === 0)).join("\n"))); }
    if (at === "/status") return pack(Buffer.from(settle(raw.replace("<!--status-->", () => status()), setting)), TYPES[".html"]);
    return ready.get(at) ?? keep(at, raw);
  }
  const keep = (k: string, html: string) => { const f = pack(Buffer.from(settle(html, setting)), TYPES[".html"]); ready.set(k, f); return f; };
  const post = (u: Update, first: boolean) => {
    const photo = (when: string) => `/photos/${u.picture}-${when}-1600.webp`, meta = [["Date", `<time datetime="${u.at}">${dateOf(u.at)}</time>`], ...(u.about ? [["About", plain(u.about)]] : [])];
    return `<article id="${u.id}"${first ? "" : ' class="older"'}>${u.picture ? `<div class="post-hero"><img class="day" src="${photo("day")}" alt="${plain(u.alt ?? "")}"${first ? "" : ' loading="lazy"'}><img class="night" src="${photo("night")}" alt="" aria-hidden="true" loading="lazy"></div>` : ""}<div class="post-body"><ul class="post-meta">${meta.map(([a, b]) => `<li><span>${a}</span><b>${b}</b></li>`).join("")}</ul><div class="prose"><h2>${plain(u.title)}</h2>${u.text.map((t) => `<p>${plain(t)}</p>`).join("")}${u.link ? `<p><a class="ulink" href="${plain(u.link.to)}">${plain(u.link.says)}</a></p>` : ""}</div></div></article>`;
  };
  const feed = () => `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>Nefas updates</title><link>https://nefas.app/updates</link><description>What is new in Nefas.</description>${due(updates, now()).map((u) => `<item><title>${plain(u.title)}</title><link>https://nefas.app/updates#${u.id}</link><guid>https://nefas.app/updates#${u.id}</guid><pubDate>${new Date(u.at).toUTCString()}</pubDate><description>${plain(u.text.join("\n\n"))}</description></item>`).join("")}</channel></rss>\n`;
  const row = (good: boolean, what: string, says: string) => `<li class="${good ? "good" : "bad"}"><i></i><b>${what}</b><span>${says}</span></li>`;
  const status = () => `<ul class="status">${row(true, "This site", "You are reading it, so it works.")}${row(relayOk, "Phone connection", relayOk ? "The relay answers. Paired phones can reach the computer at home." : "The relay does not answer right now. Nefas on your computer works as always, only the phone has to wait.")}${row(true, "Who can use the phone connection", setting.holder ? `Wallets that hold at least ${plain(setting.holder.amount)} $NEFAS.` : "Everybody. No wallet is needed right now.")}${version ? row(true, "Newest version", `Nefas ${version}. Type npx nefas@latest to get it.`) : ""}</ul><p class="hush">Looked at ${new Date(now()).toISOString().slice(0, 16).replace("T", " ")} UTC.</p>`;

  // ---- answers ----
  /** /connect is the one page here that asks the Nefas of the visitor, as every other site with the button does. */
  const HEAD = (host: string, app: boolean, connect: boolean): Record<string, string> => ({
    "content-security-policy": `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; connect-src 'self' wss://${host} ws://${host}${connect ? " http://localhost:4747" : ""}; worker-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'${app ? "; require-trusted-types-for 'script'; trusted-types 'none'" : ""}`,
    "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-frame-options": "DENY", "cross-origin-opener-policy": connect ? "same-origin-allow-popups" : "same-origin",
    "permissions-policy": app ? "microphone=(self), camera=(), geolocation=(), payment=()" : "microphone=(), camera=(), geolocation=(), payment=()", "strict-transport-security": "max-age=63072000; includeSubDomains",
  });
  function send(q: IncomingMessage, r: ServerResponse, f: File, code = 200, long = false): void {
    r.setHeader("etag", f.tag); r.setHeader("cache-control", long ? "public, max-age=31536000, immutable" : "no-cache"); r.setHeader("vary", "accept-encoding");
    if (q.headers["if-none-match"] === f.tag && code === 200) { r.writeHead(304); r.end(); return; }
    const can = String(q.headers["accept-encoding"] ?? ""), [body, how] = f.br && /\bbr\b/.test(can) ? [f.br, "br"] : f.gz && /\bgzip\b/.test(can) ? [f.gz, "gzip"] : [f.data, ""];
    r.writeHead(code, { "content-type": f.type, "content-length": body.length, ...(how ? { "content-encoding": how } : {}) });
    r.end(q.method === "HEAD" ? undefined : body);
  }
  const server = createServer((q, r) => void visit(q, r).catch(() => { if (!r.headersSent) r.writeHead(500, { "content-type": "text/plain" }); r.end("Something went wrong. Try again."); }));
  server.headersTimeout = 20_000; server.maxHeadersCount = 80;
  server.on("upgrade", (q, s: Duplex, h) => { if (!(q.url ?? "").startsWith("/relay")) { s.destroy(); return; } if (own) own.upgrade(q, s, h); else pass(q, s, h); });

  async function visit(q: IncomingMessage, r: ServerResponse): Promise<void> {
    const url = new URL(q.url ?? "/", "http://site"), path = url.pathname, host = /^[\w.:-]+$/.test(q.headers.host ?? "") ? q.headers.host! : "localhost";
    if (path === "/relay" || path.startsWith("/relay/")) return own ? void own.server.emit("request", q, r) : void hand(q, r);
    if (path === "/updates.xml") { r.writeHead(200, { "content-type": "application/rss+xml; charset=utf-8", "cache-control": "no-cache" }); r.end(q.method === "HEAD" ? undefined : feed()); return; }
    if (path === "/health") { r.writeHead(200, { "content-type": "text/plain" }); r.end("ok"); return; }
    for (const [k, v] of Object.entries(HEAD(host, path === "/phone" || path === "/inside", path === "/connect"))) r.setHeader(k, v);
    if (path === "/connect.js") { r.setHeader("access-control-allow-origin", "*"); r.setHeader("cross-origin-resource-policy", "cross-origin"); }
    if (o.hidden) r.setHeader("x-robots-tag", "noindex, nofollow");
    if (q.method !== "GET" && q.method !== "HEAD") { r.writeHead(405, { allow: "GET, HEAD" }); r.end(); return; }
    const to = path.length > 1 && path.endsWith("/") ? path.replace(/\/+$/, "") : /\.html$/.test(path) ? path.replace(/(\/index)?\.html$/, "") || "/" : null;
    if (to !== null && !to.startsWith("//")) { r.writeHead(301, { location: `/${to.replace(/^\/+/, "")}${url.search}` }); r.end(); return; }
    const f = files.get(path);
    if (f) return send(q, r, f, 200, url.searchParams.has("v") || path.startsWith("/fonts/") || path.startsWith("/app/part-"));
    await askRelay();
    if (path === "/status") await askNpm();
    const p = path === "/404" ? null : page(path);
    if (p) return send(q, r, p);
    const no = page("/404");
    if (no) return send(q, r, no, 404);
    r.writeHead(404, { "content-type": "text/plain" }); r.end("There is no page here.");
  }

  // ---- a relay somewhere else gets the question as it is, with the address of the visitor ----
  const forward = (q: IncomingMessage) => { const u = new URL(o.relay!), { host: _h, "x-real-ip": real, "x-forwarded-for": _f, ...rest } = q.headers; return { u, go: u.protocol === "https:" ? requestTls : request, options: { method: q.method, headers: { ...rest, host: u.host, "x-real-ip": (o.behindProxy && String(real ?? "")) || q.socket.remoteAddress || "" } } }; };
  const target = (q: IncomingMessage, u: URL) => new URL(`${u.pathname.replace(/\/$/, "")}${(q.url ?? "").replace(/^\/relay/, "") || "/"}`, u);
  function hand(q: IncomingMessage, r: ServerResponse): void {
    const { u, go: ask, options } = forward(q), p = ask(target(q, u), { ...options, timeout: 20_000 }, (a) => { r.writeHead(a.statusCode ?? 502, { "content-type": a.headers["content-type"] ?? "application/json", "cache-control": "no-store" }); a.pipe(r); });
    p.on("timeout", () => p.destroy(new Error("slow")));
    p.on("error", () => { if (!r.headersSent) r.writeHead(502, { "content-type": "application/json" }); r.end('{"what":"The relay does not answer right now. Try again in a minute."}'); });
    q.pipe(p);
  }
  function pass(q: IncomingMessage, s: Duplex, h: Buffer): void {
    const { u, go: ask, options } = forward(q), p = ask(target(q, u), options);
    s.on("error", () => p.destroy());
    p.on("error", () => s.destroy());
    p.on("response", (a) => { s.end(`HTTP/1.1 ${a.statusCode} ${a.statusMessage}\r\nconnection: close\r\n\r\n`); a.resume(); });
    p.on("upgrade", (a, t: Duplex, first) => {
      s.write(`HTTP/1.1 101 Switching Protocols\r\n${Object.entries(a.headers).map(([k, v]) => `${k}: ${v}`).join("\r\n")}\r\n\r\n`);
      if (first.length) s.write(first);
      if (h.length) t.write(h);
      t.on("error", () => s.destroy()); t.on("close", () => s.destroy()); s.on("close", () => t.destroy());
      t.pipe(s); s.pipe(t);
    });
    p.end();
  }

  return { server, setting: () => setting, pages: () => [...pages.keys()], close: async () => { await own?.close().catch(() => {}); await new Promise<void>((ok) => { server.close(() => ok()); server.closeAllConnections(); }); } };
}

export const siteDir = () => { const here = dirname(fileURLToPath(import.meta.url)); return [join(here, "site"), join(here, "..", "dist", "site")].find((d) => existsSync(d))!; };
