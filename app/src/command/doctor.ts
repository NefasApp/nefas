// Looks at everything that can be wrong, says it in plain words, and brings the engine again if that is what is missing.
import { existsSync, statSync } from "node:fs";
import { places } from "../base/places.ts";
import { ask } from "../base/run.ts";
import { closeStore, row } from "../base/store.ts";
import { plain } from "../base/trouble.ts";
import { look } from "../machine/look.ts";
import { gb, isRight } from "../parts/bring.ts";
import { ANSWERING, thisComputer } from "../parts/engines.ts";
import * as shelf from "../parts/shelf.ts";
import { whyItFailed } from "../brain/engine.ts";
import { bold, dim, say } from "./talk.ts";
import { running } from "./running.ts";

export async function doctor(deep: boolean): Promise<number> {
  let bad = 0;
  const good = (s: string) => say(`  ok   ${s}`), no = (what: string, next: string) => { bad++; say(`  ${bold("no")}   ${what}\n       ${next}`); };
  say();
  const [a, b] = process.versions.node.split(".").map(Number);
  if (a > 23 || (a === 22 && b >= 18)) good(`Node ${process.versions.node}`); else no(`Node ${process.versions.node} is too old.`, "Install Node 22.18 or newer from nodejs.org.");
  const c = await look();
  good(`${c.system}, ${c.chip}, ${c.memoryGB} GB memory${c.graphics && !c.graphics.shared ? `, ${c.graphics.name} with ${c.graphics.memoryGB} GB` : ""}`);
  if (c.freeGB >= 5) good(`${c.freeGB} GB free on the disk`); else no(`Only ${c.freeGB} GB free on the disk.`, "The smallest model needs about 3 GB. Free some space.");
  try { row("SELECT count(*) FROM chats"); const ok = row<{ integrity_check: string }>("PRAGMA integrity_check")?.integrity_check === "ok"; if (ok) good(`Your chats are readable, in ${places.home}`); else no("The file with your chats is damaged.", `Make a copy of ${places.store} before you do anything else.`); } catch (e) { const p = plain(e); no(p.what, p.next); }
  if (!ANSWERING.archives[thisComputer()]) no(`There is no ready engine for ${thisComputer()}.`, "Nefas runs on Mac, Windows and Linux with a normal 64 bit processor.");
  else if (!shelf.answeringReady()) {
    if (!shelf.KNOWN.some((m) => shelf.isHere(m))) say(`  ${dim("..")}   No engine yet. It comes with your first model.`);
    else { say("  ..   The engine is missing. Bringing it again."); try { await shelf.queue("engine", "The engine", shelf.answeringArchive().bytes, (l, s) => shelf.installArchive(shelf.answeringArchive(), shelf.answeringHome(), l, s)); good("The engine is back"); } catch (e) { const p = plain(e); no(p.what, p.next); } }
  }
  if (shelf.answeringReady()) {
    const out = await ask(shelf.answeringProgram(), ["--version"], 15_000).catch(() => ""), err = process.env.NEFAS_ENGINE ? "own" : out;
    if (/version|build/i.test(err) || err === "own" || (await starts())) good(`The engine starts (llama.cpp ${ANSWERING.version})`); else { const t = whyItFailed(out, null); no(t.what, t.next); }
  }
  for (const m of (await shelf.allModels()).filter((x) => shelf.isHere(x) || existsSync(`${shelf.fileOf(x)}.part`))) {
    if (!shelf.isHere(m)) { say(`  ..   ${m.name}: ${gb(statSync(`${shelf.fileOf(m)}.part`).size)} of ${gb(m.bytes)} is here. Press Continue in Models.`); continue; }
    if (deep && m.sha256) { if (await isRight(shelf.fileOf(m), m.sha256)) good(`${m.name}, every byte checked`); else no(`${m.name} is damaged.`, "Remove it in Models and download it again."); } else good(`${m.name}, ${gb(m.bytes)}`);
  }
  const r = await running();
  say(`  ok   ${r ? `Nefas is running at http://localhost:${r.port}` : "Nefas is not running right now"}`);
  say(bad ? `\n  ${bad === 1 ? "One thing needs" : `${bad} things need`} your help, see above.` : `\n  All good.${deep ? "" : dim('  "nefas doctor --deep" also checks every byte of your models.')}`);
  say();
  closeStore();
  return bad ? 1 : 0;

  async function starts(): Promise<boolean> { const { execFile } = await import("node:child_process"); return new Promise((ok) => execFile(shelf.answeringProgram(), ["--version"], { timeout: 15_000, windowsHide: true }, (e, _o, x) => ok(!e || /version/i.test(String(x))))); }
}
