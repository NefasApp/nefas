// The phone's side of the line. Runs in the phone's browser (web/src/browser/phone) and in the tests.
import { Handshake, newPair, shortNumber, toBytes, toText, utf8ToBytes } from "./noise.ts";
import { Asker, type Reply } from "./tunnel.ts";

export interface Link { room: string; key: string; secret: string }
/** What the phone keeps after pairing. Whoever has this can talk to the computer, so it never leaves the phone. */
export interface Kept { room: string; home: string; self: string; pair: string; since: number }
export type FarState = "idle" | "connecting" | "check" | "ready" | "asleep" | "no-pass" | "offline" | "refused" | "removed" | "gone";

export function readLink(address: string): Link | null {
  const h = new URLSearchParams(address.slice(address.indexOf("#") + 1)), room = h.get("r") ?? "", key = h.get("k") ?? "", secret = h.get("s") ?? "";
  return address.includes("#") && /^[0-9a-f]{32}$/.test(room) && /^[\w-]{43}$/.test(key) && /^[\w-]{43}$/.test(secret) ? { room, key, secret } : null;
}

export interface FarOptions { relay: string; kept: Kept | null; link?: Link; socket?: typeof WebSocket; name: string; again?: boolean; keep?: (k: Kept | null) => void }

export class Far {
  state: FarState = "idle"; what = ""; number = ""; kept: Kept | null;
  onChange: () => void = () => {};
  readonly #o: FarOptions; #ws: WebSocket | null = null; #asker: Asker | null = null; #tries = 0; #timer: ReturnType<typeof setTimeout> | null = null; #closed = false; #link: Link | null;
  constructor(o: FarOptions) { this.#o = o; this.kept = o.kept; this.#link = o.link ?? null; }

  #set(s: FarState, what = "") { this.state = s; this.what = what; this.onChange(); }

  connect(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#hang();
    this.#closed = false;
    const link = this.#link, kept = this.kept, room = link?.room ?? kept?.room;
    if (!room) return this.#set("idle");
    const ws = new (this.#o.socket ?? WebSocket)(this.#o.relay);
    this.#ws = ws; ws.binaryType = "arraybuffer";
    if (this.state !== "asleep") this.#set("connecting");
    const self = link ? newPair() : newPair(toBytes(kept!.self)), home = link?.key ?? kept!.home;
    const shake = new Handshake({ first: true, self, them: toBytes(home) });
    let step = 0, next: Uint8Array | null = null, said: FarState | null = null;
    ws.onopen = () => ws.send(JSON.stringify({ t: "phone", room }));
    ws.onmessage = (e: MessageEvent) => {
      if (this.#ws !== ws) return;
      if (typeof e.data === "string") {
        const m = JSON.parse(e.data) as { t: string; code?: string; what?: string };
        if (m.t === "welcome") { ws.send(shake.write() as Uint8Array<ArrayBuffer>); step = 1; }
        else if (m.t === "no") { said = m.code === "asleep" ? "asleep" : m.code === "no-pass" ? "no-pass" : "offline"; this.#set(said, m.what ?? ""); }
        return;
      }
      try {
        const b = new Uint8Array(e.data as ArrayBuffer);
        if (step === 1) {
          shake.read(b);
          ws.send(shake.write(utf8ToBytes(JSON.stringify({ name: this.#o.name, pair: !!link })), toBytes(link?.secret ?? kept!.pair)) as Uint8Array<ArrayBuffer>);
          const s = shake.split();
          next = s.next; step = 2;
          const a = new Asker((x) => ws.send(x as Uint8Array<ArrayBuffer>), s.out, s.into);
          this.#asker = a;
          a.onWord = (w) => {
            if (w.t === "check") { this.number = shortNumber(shake.print); this.#set("check"); }
            else if (w.t === "paired" && link) { this.kept = { room, home, self: toText(self.secret), pair: toText(next!), since: Date.now() }; this.#link = null; this.#o.keep?.(this.kept); this.#tries = 0; this.#set("ready"); }
            else if (w.t === "ready") { this.#tries = 0; this.#set("ready"); }
            else if (w.t === "refused") { said = "refused"; this.#set("refused", "The computer said no."); this.close(); }
            else if (w.t === "removed") { said = "removed"; this.#o.keep?.(null); this.#set("removed", "This phone was removed on the computer."); this.close(); }
          };
        } else this.#asker!.take(b);
      } catch { ws.close(); }
    };
    ws.onclose = () => {
      if (this.#ws !== ws) return;
      this.#hang();
      if (this.#closed) return;
      // the computer hung up in the middle of the greeting: it does not know this link or this phone
      if (link && (step === 2 || step === 1)) return this.#set("refused", "This code was used already, or it is too old. Show a new one on the computer.");
      if (step === 2 && this.state === "connecting") return this.#set("gone", "The computer does not know this phone any more. Pair it again.");
      if (this.#o.again === false) return this.#set("gone", "The line broke.");
      if (!said) this.#set(this.state === "asleep" ? "asleep" : "offline", this.state === "asleep" ? this.what : "The line broke. Trying again.");
      this.#timer = setTimeout(() => this.connect(), Math.min(20_000, 600 * 2 ** this.#tries++) * (0.7 + Math.random() * 0.6));
    };
    ws.onerror = () => {};
  }

  call(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Reply> {
    if (!this.#asker) return Promise.reject(new Error(this.what || "The computer is not connected."));
    return this.#asker.call(method, path, body, signal);
  }
  #hang() { const w = this.#ws, a = this.#asker; this.#ws = null; this.#asker = null; a?.end(new Error("The line broke.")); if (w) { w.onmessage = w.onclose = null; try { w.close(); } catch { /* gone */ } } }
  close(): void { this.#closed = true; if (this.#timer) clearTimeout(this.#timer); this.#hang(); }
}
