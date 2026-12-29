// One conversation: the thread, the answer as it is written, and the place to type.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { Button, Copy, Grow, Icon, Img, Menu, Tool } from "../bits.tsx";
import { Ear, micTrouble, Mouth } from "../ears.ts";
import { go, guide, many, nameOf, now, oops, savePrefs, set, toast, useShared, useTold } from "../state.ts";
import { beats, data, get, isFar, plain, post, type Trouble } from "../talk.ts";
import type { Beat, Chat, ChatLine, Source } from "../types.ts";
import type { From } from "./reader.tsx";
import { Words } from "../words.tsx";

export interface Start { drawer?: string | null; character?: string | null; shelf?: string | null; words?: string }
export interface Send { text?: string; images?: string[]; above?: string | null; again?: string; model?: string; second?: string; spoken?: boolean }
export interface Convo { chat: Chat | null; lines: ChatLine[]; busy: boolean; stage: string; bad: Trouble | null; send: (s: Send, start?: Start) => Promise<void>; stop: () => void; turn: (id: string) => void; keep: (id: string) => void; fresh: () => Promise<void> }

/** Everything a room needs to hold a conversation. The answer is written by the house, so a closed tab loses nothing. */
export function useConvo(id: string | null, o: { made?: (id: string) => void; onText?: (t: string) => void; onDone?: (l: ChatLine) => void } = {}): Convo {
  // what the list of chats already knows is right from the first moment: the folder it may read, who is talking
  const known = () => now.chats.find((c) => c.id === id) ?? null;
  const [chat, setChat] = useState<Chat | null>(known), [lines, setLines] = useState<ChatLine[]>([]), [busy, setBusy] = useState(false), [stage, setStage] = useState(""), [bad, setBad] = useState<Trouble | null>(null);
  const at = useRef<string | null>(null), hear = useRef<AbortController | null>(null), own = useRef<string | null>(null), says = useRef(o), mine = useRef(0); says.current = o;

  const place = (l: ChatLine) => setLines((old) => {
    if (old.some((x) => x.id === l.id)) return old.map((x) => (x.id === l.id ? { ...x, ...l } : x));
    const up = old.findIndex((x) => x.id === l.above), kept = up < 0 ? (l.above === null ? [] : old) : old.slice(0, up + 1);
    return [...kept, ...(l.pair ? old.filter((x) => x.pair === l.pair) : []), l];
  });
  const listen = async (src: AsyncGenerator<Beat>, chatId: string) => {
    // the house also tells everybody that an answer is being written. This window already hears it, from this moment and not from the next drawing
    const turn = Date.now() + Math.random(); mine.current = turn;
    setBusy(true); setBad(null);
    let ended = false;
    const add = new Map<string, { t: string; thought: string }>(); let frame = 0;
    const pour = () => { frame = 0; if (at.current !== chatId) return; const now = new Map(add); add.clear(); setLines((old) => old.map((l) => { const a = now.get(l.id); return a ? { ...l, text: l.text + a.t, thought: a.thought ? (l.thought ?? "") + a.thought : l.thought } : l; })); };
    try {
      for await (const b of src) {
        if (at.current !== chatId) return;
        if (b.k === "text" || b.k === "thought") { const a = add.get(b.id) ?? { t: "", thought: "" }; if (b.k === "text") { a.t += b.t; says.current.onText?.(b.t); } else a.thought += b.t; add.set(b.id, a); if (!frame) frame = requestAnimationFrame(pour); if (document.hidden) { cancelAnimationFrame(frame); pour(); } }
        else if (b.k === "stage") setStage(b.text);
        else if (b.k === "line") place(b.line.state === "writing" ? { ...b.line, text: "" } : b.line);
        else if (b.k === "done") { add.delete(b.line.id); place(b.line); says.current.onDone?.(b.line); }
        else if (b.k === "trouble") setBad(plain(Object.assign(new Error(), b)).what === b.what ? (b as unknown as Trouble) : ({ ...b, status: 0 } as unknown as Trouble));
        else if (b.k === "end") ended = true;
      }
    } catch (e) { if ((e as Error).name !== "AbortError" && at.current === chatId) { const t = plain(e); if (t.status === 401) oops(e); else setBad(t); ended = true; } }
    finally { if (mine.current === turn) mine.current = 0; if (at.current === chatId) { setBusy(false); setStage(""); if (ended) void load(chatId, false).catch(() => {}); } }
  };
  const load = async (chatId: string, follow = true) => {
    const r = await get<{ chat: Chat; lines: ChatLine[]; busy: boolean }>(`/chats/${chatId}`);
    if (at.current !== chatId) return;
    setChat(r.chat);
    // two answers to one question stand side by side until one is kept
    const pairs = new Map<string, ChatLine[]>();
    for (const l of r.lines) if (l.pair && !pairs.has(l.pair)) pairs.set(l.pair, await get<ChatLine[]>(`/pairs/${l.pair}`));
    if (at.current !== chatId) return;
    setLines(r.lines.flatMap((l) => (l.pair ? pairs.get(l.pair)!.map((x) => ({ ...x, turn: x.id === l.id ? l.turn : undefined })) : [l])));
    if (follow && r.busy) { const c = new AbortController(); hear.current?.abort(); hear.current = c; void listen(beats<Beat>("GET", `/chats/${chatId}/follow`, undefined, c.signal), chatId); }
  };
  useEffect(() => {
    if (own.current && own.current === id) { own.current = null; return; }
    hear.current?.abort(); at.current = id; setLines([]); setChat(known()); setBad(null); setStage(""); setBusy(false);
    if (id) load(id).catch((e) => { if (plain(e).code === "no-chat") go("ask"); else oops(e); });
  }, [id]);
  useEffect(() => () => { at.current = null; hear.current?.abort(); }, []);
  useTold((e) => { if (e.kind === "chat" && e.chat === at.current && e.state === "writing" && !busy && !mine.current) void load(e.chat as string).catch(() => {}); if (e.kind === "chats" && at.current && !busy) get<{ chat: Chat }>(`/chats/${at.current}`).then((r) => { if (at.current === r.chat.id) setChat(r.chat); }).catch(() => {}); }, [busy]);

  const send = async (s: Send, start?: Start) => {
    let chatId = at.current;
    if (!chatId) { const c = await post<Chat>("/chats", start ?? {}); chatId = c.id; at.current = chatId; own.current = chatId; setChat(c); set({ chats: [c, ...now.chats.filter((x) => x.id !== c.id)] }); says.current.made?.(chatId); }
    const c = new AbortController(); hear.current?.abort(); hear.current = c;
    if (s.again) setLines((old) => { const i = old.findIndex((l) => l.id === s.again), q = old[i]?.role === "assistant" ? old.findIndex((l) => l.id === old[i].above) : i; return q < 0 ? old : old.slice(0, q + 1); });
    await listen(beats<Beat>("POST", `/chats/${chatId}/ask`, { web: now.house?.web, ...s }, c.signal), chatId);
  };
  const act = (path: string, line: string) => void post(`/chats/${at.current}/${path}`, { line }).then(() => load(at.current!)).catch(oops);
  return { chat, lines, busy, stage, bad, send, stop: () => { if (at.current) void post(`/chats/${at.current}/stop`).catch(oops); }, turn: (l) => act("turn", l), keep: (l) => act("keep", l), fresh: async () => { if (at.current) await load(at.current, false); } };
}

