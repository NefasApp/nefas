// The library: folders the person pointed at, what was read in them, and asking about them.
import { useEffect, useState } from "preact/hooks";
import { Button, Icon, Loading, Sheet, stopLoad, running, Sure, Tool } from "../bits.tsx";
import { tilde, attempt, gb, go, guide, many, oops, seen, useShared, useTold, when } from "../state.ts";
import { drop, get, post } from "../talk.ts";
import type { Paper, Reading, Shelf, Source } from "../types.ts";
import { Asks } from "./ask.tsx";
import { Reader } from "./reader.tsx";
import { Composer, useConvo } from "./talk.tsx";

interface Look { at: string; up: string | null; home: string; folders: string[]; files: number; whole: boolean }
/** Walks through the folders of this computer. Only names of folders are shown. */
export function PickFolder({ title, yes, shut, pick }: { title: string; yes: string; shut: () => void; pick: (path: string) => Promise<unknown> }) {
  const [l, setL] = useState<Look | null>(null), [typed, setTyped] = useState(""), [busy, setBusy] = useState(false);
  const look = (at?: string) => get<Look>(`/folders${at ? `?at=${encodeURIComponent(at)}` : ""}`).then((r) => { setL(r); setTyped(tilde(r.at)); }).catch(oops);
  useEffect(() => { void look(); }, []);
  const sep = l?.at.includes("\\") ? "\\" : "/";
  return <Sheet title={title} shut={shut} wide>
    <form class="path-row" onSubmit={(e) => { e.preventDefault(); void look(typed); }}><Tool icon="up" says="One folder up" disabled={!l?.up} onClick={() => void look(l!.up!)} /><input value={typed} onInput={(e) => setTyped(e.currentTarget.value)} aria-label="Folder" spellcheck={false} /><Button small type="submit">Go there</Button></form>
    <ul class="folders">{l?.folders.map((f) => <li key={f}><button type="button" onClick={() => void look(`${l.at}${l.at.endsWith(sep) ? "" : sep}${f}`)}><Icon is="folder" size={17} />{f}<Icon is="right" size={15} /></button></li>)}{l && !l.folders.length && <li class="hush">No folders in here.</li>}</ul>
    <div class="acts"><Button kind="sun" busy={busy} disabled={!l || l.whole || l.at === l.home} onClick={() => { setBusy(true); pick(l!.at).then(shut, (e) => { setBusy(false); oops(e); }); }}>{yes}</Button><span class="hush">{!l ? "" : l.whole ? "The whole disk is too much. Pick a folder." : l.at === l.home ? "Pick a folder inside your home folder." : `${l.at.split(sep).at(-1)}, ${many(l.files, "file")} right here`}</span></div>
  </Sheet>;
}

const KIND: Record<string, string> = { pdf: "PDF", word: "Word", sheet: "Tables", table: "Table", slides: "Slides", picture: "Picture", text: "Text", page: "Web page" };
const STATE = (p: Paper) => (p.state === "ready" ? (["pdf", "word", "slides"].includes(p.kind) ? many(p.pages, "page") : "Read") : p.note ?? (p.state === "waiting" ? "Waiting" : p.state === "no-text" ? "No text in it" : "Could not be read"));

