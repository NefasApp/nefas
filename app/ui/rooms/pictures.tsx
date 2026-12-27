// The studio: say what you want to see, watch it being made, keep it.
import { useEffect, useRef, useState } from "preact/hooks";
import { Button, Grow, Icon, Img, Loading, Pick, running, stopLoad, Sure, Tool } from "../bits.tsx";
import { attempt, gb, go, oops, useShared, useTold } from "../state.ts";
import { data, drop, forgetShown, get, isFar, post, saveAs, shown } from "../talk.ts";
import type { Painting, Picture, PictureState } from "../types.ts";

const SHAPES = [["square", "Square"], ["wide", "Wide"], ["tall", "Tall"], ["banner", "Banner"], ["phone", "Phone"]] as const;
const SIZES = [["small", "Small"], ["medium", "Medium"], ["large", "Large"]] as const;
export const lasts = (s: number) => (s < 100 ? `${Math.max(5, Math.round(s / 5) * 5)} seconds` : s < 5400 ? `${Math.round(s / 60)} minutes` : `${(s / 3600).toFixed(1)} hours`);

function Peek({ p }: { p: Painting }) {
  const [src, setSrc] = useState("");
  useEffect(() => { if (!p.peek) return; let here = true; data("GET", `/pictures/${p.id}/peek?${p.peek}`).then((b) => { const u = URL.createObjectURL(b); if (here) setSrc((o) => { if (o) URL.revokeObjectURL(o); return u; }); }).catch(() => {}); return () => { here = false; }; }, [p.id, p.peek]);
  return src ? <img class="peek" src={src} alt="The picture so far" /> : null;
}

