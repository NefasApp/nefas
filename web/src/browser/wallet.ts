// nefas.app/phone/wallet: opened inside the wallet app on a phone, when the wallet is not on the computer. It signs one
// message for one computer, hands it to the relay, and the page on the computer goes on by itself.
import { base58 } from "../../../app/ui/base58.ts";

interface Wallet { connect(): Promise<{ publicKey: { toString(): string } }>; signMessage(m: Uint8Array, e: "utf8"): Promise<{ signature: Uint8Array }> }
const find = () => (window as { phantom?: { solana?: Wallet } }).phantom?.solana;
const room = new URLSearchParams(location.search).get("room") ?? "", $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const title = $("title"), says = $("says"), go = $<HTMLButtonElement>("go"), open = $<HTMLAnchorElement>("open");
const show = (t: string, s: string) => { title.textContent = t; says.textContent = s; };
const ask = async <T>(path: string, body?: unknown): Promise<T> => { const r = await fetch(`/relay/${path}`, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : undefined), d = await r.json(); if (!r.ok) throw new Error(d.what); return d; };

async function sign(): Promise<void> {
  go.disabled = true;
  try {
    const w = find()!, wallet = (await w.connect()).publicKey.toString();
    const { nonce, words } = await ask<{ nonce: string; words: string }>("words", { room, wallet });
    const { signature } = await w.signMessage(new TextEncoder().encode(words), "utf8");
    const { home } = await ask<{ home: boolean }>("pass", { room, wallet, nonce, signature: base58(signature) });
    show(home ? "Done. Look at your computer." : "Your computer is not there.", home ? "The phone connection is open. You can close this page." : "Switch the phone connection on in Nefas and scan the code again.");
    go.hidden = true;
  } catch (e) { go.disabled = false; const x = e as { code?: number; message?: string }; if (x.code === 4001) show("The wallet said no.", "Nothing happened. You can try again."); else show("That did not work.", x.message ?? "Try again."); }
}

void (async () => {
  if (!/^[0-9a-f]{32}$/.test(room)) return show("This page needs a code.", "Open Phone in Nefas on your computer and scan the code that is shown there.");
  const { holder } = await ask<{ holder: { amount: string } | null }>("about").catch(() => ({ holder: undefined }) as never);
  if (holder === undefined) return show("No connection.", "Check the internet on this phone and open the page again.");
  if (!holder) return show("No wallet is needed.", "The phone connection is open for everybody right now. Go back to your computer.");
  show("Show that you hold $NEFAS", `The phone connection opens for a wallet that holds at least ${holder.amount} $NEFAS. You sign one message. It is not a transaction, it costs nothing and moves nothing.`);
  for (let i = 0; i < 20 && !find(); i++) await new Promise((ok) => setTimeout(ok, 150)); // some wallets arrive a moment after the page
  if (find()) { go.hidden = false; go.onclick = () => void sign(); }
  else { open.hidden = false; open.href = `https://phantom.app/ul/browse/${encodeURIComponent(location.href)}?ref=${encodeURIComponent(location.origin)}`; }
})();
