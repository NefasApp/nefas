// The first visit, in the four steps the website shows: the command, the look at the computer, the download, the first question.
import { useEffect, useState } from "preact/hooks";
import { Button, Grow, Icon, Loading, Mark, running, stopLoad } from "../bits.tsx";
import { attempt, freshHouse, gb, go, oops, savePrefs, useShared } from "../state.ts";
import { post } from "../talk.ts";
import type { Chat, ModelRow } from "../types.ts";
import { Own } from "./models.tsx";
import { useConvo } from "./talk.tsx";

const STEPS = [["Run one command", "Type it in a terminal. Nefas opens in your browser."], ["It looks at your computer", "It suggests the open model that fits and says how big the download is before it starts."], ["It downloads the model", "One time. This is the only part that needs the internet."], ["Ask, with the internet off", "The model answers from your own computer. Swap model whenever you want."]];

export function First({ theme }: { theme: preact.ComponentChildren }) {
  const s = useShared(), h = s.house!, here = h.models.find((m) => m.here), [want, setWant] = useState<string | null>(null), [own, setOwn] = useState(false), [q, setQ] = useState(""), [all, setAll] = useState(false);
  const moving = Object.values(s.loads).find((l) => running(l) && h.models.some((m) => m.id === l.id)), mine = h.models.find((m) => m.id === (moving?.id ?? want ?? h.pick)) ?? h.models[0], l = s.loads[mine.id];
  const step = here ? 3 : moving || (l && ["failed", "stopped"].includes(l.state)) ? 2 : 1;
  const v = useConvo(null, { made: (id) => { void savePrefs({ firstRunDone: true }).then(() => go("ask", id)); } });
  useEffect(() => { if (here && !h.model) void post("/model", { id: here.id, wake: true }).then(freshHouse).catch(oops); else if (here) void post("/model", { id: here.id, wake: true }).catch(() => {}); }, [here?.id]);
  const c = h.machine, others = h.models.filter((m) => m.id !== mine.id && (all || m.fit === "good" || m.fit === "slow")).sort((a, b) => a.bytes - b.bytes);
  const line = (m: ModelRow) => <button type="button" class="chip" key={m.id} disabled={m.fit === "no-room"} onClick={() => setWant(m.id)}>{m.name}, {gb(m.bytes)}{m.fit === "too-big" ? `, needs ${m.memoryGB} GB memory` : m.fit === "slow" ? ", slower" : m.bytes < mine.bytes ? ", faster" : ""}</button>;
  const bar = (chip?: preact.ComponentChildren) => <div class="win-bar"><i class="sq" /><i class="sq" /><b>Nefas</b><span>{location.host}</span><span class="sp" />{chip}</div>;
  return <div class="first"><i class="ray" /><header><span class="brand" role="img" aria-label="Nefas"><Mark /></span><span class="sp" />{theme}</header>
    <div class="first-in"><div class="left"><h1>Four steps from nothing to an answer.</h1>
      <ol class="four"><i class="sun" style={{ transform: `translateY(${step * 100}%)` }} />{STEPS.map(([t, p], i) => <li key={t} class={i === step ? "on" : i < step ? "did" : ""} aria-current={i === step ? "step" : undefined}><h3>{t}{i < step && <Icon is="yes" size={19} />}</h3><p>{p}</p></li>)}</ol></div>
      <div class="right"><i class="slab" /><div class="win" key={step}>
        {step === 1 && <>{bar()}<div class="frows"><div><span>This computer</span><b>{c.laptop ? "Laptop" : c.system}, {c.chip}</b></div><div><span>Memory</span><b>{c.memoryGB} GB{c.graphics && !c.graphics.shared ? `, and ${c.graphics.memoryGB} GB on the graphics card` : ""}</b></div><div><span>Free space</span><b>{c.freeGB} GB</b></div></div>
          <div class="pick"><div><small>{mine.id === h.pick ? "Fits this computer" : mine.why}</small><strong>{mine.name}</strong></div><span class="size">{gb(mine.bytes + h.engineBytes)} download</span></div>
          <p class="pick-says">{mine.says}</p>
          <div class="acts"><Button kind="sun" icon="save" disabled={mine.fit === "no-room"} onClick={attempt(() => post(`/models/${mine.id}/bring`))}>Download it</Button><Button onClick={() => setOwn(true)}>I have a model file</Button></div>
          <div class="others">{others.slice(0, all ? 20 : 4).map(line)}{!all && <button type="button" class="ulink" onClick={() => setAll(true)}>Show all</button>}</div></>}
        {step === 2 && <>{bar()}<div class="dl"><h2>{mine.name}</h2><p class="hush">Open model, saved on this computer</p>{l && <Loading l={l} />}<div class="acts">{running(l) ? <Button onClick={() => stopLoad(mine.id)}>Stop</Button> : <><Button kind="sun" onClick={attempt(() => post(`/models/${mine.id}/bring`))}>{l?.state === "failed" ? "Try again" : "Go on"}</Button><Button onClick={() => { setWant(null); const n = { ...s.loads }; delete n[mine.id]; void import("../state.ts").then((x) => x.set({ loads: n })); }}>Pick another model</Button></>}</div><p class="dl-note">After this, Nefas works without internet. You can close this page, the download goes on while Nefas runs.</p></div></>}
        {step === 3 && <>{bar(<span class="chip hot"><i />Internet not in use</span>)}<div class="ask1"><h2>{here!.name} is ready.</h2><p class="hush">Turn the internet off if you like. The answer comes from this computer.</p><form onSubmit={(e) => { e.preventDefault(); if (q.trim()) void v.send({ text: q.trim() }).catch(oops); }}><Grow rows={3} most={8} value={q} set={setQ} autoFocus placeholder="My landlord sent a new contract. What should I look at first?" aria-label="Your first question" onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.currentTarget.form!.requestSubmit(); } }} /><div class="acts"><Button kind="sun" type="submit" disabled={!q.trim() || v.busy}>{v.busy ? "Waking the model" : "Ask"}</Button><Button onClick={() => void savePrefs({ firstRunDone: true }).then(() => go("ask")).catch(oops)}>Look around first</Button></div></form></div></>}
      </div></div></div>
    {own && <Own shut={() => setOwn(false)} />}</div>;
}
export type { Chat };