export function Pictures({ id }: { id: string | null }) {
  const s = useShared(), h = s.house!, l = s.loads.pictures, [st, setSt] = useState<(PictureState & { pictures: Picture[] }) | null>(null), [job, setJob] = useState<Painting | null>(null), [bad, setBad] = useState<{ what: string; next: string } | null>(null);
  const [prompt, setPrompt] = useState(""), [shape, setShape] = useState<(typeof SHAPES)[number][0]>("square"), [size, setSize] = useState<(typeof SIZES)[number][0]>("medium"), [seed, setSeed] = useState(""), [pick, setPick] = useState<string | null>(id), [bin, setBin] = useState<Picture | null>(null), [busy, setBusy] = useState(false), [, tick] = useState(0), top = useRef<HTMLDivElement>(null);
  const load = () => get<NonNullable<typeof st>>("/pictures").then((r) => { setSt(r); setJob(r.now); }).catch(oops);
  useEffect(() => { void load(); }, [h.pictures?.ready]);
  useTold((e) => { if (e.kind === "painting") { const p = e as unknown as Painting; if (p.state === "done") { setPick(p.id); setJob(null); void load(); } else if (p.state === "failed" || p.state === "stopped") { if (p.state === "failed") setBad({ what: p.what ?? "", next: p.next ?? "" }); setJob(null); void load(); } else if (p.state !== "waiting" || !job) setJob(p); else void load(); } if (e.kind === "pictures") void load(); }, [job]);
  useEffect(() => { if (!job) return; const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, [!!job]);
  if (!st) return <div class="room" />;
  if (!st.can && !st.pictures.length) return <div class="room open-room"><i class="patch" /><div class="hello"><h1>Pictures cannot be made on this computer.</h1><p class="say">{st.why}</p>{!isFar() && <div class="acts"><Button onClick={() => go("settings", "sound")}>Open settings</Button></div>}</div></div>;
  if (!st.ready && !st.pictures.length) return <div class="room open-room"><i class="patch" /><div class="hello"><h1>Describe a picture. Your computer makes it.</h1><p class="say">{isFar() ? "Open Pictures on the computer once and get the picture model there." : `The picture model is one download of ${gb(st.bytes)}. After that it works without internet. With a strong graphics chip a picture takes moments, without one it takes minutes.`}</p>
    {running(l) ? <><Loading l={l} /><div class="acts"><Button onClick={() => stopLoad("pictures")}>Stop</Button></div></> : <>{l?.state === "failed" && <div class="bad"><b>{l.what}</b><p>{l.next}</p></div>}{!isFar() && <div class="acts"><Button kind="sun" icon="save" onClick={attempt(() => post("/pictures/bring"))}>Get pictures, {gb(st.bytes)}</Button><span class="hush">{st.model}, {st.licence}</span></div>}</>}</div></div>;
  const make = async (o: { prompt: string; shape: string; size: string; seed?: number }) => { setBad(null); setBusy(true); try { const p = await post<Painting>("/pictures", o); setJob((j) => j ?? p); setPick(null); top.current?.scrollIntoView({ behavior: "smooth", block: "start" }); void load(); } catch (e) { const t = e as { what?: string; next?: string }; if (t.what) setBad({ what: t.what, next: t.next ?? "" }); else oops(e); } setBusy(false); };
  const now = pick ? st.pictures.find((p) => p.id === pick) ?? null : job ? null : st.pictures[0] ?? null, sec = st.seconds[size], done = job && job.steps ? job.step / job.steps : 0, gone = job ? (Date.now() - job.since) / 1000 : 0;
  const ratio = now ? now.width / now.height : job ? job.width / job.height : 1;
  return <div class="room pictures" ref={top}><section class="studio">
    <div class="easel">
      {now ? <Img path={`/pictures/${now.id}/file`} alt={now.prompt} /> : job ? <div class="making" style={{ aspectRatio: String(ratio), width: ratio >= 1 ? "100%" : `${ratio * 100}%` }}><Peek p={job} /><i class="veil" style={{ transform: `scaleY(${1 - Math.max(0.02, done)})` }} /><p><b>{job.state === "waiting" ? "Waiting for its turn" : job.state === "reading" ? "Reading your words" : job.state === "finishing" ? "Last touches" : `Step ${job.step} of ${job.steps}`}</b><span>{lasts(gone)} so far{job.left ? `, about ${lasts(job.left)} in all` : ""}</span></p></div> : <div class="nothing"><i class="patch" /><p>Your first picture will stand here.</p></div>}
    </div>
    <aside class="wish">
      <form onSubmit={(e) => { e.preventDefault(); if (prompt.trim()) void make({ prompt, shape, size, ...(seed.trim() ? { seed: Number(seed) } : {}) }); }}>
        <label class="field"><span>What do you want to see?</span><Grow rows={4} most={10} value={prompt} set={setPrompt} maxLength={2000} placeholder="A white spiral staircase seen from below, black and white" onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.currentTarget.form!.requestSubmit(); } }} /></label>
        <div class="field"><span>Shape</span><Pick says="Shape" now={shape} of={SHAPES} pick={setShape} /></div>
        <div class="field"><span>Size</span><Pick says="Size" now={size} of={SIZES} pick={setSize} /><small class="hush">{sec ? `Takes about ${lasts(sec)} on this computer.` : "How long it takes is known after the first one."}</small></div>
        <details class="more"><summary>Seed</summary><label class="field"><input inputMode="numeric" value={seed} onInput={(e) => setSeed(e.currentTarget.value.replace(/\D/g, "").slice(0, 10))} placeholder="Any number" aria-label="Seed" /><small class="hush">The same words with the same seed give the same picture.</small></label></details>
        {bad && <div class="bad"><b>{bad.what}</b><p>{bad.next}</p></div>}
        <Button kind="sun" type="submit" class="full" busy={busy} disabled={!prompt.trim() || !st.ready}>{job ? "Put it in line" : "Make it"}</Button>
        {job && <Button class="full" onClick={attempt(() => post(`/pictures/${job.id}/stop`))}>Stop this one</Button>}
        {st.waiting.length > 0 && <p class="hush">{st.waiting.length} waiting in line.</p>}
      </form>
      {now && <div class="facts-of"><p>{now.prompt}</p><small>{now.width} by {now.height}, seed {now.seed}{now.took ? `, made in ${lasts(now.took / 1000)}` : ""}</small><div class="acts"><Tool icon="save" says="Save to your downloads" onClick={() => void shown(`/pictures/${now.id}/file`).then((u) => fetch(u)).then((r) => r.blob()).then((b) => saveAs(b, `${now.prompt.replace(/[^\p{L}\p{N} ]/gu, "").trim().slice(0, 50) || "picture"}.png`)).catch(oops)} /><Tool icon="again" says="Make another like it" disabled={!st.ready} onClick={() => { setPrompt(now.prompt); void make({ prompt: now.prompt, shape: SHAPES.map(([x]) => x).find((x) => Math.abs({ square: 1, wide: 1.5, tall: 2 / 3, banner: 16 / 9, phone: 9 / 16 }[x] - now.width / now.height) < 0.08) ?? "square", size: now.width * now.height > 800_000 ? "large" : now.width * now.height > 400_000 ? "medium" : "small" }); }} /><Tool icon="edit" says="Use these words again" onClick={() => { setPrompt(now.prompt); setSeed(String(now.seed)); }} /><Tool icon="bin" says="Delete" onClick={() => setBin(now)} /></div></div>}
    </aside></section>
    {st.pictures.length > 0 && <section class="hall"><h2>{st.pictures.length === 1 ? "One picture" : `${st.pictures.length} pictures`}</h2><div class="grid">{st.pictures.map((p) => <button type="button" key={p.id} class={now?.id === p.id ? "on" : ""} style={{ aspectRatio: `${p.width}/${p.height}` }} title={p.prompt} onClick={() => { setPick(p.id); top.current?.closest(".app")?.querySelector(".room")?.scrollTo({ top: 0, behavior: "smooth" }); }}><Img path={`/pictures/${p.id}/file`} alt={p.prompt} /></button>)}</div></section>}
    {bin && <Sure title="Delete this picture?" says="The file is deleted from this computer. It cannot be brought back." yes="Delete it" shut={() => setBin(null)} does={async () => { await drop(`/pictures/${bin.id}`); forgetShown(`/pictures/${bin.id}`); setPick(null); await load(); }} />}
  </div>;
}
void Icon;
