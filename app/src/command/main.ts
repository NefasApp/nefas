import { spawn } from "node:child_process";
import { rm, stat } from "node:fs/promises";
import { openSync } from "node:fs";
import { goOutJson } from "../base/outside.ts";
import { makePlaces, places } from "../base/places.ts";
import { openOutside } from "../base/run.ts";
import { closeStore } from "../base/store.ts";
import { plain } from "../base/trouble.ts";
import { VERSION } from "../version.ts";
import { askLine, bold, dim, say, wrong } from "./talk.ts";
import { hand, running } from "./running.ts";
import { newer, takeOver } from "./takeover.ts";

const HELP = `
  ${bold("nefas")}            start and open it in your browser
  ${bold("nefas start")}      start it in the background
  ${bold("nefas stop")}       stop it
  ${bold("nefas status")}     is it running, and where
  ${bold("nefas doctor")}     find out what is wrong
  ${bold("nefas token")}      the access token for your own code
  ${bold("nefas mcp")}        for programs that speak MCP
  ${bold("nefas update")}     get the newest version
  ${bold("nefas remove")}     delete everything Nefas has on this computer

  ${dim("--port 4800      listen at another address")}

  Docs: https://nefas.app/docs
`;

export async function main(args: string[]): Promise<number> {
  const word = args[0] ?? "";
  try {
    switch (word) {
      case "": return await open();
      case "start": return await background();
      case "stop": return await stop();
      case "status": { const r = await running(); say(r ? `\n  Nefas ${r.version} is running at http://localhost:${r.port}\n` : '\n  Nefas is not running. Type "npx nefas" to start it.\n'); return r ? 0 : 1; }
      case "doctor": return await (await import("./doctor.ts")).doctor(args.includes("--deep"));
      case "token": { const { newToken, readToken } = await import("../door/rules.ts"); say(args.includes("--new") ? await newToken() : await readToken()); closeStore(); return 0; }
      case "mcp": return await (await import("../mcp/main.ts")).mcp();
      case "update": return await update();
      case "remove": return await remove();
      case "version": case "--version": case "-v": say(VERSION); return 0;
      case "help": case "--help": case "-h": say(HELP); return 0;
      default: wrong(`There is no command called "${word.slice(0, 40)}".`, 'Type "nefas help" to see what there is.'); return 1;
    }
  } catch (e) { const p = plain(e); wrong(p.what, p.next); return 1; }
}

async function show(port: number, code: string): Promise<void> {
  const link = `http://localhost:${port}/#in=${code}`;
  openOutside(link);
  say(`\n  ${bold("Nefas")} is open in your browser.\n  ${dim("If no window came up, open this address (it works once):")}\n  ${link}\n`);
}

