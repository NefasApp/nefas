// Model files from strangers, given to the real engine. The engine may end, Nefas may not, and nothing gets out.
import "./house.ts";
import { randomBytes } from "node:crypto";
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, openSync, readSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Engine } from "../../app/src/brain/engine.ts";
import { answeringProgram, answeringReady, fileOf, isHere, KNOWN, looksLikeModel } from "../../app/src/parts/shelf.ts";
import { boxed } from "../../app/src/base/run.ts";
import { Trouble } from "../../app/src/base/trouble.ts";

const at = mkdtempSync(join(tmpdir(), "nefas-hostile-")); after(() => rmSync(at, { recursive: true, force: true }));
const skip = answeringReady() ? false : "run the offline test first", small = KNOWN.find((m) => m.id === "qwen3.5-2b")!;
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; }, u64 = (n: bigint) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(n); return b; }, str = (s: string) => Buffer.concat([u64(BigInt(s.length)), Buffer.from(s)]);
const head = (tensors: bigint, notes: bigint) => Buffer.concat([Buffer.from("GGUF"), u32(3), u64(tensors), u64(notes)]);
const files: Record<string, Buffer> = {
  "nothing but noise": randomBytes(1_200_000),
  "right start, then noise": Buffer.concat([head(10n, 5n), randomBytes(1_200_000)]),
  "claims a billion parts": Buffer.concat([head(1n << 40n, 1n), randomBytes(1_200_000)]),
  "claims endless notes": Buffer.concat([head(1n, (1n << 63n) - 1n), Buffer.alloc(1_200_000)]),
  "a word longer than the file": Buffer.concat([head(1n, 1n), u64((1n << 62n) + 7n), Buffer.alloc(1_200_000, 65)]),
  "a list inside a list": Buffer.concat([head(0n, 1n), str("general.architecture"), u32(9), u32(9), u64(1n << 40n), Buffer.alloc(1_200_000, 9)]),
  "unknown kind of model": Buffer.concat([head(0n, 1n), str("general.architecture"), u32(8), str("../../evil"), Buffer.alloc(1_200_000)]),
};
if (!skip && isHere(small)) { const f = openSync(fileOf(small), "r"), b = Buffer.alloc(9_000_000); readSync(f, b, 0, b.length, 0); files["the real start, cut off"] = b; const c = Buffer.from(b); for (let i = 40; i < 200_000; i += 997) c[i] ^= 0xff; files["the real start, with bits turned"] = c; }

for (const [name, data] of Object.entries(files)) test(`${name}: refused or the engine ends, and it says so`, { skip }, async () => {
  const f = join(at, "x.gguf"); writeFileSync(f, data);
  if (!name.includes("real")) await looksLikeModel(f).then(() => {}, (e) => assert.ok(e instanceof Trouble));
  const e = new Engine(answeringProgram(), ["-m", f, "-c", "512", "-ngl", "0", "--device", "none", "--threads", "2"]);
  await assert.rejects(e.start(undefined, 30_000), (x) => x instanceof Trouble && x.what.length > 10);
  assert.equal(e.alive, false);
});

test("the program that opens model files has no way out", { skip: process.platform !== "darwin" ? "the box is there on a Mac only" : false }, async () => {
  const { execFile } = await import("node:child_process");
  for (const a of ["https://huggingface.co", "https://1.1.1.1"]) { const [cmd, args] = await boxed("/usr/bin/curl", ["-sm", "5", "-o", "/dev/null", a]); assert.equal(cmd, "/usr/bin/sandbox-exec"); assert.ok(await new Promise((ok) => execFile(cmd, args, (e) => ok(!!e))), a); }
});
