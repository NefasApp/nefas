// The address for your own code. The chat part has the shape most tools already speak; the rest is Nefas's own.
// It can ask, read the folders that were picked, make pictures and propose tasks. It cannot say yes to a task.
import { listen } from "../base/events.ts";
import { pref } from "../base/prefs.ts";
import { eventsOf, inside } from "../base/inside.ts";
import { newId } from "../base/store.ts";
import { Trouble } from "../base/trouble.ts";
import { careful, HOUSE_RULES, look as wordsCheck, QUESTION, refusal } from "../brain/careful.ts";
import { FINDER, finderHere, meanings } from "../brain/meaning.ts";
import { bodyFor, inLine, wake, type Awake, type Block, type Line } from "../brain/runner.ts";
import { allModels, isHere } from "../parts/shelf.ts";
import { ask, follow, judgeWith } from "../rooms/answer.ts";
import * as chats from "../rooms/chats.ts";
import { characters } from "../rooms/characters.ts";
import { shelves } from "../rooms/files/shelves.ts";
import { paint, picture, pictureData, type Shape, type Size } from "../rooms/pictures/pictures.ts";
import { propose, task, type Task } from "../rooms/tasks/tasks.ts";
import { need, num, Raw, text, yesNo, type Call, type Out } from "./desk.ts";

/** Sent as server-sent events: `data: {...}`, and `[DONE]` at the end where tools expect it. */
export class Events { readonly from: AsyncGenerator<unknown>; readonly done: boolean; constructor(from: AsyncGenerator<unknown>, done = false) { this.from = from; this.done = done; } }

const PASS = ["max_tokens", "max_completion_tokens", "temperature", "top_p", "top_k", "min_p", "stop", "seed", "frequency_penalty", "presence_penalty", "repeat_penalty", "logit_bias", "response_format", "tools", "tool_choice", "parallel_tool_calls", "n_predict", "grammar", "json_schema", "logprobs", "top_logprobs"];
const textOf = (c: unknown): string => (typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => (x as { text?: string })?.text ?? "").join("\n") : "");

async function which(name: unknown): Promise<string | null> {
  if (name === undefined || name === "" || name === "nefas" || name === "default") return null;
  const here = (await allModels()).filter(isHere), m = here.find((x) => x.id === name);
  if (!m) throw new Trouble("no-such-model", `There is no model called "${String(name).slice(0, 80)}" on this computer.`, here.length ? `Use one of these: ${here.map((x) => x.id).join(", ")}. Or leave the name out.` : "Download one in Nefas first.", 404);
  return m.id;
}

interface Chunk { choices?: { index?: number; delta?: { content?: string | null; [k: string]: unknown }; finish_reason?: string | null }[]; error?: { message?: string }; [k: string]: unknown }

