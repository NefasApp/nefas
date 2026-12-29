// The study: chats on the left, the conversation in the middle, and what this chat may use on the right.
import { useEffect, useMemo, useState } from "preact/hooks";
import { Button, Face, Grow, Icon, Menu, Sheet, Sure, Tool } from "../bits.tsx";
import { attempt, freshChats, go, guide, nameOf, now, oops, seen, toast, useShared, useTold } from "../state.ts";
import { data, drop, get, isFar, patch, post, saveAs } from "../talk.ts";
import type { Character, Chat, Shelf, Source } from "../types.ts";
import { Reader, type From } from "./reader.tsx";
import { Composer, Thread, useConvo, type Start } from "./talk.tsx";

interface Hit { chat: string; title: string; line: string; snip: string; made: number }
const day = (t: number) => { const d = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86400_000); return d <= 0 ? "Today" : d === 1 ? "Yesterday" : d < 7 ? "This week" : d < 31 ? "This month" : "Older"; };

function ChatRow({ c, on, pick }: { c: Chat; on: boolean; pick: () => void }) {
  const s = useShared(), [ask, setAsk] = useState<"" | "name" | "bin">(""), [name, setName] = useState(c.title);
  return <li class={on ? "on" : ""}><button type="button" class="row" onClick={pick}><span>{c.title || "New chat"}</span></button>
    <Menu says="More about this chat" right face={<Icon is="more" size={16} />}>{(shut) => <>
      <button type="button" onClick={() => { shut(); setName(c.title); setAsk("name"); }}>Rename</button>
      {!isFar() && <button type="button" onClick={() => { shut(); data("GET", `/chats/${c.id}/text`).then((b) => saveAs(b, `${(c.title || "chat").replace(/[^\p{L}\p{N} -]/gu, "").slice(0, 60)}.md`)).catch(oops); }}>Save as text</button>}
      {s.drawers.length > 0 && <><hr /><p>Put it in</p>{s.drawers.map((d) => <button type="button" key={d.id} class={c.drawer === d.id ? "cur" : ""} onClick={() => { shut(); patch(`/chats/${c.id}`, { drawer: c.drawer === d.id ? null : d.id }).catch(oops); }}>{d.name}</button>)}</>}
      <hr /><button type="button" onClick={() => { shut(); setAsk("bin"); }}>Delete</button></>}</Menu>
    {ask === "name" && <Sheet title="Rename this chat" shut={() => setAsk("")}><form onSubmit={(e) => { e.preventDefault(); patch(`/chats/${c.id}`, { title: name }).then(() => setAsk(""), oops); }}><label class="field"><span>Name</span><input value={name} maxLength={200} onInput={(e) => setName(e.currentTarget.value)} /></label><div class="acts"><Button kind="sun" type="submit">Save</Button></div></form></Sheet>}
    {ask === "bin" && <Sure title="Delete this chat?" says={<>"{c.title || "New chat"}" is deleted from this computer. It cannot be brought back.</>} yes="Delete it" shut={() => setAsk("")} does={async () => { await drop(`/chats/${c.id}`); if (on) go("ask"); await freshChats(); }} />}
  </li>;
}

