// Bringing one file home: enough room first, then the download, picked up where it stopped, then the fingerprint.
import { createHash, type Hash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, rename, rm, stat, statfs } from "node:fs/promises";
import { dirname } from "node:path";
import { goOut, writeDown } from "../base/outside.ts";
import { Trouble, isStop } from "../base/trouble.ts";

export interface Wanted { url: string; to: string; bytes: number; sha256?: string; sha512?: string; label: string }
export type Watch = (have: number, all: number, pace: number) => void;

export const gb = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);
const SPARE = 1_500_000_000;

export async function roomFor(folder: string, bytes: number): Promise<{ free: number; enough: boolean }> {
  await mkdir(folder, { recursive: true });
  const s = await statfs(folder);
  const free = Number(s.bavail) * Number(s.bsize);
  return { free, enough: free > bytes + SPARE };
}

const sizeOf = async (p: string) => (await stat(p).catch(() => null))?.size ?? -1;

const fingerprint = async (file: string, h: Hash, signal?: AbortSignal) => { for await (const c of createReadStream(file, { highWaterMark: 1 << 20, signal })) h.update(c as Buffer); };

const waitFor = (ms: number, signal?: AbortSignal) => new Promise<void>((ok, no) => {
  const t = setTimeout(ok, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); no(signal.reason); }, { once: true });
});

export async function bring(w: Wanted, watch: Watch = () => {}, signal?: AbortSignal): Promise<void> {
  if ((await sizeOf(w.to)) === w.bytes) { watch(w.bytes, w.bytes, 0); return; }
  const part = w.to + ".part";
  await mkdir(dirname(w.to), { recursive: true });
  const kind = w.sha512 ? "sha512" : "sha256";
  const want = w.sha512 ?? w.sha256;
  if (!want) throw new Trouble("no-fingerprint", "This file has no fingerprint to check it against.", "Add it by hand from your disk instead.");

  let have = Math.max(0, await sizeOf(part));
  if (have > w.bytes) { await rm(part, { force: true }); have = 0; }
  const { free, enough } = await roomFor(dirname(w.to), w.bytes - have);
  if (!enough) throw new Trouble("no-room", `${w.label} needs ${gb(w.bytes - have + SPARE)} of free space and this disk has ${gb(free)}.`, "Free some space, or pick a smaller model.");

  writeDown("download", new URL(w.url).hostname, `${w.label}, ${gb(w.bytes)}`);
  let tries = 0, again = false;
  for (;;) {
    let h = createHash(kind);
    if (have > 0) await fingerprint(part, h, signal);
    try {
      if (have < w.bytes) {
        const { res } = await goOut(w.url, { why: "download", what: w.label, quiet: true, signal, headers: have ? { range: `bytes=${have}-` } : {} });
        const code = res.statusCode ?? 0;
        if (code === 416) { res.resume(); await rm(part, { force: true }); have = 0; throw new Trouble("no-internet", "The download had to start over.", ""); }
        if (code >= 400) { res.resume(); throw new Trouble(code === 404 ? "gone" : `http-${code}`, code === 404 ? `${w.label} is not at its address any more.` : `The download was refused (${code}).`, code === 404 ? "Pick another model, or update Nefas." : "Try again in a few minutes.", 502); }
        if (have && code !== 206) { have = 0; h = createHash(kind); }
        const f = await open(part, have ? "a" : "w", 0o600);
        const pace: [number, number][] = [[Date.now(), have]];
        let told = 0;
        try {
          for await (const c of res) {
            const b = c as Buffer;
            if (have + b.length > w.bytes) throw new Trouble("wrong-size", `${w.label} is bigger than it should be.`, "It was thrown away. Try again.", 502);
            await f.write(b);
            h.update(b);
            have += b.length;
            tries = 0;
            const now = Date.now();
            if (now - told > 250) {
              told = now;
              pace.push([now, have]);
              if (pace.length > 24) pace.shift();
              watch(have, w.bytes, ((have - pace[0][1]) / Math.max(1, now - pace[0][0])) * 1000);
            }
          }
        } finally { await f.close(); }
        if (have < w.bytes) throw new Trouble("no-internet", "The connection broke in the middle.", "");
      }
    } catch (e) {
      if (signal?.aborted || isStop(e)) throw e;
      const broken = e instanceof Trouble ? ["no-internet", "slow-internet"].includes(e.code) || /^http-(429|5)/.test(e.code) : ["ECONNRESET", "ETIMEDOUT", "EPIPE", "UND_ERR_SOCKET"].includes((e as { code?: string }).code ?? "") || (e as Error).message === "aborted";
      if (!broken) { if ((e as Trouble).code === "wrong-size") await rm(part, { force: true }); throw e; }
      if (++tries > 6) throw new Trouble("no-internet", `The download of ${w.label} stopped at ${gb(have)} of ${gb(w.bytes)}.`, "Check that this computer is online and press Continue. It picks up where it stopped.", 502);
      await waitFor(Math.min(20_000, 600 * 2 ** tries), signal);
      have = Math.max(0, await sizeOf(part));
      continue;
    }
    const got = h.digest(w.sha512 ? "base64" : "hex");
    if (got === want) { watch(have, w.bytes, 0); await rename(part, w.to); return; }
    await rm(part, { force: true });
    have = 0;
    if (again) throw new Trouble("wrong-fingerprint", `${w.label} arrived twice, and both times it was not the file it should be.`, "It was thrown away. Try again later, or pick another model.", 502);
    again = true;
  }
}

/** Check a file that is already here. */
export async function isRight(file: string, sha256: string, signal?: AbortSignal): Promise<boolean> {
  const h = createHash("sha256");
  await fingerprint(file, h, signal);
  return h.digest("hex") === sha256;
}