async function open(): Promise<number> {
  const old = await running(), over = old && newer(VERSION, old.version) > 0 ? await takeOver(old) : "stays";
  if (over === "stuck") return 1;
  if (old && over === "stays") { await show(old.port, (await hand<{ code: string }>(old, "POST", "/hand/code")).code); return 0; }
  const { openHouse } = await import("../door/server.ts"), { newCode } = await import("../door/rules.ts");
  const h = await openHouse();
  if (process.env.NEFAS_QUIET_START !== "1") { await show(h.port, newCode()); say(`  Leave this window open while you use it. ${dim("Ctrl+C stops Nefas.")}\n`); }
  let leaving = false;
  const leave = () => { if (leaving) process.exit(1); leaving = true; void h.stop(); };
  for (const s of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(s, leave);
  await h.gone;
  const [{ inLine, rest }, { stopFinder }, { stopVoice }, { closeReader }, { endAll }] = await Promise.all([import("../brain/runner.ts"), import("../brain/meaning.ts"), import("../rooms/voice/voice.ts"), import("../rooms/files/desk.ts"), import("../base/run.ts")]);
  // an answer that is being written is cut off, so that Ctrl+C is quick. What the model has read is put on disk first
  await Promise.race([Promise.all([inLine(rest), stopFinder(), stopVoice()]), new Promise((ok) => setTimeout(ok, 5000))]);
  closeReader(); await endAll(); closeStore();
  if (process.env.NEFAS_QUIET_START !== "1") say("\n  Nefas has stopped.\n");
  process.exit(0);
}

async function background(): Promise<number> {
  const old = await running(), over = old && newer(VERSION, old.version) > 0 ? await takeOver(old) : "stays";
  if (over === "stuck") return 1;
  if (!old || over === "gone") {
    makePlaces();
    const log = openSync(places.log, "a", 0o600);
    const p = spawn(process.execPath, [...process.execArgv, process.argv[1]], { detached: true, stdio: ["ignore", log, log], windowsHide: true, env: { ...process.env, NEFAS_QUIET_START: "1" } });
    p.unref();
    let gone = false;
    p.on("exit", () => { gone = true; });
    for (let i = 0; i < 100 && !gone; i++) { if (await running()) break; await new Promise((ok) => setTimeout(ok, 150)); }
  }
  const r = await running();
  if (!r) { wrong("Nefas did not start.", 'Type "nefas doctor" to see why.'); return 1; }
  await show(r.port, (await hand<{ code: string }>(r, "POST", "/hand/code")).code);
  say(`  It keeps running when you close this window. ${dim('"nefas stop" stops it.')}\n`);
  return 0;
}

async function stop(): Promise<number> {
  const r = await running();
  if (!r) { say("\n  Nefas is not running.\n"); return 0; }
  await hand(r, "POST", "/hand/stop");
  for (let i = 0; i < 80 && (await stat(places.running).catch(() => null)); i++) await new Promise((ok) => setTimeout(ok, 100));
  say("\n  Nefas has stopped.\n");
  return 0;
}

async function update(): Promise<number> {
  const d = await goOutJson<{ version: string }>("https://registry.npmjs.org/nefas/latest", { why: "look-up", what: "the newest version number of Nefas" });
  if (!/^\d+\.\d+\.\d+$/.test(d.version)) { wrong("The version list could not be read.", "Try again later."); return 1; }
  closeStore();
  if (newer(d.version, VERSION) <= 0) { say(`\n  You have the newest version, ${VERSION}.\n`); return 0; }
  const viaNpx = /[\\/]_npx[\\/]/.test(process.argv[1] ?? "");
  if (viaNpx) { say(`\n  Version ${d.version} is out, you have ${VERSION}. Get it with:\n\n  ${bold("npx nefas@latest")}\n`); return 0; }
  say(`\n  Bringing version ${d.version}.\n`);
  const code = await new Promise<number>((ok) => { const p = spawn(process.platform === "win32" ? "npm.cmd" : "npm", ["install", "-g", `nefas@${d.version}`], { stdio: "inherit", shell: process.platform === "win32" }); p.on("exit", (c) => ok(c ?? 1)); p.on("error", () => ok(1)); });
  if (code) wrong("The update did not work.", `Type it yourself: npm install -g nefas@${d.version}`); else say("\n  Done. Start Nefas again to use it.\n");
  return code;
}

async function remove(): Promise<number> {
  if (!(await stat(places.home).catch(() => null))) { say("\n  There is nothing of Nefas on this computer.\n"); return 0; }
  say(`\n  This deletes your chats, characters, pictures, settings and every downloaded model in\n  ${bold(places.home)}\n  Your own folders and files stay as they are. It cannot be undone.\n`);
  const sure = process.argv.includes("--yes") || /^(y|yes)$/i.test(await askLine("Delete it all? Type yes:"));
  if (!sure) { say("\n  Nothing was deleted.\n"); return 1; }
  const r = await running();
  if (r) { await hand(r, "POST", "/hand/stop"); for (let i = 0; i < 80 && (await stat(places.running).catch(() => null)); i++) await new Promise((ok) => setTimeout(ok, 100)); }
  await (await import("../door/house.ts")).deleteEverything();
  if (!process.env.NEFAS_HOME) await rm(places.home, { recursive: true, force: true, maxRetries: 5 });
  say(`\n  Done.${/[\\/]_npx[\\/]/.test(process.argv[1] ?? "") ? "" : ' If you installed the command itself, "npm uninstall -g nefas" removes that too.'}\n`);
  return 0;
}
