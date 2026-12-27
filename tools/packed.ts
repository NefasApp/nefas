// Packs the packages as npm would, installs them in an empty folder with a new home, and uses them like a stranger.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), at = mkdtempSync(join(tmpdir(), "nefas-stranger-")), win = process.platform === "win32", began = Date.now();
const say = (t: string) => console.log(`${((Date.now() - began) / 1000).toFixed(1).padStart(6)} s  ${t}`);
const npm = (args: string[], cwd: string) => execFileSync(win ? "npm.cmd" : "npm", args, { cwd, shell: win, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, npm_config_cache: join(at, "cache"), npm_config_update_notifier: "false", npm_config_fund: "false", npm_config_audit: "false" } });
let running: ReturnType<typeof spawn> | null = null;
const must = (ok: unknown, what: string) => { if (!ok) throw new Error(`NOT RIGHT: ${what}`); say(what); };
try {
  const balls: string[] = [];
  for (const p of ["app", "packages/sdk", "packages/mcp"]) {
    const [o] = JSON.parse(npm(["pack", "--json", "--ignore-scripts", "--pack-destination", at], join(root, p))) as { filename: string; size: number; files: { path: string }[] }[];
    const names = o.files.map((f) => f.path);
    must(["LICENSE", "README.md", "package.json"].every((n) => names.includes(n)) && !names.some((n) => /\.(ts|tsx|map|env)$/.test(n) && !n.endsWith(".d.ts")), `${o.filename}, ${(o.size / 1e6).toFixed(2)} MB, ${names.length} files`);
    balls.push(join(at, o.filename));
  }
  const work = join(at, "empty"); mkdirSync(work); writeFileSync(join(work, "package.json"), '{"type":"module"}');
  npm(["install", "--ignore-scripts", "--offline", ...balls], work);
  must(readdirSync(join(work, "node_modules")).filter((x) => !x.startsWith(".")).sort().join() === "nefas,nefas-mcp,nefas-sdk", "installed without scripts and without the internet, and nothing else came along");
  const env = { ...process.env, NEFAS_HOME: join(at, "home"), NEFAS_NO_OPEN: "1", NEFAS_GRAPHICS: "off", NO_COLOR: "1", NEFAS_PORT: process.env.NEFAS_PORT ?? "3597" };
  const bin = join(work, "node_modules", "nefas", "dist", "nefas.js"), run = (...a: string[]) => execFileSync(process.execPath, [bin, ...a], { cwd: work, env, encoding: "utf8" });
  if (!win) must(statSync(join(work, "node_modules/.bin/nefas")).mode & 0o100, "the command can be run");
  must(run("--version").trim() === JSON.parse(readFileSync(join(root, "app/package.json"), "utf8")).version, "it says its version");
  const p = spawn(process.execPath, [bin], { cwd: work, env, stdio: ["ignore", "pipe", "inherit"] });
  running = p;
  const link = await new Promise<string>((ok) => { let t = ""; p.stdout.on("data", (d) => { t += d; const m = /http:\/\/localhost:\d+\/#in=\S+/.exec(t); if (m) ok(m[0]); }); });
  say("it runs and shows its address");
  const home = new URL(link).origin, page = await (await fetch(home)).text();
  must(page.includes("<title>") && page.includes("main.js"), "the window is there");
  for (const [, f] of page.matchAll(/(?:src|href)="\/?([^"#:]+)"/g)) must((await fetch(`${home}/${f}`)).status === 200, `  ${f}`);
  const { token } = await (await fetch(`${home}/door/enter`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: link.split("#in=")[1] }) })).json() as { token: string };
  const house = await (await fetch(`${home}/door/house`, { headers: { authorization: `Bearer ${token}` } })).json() as { machine?: { memoryGB: number } };
  must(house.machine?.memoryGB, `it looked at this computer: ${house.machine?.memoryGB} GB of memory`);
  writeFileSync(join(work, "sdk.mjs"), 'import { Nefas } from "nefas-sdk"; const n = new Nefas(); console.log(JSON.stringify(await n.models())); try { await n.ask("Hello") } catch (e) { console.log(e.code, e.message) }');
  const s = execFileSync(process.execPath, ["sdk.mjs"], { cwd: work, env, encoding: "utf8" });
  must(/^\[\]\n\S+ \S+/.test(s), `the SDK finds it by itself: ${s.trim().split("\n")[1]}`);
  must(existsSync(join(work, "node_modules/nefas-sdk/dist/index.d.ts")), "the SDK brings its types");
  const gone = new Promise((ok) => p.on("exit", ok)); run("stop"); await gone;
  must(!existsSync(join(at, "home", "running.json")), "it stopped");
  run("remove", "--yes"); must(!existsSync(join(at, "home")), "it removed everything");
} finally { running?.kill("SIGKILL"); rmSync(at, { recursive: true, force: true, maxRetries: 5 }); }
