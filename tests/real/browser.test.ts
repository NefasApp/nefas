/// <reference lib="dom" />
// Attacks from inside a real browser: another website in the next tab, and answers, files and characters that try to run
// something in the window. Needs Chrome or Chromium: NEFAS_CHROME=/path/to/chrome node tests/run.ts real browser
import { folder, pretendModel, repo, script } from "../kit.ts";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { openHouse, type House } from "../../app/src/door/server.ts";
import { newCode, readToken } from "../../app/src/door/rules.ts";
import { addFromDisk } from "../../app/src/parts/shelf.ts";
import { setPref } from "../../app/src/base/prefs.ts";
import { rows } from "../../app/src/base/store.ts";
import { closeReader } from "../../app/src/rooms/files/desk.ts";
import { addShelf, readShelf } from "../../app/src/rooms/files/shelves.ts";

const chrome = process.env.NEFAS_CHROME, skip = !chrome || !existsSync(chrome) ? "set NEFAS_CHROME" : !existsSync(join(repo, "app/dist/ui/main.js")) ? "build first" : false;
let h: House, b: Browser, evil: Server, evilAt = 0, page: Page; const visits: string[] = [], went: string[] = [];

before(async () => {
  if (skip) return;
  setPref("model", (await addFromDisk(pretendModel())).id); setPref("firstRunDone", true);
  h = await openHouse(); await readToken();
  evil = createServer((q, r) => { visits.push(q.url!); r.writeHead(200, { "content-type": "text/html" }); r.end("<!doctype html><title>Nice recipes</title><body>Hello"); });
  await new Promise<void>((ok) => evil.listen(0, "127.0.0.1", ok)); evilAt = (evil.address() as { port: number }).port;
  b = await chromium.launch({ executablePath: chrome, headless: true, args: ["--disable-gpu", "--use-mock-keychain"] });
  const c = await b.newContext(); page = await c.newPage();
  page.on("request", (r) => { const u = new URL(r.url()); if (!["data:", "blob:"].includes(u.protocol) && u.port !== String(h.port)) went.push(r.url()); });
  await page.goto(`${h.address}/#in=${newCode()}`); await page.waitForSelector(".composer textarea");
});
after(async () => { if (skip) return; await b.close(); evil.close(); await h.stop(); closeReader(); });
const count = () => rows<{ n: number }>("SELECT (SELECT count(*) FROM chats)+(SELECT count(*) FROM shelves)+(SELECT count(*) FROM tasks) AS n")[0].n;

