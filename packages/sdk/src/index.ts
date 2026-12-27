/** Ask the Nefas on this computer from your own code. Nothing here talks to any other computer. */

export interface Options {
  /** The access token. Left out, it is taken from NEFAS_TOKEN, or read from the folder Nefas keeps on this computer. */
  token?: string;
  /** Where Nefas listens. Left out, it is NEFAS_ADDRESS, or the address of the Nefas that is running. */
  address?: string;
  fetch?: typeof fetch;
}
export interface Message { role: "system" | "user" | "assistant"; content: string }
export interface Source { n: number; kind: "file" | "web"; title: string; page?: number; where?: string; text: string }
export interface Answer { answer: string; sources: Source[]; model: string; chat: string }
export interface AskOptions { folder?: string; web?: boolean; model?: string; character?: string; think?: boolean; signal?: AbortSignal }
export type AskEvent = { type: "text"; text: string } | { type: "sources"; sources: Source[] } | { type: "done"; chat: string; model: string };
export interface Model { id: string; name: string; licence: string }
export interface Folder { id: string; name: string; path: string; files: number }
export interface Picture { id: string; prompt: string; width: number; height: number; seed: number; took: number; model: string }
export interface Change { n: number; do: "make_folder" | "move" | "rename" | "write_file" | "make_table"; from?: string; to: string; text?: string }
export interface Task { id: string; state: "planning" | "waiting" | "nothing" | "doing" | "done" | "stopped" | "undone" | "declined" | "failed"; folder: string; wish: string; says: string; changes: Change[]; notes: string[]; trouble?: { what: string; next: string }; open: string }
export interface NefasEvent { type: "hello" | "beat" | "model" | "download" | "reading" | "painting" | "task" | "chat"; [more: string]: unknown }

export class NefasError extends Error {
  readonly code: string; readonly status: number;
  constructor(code: string, message: string, status: number) { super(message); this.name = "NefasError"; this.code = code; this.status = status; }
}

export class Nefas {
  readonly #o: Options;
  #at: Promise<{ address: string; token: string }> | null = null;
  constructor(options: Options = {}) { this.#o = options; }

  /** One question, one answer. */
  ask(question: string, { signal, ...o }: AskOptions = {}): Promise<Answer> { return this.#json("POST", "/ask", { question, ...o }, signal); }

  /** The same, piece by piece while it is written. */
  async *stream(question: string, { signal, ...o }: AskOptions = {}): AsyncGenerator<AskEvent> {
    for await (const e of this.#events("POST", "/ask", { question, ...o, stream: true }, signal)) {
      if (e.type === "trouble") throw new NefasError(String(e.code), `${e.what} ${e.next}`.trim(), 500);
      yield e as AskEvent;
    }
  }

  /** A whole conversation in the common chat shape. Returns the text of the answer. */
  async chat(messages: Message[], o: { model?: string; temperature?: number; max_tokens?: number; signal?: AbortSignal } = {}): Promise<string> {
    const { signal, ...rest } = o;
    const r = await this.#json<{ choices: { message: { content: string } }[] }>("POST", "/chat/completions", { messages, ...rest }, signal);
    return r.choices[0].message.content;
  }

  async models(): Promise<Model[]> { return (await this.#json<{ data: Model[] }>("GET", "/models")).data; }
  /** The folders that were added in the Nefas window. Code cannot add one. */
  async folders(): Promise<Folder[]> { return (await this.#json<{ folders: Folder[] }>("GET", "/folders")).folders; }

  /** Makes a picture and waits for it. `png()` brings the file itself. */
  async picture(prompt: string, o: { shape?: "square" | "wide" | "tall" | "banner" | "phone"; size?: "small" | "medium" | "large"; seed?: number; signal?: AbortSignal } = {}): Promise<Picture & { png: () => Promise<Uint8Array> }> {
    const { signal, ...rest } = o, p = await this.#json<Picture>("POST", "/pictures", { prompt, ...rest }, signal);
    return { ...p, png: async () => new Uint8Array(await (await this.#go("GET", `/pictures/${p.id}`)).arrayBuffer()) };
  }

  /** Makes a plan and changes nothing. The person says yes in the Nefas window, and only there. */
  propose(folder: string, wish: string, o: { signal?: AbortSignal } = {}): Promise<Task> { return this.#json("POST", "/tasks", { folder, wish }, o.signal); }
  task(id: string): Promise<Task> { return this.#json("GET", `/tasks/${encodeURIComponent(id)}`); }

  /** What happens in the house, as it happens: downloads, pictures, tasks. */
  events(o: { signal?: AbortSignal } = {}): AsyncGenerator<NefasEvent> { return this.#events("GET", "/events", undefined, o.signal) as AsyncGenerator<NefasEvent>; }

  async #where(): Promise<{ address: string; token: string }> {
    const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
    let address = this.#o.address ?? env.NEFAS_ADDRESS, token = this.#o.token ?? env.NEFAS_TOKEN;
    if (!address || !token) try {
      const [{ readFile }, { homedir }, { join }] = await Promise.all([import("node:fs/promises"), import("node:os"), import("node:path")]);
      const home = env.NEFAS_HOME || join(homedir(), ".nefas");
      token ??= (await readFile(join(home, "access-token"), "utf8").catch(() => "")).trim() || undefined;
      address ??= await readFile(join(home, "running.json"), "utf8").then((t) => `http://localhost:${Number(JSON.parse(t).port)}/v1`).catch(() => undefined);
    } catch { /* not in Node: both have to be given */ }
    if (!token) throw new NefasError("no-token", 'No access token. Start Nefas once, or type "npx nefas token".', 401);
    return { address: (address ?? "http://localhost:4747/v1").replace(/\/+$/, ""), token };
  }

  async #go(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
    const { address, token } = await (this.#at ??= this.#where().catch((e) => { this.#at = null; throw e; }));
    let r: Response;
    try { r = await (this.#o.fetch ?? fetch)(address + path, { method, signal, headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) }); }
    catch (e) { if (signal?.aborted) throw e; this.#at = null; throw new NefasError("not-running", 'Nefas is not running. Type "npx nefas" first.', 0); }
    if (!r.ok) { const e = ((await r.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null)?.error; throw new NefasError(e?.code ?? `http-${r.status}`, e?.message ?? `Nefas answered ${r.status}.`, r.status); }
    return r;
  }
  async #json<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> { return (await this.#go(method, path, body, signal)).json() as Promise<T>; }

  async *#events(method: string, path: string, body?: unknown, signal?: AbortSignal): AsyncGenerator<Record<string, unknown>> {
    const r = await this.#go(method, path, body, signal), read = r.body!.getReader(), text = new TextDecoder();
    let held = "";
    try {
      for (;;) {
        const { done, value } = await read.read();
        if (done) return;
        held += text.decode(value, { stream: true });
        for (let i; (i = held.indexOf("\n\n")) >= 0;) { const l = held.slice(0, i); held = held.slice(i + 2); if (l.startsWith("data: ") && l !== "data: [DONE]") yield JSON.parse(l.slice(6)); }
      }
    } finally { await read.cancel().catch(() => {}); }
  }
}
export default Nefas;
