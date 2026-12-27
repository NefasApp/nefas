// Looking at the computer: memory, processor, graphics, room on the disk. Only questions to the system, nothing leaves.
import { availableParallelism, cpus, platform, arch, release, totalmem } from "node:os";
import { readFile, readdir } from "node:fs/promises";
import { ask } from "../base/run.ts";
import { places } from "../base/places.ts";
import { pref } from "../base/prefs.ts";
import { roomFor } from "../parts/bring.ts";

export interface Graphics { name: string; memoryGB: number; shared: boolean }
export interface Machine {
  system: "Mac" | "Windows" | "Linux"; platform: string; arch: string; version: number;
  chip: string; cores: number; memoryGB: number; freeGB: number;
  graphics: Graphics | null; laptop: boolean;
}

const GIB = 1024 ** 3;

/** nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits */
export function readNvidia(out: string): Graphics | null {
  const best = out.split("\n").map((l) => l.split(",").map((x) => x.trim())).filter((p) => p.length === 2 && Number(p[1]) > 0).sort((a, b) => Number(b[1]) - Number(a[1]))[0];
  return best ? { name: best[0].replace(/^NVIDIA /, ""), memoryGB: Math.round(Number(best[1]) / 1024), shared: false } : null;
}

/** Name<TAB>bytes per line, from the Windows registry. */
export function readWindows(out: string): Graphics | null {
  const list = out.split(/\r?\n/).map((l) => l.split("\t")).filter((p) => p.length === 2 && p[0].trim()).map(([n, b]) => ({ name: n.trim().replace(/^(NVIDIA|AMD) /, ""), memoryGB: Math.round(Number(b) / GIB), shared: false }));
  const real = list.filter((g) => g.memoryGB >= 3 && !/\b(UHD|Iris|HD Graphics|Basic Display|Radeon\(TM\) Graphics)\b/i.test(g.name)).sort((a, b) => b.memoryGB - a.memoryGB)[0];
  return real ?? null;
}

const WINDOWS_ASK = "Get-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*' -ErrorAction SilentlyContinue | ForEach-Object { \"$($_.DriverDesc)`t$($_.'HardwareInformation.qwMemorySize')\" }";

async function graphicsOf(p: string, a: string, memoryGB: number, chip: string): Promise<Graphics | null> {
  if (p === "darwin") return a === "arm64" ? { name: chip, memoryGB, shared: true } : null;
  const nv = readNvidia(await ask("nvidia-smi", ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"]));
  if (nv) return nv;
  if (p === "win32") return readWindows(await ask("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_ASK], 8000));
  try {
    for (const d of (await readdir("/sys/class/drm")).filter((x) => /^card\d+$/.test(x))) {
      const b = Number(await readFile(`/sys/class/drm/${d}/device/mem_info_vram_total`, "utf8").catch(() => "0"));
      if (b >= 3 * GIB) return { name: "Radeon graphics", memoryGB: Math.round(b / GIB), shared: false };
    }
  } catch { /* no such folder */ }
  return null;
}

async function coresOf(p: string): Promise<number> {
  if (p === "darwin") {
    const out = (await ask("sysctl", ["-n", "hw.perflevel0.physicalcpu"])).trim() || (await ask("sysctl", ["-n", "hw.physicalcpu"])).trim();
    if (Number(out) > 0) return Number(out);
  }
  if (p === "linux") {
    const t = await readFile("/proc/cpuinfo", "utf8").catch(() => "");
    const set = new Set(t.split("\n\n").map((b) => `${b.match(/physical id\s*:\s*(\d+)/)?.[1]}/${b.match(/core id\s*:\s*(\d+)/)?.[1]}`).filter((x) => !x.includes("undefined")));
    if (set.size) return Math.min(set.size, availableParallelism());
  }
  return Math.max(1, Math.ceil(availableParallelism() / (arch() === "x64" ? 2 : 1)));
}

let seen: Machine | null = null;

export async function look(): Promise<Machine> {
  const { free } = await roomFor(places.home, 0);
  if (seen) return { ...seen, freeGB: Math.floor(free / 1e9) };
  const p = platform(), a = arch();
  const chip = (cpus()[0]?.model ?? "Processor").replace(/\((R|TM)\)|CPU|@.*$|\d+-Core Processor|with Radeon.*$/gi, "").replace(/\s+/g, " ").trim();
  let total = totalmem();
  if (p === "linux") {
    const cap = Number(await readFile("/sys/fs/cgroup/memory.max", "utf8").catch(() => "0"));
    if (cap > 0 && cap < total) total = cap;
  }
  // makers sell 16 GB, the system reports 15.7: show the number on the box
  const memoryGB = Math.max(1, Math.ceil(total / GIB / 2 - 0.15) * 2 || 1);
  const [graphics, cores] = await Promise.all([pref("graphics") === "off" ? null : graphicsOf(p, a, memoryGB, chip), coresOf(p)]);
  const laptop = p === "darwin" ? /book/i.test(await ask("sysctl", ["-n", "hw.model"])) || (await ask("pmset", ["-g", "batt"])).includes("InternalBattery") : p === "linux" ? (await readdir("/sys/class/power_supply").catch(() => [] as string[])).some((x) => x.startsWith("BAT")) : false;
  seen = { system: p === "darwin" ? "Mac" : p === "win32" ? "Windows" : "Linux", platform: p, arch: a, version: Number(release().split(".")[0]), chip, cores, memoryGB, freeGB: Math.floor(free / 1e9), graphics, laptop };
  return seen;
}

export const forgetLook = () => { seen = null; };