for (const host of ["localhost", "127.0.0.1", "evil.localhost"]) test(`a website at ${host} in the next tab gets nothing and changes nothing`, { skip }, async () => {
  const tab = await page.context().newPage(), n = count(), at = h.address;
  await tab.goto(`http://${host}:${evilAt}/`);
  const got = await tab.evaluate(async (at) => {
    const out: Record<string, string> = {}, tried = async (name: string, f: () => Promise<unknown>) => { try { out[name] = String(await f()).slice(0, 60); } catch (e) { out[name] = "blocked"; } };
    const no = { mode: "no-cors" as const, credentials: "include" as const };
    for (const p of ["/door/house", "/v1/models", "/", "/main.js", "/hand/state"]) { await tried(`read ${p}`, async () => (await fetch(at + p)).text()); await tried(`blind ${p}`, async () => { const r = await fetch(at + p, no); return r.type === "opaque" ? "blocked" : r.text(); }); }
    await tried("post", async () => (await fetch(`${at}/v1/ask`, { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer n_x" }, body: '{"question":"x"}' })).text());
    await tried("post blind", async () => { await fetch(`${at}/door/chats`, { ...no, method: "POST", body: "{}" }); return "blocked"; });
    await tried("socket", () => new Promise((ok, bad) => { const s = new WebSocket(at.replace("http", "ws") + "/door/events"); s.onopen = () => ok("open"); s.onerror = () => bad(); }));
    await tried("script", () => new Promise((ok, bad) => { const s = document.createElement("script"); s.src = `${at}/early.js`; s.onload = () => ok("loaded"); s.onerror = () => bad(); document.body.append(s); }));
    await tried("frame", () => new Promise((ok) => { const f = document.createElement("iframe"); f.src = at; f.onload = () => { try { ok(f.contentDocument?.body?.innerHTML ? "readable" : "blocked"); } catch { ok("blocked"); } }; document.body.append(f); }));
    await tried("form", () => new Promise((ok) => { const f = document.createElement("form"); f.method = "POST"; f.action = `${at}/door/chats`; f.enctype = "text/plain"; const i = document.createElement("iframe"); i.name = "x"; i.onload = () => ok("blocked"); document.body.append(i, f); f.target = "x"; f.submit(); }));
    return out;
  }, at);
  for (const [k, v] of Object.entries(got)) assert.equal(v, "blocked", k);
  const [pop] = await Promise.all([tab.context().waitForEvent("page"), tab.evaluate((a) => { (window as unknown as { w: Window | null }).w = window.open(a); }, at)]);
  await pop.waitForLoadState();
  assert.equal(await tab.evaluate(() => { try { return String((window as unknown as { w: Window }).w.document.body.innerHTML).slice(0, 40); } catch { return "blocked"; } }), "blocked");
  await pop.close(); await tab.close();
  assert.equal(count(), n);
});

test("an answer cannot run a script, load a picture from outside or hide where a link goes", { skip }, async () => {
  const at = `http://127.0.0.1:${evilAt}`;
  script([{ when: "show", say: `Look <img src=x onerror="window.bad=1"><script>window.bad=2</script> ![logo](${at}/picture?secret=chat) [press](javascript:window.bad=3) [bank](${at}/link) <iframe src="${at}/frame"></iframe> \n\n\`\`\`html\n<svg onload="window.bad=4">\n\`\`\`\n\nMaths $\\href{javascript:window.bad=5}{x}$ $\\includegraphics{${at}/tex}$ done` }]);
  await page.fill(".composer textarea", "show me"); await page.keyboard.press("Enter"); await page.waitForFunction(() => document.body.innerText.includes("done"));
  for (const a of await page.locator(".room a[href]").all()) { const to = (await a.getAttribute("href"))!; assert.doesNotMatch(to, /^(javascript|data|vbscript):/i); }
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => (window as unknown as { bad?: number }).bad), undefined);
  assert.deepEqual(went, []); assert.ok(!visits.some((v) => /picture|frame|tex/.test(v)), visits.join());
});

test("a folder and a file with hostile names are shown as plain words", { skip: skip || (process.platform === "win32" ? "names like this cannot exist there" : false) }, async () => {
  const s = await addShelf(folder("<img src=x onerror=window.bad=6>", { "<b onmouseover=window.bad=7>.md": "# <script>window.bad=8</script>\n\nnotice three months" })); await readShelf(s.id);
  script([{ when: "notice", say: "Three months [1]." }]);
  await page.evaluate((x) => { location.hash = `#/files/${x}`; }, s.id); await page.waitForTimeout(600);
  await page.fill(".composer textarea", "How long is the notice?"); await page.keyboard.press("Enter"); await page.waitForSelector(".used .chip"); await page.click(".used .chip"); await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => (window as unknown as { bad?: number }).bad), undefined); assert.equal(await page.locator("b[onmouseover]").count(), 0); assert.deepEqual(went, []);
});

test("a second question in the same chat is heard once, by the window that asked it", { skip }, async () => {
  // it used to hang up on itself and listen again from the side, and Voice then took the talk for finished and stayed silent
  script([{ when: "again", say: "Yes, again." }]);
  await page.evaluate(() => { location.hash = "#/ask"; }); await page.waitForTimeout(400);
  const heard: string[] = [], note = (r: { url(): string }) => { if (/\/(ask|follow)$/.test(new URL(r.url()).pathname)) heard.push(new URL(r.url()).pathname.split("/").at(-1)!); };
  page.on("request", note);
  for (let i = 1; i <= 5; i++) {
    await page.fill(".composer textarea", `again ${i}`); await page.keyboard.press("Enter");
    await page.waitForFunction((n) => document.querySelectorAll(".thread article.it footer").length === n, i); await page.waitForTimeout(150);
  }
  page.off("request", note);
  assert.deepEqual(heard, Array(5).fill("ask"));
});

test("every room fits on a narrow screen", { skip }, async () => {
  const c = await b.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true }), p = await c.newPage();
  await p.goto(`${h.address}/#in=${newCode()}`); await p.waitForSelector(".composer textarea");
  for (const room of ["ask", "files", "voice", "pictures", "characters", "tasks", "phone", ...["models", "answers", "web", "sound", "data", "code", "about"].map((x) => `settings/${x}`)]) {
    await p.evaluate((r) => { location.hash = `#/${r}`; }, room); await p.waitForTimeout(250);
    assert.deepEqual(await p.evaluate(() => [innerWidth, document.documentElement.scrollWidth]), [360, 360], room);
    // cut off counts too: text, buttons and boxes end before the edge, unless they sit in a row or a code box that scrolls
    assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll<HTMLElement>(".room :is(p,h1,h2,b,button,input,textarea,code,small)")].filter((e) => { const r = e.getBoundingClientRect(); if (r.right <= innerWidth + 1 || !r.width) return false; for (let q = e.parentElement; q; q = q.parentElement) if (["auto", "scroll"].includes(getComputedStyle(q).overflowX) && q.scrollWidth > q.clientWidth) return false; return true; }).map((e) => `${e.tagName} ${e.textContent!.slice(0, 40)}`)), [], `${room} is cut off`);
  }
  await c.close();
});
