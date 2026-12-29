// The workshop: say what should be done, read every change, and only then say yes.
import { useEffect, useState } from "preact/hooks";
import { Button, Grow, Icon, Sure, Tool } from "../bits.tsx";
import { tilde, attempt, go, guide, many, oops, useShared, useTold, when } from "../state.ts";
import { drop, get, post } from "../talk.ts";
import type { Change, Task } from "../types.ts";
import { PickFolder } from "./files.tsx";

const SAYS: Record<Task["state"], string> = { planning: "Planning", waiting: "Waiting for your yes", nothing: "Nothing to do", doing: "Working", done: "Done", stopped: "Stopped", undone: "Undone", declined: "You said no", failed: "Did not work" };
const KINDS: Record<Change["do"], [string, string]> = { make_folder: ["Make a folder", "Make folders"], move: ["Move a file", "Move files"], rename: ["Rename a file", "Rename files"], write_file: ["Write a new file", "Write new files"], make_table: ["Make a table", "Make tables"] };
const base = (p?: string) => p?.split(/[/\\]/).at(-1) ?? "", dir = (p?: string) => p?.split("/").slice(0, -1).join("/") ?? "";
const WISHES = ["Sort these files into folders by what they are", "Rename the scans by the date inside them", "Make one table out of these receipts, with date, shop and total"];

