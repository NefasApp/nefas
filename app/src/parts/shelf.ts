// The model shelf: the ones Nefas knows, the ones the person added, and which are here.
import { existsSync, readdirSync, statSync } from "node:fs";
import { open, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { makePlaces, places } from "../base/places.ts";
import { Trouble, isStop, plain } from "../base/trouble.ts";
import { tell } from "../base/events.ts";
import { pref, setPref } from "../base/prefs.ts";
import { goOutJson } from "../base/outside.ts";
import { bring, type Wanted } from "./bring.ts";
import { ANSWERING, thisComputer, type Archive } from "./engines.ts";
import { untar, unzip } from "./unpack.ts";
import KNOWN_LIST from "./models.json" with { type: "json" };

export interface Part { file: string; bytes: number; sha256: string }
export interface Model extends Part {
  id: string; name: string; maker: string; says: string; repo: string; revision: string; eyes?: Part; licence: string;
  memoryGB: number; touchGB: number; rank: number; longest: number; warmth: number; topP: number; topK: number; own?: boolean; path?: string; remote?: string;
}

export const KNOWN = KNOWN_LIST as Model[];
const ownFile = () => join(places.models, "own.json");

export async function ownModels(): Promise<Model[]> {
  try { return (JSON.parse(await readFile(ownFile(), "utf8")) as Model[]).map((m) => ({ ...m, own: true })); } catch { return []; }
}
const saveOwn = (l: Model[]) => writeFile(ownFile(), JSON.stringify(l, null, 2), { mode: 0o600 });

export const allModels = async () => [...KNOWN, ...(await ownModels())];
export async function model(id: string): Promise<Model> {
  const m = (await allModels()).find((x) => x.id === id);
  if (!m) throw new Trouble("no-such-model", "That model is not on the shelf.", "Pick one from the list.", 404);
  return m;
}

export const fileOf = (m: Model) => m.path ?? join(places.models, m.file);
export const eyesOf = (m: Model) => (m.eyes ? join(places.models, `${m.id}.eyes.gguf`) : null);
const sizeIs = (p: string, n: number) => { try { return statSync(p).size === n; } catch { return false; } };
export const isHere = (m: Model) => sizeIs(fileOf(m), m.bytes);
export const hasEyes = (m: Model) => !!m.eyes && sizeIs(eyesOf(m)!, m.eyes.bytes);

const address = (m: Model, file: string) => `https://huggingface.co/${m.repo}/resolve/${m.revision}/${file.split("/").map(encodeURIComponent).join("/")}`;

// ---- one download at a time, the rest wait their turn ----
export interface Load { id: string; label: string; have: number; all: number; pace: number; state: "waiting" | "loading" | "checking" | "stopped" | "failed" | "done"; what?: string; next?: string }
const loads = new Map<string, Load & { stop: AbortController; work: (l: Load, s: AbortSignal) => Promise<void> }>();
let busy = false;

export const loadList = (): Load[] => [...loads.values()].map(({ stop: _s, work: _w, ...l }) => l);

function show(l: Load): void {
  const { id, label, have, all, pace, state, what, next } = l;
  tell("download", { id, label, have, all, pace, state, what, next });
}

export function queue(id: string, label: string, all: number, work: (l: Load, s: AbortSignal) => Promise<void>): Promise<void> {
  const old = loads.get(id);
  if (!old || ["failed", "stopped", "done"].includes(old.state)) loads.set(id, { id, label, have: old?.have ?? 0, all, pace: 0, state: "waiting", stop: new AbortController(), work });
  show(loads.get(id)!);
  void turn();
  return new Promise((ok, no) => {
    const t = setInterval(() => {
      const l = loads.get(id);
      if (!l || l.state === "stopped") { clearInterval(t); no(new Trouble("stopped", "The download was stopped.", "Press Continue to go on where it stopped.")); }
      else if (l.state === "done") { clearInterval(t); ok(); }
      else if (l.state === "failed") { clearInterval(t); no(new Trouble("download-failed", l.what ?? "The download failed.", l.next ?? "Try again.", 502)); }
    }, 60);
  });
}

async function turn(): Promise<void> {
  if (busy) return;
  const l = [...loads.values()].find((x) => x.state === "waiting");
  if (!l) return;
  busy = true;
  l.state = "loading";
  show(l);
  try {
    await l.work(l, l.stop.signal);
    l.state = "done"; l.have = l.all; l.pace = 0;
  } catch (e) {
    if (l.stop.signal.aborted || isStop(e)) l.state = "stopped";
    else { l.state = "failed"; ({ what: l.what, next: l.next } = plain(e)); }
  }
  busy = false;
  show(l);
  void turn();
}

export function stopLoad(id: string): void {
  const l = loads.get(id);
  if (!l) return;
  l.stop.abort();
  if (l.state === "waiting") l.state = "stopped";
  show(l);
}

/** Several files counted as one download. */
export async function bringAll(l: Load, list: Wanted[], signal: AbortSignal, before = 0): Promise<void> {
  for (const w of list) {
    await bring(w, (have, _all, pace) => { l.have = before + have; l.pace = pace; l.state = have === w.bytes && pace === 0 ? "checking" : "loading"; show(l); }, signal);
    before += w.bytes;
  }
}

// ---- engines ----
export async function installArchive(a: Archive, into: string, l: Load, signal: AbortSignal, before = 0): Promise<void> {
  const mark = join(into, "ready");
  const want = a.sha256 ?? a.sha512!;
  if (existsSync(mark) && (await readFile(mark, "utf8")) === want) return;
  const at = join(places.scratch, basename(new URL(a.url).pathname));
  await bring({ url: a.url, to: at, bytes: a.bytes, sha256: a.sha256, sha512: a.sha512, label: "the engine" }, (have, _all, pace) => { l.have = before + have; l.pace = pace; show(l); }, signal);
  await rm(into, { recursive: true, force: true });
  await mkdir(into, { recursive: true });
  if (a.kind === "zip") await unzip(at, into); else await untar(at, into, a.inner);
  await writeFile(mark, want);
  await rm(at, { force: true });
}

export const answeringHome = () => join(places.engines, `answering-${ANSWERING.version}`);
/** NEFAS_ENGINE: somebody's own llama-server (or the stand-in the tests use) instead of the one Nefas brings. */
export const answeringProgram = () => process.env.NEFAS_ENGINE || join(answeringHome(), ANSWERING.program + (process.platform === "win32" ? ".exe" : ""));
export const answeringReady = () => (process.env.NEFAS_ENGINE ? existsSync(process.env.NEFAS_ENGINE) : existsSync(join(answeringHome(), "ready")) && existsSync(answeringProgram()));

export function answeringArchive(): Archive {
  const a = ANSWERING.archives[thisComputer()];
  if (!a) throw new Trouble("no-engine", `There is no ready engine for this kind of computer (${thisComputer()}).`, "Nefas runs on Mac, Windows and Linux with a normal 64 bit processor.");
  return a;
}

// ---- models ----
export async function bringModel(id: string, withEyes = false): Promise<void> {
  const m = await model(id);
  if (m.path) throw new Trouble("own-file", "This model is a file on your own disk.", "There is nothing to download.");
  const eng = answeringReady() ? null : answeringArchive();
  const list: Wanted[] = [];
  if (!isHere(m)) list.push({ url: address(m, m.remote ?? m.file), to: fileOf(m), bytes: m.bytes, sha256: m.sha256, label: m.name });
  if (withEyes && m.eyes && !hasEyes(m)) list.push({ url: address(m, m.eyes.file), to: eyesOf(m)!, bytes: m.eyes.bytes, sha256: m.eyes.sha256, label: `the eyes of ${m.name}` });
  const all = (eng?.bytes ?? 0) + list.reduce((n, w) => n + w.bytes, 0);
  await queue(id, m.name, all, async (l, s) => {
    if (eng) await installArchive(eng, answeringHome(), l, s);
    const at = eng?.bytes ?? 0;
    let before = at;
    for (const w of list) {
      await bring(w, (have, _a, pace) => { l.have = before + have; l.pace = pace; l.state = have === w.bytes ? "checking" : "loading"; show(l); }, s);
      before += w.bytes;
    }
    if (!pref("model")) setPref("model", id);
  });
  tell("shelf");
}

export async function removeModel(id: string): Promise<void> {
  const m = await model(id);
  stopLoad(id);
  loads.delete(id);
  if (!m.path) { await rm(fileOf(m), { force: true }); await rm(fileOf(m) + ".part", { force: true }); }
  const e = eyesOf(m);
  if (e) { await rm(e, { force: true }); await rm(e + ".part", { force: true }); }
  if (m.own) await saveOwn((await ownModels()).filter((x) => x.id !== id));
  if (pref("model") === id) setPref("model", (await allModels()).find((x) => isHere(x))?.id ?? null);
  tell("shelf");
}

// ---- adding one by hand ----
export async function looksLikeModel(path: string): Promise<{ bytes: number }> {
  const f = await open(path, "r").catch(() => { throw new Trouble("no-file", "There is no file at that place.", "Check the path. It has to end in .gguf."); });
  try {
    const st = await f.stat();
    const h = Buffer.alloc(24);
    if (st.isFile()) await f.read(h, 0, 24, 0);
    const tensors = Number(h.readBigUInt64LE(8)), notes = Number(h.readBigUInt64LE(16));
    if (h.toString("latin1", 0, 4) !== "GGUF" || h.readUInt32LE(4) < 2 || h.readUInt32LE(4) > 3 || tensors < 1 || tensors > 100_000 || notes > 100_000 || st.size < 1_000_000)
      throw new Trouble("not-a-model", "That file is not a model Nefas can run.", "Look for a file that ends in .gguf.");
    return { bytes: st.size };
  } finally { await f.close(); }
}

const slug = (s: string) => s.toLowerCase().replace(/\.gguf$/, "").replace(/[^a-z0-9.]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "model";
const nice = (s: string) => basename(s).replace(/\.gguf$/i, "").replace(/[-_]+/g, " ").slice(0, 60);

async function put(m: Omit<Model, "id">): Promise<Model> {
  const have = await allModels();
  const start = slug(m.name);
  let id = start;
  for (let i = 2; have.some((x) => x.id === id); i++) id = `${start}-${i}`;
  const full = { ...m, id, own: true };
  makePlaces();
  await saveOwn([...(await ownModels()), full]);
  tell("shelf");
  return full;
}

const guess = (bytes: number) => ({ memoryGB: [8, 16, 24, 32, 48, 64, 96, 128].find((g) => g * 0.62 > bytes / 1e9 + 1) ?? 192, touchGB: bytes / 1e9, rank: 0, longest: 32768, warmth: 0.8, topP: 0.95, topK: 40 });

export async function addFromDisk(path: string): Promise<Model> {
  const p = resolve(path.trim().replace(/^["']|["']$/g, ""));
  const { bytes } = await looksLikeModel(p);
  const old = (await ownModels()).find((m) => m.path === p);
  return old ?? put({ name: nice(p), maker: "Added by you", says: "A file from your own disk.", repo: "", revision: "", file: basename(p), bytes, sha256: "", licence: "See where you got it", path: p, ...guess(bytes) });
}

interface HubFile { rfilename: string; size?: number; lfs?: { sha256?: string; size?: number } }

/** "owner/name" or a Hugging Face link. Without a file name it answers with the files there are. */
export async function lookOnHub(text: string): Promise<{ repo: string; revision: string; licence: string; files: Part[]; file?: string }> {
  const t = text.trim().replace(/^https?:\/\/(www\.)?(huggingface\.co|hf\.co)\//, "").replace(/[?#].*$/, "");
  const m = t.match(/^([\w.-]+\/[\w.-]+)(?:\/(?:resolve|blob)\/[^/]+\/(.+\.gguf))?\/?$/);
  if (!m) throw new Trouble("bad-address", "That is not a model address.", "Paste a Hugging Face link, or owner/name.");
  const d = await goOutJson<{ sha: string; siblings: HubFile[]; cardData?: { license?: string }; gated?: unknown }>(`https://huggingface.co/api/models/${m[1]}?blobs=true`, { why: "look-up", what: `the file list of ${m[1]}` });
  if (d.gated) throw new Trouble("needs-account", "This model asks for an account before it can be downloaded.", "Pick another copy, or download it yourself and add the file from your disk.");
  const files = d.siblings.filter((s) => /\.gguf$/i.test(s.rfilename) && !/mmproj|imatrix|-\d{5}-of-\d{5}/i.test(s.rfilename) && s.lfs?.sha256).map((s) => ({ file: s.rfilename, bytes: s.lfs!.size ?? s.size ?? 0, sha256: s.lfs!.sha256! })).filter((f) => f.bytes > 0).sort((a, b) => a.bytes - b.bytes);
  if (!files.length) throw new Trouble("no-gguf", "There is no single .gguf file in that place.", "Look for a repository with GGUF in its name.");
  return { repo: m[1], revision: d.sha, licence: d.cardData?.license ?? "not stated", files, file: m[2] ? decodeURIComponent(m[2]) : undefined };
}

export async function addFromHub(text: string, file: string): Promise<Model> {
  const h = await lookOnHub(text);
  const f = h.files.find((x) => x.file === file);
  if (!f) throw new Trouble("no-file", "That file is not there.", "Pick one from the list.");
  const saved = `${slug(h.repo)}--${slug(basename(f.file))}.gguf`;
  const all = await allModels();
  const old = all.find((m) => m.sha256 === f.sha256);
  if (old) return old;
  return put({ name: nice(f.file), maker: h.repo.split("/")[0], says: "Added by you from Hugging Face.", repo: h.repo, revision: h.revision, file: saved, bytes: f.bytes, sha256: f.sha256, licence: h.licence, ...guess(f.bytes), remote: f.file });
}

/** Copies left behind by other programs or an interrupted download, for the storage page. */
export function strayParts(): string[] {
  try { return readdirSync(places.models).filter((f) => f.endsWith(".part")); } catch { return []; }
}
