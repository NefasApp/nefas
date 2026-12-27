// A task from wish to done: planning, waiting for the yes, doing, undoing.
import { newId, row, rows, run } from "../../base/store.ts";
import { tell } from "../../base/events.ts";
import { plain, Trouble } from "../../base/trouble.ts";
import { careful } from "../../brain/careful.ts";
import { inLine, wake } from "../../brain/runner.ts";
import { judgeWith } from "../answer.ts";
import { folderAt } from "../files/shelves.ts";
import { doAll, undoAll, type Entry } from "./do.ts";
import { lookAround } from "./ground.ts";
import { DROPS, expand, makePlan, quick, type Plan } from "./plan.ts";

export type TaskState = "planning" | "waiting" | "nothing" | "doing" | "done" | "stopped" | "undone" | "declined" | "failed";
export interface Task { id: string; folder: string; wish: string; state: TaskState; plan: Plan; journal: Entry[]; model: string | null; made: number; changed: number; stage?: string; what?: string; next?: string }

type Raw = Omit<Task, "plan" | "journal"> & { plan: string; journal: string };
const EMPTY: Plan = { says: "", changes: [], read: [], notes: [], seen: 0 };
const live = new Map<string, { stop: AbortController; stage: string }>();

const open = (r: Raw): Task => { const plan = JSON.parse(r.plan); return { ...r, plan, journal: JSON.parse(r.journal), stage: live.get(r.id)?.stage, ...(plan.trouble ?? {}) }; };
export const tasks = () => rows<Raw>("SELECT * FROM tasks ORDER BY made DESC LIMIT 200").map(open);
export function task(id: string): Task {
  const r = row<Raw>("SELECT * FROM tasks WHERE id=?", id);
  if (!r) throw new Trouble("no-task", "That task is not here any more.", "Start a new one.", 404);
  return open(r);
}
function set(id: string, o: { state?: TaskState; plan?: unknown; journal?: Entry[]; model?: string }) {
  for (const [k, v] of Object.entries(o)) run(`UPDATE tasks SET ${k}=?, changed=? WHERE id=?`, typeof v === "string" ? v : JSON.stringify(v), Date.now(), id);
  tell("task", { id, state: task(id).state });
}

/** Reads and thinks. It cannot change anything: the functions that can are only called by yes(). */
export async function propose(folder: string, wish: string): Promise<Task> {
  const root = await folderAt(folder), w = wish.trim();
  if (!w) throw new Trouble("empty", "There is no task yet.", "Say what should be done with this folder.");
  if (w.length > 4000) throw new Trouble("too-long", "That is too long for one task.", "Say it shorter, or make two tasks of it.");
  const id = newId(), t = Date.now(), stop = new AbortController();
  run("INSERT INTO tasks(id,folder,wish,state,plan,made,changed) VALUES(?,?,?,?,?,?,?)", id, root, w, "planning", JSON.stringify(EMPTY), t, t);
  live.set(id, { stop, stage: "Looking at the folder" });
  tell("task", { id, state: "planning" });
  const say = (stage: string) => { const l = live.get(id); if (l) l.stage = stage; tell("task", { id, state: "planning", stage }); };
  void (async () => {
    try {
      const g = await lookAround(root, stop.signal);
      const at = quick(w);
      const plan: Plan = at ? await expand(null, g, { steps: at }, say, stop.signal, w) : DROPS.test(w) ? { ...EMPTY, seen: g.files.length, says: "Nefas cannot delete files, on purpose. It can move them into a folder, so that you can look at them and delete them yourself." } : await inLine(async () => {
        const a = await wake(null, stop.signal);
        set(id, { model: a.model.id });
        await careful(w, "question", judgeWith(a, stop.signal));
        return makePlan(a, g, w, say, stop.signal);
      });
      live.delete(id);
      set(id, { plan, state: plan.changes.length ? "waiting" : "nothing" });
    } catch (e) {
      live.delete(id);
      set(id, stop.signal.aborted ? { state: "stopped" } : { plan: { ...EMPTY, trouble: (({ what, next }) => ({ what, next }))(plain(e)) }, state: "failed" });
    }
  })();
  return task(id);
}

/** The one place where a plan becomes real. `off` are the numbers of the changes the person unticked. */
export async function yes(id: string, off: number[] = []): Promise<Task> {
  const t = task(id);
  if (t.state !== "waiting") throw new Trouble("not-waiting", "This task is not waiting for a yes.", "Start it again if you want it done once more.", 409);
  const no = new Set(off);
  // a folder that only served unticked changes is not made either
  const on = t.plan.changes.filter((c) => !no.has(c.n));
  const used = (f: string) => on.some((c) => c.do !== "make_folder" && c.to.startsWith(`${f}/`));
  const plan: Plan = { ...t.plan, changes: t.plan.changes.map((c) => ({ ...c, off: no.has(c.n) || (c.do === "make_folder" && no.size > 0 && !used(c.to) && t.plan.changes.some((x) => no.has(x.n) && x.to.startsWith(`${c.to}/`))) })) };
  const stop = new AbortController();
  live.set(id, { stop, stage: "" });
  set(id, { plan, state: "doing" });
  try { await doAll(t.folder, plan.changes, (j) => set(id, { journal: j }), stop.signal); } finally { live.delete(id); }
  set(id, { state: stop.signal.aborted ? "stopped" : "done" });
  return task(id);
}

export function no(id: string): Task { if (task(id).state === "waiting") set(id, { state: "declined" }); return task(id); }
export function stopTask(id: string): void { live.get(id)?.stop.abort(); }

export async function undo(id: string): Promise<Task> {
  const t = task(id);
  if (!["done", "stopped"].includes(t.state) || !t.journal.some((e) => e.state === "done" || e.state === "doing")) throw new Trouble("nothing-to-undo", "There is nothing to undo in this task.", "", 409);
  await undoAll(t.folder, t.journal, (j) => set(id, { journal: j }));
  set(id, { state: "undone" });
  return task(id);
}

export function dropTask(id: string): void {
  if (live.has(id)) throw new Trouble("busy", "This task is still running.", "Stop it first.", 409);
  run("DELETE FROM tasks WHERE id=?", id);
  tell("task", { id, state: "gone" });
}

/** After a crash or a power cut: what was in the middle is marked as stopped, and can still be undone. */
export function settleTasks(): void {
  run("UPDATE tasks SET state='stopped' WHERE state IN ('planning','doing')");
}
