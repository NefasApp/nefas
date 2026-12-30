// The small window that opens when somebody presses Connect Nefas on a website. It asks the person, and only the person can
// answer. The address on the screen is the one the browser reports, never what the site says about itself.
import "./connect.css";

type Told = { nefas?: string; name?: unknown; id?: unknown; body?: unknown };
interface State { ready: boolean; model: string; sees: boolean }
const main = document.getElementById("ask")!, opener = window.opener as Window | null;
const ticket = (() => { try { return localStorage.getItem("nefas-window") ?? ""; } catch { return ""; } })();
let site = "", name = "", id = "", settled = false, over = false;
const running = new Map<string, AbortController>();

const el = (tag: string, cls = "", ...inside: (string | Node)[]) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...inside); return e; };
const NS = "http://www.w3.org/2000/svg";
const line = (yes: boolean, says: string) => { const s = document.createElementNS(NS, "svg"), p = document.createElementNS(NS, "path"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); p.setAttribute("d", yes ? "M4 12.5l5.5 5.5L20 6.5" : "M6 6l12 12M18 6L6 18"); s.append(p); return el("li", yes ? "" : "no", s, says); };
const brand = () => { const i = document.createElement("img"); i.src = "mark.svg"; i.alt = ""; return el("div", "brand", i, "Nefas"); };
function show(title: string, ...rest: Node[]): void { document.title = title; main.replaceChildren(brand(), el("h1", "", title), ...rest); }
const button = (says: string, does: () => void, cls = "") => { const b = el("button", cls, says) as HTMLButtonElement; b.type = "button"; b.addEventListener("click", (e) => { if (e.isTrusted) does(); }); return b; };
const shut = () => button("Close this window", () => close(), "one");
const host = () => new URL(site).host;

async function call(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  const r = await fetch(`/door${path}`, { method, signal, headers: { authorization: `Bearer ${ticket}`, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (r.ok) return r;
  const t = await r.json().catch(() => ({})) as { code?: string; what?: string; next?: string };
  throw Object.assign(new Error(`${t.what ?? "Nefas could not do that."} ${t.next ?? ""}`.trim()), { code: t.code ?? "unexpected", status: r.status });
}
const tell = (o: Record<string, unknown>) => { if (site) opener?.postMessage(o, site); };
const problem = (e: unknown) => { const x = e as Error & { status?: number }; if (x.status === 401) return outside(); show("That did not work", el("p", "", x.message), el("div", "acts", shut())); };

function outside(): void {
  tell({ nefas: "no", why: "not-in" });
  show("Open Nefas in this browser first", el("p", "", "Nefas runs on this computer, but this browser has not been let in yet. Type this in the terminal, then press Connect Nefas again."), el("code", "", "npx nefas"), el("div", "acts", shut()));
}
function alone(): void { show("Nothing to connect", el("p", "", "This window opens by itself when you press Connect Nefas on a website."), el("div", "acts", shut())); }

function question(s: State): void {
  const yes = button("Yes, connect", () => { yes.disabled = true; void connected().catch(problem); }, "yes"), no = button("No", () => { settled = true; tell({ nefas: "no", why: "declined" }); close(); });
  yes.disabled = true;
  show("Let this website use your model?",
    el("div", "site", el("b", "", host()), ...(name && name.toLowerCase() !== host() ? [el("span", "", `Calls itself ${name}`)] : [])),
    el("ul", "", line(true, `It can ask ${s.model}, on this computer`), line(true, "You can take the yes back at any time in Settings"), line(false, "It cannot see your chats, files, folders or settings")),
    el("p", "hush", "Like on any website, the site sees what you type there and the answers it gets."),
    el("div", "acts", no, yes));
  // a second click that was meant for the site behind this window must not land on yes
  let since = 0;
  const watch = setInterval(() => { if (settled || !yes.isConnected) return clearInterval(watch); since = document.hasFocus() && document.visibilityState === "visible" ? since + 100 : 0; if (since >= 700) { yes.disabled = false; clearInterval(watch); } }, 100);
}

async function connected(): Promise<void> {
  settled = true;
  const r = await (await call("POST", "/sites", { origin: site, name })).json() as State & { key: string; id: string };
  id = r.id;
  show("Connected", el("p", "", `Go back to ${host()}. This window closes by itself.`));
  tell({ nefas: "yes", key: r.key, address: location.origin, model: r.model, sees: r.sees });
}
/** The site could not reach Nefas by itself: some browsers keep every website away from this computer. */
function stay(): void {
  show("Keep this window open", el("p", "", `Your browser keeps ${host()} away from your computer, so Nefas answers it through this window.`), el("p", "dot", "Connected"), el("div", "acts", button("Disconnect", () => { void call("DELETE", `/sites/${id}`).finally(() => { tell({ nefas: "gone" }); close(); }); }, "one")));
}

async function relay(n: string, body: unknown): Promise<void> {
  const ctl = new AbortController(); running.set(n, ctl);
  try {
    const r = await call("POST", "/sites/ask", { origin: site, body: { ...(body as object), stream: true } }, ctl.signal), read = r.body!.getReader(), text = new TextDecoder();
    for (;;) { const { done, value } = await read.read(); if (done) break; tell({ nefas: "piece", id: n, text: text.decode(value, { stream: true }) }); }
    tell({ nefas: "end", id: n });
  } catch (e) { if (!ctl.signal.aborted) tell({ nefas: "trouble", id: n, code: (e as { code?: string }).code ?? "unexpected", what: (e as Error).message }); } finally { running.delete(n); }
}

async function begin(origin: string, says: unknown): Promise<void> {
  site = origin; name = typeof says === "string" ? says.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "").replace(/\s+/g, " ").trim().slice(0, 60) : "";
  if (!ticket) return outside();
  const s = await (await call("GET", `/sites/one?origin=${encodeURIComponent(site)}`)).json() as State & { known: boolean };
  if (!s.ready) { tell({ nefas: "no", why: "no-model" }); return show("Nefas has no model yet", el("p", "", "Download one first, it is one press. Then press Connect Nefas on the site again."), el("div", "acts", button("Open Nefas", () => { location.href = "/"; }, "yes one"))); }
  if (s.known) await connected(); else question(s);
}

addEventListener("message", (e: MessageEvent<Told>) => {
  if (!opener || e.source !== opener || !e.data || typeof e.data !== "object" || over) return;
  // the first message decides which site this window belongs to; if the tab behind it moves to another site, this is over
  if (site && e.origin !== site) { over = true; for (const c of running.values()) c.abort(); return alone(); }
  const d = e.data;
  if (d.nefas === "connect" && !site) void begin(e.origin, d.name).catch(problem);
  if (!settled) return;
  if (d.nefas === "done") close();
  if (d.nefas === "stay") stay();
  if (d.nefas === "ask" && typeof d.id === "string" && d.body && typeof d.body === "object") void relay(d.id, d.body);
  if (d.nefas === "stop" && typeof d.id === "string") running.get(d.id)?.abort();
});
if (!opener) alone(); else { show("Connect Nefas", el("p", "", "One moment.")); opener.postMessage({ nefas: "here" }, "*"); }
