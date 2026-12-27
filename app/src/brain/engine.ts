// One engine process: started, watched, put to sleep. A model file is a stranger's file, so it is opened in its own
// process. If it breaks, that process ends and Nefas goes on. On a Mac that process also gets no way to the internet.
import { randomBytes } from "node:crypto";
import type { ChildProcess } from "node:child_process";
import { dirname } from "node:path";
import { appendFileSync, existsSync, statSync, truncateSync } from "node:fs";
import { begin, boxed, end } from "../base/run.ts";
import { freePort, insideJson } from "../base/inside.ts";
import { places } from "../base/places.ts";
import { Trouble } from "../base/trouble.ts";

export function note(text: string): void {
  try {
    if (existsSync(places.log) && statSync(places.log).size > 4_000_000) truncateSync(places.log, 0);
    appendFileSync(places.log, text, { mode: 0o600 });
  } catch { /* the log is a help, never a need */ }
}

export function whyItFailed(log: string, code: number | null): Trouble {
  if (code === 3221225781 || code === -1073741515) return new Trouble("no-runtime", "Windows is missing a part the engine needs, the Visual C++ runtime.", "Install it from Microsoft (search for: latest supported Visual C++ redistributable), then start Nefas again.", 500);
  if (/GLIBC_|GLIBCXX_/.test(log)) return new Trouble("old-system", "This Linux is older than the engine needs.", "Nefas needs a system from 2022 or later, such as Ubuntu 22.04.", 500);
  if (/unable to allocate|failed to allocate|out of memory|ErrorOutOfDeviceMemory|bad_alloc|insufficient memory/i.test(log)) return new Trouble("no-memory", "There is not enough free memory for this model right now.", "Close other programs, or pick a smaller model.", 500);
  if (/unknown model architecture|unsupported model|unknown pre-tokenizer/i.test(log)) return new Trouble("unknown-model", "The engine does not know this kind of model yet.", "Pick another model from the shelf.", 500);
  if (/invalid magic|failed to load model|corrupted|tensor .* out of|gguf_init/i.test(log)) return new Trouble("broken-model", "This model file is damaged or not complete.", "Remove it from the shelf and download it again.", 500);
  return new Trouble("engine-stopped", "The engine stopped before it could answer.", 'Try again. If it keeps happening, pick a smaller model or run "npx nefas doctor".', 500);
}

export class Engine {
  port = 0;
  readonly secret = randomBytes(24).toString("hex");
  #p: ChildProcess | null = null;
  #log = "";
  #gone: Trouble | null = null;
  readonly #program: string;
  readonly #args: string[];
  onGone: (t: Trouble) => void = () => {};

  constructor(program: string, args: string[]) { this.#program = program; this.#args = args; }

  get alive() { return !!this.#p && this.#p.exitCode === null && !this.#p.signalCode; }
  get pid() { return this.#p?.pid; }

  async start(signal?: AbortSignal, wait = 600_000): Promise<void> {
    this.port = await freePort();
    let cmd = this.#program;
    let args = [...this.#args, "--host", "127.0.0.1", "--port", String(this.port), "--cors-origins", "http://127.0.0.1", "--no-ui", "--offline", "--log-colors", "off"];
    if (cmd.endsWith(".mjs")) { args = [cmd, ...args]; cmd = process.execPath; }
    [cmd, args] = await boxed(cmd, args);
    const home = dirname(this.#program);
    this.#p = begin(cmd, args, { LLAMA_API_KEY: this.secret, ...(process.platform === "linux" ? { LD_LIBRARY_PATH: home } : {}) }, home);
    const p = this.#p;
    const hear = (d: Buffer) => { this.#log = (this.#log + d.toString("utf8")).slice(-20_000); note(d.toString("utf8")); };
    p.stdout?.on("data", hear);
    p.stderr?.on("data", hear);
    let stopping = false;
    p.once("error", () => { this.#gone = new Trouble("engine-missing", "The engine could not be started.", "Run \"npx nefas doctor\". It can bring the engine again.", 500); });
    p.once("exit", (code) => { this.#gone ??= whyItFailed(this.#log, code); if (!stopping && !this.#asked) this.onGone(this.#gone); });
    const until = Date.now() + wait;
    try {
      for (;;) {
        if (this.#gone) throw this.#gone;
        signal?.throwIfAborted();
        if (Date.now() > until) throw new Trouble("slow-start", "The model took too long to get ready.", "Close other programs, or pick a smaller model.", 500);
        const r = await insideJson<{ status?: string }>(this.port, "/health", { secret: this.secret, wait: 5000 }).catch(() => null);
        if (r?.status === 200) return;
        await new Promise((ok) => setTimeout(ok, 120));
      }
    } catch (e) { stopping = true; await this.stop(); throw e; }
  }

  #asked = false;
  async stop(): Promise<void> { this.#asked = true; await end(this.#p); this.#p = null; }
}
