// Starting other programs: always a list of words, never a line for a shell.
import { spawn, execFile, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { places } from "./places.ts";

export function ask(cmd: string, args: string[], ms = 4000): Promise<string> {
  return new Promise((done) => {
    execFile(cmd, args, { timeout: ms, windowsHide: true, maxBuffer: 4_000_000 }, (_e, out) => done(String(out ?? "")));
  });
}

const alive = new Set<ChildProcess>();
/** Which programs run right now, on disk: if Nefas is ended by force, the next start finds what it left behind. */
const write = () => { try { writeFileSync(places.children, JSON.stringify([...alive].map((p) => ({ pid: p.pid, file: p.spawnfile, words: p.spawnargs.slice(-6) }))), { mode: 0o600 }); } catch { /* the folder is being deleted */ } };

export function begin(cmd: string, args: string[], env: Record<string, string> = {}, cwd?: string): ChildProcess {
  const { NODE_OPTIONS: _drop, ...rest } = process.env;
  const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true, cwd, env: { ...rest, ...env } });
  alive.add(p); write();
  const over = () => { if (alive.delete(p)) write(); };
  p.on("exit", over);
  p.on("error", over);
  return p;
}

/** A model that nobody uses any more can hold many gigabytes of memory. Only a program that still has our own words behind its name is ended. */
export async function sweep(): Promise<number> {
  let l: { pid: number; words: string[] }[] = [], n = 0;
  try { l = JSON.parse(readFileSync(places.children, "utf8")); } catch { return 0; }
  for (const c of Array.isArray(l) ? l : []) {
    if (!Number.isInteger(c.pid) || c.pid < 2 || !Array.isArray(c.words) || !c.words.length || [...alive].some((p) => p.pid === c.pid)) continue;
    const line = process.platform === "win32" ? await ask("powershell", ["-NoProfile", "-Command", `(Get-CimInstance Win32_Process -Filter 'ProcessId=${c.pid}').CommandLine`], 8000) : await ask("ps", ["-ww", "-o", "command=", "-p", String(c.pid)]);
    if (line.trim() && c.words.every((w) => line.includes(w))) try { process.kill(c.pid, "SIGKILL"); n++; } catch { /* gone in this moment */ }
  }
  write();
  return n;
}

export function end(p: ChildProcess | null | undefined): Promise<void> {
  if (!p || p.exitCode !== null || p.signalCode) return Promise.resolve();
  return new Promise((done) => {
    const hard = setTimeout(() => p.kill("SIGKILL"), 3000);
    p.once("exit", () => { clearTimeout(hard); done(); });
    p.kill();
  });
}

export const endAll = () => Promise.all([...alive].map(end));
process.on("exit", () => { for (const p of alive) try { p.kill("SIGKILL"); } catch { /* gone */ } });

/** Open an address in the person's browser, or a file in the program that belongs to it. */
export function openOutside(target: string): void {
  if (process.env.NEFAS_NO_OPEN === "1") return;
  const [cmd, args] = process.platform === "darwin" ? ["open", [target]] : process.platform === "win32" ? ["rundll32", ["url.dll,FileProtocolHandler", target]] : ["xdg-open", [target]];
  const p = spawn(cmd, args, { stdio: "ignore", detached: true, windowsHide: true });
  p.on("error", () => { /* no browser here: the address is printed anyway */ });
  p.unref();
}

const here = dirname(fileURLToPath(import.meta.url));
/** Nefas's own small helper programs: next to nefas.js in the package, .ts files (named from this folder) in the source tree. */
export const helper = (built: string, source: string) => (existsSync(join(here, built)) ? join(here, built) : join(here, source));

const NO_WAY_OUT = '(version 1)(allow default)(deny network-outbound (remote ip "*:*") (literal "/private/var/run/mDNSResponder"))(deny mach-lookup (global-name "com.apple.dnssd.service"))(allow network-outbound (remote ip "localhost:*"))';
let boxes: boolean | null = null;
/** On a Mac the engines run without a way to other computers. Inside another box the system does not allow a second one. */
export async function boxed(cmd: string, args: string[], rule = NO_WAY_OUT): Promise<[string, string[]]> {
  const box = "/usr/bin/sandbox-exec";
  if (process.platform !== "darwin") return [cmd, args];
  boxes ??= existsSync(box) && (await new Promise<boolean>((ok) => execFile(box, ["-p", "(version 1)(allow default)", "/usr/bin/true"], (e) => ok(!e))));
  return boxes ? [box, ["-p", rule, cmd, ...args]] : [cmd, args];
}
