// The relay: a meeting point. A computer at home waits in a room, a phone knocks, and the relay passes encrypted bytes from
// one to the other. It cannot read them, it keeps nothing, it writes no list of who was here. Rooms live in memory only.
import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import { Holder, No, wordsToSign, type HolderRule } from "./holder.ts";

export interface RelayOptions {
  holder?: HolderRule | null; secret: string; solana?: string[]; fetch?: typeof fetch;
  /** The address of a visitor as the web server in front reports it. Only when nothing else can reach the relay. */
  behindProxy?: boolean;
  /** Bytes a second that one line may move on average, and how much at once. Faster lines are slowed down, never cut. */
  pace?: number; burst?: number;
}
const MAX_MESSAGE = 70_000, PHONES = 8, ROOMS_PER_WALLET = 5, LINES_PER_PLACE = 60, KNOCKS_PER_MINUTE = 40;

interface Phone { ws: WebSocket; no: number }
interface Room { id: string; host: WebSocket; phones: Map<number, Phone>; next: number; wallet: string | null; pass: string | null }

export function createRelay(o: RelayOptions): { server: Server; upgrade: (q: IncomingMessage, s: Duplex, h: Buffer) => void; close: () => Promise<void>; count: () => { rooms: number }; look: (now?: number) => Promise<void> } {
  const rooms = new Map<string, Room>(), places = new Map<string, { open: number; knocks: number[] }>();
  const holder = o.holder ? new Holder(o.holder, o.secret, o.solana ?? ["https://api.mainnet-beta.solana.com"], o.fetch) : null;
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE, perMessageDeflate: false });
  const placeOf = (q: IncomingMessage) => (o.behindProxy && String(q.headers["x-real-ip"] ?? "").trim()) || q.socket.remoteAddress || "?";
  const at = (p: string) => places.get(p) ?? places.set(p, { open: 0, knocks: [] }).get(p)!;
  const mayKnock = (p: string) => { const x = at(p), t = Date.now(); x.knocks = x.knocks.filter((k) => k > t - 60_000); if (x.knocks.length >= KNOCKS_PER_MINUTE) return false; x.knocks.push(t); return true; };

  const server = createServer((q, r) => void web(q, r).catch(() => { if (!r.headersSent) answer(r, 500, { what: "Something went wrong at the relay." }); }));
  server.on("upgrade", upgrade);

  function answer(r: ServerResponse, status: number, body: unknown) { r.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff", "access-control-allow-origin": "*" }); r.end(JSON.stringify(body)); }

  async function web(q: IncomingMessage, r: ServerResponse): Promise<void> {
    const url = new URL(q.url ?? "/", "http://relay"), path = url.pathname.replace(/^\/relay(?=\/|$)/, "") || "/";
    if (q.method === "OPTIONS") { r.writeHead(204, { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "GET, POST" }); r.end(); return; }
    if (path === "/health") return answer(r, 200, { ok: true });
    if (path === "/about") return answer(r, 200, { holder: holder ? holder.rule : null });
    if ((path === "/words" || path === "/pass") && q.method === "POST") {
      if (!holder) return answer(r, 409, { what: "The phone connection is open for everybody. No wallet is needed." });
      if (!mayKnock(placeOf(q))) return answer(r, 429, { what: "That was a lot of tries. Wait a minute." });
      const b = await bodyOf(q), room = String(b.room ?? ""), wallet = String(b.wallet ?? "");
      if (!/^[0-9a-f]{32}$/.test(room) || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) return answer(r, 400, { what: "That question cannot be read." });
      if (path === "/words") { const nonce = holder.nonce(room, wallet); return answer(r, 200, { nonce, words: wordsToSign(room, wallet, nonce) }); }
      try {
        const pass = await holder.check(room, wallet, String(b.nonce ?? ""), String(b.signature ?? ""));
        const home = rooms.get(room);
        if (home) { home.wallet = wallet; home.pass = pass; tell(home.host, { t: "pass", pass }); }
        return answer(r, 200, { pass, home: !!home });
      } catch (e) { if (e instanceof No) return answer(r, e.status, { code: e.code, what: e.message }); throw e; }
    }
    answer(r, 404, { what: "There is nothing here." });
  }

  function upgrade(q: IncomingMessage, s: Duplex, h: Buffer): void {
    const p = placeOf(q), x = at(p);
    s.on("error", () => {});
    if (x.open >= LINES_PER_PLACE || !mayKnock(p)) { s.end("HTTP/1.1 429 Too Many Requests\r\nconnection: close\r\n\r\n"); return; }
    wss.handleUpgrade(q, s, h, (ws) => { x.open++; ws.on("close", () => { x.open--; }); greet(ws); });
  }

  const tell = (ws: WebSocket, m: Record<string, unknown>) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); };
  const bye = (ws: WebSocket, code: string, what: string) => { tell(ws, { t: "no", code, what }); ws.close(4000, code); };

  /** The first message says who is there. After ten seconds of silence the line is closed. */
  function greet(ws: WebSocket): void {
    const t = setTimeout(() => ws.terminate(), 10_000);
    ws.on("error", () => ws.terminate());
    ws.once("message", (d, binary) => {
      clearTimeout(t);
      let m: Record<string, unknown>;
      try { m = JSON.parse(String(d)); if (binary || !m || typeof m !== "object") throw 0; } catch { return ws.terminate(); }
      if (m.t === "home" && typeof m.secret === "string" && m.secret.length <= 100) void home(ws, m.secret, m.pass);
      else if (m.t === "phone" && typeof m.room === "string") phone(ws, m.room);
      else ws.terminate();
    });
  }

  async function home(ws: WebSocket, secret: string, pass: unknown): Promise<void> {
    // the number of the room is the fingerprint of a secret, so nobody else can sit down in it
    const id = createHash("sha256").update(`nefas room ${secret}`).digest("hex").slice(0, 32);
    let wallet: string | null = null, fresh: string | null = null, why = holder ? { code: "no-pass", what: `The phone connection opens with ${holder.rule.amount} $NEFAS in your wallet.` } : null;
    if (holder && pass) { try { const r = await holder.renew(String(pass), id); if (r) { wallet = r.wallet; fresh = r.pass; why = null; } } catch (e) { why = { code: (e as No).code ?? "no-answer", what: (e as Error).message }; } }
    if (ws.readyState !== ws.OPEN) return;
    const old = rooms.get(id);
    if (old) { rooms.delete(id); for (const p of old.phones.values()) p.ws.close(4001, "home came back"); bye(old.host, "elsewhere", "This computer connected again from another place."); }
    const r: Room = { id, host: ws, phones: new Map(), next: 1, wallet, pass: fresh };
    rooms.set(id, r);
    ws.on("message", (d, binary) => {
      if (!binary) { try { const m = JSON.parse(String(d)); if (m?.t === "out") r.phones.get(m.c)?.ws.close(4002, "home closed it"); } catch { /* nothing to do */ } return; }
      const b = d as Buffer;
      if (b.length < 5) return;
      const p = r.phones.get(b.readUInt32BE(0));
      if (p && p.ws.readyState === p.ws.OPEN) { p.ws.send(b.subarray(4)); slow(ws, p.ws, b.length); } // a phone that just left gets nothing
    });
    ws.on("close", () => { if (rooms.get(id) === r) rooms.delete(id); for (const p of r.phones.values()) p.ws.close(4001, "home left"); });
    beat(ws);
    tell(ws, { t: "welcome", room: id, holder: holder?.rule ?? null, open: !why, why, pass: fresh });
  }

  function phone(ws: WebSocket, id: string): void {
    const r = rooms.get(id);
    if (!r) return bye(ws, "asleep", "The computer is not there. It has to be on, with Nefas running.");
    if (holder && !r.wallet) return bye(ws, "no-pass", `The phone connection opens with ${holder.rule.amount} $NEFAS in your wallet.`);
    if (holder && [...rooms.values()].filter((x) => x.wallet === r.wallet).indexOf(r) >= ROOMS_PER_WALLET) return bye(ws, "many", `One wallet opens ${ROOMS_PER_WALLET} computers at the same time.`);
    if (r.phones.size >= PHONES) return bye(ws, "full", `${PHONES} phones are connected to this computer already.`);
    const p: Phone = { ws, no: r.next++ };
    r.phones.set(p.no, p);
    const head = Buffer.alloc(4);
    head.writeUInt32BE(p.no);
    ws.on("message", (d, binary) => { if (!binary || r.host.readyState !== r.host.OPEN) return; r.host.send(Buffer.concat([head, d as Buffer])); slow(ws, r.host, (d as Buffer).length); });
    ws.on("close", () => { r.phones.delete(p.no); tell(r.host, { t: "out", c: p.no }); });
    beat(ws);
    tell(ws, { t: "welcome" });
    tell(r.host, { t: "in", c: p.no });
  }

  // ---- fair use: a line that sends more than its share, or faster than the other side can take it, waits a moment ----
  const pace = o.pace ?? 1_500_000, burst = o.burst ?? 24_000_000, purse = new WeakMap<WebSocket, { left: number; at: number }>();
  function slow(from: WebSocket, to: WebSocket, n: number): void {
    const t = Date.now(), p = purse.get(from) ?? { left: burst, at: t };
    p.left = Math.min(burst, p.left + ((t - p.at) / 1000) * pace) - n; p.at = t;
    purse.set(from, p);
    const wait = Math.max(p.left < 0 ? (-p.left / pace) * 1000 : 0, to.bufferedAmount > 4_000_000 ? 200 : 0);
    if (wait > 0 && !from.isPaused) { from.pause(); setTimeout(() => from.resume(), Math.min(wait, 5000)); }
  }

  const alive = new WeakSet<WebSocket>();
  function beat(ws: WebSocket) { alive.add(ws); ws.on("pong", () => alive.add(ws)); }
  const pulse = setInterval(() => {
    for (const ws of wss.clients) { if (!alive.has(ws)) { ws.terminate(); continue; } alive.delete(ws); ws.ping(); }
    for (const [k, v] of places) if (!v.open && !v.knocks.some((x) => x > Date.now() - 60_000)) places.delete(k);
  }, 25_000);
  pulse.unref();

  /** Somebody who stays connected for days is asked about again once a day, like everybody else. */
  const again = setInterval(() => void look(), 3600_000);
  again.unref();
  async function look(now = Date.now()): Promise<void> {
    if (holder) for (const r of [...rooms.values()]) if (r.pass) try {
      const n = await holder.renew(r.pass, r.id, now);
      if (n && n.pass !== r.pass) { r.pass = n.pass; tell(r.host, { t: "pass", pass: n.pass }); }
    } catch (e) { r.wallet = r.pass = null; tell(r.host, { t: "closed", code: (e as No).code, what: (e as Error).message }); for (const p of r.phones.values()) bye(p.ws, "no-pass", (e as Error).message); }
  }

  return { server, upgrade, count: () => ({ rooms: rooms.size }), look, close: () => new Promise((ok) => { clearInterval(pulse); clearInterval(again); for (const ws of wss.clients) ws.terminate(); server.close(() => ok()); server.closeAllConnections(); }) };
}

async function bodyOf(q: IncomingMessage): Promise<Record<string, unknown>> {
  const parts: Buffer[] = [];
  let n = 0;
  for await (const c of q) { n += (c as Buffer).length; if (n > 4000) return {}; parts.push(c as Buffer); }
  try { const b = JSON.parse(Buffer.concat(parts).toString()); return b && typeof b === "object" ? b : {}; } catch { return {}; }
}