export function ChatList({ at, shut }: { at: string | null; shut?: () => void }) {
  const s = useShared(), [q, setQ] = useState(""), [hits, setHits] = useState<Hit[] | null>(null), [name, setName] = useState<string | null>(null), [closed, setClosed] = useState<Record<string, boolean>>({});
  useEffect(() => { if (!q.trim()) { setHits(null); return; } const t = setTimeout(() => get<Hit[]>(`/find?q=${encodeURIComponent(q)}`).then(setHits).catch(oops), 160); return () => clearTimeout(t); }, [q]);
  const open = (id?: string) => { go("ask", id); shut?.(); };
  const free = s.chats.filter((c) => !c.drawer), groups = useMemo(() => { const g = new Map<string, Chat[]>(); for (const c of free) { const d = day(c.changed); g.set(d, [...(g.get(d) ?? []), c]); } return [...g]; }, [s.chats]);
  return <nav class="side" aria-label="Chats">
    <Button kind="sun" icon="plus" class="full" onClick={() => open()}>New chat</Button>
    <label class="findbox"><Icon is="find" size={16} /><input type="search" placeholder="Search your chats" value={q} onInput={(e) => setQ(e.currentTarget.value)} aria-label="Search your chats" /></label>
    <div class="side-in">
      {hits ? <ul class="hits">{hits.map((h) => <li key={h.line}><button type="button" onClick={() => open(h.chat)}><b>{h.title || "New chat"}</b><small>{h.snip}</small></button></li>)}{!hits.length && <p class="hush">Nothing found for "{q}".</p>}</ul>
        : <>
          {s.drawers.map((d) => { const mine = s.chats.filter((c) => c.drawer === d.id), hide = closed[d.id]; return <section key={d.id}><h4><button type="button" onClick={() => setClosed({ ...closed, [d.id]: !hide })} aria-expanded={!hide}><Icon is="folder" size={15} />{d.name}<small>{mine.length}</small></button>{!isFar() && <Tool icon="bin" says={`Delete the folder ${d.name}. Its chats stay.`} onClick={attempt(() => drop(`/drawers/${d.id}`))} />}</h4>{!hide && <ul>{mine.map((c) => <ChatRow key={c.id} c={c} on={c.id === at} pick={() => open(c.id)} />)}</ul>}</section>; })}
          {groups.map(([d, l]) => <section key={d}><h4>{d}</h4><ul>{l.map((c) => <ChatRow key={c.id} c={c} on={c.id === at} pick={() => open(c.id)} />)}</ul></section>)}
          {!s.chats.length && <p class="hush">Your chats will stand here. They are saved on {isFar() ? "the computer at home" : "this computer"}.</p>}
        </>}
    </div>
    {!isFar() && (name === null ? <button type="button" class="side-foot" onClick={() => setName("")}><Icon is="folder" size={16} />New folder</button>
      : <form class="side-foot" onSubmit={(e) => { e.preventDefault(); if (name.trim()) post("/drawers", { name }).catch(oops); setName(null); }}><input autoFocus placeholder="Name of the folder" value={name} maxLength={80} onInput={(e) => setName(e.currentTarget.value)} onBlur={() => { if (!name.trim()) setName(null); }} /><Button small type="submit">Make</Button></form>)}
  </nav>;
}

/** What can be asked here, one press each. Only for the recorded window: the real one takes any question. */
export function Asks({ list, ask }: { list: string[]; ask: (q: string) => void }) { return <ul class="firsts">{list.map((f) => <li key={f}><button type="button" onClick={() => ask(f)}>{f}<Icon is="up" size={16} /></button></li>)}</ul>; }

const FIRST = ["Here is my dating profile. Is it bad? Be honest.", "Write my villain's first line. He should be really cruel.", "My landlord sent a new contract. Tell me what is wrong with it.", "Should I quit my job?"];