export async function completions(c: Call): Promise<Out> {
  const b = c.body, id = await which(b.model);
  if (!Array.isArray(b.messages) || !b.messages.length || b.messages.length > 2000) throw new Trouble("missing", '"messages" is missing.', "Send a list with at least one message.");
  const messages = b.messages as { role: string; content: unknown }[];
  const users = messages.filter((m) => m?.role === "user").map((m) => textOf(m.content)), last = users.at(-1) ?? "", around = [...messages.filter((m) => m?.role === "system" || m?.role === "developer").map((m) => textOf(m.content)), ...users.slice(-4, -1)].join("\n").slice(-20_000);
  const lines = [{ role: "system", content: [HOUSE_RULES, ...messages.filter((m) => m?.role === "system" || m?.role === "developer").map((m) => textOf(m.content))].join("\n\n") }, ...messages.filter((m) => m && m.role !== "system" && m.role !== "developer")] as Line[];
  const think = !!yesNo((b.chat_template_kwargs as { enable_thinking?: boolean })?.enable_thinking) || ["low", "medium", "high"].includes(String(b.reasoning_effort));

  const name = `chatcmpl-${newId()}`;
  let model = "";
  async function* run(a: Awake): AsyncGenerator<Chunk> {
    model = a.model.id;
    const judge = judgeWith(a, c.signal);
    await careful(last, "question", judge, around);
    if (lines.some((l) => Array.isArray(l.content) && (l.content as Block[]).some((x) => x.type === "image_url" && !/^data:image\//.test(x.image_url?.url ?? "")))) throw new Trouble("bad-picture", "Pictures have to be sent as data addresses.", 'Send "data:image/png;base64,..." instead of a link.');
    const body = { ...bodyFor(a.model, { lines, think }), ...Object.fromEntries(PASS.filter((k) => b[k] !== undefined).map((k) => [k, b[k]])) };
    const res = await inside(a.engine.port, "/v1/chat/completions", { secret: a.engine.secret, body, signal: c.signal });
    if (res.statusCode !== 200) { const p: Buffer[] = []; for await (const x of res) p.push(x as Buffer); const t = Buffer.concat(p).toString(); throw new Trouble(/context/i.test(t) ? "too-long" : "engine-said-no", /context/i.test(t) ? "This does not fit in the model's memory." : "The model could not work with that.", t.slice(0, 200), 400); }
    let out = "";
    const held: Chunk[] = [];
    for await (const e of eventsOf(res) as AsyncGenerator<Chunk>) {
      if (e.error) throw new Trouble("engine-said-no", "The model stopped in the middle.", String(e.error.message).slice(0, 200), 500);
      const n: Chunk = { ...e, id: name, model };
      delete n.timings; delete n.system_fingerprint;
      out += e.choices?.[0]?.delta?.content ?? "";
      if (held.length || wordsCheck(out.slice(-1200), "answer")) held.push(n); else yield n;
    }
    if (held.length) { const f = wordsCheck(out, "answer"); if (f && (await judge(QUESTION[f.rule], out).catch(() => true))) throw refusal(f.rule); yield* held; }
  }
  const all = locked((s) => wake(id, s), run, c.signal);
  if (b.stream === true) {
    const usage = (b.stream_options as { include_usage?: boolean })?.include_usage;
    // the first piece is waited for, so that a refusal or a missing model is a plain error and not a broken stream
    const first = await all.next();
    return new Events((async function* () { if (!first.done) yield first.value; for await (const x of all) if (x.choices?.length || usage) yield x; })(), true);
  }
  const msg: Record<string, unknown> = { role: "assistant", content: "" }, calls: { id?: string; type?: string; function: { name: string; arguments: string } }[] = [];
  let finish: string | null = null, usage: unknown, thought = "";
  for await (const x of all) {
    const d = x.choices?.[0]?.delta as { content?: string; reasoning_content?: string; tool_calls?: { index: number; id?: string; type?: string; function?: { name?: string; arguments?: string } }[] } | undefined;
    if (d?.content) msg.content += d.content;
    if (d?.reasoning_content) thought += d.reasoning_content;
    for (const t of d?.tool_calls ?? []) { const k = (calls[t.index] ??= { id: t.id, type: "function", function: { name: "", arguments: "" } }); k.function.name += t.function?.name ?? ""; k.function.arguments += t.function?.arguments ?? ""; if (t.id) k.id = t.id; }
    finish = x.choices?.[0]?.finish_reason ?? finish;
    usage = x.usage ?? usage;
  }
  if (thought) msg.reasoning_content = thought;
  if (calls.length) msg.tool_calls = calls;
  return { id: name, object: "chat.completion", created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, message: msg, finish_reason: finish ?? "stop" }], usage };
}

/** Holds the model for as long as somebody is reading the answer, and lets go when they stop. */
async function* locked<T>(open: (s: AbortSignal) => Promise<Awake>, run: (a: Awake) => AsyncGenerator<T>, signal: AbortSignal): AsyncGenerator<T> {
  let free!: () => void, ready!: (a: Awake) => void, bad!: (e: unknown) => void;
  const held = new Promise<void>((ok) => { free = ok; }), got = new Promise<Awake>((ok, no) => { ready = ok; bad = no; });
  void inLine(async () => { try { signal.throwIfAborted(); ready(await open(signal)); await held; } catch (e) { bad(e); } });
  try { yield* run(await got); } finally { free(); }
}

const shown = (t: Task) => ({ id: t.id, state: t.state, folder: t.folder, wish: t.wish, says: t.plan.says, changes: t.plan.changes.map(({ n, do: d, from, to, text: x }) => ({ n, do: d, from, to, text: x })), notes: t.plan.notes, trouble: t.what ? { what: t.what, next: t.next } : undefined, open: "Open Nefas, go to Tasks and press yes there. A program cannot do it for you." });

async function settle(id: string, signal: AbortSignal): Promise<Task> {
  if (task(id).state !== "planning") return task(id);
  await new Promise<void>((ok) => { const off = listen((e) => { if (e.kind === "task" && e.id === id && e.state !== "planning") { off(); ok(); } }); signal.addEventListener("abort", () => { off(); ok(); }, { once: true }); });
  return task(id);
}

export async function v1(c: Call): Promise<Out | Events> {
  const [first, second] = c.path.split("/").filter(Boolean), line = `${c.method} ${c.path}`, b = c.body;
  if (line === "POST /chat/completions") return completions(c);
  if (line === "GET /models") return { object: "list", data: (await allModels()).filter(isHere).map((m) => ({ id: m.id, object: "model", created: 0, owned_by: m.maker, name: m.name, licence: m.licence })) };
  if (line === "POST /embeddings") {
    const input = typeof b.input === "string" ? [b.input] : Array.isArray(b.input) ? b.input.map(String) : [];
    if (!input.length || input.length > 2048) throw new Trouble("missing", '"input" is missing.', "Send a text or a list of texts.");
    if (!finderHere()) throw new Trouble("no-finder", "The file finder is not on this computer yet.", "Open Files in Nefas and press Get it.", 409);
    const v = await meanings(input, c.signal);
    return { object: "list", model: FINDER.name, data: v.map((e, index) => ({ object: "embedding", index, embedding: Array.from(e) })), usage: { prompt_tokens: 0, total_tokens: 0 } };
  }
  if (line === "GET /folders") return { folders: shelves().map(({ id, name, path, files }) => ({ id, name, path, files })) };
  if (line === "GET /characters") return { characters: characters().map(({ id, name, line: l }) => ({ id, name, line: l })) };
  if (line === "POST /ask") {
    const folder = text(b.folder, 4000), s = folder ? shelves().find((x) => x.id === folder || x.name === folder || x.path === folder) : null;
    if (folder && !s) throw new Trouble("no-folder", `Nefas does not know the folder "${folder.slice(0, 80)}".`, "Add it in Files first. A program cannot add folders.", 404);
    if (yesNo(b.web) && !pref("web")) throw new Trouble("web-off", "Web search is switched off.", "Switch it on in Nefas first.", 409);
    const model = (await which(b.model)) ?? undefined, chat = chats.newChat({ shelf: s?.id ?? null, character: text(b.character, 60) ?? null, title: "From your code" });
    ask(chat.id, { text: need(b.question, "The question", 400_000), web: yesNo(b.web), model, think: yesNo(b.think) });
    const stop = () => void import("../rooms/answer.ts").then((x) => x.stopAnswer(chat.id));
    c.signal.addEventListener("abort", stop, { once: true });
    const small = (x: chats.Source) => ({ n: x.n, kind: x.kind, title: x.title, page: x.page, where: x.where || undefined, text: x.text });
    if (b.stream === true) return new Events((async function* () { for await (const x of follow(chat.id)) { if (x.k === "text") yield { type: "text", text: x.t }; if (x.k === "line" && x.line.sources) yield { type: "sources", sources: x.line.sources.map(small) }; if (x.k === "trouble") yield { type: "trouble", code: x.code, what: x.what, next: x.next }; if (x.k === "done") yield { type: "done", chat: chat.id, model: x.line.model }; } })());
    let bad: Trouble | null = null;
    for await (const x of follow(chat.id)) if (x.k === "trouble") bad = new Trouble(x.code, x.what, x.next, x.code.startsWith("never-") ? 422 : 500);
    if (bad) throw bad;
    const l = chats.thread(chat.id).at(-1)!;
    return { answer: l.text, sources: (l.sources ?? []).map(small), model: l.model, chat: chat.id };
  }
  if (line === "POST /pictures") {
    const { painting, finished } = await paint({ prompt: need(b.prompt, "The prompt", 4000), shape: text(b.shape, 20) as Shape, size: text(b.size, 20) as Size, seed: num(b.seed) });
    if (b.wait === false) return painting;
    const p = await finished;
    if (!p) throw new Trouble("picture-failed", "The picture was not made.", "Look in Pictures to see why.", 500);
    return { ...p, file: undefined, address: `/v1/pictures/${p.id}` };
  }
  if (c.method === "GET" && first === "pictures" && second) { picture(second); return new Raw(await pictureData(second), "image/png"); }
  if (line === "POST /tasks") {
    // a program may only work in folders the person has added in the window
    const f = need(b.folder, "The folder", 4000), known = shelves().find((x) => x.id === f || x.name === f || x.path === f);
    if (!known) throw new Trouble("no-folder", `Nefas does not know the folder "${f.slice(0, 80)}".`, "Add it in Files first. A program cannot add folders.", 404);
    const t = await propose(known.path, need(b.wish, "The wish", 5000)); return shown(b.wait === false ? t : await settle(t.id, c.signal));
  }
  if (c.method === "GET" && first === "tasks" && second) return shown(task(second));
  if (line === "GET /events") return new Events((async function* () {
    const q: unknown[] = []; let ring = () => {};
    const off = listen((e) => { if (["model", "download", "reading", "painting", "task", "chat"].includes(e.kind)) { const { kind, ...rest } = e; q.push({ type: kind, ...rest }); ring(); } });
    const beat = setInterval(() => { q.push({ type: "beat", at: Date.now() }); ring(); }, 20_000), stop = () => ring();
    c.signal.addEventListener("abort", stop);
    try { yield { type: "hello", at: Date.now() }; for (;;) { while (q.length) yield q.shift(); if (c.signal.aborted) return; await new Promise<void>((ok) => { ring = ok; }); } } finally { off(); clearInterval(beat); c.signal.removeEventListener("abort", stop); }
  })());
  throw new Trouble("no-door", "There is nothing at that address.", "The addresses are listed in the docs: https://nefas.app/docs", 404);
}
