/** Connect Nefas: a website asks the model on the visitor's own computer, after the visitor said yes. For browsers. */

export interface ConnectOptions {
  /** What you call your site. The visitor also sees its real address, which the browser reports. */
  name?: string;
  /** Where Nefas listens. 4747 unless the visitor changed it. */
  port?: number;
}
export interface Part { type: "text"; text: string }
export interface PicturePart { type: "image_url"; image_url: { url: string } }
export interface ConnectMessage { role: "system" | "user" | "assistant"; content: string | (Part | PicturePart)[] }
export interface AskSettings { system?: string; temperature?: number; max_tokens?: number; signal?: AbortSignal }
export type ConnectTrouble = "blocked" | "not-running" | "declined" | "closed" | "no-model" | "not-in" | "phone" | "not-connected" | "busy" | (string & {});

export class ConnectError extends Error {
  readonly code: ConnectTrouble;
  constructor(code: ConnectTrouble, message: string) { super(message); this.name = "ConnectError"; this.code = code; }
}
const SAYS: Record<string, string> = {
  blocked: "The browser did not open the window. Call connect() straight from a click.", "not-running": "Nefas does not answer on this computer.", declined: "The visitor said no.", closed: "The window was closed.",
  "no-model": "Nefas has no model on this computer yet.", "not-in": "Nefas is not open in this browser yet.", phone: "Nefas runs on a computer, so open this page there.", "not-connected": "This site is not connected any more.",
};
const no = (code: ConnectTrouble, says?: string) => new ConnectError(code, says ?? SAYS[code] ?? code);

interface Kept { key: string; address: string; model: string; sees: boolean }
type Way = (body: object, signal: AbortSignal | undefined) => AsyncGenerator<string>;
const KEEP = "nefas-connect";
const keep = (k: Kept | null) => { try { if (k) localStorage.setItem(KEEP, JSON.stringify(k)); else localStorage.removeItem(KEEP); } catch { /* this browser keeps nothing: the visitor presses again next time */ } };
const kept = (): Kept | null => { try { const k = JSON.parse(localStorage.getItem(KEEP) ?? "null") as Kept | null; return k && /^http:\/\/localhost:\d+$/.test(k.address) && typeof k.key === "string" ? k : null; } catch { return null; } };
const isPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));

/** Reads what the model sends, piece by piece, whichever way it came. */
async function* words(chunks: AsyncIterable<string>): AsyncGenerator<string> {
  let held = "";
  for await (const c of chunks) {
    held += c;
    for (let i; (i = held.indexOf("\n\n")) >= 0;) {
      const l = held.slice(0, i); held = held.slice(i + 2);
      if (!l.startsWith("data: ") || l === "data: [DONE]") continue;
      const e = JSON.parse(l.slice(6)) as { code?: string; what?: string; next?: string; choices?: { delta?: { content?: string | null } }[] };
      if (e.what) throw no(e.code ?? "trouble", `${e.what} ${e.next ?? ""}`.trim());
      const t = e.choices?.[0]?.delta?.content;
      if (t) yield t;
    }
  }
}

function straight(k: Kept): Way {
  return async function* (body, signal) {
    let r: Response;
    try { r = await fetch(`${k.address}/site/chat`, { method: "POST", signal, headers: { authorization: `Bearer ${k.key}`, "content-type": "application/json" }, body: JSON.stringify({ ...body, stream: true }) }); }
    catch (e) { if (signal?.aborted) throw e; throw no("not-running"); }
    if (!r.ok) { const t = await r.json().catch(() => ({})) as { code?: string; what?: string; next?: string }; throw no(t.code ?? "trouble", `${t.what ?? "Nefas said no."} ${t.next ?? ""}`.trim()); }
    const read = r.body!.getReader(), text = new TextDecoder();
    try { yield* words((async function* () { for (;;) { const { done, value } = await read.read(); if (done) return; yield text.decode(value, { stream: true }); } })()); } finally { await read.cancel().catch(() => {}); }
  };
}

type Told = { nefas?: string; id?: string; text?: string; code?: string; what?: string; why?: string; key?: string; address?: string; model?: string; sees?: boolean };
function through(win: Window, at: string): Way {
  let n = 0;
  return async function* (body, signal) {
    if (win.closed) throw no("closed");
    signal?.throwIfAborted();
    const id = `q${++n}`, q: Told[] = []; let ring = () => {};
    const hear = (e: MessageEvent<Told>) => { if (e.source === win && e.origin === at && e.data?.id === id) { q.push(e.data); ring(); } }, stop = () => { win.postMessage({ nefas: "stop", id }, at); ring(); };
    addEventListener("message", hear); signal?.addEventListener("abort", stop, { once: true });
    const watch = setInterval(() => { if (win.closed) ring(); }, 500);
    let over = false;
    try {
      win.postMessage({ nefas: "ask", id, body }, at);
      yield* words((async function* () {
        for (;;) {
          while (q.length) { const d = q.shift()!; if (d.nefas === "piece") yield d.text ?? ""; else { over = true; if (d.nefas === "trouble") throw no(d.code ?? "trouble", d.what); return; } }
          signal?.throwIfAborted();
          if (win.closed) { over = true; throw no("closed"); }
          await new Promise<void>((ok) => { ring = ok; });
        }
      })());
    } finally { clearInterval(watch); removeEventListener("message", hear); signal?.removeEventListener("abort", stop); if (!over && !win.closed) win.postMessage({ nefas: "stop", id }, at); }
  };
}

