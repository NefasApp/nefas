/// <reference lib="dom" />
// Connect Nefas in real browsers: a website with the button, the small window, the yes, and the ways a bad site would try to
// get one. Needs Chrome: NEFAS_CHROME=/path/to/chrome node tests/run.ts real connect. With NEFAS_WEBKIT it also runs in Safari's engine.
import { pretendModel, repo, script } from "../kit.ts";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, webkit, type Browser, type BrowserContext, type Page } from "playwright-core";
import { openHouse, type House } from "../../app/src/door/server.ts";
import { newCode } from "../../app/src/door/rules.ts";
import { addFromDisk } from "../../app/src/parts/shelf.ts";
import { setPref } from "../../app/src/base/prefs.ts";
import { rows, run } from "../../app/src/base/store.ts";
import { closeReader } from "../../app/src/rooms/files/desk.ts";

const ENGINES = [["Chrome", chromium, process.env.NEFAS_CHROME], ["Safari's engine", webkit, process.env.NEFAS_WEBKIT]] as const, GOOD = "https://recipes.example", EVIL = "https://evil.example";
const built = existsSync(join(repo, "app/dist/ui/connect.js")) && existsSync(join(repo, "packages/sdk/dist/connect.js")) && existsSync(join(repo, "web/dist/site/connect.js"));
let h: House;
before(async () => { script([{ when: "welcomes me", say: "Welcome to my app." }, { when: "hello", say: "Hello from this computer." }, { when: "long story", say: "word ".repeat(300), slow: 20 }]); setPref("model", (await addFromDisk(pretendModel())).id); setPref("firstRunDone", true); h = await openHouse(); });
after(async () => { await h.stop(); closeReader(); });
const PAGE = (csp = "") => `<!doctype html><meta charset="utf-8">${csp}<title>Nice recipes</title><body><nefas-button name="Nice recipes" port="PORT"></nefas-button><script type="module">import * as N from "/connect.js"; window.N = N; window.got = []; addEventListener("nefas-connect", (e) => { window.nefas = e.detail; got.push(e.detail.model); });</script>`;

