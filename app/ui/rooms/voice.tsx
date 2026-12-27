// The living room: say it, and hear the answer. The words stand next to it.
import { useEffect, useRef, useState } from "preact/hooks";
import { Button, Face, Icon, Loading, Menu, Pick, running, stopLoad } from "../bits.tsx";
import { Ear, micTrouble, Mouth, Sentences } from "../ears.ts";
import { attempt, gb, go, oops, savePrefs, toast, useShared } from "../state.ts";
import { data, get, isFar, post } from "../talk.ts";
import type { Character } from "../types.ts";
import { postWav, useConvo } from "./talk.tsx";

type Now = "ready" | "listening" | "hearing" | "writing" | "thinking" | "speaking";
const SAYS: Record<Now, string> = { ready: matchMedia("(pointer:coarse)").matches ? "Hold the button and talk" : "Hold the button, or press the space bar, and talk", listening: "Listening", hearing: "Listening", writing: "Writing down what you said", thinking: "Thinking", speaking: "Speaking" };

/** 48 bars that follow the real sound of the microphone. While Nefas speaks they move by themselves. */
function Wave({ state, level }: { state: Now; level: { v: number } }) {
  const at = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let f = 0; const h = new Array(48).fill(0.05), still = matchMedia("(prefers-reduced-motion:reduce)").matches;
    const turn = (t: number) => {
      const bars = at.current?.children; if (!bars) return;
      const live = state === "listening" || state === "hearing";
      if (live) { h.push(Math.min(1, 0.05 + level.v * 7)); h.shift(); }
      for (let i = 0; i < 48; i++) { const to = live ? h[i] : state === "speaking" && !still ? 0.16 + 0.62 * Math.abs(Math.sin(t / 260 + i * 0.55) * Math.sin(t / 610 + i * 0.21)) : state === "thinking" && !still ? 0.06 + 0.1 * (1 + Math.sin(t / 300 + i * 0.28)) : 0.05 + 0.05 * (1 + Math.sin(i * 0.7)); if (!live) h[i] += (to - h[i]) * 0.2; (bars[i] as HTMLElement).style.transform = `scaleY(${h[i]})`; }
      f = requestAnimationFrame(turn);
    };
    f = requestAnimationFrame(turn); return () => cancelAnimationFrame(f);
  }, [state]);
  return <div class="wave" ref={at} aria-hidden="true">{Array.from({ length: 48 }, (_, i) => <i key={i} />)}</div>;
}

export function Voice({ id }: { id: string | null }) {
  const s = useShared(), h = s.house!, vs = h.voice, l = s.loads.voice;
  if (!vs.can) return <div class="room open-room"><i class="patch" /><div class="hello"><h1>There is no voice engine for this kind of computer.</h1><p class="say">Everything else in Nefas works without it.</p></div></div>;
  if (!vs.ready) return <div class="room open-room"><i class="patch" /><div class="hello"><h1>Talk to it and hear it answer.</h1><p class="say">{isFar() ? "Open Voice on the computer once and get the voice engine there. Then you can talk to it from this phone too." : `Listening and speaking both happen on this computer. That takes one download of ${gb(vs.bytes)}, and works without internet afterwards.`}</p>
    {running(l) ? <><Loading l={l} /><div class="acts"><Button onClick={() => stopLoad("voice")}>Stop</Button></div></> : <>{l?.state === "failed" && <div class="bad"><b>{l.what}</b><p>{l.next}</p></div>}{!isFar() && <div class="acts"><Button kind="sun" icon="save" onClick={attempt(() => post("/voice/bring"))}>Get voice, {gb(vs.bytes)}</Button><Pick says="Languages it hears" now={vs.hearing} of={[["english", "English"], ["many", "25 languages"]] as const} pick={(hearing) => void savePrefs({ hearing }).then(() => import("../state.ts")).then((x) => x.freshHouse()).catch(oops)} /></div>}</>}
  </div></div>;
  return <Talking id={id} />;
}

