// nefas.app/phone: the window of the Nefas at home, on a phone. Everything it shows comes through the encrypted line.
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { Far, readLink, type Kept } from "../../../app/src/phone/wire/far.ts";
import { App, Alone, ThemeButton } from "../../../app/ui/app.tsx";
import { Button, Menu, Sheet, Sure, Icon } from "../../../app/ui/bits.tsx";
import { listenOn, set, toast, watchWay, wear, type Theme } from "../../../app/ui/state.ts";
import { carryWith } from "../../../app/ui/talk.ts";
import "../../../app/ui/style.css";
import "../../style/phone.css";

const KEEP = "nefas-phone", base = (s: string) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), unbase = (s: string) => atob(s.replace(/-/g, "+").replace(/_/g, "/"));
const good = (k: Partial<Kept> | null): Kept | null => (k && /^[0-9a-f]{32}$/.test(k.room ?? "") && [k.home, k.self, k.pair].every((x) => /^[\w-]{43}$/.test(x ?? "")) ? { room: k.room!, home: k.home!, self: k.self!, pair: k.pair!, since: Number(k.since) || Date.now() } : null);
function kept(): Kept | null { try { return good(JSON.parse(localStorage.getItem(KEEP) ?? "null")); } catch { return null; } }
function keep(k: Kept | null): void { try { if (k) localStorage.setItem(KEEP, JSON.stringify(k)); else localStorage.removeItem(KEEP); } catch { /* this browser keeps nothing: it works until the page is closed */ } }

// An app on the iPhone's home screen has a memory of its own, apart from the browser. So the address it was made from brings the pairing along.
const carried = /^#p=([\w-]+)$/.exec(location.hash)?.[1], own = matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
if (carried && !kept()) try { keep(good(JSON.parse(unbase(carried)))); } catch { /* a broken address */ }
const link = readLink(location.href);
if (link || (carried && !own)) history.replaceState(null, "", location.pathname);

const name = /iPhone/.test(navigator.userAgent) ? "iPhone" : /iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ? "iPad" : /Android/.test(navigator.userAgent) ? "Android phone" : "Browser";
const apple = name === "iPhone" || name === "iPad", small = matchMedia("(max-width: 900px)").matches || navigator.maxTouchPoints > 0;
const line = new Far({ relay: `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/relay`, kept: kept(), link: link ?? undefined, name, keep });
carryWith({ far: true, call: (m, p, b, s) => (b instanceof Blob ? b.arrayBuffer().then((x) => line.call(m, p, new Uint8Array(x), s)) : line.call(m, p, b, s)) });

let asked: { prompt(): Promise<unknown> } | null = null;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); asked = e as never; });

function Mine() {
  const [home, setHome] = useState(false), [bin, setBin] = useState(false);
  const put = () => { if (asked) { void asked.prompt(); return; } if (apple) { history.replaceState(null, "", `#p=${base(JSON.stringify(line.kept))}`); } setHome(true); };
  return <><Menu says="This phone" right face={<Icon is="more" size={18} />} class="tool">{(shut) => <>{!own && <button type="button" onClick={() => { shut(); put(); }}>Put it on the home screen</button>}<button type="button" onClick={() => { shut(); setBin(true); }}>Forget this computer</button></>}</Menu>
    {home && <Sheet title="On the home screen" shut={() => { setHome(false); if (location.hash.startsWith("#p=")) history.replaceState(null, "", "#/ask"); }}><ol class="howto-phone">{(apple ? ["Press the Share button of your browser.", "Pick Add to Home Screen, then Add."] : ["Open the menu of your browser.", "Pick Add to home screen or Install."]).map((x) => <li key={x}>{x}</li>)}</ol>{apple && <p class="hush">Do this now, while this note is open. The address holds your pairing, so do not send it to anybody.</p>}</Sheet>}
    {bin && <Sure title="Forget this computer?" says="This phone forgets the pairing. To use it again, scan a new code on the computer. Your chats stay on the computer." yes="Forget it" shut={() => setBin(false)} does={async () => { line.close(); keep(null); location.replace(location.pathname); }} />}</>;
}

function Page() {
  const [, turn] = useState(0), [ever, setEver] = useState(false);
  useEffect(() => {
    let stop: AbortController | null = null;
    line.onChange = () => {
      turn((n) => n + 1);
      if (line.state === "ready") { setEver(true); if (link && !own) toast("This phone is paired."); stop?.abort(); stop = new AbortController(); void listenOn(stop.signal); }
      else if (stop) { stop.abort(); stop = null; set({ cut: true }); }
    };
    line.connect();
    // a phone that wakes up has a dead line and does not know it yet
    const wake = () => { if (document.visibilityState === "visible" && ["offline", "asleep"].includes(line.state)) line.connect(); };
    document.addEventListener("visibilitychange", wake); addEventListener("online", wake);
    return () => { document.removeEventListener("visibilitychange", wake); removeEventListener("online", wake); };
  }, []);
  const again = <div class="acts"><Button onClick={() => { keep(null); location.replace(location.pathname); }}>Pair again</Button></div>;
  if (line.state === "ready" || (ever && ["connecting", "offline"].includes(line.state))) return <App far={<Mine />} />;
  if (line.state === "check") return <Alone title="Is this number on your computer?" says="Say yes on the computer only if both numbers are the same."><p class="number" aria-label={line.number.split("").join(" ")}>{line.number.slice(0, 3)} {line.number.slice(3)}</p></Alone>;
  if (line.state === "asleep") return <Alone title="Your computer does not answer." says="It has to be on and awake, with Nefas running and the phone connection switched on. This page goes on by itself as soon as it is there.">{line.kept && <Mine />}</Alone>;
  if (line.state === "no-pass") return <Alone title="The connection is closed." says={line.what}>{again}</Alone>;
  if (line.state === "refused") return <Alone title="This code does not work." says={line.what} />;
  if (["removed", "gone"].includes(line.state)) return <Alone title="This phone is not paired any more." says={line.what}>{again}</Alone>;
  if (line.state === "offline") return <Alone title="No connection." says="Check the internet on this phone. The page tries again by itself." />;
  if (line.state === "connecting") return <Alone title="Looking for your computer." says="This takes a moment." />;
  return <Alone title={small ? "Pair this phone with your computer." : "This page is for your phone."} says={small ? "Start Nefas on your computer, open Phone there, and scan the code with the camera of this phone." : "Start Nefas on your computer, open Phone there, and scan the code with the camera of your phone. It leads here."} code="npx nefas"><p class="hush"><a class="ulink" href="/your-phone">How the phone connection works</a></p></Alone>;
}
void ThemeButton;

let t: Theme = "system";
try { t = (localStorage.getItem("nefas-theme") as Theme) ?? "system"; } catch { /* fine */ }
wear(t); watchWay();
render(<Page />, document.getElementById("nefas")!);
