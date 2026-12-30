// Settings: a few honest pages. Every line says what it does.
import { useEffect, useRef, useState } from "preact/hooks";
import { Button, Copy, Grow, Icon, Loading, Pick, running, stopLoad, Sure, Switch } from "../bits.tsx";
import { tilde, attempt, freshHouse, gb, go, many, oops, savePrefs, toast, useShared, wear, when } from "../state.ts";
import { data, drop, get, isFar, keepTicket, post, saveAs } from "../talk.ts";
import { Models } from "./models.tsx";

const PAGES = [["models", "Models"], ["answers", "Answers"], ["web", "Web search"], ["sound", "Voice and pictures"], ["data", "Your data"], ["sites", "Websites"], ["code", "For your code"], ["about", "About"]] as const;

export function Settings({ page }: { page: string | null }) {
  const at = PAGES.find(([p]) => p === page)?.[0] ?? "models", s = useShared(), p = s.house!.prefs, save = (o: Record<string, unknown>, says = "") => void savePrefs(o).then(() => says && toast(says)).catch(oops);
  if (isFar()) return <div class="room"><div class="scroll"><div class="wide-lane"><h1>Settings</h1><p class="say">Everything is set on the computer at home. On this phone you can choose between light and dark.</p><Look /></div></div></div>;
  return <div class="room settings"><nav class="side" aria-label="Settings"><div class="side-in"><ul>{PAGES.map(([id, t]) => <li key={id} class={id === at ? "on" : ""}><button type="button" class="row" onClick={() => go("settings", id)}><span>{t}</span></button></li>)}</ul></div></nav>
    <section class="middle"><div class="scroll" key={at}><div class="wide-lane">
      {at === "models" && <Models />}
      {at === "answers" && <><header class="top"><h1>Answers</h1></header><div class="setlist">
        <Words words={p.words} save={(words) => save({ words }, "Saved for every chat.")} />
        <Item says="Rest after" hint="When nothing is asked for a while, the model leaves the memory of this computer. It wakes again with your next question."><Pick says="Rest after" now={String(p.idleMinutes)} of={[["5", "5 min"], ["15", "15 min"], ["60", "1 hour"], ["0", "Never"]] as const} pick={(v) => save({ idleMinutes: Number(v) })} /></Item>
        <Item says="Remember what was read" hint="Come back to a long chat tomorrow and the model goes on where it was, instead of reading it all again. The copies stay on this computer and go when you delete the chat."><Pick says="Remember what was read" now={String(p.keepRead)} of={[["0", "Off"], ["4", "Up to 4 GB"], ["20", "Up to 20 GB"]] as const} pick={(v) => save({ keepRead: Number(v) }, v === "0" ? "Off. The copies are gone." : "Saved.")} /></Item>
        <Item says="Room for long chats" hint="How much text the model holds at one time. More room takes more memory. By itself, Nefas picks what fits."><Pick says="Room" now={String(p.memoryRoom)} of={[["0", "By itself"], ["8192", "Normal"], ["16384", "Large"], ["32768", "Very large"]] as const} pick={(v) => save({ memoryRoom: Number(v) }, "Used from the next time the model wakes.")} /></Item>
        <Item says="Graphics chip" hint="Makes answers much faster when it has enough memory. Switch it off if the screen flickers or the model does not start."><Pick says="Graphics chip" now={p.graphics} of={[["auto", "Use it"], ["off", "Off"]] as const} pick={(graphics) => save({ graphics }, "Used from the next time the model wakes.")} /></Item>
        <Item says="Light and dark" hint=""><Look /></Item></div></>}
      {at === "web" && <Web />}
      {at === "sound" && <Sound />}
      {at === "data" && <Data />}
      {at === "sites" && <Sites />}
      {at === "code" && <Code />}
      {at === "about" && <About />}
    </div></div></section></div>;
}
const Item = ({ says, hint, children }: { says: string; hint: preact.ComponentChildren; children?: preact.ComponentChildren }) => <div class={`item${children ? "" : " lone"}`}><div><b>{says}</b>{hint && <p>{hint}</p>}</div><div>{children}</div></div>;
function Look() { const s = useShared(), [t, setT] = useState(s.house?.prefs?.theme ?? (localStorage.getItem("nefas-theme") as "system" | null) ?? "system"); return <Pick says="Light and dark" now={t} of={[["system", "Like the computer"], ["light", "Light"], ["dark", "Dark"]] as const} pick={(theme) => { setT(theme); wear(theme); if (!isFar()) void savePrefs({ theme }).catch(oops); }} />; }
function Words({ words, save }: { words: string; save: (w: string) => void }) { const [t, setT] = useState(words); return <div class="item tall"><div><b>Keep in mind, always</b><p>Tell it once how you want answers. It is read before every chat.</p></div><div><Grow rows={5} most={14} value={t} set={setT} maxLength={8000} aria-label="Keep in mind, always" placeholder="Short and blunt. I run a small bakery. Say when you are guessing." /><div class="acts"><Button small kind="sun" disabled={t === words} onClick={() => save(t)}>Save</Button></div></div></div>; }