const place = (s: Source) => (s.kind === "file" ? `${s.title.split("/").at(-1)}${s.page ? `, page ${s.page}` : s.where && s.where !== "picture" ? `, ${s.where}` : ""}` : s.title || s.where);
const site = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };

function Used({ l, open }: { l: ChatLine; open: (s: Source) => void }) {
  const list = l.sources ?? [], cited = new Set([...l.text.matchAll(/\[(\d{1,3}(?:\s*,\s*\d{1,3})*)\]/g)].flatMap((m) => m[1].split(",").map(Number)));
  const [all, setAll] = useState(false), used = list.filter((s) => cited.has(s.n)), shown = all || !used.length ? list : used, web = list.find((s) => s.kind === "web"), asked = list.find((s) => s.asked)?.asked;
  const seen = new Set<string>(), one = shown.filter((s) => { const k = place(s) + s.where; if (seen.has(k)) return false; seen.add(k); return true; });
  if (!list.length) return null;
  return <div class="used">{web && <p class="hush">{asked ? <>Searched the web for <b>{asked}</b></> : "Read on the web"}</p>}
    <div class="chips">{one.map((s) => <button type="button" class={`chip${cited.has(s.n) ? " hot" : ""}`} key={s.n} onClick={() => open(s)} title={s.kind === "web" ? s.where : s.title}><i>{s.n}</i>{s.kind === "web" ? `${s.title.slice(0, 44)}${s.title.length > 44 ? "…" : ""} (${site(s.where)})` : place(s)}</button>)}
      {used.length > 0 && used.length < list.length && <button type="button" class="ulink" onClick={() => setAll(!all)}>{all ? "Only the ones it used" : `All ${list.length} it read`}</button>}</div></div>;
}