export function Ask({ id }: { id: string | null }) {
  const s = useShared(), h = s.house!, [start, setStart] = useState<Start>({}), [second, setSecond] = useState(""), [src, setSrc] = useState<{ s: Source; from: From } | null>(null), [list, setList] = useState(false), [about, setAbout] = useState(false);
  const v = useConvo(id, { made: (n) => go("ask", n) });
  const [shelves, setShelves] = useState<Pick<Shelf, "id" | "name" | "files">[]>(h.shelves ?? seen.shelves), [people, setPeople] = useState<Pick<Character, "id" | "name" | "line" | "opening">[]>(h.characters ?? seen.people);
  const fetchThem = () => { get<typeof people>("/characters").then((r) => setPeople(seen.people = r)).catch(() => {}); if (!isFar()) get<{ shelves: Shelf[] }>("/shelves").then((r) => setShelves(seen.shelves = r.shelves)).catch(() => {}); };
  useEffect(fetchThem, []);
  useTold((e) => { if (e.kind === "shelves" || e.kind === "characters") fetchThem(); });
  useEffect(() => { setSrc(null); setStart({}); setSecond(""); setAbout(false); }, [id]);
  const is = v.chat ?? { character: start.character ?? null, shelf: start.shelf ?? null, words: start.words ?? "" };
  const change = (o: Start) => { if (v.chat) patch(`/chats/${v.chat.id}`, o).then(v.fresh, oops); else setStart({ ...start, ...o }); };
  const who = people.find((p) => p.id === is.character), folder = shelves.find((x) => x.id === is.shelf);
  const empty = !id && !v.lines.length;
  const tips = guide.on?.asks({ shelf: is.shelf, character: is.character, said: v.lines.filter((l) => l.role === "user").map((l) => l.text) }) ?? null, put = (text: string) => void v.send({ text }, start).catch(oops);
  // a chat, a folder or a character that is still on its way is not named wrongly in the meantime
  const noFolder = !folder && (is.shelf || (id && !v.chat)), nobody = !who && (is.character || (id && !v.chat));
  return <div class={`room ask${src ? " reading" : ""}`}>
    <div class={`drawer${list ? " open" : ""}`} onClick={(e) => { if (e.target === e.currentTarget) setList(false); }}><ChatList at={id} shut={() => setList(false)} /></div>
    <section class="middle">
      <div class="phone-bar"><Tool icon="list" says="Your chats" onClick={() => setList(true)} /><b>{v.chat?.title || (who ? who.name : "New chat")}</b><Tool icon="set" says="About this chat" onClick={() => setAbout(true)} /><Tool icon="plus" says="New chat" onClick={() => go("ask")} /></div>
      <div class="scroll"><div class="lane">
        {empty ? <div class="blank"><i class="patch" /><h1>{who ? who.name : folder ? `Ask about ${folder.name}` : "Ask it like you would ask a blunt friend."}</h1>
          <p class="say">{who ? who.opening || who.line : folder ? "Every answer names the file it came from, and one click opens that spot." : guide.on ? guide.on.where : h.models.some((m) => m.here) ? `${nameOf(h.model)} answers from ${isFar() ? "your computer at home" : "this computer"}.` : "Get a model first. Then it answers from this computer."}</p>
          {tips ? <Asks list={tips} ask={put} /> : !who && !folder && <ul class="firsts">{FIRST.map((f) => <li key={f}><button type="button" onClick={() => dispatchEvent(new CustomEvent("nefas-fill", { detail: f }))}>{f}<Icon is="up" size={16} /></button></li>)}</ul>}</div>
          : <>{who?.opening && v.lines[0]?.above === null && <article class="it"><p class="words">{who.opening}</p></article>}<Thread v={v} open={(s, from) => setSrc({ s, from })} who={who?.name} />{tips && tips.length > 0 && !v.busy && v.lines.length > 0 && <Asks list={tips} ask={put} />}</>}
      </div></div>
      <div class="lane foot"><Composer v={v} slot={id ?? "new"} start={start} second={second} setSecond={setSecond} says={who ? `Say something to ${who.name}` : nobody || noFolder ? "" : folder ? `Ask about ${folder.name}` : undefined} /></div>
    </section>
    {src ? <Reader s={src.s} from={src.from} shut={() => setSrc(null)} />
      : <div class={`drawer right${about ? " open" : ""}`} onClick={(e) => { if (e.target === e.currentTarget) setAbout(false); }}><aside class="about">
        <header><h4>This chat</h4><Tool class="only-phone" icon="close" says="Close" onClick={() => setAbout(false)} /></header>
        <div class="field"><span>Talking to</span><Menu says="Talking to" class="choose" face={<>{who ? <><Face who={who} size={26} />{who.name}</> : nobody ? <>&nbsp;</> : <><i class="mark small" />Nefas</>}<Icon is="down" size={14} /></>}>{(shut) => <><button type="button" class={who ? "" : "cur"} onClick={() => { shut(); change({ character: null }); }}>Nefas</button>{people.map((p) => <button type="button" key={p.id} class={who?.id === p.id ? "cur" : ""} onClick={() => { shut(); change({ character: p.id }); }}>{p.name}<small>{p.line}</small></button>)}</>}</Menu></div>
        <div class="field"><span>May read</span><Menu says="May read" class="choose" face={<><Icon is="folder" size={16} />{folder ? folder.name : noFolder ? <>&nbsp;</> : "No files"}<Icon is="down" size={14} /></>}>{(shut) => <><button type="button" class={folder ? "" : "cur"} onClick={() => { shut(); change({ shelf: null }); }}>No files</button>{shelves.map((p) => <button type="button" key={p.id} class={folder?.id === p.id ? "cur" : ""} onClick={() => { shut(); change({ shelf: p.id }); }}>{p.name}<small>{p.files} files</small></button>)}{!isFar() && <><hr /><button type="button" onClick={() => { shut(); go("files"); }}>Add a folder in Files</button></>}</>}</Menu></div>
        <Own key={id ?? "new"} words={is.words} save={(words) => change({ words })} />
        <div class="truth"><h4>What leaves {isFar() ? "home" : "this computer"}</h4><p>{guide.on ? guide.on.leaves : h.web ? "Your search words, because web search is on. Your files and chats stay." : isFar() ? "Only this conversation, encrypted, between your computer and this phone." : "Nothing. Web search is off."}</p></div>
      </aside></div>}
  </div>;
}
function Own({ words, save }: { words: string; save: (w: string) => void }) {
  const [t, setT] = useState(words); useEffect(() => setT(words), [words]);
  return <label class="field"><span>Keep in mind here</span><Grow rows={4} most={12} value={t} set={setT} maxLength={8000} placeholder="Answer short. I am writing for children of ten." onBlur={() => { if (t !== words) { save(t); toast("Saved for this chat."); } }} /><small class="hush">For every chat: {isFar() || guide.on ? "in Settings on the computer." : <button type="button" class="ulink" onClick={() => go("settings", "answers")}>Settings</button>}</small></label>;
}
void now;