function Talking({ id }: { id: string | null }) {
  const s = useShared(), h = s.house!, vs = h.voice, [state, setState0] = useState<Now>("ready"), [free, setFree] = useState(false), [people, setPeople] = useState<Pick<Character, "id" | "name" | "line" | "voice">[]>(h.characters ?? []), [who, setWho] = useState<string | null>(null);
  const [voice, setVoice] = useState(vs.voice), [speed, setSpeed] = useState(vs.speed), level = useRef({ v: 0 }).current, ear = useRef<Ear | null>(null), mouth = useRef<Mouth | null>(null), cut = useRef(new Sentences()), st = useRef<Now>("ready"), handsFree = useRef(false), stop = useRef<AbortController | null>(null);
  const setState = (n: Now) => { st.current = n; setState0(n); if (ear.current) ear.current.deaf = !["listening", "hearing"].includes(n); };
  const v = useConvo(id, {
    made: (c) => go("voice", c),
    onText: (t) => { for (const x of cut.current.take(t)) speak(x); },
    onDone: () => { for (const x of cut.current.take("", true)) speak(x); if (!mouth.current?.speaking) after(); },
  });
  const person = people.find((p) => p.id === (v.chat?.character ?? who));
  useEffect(() => { if (!isFar() || !h.characters) get<typeof people>("/characters").then(setPeople).catch(() => {}); return () => { ear.current?.stop(); mouth.current?.stop(); stop.current?.abort(); }; }, []);
  useEffect(() => { if (v.bad) { mouth.current?.stop(); after(); } }, [v.bad]);
  const speak = (t: string) => { if (st.current === "ready" || st.current === "listening") return; if (!mouth.current) { const m = new Mouth((x) => data("POST", "/voice/say", { text: x, voice: person?.voice ?? voice, speed })); mouth.current = m; m.onChange = (on) => { if (on) setState("speaking"); else if (!busy.current) after(); }; } mouth.current.say(t); };
  const busy = useRef(false); busy.current = v.busy;
  const after = () => { mouth.current = null; if (handsFree.current && ear.current) { ear.current.clear(); setState("listening"); } else setState("ready"); };
  const heard = async (b: Blob | null) => {
    if (!b) return after();
    setState("writing"); stop.current = new AbortController();
    try {
      const text = await postWav(b, stop.current.signal);
      if (!text.trim()) { if (!handsFree.current) toast("Nefas heard nothing.", "Speak a little closer.", false); return after(); }
      cut.current = new Sentences(); mouth.current = null; setState("thinking");
      await v.send({ text, spoken: true }, { character: who });
      if (st.current === "thinking" && !mouth.current) after();
    } catch (e) { oops(e); after(); }
  };
  const open = async (hands: boolean) => { const e = new Ear(hands, { onLevel: (x) => { level.v = x; }, onSpeech: () => setState("hearing"), onPhrase: (b) => void heard(b) }); ear.current = e; setState("listening"); try { await e.start(); } catch (x) { ear.current?.stop(); ear.current = null; handsFree.current = false; setFree(false); setState("ready"); toast(...micTrouble(x), false); } };
  const hush = () => { stop.current?.abort(); if (v.busy) v.stop(); mouth.current?.stop(); after(); };
  const down = () => { if (free || st.current === "writing" || st.current === "listening") return; if (st.current !== "ready") { hush(); return; } void open(false); };
  const up = () => { if (free || st.current !== "listening" || !ear.current) return; const b = ear.current.stop(); ear.current = null; void heard(b); };
  useEffect(() => {
    const ours = (e: KeyboardEvent) => e.code === "Space" && !/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test((e.target as HTMLElement).tagName) && !e.repeat;
    const d = (e: KeyboardEvent) => { if (e.code === "Space" && !/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test((e.target as HTMLElement).tagName)) e.preventDefault(); if (ours(e)) down(); }, u = (e: KeyboardEvent) => { if (e.code === "Space") up(); };
    addEventListener("keydown", d); addEventListener("keyup", u); return () => { removeEventListener("keydown", d); removeEventListener("keyup", u); };
  });
  const flip = () => { const on = !free; handsFree.current = on; setFree(on); if (on) void open(true); else { ear.current?.stop(); ear.current = null; if (["listening", "hearing"].includes(st.current)) setState("ready"); } };
  const q = v.lines.filter((x) => x.role === "user").at(-1), a = v.lines.filter((x) => x.role === "assistant").at(-1), older = v.lines.slice(0, -2);
  return <div class="room voice"><section class="stage-room">
    <div class={`plane ${state}`}><i class="beam" /><i class="beam b2" /><p class="now" aria-live="polite">{free && state === "listening" ? "Listening. Just talk." : SAYS[state]}</p><Wave state={state} level={level} />
      <div class="hold"><button type="button" class={`talk${state === "listening" || state === "hearing" ? " on" : ""}`} disabled={state === "writing" && !free} onPointerDown={(e) => { if (free) return; e.currentTarget.setPointerCapture(e.pointerId); down(); }} onPointerUp={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()} onClick={() => { if (free) hush(); }}><Icon is={state === "speaking" || state === "thinking" ? "stop" : "mic"} size={26} /><span>{state === "speaking" || state === "thinking" ? "Stop" : free ? "Listening by itself" : state === "listening" ? "Let go when done" : "Hold to talk"}</span></button>
        <button type="button" class={`btn btn-line${free ? " on" : ""}`} role="switch" aria-checked={free} onClick={flip}><span>Hands free {free ? "on" : "off"}</span></button></div></div>
    <div class="said-now">
      <div class="line"><span>You said</span><p>{q?.text ?? <em>What you say is written here.</em>}</p></div>
      <div class="line"><span>{person?.name ?? "Nefas"} says</span><p>{a && a.above === q?.id ? a.text.replace(/[*_#`]/g, "") : <em>{q ? "One moment." : "And the answer is written here while you hear it."}</em>}</p></div>
      {v.bad && <div class="bad"><b>{v.bad.what}</b><p>{v.bad.next}</p></div>}
      {older.length > 0 && <details class="older"><summary>Earlier in this talk</summary>{older.map((x) => <div class="line" key={x.id}><span>{x.role === "user" ? "You" : person?.name ?? "Nefas"}</span><p>{x.text}</p></div>)}</details>}
    </div></section>
    <aside class="about"><header><h4>Who you talk to</h4></header>
      <Menu says="Talking to" class="choose" face={<>{person ? <><Face who={person} size={26} />{person.name}</> : <><i class="mark small" />Nefas</>}<Icon is="down" size={14} /></>}>{(shut) => <><button type="button" onClick={() => { shut(); setWho(null); go("voice"); }}>Nefas</button>{people.map((p) => <button type="button" key={p.id} class={person?.id === p.id ? "cur" : ""} onClick={() => { shut(); setWho(p.id); go("voice"); }}>{p.name}<small>{p.line}</small></button>)}</>}</Menu>
      <h4>Voice</h4><div class="voices">{vs.voices.map((x) => <button type="button" key={x.id} class={x.id === voice ? "on" : ""} onClick={() => { setVoice(x.id); if (!isFar()) void savePrefs({ voice: x.id }).catch(oops); if (st.current === "ready") { const m = new Mouth((t) => data("POST", "/voice/say", { text: t, voice: x.id, speed })); m.say(`This is ${x.name}. Ask me something.`); } }}>{x.name}</button>)}</div>{person?.voice && <p class="hush">{person.name} has a voice of their own.</p>}
      <h4>Speed</h4><Pick says="Speed" now={String(speed)} of={[["0.85", "Slow"], ["1", "Normal"], ["1.2", "Fast"]] as const} pick={(x) => { setSpeed(Number(x)); if (!isFar()) void savePrefs({ voiceSpeed: Number(x) }).catch(oops); }} />
      <h4>This talk</h4><div class="acts col"><Button small icon="plus" onClick={() => go("voice")}>Start a new one</Button>{id && <Button small icon="list" onClick={() => go("ask", id)}>Read it in Ask</Button>}</div>
      <p class="hush">{isFar() ? "The microphone of this phone is on only while you talk. What it hears goes encrypted to your computer." : "The microphone is on only while you talk or hands free is on. The sound stays on this computer and is not kept."}</p>
    </aside></div>;
}