export function Thread({ v, open: show, who }: { v: Convo; open: (s: Source, from: From) => void; who?: string }) {
  const { lines, busy } = v, [edit, setEdit] = useState<{ id: string; text: string } | null>(null), [aloud, setAloud] = useState<string | null>(null), mouth = useRef<Mouth | null>(null);
  const s = useShared(), h = s.house!, foot = useRef<HTMLDivElement>(null), stick = useRef(true);
  useEffect(() => () => mouth.current?.stop(), []);
  useLayoutEffect(() => { const box = foot.current?.closest(".scroll"); if (box && stick.current) box.scrollTop = box.scrollHeight; }, [lines, v.stage, v.bad]);
  useEffect(() => { const box = foot.current?.closest(".scroll"); if (!box) return; const f = () => { stick.current = box.scrollHeight - box.scrollTop - box.clientHeight < 60; }; box.addEventListener("scroll", f, { passive: true }); return () => box.removeEventListener("scroll", f); }, []);
  useEffect(() => { stick.current = true; }, [v.chat?.id]);
  const read = (l: ChatLine) => {
    mouth.current?.stop(); mouth.current = null;
    if (aloud === l.id) return setAloud(null);
    if (!h.voice.ready) { toast("Nefas cannot speak yet.", isFar() ? "Open Voice on the computer once." : "Open Voice once. It is one small download.", false); return; }
    const m = new Mouth((t) => data("POST", "/voice/say", { text: t })); mouth.current = m; setAloud(l.id);
    m.onChange = (on) => { if (!on) setAloud((a) => (a === l.id ? null : a)); };
    for (const p of l.text.match(/[^.!?\n]+[.!?]*["”’)]*\s*|\n+/g)?.reduce<string[]>((a, x) => { if (a.length && a.at(-1)!.length < 160) a[a.length - 1] += x; else a.push(x); return a; }, []) ?? []) if (/[\p{L}\p{N}]/u.test(p)) m.say(p);
  };
  const others = h.models.filter((m) => m.here);
  const rows: ChatLine[][] = [];
  for (const l of lines) if (l.pair && rows.at(-1)?.[0].pair === l.pair) rows.at(-1)!.push(l); else rows.push([l]);
  const turns = (l: ChatLine) => l.turn && l.turn.of.length > 1 && <span class="turns"><Tool icon="left" says="The one before" disabled={busy || l.turn.at === 0} onClick={() => v.turn(l.turn!.of[l.turn!.at - 1])} />{l.turn.at + 1} of {l.turn.of.length}<Tool icon="right" says="The next one" disabled={busy || l.turn.at === l.turn.of.length - 1} onClick={() => v.turn(l.turn!.of[l.turn!.at + 1])} /></span>;
  const answer = (l: ChatLine, two: boolean) => {
    const live = l.state === "writing" && busy, open = (s: Source) => show(s, { question: lines.find((x) => x.id === l.above)?.text ?? "", answer: l.text, n: s.n });
    return <article class="it" key={l.id}>
      {(two || l.thought) && <header>{two && <b>{nameOf(l.model)}</b>}{l.thought && <details class="thought" open={live && !l.text}><summary>{live && !l.text ? "Thinking" : "How it thought about this"}</summary><div>{l.thought}</div></details>}</header>}
      {l.text ? <Words text={l.text} sources={l.sources} onSource={open} live={live} /> : live && !v.stage ? <span class="caret" /> : null}
      {!live && l.state === "stopped" && <p class="hush">You stopped it here.</p>}
      {!live && l.state === "long" && <p class="hush">It ran out of room. Say "go on" to hear the rest.</p>}
      {!live && l.state === "looped" && <p class="hush">The model began to repeat itself, so Nefas stopped it. Ask again, or pick a bigger model.</p>}
      {!live && l.state === "failed" && !v.bad && <p class="hush">This answer did not come through. Press Try again.</p>}
      {(l.text || !live) && <Used l={l} open={open} />}
      {!live && <footer>{l.pair && !busy && two && <Button small kind="sun" onClick={() => v.keep(l.id)}>Keep this one</Button>}{turns(l)}<Copy text={l.text} says="Copy the answer" /><Tool icon={aloud === l.id ? "stop" : "sound"} says={aloud === l.id ? "Stop reading" : "Read it aloud"} onClick={() => read(l)} />
        <Menu says="Try again" face={<Icon is="again" size={17} />} up>{(shut) => <><button type="button" onClick={() => { shut(); void v.send({ again: l.id }).catch(oops); }}>Try again</button>{others.filter((m) => m.id !== l.model).map((m) => <button type="button" key={m.id} onClick={() => { shut(); void v.send({ again: l.id, model: m.id }).catch(oops); }}>Try with {m.name}</button>)}</>}</Menu>
        {!two && <span class="by">{who ? `${who}, ` : ""}{nameOf(l.model)}{l.pace ? `, ${Math.max(1, Math.round(l.pace * 0.75))} words a second` : ""}</span>}</footer>}
    </article>;
  };
  return <div class="thread" aria-live="off">
    {rows.map((r) => (r[0].role === "user"
      ? <article class="you" key={r[0].id}>
        {edit?.id === r[0].id
          ? <form class="edit" onSubmit={(e) => { e.preventDefault(); const t = edit.text.trim(); setEdit(null); if (t) void v.send({ text: t, images: r[0].images ?? undefined, above: r[0].above }).catch(oops); }}><Grow value={edit.text} set={(text) => setEdit({ id: r[0].id, text })} aria-label="Your question" onKeyDown={(e) => { if (e.key === "Escape") setEdit(null); if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.currentTarget.form!.requestSubmit(); } }} autoFocus /><div class="acts"><Button kind="sun" small type="submit">Ask this instead</Button><Button small onClick={() => setEdit(null)}>Leave it</Button></div></form>
          : <><div class="said">{r[0].images?.map((i, k) => <img src={i} alt="Your picture" key={k} />)}{r[0].text}</div><footer>{turns(r[0])}<Copy text={r[0].text} says="Copy the question" />{!busy && <Tool icon="edit" says="Change the question" onClick={() => setEdit({ id: r[0].id, text: r[0].text })} />}</footer></>}
      </article>
      : r.length > 1 || r[0].pair ? <div class="pair" key={r[0].pair}>{r.map((l) => answer(l, true))}</div> : answer(r[0], false)))}
    {v.stage && <p class="stage"><i />{v.stage}</p>}
    {busy && !v.stage && lines.at(-1)?.role === "user" && <p class="stage"><i />Starting</p>}
    {v.bad && <div class="bad" role="alert"><b>{v.bad.what}</b>{v.bad.next && <p>{v.bad.next}</p>}<div class="acts">{v.bad.code === "no-model" || v.bad.code === "not-here" ? <Button small kind="sun" onClick={() => go("settings", "models")}>Open models</Button> : lines.length > 0 && !v.bad.code.startsWith("never-") && <Button small onClick={() => void v.send({ again: lines.at(-1)!.id }).catch(oops)}>Try again</Button>}</div></div>}
    <div ref={foot} />
  </div>;
}

/** A photo from a phone is far bigger than the model can use. */
async function shrink(f: Blob): Promise<string> {
  const b = await createImageBitmap(f).catch(() => null);
  if (!b) throw Object.assign(new Error(), { what: "bad" });
  const k = Math.min(1, 1280 / Math.max(b.width, b.height)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k));
  const x = c.getContext("2d")!; x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(b, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.88);
}

const drafts = new Map<string, string>();
export function Composer({ v, slot, start, says, second, setSecond, extra, autofocus = true }: { v: Convo; slot: string; start?: Start; says?: string; second?: string; setSecond?: (id: string) => void; extra?: preact.ComponentChildren; autofocus?: boolean }) {
  const s = useShared(), h = s.house!, [text, setText0] = useState(drafts.get(slot) ?? ""), [pics, setPics] = useState<string[]>([]), [ear, setEar] = useState<Ear | null>(null), [writing, setWriting] = useState(false), file = useRef<HTMLInputElement>(null), box = useRef<HTMLFormElement>(null);
  const setText = (t: string) => { setText0(t); if (t) drafts.set(slot, t); else drafts.delete(slot); };
  useEffect(() => { setText0(drafts.get(slot) ?? ""); setPics([]); if (autofocus && matchMedia("(hover:hover)").matches) box.current?.querySelector("textarea")?.focus(); }, [slot]);
  useEffect(() => { const f = (e: Event) => { setText((e as CustomEvent<string>).detail); box.current?.querySelector("textarea")?.focus(); }; addEventListener("nefas-fill", f); return () => removeEventListener("nefas-fill", f); }, [slot]);
  useEffect(() => () => { ear?.stop(); }, [ear]);
  const here = h.models.filter((m) => m.here), mine = here.find((m) => m.id === h.model), sees = !!mine?.eyes;
  const add = useCallback(async (list: Iterable<File>) => {
    const f = [...list].filter((x) => /^image\//.test(x.type)).slice(0, 4);
    if (!f.length) return;
    if (!sees) return toast(mine?.name ? `${mine.name} cannot see pictures yet.` : "This model cannot see pictures yet.", isFar() ? "Add its eyes in Models on the computer." : "Add its eyes in Models. It is one more download.", false);
    try { const n = await Promise.all(f.map(shrink)); setPics((p) => [...p, ...n].slice(0, 4)); } catch { toast("That picture cannot be used.", "Use a PNG, JPEG or WebP.", false); }
  }, [sees, mine?.name]);
  const send = () => { const t = text.trim(); if ((!t && !pics.length) || v.busy) return; const p = pics; setText(""); setPics([]); v.send({ text: t, images: p.length ? p : undefined, second: second || undefined }, start).catch((e) => { setText(t); setPics(p); oops(e); }); };
  const mic = async () => {
    if (ear) { const b = ear.stop(); setEar(null); if (!b) return; setWriting(true); try { const r = await postWav(b); if (r) setText(`${text ? `${text.trimEnd()} ` : ""}${r}`); else toast("Nefas heard nothing.", "Speak a little closer.", false); } catch (e) { oops(e); } setWriting(false); return; }
    if (!h.voice.ready) { if (isFar()) toast("Nefas cannot hear yet.", "Open Voice on the computer once.", false); else go("voice"); return; }
    const e = new Ear(false, {});
    try { await e.start(); setEar(e); } catch (x) { e.stop(); toast(...micTrouble(x), false); }
  };
  return <form class="composer" ref={box} onSubmit={(e) => { e.preventDefault(); send(); }} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void add(e.dataTransfer?.files ?? []); }}>
    {pics.length > 0 && <div class="pics">{pics.map((p, i) => <span key={i}><img src={p} alt="" /><Tool icon="close" says="Take this picture away" onClick={() => setPics(pics.filter((_, k) => k !== i))} /></span>)}</div>}
    <Grow value={text} set={setText} aria-label="Your question" placeholder={ear ? "Listening. Press the microphone again when you are done." : writing ? "Writing down what you said" : says ?? (guide.on ? "Press one of the questions" : "Ask anything")} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && matchMedia("(hover:hover)").matches) { e.preventDefault(); send(); } }} onPaste={(e) => { const f = [...(e.clipboardData?.files ?? [])]; if (f.length) { e.preventDefault(); void add(f); } }} />
    <div class="below">
      <Menu says="Which model answers" class="who" up face={<><i class={`dot ${h.mood.state}`} />{mine?.name ?? "No model"}{second && ` and ${nameOf(second)}`}<Icon is="down" size={14} /></>}>{(shut) => <ModelMenu shut={shut} second={second} setSecond={setSecond} />}</Menu>
      <button type="button" class={`toggle${h.web ? " on" : ""}`} role="switch" aria-checked={h.web} title={h.web ? "Web search is on. Your search words leave this computer." : "Web search is off."} onClick={() => (isFar() ? toast("Web search is switched on the computer.", h.web ? "It is on now." : "It is off now.") : void savePrefs({ web: !h.web }).catch(oops))}><Icon is="web" size={16} />{h.web ? "Web search on" : "Web search off"}</button>
      {extra}
      <span class="sp" />
      <input type="file" accept="image/png,image/jpeg,image/webp" multiple hidden ref={file} onChange={(e) => { void add(e.currentTarget.files ?? []); e.currentTarget.value = ""; }} />
      <Tool icon="picture" says="Add a picture" onClick={() => file.current?.click()} />
      <Tool icon="mic" says={ear ? "Done speaking" : "Say it instead"} class={ear ? "rec" : ""} disabled={writing} onClick={() => void mic()} />
      {v.busy ? <button type="button" class="go" aria-label="Stop" title="Stop" onClick={v.stop}><Icon is="stop" size={16} /></button> : <button type="submit" class="go" aria-label="Send" title="Send" disabled={!text.trim() && !pics.length}><Icon is="send" size={18} /></button>}
    </div>
  </form>;
}
export const postWav = async (b: Blob, signal?: AbortSignal) => (await (await import("../talk.ts")).call<{ text: string }>("POST", "/voice/hear", b, signal)).text;