function Web() {
  const p = useShared().house!.prefs, [token, setToken] = useState(""), [addr, setAddr] = useState(p.searchAddress);
  return <><header class="top"><div><h1>Web search</h1><p class="say">Off until you switch it on. When it is on, your search words leave this computer, and Nefas reads the pages it finds. Your files and chats do not go out.</p></div><Switch on={p.web} says={p.web ? "On" : "Off"} flip={(web) => void savePrefs({ web }).catch(oops)} /></header><div class="setlist">
    <Item says="Search with" hint={{ tavily: "Works without an account. Everybody without one shares a limit; when it is reached, Nefas uses Wikipedia instead.", wikipedia: "Only Wikipedia. Good for facts, not for news or prices.", searxng: "A SearXNG of your own. It has to allow answers in JSON." }[p.searchWith]}><Pick says="Search with" now={p.searchWith} of={[["tavily", "Tavily"], ["wikipedia", "Wikipedia"], ["searxng", "My own"]] as const} pick={(searchWith) => void savePrefs({ searchWith }).catch(oops)} /></Item>
    {p.searchWith === "tavily" && <Item says="Your own Tavily token" hint="Only if you have an account there. It is saved on this computer."><form class="path-row" onSubmit={(e) => { e.preventDefault(); savePrefs({ searchToken: token }).then(() => { setToken(""); toast("Saved."); }, oops); }}><input type="password" autocomplete="off" value={token} onInput={(e) => setToken(e.currentTarget.value)} placeholder={p.searchToken ? "One is saved" : "None"} aria-label="Your own Tavily token" /><Button small type="submit" disabled={!token && !p.searchToken}>{token || !p.searchToken ? "Save" : "Take it out"}</Button></form></Item>}
    {p.searchWith === "searxng" && <Item says="Address" hint="Where your SearXNG answers."><form class="path-row" onSubmit={(e) => { e.preventDefault(); savePrefs({ searchAddress: addr.trim() }).then(() => toast("Saved."), oops); }}><input value={addr} onInput={(e) => setAddr(e.currentTarget.value)} placeholder="http://localhost:8080" aria-label="Address" /><Button small type="submit">Save</Button></form></Item>}
  </div><WentOut /></>;
}
function WentOut() {
  const [l, setL] = useState<{ at: number; why: string; host: string; what: string }[]>([]); useEffect(() => { get<typeof l>("/went-out").then(setL).catch(oops); }, []);
  return <section class="block"><h2>Everything that went out</h2><p class="hush">Nefas writes down each time it uses the internet: downloads, searches, pages, updates and the phone connection. Nothing else can leave: this is the only way out in the code.</p>{l.length ? <div class="rows log">{l.slice(0, 60).map((x, i) => <div key={i}><span>{when(x.at)}</span><b>{x.host}</b><span>{x.what}</span></div>)}</div> : <p class="hush">Nothing yet.</p>}</section>;
}
function Sound() {
  const s = useShared(), h = s.house!, v = h.voice, pic = h.pictures, [own, setOwn] = useState(h.prefs.pictureEngine), [bin, setBin] = useState<"voice" | "pictures" | null>(null);
  return <><header class="top"><h1>Voice and pictures</h1></header><div class="setlist">
    <Item says="Voice" hint={v.can ? v.ready ? "Listening and speaking work on this computer." : `One download of ${gb(v.bytes)}.` : "There is no voice engine for this kind of computer."}>{v.can && (running(s.loads.voice) ? <div class="grow"><Loading l={s.loads.voice} /><Button small onClick={() => stopLoad("voice")}>Stop</Button></div> : v.ready ? <Button small onClick={() => setBin("voice")}>Delete voice</Button> : <Button small kind="sun" onClick={attempt(() => post("/voice/bring"))}>Get voice</Button>)}</Item>
    {v.can && <Item says="It hears" hint={v.hearing === "many" ? "25 European languages. The part for this is bigger." : "English."}><Pick says="It hears" now={v.hearing} of={[["english", "English"], ["many", `25 languages${v.many.here ? "" : `, ${gb(v.many.bytes)}`}`]] as const} pick={(hearing) => void savePrefs({ hearing }).then(freshHouse).catch(oops)} /></Item>}
    <Item says="Pictures" hint={pic.can ? pic.ready ? `${pic.model}, ${pic.licence}.` : `One download of ${gb(pic.bytes)}.` : pic.why}>{pic.can && (running(s.loads.pictures) ? <div class="grow"><Loading l={s.loads.pictures} /><Button small onClick={() => stopLoad("pictures")}>Stop</Button></div> : pic.ready ? <Button small onClick={() => setBin("pictures")}>Delete the picture model</Button> : <Button small kind="sun" onClick={attempt(() => post("/pictures/bring"))}>Get pictures</Button>)}</Item>
    <Item says="Your own picture engine" hint="For computers without a ready one: the place of the sd-cli program from stable-diffusion.cpp that you built yourself."><form class="path-row" onSubmit={(e) => { e.preventDefault(); savePrefs({ pictureEngine: own.trim() }).then(freshHouse).then(() => toast("Saved."), oops); }}><input value={own} onInput={(e) => setOwn(e.currentTarget.value)} placeholder="None" aria-label="Your own picture engine" spellcheck={false} /><Button small type="submit">Save</Button></form></Item></div>
    {bin && <Sure title={bin === "voice" ? "Delete voice?" : "Delete the picture model?"} says={bin === "voice" ? "Nefas can be made to hear and speak again with one download." : "Your pictures stay. You can download the model again."} yes="Delete it" shut={() => setBin(null)} does={() => drop(bin === "voice" ? "/voice" : "/picture-parts").then(freshHouse)} />}</>;
}
function Data() {
  const [z, setZ] = useState<Record<string, number> & { home?: never } | null>(null), h = useShared().house!, [sure, setSure] = useState(false), [typed, setTyped] = useState(""), file = useRef<HTMLInputElement>(null), load = () => get<Record<string, number>>("/storage").then((x) => setZ(x as never)).catch(oops);
  useEffect(() => { void load(); }, []);
  const parts = [["chats", "Chats, characters and what was read in your files"], ["models", "Models"], ["engines", "Engines"], ["voice", "Voice"], ["pictures", "Pictures you made"], ["read", "What the model remembers of your chats"], ["scratch", "Leftovers"]] as const, all = z ? parts.reduce((n, [k]) => n + (z[k] ?? 0), 0) : 0;
  return <><header class="top"><div><h1>Your data</h1><p class="path">{tilde(h.home)}</p></div>{z && <b class="big">{gb(all)}</b>}</header>
    {z && <div class="rows sizes">{parts.filter(([k]) => z[k] > 0).map(([k, t]) => <div key={k}><b>{t}</b><span class="sizebar"><i style={{ transform: `scaleX(${Math.max(0.004, z[k] / all)})` }} /></span><span>{gb(z[k])}</span></div>)}</div>}
    <div class="setlist"><Item says="Save all chats" hint="One file with every chat. It can be read by any Nefas."><Button small icon="save" onClick={() => void data("POST", "/export", {}).then((b) => saveAs(b, "nefas-chats.json")).catch(oops)}>Save to a file</Button></Item>
      <Item says="Bring chats in" hint="From a file that Nefas saved. Nothing you have is overwritten."><Button small onClick={() => file.current?.click()}>Pick the file</Button><input type="file" hidden ref={file} accept=".json,application/json" onChange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (f) f.text().then((t) => post<{ count: number }>("/import", JSON.parse(t))).then((r) => toast(`${many(r.count, "chat")} brought in.`)).catch((x) => (x instanceof SyntaxError ? toast("That is not a chat file.", "Pick a file that Nefas saved.", false) : oops(x))); }} /></Item>
      <Item says="Clear leftovers" hint="Downloads that were stopped halfway, and scratch files."><Button small onClick={attempt(async () => { await post("/storage/tidy"); await load(); toast("Cleared."); })}>Clear</Button></Item>
      <Item says="Browsers that may open Nefas" hint="Each browser you opened Nefas in keeps its own ticket for 90 days. This ends all of them except this one."><Button small onClick={attempt(async () => { keepTicket((await post<{ token: string }>("/windows/close")).token); toast("Only this window is let in now."); })}>End the others</Button></Item>
      <Item says="Delete everything" hint="Chats, characters, memories, pictures, models and settings, all of it. Nefas then stops. This cannot be taken back.">{sure ? <form class="path-row" onSubmit={(e) => { e.preventDefault(); post("/everything/delete", { sure: typed.trim().toLowerCase() }).then(() => { document.documentElement.dataset.over = "yes"; dispatchEvent(new Event("nefas-over")); }, oops); }}><input autoFocus value={typed} onInput={(e) => setTyped(e.currentTarget.value)} placeholder="Type: delete everything" aria-label="Type: delete everything" /><Button small kind="sun" type="submit" disabled={typed.trim().toLowerCase() !== "delete everything"}>Delete</Button></form> : <Button small onClick={() => setSure(true)}>Delete everything</Button>}</Item></div></>;
}
function Sites() {
  const [l, setL] = useState<{ id: string; origin: string; name: string; made: number; seen: number; asked: number }[] | null>(null), load = () => get<{ sites: NonNullable<typeof l> }>("/sites").then((x) => setL(x.sites)).catch(oops); useEffect(() => { void load(); }, []);
  return <><header class="top"><div><h1>Websites</h1><p class="say">Sites you connected with the Connect Nefas button. They can ask your model while Nefas runs. They cannot see your chats, files, folders or settings.</p></div></header>
    {l && <div class="setlist">{l.map((x) => <Item key={x.id} says={new URL(x.origin).host} hint={`${x.asked ? `Asked ${many(x.asked, "time")}, last ${when(x.seen)}` : "Has not asked anything yet"}. Connected ${when(x.made)}.`}><Button small onClick={attempt(async () => { await drop(`/sites/${x.id}`); await load(); toast(`${new URL(x.origin).host} is disconnected.`); })}>Disconnect</Button></Item>)}
      {!l.length && <Item says="No website is connected" hint={<>Press Connect Nefas on a site that has the button. Try it on <a class="ulink" href="https://nefas.app/connect" target="_blank" rel="noopener noreferrer">nefas.app/connect</a>.</>} />}</div>}</>;
}
function Code() {
  const [t, setT] = useState<{ token: string; address: string } | null>(null), [show, setShow] = useState(false), h = useShared().house!; useEffect(() => { get<NonNullable<typeof t>>("/access-token").then(setT).catch(oops); }, []);
  if (!t) return null;
  const curl = `curl ${t.address}/chat/completions \\\n  -H "Authorization: Bearer ${show ? t.token : "$NEFAS_TOKEN"}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"model": "${h.model ?? "qwen3.5-4b"}", "messages": [{"role": "user", "content": "Is my dating profile bad? Be honest."}]}'`;
  return <><header class="top"><div><h1>For your code</h1><p class="say">Programs on this computer can ask your models too. They need the address and the access token, so that a website you happen to visit cannot.</p></div></header><div class="setlist">
    <Item says="Address" hint="Speaks the common chat completions shape, so most tools only need these two lines."><div class="value"><code>{t.address}</code><Copy text={t.address} /></div></Item>
    <Item says="Access token" hint="Whoever has it can ask your models and your shelves of files while Nefas runs. It cannot say yes to a task."><div class="value"><code>{show ? t.token : "n_••••••••••••••••"}</code><Button small onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}</Button><Copy text={t.token} /></div><button type="button" class="ulink" onClick={() => void post<NonNullable<typeof t>>("/access-token").then((x) => { setT(x); toast("New token made.", "The old one stopped working."); }).catch(oops)}>Make a new one</button></Item>
    <div class="code"><header><span>Terminal</span><Copy text={curl} /></header><pre><code>{curl}</code></pre></div>
    <Item says="SDK" hint="For JavaScript and TypeScript."><div class="value"><code>npm install nefas-sdk</code><Copy text="npm install nefas-sdk" /></div></Item>
    <Item says="MCP" hint="For other AI tools on this computer."><div class="value"><code>npx nefas mcp</code><Copy text="npx nefas mcp" /></div></Item></div></>;
}
function About() {
  const h = useShared().house!, [e, setE] = useState<{ what: string; name: string; version: string; licence: string; from?: string }[]>([]), [gone, setGone] = useState(false); useEffect(() => { get<typeof e>("/engines").then(setE).catch(oops); }, []);
  return <><header class="top"><div><h1>Nefas {h.version}</h1><p class="say">Uncensored AI that runs on your own computer. Open source, used at your own risk.</p></div><Button disabled={gone} onClick={attempt(async () => { setGone(true); await post("/stop"); })}>Stop Nefas</Button></header>
    <div class="setlist"><Item says="What it will not do" hint="Nothing sexual with children, no sexual pictures of real people, no help building weapons. A check on this computer looks at questions, characters and picture requests. It is a small check and it makes mistakes in both directions." />
      <Item says="How good are the answers" hint="A model on a home computer can be wrong and sound sure. Check what matters: money, health, law." />
      <Item says="A newer version" hint={'Nefas never looks by itself. Type "npx nefas update" when you want to know.'}><div class="value"><code>npx nefas update</code><Copy text="npx nefas update" /></div></Item></div>
    <section class="block"><h2>Built with</h2><div class="rows log">{e.map((x) => <div key={x.name}><span>{x.what}</span><b>{x.name}</b><span>{x.version}, {x.licence}</span></div>)}</div></section></>;
}
void Icon;
