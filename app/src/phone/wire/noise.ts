// The Noise protocol, pattern XKpsk3 with X25519, ChaCha20-Poly1305 and SHA-256 (noiseprotocol.org, revision 34), built
// on the audited noble libraries. The same file runs on the computer and on the phone's page. tests/noise.test.ts checks
// it against published test vectors.
import { x25519 } from "@noble/curves/ed25519.js";
import { chacha20poly1305 } from "@noble/ciphers/chacha.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { hmac } from "@noble/hashes/hmac.js";
import { concatBytes, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";

type Bytes = Uint8Array;
export interface Pair { secret: Bytes; open: Bytes }
export const newPair = (secret: Bytes = randomBytes(32)): Pair => ({ secret, open: x25519.getPublicKey(secret) });
export { randomBytes, concatBytes, utf8ToBytes, sha256, hmac };

const NAME = "Noise_XKpsk3_25519_ChaChaPoly_SHA256";
const EMPTY = new Uint8Array(0);

function stretch(chain: Bytes, input: Bytes, n: 2 | 3): Bytes[] {
  const t = hmac(sha256, chain, input), a = hmac(sha256, t, new Uint8Array([1])), b = hmac(sha256, t, concatBytes(a, new Uint8Array([2])));
  return n === 2 ? [a, b] : [a, b, hmac(sha256, t, concatBytes(b, new Uint8Array([3])))];
}

/** One direction. The number of the message is part of the encryption: a message that comes twice, late or out of order does not open. */
export class Lane {
  #k: Bytes | null; #n = 0;
  constructor(k: Bytes | null) { this.#k = k; }
  get ready() { return !!this.#k; }
  #count(): Bytes { const b = new Uint8Array(12); new DataView(b.buffer).setBigUint64(4, BigInt(this.#n), true); return b; }
  close(plain: Bytes, ad: Bytes = EMPTY): Bytes { if (!this.#k) return plain; const c = chacha20poly1305(this.#k, this.#count(), ad).encrypt(plain); this.#n++; return c; }
  open(coded: Bytes, ad: Bytes = EMPTY): Bytes { if (!this.#k) return coded; const p = chacha20poly1305(this.#k, this.#count(), ad).decrypt(coded); this.#n++; return p; }
}

export class Handshake {
  #h: Bytes; #chain: Bytes; #lane = new Lane(null);
  readonly #first: boolean; readonly #s: Pair; #e: Pair | null = null; #rs: Bytes | null; #re: Bytes | null = null;
  #turn = 0;
  readonly #fixed: Bytes | undefined;

  /** `first` is the phone: it speaks first and already knows the computer's open half from the link. */
  constructor(o: { first: boolean; self: Pair; them?: Bytes; prologue?: Bytes; fixedForTests?: Bytes }) {
    this.#first = o.first; this.#s = o.self; this.#rs = o.them ?? null; this.#fixed = o.fixedForTests;
    this.#h = sha256(utf8ToBytes(NAME)); // the name is longer than 32 bytes, so its hash is the start
    this.#chain = this.#h;
    this.#mix(o.prologue ?? EMPTY);
    this.#mix(o.first ? o.them! : o.self.open);
  }
  #mix(d: Bytes) { this.#h = sha256(concatBytes(this.#h, d)); }
  #key(input: Bytes) { const [c, k] = stretch(this.#chain, input, 2); this.#chain = c; this.#lane = new Lane(k); }
  #dh(a: Pair, b: Bytes) { this.#key(x25519.getSharedSecret(a.secret, b)); }
  #psk(psk: Bytes) { const [c, t, k] = stretch(this.#chain, psk, 3); this.#chain = c; this.#mix(t); this.#lane = new Lane(k); }
  #close(p: Bytes) { const c = this.#lane.close(p, this.#h); this.#mix(c); return c; }
  #open(c: Bytes) { const p = this.#lane.open(c, this.#h); this.#mix(c); return p; }
  #ownE() { this.#e = newPair(this.#fixed); this.#mix(this.#e.open); this.#key(this.#e.open); return this.#e.open; }
  #theirE(b: Bytes) { this.#re = b; this.#mix(b); this.#key(b); }

  /** Who is on the other side. For the computer: known after `whoIsIt`. */
  get them() { return this.#rs; }
  /** The same on both sides only if nobody stood in between. */
  get print() { return this.#h; }

  write(payload: Bytes = EMPTY, psk?: Bytes): Bytes {
    const t = this.#turn++;
    if (this.#first && t === 0) { const e = this.#ownE(); this.#dh(this.#e!, this.#rs!); return concatBytes(e, this.#close(payload)); }
    if (!this.#first && t === 1) { const e = this.#ownE(); this.#dh(this.#e!, this.#re!); return concatBytes(e, this.#close(payload)); }
    if (this.#first && t === 2) { const s = this.#close(this.#s.open); this.#dh(this.#s, this.#re!); this.#psk(psk!); return concatBytes(s, this.#close(payload)); }
    throw new Error("not my turn");
  }

  /** `psk` is asked for only when the phone has shown who it is. */
  read(m: Bytes, psk?: (them: Bytes) => Bytes | null): Bytes {
    const t = this.#turn++;
    if (!this.#first && t === 0) { this.#theirE(m.slice(0, 32)); this.#dh(this.#s, this.#re!); return this.#open(m.slice(32)); }
    if (this.#first && t === 1) { this.#theirE(m.slice(0, 32)); this.#dh(this.#e!, this.#re!); return this.#open(m.slice(32)); }
    if (!this.#first && t === 2) {
      this.#rs = this.#open(m.slice(0, 48));
      this.#dh(this.#e!, this.#rs);
      const p = psk?.(this.#rs);
      if (!p) throw new Error("unknown phone");
      this.#psk(p);
      return this.#open(m.slice(48));
    }
    throw new Error("not my turn");
  }

  /** After the third message: one lane for each direction, and a secret for the next meetings. */
  split(): { out: Lane; into: Lane; next: Bytes } {
    if (this.#turn !== 3) throw new Error("not finished");
    const [a, b] = stretch(this.#chain, EMPTY, 2);
    const next = hmac(sha256, this.#chain, concatBytes(utf8ToBytes("nefas next meeting"), this.#h));
    return this.#first ? { out: new Lane(a), into: new Lane(b), next } : { out: new Lane(b), into: new Lane(a), next };
  }
}

/** Six digits that both screens show. */
export function shortNumber(print: Bytes): string {
  const d = sha256(concatBytes(utf8ToBytes("nefas number"), print));
  const n = new DataView(d.buffer, d.byteOffset).getUint32(0) % 1_000_000;
  return String(n).padStart(6, "0").replace(/(...)(...)/, "$1 $2");
}

export const toText = (b: Bytes): string => { let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, ""); };
export const toBytes = (s: string): Bytes => Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
