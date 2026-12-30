// The small app on nefas.app/connect. It is an ordinary site for the Nefas of the visitor, with the same button everybody gets.
import type { ConnectedNefas, ConnectMessage } from "../../../packages/sdk/src/connect.ts";
import "../../../packages/sdk/src/connect.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const form = $<HTMLFormElement>("try"), button = form.querySelector("nefas-button")!, go = $<HTMLButtonElement>("go"), out = $<HTMLOutputElement>("out"), note = $("note"), NOTE = note.textContent;
let nefas: ConnectedNefas | null = null, running: AbortController | null = null;

/** One example says more to a small model than a page of rules. */
const RULES = "You turn a few words into a message that is ready to send. Say exactly what the person wants to say, in the first person, and answer the message they got. Do not add a yes, an excuse or a promise they did not give. Two or three short sentences, polite and clear. Only the message.";
const wish = (got: string, say: string): ConnectMessage => ({ role: "user", content: `The message I got: ${got}\nWhat I want to say: ${say}` });
const EXAMPLE: ConnectMessage[] = [wish("Hello, the repair costs 300 euros more than we said. Can you pay it today?", "No. Not without a list of the work."), { role: "assistant", content: "Hello, I will not pay the extra 300 euros like this. Please send me a list of the work that was done and what each part costs. Then I will look at it." }];

const theme = () => button.setAttribute("theme", document.documentElement.dataset.theme === "dark" ? "light" : "dark");
theme(); new MutationObserver(theme).observe(document.documentElement, { attributeFilter: ["data-theme"] });

button.addEventListener("nefas-connect", (e) => { nefas = (e as CustomEvent<ConnectedNefas>).detail; go.hidden = false; note.textContent = `${nefas.model} on your computer writes it.`; });
button.addEventListener("nefas-disconnect", () => { running?.abort(); nefas = null; go.hidden = true; note.textContent = NOTE; });
form.addEventListener("submit", (e) => { e.preventDefault(); void write(); });

async function write(): Promise<void> {
  if (!nefas || running) return;
  running = new AbortController(); go.disabled = true; go.textContent = "Writing"; out.hidden = false; out.textContent = "";
  try {
    const ask = [...EXAMPLE, wish($<HTMLTextAreaElement>("msg").value.trim(), $<HTMLInputElement>("how").value.trim())];
    for await (const piece of nefas.stream(ask, { system: RULES, temperature: 0.4, max_tokens: 300, signal: running.signal })) out.textContent += piece;
  } catch (x) { if (!running.signal.aborted) note.textContent = (x as Error).message; if (!out.textContent) out.hidden = true; }
  running = null; go.disabled = false; go.textContent = "Write my reply";
}