export function ModelMenu({ shut, second, setSecond }: { shut: () => void; second?: string; setSecond?: (id: string) => void }) {
  const h = useShared().house!, here = h.models.filter((m) => m.here);
  const use = (id: string) => { shut(); post("/model", { id, wake: true }).then(() => { now.house = { ...now.house!, model: id }; return import("../state.ts").then((s) => s.freshHouse()); }).catch(oops); };
  return <>{here.map((m) => <button type="button" key={m.id} class={m.id === h.model ? "cur" : ""} onClick={() => use(m.id)}>{m.name}<small>{m.id === h.model ? "in use" : m.eyes ? "sees pictures" : ""}</small></button>)}
    {!here.length && <p>No model is here yet.</p>}
    {setSecond && here.length > 1 && <><hr /><p>Ask a second model as well</p>{here.filter((m) => m.id !== h.model).map((m) => <button type="button" key={m.id} class={second === m.id ? "cur" : ""} onClick={() => { shut(); setSecond(second === m.id ? "" : m.id); }}>{m.name}<small>{second === m.id ? "answers too" : ""}</small></button>)}</>}
    {!isFar() && !guide.on && <><hr /><button type="button" onClick={() => { shut(); go("settings", "models"); }}>{here.length ? "Get another model" : "Get a model"}</button></>}</>;
}
export const countWords = (n: number) => many(n, "word");
void Img;
