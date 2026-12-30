// Somebody types a newer version while an older one still runs. The newer one takes its place, and asks first if that would stop something.
import { DatabaseSync } from "node:sqlite";
import { handJson } from "../base/inside.ts";
import { places } from "../base/places.ts";
import { VERSION } from "../version.ts";
import { hand, type Running } from "./running.ts";
import { askLine, bold, say, wrong } from "./talk.ts";

/** Above zero when a is newer than b. */
export function newer(a: string, b: string): number { const n = (v: string) => v.split(".").map((x) => Number.parseInt(x, 10) || 0), [x, y] = [n(a), n(b)]; return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; }

/** What the running one is in the middle of. It is asked at doors that every version since the first one has. */
export async function doing(r: Running): Promise<string[]> {
  const out: string[] = [], many = (n: number, one: string, more: string) => { if (n) out.push(n === 1 ? one : `${n} ${more}`); };
  const db = new DatabaseSync(places.store, { readOnly: true });
  try {
    const n = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
    many(n("SELECT count(*) n FROM lines WHERE state='writing'"), "an answer", "answers");
    many(n("SELECT count(*) n FROM tasks WHERE state IN ('planning','doing')"), "a task", "tasks");
  } finally { db.close(); }
  const { code } = await hand<{ code: string }>(r, "POST", "/hand/code"), { data: { token } } = await handJson<{ token: string }>(r.port, "POST", "/door/enter", "", { code });
  const { status, data: h } = await handJson<{ loads?: { state: string }[]; pictures?: { now?: unknown; waiting?: unknown[] } }>(r.port, "GET", "/door/house", token);
  if (status !== 200) throw new Error("it did not say");
  many((h.pictures?.now ? 1 : 0) + (h.pictures?.waiting?.length ?? 0), "a picture", "pictures");
  many((h.loads ?? []).filter((l) => ["waiting", "loading", "checking"].includes(l.state)).length, "a download", "downloads");
  return out;
}
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; } };

/** "gone": the place is free. "stays": the older one goes on, because it is busy and nobody said yes. "stuck": it did not end. */
export async function takeOver(old: Running): Promise<"gone" | "stays" | "stuck"> {
  const busy = await doing(old).catch(() => ["something Nefas could not look at"]);
  if (busy.length) {
    say(`\n  Nefas ${old.version} is still running, and it is working on ${busy.join(" and ")}.\n  Version ${bold(VERSION)} can only start when it stops. Your chats stay. A download goes on from where it was when you start it again.`);
    if (!/^(y|yes)$/i.test(await askLine(`Stop it now and start ${VERSION}? Type yes:`))) { say(`\n  ${old.version} keeps running. Type the same line again when it is done.`); return "stays"; }
  }
  await hand(old, "POST", "/hand/stop");
  // it puts away what the model has read and closes the chats, and only then the next one may open them
  for (let i = 0; i < 200 && alive(old.pid); i++) await new Promise((ok) => setTimeout(ok, 100));
  if (alive(old.pid)) { wrong(`Nefas ${old.version} did not stop.`, "Close its terminal window, then type the same line again."); return "stuck"; }
  say(`\n  Nefas ${old.version} has stopped, ${VERSION} takes its place. Your chats and models are all there.`);
  return "gone";
}