/** A visitor's Nefas, after the yes. */
export class ConnectedNefas {
  /** The name of the model that answers, like "Qwen3.5 4B". */
  readonly model: string;
  /** Whether the model can look at pictures. */
  readonly sees: boolean;
  readonly #way: Way; readonly #end: () => void;
  constructor(way: Way, about: { model: string; sees: boolean }, end: () => void) { this.#way = way; this.model = about.model; this.sees = about.sees; this.#end = end; }

  /** The answer, piece by piece while it is written. Takes one question, or a whole conversation. */
  stream(question: string | ConnectMessage[], { system, signal, ...rest }: AskSettings = {}): AsyncGenerator<string> {
    const messages: ConnectMessage[] = [...(system ? [{ role: "system" as const, content: system }] : []), ...(typeof question === "string" ? [{ role: "user" as const, content: question }] : question)];
    return this.#way({ messages, ...rest }, signal);
  }
  /** The whole answer at once. */
  async ask(question: string | ConnectMessage[], settings: AskSettings = {}): Promise<string> { let t = ""; for await (const p of this.stream(question, settings)) t += p; return t; }
  /** This page forgets the connection. The visitor can also end it in Nefas, under Settings, Websites. */
  disconnect(): void { keep(null); this.#end(); }
}

async function reaches(k: Kept): Promise<"yes" | "no" | "ended"> {
  try { const r = await fetch(`${k.address}/site/state`, { headers: { authorization: `Bearer ${k.key}` } }); if (r.ok) return "yes"; return r.status === 401 || r.status === 403 ? "ended" : "no"; } catch { return "no"; }
}

/** For the next visit: the connection from last time, without a window and without a question. Null when there is none. */
export async function reconnect(): Promise<ConnectedNefas | null> {
  const k = kept();
  if (!k) return null;
  const r = await reaches(k);
  if (r === "ended") keep(null);
  return r === "yes" ? new ConnectedNefas(straight(k), k, () => {}) : null;
}

/** Opens the small Nefas window where the visitor says yes or no. Call it straight from a click, or the browser blocks the window. */
export function connect({ name = document.title, port = 4747 }: ConnectOptions = {}): Promise<ConnectedNefas> {
  if (isPhone()) return Promise.reject(no("phone"));
  const at = `http://localhost:${port}`, w = 460, h = 640, win = window.open(`${at}/connect`, "nefas-connect", `popup,width=${w},height=${h},left=${Math.max(0, screenX + (outerWidth - w) / 2)},top=${Math.max(0, screenY + (outerHeight - h) / 3)}`);
  if (!win) return Promise.reject(no("blocked"));
  return new Promise((ok, bad) => {
    let here = false, settled = false;
    const end = () => { settled = true; clearInterval(watch); clearTimeout(quiet); removeEventListener("message", hear); };
    const hear = (e: MessageEvent<Told>) => {
      if (e.source !== win || e.origin !== at || !e.data) return;
      const d = e.data;
      if (d.nefas === "here") { here = true; clearTimeout(quiet); win.postMessage({ nefas: "connect", name: String(name).slice(0, 60) }, at); }
      if (d.nefas === "no") { end(); bad(no(d.why ?? "declined")); }
      if (d.nefas === "yes" && d.key) {
        end();
        const k: Kept = { key: d.key, address: at, model: d.model ?? "", sees: !!d.sees };
        // straight to Nefas where the browser allows it, and through the small window where it does not
        void reaches(k).then((r) => {
          if (r === "yes") { keep(k); win.postMessage({ nefas: "done" }, at); ok(new ConnectedNefas(straight(k), k, () => {})); }
          else { win.postMessage({ nefas: "stay" }, at); ok(new ConnectedNefas(through(win, at), k, () => win.close())); }
        });
      }
    };
    addEventListener("message", hear);
    const watch = setInterval(() => { if (win.closed && !settled) { end(); bad(no(here ? "closed" : "not-running")); } }, 400);
    const quiet = setTimeout(() => { if (!here) { end(); win.close(); bad(no("not-running")); } }, 6000);
  });
}

// ---- the button: <nefas-button name="My site"></nefas-button> ----
const HELP: Record<string, [string, string, string?]> = {
  "not-running": ["Start Nefas first", "It is free, open source AI that runs on your own computer. Type this in the terminal, then press the button again.", "npx nefas@latest"],
  "not-in": ["Open Nefas in this browser", "Type this in the terminal, then press the button again.", "npx nefas"],
  "no-model": ["Get a model first", "Open Nefas and download a model. Then press the button again."],
  phone: ["Open this page on your computer", "Nefas runs on a computer, not on a phone."],
  blocked: ["The window was blocked", "Allow pop-ups for this site, then press the button again."],
};
const CSS = `:host{display:inline-block;position:relative;font-family:inherit}button{font:600 16px/1 system-ui,sans-serif;font-family:inherit;display:inline-flex;align-items:center;gap:11px;height:48px;padding:0 20px 0 17px;border:0;border-radius:var(--nefas-radius,10px);background:#0a0a0a;color:#fff;cursor:pointer}
:host([theme=light]) button{background:#fff;color:#0a0a0a;box-shadow:inset 0 0 0 1.5px rgba(10,10,10,.18)}button:disabled{cursor:default;opacity:.7}button:focus-visible{outline:2px solid currentColor;outline-offset:3px}svg{width:19px;height:18px;flex:none}
.help{position:absolute;z-index:50;top:calc(100% + 10px);left:0;width:min(330px,86vw);padding:16px 18px 18px;background:#fff;color:#0a0a0a;border-radius:var(--nefas-radius,10px);box-shadow:0 0 0 1px rgba(10,10,10,.12),0 18px 44px -12px rgba(0,0,0,.34);font:400 15px/1.45 system-ui,sans-serif;font-family:inherit;text-align:left}.help b{display:block;font-size:16px;margin-bottom:4px}
code{display:block;margin-top:11px;padding:10px 12px;background:#f1f1f1;border-radius:6px;font:400 14px/1.3 ui-monospace,Menlo,Consolas,monospace;user-select:all}a{color:inherit;display:inline-block;margin-top:11px}[hidden]{display:none}`;
const MARK = "M0 523L0 68C0 24 41.6 0 87.6 0C137.2 0 164.6 23.9 175.6 37.1L416.6 328.8L416.6 2.3L560.3 2.3L560.3 463.3C560.3 507.3 519.3 532.5 473.3 532.5C423.7 532.5 394.5 511 383.5 497.8L143.8 212.1L143.8 523Z";
/** Fires "nefas-connect" with the connection in `event.detail`, and "nefas-disconnect" when the visitor presses again. */
function defineButton(): void {
  if (typeof customElements === "undefined" || customElements.get("nefas-button")) return;
  customElements.define("nefas-button", class extends HTMLElement {
    nefas: ConnectedNefas | null = null;
    #b!: HTMLButtonElement; #says!: HTMLSpanElement; #help!: HTMLDivElement; #made = false;
    connectedCallback() {
      if (this.#made) return; this.#made = true;
      const root = this.attachShadow({ mode: "open" }), sheet = new CSSStyleSheet(); sheet.replaceSync(CSS); root.adoptedStyleSheets = [sheet];
      const NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg"), p = document.createElementNS(NS, "path");
      s.setAttribute("viewBox", "0 0 561 533"); s.setAttribute("aria-hidden", "true"); p.setAttribute("fill", "currentColor"); p.setAttribute("d", MARK); s.append(p);
      this.#b = document.createElement("button"); this.#b.type = "button"; this.#says = document.createElement("span"); this.#b.append(s, this.#says);
      this.#help = document.createElement("div"); this.#help.className = "help"; this.#help.hidden = true; this.#help.setAttribute("role", "status");
      root.append(this.#b, this.#help);
      this.#b.addEventListener("click", () => void this.#press());
      document.addEventListener("click", (e) => { if (!e.composedPath().includes(this)) this.#help.hidden = true; });
      this.#draw();
      void reconnect().then((n) => { if (n && !this.nefas) this.#got(n); });
    }
    #draw(says = this.nefas ? "Connected" : "Connect Nefas") { this.#says.textContent = says; this.toggleAttribute("connected", !!this.nefas); this.#b.title = this.nefas ? `${this.nefas.model}. Press to disconnect.` : ""; }
    #got(n: ConnectedNefas) { this.nefas = n; this.#draw(); this.dispatchEvent(new CustomEvent("nefas-connect", { detail: n, bubbles: true, composed: true })); }
    async #press() {
      this.#help.hidden = true;
      if (this.nefas) { this.nefas.disconnect(); this.nefas = null; this.#draw(); this.dispatchEvent(new CustomEvent("nefas-disconnect", { bubbles: true, composed: true })); return; }
      this.#b.disabled = true; this.#draw("Look at the Nefas window");
      try { const p = Number(this.getAttribute("port")); this.#got(await connect({ name: this.getAttribute("name") ?? document.title, ...(p ? { port: p } : {}) })); }
      catch (e) { this.#draw(); const h = HELP[(e as ConnectError).code]; if (h) this.#tell(h); }
      finally { this.#b.disabled = false; }
    }
    #tell([title, says, command]: [string, string, string?]) {
      const b = document.createElement("b"), d = document.createElement("div"); b.textContent = title; d.textContent = says; this.#help.replaceChildren(b, d);
      if (command) { const c = document.createElement("code"), a = document.createElement("a"); c.textContent = command; a.textContent = "What is Nefas?"; a.href = "https://nefas.app"; a.target = "_blank"; a.rel = "noopener noreferrer"; this.#help.append(c, a); }
      this.#help.hidden = false;
    }
  });
}
defineButton();
