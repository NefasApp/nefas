const LETTERS = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
/** How Solana writes addresses and signatures. */
export function base58(b: Uint8Array): string { let n = 0n, s = ""; for (const x of b) n = n * 256n + BigInt(x); while (n) { s = LETTERS[Number(n % 58n)] + s; n /= 58n; } for (const x of b) { if (x) break; s = `1${s}`; } return s; }
