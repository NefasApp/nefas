// The front door: the phone connection, its wallet check where the relay asks for one, and pairing.
import { create } from "qrcode";
import { useEffect, useMemo, useState } from "preact/hooks";
import { base58 } from "../base58.ts";
import { Button, Copy, Icon, Sure, Switch, Tool } from "../bits.tsx";
import { attempt, oops, toast, useShared, when } from "../state.ts";
import { drop, patch, plain, post } from "../talk.ts";
import type { PhoneState } from "../types.ts";

export function Code({ text }: { text: string }) {
  const { d, n } = useMemo(() => { const m = create(text, { errorCorrectionLevel: "M" }).modules; let d = ""; for (let y = 0; y < m.size; y++) for (let x = 0; x < m.size; x++) if (m.data[y * m.size + x]) d += `M${x} ${y}h1v1h-1z`; return { d, n: m.size }; }, [text]);
  return <svg class="qr" viewBox={`-3 -3 ${n + 6} ${n + 6}`} role="img" aria-label="Square code to scan with the phone" shape-rendering="crispEdges"><rect x="-3" y="-3" width={n + 6} height={n + 6} fill="#fff" /><path d={d} fill="#000" /></svg>;
}
interface Wallet { connect(): Promise<{ publicKey: { toString(): string } }>; signMessage(m: Uint8Array, e: "utf8"): Promise<{ signature: Uint8Array }>; disconnect?(): Promise<void> }
const phantom = () => (window as { phantom?: { solana?: Wallet & { isPhantom?: boolean } } }).phantom?.solana;
export const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

function Check({ line, site }: { line: PhoneState; site: string }) {
  const [busy, setBusy] = useState(false), here = phantom(), page = `${site}/phone/wallet?room=${line.room}`;
  const connect = async () => {
    setBusy(true);
    try {
      const w = phantom()!, who = (await w.connect()).publicKey.toString();
      const { nonce, words } = await post<{ nonce: string; words: string }>("/phone/wallet/words", { wallet: who });
      const { signature } = await w.signMessage(new TextEncoder().encode(words), "utf8");
      await post("/phone/wallet/pass", { wallet: who, nonce, signature: base58(signature) });
      toast("The phone connection is open.");
    } catch (e) { if ((e as { code?: number }).code === 4001) toast("The wallet said no.", "Nothing happened. You can try again.", false); else oops(e); }
    setBusy(false);
  };
  return <div class="two"><section><h3>Show that you hold $NEFAS</h3><p class="say">The phone connection opens for a Solana wallet that holds at least <b>{line.holder!.amount} $NEFAS</b>. The wallet signs one message. That is not a transaction, it costs nothing and moves nothing.</p>
    {line.what && <p class="hush">{line.what}</p>}
    <div class="acts">{here ? <Button kind="sun" busy={busy} onClick={() => void connect()}>Connect Phantom</Button> : <a class="btn btn-sun" href="https://phantom.com/download" target="_blank" rel="noopener noreferrer"><span>Get Phantom for this browser</span></a>}</div></section>
    <section class="qrside"><Code text={`https://phantom.app/ul/browse/${encodeURIComponent(page)}?ref=${encodeURIComponent(site)}`} /><p class="hush">Is your wallet on your phone? Scan this. It opens in Phantom, you sign there, and this page goes on by itself.</p></section></div>;
}

function Pairing({ p }: { p: NonNullable<PhoneState["pairing"]> }) {
  const [, tick] = useState(0); useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, []);
  const s = Math.max(0, Math.round((p.until - Date.now()) / 1000));
  if (p.state === "check") return <div class="check"><h3>Is this number on your phone?</h3><p class="number" aria-label={p.number!.split("").join(" ")}>{p.number!.slice(0, 3)} {p.number!.slice(3)}</p><p class="say">{p.name ? `${p.name} wants to use this Nefas. ` : ""}Say yes only if both numbers are the same. If they are not, somebody else has your code.</p><div class="acts"><Button kind="sun" onClick={attempt(() => post("/phone/answer", { same: true }))}>Yes, the same</Button><Button onClick={attempt(() => post("/phone/answer", { same: false }))}>No, stop</Button></div></div>;
  return <div class="two pairing"><section class="qrside"><Code text={p.link} /></section><section><h3>Point your phone's camera at the code</h3><p class="say">It opens Nefas on the phone. The code works once, for {s >= 60 ? `${Math.floor(s / 60)} more ${s < 120 ? "minute" : "minutes"}` : `${s} more seconds`}. Then this page asks you to compare a number.</p><div class="acts"><Copy text={p.link} says="Copy the address instead" /><Button onClick={attempt(() => post("/phone/stop-pairing"))}>Stop</Button></div><p class="hush">Do not send the code to anybody. Whoever opens it first can ask to be let in.</p></section></div>;
}

