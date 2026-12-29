// The house itself: the row of rooms along the top, and the room you are in.
import { useEffect, useState } from "preact/hooks";
import { Button, Icon, Mark, Menu, Tool } from "./bits.tsx";
import { go, guide, isDark, nameOf, oops, savePrefs, useShared, wear } from "./state.ts";
import { isFar } from "./talk.ts";
import { Ask } from "./rooms/ask.tsx";
import { Characters } from "./rooms/characters.tsx";
import { Files } from "./rooms/files.tsx";
import { First } from "./rooms/first.tsx";
import { Phone } from "./rooms/phone.tsx";
import { Pictures } from "./rooms/pictures.tsx";
import { Settings } from "./rooms/settings.tsx";
import { ModelMenu } from "./rooms/talk.tsx";
import { Tasks } from "./rooms/tasks.tsx";
import { Voice } from "./rooms/voice.tsx";

const ROOMS = [["ask", "Ask"], ["files", "Files"], ["voice", "Voice"], ["pictures", "Pictures"], ["characters", "Characters"], ["tasks", "Tasks"], ["phone", "Phone"]] as const;

export function ThemeButton() { const [d, setD] = useState(isDark()); return <Tool icon={d ? "sun" : "moon"} says={d ? "Light" : "Dark"} onClick={() => { const t = d ? "light" : "dark"; document.documentElement.classList.add("fade"); wear(t); setD(!d); if (!isFar()) void savePrefs({ theme: t }).catch(oops); setTimeout(() => document.documentElement.classList.remove("fade"), 700); }} />; }

export function App({ far }: { far?: preact.ComponentChildren }) {
  const s = useShared(), h = s.house, [room, id] = s.way, [over, setOver] = useState(false);
  useEffect(() => { const f = () => setOver(true); addEventListener("nefas-over", f); return () => removeEventListener("nefas-over", f); }, []);
  // on a narrow screen the rows of rooms and settings scroll sideways: keep the open one in view
  useEffect(() => { for (const e of document.querySelectorAll(".rooms-row .on,.settings .side .on")) e.scrollIntoView({ block: "nearest", inline: "center" }); }, [s.way.join("/"), !h]);
  if (over) return <Alone title="Everything is deleted." says='Nefas has stopped. Type "npx nefas" to start again from nothing.' />;
  if (s.out) return <Alone title="This window has not been let in." says={'Type "npx nefas" in the terminal. It opens Nefas for you, already let in.'} code="npx nefas" />;
  if (!h) return s.cut ? <Alone title="Nefas is not running." says="Start it in the terminal. This page comes back by itself." code="npx nefas" /> : <div class="app" />;
  if (!isFar() && !h.prefs.firstRunDone && !["settings"].includes(room)) return <><First theme={<ThemeButton />} /><Toast /></>;
  const rooms = ROOMS.filter(([r]) => (guide.on ? ["ask", "files", "characters", "tasks"].includes(r) : !isFar() || !["files", "tasks", "phone"].includes(r))), at = rooms.some(([r]) => r === room) || (room === "settings" && !guide.on) ? room : "ask";
  const out = guide.on ? ["none", guide.on.chip] : isFar() ? ["encrypted", "Encrypted to your computer"] : h.web ? ["web", "Web search on"] : h.line.on ? ["phone", "Phone connection on"] : ["none", "Internet not in use"];
  const loading = Object.values(s.loads).find((l) => l.state === "loading");
  return <div class={`app${isFar() ? " far" : ""}`}>
    <header class="head"><button type="button" class="brand" onClick={() => go("ask")} aria-label="Nefas, start"><Mark /></button>
      <nav class="rooms-row" aria-label="Rooms">{rooms.map(([r, t]) => <button type="button" key={r} class={r === at ? "on" : ""} aria-current={r === at ? "page" : undefined} onClick={() => go(r)}><span>{t}</span></button>)}</nav>
      <div class="tools">{far}{loading && !isFar() && <button type="button" class="chip" onClick={() => go("settings", "models")} title={loading.label}><i class="fill" style={{ "--p": `${Math.round((loading.have / loading.all) * 100)}%` } as never} />{Math.floor((loading.have / loading.all) * 100)}%</button>}
        <button type="button" class={`chip net ${out[0]}`} title="What leaves this computer" disabled={!!guide.on} onClick={() => go("settings", isFar() ? null : "web")}><i />{out[1]}</button>
        {!guide.on && at !== "ask" && at !== "files" && <Menu says="Model" right face={<><i class={`dot ${h.mood.state}`} />{nameOf(h.model) || "No model"}<Icon is="down" size={13} /></>} class="model-chip">{(shut) => <ModelMenu shut={shut} />}</Menu>}
        <ThemeButton />{!isFar() && !guide.on && <Tool icon="set" says="Settings" class={at === "settings" ? "on" : ""} onClick={() => go("settings")} />}</div></header>
    {s.cut && <div class="cutline">{isFar() ? "The line to your computer broke. Trying again." : "Nefas stopped answering. If you closed the terminal, type npx nefas again."}</div>}
    {at === "ask" && <Ask id={id ?? null} />}{at === "files" && <Files id={id ?? null} />}{at === "voice" && <Voice id={id ?? null} />}{at === "pictures" && <Pictures id={id ?? null} />}{at === "characters" && <Characters id={id ?? null} />}{at === "tasks" && <Tasks id={id ?? null} />}{at === "phone" && <Phone />}{at === "settings" && <Settings page={id ?? null} />}
    <Toast /></div>;
}
function Toast() { const t = useShared().toast; return t ? <div class={`toast${t.good ? "" : " no"}`} role="status"><b>{t.what}</b>{t.next && <span>{t.next}</span>}</div> : null; }
export function Alone({ title, says, code, children }: { title: string; says: string; code?: string; children?: preact.ComponentChildren }) { return <div class="alone"><i class="beam" /><div><span class="brand" role="img" aria-label="Nefas"><Mark /></span><h1>{title}</h1><p>{says}</p>{code && <pre>{code}</pre>}{children}</div></div>; }
void Button;
