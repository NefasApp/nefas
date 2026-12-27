const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
/** Bytes of a base58 text, or null. */
export function base58(s: string): Uint8Array | null {
  if (typeof s !== "string" || !s || s.length > 120) return null;
  let n = 0n;
  for (const c of s) { const i = A.indexOf(c); if (i < 0) return null; n = n * 58n + BigInt(i); }
  const h = n ? n.toString(16) : "";
  const b = Buffer.from(h.length % 2 ? `0${h}` : h, "hex");
  return new Uint8Array(Buffer.concat([Buffer.alloc(s.match(/^1*/)![0].length), b]));
}
export function toBase58(b: Uint8Array): string {
  let n = BigInt(`0x${Buffer.from(b).toString("hex") || "0"}`), s = "";
  while (n) { s = A[Number(n % 58n)] + s; n /= 58n; }
  for (const x of b) { if (x) break; s = `1${s}`; }
  return s;
}
