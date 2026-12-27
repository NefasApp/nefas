// Turning text into numbers that stand for its meaning, for finding the right page. A second, tiny model does it.
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { places } from "../base/places.ts";
import { insideJson } from "../base/inside.ts";
import { answeringArchive, answeringHome, answeringProgram, answeringReady, bringAll, installArchive, queue } from "../parts/shelf.ts";
import { Trouble } from "../base/trouble.ts";
import { Engine } from "./engine.ts";
import { threads } from "./runner.ts";

export const FINDER = { id: "finder", name: "Granite Embedding 107M", licence: "Apache-2.0", from: "https://huggingface.co/bartowski/granite-embedding-107m-multilingual-GGUF", bytes: 121020096, sha256: "15691dfe830257f569a1e3521977351d16eac18e48e414908dc98ed9b8455e07",
  url: "https://huggingface.co/bartowski/granite-embedding-107m-multilingual-GGUF/resolve/52fed1c818636b7cb8c4e4e3ae73189efeb78081/granite-embedding-107m-multilingual-Q8_0.gguf", file: "finder.gguf", length: 384 };

const file = () => join(places.models, FINDER.file);
export const finderHere = () => answeringReady() && existsSync(file()) && statSync(file()).size === FINDER.bytes;

export async function bringFinder(): Promise<void> {
  if (finderHere()) return;
  const eng = answeringReady() ? null : answeringArchive();
  await queue(FINDER.id, "The file finder", FINDER.bytes + (eng?.bytes ?? 0), async (l, s) => {
    if (eng) await installArchive(eng, answeringHome(), l, s);
    await bringAll(l, [{ url: FINDER.url, to: file(), bytes: FINDER.bytes, sha256: FINDER.sha256, label: "the file finder" }], s);
  });
}

let e: Promise<Engine> | null = null, idle: NodeJS.Timeout | null = null, using = 0;

async function engine(): Promise<Engine> {
  if (e) { const x = await e.catch(() => null); if (x?.alive) return x; }
  const t = String(Math.min(4, await threads()));
  e = (async () => { const x = new Engine(answeringProgram(), ["-m", file(), "--embeddings", "-c", "2048", "-b", "512", "-ub", "512", "-np", "4", "-t", t, "-tb", t, "--device", "none", "-lv", "1"]); await x.start(); return x; })();
  return e;
}

export async function stopFinder(): Promise<void> { const x = await e?.catch(() => null); e = null; await x?.stop(); }

export async function meanings(texts: string[], signal?: AbortSignal): Promise<Float32Array[]> {
  if (!finderHere()) throw new Trouble("no-finder", "The file finder is not here yet.", "Open Files and press Get it.", 409);
  using++;
  if (idle) clearTimeout(idle);
  try {
    const x = await engine();
    const out: Float32Array[] = [];
    for (let i = 0; i < texts.length; i += 16) {
      signal?.throwIfAborted();
      const send = async (cut: number): Promise<{ embedding: number[]; index: number }[]> => {
        const r = await insideJson<{ data?: { embedding: number[]; index: number }[] }>(x.port, "/v1/embeddings", { secret: x.secret, signal, body: { input: texts.slice(i, i + 16).map((t) => t.slice(0, cut) || " ") } });
        if (r.data.data) return r.data.data;
        // dense text (tables, other scripts) takes more tokens per letter: try again with less
        if (cut > 150) return send(Math.floor(cut / 2));
        throw new Trouble("finder-stopped", "The file finder could not read a piece of text.", "Try again.", 500);
      };
      for (const d of (await send(1400)).sort((a, b) => a.index - b.index)) out.push(unit(Float32Array.from(d.embedding)));
    }
    return out;
  } finally {
    using--;
    idle = setTimeout(() => { if (!using) void stopFinder(); }, 90_000);
    idle.unref();
  }
}

function unit(v: Float32Array): Float32Array { let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1; for (let i = 0; i < v.length; i++) v[i] /= n; return v; }
