// What travels inside the encrypted line: questions and answers in small numbered pieces, several at the same time.
import { concatBytes, utf8ToBytes, type Lane } from "./noise.ts";

export type Kind = 0 | 1 | 2 | 3; // 0 the head of a question or answer, 1 its content, 2 stop it, 3 a word from the computer about the line itself
export interface Frame { kind: Kind; id: number; last: boolean; data: Uint8Array }
const PIECE = 48_000;
export const MOST = 24_000_000;

export function* frames(kind: Kind, id: number, data: Uint8Array, last = true): Generator<Uint8Array> {
  for (let at = 0; at === 0 || at < data.length; at += PIECE) {
    const h = new Uint8Array(6);
    h[0] = kind; h[1] = last && at + PIECE >= data.length ? 1 : 0;
    new DataView(h.buffer).setUint32(2, id);
    yield concatBytes(h, data.subarray(at, at + PIECE));
  }
}
export function unframe(b: Uint8Array): Frame {
  if (b.length < 6 || b[0] > 3) throw new Error("odd frame");
  return { kind: b[0] as Kind, last: b[1] === 1, id: new DataView(b.buffer, b.byteOffset).getUint32(2), data: b.subarray(6) };
}
export const json = (o: unknown) => utf8ToBytes(JSON.stringify(o));
export const parse = <T>(b: Uint8Array): T => JSON.parse(new TextDecoder().decode(b)) as T;

export interface Reply { status: number; type: string; body: AsyncGenerator<Uint8Array> }
interface Open { head: (r: { status: number; type: string }) => void; fail: (e: Error) => void; q: Uint8Array[]; over: boolean; ring: () => void; bad?: Error }

/** The phone's side: works like fetch, through the line. */
export class Asker {
  #n = 1; readonly #open = new Map<number, Open>();
  readonly #send: (b: Uint8Array) => void; readonly #out: Lane; readonly #into: Lane;
  onWord: (w: Record<string, unknown>) => void = () => {};
  constructor(send: (b: Uint8Array) => void, out: Lane, into: Lane) { this.#send = send; this.#out = out; this.#into = into; }

  /** Throws when the message was changed, repeated or left out on the way. The caller then hangs up. */
  take(coded: Uint8Array): void {
    const f = unframe(this.#into.open(coded));
    if (f.kind === 3) return this.onWord(parse(f.data));
    const o = this.#open.get(f.id);
    if (!o) return;
    if (f.kind === 0) o.head(parse(f.data)); else if (f.data.length) o.q.push(f.data.slice());
    if (f.kind === 1 && f.last) { o.over = true; this.#open.delete(f.id); }
    o.ring();
  }

  async call(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Reply> {
    const id = this.#n++, bytes = body instanceof Uint8Array ? body : null;
    signal?.throwIfAborted();
    let head!: Open["head"], fail!: Open["fail"];
    const first = new Promise<{ status: number; type: string }>((ok, no) => { head = ok; fail = no; });
    const o: Open = { head, fail, q: [], over: false, ring: () => {} };
    this.#open.set(id, o);
    const put = (g: Generator<Uint8Array>) => { for (const f of g) this.#send(this.#out.close(f)); };
    put(frames(0, id, json({ m: method, p: path, ...(bytes ? { n: bytes.length } : body === undefined ? {} : { b: body }) })));
    if (bytes) put(frames(1, id, bytes));
    const stop = () => { if (!this.#open.delete(id)) return; put(frames(2, id, new Uint8Array(0))); o.bad = new DOMException("stopped", "AbortError"); o.fail(o.bad); o.ring(); };
    signal?.addEventListener("abort", stop, { once: true });
    const r = await first;
    async function* read() { try { for (;;) { while (o.q.length) yield o.q.shift()!; if (o.bad) throw o.bad; if (o.over) return; await new Promise<void>((ok) => { o.ring = ok; }); } } finally { signal?.removeEventListener("abort", stop); if (!o.over) stop(); } }
    return { ...r, body: read() };
  }

  end(e: Error): void { for (const o of this.#open.values()) { o.bad = e; o.fail(e); o.ring(); } this.#open.clear(); }
}

export interface Question { method: string; path: string; body?: unknown; bytes?: Uint8Array; signal: AbortSignal }
export interface Answered { status: number; type: string; body: Uint8Array | AsyncIterable<Uint8Array> }

/** The computer's side. */
export class Answerer {
  readonly #heads = new Map<number, { m: string; p: string; n: number; parts: Uint8Array[]; have: number }>(); readonly #live = new Map<number, AbortController>();
  readonly #send: (b: Uint8Array) => Promise<void> | void; readonly #out: Lane; readonly #into: Lane; readonly #do: (q: Question) => Promise<Answered>;
  constructor(send: (b: Uint8Array) => Promise<void> | void, out: Lane, into: Lane, answer: (q: Question) => Promise<Answered>) { this.#send = send; this.#out = out; this.#into = into; this.#do = answer; }

  #put = async (g: Generator<Uint8Array>) => { for (const f of g) await this.#send(this.#out.close(f)); };
  word(w: Record<string, unknown>): void { void this.#put(frames(3, 0, json(w))); }

  take(coded: Uint8Array): void {
    const f = unframe(this.#into.open(coded));
    if (f.kind === 2) { this.#live.get(f.id)?.abort(); this.#heads.delete(f.id); return; }
    if (f.kind === 0) {
      const h = parse<{ m: string; p: string; b?: unknown; n?: number }>(f.data);
      if (typeof h.m !== "string" || typeof h.p !== "string") throw new Error("odd question");
      if (h.n === undefined) { void this.#answer(f.id, { method: h.m, path: h.p, body: h.b }); return; }
      if (!(h.n >= 0 && h.n <= MOST) || this.#heads.size > 8) throw new Error("too much");
      this.#heads.set(f.id, { m: h.m, p: h.p, n: h.n, parts: [], have: 0 });
    } else if (f.kind === 1) {
      const h = this.#heads.get(f.id);
      if (!h) return;
      h.have += f.data.length;
      if (h.have > h.n) throw new Error("too much");
      h.parts.push(f.data.slice());
      if (f.last) { this.#heads.delete(f.id); void this.#answer(f.id, { method: h.m, path: h.p, bytes: concatBytes(...h.parts) }); }
    }
  }

  async #answer(id: number, q: Omit<Question, "signal">): Promise<void> {
    const stop = new AbortController();
    if (this.#live.size > 32) return;
    this.#live.set(id, stop);
    try {
      const a = await this.#do({ ...q, signal: stop.signal });
      await this.#put(frames(0, id, json({ status: a.status, type: a.type })));
      if (a.body instanceof Uint8Array) await this.#put(frames(1, id, a.body));
      else { for await (const c of a.body) { if (stop.signal.aborted) break; if (c.length) await this.#put(frames(1, id, c, false)); } await this.#put(frames(1, id, new Uint8Array(0))); }
    } catch { /* the line is gone, or the phone does not want the answer any more */ } finally { this.#live.delete(id); }
  }

  end(): void { for (const s of this.#live.values()) s.abort(); this.#live.clear(); this.#heads.clear(); }
}
