// A clean house in a temporary folder for each test file. Import this before anything from app/.
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { after } from "node:test";

export const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const temp = mkdtempSync(join(tmpdir(), "nefas-test-"));
process.env.NEFAS_HOME = join(temp, "home");
process.env.NEFAS_GRAPHICS = "off";
process.env.NEFAS_THREADS ??= "2";
process.env.NEFAS_NO_OPEN = "1";
process.env.NEFAS_PORT ??= String(3520 + (process.pid % 60));
process.env.NEFAS_ENGINE ??= join(repo, "tests", "stand-in", "engine.mjs");
process.env.NEFAS_SCRIPT = join(temp, "script.json");

export interface Scripted { when: string; say?: unknown; where?: "system"; shaped?: boolean; slow?: number; die?: boolean; long?: boolean }
export const script = (l: Scripted[]) => writeFileSync(process.env.NEFAS_SCRIPT!, JSON.stringify(l));
script([]);

/** Every file under a name, for tests that need a folder with things in it. */
export function folder(name: string, files: Record<string, string | Uint8Array>): string {
  const at = join(temp, name);
  mkdirSync(at, { recursive: true });
  for (const [f, c] of Object.entries(files)) { mkdirSync(dirname(join(at, f)), { recursive: true }); writeFileSync(join(at, f), c); }
  return at;
}

/** A file with the right first bytes, so the shelf takes it. The stand-in engine does not read it. */
export function pretendModel(name = "tiny.gguf"): string {
  const b = Buffer.alloc(1_100_000);
  b.write("GGUF"); b.writeUInt32LE(3, 4); b.writeBigUInt64LE(10n, 8); b.writeBigUInt64LE(5n, 16);
  const p = join(temp, name);
  writeFileSync(p, b);
  return p;
}

after(async () => {
  const [{ rest }, { closeStore }, { endAll }] = await Promise.all([import("../app/src/brain/runner.ts"), import("../app/src/base/store.ts"), import("../app/src/base/run.ts")]);
  await rest(); await endAll(); closeStore();
  rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
});
