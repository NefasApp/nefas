// The holder check. A wallet signs a short text (that costs nothing and moves nothing), the relay asks Solana how much of
// the token the wallet holds, and hands out a pass. The pass is a signed note that the computer keeps: the relay itself
// remembers nothing. Without MINT and AMOUNT in the settings there is no check, and the phone works for everybody.
import { createHmac, timingSafeEqual } from "node:crypto";
import { ed25519 } from "@noble/curves/ed25519.js";
import { base58 } from "./base58.ts";

export interface HolderRule { mint: string; amount: string }
export interface Pass { w: string; r: string; e: number; s: number }
export class No extends Error { readonly code: string; readonly status: number; constructor(code: string, text: string, status = 403) { super(text); this.code = code; this.status = status; } }

export const HOURS = 3600_000;
const FRESH = 24 * HOURS, RENEW = 60 * 24 * HOURS, SIGN_WITHIN = 10 * 60_000;

/** "1,000.5" with 6 places becomes 1000500000n. Whole-number arithmetic, never fractions. */
export function units(amount: string, places: number): bigint {
  const m = amount.replaceAll(/[ _,]/g, "").match(/^(\d+)(?:\.(\d+))?$/);
  if (!m) throw new Error(`"${amount}" is not an amount`);
  return BigInt(m[1] + (m[2] ?? "").slice(0, places).padEnd(places, "0"));
}

export const wordsToSign = (room: string, wallet: string, nonce: string) => `Nefas phone connection\n\nThis opens the phone connection of one computer. It is free, it is not a transaction and it moves nothing.\n\nComputer: ${room.slice(0, 8)}\nWallet: ${wallet}\nNumber: ${nonce}`;

type Fetch = typeof fetch;

export class Holder {
  readonly rule: HolderRule; readonly #secret: string; readonly #nodes: string[]; readonly #fetch: Fetch;
  constructor(rule: HolderRule, secret: string, nodes: string[], go: Fetch = fetch) {
    if (base58(rule.mint)?.length !== 32) throw new Error("MINT is not a Solana address");
    units(rule.amount, 9);
    this.rule = rule; this.#secret = secret; this.#nodes = nodes; this.#fetch = go;
  }
  #mac(kind: string, text: string) { return createHmac("sha256", this.#secret).update(`${kind}\n${this.rule.mint}\n${text}`).digest("base64url"); }
  #same(a: string, b: string) { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); }

  nonce(room: string, wallet: string, now = Date.now()): string { const t = now.toString(36); return `${t}.${this.#mac("nonce", `${room}\n${wallet}\n${t}`).slice(0, 22)}`; }

  async check(room: string, wallet: string, nonce: string, signature: string, now = Date.now()): Promise<string> {
    const key = base58(wallet), sig = base58(signature) ?? null, t = parseInt(nonce.split(".")[0], 36);
    if (key?.length !== 32 || sig?.length !== 64) throw new No("odd-wallet", "That wallet answer cannot be read. Try again.", 400);
    if (!(t > now - SIGN_WITHIN && t <= now + 60_000) || !this.#same(nonce, this.nonce(room, wallet, t))) throw new No("late", "That took too long. Connect the wallet again.", 400);
    let good = false;
    try { good = ed25519.verify(sig, new TextEncoder().encode(wordsToSign(room, wallet, nonce)), key, { zip215: false }); } catch { /* not a signature */ }
    if (!good) throw new No("wrong-signature", "The wallet did not sign this text. Try again.");
    await this.#holds(wallet);
    return this.#write({ w: wallet, r: room, s: now, e: now + FRESH });
  }

  #write(p: Pass) { const b = Buffer.from(JSON.stringify(p)).toString("base64url"); return `${b}.${this.#mac("pass", b)}`; }

  read(pass: unknown, room: string): Pass | null {
    if (typeof pass !== "string" || pass.length > 600) return null;
    const [b, m] = pass.split(".");
    if (!b || !m || !this.#same(m, this.#mac("pass", b))) return null;
    const p = JSON.parse(Buffer.from(b, "base64url").toString()) as Pass;
    return p.r === room ? p : null;
  }

  /** A pass that is a day old is looked at again on Solana, without bothering the person. */
  async renew(pass: string, room: string, now = Date.now()): Promise<{ pass: string; wallet: string } | null> {
    const p = this.read(pass, room);
    if (!p || p.s < now - RENEW) return null;
    if (p.e > now) return { pass, wallet: p.w };
    try { await this.#holds(p.w); } catch (e) {
      // Solana cannot be asked right now: somebody who held the token yesterday is not thrown out for that
      if (e instanceof No && e.code === "no-answer" && p.e > now - 48 * HOURS) return { pass, wallet: p.w };
      throw e;
    }
    return { pass: this.#write({ ...p, e: now + FRESH }), wallet: p.w };
  }

  async #holds(wallet: string): Promise<void> {
    const have = await this.balance(wallet);
    if (have === null || have.raw < units(this.rule.amount, have.places)) throw new No("too-little", `This wallet holds ${have ? plainAmount(have.raw, have.places) : "0"} of the ${this.rule.amount} $NEFAS that open the phone connection.`);
  }

  /** All accounts of this wallet for this token, of the old and the new token program. null: it has none. */
  async balance(wallet: string): Promise<{ raw: bigint; places: number } | null> {
    for (const node of this.#nodes) {
      try {
        const r = await this.#fetch(node, { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(8000), body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTokenAccountsByOwner", params: [wallet, { mint: this.rule.mint }, { encoding: "jsonParsed", commitment: "confirmed" }] }) });
        const d = await r.json() as { result?: { value: { account: { data: { parsed: { info: { tokenAmount: { amount: string; decimals: number } } } } } }[] } };
        if (!d.result) continue;
        const l = d.result.value.map((v) => v.account.data.parsed.info.tokenAmount);
        return l.length ? { raw: l.reduce((n, x) => n + BigInt(x.amount), 0n), places: l[0].decimals } : null;
      } catch { /* the next one */ }
    }
    throw new No("no-answer", "Solana did not answer. Try again in a minute.", 503);
  }
}

export function plainAmount(raw: bigint, places: number): string {
  const s = raw.toString().padStart(places + 1, "0"), whole = places ? s.slice(0, -places) : s, rest = places ? s.slice(-places).slice(0, 2).replace(/0+$/, "") : "";
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (rest ? `.${rest}` : "");
}
