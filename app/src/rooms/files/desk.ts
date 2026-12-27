// Handing files to the reader process, and starting a new one when a file breaks it.
import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { helper } from "../../base/run.ts";
import { Trouble, type PlainTrouble } from "../../base/trouble.ts";
import type { Kind } from "./kinds.ts";
import type { Page } from "./read.ts";


interface Out { id: number; pages?: Page[]; trouble?: PlainTrouble }
let p: ChildProcess | null = null, next = 1, last: NodeJS.Timeout | null = null;
const open = new Map<number, (o: Out) => void>();

function reader(): ChildProcess {
  if (p && p.exitCode === null && !p.signalCode) return p;
  const file = helper("reader.js", "../rooms/files/reader.ts");
  const c = spawn(process.execPath, ["--permission", "--allow-fs-read=*", "--max-old-space-size=1536", "--no-warnings", file], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true, env: { PATH: process.env.PATH ?? "" } });
  createInterface({ input: c.stdout! }).on("line", (l) => { try { const o = JSON.parse(l) as Out; open.get(o.id)?.(o); } catch { /* not ours */ } });
  c.stdin!.on("error", () => {});
  c.on("exit", () => { if (p === c) p = null; for (const [id, f] of [...open]) f({ id, trouble: { code: "broken-file", what: "This file broke the reader.", next: "It was left out." } }); });
  p = c;
  return c;
}

export async function pagesOf(path: string, kind: Kind, ms = 120_000): Promise<Page[]> {
  const id = next++;
  if (last) clearTimeout(last);
  const o = await new Promise<Out>((ok) => {
    const t = setTimeout(() => { p?.kill("SIGKILL"); ok({ id, trouble: { code: "slow-file", what: "This file took too long to read.", next: "It was left out." } }); }, ms);
    open.set(id, (x) => { clearTimeout(t); open.delete(id); ok(x); });
    reader().stdin!.write(JSON.stringify({ id, path, kind }) + "\n");
  });
  open.delete(id);
  last = setTimeout(closeReader, 60_000);
  last.unref();
  if (o.trouble) throw new Trouble(o.trouble.code, o.trouble.what, o.trouble.next);
  return o.pages ?? [];
}

export function closeReader(): void { p?.kill(); p = null; }
process.on("exit", closeReader);
