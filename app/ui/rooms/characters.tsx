// The guest room: who lives here, how they talk, and what they remember.
import { useEffect, useRef, useState } from "preact/hooks";
import { Button, Face, Grow, Icon, Menu, Sheet, Sure, Switch, Tool } from "../bits.tsx";
import { attempt, go, many, oops, toast, useShared, useTold, when } from "../state.ts";
import { call, data, drop, forgetShown, get, isFar, patch, post, saveAs } from "../talk.ts";
import type { Character, Chat, Memory } from "../types.ts";

type Full = Character & { memories: Memory[] };
const NEW = { name: "", line: "", manner: "", opening: "", voice: null as string | null, learns: true };

export function Characters({ id }: { id: string | null }) {
  const s = useShared(), vs = s.house!.voice, [all, setAll] = useState<Character[] | null>(null), [c, setC] = useState<Full | null>(null), [d, setD] = useState(NEW), [bin, setBin] = useState(false), [out, setOut] = useState(false), [busy, setBusy] = useState(false), [fresh, setFresh] = useState(""), file = useRef<HTMLInputElement>(null), pic = useRef<HTMLInputElement>(null);
  const making = id === "new", load = () => get<Character[]>("/characters").then(setAll).catch(oops);
  const one = () => { if (id && !making) get<Full>(`/characters/${id}`).then((x) => { setC(x); setD({ name: x.name, line: x.line, manner: x.manner, opening: x.opening, voice: x.voice, learns: !!x.learns }); }).catch(() => go("characters")); };
  useEffect(() => { void load(); }, []);
  useEffect(() => { setC(null); if (making) setD(NEW); else one(); }, [id]);
  useEffect(() => { if (!id && all?.[0] && matchMedia("(min-width:861px)").matches) go("characters", all[0].id); }, [all, id]);
  useTold((e) => { if (e.kind === "characters") { void load(); if (id && !making) get<Full>(`/characters/${id}`).then((x) => setC(x)).catch(() => {}); } }, [id]);
  if (!all) return <div class="room" />;
  const far = isFar(), changed = making || (c && (d.name !== c.name || d.line !== c.line || d.manner !== c.manner || d.opening !== c.opening || d.voice !== c.voice || d.learns !== !!c.learns));
  const save = async () => { setBusy(true); try { if (making) { const n = await post<Character>("/characters", d); await load(); go("characters", n.id); } else { await patch(`/characters/${id}`, d); one(); toast("Saved."); } } catch (e) { oops(e); } setBusy(false); };
  const talk = async () => { const last = s.chats.find((x) => x.character === id); if (last) return go("ask", last.id); const n = await post<Chat>("/chats", { character: id }); go("ask", n.id); };
  const set = (o: Partial<typeof d>) => setD({ ...d, ...o });
  return <div class={`room characters${id ? " one" : ""}`}>
    <nav class="side" aria-label="Characters">{!far && <Button kind="sun" icon="plus" class="full" onClick={() => go("characters", "new")}>New character</Button>}
      <div class="side-in"><ul class="people">{all.map((p) => <li key={p.id} class={p.id === id ? "on" : ""}><button type="button" class="row duo face-row" onClick={() => go("characters", p.id)}><Face who={p} /><span><b>{p.name}</b><small>{p.line}</small></span></button></li>)}</ul></div>
      {!far && <button type="button" class="side-foot" onClick={() => file.current?.click()}><Icon is="save" size={16} />Bring one from a file</button>}
      <input type="file" hidden ref={file} accept=".json,application/json" onChange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (f) f.text().then((t) => post<Character>("/characters/import", JSON.parse(t))).then((n) => { void load(); go("characters", n.id); }).catch((x) => (x instanceof SyntaxError ? toast("That is not a character file.", "Pick a file that Nefas saved.", false) : oops(x))); }} /></nav>
    {(c || making) && <section class="middle"><div class="scroll"><form class="wide-lane sheet-of" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <header class="top who-top"><button type="button" class="back only-phone" onClick={() => go("characters")}><Icon is="left" />All</button>{c && <span class="face-at"><Face who={c} size={92} />{!far && <Menu says="Their picture" face={<Icon is="edit" size={15} />}>{(shut) => <><button type="button" onClick={() => { shut(); pic.current?.click(); }}>Use a picture</button>{c.face && <button type="button" onClick={() => { shut(); drop(`/characters/${c.id}/face`).then(() => forgetShown(`/characters/${c.id}/face`)).catch(oops); }}>Take it away</button>}</>}</Menu>}</span>}
        <div><h1>{making ? "Somebody new" : d.name || c?.name}</h1><p class="say">{making ? "Give them a name, a way of talking and things to remember. They stay the way you made them." : d.line}</p></div>
        {c && <div class="acts"><Button kind="sun" onClick={attempt(talk)}>Talk to {c.name}</Button>{!far && <Menu says="More" right face={<Icon is="more" />}>{(shut) => <><button type="button" onClick={() => { shut(); setOut(true); }}>Save as a file</button><button type="button" onClick={() => { shut(); setBin(true); }}>Delete</button></>}</Menu>}</div>}
        <input type="file" hidden ref={pic} accept="image/png,image/jpeg,image/webp" onChange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (f && c) call("PUT", `/characters/${c.id}/face`, f).then(() => forgetShown(`/characters/${c.id}/face`)).catch(oops); }} /></header>
      <fieldset disabled={far} class="cols">
        <div class="col"><label class="field"><span>Name</span><input value={d.name} maxLength={60} onInput={(e) => set({ name: e.currentTarget.value })} /></label>
          <label class="field"><span>What they are</span><input value={d.line} maxLength={120} placeholder="Editor" onInput={(e) => set({ line: e.currentTarget.value })} /></label>
          <label class="field"><span>Way of talking</span><Grow rows={7} most={18} value={d.manner} set={(manner) => set({ manner })} maxLength={6000} placeholder="Dry and short. Never flatters. Says what to cut first." /></label>
          <label class="field"><span>First words</span><Grow rows={2} most={6} value={d.opening} set={(opening) => set({ opening })} maxLength={1000} placeholder="Send it. I will tell you where it drags." /></label>
          <div class="field"><span>Voice</span><div class="voices"><button type="button" class={d.voice ? "" : "on"} onClick={() => set({ voice: null })}>Yours</button>{vs.voices.map((v) => <button type="button" key={v.id} class={d.voice === v.id ? "on" : ""} onClick={() => set({ voice: v.id })}>{v.name}</button>)}</div></div></div>
        <div class="col"><div class="field"><span>Remembers{c?.memories.length ? `, ${many(c.memories.length, "thing")}` : ""}</span>
          {c ? <ul class="mem">{c.memories.map((m) => <Mem key={m.id} m={m} far={far} />)}{!c.memories.length && <li class="hush">Nothing yet. Write something down, or let {c.name} pick things up while you talk.</li>}</ul> : <p class="hush">Save first. Then you can write down what they should remember.</p>}
          {c && !far && <div class="addmem"><input value={fresh} maxLength={300} placeholder="I am writing a crime novel." aria-label="Something to remember" onInput={(e) => setFresh(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (fresh.trim()) post(`/characters/${c.id}/memories`, { text: fresh }).then(() => setFresh(""), oops); } }} /><Button small disabled={!fresh.trim()} onClick={() => void post(`/characters/${c.id}/memories`, { text: fresh }).then(() => setFresh(""), oops)}>Remember</Button></div>}</div>
          <Switch on={d.learns} says="Picks things up while you talk" hint="Only things you say about yourself. You can read and delete every one of them here." flip={(learns) => set({ learns })} />
          {c && c.memories.length > 1 && !far && <button type="button" class="ulink" onClick={() => void drop(`/characters/${c.id}/memories`).catch(oops)}>Forget all of it</button>}</div>
      </fieldset>
      {!far && changed && <div class="savebar"><span>{making ? "They live on this computer, like everything here." : "Not saved yet."}</span><div class="acts">{!making && <Button onClick={one}>Undo</Button>}<Button kind="sun" type="submit" busy={busy} disabled={!d.name.trim()}>Save</Button></div></div>}
    </form></div></section>}
    {bin && c && <Sure title={`Delete ${c.name}?`} says={`${c.name} and everything they remember is deleted. Your chats with them stay.`} yes="Delete" shut={() => setBin(false)} does={async () => { await drop(`/characters/${c.id}`); go("characters"); await load(); }} />}
    {out && c && <Sheet title={`Save ${c.name} as a file`} shut={() => setOut(false)}><p class="say">You can keep the file, or give it to somebody else with Nefas.{c.memories.length > 0 && ` ${c.name} remembers ${many(c.memories.length, "thing")} about you. Leave them out if the file is for somebody else.`}</p><div class="acts"><Button kind="sun" onClick={() => void keep(c, false)}>Without memories</Button>{c.memories.length > 0 && <Button onClick={() => void keep(c, true)}>With memories</Button>}</div></Sheet>}
  </div>;
  function keep(x: Full, memory: boolean) { setOut(false); return data("GET", `/characters/${x.id}/export${memory ? "?memory=yes" : ""}`).then((b) => saveAs(b, `${x.name.replace(/[^\p{L}\p{N} -]/gu, "") || "character"}.json`)).catch(oops); }
}
function Mem({ m, far }: { m: Memory; far: boolean }) {
  const [e, setE] = useState<string | null>(null), save = () => { if (e !== null && e.trim() && e !== m.text) patch(`/memories/${m.id}`, { text: e }).catch(oops); setE(null); };
  return <li>{e === null ? <button type="button" disabled={far} class="mem-t" onClick={() => setE(m.text)}>{m.text}</button> : <input autoFocus value={e} maxLength={300} onInput={(x) => setE(x.currentTarget.value)} onBlur={save} onKeyDown={(x) => { if (x.key === "Enter") { x.preventDefault(); save(); } if (x.key === "Escape") setE(null); }} />}<small>{m.by === "you" ? "You wrote this" : "Picked up"}, {when(m.made)}</small>{!far && <Tool icon="close" says="Forget this" onClick={() => void drop(`/memories/${m.id}`).catch(oops)} />}</li>;
}