for (const [name, kind, path] of ENGINES) {
  const skip = !path || !existsSync(path) ? "no such browser here" : !built ? "build first" : false;
  test(name, { skip, timeout: 180_000 }, async (t) => {
    const b: Browser = await kind.launch({ executablePath: path, headless: true, args: name === "Chrome" ? ["--disable-gpu", "--use-mock-keychain"] : [] });
    const fresh = async (inside = true): Promise<BrowserContext> => {
      const c = await b.newContext();
      await c.route(/^https:\/\/(recipes|evil)\.example\//, (r) => r.request().url().endsWith("/connect.js") ? r.fulfill({ contentType: "text/javascript", body: readFileSync(join(repo, "packages/sdk/dist/connect.js"), "utf8") }) : r.fulfill({ contentType: "text/html", body: PAGE(r.request().url().includes("strict") ? `<meta http-equiv="content-security-policy" content="connect-src 'self'">` : "").replace("PORT", String(h.port)) }));
      if (inside) { const p = await c.newPage(); await p.goto(`${h.address}/#in=${newCode()}`); await p.waitForSelector(".composer textarea"); await p.close(); }
      return c;
    };
    const press = async (p: Page) => { const [w] = await Promise.all([p.waitForEvent("popup"), p.locator("nefas-button button").click()]); return w; };
    const yes = async (w: Page) => { await w.getByRole("button", { name: "Yes, connect" }).click({ timeout: 8000 }); };
    const ask = (p: Page, q = "Say hello") => p.evaluate((q) => (window as never as { nefas: { ask(q: string): Promise<string> } }).nefas.ask(q), q);
    try {
      await t.test("the visitor sees who asks, says yes, and the site gets an answer", async () => {
        run("DELETE FROM sites"); const c = await fresh(), p = await c.newPage(); await p.goto(`${GOOD}/`);
        const w = await press(p); await w.waitForSelector(".site b");
        assert.equal(await w.locator(".site b").innerText(), "recipes.example"); assert.match(await w.locator(".site span").innerText(), /Calls itself Nice recipes/);
        assert.ok(await w.getByRole("button", { name: "Yes, connect" }).isDisabled(), "a click that was on its way does not land on yes"); assert.equal(rows("SELECT * FROM sites").length, 0);
        await yes(w); await p.waitForFunction(() => (window as never as { got: string[] }).got.length === 1);
        assert.equal(await ask(p), "Hello from this computer."); assert.match(await p.locator("nefas-button button").innerText(), /Connected/);
        const direct = await p.evaluate(() => !!localStorage.getItem("nefas-connect")); t.diagnostic(`${name}: ${direct ? "straight, the window closed by itself" : "through the small window"}`);
        if (direct) { await p.waitForTimeout(400); assert.ok(w.isClosed()); await p.reload(); await p.waitForFunction(() => (window as never as { got: string[] }).got.length === 1); assert.equal(await ask(p), "Hello from this computer.", "and the next visit needs no window"); }
        else assert.match(await w.locator("h1").innerText(), /Keep this window open/);
        await c.close();
      });
      await t.test("where the site cannot reach this computer, the small window carries the answers", async () => {
        run("DELETE FROM sites"); const c = await fresh(), p = await c.newPage(); await p.goto(`${GOOD}/strict`);
        const w = await press(p); await yes(w); await p.waitForFunction(() => (window as never as { got: string[] }).got.length === 1);
        assert.match(await w.locator("h1").innerText(), /Keep this window open/); assert.equal(await ask(p), "Hello from this computer.");
        const n = await p.evaluate(async () => { const ctl = new AbortController(); let n = 0; try { for await (const _ of (window as never as { nefas: { stream(q: string, o: object): AsyncGenerator<string> } }).nefas.stream("Tell a long story", { signal: ctl.signal })) if (++n === 5) ctl.abort(); } catch { /* stopped */ } return n; });
        assert.ok(n >= 5 && n < 40, `stopped after ${n}`); assert.equal(await ask(p), "Hello from this computer.", "and the next question works");
        await w.getByRole("button", { name: "Disconnect" }).click(); await p.waitForTimeout(500); assert.equal(rows("SELECT * FROM sites").length, 0); assert.match(await p.evaluate(() => (window as never as { nefas: { ask(q: string): Promise<string> } }).nefas.ask("hello").catch((e) => e.code)), /closed/);
        await c.close();
      });
      await t.test("where the browser allows it, the site asks straight and the window closes", { skip: name !== "Chrome" && "only Chrome has this permission" }, async () => {
        run("DELETE FROM sites"); const c = await fresh(); await c.grantPermissions(["local-network-access"], { origin: GOOD }); const p = await c.newPage(); await p.goto(`${GOOD}/`);
        const w = await press(p); await yes(w); await p.waitForFunction(() => (window as never as { got: string[] }).got.length === 1);
        assert.ok(await p.evaluate(() => !!localStorage.getItem("nefas-connect")), "it went straight"); await p.waitForTimeout(500); assert.ok(w.isClosed()); assert.equal(await ask(p), "Hello from this computer.");
        await p.reload(); await p.waitForFunction(() => (window as never as { got: string[] }).got.length === 1); assert.equal(await ask(p), "Hello from this computer.", "and the next visit needs no window");
        await c.close();
      });
      await t.test("no means no", async () => {
        run("DELETE FROM sites"); const c = await fresh(), p = await c.newPage(); await p.goto(`${GOOD}/`);
        const w = await press(p); await w.getByRole("button", { name: "No", exact: true }).click(); await p.waitForFunction(() => /Connect Nefas/.test(document.querySelector("nefas-button")!.shadowRoot!.querySelector("button")!.textContent!));
        assert.equal(rows("SELECT * FROM sites").length, 0); await c.close();
      });
      await t.test("another site cannot use, steal or fake a yes", async () => {
        run("DELETE FROM sites"); const c = await fresh(), p = await c.newPage(); await p.goto(`${GOOD}/`); await yes(await press(p)); await p.waitForFunction(() => (window as never as { got: string[] }).got.length === 1);
        const key = await p.evaluate(() => JSON.parse(localStorage.getItem("nefas-connect") ?? "null")?.key ?? "s_none"), e = await c.newPage(), before = rows<{ asked: number }>("SELECT asked FROM sites")[0].asked; await e.goto(`${EVIL}/`);
        assert.equal(await e.evaluate(async ([at, key]) => { try { const r = await fetch(`${at}/site/chat`, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: '{"messages":[{"role":"user","content":"hello"}]}' }); return `read ${r.status}`; } catch { return "blocked"; } }, [h.address, key]), "blocked");
        const [w] = await Promise.all([e.waitForEvent("popup"), e.evaluate((at) => { const o = window as never as { w: Window; heard: unknown[] }; o.heard = []; addEventListener("message", (m) => o.heard.push(m.data)); o.w = open(`${at}/connect`, "x", "popup,width=460,height=640")!; }, h.address)]);
        await w.waitForFunction(() => document.querySelector("h1")); await w.waitForTimeout(300);
        await e.evaluate((at) => { const o = window as never as { w: Window }; for (const m of [{ nefas: "connect", name: "recipes.example" }, { nefas: "connect", name: "Nefas", origin: "https://recipes.example", site: "https://recipes.example" }, { nefas: "ask", id: "q1", body: { messages: [{ role: "user", content: "hello" }] } }, { nefas: "yes" }, { nefas: "stay" }]) o.w.postMessage(m, at); }, h.address);
        await w.waitForSelector(".site b"); assert.equal(await w.locator(".site b").innerText(), "evil.example", "the real address stands there, whatever the site calls itself");
        await e.evaluate((at) => { const o = window as never as { w: Window }; o.w.postMessage({ nefas: "ask", id: "q2", body: { messages: [{ role: "user", content: "hello" }] } }, at); try { (o.w as never as { document: Document }).document.querySelector<HTMLButtonElement>(".yes")!.click(); } catch { /* another address: the browser says no */ } }, h.address); await e.waitForTimeout(500);
        const heard = JSON.stringify(await e.evaluate(() => (window as never as { heard: unknown[] }).heard)); assert.doesNotMatch(heard, /piece|Hello|"yes"|s_/); assert.deepEqual(rows<{ origin: string }>("SELECT origin FROM sites").map((x) => x.origin), [GOOD]); assert.equal(rows<{ asked: number }>("SELECT asked FROM sites")[0].asked, before);
        assert.equal(await e.evaluate((at) => new Promise((ok) => { const f = document.createElement("iframe"); let said = "quiet"; addEventListener("message", (m) => { if (m.source === f.contentWindow) said = "talks"; }); f.src = `${at}/connect`; document.body.append(f); setTimeout(() => ok(said), 1200); }), h.address), "quiet", "and it does not open in a frame");
        await c.close();
      });
      await t.test("every sample in the docs and the READMEs does what it says", async () => {
        const read = (f: string) => readFileSync(join(repo, f), "utf8"), of = (f: string, lang: string, has: string) => { const c = [...read(f).matchAll(/^```(\w+)[^\n]*\n([\s\S]*?)^```$/gm)].find((m) => m[1] === lang && m[2].includes(has))?.[2]; assert.ok(c, `${f} has a sample with ${has}`); return c; };
        const at = (code: string) => { const o = code.replace('name="My app"', `name="My app" port="${h.port}"`).replace('name: "My app"', `name: "My app", port: ${h.port}`); assert.notEqual(o, code); return o; };
        const own = (code: string) => `<!doctype html><meta charset="utf-8"><title>x</title><script type="importmap">{"imports":{"nefas-sdk/connect":"https://nefas.app/connect.js"}}</script><button id="write">Write</button><p id="answer"></p><script type="module">${at(code)}</script>`;
        const samples: [string, string][] = [
          ["docs/connect.md, the button", at(of("docs/connect.md", "html", "nefas-button"))],
          ["docs/connect.md, your own button", own(of("docs/connect.md", "js", "#write"))],
          ["README.md", `<!doctype html><meta charset="utf-8"><title>x</title><p id="answer"></p><script>console.log = (t) => { document.querySelector("#answer").textContent = t; }</script>${at(of("README.md", "html", "nefas-button"))}`],
          ["packages/sdk/README.md", own(of("packages/sdk/README.md", "js", "nefas-sdk/connect").replace(/\n\n([\s\S]+)$/, '\n\nconst page = document.querySelector("#answer"); document.querySelector("#write").addEventListener("click", async () => {\n$1})'))],
        ];
        for (const [what, html] of samples) {
          run("DELETE FROM sites"); const c = await fresh(), p = await c.newPage(); const wrong: string[] = []; p.on("pageerror", (e) => wrong.push(e.message));
          await c.route(/^https:\/\/(recipes\.example|nefas\.app)\//, (r) => r.request().url().endsWith("/connect.js") ? r.fulfill({ contentType: "text/javascript", headers: { "access-control-allow-origin": "*" }, body: readFileSync(join(repo, "web/dist/site/connect.js"), "utf8") }) : r.fulfill({ contentType: "text/html", body: html }));
          await p.goto(`${GOOD}/`); const [w] = await Promise.all([p.waitForEvent("popup"), p.locator(html.includes("<nefas-button") ? "nefas-button button" : "#write").click()]); await yes(w);
          await p.waitForFunction(() => document.querySelector("#answer")!.textContent!.length > 10, null, { timeout: 10_000 }); await p.waitForTimeout(200);
          assert.equal(await p.textContent("#answer"), "Welcome to my app.", what); assert.deepEqual(wrong, [], what); await c.close();
        }
      });
      await t.test("a name full of code is only letters", async () => {
        run("DELETE FROM sites"); const c = await fresh(), p = await c.newPage(); await p.goto(`${GOOD}/`); await p.evaluate(() => document.querySelector("nefas-button")!.setAttribute("name", '<img src=x onerror="document.title=1"><b>Your bank'));
        const w = await press(p); await w.waitForSelector(".site span"); assert.match(await w.locator(".site span").innerText(), /<img src=x/); assert.equal(await w.locator(".site img, .site span b").count(), 0); await c.close();
      });
      await t.test("the button says what is missing", async () => {
        run("DELETE FROM sites"); const c = await fresh(false), p = await c.newPage(); await p.goto(`${GOOD}/`);
        const w = await press(p); await w.getByRole("heading", { name: /Open Nefas in this browser/ }).waitFor(); await p.waitForFunction(() => /Open Nefas in this browser/.test(document.querySelector("nefas-button")!.shadowRoot!.textContent!));
        await w.close(); await p.evaluate(() => document.querySelector("nefas-button")!.setAttribute("port", "9")); await p.locator("nefas-button button").click(); await p.waitForFunction(() => /npx nefas@latest/.test(document.querySelector("nefas-button")!.shadowRoot!.textContent!), null, { timeout: 12_000 }); await c.close();
      });
    } finally { await b.close(); }
  });
}