export function Files({ id }: { id: string | null }) {
  const s = useShared(), h = s.house!, [d, setD] = useState<{ shelves: Shelf[]; reading: Reading[]; finder: { here: boolean; bytes: number } } | null>(null), [papers, setPapers] = useState<Paper[]>([]), [picking, setPicking] = useState(false), [bin, setBin] = useState(false), [src, setSrc] = useState<Pick<Source, "kind" | "title" | "where" | "paper" | "text"> | null>(null), [q, setQ] = useState("");
  const load = () => get<NonNullable<typeof d>>("/shelves").then((r) => { seen.shelves = r.shelves; setD(r); }).catch(oops);
  useEffect(() => { void load(); }, []);
  const at = d?.shelves.find((x) => x.id === id) ?? null;
  useEffect(() => { if (d && !at && d.shelves[0]) go("files", d.shelves[0].id); }, [d, id]);
  const list = () => { if (at) get<Paper[]>(`/shelves/${at.id}/papers`).then(setPapers).catch(oops); };
  useEffect(() => { setPapers([]); setSrc(null); setQ(""); list(); }, [at?.id]);
  useTold((e) => { if (e.kind === "reading") { const r = e as unknown as Reading; setD((o) => o && { ...o, reading: [...o.reading.filter((x) => x.shelf !== r.shelf), r] }); if (r.state === "done" || r.state === "failed") { void load(); if (r.shelf === at?.id) list(); } } if (e.kind === "shelves" || (e.kind === "download" && e.id === "finder" && e.state === "done")) void load(); }, [at?.id]);
  const v = useConvo(null, { made: (c) => go("ask", c) });
  const r = d?.reading.find((x) => x.shelf === at?.id), busy = r && (r.state === "looking" || r.state === "reading"), fl = s.loads.finder, asked = s.chats.filter((c) => c.shelf === at?.id);
  const eyes = h.models.find((m) => m.id === h.model)?.eyes, pics = papers.filter((p) => p.kind === "picture" && p.state !== "ready").length;
  const shown = papers.filter((p) => !q || p.path.toLowerCase().includes(q.toLowerCase()));
  if (!d) return <div class="room" />;
  const adder = picking && <PickFolder title="Which folder may Nefas read?" yes="Read this folder" shut={() => setPicking(false)} pick={async (path) => { const n = await post<Shelf>("/shelves", { path }); await load(); go("files", n.id); }} />;
  if (!d.shelves.length) return <div class="room open-room"><i class="patch" /><div class="hello"><h1>Point it at a folder and ask what is in it.</h1><p class="say">Nefas reads PDF, Word, tables, slides, notes and code, on this computer. Every answer names the file it came from. Reading never changes a file.</p><div class="acts"><Button kind="sun" icon="folder" onClick={() => setPicking(true)}>Pick a folder</Button></div></div>{adder}</div>;
  return <div class={`room files${src ? " reading" : ""}`}>
    <nav class="side" aria-label="Folders"><Button kind="sun" icon="plus" class="full" onClick={() => setPicking(true)}>Add a folder</Button><div class="side-in"><section><h4>Folders</h4><ul>{d.shelves.map((x) => <li key={x.id} class={x.id === at?.id ? "on" : ""}><button type="button" class="row duo" onClick={() => go("files", x.id)}><span>{x.name}</span><small>{many(x.files, "file")}</small></button></li>)}</ul></section>
      {asked.length > 0 && <section><h4>Asked about this folder</h4><ul>{asked.slice(0, 12).map((c) => <li key={c.id}><button type="button" class="row" onClick={() => go("ask", c.id)}><span>{c.title}</span></button></li>)}</ul></section>}</div></nav>
    {at && <section class="middle"><div class="scroll"><div class="wide-lane">
      <header class="top"><div><h1>{at.name}</h1><p class="path">{tilde(at.path)}</p></div><div class="acts"><Button small icon="again" disabled={!!busy} onClick={attempt(() => post(`/shelves/${at.id}/read`))}>Read again</Button><Button small onClick={() => setBin(true)}>Take it off</Button></div></header>
      <Composer v={v} slot={`folder-${at.id}`} start={{ shelf: at.id }} says={`Ask about ${at.name}`} />
      {guide.on && <Asks list={guide.on.asks({ shelf: at.id, character: null, said: [] })} ask={(text) => void v.send({ text }, { shelf: at.id }).catch(oops)} />}
      {busy && <div class="load"><div class="bar"><i style={{ transform: `scaleX(${r.all ? r.done / r.all : 0.02})` }} /></div><div class="load-n"><span>{r.state === "looking" ? "Looking through the folder" : <><b>{r.done.toLocaleString("en")}</b> of {many(r.all, "file")} read</>}</span><span>{r.file}</span></div></div>}
      {r?.state === "failed" && <div class="bad"><b>{r.what}</b><p>{r.next}</p></div>}
      {!d.finder.here && <div class="offer"><div><b>Find by meaning, not only by words</b><p>One small download of {gb(d.finder.bytes)}. Then "how do I get out of it" also finds "termination". It runs on this computer.</p></div>{running(fl) ? <div class="grow"><Loading l={fl} /><Button small onClick={() => stopLoad("finder")}>Stop</Button></div> : <Button kind="sun" small onClick={attempt(() => post("/finder"))}>Get it</Button>}</div>}
      {pics > 0 && !busy && <div class="offer"><div><b>{many(pics, "picture")} without words</b><p>{eyes ? "Your model can look at each one and write down what it shows. On a big folder this takes a while." : "A model that sees can write down what they show. Add eyes to one in Models."}</p></div>{eyes ? <Button small onClick={attempt(() => post(`/shelves/${at.id}/read`, { pictures: true }))}>Look at them</Button> : <Button small onClick={() => go("settings", "models")}>Open models</Button>}</div>}
      <div class="list-top"><b>{many(at.files, "file")}, {at.ready.toLocaleString("en")} read{at.seen ? `, last looked ${when(at.seen)}` : ""}</b><label class="findbox"><Icon is="find" size={15} /><input type="search" placeholder="Find a file" value={q} onInput={(e) => setQ(e.currentTarget.value)} aria-label="Find a file" /></label></div>
      <div class="rows">{shown.slice(0, 600).map((p) => <button type="button" class={`filerow${p.state === "ready" ? "" : " dim"}`} key={p.id} onClick={() => setSrc({ kind: "file", title: p.path, where: "", paper: p.id, text: "" })}><Icon is={p.kind === "picture" ? "picture" : "file"} size={17} /><b>{p.path}</b><span>{KIND[p.kind] ?? p.kind}</span><span>{gb(p.size)}</span><span>{STATE(p)}</span></button>)}{shown.length > 600 && <p class="hush">And {many(shown.length - 600, "more file", "more files")}. Type a part of the name to find one.</p>}</div>
    </div></div></section>}
    {src && <Reader s={src} shut={() => setSrc(null)} />}
    {adder}
    {bin && at && <Sure title={`Take ${at.name} off the shelf?`} says="Nefas forgets what it read in this folder. The files themselves stay exactly where they are." yes="Take it off" shut={() => setBin(false)} does={async () => { await drop(`/shelves/${at.id}`); go("files"); await load(); }} />}
  </div>;
}
