// Which model is awake. One at a time, woken when somebody asks, put to sleep after a while so the memory is free again.
import { availableParallelism } from "node:os";
import { look } from "../machine/look.ts";
import { roomTokens } from "../machine/fit.ts";
import { answeringProgram, answeringReady, bringModel, eyesOf, fileOf, hasEyes, isHere, looksLikeModel, model, type Model } from "../parts/shelf.ts";
import { pref, setPref } from "../base/prefs.ts";
import { tell } from "../base/events.ts";
import { Trouble, plain } from "../base/trouble.ts";
import { Engine } from "./engine.ts";
import { eventsOf, inside, insideJson } from "../base/inside.ts";
import { hasRead, putAway, reading, somethingElse, takeBack } from "./kept.ts";
import { places } from "../base/places.ts";
import { mkdirSync } from "node:fs";

export interface Line { role: "system" | "user" | "assistant"; content: string | Block[] }
export type Block = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
export interface Awake { model: Model; engine: Engine; tokens: number; eyes: boolean }
export type Sleepy = { state: "resting" | "waking" | "awake" | "failed"; model: string | null; tokens: number; eyes: boolean; what?: string; next?: string };

let now: Awake | null = null;
let status: Sleepy = { state: "resting", model: null, tokens: 0, eyes: false };
let chain: Promise<unknown> = Promise.resolve();
let using = 0, idle: NodeJS.Timeout | null = null;

export const mood = () => status;
function set(s: Sleepy) { status = s; tell("model", { ...s }); }

/** One after the other: two questions never fight over the memory. */
export function inLine<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.catch(() => {});
  return next;
}

export async function threads(): Promise<number> {
  const own = pref("threads");
  if (own > 0) return own;
  const c = await look();
  return Math.max(1, Math.min(c.cores > 4 ? c.cores - 1 : c.cores, availableParallelism()));
}

export async function pickModel(id?: string | null): Promise<Model> {
  const want = id || pref("model");
  if (!want) throw new Trouble("no-model", "No model is here yet.", "Open Models and download the one that fits this computer.", 409);
  const m = await model(want);
  if (!isHere(m)) throw new Trouble("not-here", `${m.name} is not on this computer yet.`, "Download it in Models first.", 409);
  return m;
}

/** Call inside inLine. */
export async function wake(id?: string | null, signal?: AbortSignal): Promise<Awake> {
  const m = await pickModel(id);
  if (!answeringReady()) await bringModel(m.id);
  if (now && now.model.id === m.id && now.engine.alive && now.eyes === hasEyes(m)) return now;
  await rest();
  set({ state: "waking", model: m.id, tokens: 0, eyes: hasEyes(m) });
  try {
    await looksLikeModel(fileOf(m));
    const c = await look();
    const tokens = Math.min(pref("memoryRoom") || roomTokens(c, m), m.longest);
    const t = String(await threads());
    const off = pref("graphics") === "off";
    const args = ["-m", fileOf(m), "-c", String(tokens), "-np", "1", "-t", t, "-tb", t, "--jinja", "-cram", "256", "--no-warmup", "-lv", "2",
      ...(off ? ["--device", "none", "--no-mmproj-offload"] : []), ...(hasEyes(m) ? ["-mm", eyesOf(m)!, "--image-max-tokens", "1024"] : ["--no-mmproj"])];
    mkdirSync(places.read, { recursive: true, mode: 0o700 });
    const engine = new Engine(answeringProgram(), [...args, "--slot-save-path", places.read]);
    await engine.start(signal);
    const props = await insideJson<{ default_generation_settings?: { n_ctx?: number } }>(engine.port, "/props", { secret: engine.secret });
    now = { model: m, engine, tokens: props.data.default_generation_settings?.n_ctx ?? tokens, eyes: hasEyes(m) };
    engine.onGone = (why) => { if (now?.engine === engine) { now = null; set({ state: "failed", model: m.id, tokens: 0, eyes: false, what: why.what, next: why.next }); } };
    set({ state: "awake", model: m.id, tokens: now.tokens, eyes: now.eyes });
    if (!pref("model")) setPref("model", m.id);
    return now;
  } catch (e) {
    now = null;
    if (signal?.aborted) set({ state: "resting", model: null, tokens: 0, eyes: false });
    else { const p = plain(e); set({ state: "failed", model: m.id, tokens: 0, eyes: false, what: p.what, next: p.next }); }
    throw e;
  }
}

export async function rest(): Promise<void> {
  const a = now;
  if (a) await putAway();
  now = null;
  if (idle) clearTimeout(idle);
  if (a) { await a.engine.stop(); set({ state: "resting", model: null, tokens: 0, eyes: false }); }
}

function busy(): () => void {
  using++;
  if (idle) clearTimeout(idle);
  return () => {
    using--;
    if (idle) clearTimeout(idle);
    const min = pref("idleMinutes");
    if (!using && min > 0) { idle = setTimeout(() => { if (!using) void inLine(rest); }, min * 60_000); idle.unref(); }
  };
}

export interface Wish {
  lines: Line[]; think?: boolean; max?: number; warmth?: number; topP?: number; stop?: string[]; seed?: number;
  /** The chat these lines are. Everything else is a side question. */
  chat?: string;
  shape?: Record<string, unknown>; signal?: AbortSignal; onText?: (t: string) => void; onThought?: (t: string) => void; onStart?: () => void;
}
export interface Answer { text: string; thought: string; pace: number; asked: number; said: number; /** How many tokens of the question had to be read. The rest the model still knew. */ read: number; ended: "done" | "long" | "looped" }

export class TooLong extends Error { constructor() { super("too long"); } }