export function Phone() {
  const s = useShared(), line = s.house!.line, relay = s.house!.prefs.relay, site = relay.replace(/^ws/, "http").replace(/\/relay\/?$/, ""), [bin, setBin] = useState<PhoneState["phones"][number] | null>(null), [name, setName] = useState<{ id: string; t: string } | null>(null), [all, setAll] = useState(false);
  const flip = (on: boolean) => void post(on ? "/phone/on" : "/phone/off").catch(oops);
  return <div class="room phone"><div class="scroll"><div class="wide-lane">
    <header class="top"><div><h1>Your phone asks. This computer answers.</h1><p class="say">{line.on ? line.state === "ready" ? "The connection is open. This computer has to stay on and awake." : line.state === "connecting" ? "Connecting." : line.state === "no-pass" ? "One thing is missing before you can pair a phone." : line.what || "The connection is off." : "Off until you switch it on. Then this computer opens one connection out, and phones you paired can reach it from anywhere."}</p></div><Switch on={line.on} says="Phone connection" flip={flip} /></header>
    {!line.on && !line.phones.length && <ol class="howto"><i class="beam" />{[["Switch it on", "This computer connects to the relay. Nothing on your home network has to be changed."], ["Scan the code", "With the camera of your phone. Nefas opens in its browser."], ["Compare one number", "The same six digits stand on both screens. Then you say yes here."]].map(([b, t]) => <li key={b}><b>{b}</b><span>{t}</span></li>)}</ol>}
    {line.on && line.state === "no-pass" && line.holder && <Check line={line} site={site} />}
    {line.on && line.state === "offline" && <div class="bad"><b>{line.what || "The relay cannot be reached."}</b><p>Check the internet connection of this computer. It goes on by itself as soon as it can.</p></div>}
    {line.pairing ? <Pairing p={line.pairing} /> : line.on && line.state === "ready" && <div class="offer"><div><b>{line.phones.length ? "Pair another phone" : "Pair your phone"}</b><p>Scan a code, compare one number, done. No account and no app from a store.</p></div><Button kind="sun" icon="plus" onClick={() => void post("/phone/pair").catch((e) => { const t = plain(e); toast(t.what, t.next, false); })}>Show the code</Button></div>}
    {line.phones.length > 0 && <section class="block"><h2>Paired phones</h2><div class="rows">{line.phones.map((p) => <div class="filerow still" key={p.id}><i class={`dot ${p.here ? "awake" : ""}`} />{name?.id === p.id ? <input autoFocus value={name.t} maxLength={40} onInput={(e) => setName({ id: p.id, t: e.currentTarget.value })} onBlur={() => { if (name.t.trim()) patch(`/phones/${p.id}`, { name: name.t }).catch(oops); setName(null); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /> : <b>{p.name}</b>}<span>{p.here ? "Connected now" : p.seen ? `Last here ${when(p.seen)}` : ""}</span><Tool icon="edit" says="Rename" onClick={() => setName({ id: p.id, t: p.name })} /><Button small onClick={() => setBin(p)}>Remove</Button></div>)}</div></section>}
    <section class="block"><h2>What goes over the line</h2><div class="two facts2"><ul><li><b>Goes to the phone</b><span>Your questions, the answers, pictures you made, and the chats you open there.</span></li><li><b>Encrypted</b><span>From this computer to the phone. The relay in the middle passes on bytes it cannot read, and keeps none.</span></li></ul><ul><li><b>Never from the phone</b><span>Tasks. Changing files needs a yes at this computer.</span></li><li><b>Stays here</b><span>The model, your files and the memories of your characters.</span></li></ul></div></section>
    <details class="more"><summary>Relay</summary><p class="hush">Connected through {relay}. The relay sees your internet address and how much is sent, not what. You can run your own, the code is in the same repository.</p><div class="acts"><Button small onClick={() => setAll(true)}>Forget all phones and start fresh</Button></div></details>
  </div></div>
    {bin && <Sure title={`Remove ${bin.name}?`} says="It cannot reach this computer any more. You can pair it again later." yes="Remove it" shut={() => setBin(null)} does={() => drop(`/phones/${bin.id}`)} />}
    {all && <Sure title="Forget all phones?" says="Every phone has to be paired again. Use this if a phone was lost." yes="Forget all" shut={() => setAll(false)} does={() => post("/phone/new-house")} />}
  </div>;
}
void Icon;