export function Tasks({ id }: { id: string | null }) {
  const [all, setAll] = useState<Task[] | null>(null), [t, setT] = useState<Task | null>(null), [folder, setFolder] = useState(""), [wish, setWish] = useState(""), [picking, setPicking] = useState(false), [busy, setBusy] = useState(false), [off, setOff] = useState<Set<number>>(new Set()), [open, setOpen] = useState<Record<string, boolean>>({}), [bin, setBin] = useState(false), h = useShared().house!;
  const load = () => get<Task[]>("/tasks").then(setAll).catch(oops), one = () => { if (id) get<Task>(`/tasks/${id}`).then(setT).catch(() => go("tasks")); };
  useEffect(() => { void load(); }, []);
  useEffect(() => { setT(null); setOff(new Set()); setOpen({}); one(); }, [id]);
  useTold((e) => { if (e.kind === "task") { if (e.id === id && e.state !== "gone") { if (e.stage) setT((o) => o && { ...o, stage: e.stage as string }); else one(); } if (!e.stage) void load(); } }, [id]);
  if (!all) return <div class="room" />;
  const start = async () => { setBusy(true); try { const n = await post<Task>("/tasks", { folder, wish }); setWish(""); await load(); go("tasks", n.id); } catch (e) { oops(e); } setBusy(false); };
  const c = t?.plan.changes ?? [], groups = [...new Set(c.map((x) => x.do))].map((k) => [k, c.filter((x) => x.do === k)] as const), on = c.filter((x) => !off.has(x.n)).length;
  const flip = (list: Change[], yes: boolean) => { const n = new Set(off); for (const x of list) if (yes) n.delete(x.n); else n.add(x.n); setOff(n); };
  const J = new Map((t?.journal ?? []).map((e) => [e.n, e])), ran = !!t && ["done", "doing", "stopped", "undone"].includes(t.state) && t.journal.length > 0;
  const touched = (t?.journal ?? []).filter((e) => e.state === "done").length, skipped = (t?.journal ?? []).filter((e) => e.state === "skipped" || e.state === "kept");
  return <div class={`room tasks${id ? " one" : ""}`}>
    <nav class="side" aria-label="Tasks"><Button kind="sun" icon="plus" class="full" onClick={() => go("tasks")}>New task</Button><div class="side-in">{all.length ? <ul>{all.map((x) => <li key={x.id} class={x.id === id ? "on" : ""}><button type="button" class="row duo" onClick={() => go("tasks", x.id)}><span>{x.wish}</span><small>{SAYS[x.state]}, {when(x.made)}</small></button></li>)}</ul> : <p class="hush">What you hand over is written down here, with every change that was made.</p>}</div></nav>
    {!id ? <section class="middle"><div class="scroll"><div class="wide-lane new-task"><i class="patch" /><h1>Hand it a job. Nothing moves before your yes.</h1><p class="say">Nefas looks at one folder and writes out every single change. It can make folders, move, rename, and write new files and tables. It has no way to delete.</p>
      <form onSubmit={(e) => { e.preventDefault(); if (!folder) setPicking(true); else if (wish.trim()) void start(); }}>
        <button type="button" class="folderbox" onClick={() => setPicking(true)}><Icon is="folder" size={20} /><span><b>{folder ? base(folder) : "Pick the folder"}</b><small>{tilde(folder) || "It works inside this folder and nowhere else"}</small></span><Icon is="right" size={16} /></button>
        <label class="field"><span>What should be done with it?</span><Grow rows={3} most={10} value={wish} set={setWish} maxLength={4000} placeholder={WISHES[0]} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.currentTarget.form!.requestSubmit(); } }} /></label>
        <ul class="firsts">{(guide.on?.wishes(folder) ?? WISHES).map((w) => <li key={w}><button type="button" onClick={() => setWish(w)}>{w}<Icon is="up" size={16} /></button></li>)}</ul>
        <div class="acts"><Button kind="sun" type="submit" busy={busy} disabled={!folder || !wish.trim() || !h.models.some((m) => m.here)}>Write the plan</Button><span class="hush">{h.models.some((m) => m.here) ? "Looking and planning changes nothing." : "Get a model in Settings first."}</span></div>
      </form></div></div></section>
    : t && <section class="middle"><div class="scroll"><div class="wide-lane">
      <header class="top"><div><button type="button" class="back only-phone" onClick={() => go("tasks")}><Icon is="left" />All</button><h1>{t.wish}</h1><p class="path">{tilde(t.folder)}</p></div><div class="acts"><span class={`chip${t.state === "waiting" ? " hot" : ""}`}><i />{SAYS[t.state]}</span>{!["planning", "doing"].includes(t.state) && <Tool icon="bin" says="Take this off the list" onClick={() => setBin(true)} />}</div></header>
      {t.state === "planning" && <div class="planning"><p class="stage"><i />{t.stage ?? "Planning"}</p><p class="hush">Nefas only looks and reads now. Nothing changes.</p><Button onClick={attempt(() => post(`/tasks/${t.id}/stop`))}>Stop</Button></div>}
      {t.state === "failed" && <div class="bad"><b>{t.what ?? "The plan did not work out."}</b><p>{t.next}</p><div class="acts"><Button small onClick={() => { setFolder(t.folder); setWish(t.wish); go("tasks"); }}>Try again</Button></div></div>}
      {t.plan.says && <p class="says">{t.plan.says}</p>}
      {t.plan.notes.length > 0 && <ul class="notes">{t.plan.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
      {groups.map(([k, list], i) => { const all_ = list.every((x) => !off.has(x.n)), show = open[k] ? list : list.slice(0, 6); return <section class="step" key={k}><header><b class="no">{i + 1}</b>{t.state === "waiting" && <input type="checkbox" checked={all_} aria-label={`All of: ${KINDS[k][1]}`} onChange={(e) => flip(list, e.currentTarget.checked)} />}<h3>{KINDS[k][list.length === 1 ? 0 : 1]}</h3><span>{list.length.toLocaleString("en")}</span></header>
        <ul>{show.map((x) => { const j = J.get(x.n); return <li key={x.n} class={off.has(x.n) || x.off ? "off" : ""}>{t.state === "waiting" && <input type="checkbox" checked={!off.has(x.n)} aria-label={base(x.to)} onChange={(e) => flip([x], e.currentTarget.checked)} />}
          <div class="chg">{x.from ? <><span class="from">{x.do === "rename" ? base(x.from) : x.from}</span><Icon is="right" size={14} /><b>{x.do === "rename" ? base(x.to) : dir(x.to) ? `${dir(x.to)}/` : "the folder itself"}{x.do === "move" && base(x.from) !== base(x.to) ? base(x.to) : ""}</b></> : <b>{x.to}</b>}{x.text !== undefined && <Look text={x.text} table={x.do === "make_table"} />}</div>
          {ran && <small>{j ? { done: "Done", doing: "Working", skipped: j.what ?? "Left alone", undone: "Undone", kept: j.what ?? "Kept" }[j.state] : x.off ? "You left it out" : ""}</small>}</li>; })}</ul>
        {list.length > 6 && <button type="button" class="ulink" onClick={() => setOpen({ ...open, [k]: !open[k] })}>{open[k] ? "Show fewer" : `Show all ${list.length.toLocaleString("en")}`}</button>}</section>; })}
      {t.plan.read.length > 0 && <details class="more"><summary>{many(t.plan.read.length, "file")} read for this plan</summary><p class="path">{t.plan.read.join(", ")}</p></details>}
      {t.state === "nothing" && <div class="planning"><p class="say">Nefas found nothing to change here. Say it in other words, or pick another folder.</p><Button onClick={() => { setFolder(t.folder); setWish(t.wish); go("tasks"); }}>Change the wish</Button></div>}
    </div></div>
      {t.state === "waiting" && <div class="yesbar"><p><b>Nothing has changed yet.</b> {on === c.length ? `${many(on, "change")} waiting for your yes.` : `${on} of ${many(c.length, "change")} ticked.`}</p><div class="acts"><Button onClick={() => { setFolder(t.folder); setWish(t.wish); void post(`/tasks/${t.id}/no`).then(() => go("tasks"), oops); }}>Change the plan</Button><Button onClick={attempt(() => post(`/tasks/${t.id}/no`))}>No</Button><Button kind="sun" busy={busy} disabled={!on} onClick={() => { setBusy(true); post<Task>(`/tasks/${t.id}/yes`, { off: [...off] }).then(setT, oops).finally(() => setBusy(false)); }}>Yes, do it</Button></div></div>}
      {t.state === "doing" && <div class="yesbar"><p><b>Working.</b> {t.journal.length} of {many(c.filter((x) => !x.off).length, "change")}.</p><Button onClick={attempt(() => post(`/tasks/${t.id}/stop`))}>Stop here</Button></div>}
      {(t.state === "done" || t.state === "stopped") && ran && <div class="yesbar"><p><b>{many(touched, "change")} made.</b>{skipped.length ? ` ${skipped.length} left alone, the reason stands next to each.` : ""} You can take all of it back.</p><Button busy={busy} onClick={() => { setBusy(true); post<Task>(`/tasks/${t.id}/undo`).then(setT, oops).finally(() => setBusy(false)); }}>Undo everything</Button></div>}
      {t.state === "undone" && <div class="yesbar"><p><b>Undone.</b> {skipped.length ? `${skipped.length} could not be put back, the reason stands next to each.` : "The folder is as it was."}</p></div>}
    </section>}
    {picking && <PickFolder title="Which folder is it about?" yes="Use this folder" shut={() => setPicking(false)} pick={async (p) => setFolder(p)} />}
    {bin && t && <Sure title="Take this task off the list?" says="The record of it is deleted, and it cannot be undone after that. Your files stay as they are." yes="Take it off" shut={() => setBin(false)} does={async () => { await drop(`/tasks/${t.id}`); go("tasks"); }} />}
  </div>;
}
/** What a new file will hold, before it exists. */
function Look({ text, table }: { text: string; table: boolean }) {
  const rows = table ? parse(text).slice(0, 9) : [];
  return <details class="peekfile" open={table}><summary>{table ? "What the table holds" : "What the file holds"}</summary>{table ? <div class="table-in"><table><tbody>{rows.map((r, i) => <tr key={i}>{r.map((x, k) => (i ? <td key={k}>{x}</td> : <th key={k}>{x}</th>))}</tr>)}</tbody></table></div> : <pre>{text.slice(0, 3000)}</pre>}</details>;
}
function parse(s: string): string[][] {
  const out: string[][] = [[]]; let cell = "", q = false;
  for (let i = s.charCodeAt(0) === 0xfeff ? 1 : 0; i < s.length; i++) { const c = s[i]; if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; } else if (c === '"') q = true; else if (c === ",") { out.at(-1)!.push(cell); cell = ""; } else if (c === "\n") { out.at(-1)!.push(cell.replace(/\r$/, "")); cell = ""; out.push([]); } else cell += c; }
  if (cell || out.at(-1)!.length) out.at(-1)!.push(cell); else out.pop();
  return out;
}
