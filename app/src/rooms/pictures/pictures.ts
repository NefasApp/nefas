// Pictures from words, made on this computer. Words in, picture out: there is no way to hand in a photo of somebody.
import { randomInt } from "node:crypto";
import { existsSync, readdirSync, statSync } from "node:fs";
import { chmod, copyFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";
import { release } from "node:os";
import { places } from "../../base/places.ts";
import { begin, boxed, end } from "../../base/run.ts";
import { pref } from "../../base/prefs.ts";
import { newId, row, rows, run } from "../../base/store.ts";
import { tell } from "../../base/events.ts";
import { isStop, plain, Trouble } from "../../base/trouble.ts";
import { look } from "../../machine/look.ts";
import { PAINTING, thisComputer } from "../../parts/engines.ts";
import { PICTURE_MODEL as M } from "../../parts/picture-parts.ts";
import { bringAll, installArchive, queue } from "../../parts/shelf.ts";
import { careful, look as wordsCheck } from "../../brain/careful.ts";
import { inLine, mood, rest, threads, wake } from "../../brain/runner.ts";
import { note } from "../../brain/engine.ts";
import { judgeWith } from "../answer.ts";

export interface Picture { id: string; prompt: string; file: string; width: number; height: number; seed: number; steps: number; model: string; took: number; made: number }
export interface Painting { id: string; prompt: string; width: number; height: number; seed: number; state: "waiting" | "reading" | "painting" | "finishing" | "done" | "failed" | "stopped"; step: number; steps: number; since: number; peek: number; left: number | null; what?: string; next?: string }

export const SHAPES = { square: [1, 1], wide: [3, 2], tall: [2, 3], banner: [16, 9], phone: [9, 16] } as const;
export const SIZES = { small: 512, medium: 768, large: 1024 } as const;
export type Shape = keyof typeof SHAPES;
export type Size = keyof typeof SIZES;

/** Same number of dots for every shape of one size; the engine wants sides that divide by 32. */
export function sides(shape: Shape, size: Size): [number, number] {
  const [a, b] = SHAPES[shape] ?? SHAPES.square, s = SIZES[size] ?? 768, k = Math.sqrt((s * s) / (a * b));
  return [Math.round((a * k) / 32) * 32, Math.round((b * k) / 32) * 32];
}

const home = () => join(places.engines, `painting-${PAINTING.version}`);
const brought = () => join(home(), PAINTING.program + (process.platform === "win32" ? ".exe" : ""));
const program = () => pref("pictureEngine") || brought();
const engineHere = () => (pref("pictureEngine") ? existsSync(pref("pictureEngine")) : existsSync(join(home(), "ready")) && existsSync(brought()));
const fileOf = (as: string) => { const p = M.parts.find((x) => x.as === as)!; return join(places.models, `picture-${p.as}${extname(p.file)}`); };
const here = (p: (typeof M.parts)[number]) => { try { return statSync(fileOf(p.as)).size === p.bytes; } catch { return false; } };

export function whyNot(computer = thisComputer(), systemMajor = Number(release().split(".")[0]), own = pref("pictureEngine")): string {
  if (own) return "";
  if (!PAINTING.archives[computer]) return `The picture engine has no ready version for ${computer === "darwin-x64" ? "Macs with an Intel processor" : "this kind of computer"}. Everything else in Nefas works here. If you built stable-diffusion.cpp yourself, put its place in Settings and Pictures will use it.`;
  if (computer === "darwin-arm64" && systemMajor < 25) return "The picture engine needs macOS 26 or newer. Everything else in Nefas works here.";
  return "";
}

export function pictureState() {
  const why = whyNot(), engine = engineHere() ? 0 : PAINTING.archives[thisComputer()]?.bytes ?? 0, files = M.parts.filter((p) => !here(p)).reduce((n, p) => n + p.bytes, 0);
  return { can: !why, why, ready: !why && engine + files === 0, bytes: engine + files, model: M.name, licence: M.licence, now: now ? view(now) : null, waiting: line.map(view), seconds: Object.fromEntries((Object.keys(SIZES) as Size[]).map((s) => [s, guess(...sides("square", s))])) };
}

export async function bringPictures(): Promise<void> {
  const why = whyNot();
  if (why) throw new Trouble("no-engine", why, "");
  const a = engineHere() ? null : PAINTING.archives[thisComputer()]!, files = M.parts.filter((p) => !here(p));
  await queue("pictures", "Pictures", (a?.bytes ?? 0) + files.reduce((n, p) => n + p.bytes, 0), async (l, s) => {
    if (a) {
      await installArchive(a, home(), l, s);
      await flatten(home());
    }
    await bringAll(l, files.map((p) => ({ url: `https://huggingface.co/${p.repo}/resolve/${p.revision}/${p.file}`, to: fileOf(p.as), bytes: p.bytes, sha256: p.sha256, label: M.name })), s, a?.bytes ?? 0);
  });
  tell("pictures");
}

/** The archives keep the program at different depths. It goes to the top, with its libraries, and may be run. */
async function flatten(at: string): Promise<void> {
  const name = basename(brought());
  const find = (d: string): string | null => { for (const e of readdirSync(d, { withFileTypes: true })) { if (e.isDirectory()) { const f = find(join(d, e.name)); if (f) return f; } else if (e.name === name) return join(d, e.name); } return null; };
  const f = find(at);
  if (!f) throw new Trouble("odd-archive", "The picture engine arrived without its program.", "Try again later.", 502);
  if (dirname(f) !== at) for (const e of readdirSync(dirname(f))) await rename(join(dirname(f), e), join(at, e));
  if (process.platform !== "win32") await chmod(join(at, name), 0o755);
}

export async function dropPictureParts(): Promise<void> { stopAll(); await Promise.all(M.parts.flatMap((p) => [rm(fileOf(p.as), { force: true }), rm(fileOf(p.as) + ".part", { force: true })])); await rm(home(), { recursive: true, force: true }); tell("pictures"); }

// ---- how long it takes: only what was measured on this very computer ----
function guess(w: number, h: number): number | null {
  const r = rows<{ took: number; px: number }>("SELECT took, width*height AS px FROM pictures ORDER BY made DESC LIMIT 8");
  if (!r.length) return null;
  const pace = r.map((x) => x.took / x.px).sort((a, b) => a - b)[r.length >> 1];
  return Math.round((pace * w * h) / 1000);
}

// ---- the easel: one picture at a time ----
type Job = Painting & { stop: AbortController; done: (p: Picture | null) => void };
const line: Job[] = [];
let now: Job | null = null;
const view = ({ stop: _s, done: _d, ...p }: Job): Painting => p;
const show = (j: Job) => tell("painting", { ...view(j) });
const peekFile = (id: string) => join(places.scratch, `${id}.peek.png`);

export interface Wish { prompt: string; shape?: Shape; size?: Size; seed?: number }

export async function paint(w: Wish): Promise<{ painting: Painting; finished: Promise<Picture | null> }> {
  const prompt = String(w.prompt ?? "").replace(/\s+/g, " ").trim();
  if (!prompt) throw new Trouble("empty", "There is no picture described yet.", "Write what you want to see.");
  if (prompt.length > 2000) throw new Trouble("too-long", "That is too long for one picture.", "Two or three sentences are enough.");
  if (!pictureState().ready) throw new Trouble("no-pictures", whyNot() || "Pictures is not here yet.", whyNot() ? "" : "Open Pictures and press Get it.", 409);
  if (line.length >= 20) throw new Trouble("busy", "Twenty pictures are waiting already.", "Let some finish first.", 429);
  // names, people and ages: words first, and where words cannot tell, the chat model is asked
  const f = wordsCheck(prompt, "picture");
  if (f && !f.sure && (pref("model") || mood().model)) await inLine(async () => careful(prompt, "picture", judgeWith(await wake())));
  else await careful(prompt, "picture", null);
  const [width, height] = sides(w.shape ?? "square", w.size ?? "medium");
  const seed = Number.isInteger(w.seed) && w.seed! >= 0 && w.seed! < 2 ** 31 ? w.seed! : randomInt(2 ** 31 - 1);
  let done!: (p: Picture | null) => void;
  const finished = new Promise<Picture | null>((ok) => { done = ok; });
  const j: Job = { id: newId(), prompt, width, height, seed, state: "waiting", step: 0, steps: M.steps, since: Date.now(), peek: 0, left: guess(width, height), stop: new AbortController(), done };
  line.push(j);
  show(j);
  void turn();
  return { painting: view(j), finished };
}

export function stopPainting(id: string): void {
  const j = now?.id === id ? now : line.find((x) => x.id === id);
  if (!j) return;
  j.stop.abort();
  if (j !== now) { line.splice(line.indexOf(j), 1); j.state = "stopped"; show(j); j.done(null); }
}
const stopAll = () => { for (const j of [...line, ...(now ? [now] : [])]) stopPainting(j.id); };

async function turn(): Promise<void> {
  if (now || !line.length) return;
  const j = (now = line.shift()!);
  let p: Picture | null = null;
  try { p = await inLine(() => work(j)); j.state = "done"; } catch (e) {
    if (j.stop.signal.aborted || isStop(e)) j.state = "stopped"; else { j.state = "failed"; ({ what: j.what, next: j.next } = plain(e)); }
  }
  now = null;
  show(j);
  j.done(p);
  await rm(peekFile(j.id), { force: true });
  tell("pictures");
  void turn();
}

async function work(j: Job): Promise<Picture> {
  j.stop.signal.throwIfAborted();
  const c = await look();
  // the chat model makes room, unless there is plenty
  if (c.memoryGB < 32) await rest();
  const words = join(places.scratch, `${j.id}.txt`), out = join(places.scratch, `${j.id}.png`), peek = peekFile(j.id);
  await mkdir(places.scratch, { recursive: true });
  // the words go in through a file, so that they do not stand in the list of running programs; <signs> mean something to the engine
  await writeFile(words, j.prompt.replace(/[<>]/g, " "), { mode: 0o600 });
  const args = ["--diffusion-model", fileOf("painter"), "--llm", fileOf("reader"), "--vae", fileOf("finisher"), "--taesd", fileOf("peeker"), "--taesd-preview-only", "--preview", "tae", "--preview-path", peek, "--preview-interval", "1",
    "--prompt-file", words, "--steps", String(M.steps), "--cfg-scale", "1", "--width", String(j.width), "--height", String(j.height), "--seed", String(j.seed), "--rng", "cpu", "--output", out, "--disable-image-metadata", "--threads", String(await threads()),
    ...(pref("graphics") === "off" ? ["--backend", "cpu"] : [])];
  let cmd = program(), all = args;
  if (cmd.endsWith(".mjs")) { all = [cmd, ...args]; cmd = process.execPath; }
  [cmd, all] = await boxed(cmd, all, "(version 1)(allow default)(deny network*)");
  j.state = "reading"; j.since = Date.now(); j.left = guess(j.width, j.height);
  show(j);
  const p = begin(cmd, all, process.platform === "linux" ? { LD_LIBRARY_PATH: dirname(program()) } : {});
  const stop = () => void end(p);
  j.stop.signal.addEventListener("abort", stop, { once: true });
  let log = "";
  const hear = (d: Buffer) => {
    const t = d.toString("utf8");
    log = (log + t).slice(-8000);
    const m = [...t.matchAll(/\|\s*(\d+)\/(\d+)\s*-\s*[\d.]+\s*(?:s\/it|it\/s)/g)].at(-1);
    if (m && Number(m[2]) === M.steps) { j.state = Number(m[1]) >= M.steps ? "finishing" : "painting"; j.step = Number(m[1]); j.peek = existsSync(peek) ? j.step : j.peek; if (j.left !== null) j.left = Math.max(1, (guess(j.width, j.height) ?? 0) - Math.round((Date.now() - j.since) / 1000)); show(j); }
  };
  p.stdout?.on("data", hear);
  p.stderr?.on("data", hear);
  const code = await new Promise<number | null>((ok) => { p.once("exit", (c) => ok(c)); p.once("error", () => ok(-1)); });
  j.stop.signal.removeEventListener("abort", stop);
  await rm(words, { force: true });
  j.stop.signal.throwIfAborted();
  if (code !== 0 || !existsSync(out)) {
    note(`\npicture failed (${code})\n${log.replaceAll(j.prompt, "...")}\n`);
    throw /alloc|out of memory|OutOfDeviceMemory/i.test(log) || code === null ? new Trouble("no-memory", "There was not enough free memory for this picture.", "Close other programs, or pick a smaller size.", 500) : new Trouble("picture-failed", "The picture engine stopped before the picture was done.", 'Try again, or pick a smaller size. "npx nefas doctor" can say more.', 500);
  }
  const file = `${j.id}.png`;
  await rename(out, join(places.pictures, file)).catch(async () => { await copyFile(out, join(places.pictures, file)); await rm(out, { force: true }); });
  const pic: Picture = { id: j.id, prompt: j.prompt, file, width: j.width, height: j.height, seed: j.seed, steps: M.steps, model: M.name, took: Date.now() - j.since, made: Date.now() };
  run("INSERT INTO pictures(id,prompt,file,width,height,seed,steps,model,took,made) VALUES(?,?,?,?,?,?,?,?,?,?)", pic.id, pic.prompt, pic.file, pic.width, pic.height, pic.seed, pic.steps, pic.model, pic.took, pic.made);
  return pic;
}

// ---- the wall ----
export const pictures = (before = Number.MAX_SAFE_INTEGER, most = 120) => rows<Picture>("SELECT * FROM pictures WHERE made < ? ORDER BY made DESC LIMIT ?", before, most);
export function picture(id: string): Picture {
  const p = row<Picture>("SELECT * FROM pictures WHERE id=?", id);
  if (!p) throw new Trouble("no-picture", "That picture is not here any more.", "", 404);
  return p;
}
export const pictureData = async (id: string) => readFile(join(places.pictures, basename(picture(id).file)));
export const peekData = async (id: string) => (/^[a-z0-9]+$/.test(id) ? readFile(peekFile(id)).catch(() => null) : null);
export async function dropPicture(id: string): Promise<void> { const p = picture(id); await rm(join(places.pictures, basename(p.file)), { force: true }); run("DELETE FROM pictures WHERE id=?", id); tell("pictures"); }