export function bodyFor(m: Model, w: Wish): Record<string, unknown> {
  return {
    messages: w.lines, stream: true, stream_options: { include_usage: true }, cache_prompt: true, temperature: w.warmth ?? m.warmth, top_p: w.topP ?? m.topP, top_k: m.topK, min_p: 0,
    ...(w.max ? { max_tokens: w.max } : {}), ...(w.stop?.length ? { stop: w.stop } : {}), ...(w.seed === undefined ? {} : { seed: w.seed }),
    chat_template_kwargs: { enable_thinking: !!w.think }, reasoning_format: "deepseek", ...(w.think ? {} : { reasoning_budget: 0 }),
    ...(w.shape ? { response_format: { type: "json_schema", json_schema: { name: "answer", strict: true, schema: w.shape } } } : {}),
  };
}

/** A small model can get stuck and write the same words for ever. True when the end of the text is one piece, repeated at least 40 times and over 3000 signs. */
export function looping(t: string): boolean {
  for (let p = 1; p <= 400; p++) {
    const from = t.length - Math.max(3000, p * 40);
    if (from < p) return false;
    let i = t.length - 1;
    while (i >= from && t[i] === t[i - p]) i--;
    if (i < from) return true;
  }
  return false;
}
const SILENT = 120_000;

/** Ask the awake model. */
export async function say(a: Awake, w: Wish): Promise<Answer> {
  const done = busy();
  let silent = false, heard = 0, watch: NodeJS.Timeout | null = null;
  try {
    if (w.chat) await takeBack(w.chat, a); else await somethingElse();
    w.signal?.throwIfAborted();
    reading();
    const res = await inside(a.engine.port, "/v1/chat/completions", { secret: a.engine.secret, body: bodyFor(a.model, w), signal: w.signal });
    if (res.statusCode !== 200) {
      const parts: Buffer[] = [];
      for await (const c of res) parts.push(c as Buffer);
      const t = Buffer.concat(parts).toString("utf8");
      if (/exceed_context_size|context size|too long/i.test(t)) throw new TooLong();
      throw new Trouble("engine-said-no", "The model could not work with that.", `Try again, or start a new chat. (${t.slice(0, 160)})`, 500);
    }
    const out: Answer = { text: "", thought: "", pace: 0, asked: 0, said: 0, read: 0, ended: "done" };
    let started = false, looked = 0;
    watch = setInterval(() => { if (heard && Date.now() - heard > SILENT) { silent = true; res.destroy(new Error("silent")); } }, 5000);
    for await (const e of eventsOf(res) as AsyncGenerator<{ error?: { message?: string }; choices?: { delta?: { content?: string; reasoning_content?: string }; finish_reason?: string }[]; usage?: { prompt_tokens: number; completion_tokens: number }; timings?: { predicted_per_second?: number; prompt_n?: number } }>) {
      if (e.error) { if (/context/i.test(e.error.message ?? "")) throw new TooLong(); throw new Trouble("engine-said-no", "The model stopped in the middle.", "Try again.", 500); }
      const c = e.choices?.[0];
      heard = Date.now();
      if (!started && c?.delta && (c.delta.content || c.delta.reasoning_content)) { started = true; w.onStart?.(); }
      if (c?.delta?.reasoning_content) { out.thought += c.delta.reasoning_content; w.onThought?.(c.delta.reasoning_content); }
      if (c?.delta?.content) { out.text += c.delta.content; w.onText?.(c.delta.content); }
      if (c?.finish_reason === "length") out.ended = "long";
      if (out.text.length + out.thought.length > looked + 500) { looked = out.text.length + out.thought.length; if (looping(out.text) || looping(out.thought)) { out.ended = "looped"; break; } }
      if (e.usage) { out.asked = e.usage.prompt_tokens; out.said = e.usage.completion_tokens; }
      if (e.timings?.predicted_per_second) out.pace = e.timings.predicted_per_second;
      if (e.timings?.prompt_n !== undefined) out.read = e.timings.prompt_n;
    }
    if (w.chat) hasRead(w.chat, a, out.asked + out.said);
    return out;
  } catch (e) {
    // stopped by hand: what it had read until then still counts
    if (w.chat && heard && w.signal?.aborted && a.engine.alive) hasRead(w.chat, a, Math.round(JSON.stringify(w.lines.map((l) => (typeof l.content === "string" ? l.content : ""))).length / 4));
    if (silent && !w.signal?.aborted) { await rest(); throw new Trouble("engine-stopped", "The model went silent in the middle of the answer.", "Try again. If it keeps happening, pick a smaller model.", 500); }
    if (!a.engine.alive && !w.signal?.aborted && !(e instanceof TooLong)) throw e instanceof Trouble ? e : new Trouble("engine-stopped", "The model stopped in the middle of the answer.", "Try again. If it keeps happening, pick a smaller model.", 500);
    throw e;
  } finally { if (watch) clearInterval(watch); done(); }
}

/** How many tokens a text takes for the awake model. */
export async function count(a: Awake, text: string): Promise<number> {
  const r = await insideJson<{ tokens?: number[] }>(a.engine.port, "/tokenize", { secret: a.engine.secret, body: { content: text } });
  return r.data.tokens?.length ?? Math.ceil(text.length / 3);
}

/** An answer in a fixed JSON shape. The engine itself makes any other shape impossible. */
export async function shaped<T>(a: Awake, w: Omit<Wish, "shape" | "think"> & { shape: Record<string, unknown> }): Promise<T> {
  const r = await say(a, { warmth: 0.2, ...w, think: false });
  try { return JSON.parse(r.text) as T; } catch { throw new Trouble("odd-shape", "The model's answer was cut off.", "Try again with a smaller request, or pick a bigger model.", 500); }
}
