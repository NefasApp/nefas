// nefas.app: what the server hands out, in every setting. Needs the built site: npm run build:web
import { repo } from "./kit.ts";
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { WebSocket } from "ws";
import { createRelay } from "../relay/src/relay.ts";
import { createSite, type SiteOptions } from "../web/src/server.ts";
import { due, readUpdates, settle } from "../web/src/pages.ts";

const dir = join(repo, "web/dist/site"), skip = existsSync(join(dir, "index.html")) ? false : "build the site first: npm run build:web";
const MINT = "So11111111111111111111111111111111111111112", ends: (() => Promise<void>)[] = [];
after(async () => { for (const f of ends) await f(); });
const noNpm = (async () => new Response("{}", { status: 404 })) as unknown as typeof fetch;
async function open(o: Partial<SiteOptions> = {}) { const s = createSite({ dir, fetch: noNpm, ...o }); await new Promise<void>((ok) => s.server.listen(0, "127.0.0.1", ok)); ends.push(s.close); return { s, at: `http://127.0.0.1:${(s.server.address() as AddressInfo).port}` }; }
const page = async (at: string, p: string) => { const r = await fetch(at + p, { redirect: "manual" }); return { status: r.status, text: await r.text(), head: r.headers }; };
const words = (h: string) => h.replace(/<(script|style|svg)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

test("every page is there, small, and may run nothing from outside", { skip }, async () => {
  const { s, at } = await open();
  assert.ok(s.pages().length >= 20);
  for (const p of s.pages()) {
    const r = await page(at, p);
    assert.equal(r.status, p === "/404" ? 404 : 200, p);
    const csp = r.head.get("content-security-policy")!;
    assert.match(csp, /default-src 'none'; script-src 'self'; style-src 'self';/); assert.doesNotMatch(csp, /unsafe/);
    assert.doesNotMatch(r.text, /\sstyle="|<script>|\son[a-z]+="|\{\{|<!--when|<!--updates-->|<!--status-->/, p);
    assert.doesNotMatch(r.text, /(?:src|srcset|href)="http:|src="https:/, `${p} loads something from outside`);
    assert.equal(r.head.get("set-cookie"), null);
    if (!p.startsWith("/phone")) assert.equal((r.text.match(/<h1/g) ?? []).length, 1, `${p} has one heading`);
  }
  assert.equal((await page(at, "/nothing-here")).status, 404);
  for (const p of ["/../package.json", "/%2e%2e/%2e%2e/package.json", "/updates.json", "/photos", "/server.js"]) assert.equal((await page(at, p)).status, 404, p);
  assert.equal((await page(at, "/features/")).head.get("location"), "/features");
  assert.equal((await page(at, "/index.html")).head.get("location"), "/");
  assert.equal((await page(at, "//evil.test/")).head.get("location")?.startsWith("//") ?? false, false);
  assert.equal((await fetch(at + "/", { method: "POST", body: "x" })).status, 405);
});

test("the button for other sites can be loaded from anywhere, and only its own page may reach the visitor's Nefas", { skip }, async () => {
  const { s, at } = await open(), js = await page(at, "/connect.js");
  assert.equal(js.status, 200); assert.match(js.head.get("content-type")!, /javascript/); assert.equal(js.head.get("access-control-allow-origin"), "*"); assert.match(js.text, /nefas-button/); assert.match(js.text, /export\s*\{[^}]*\bconnect\b/);
  for (const p of s.pages()) { const r = await page(at, p), own = p === "/connect"; assert.equal(/localhost/.test(r.head.get("content-security-policy")!), own, p); assert.equal(r.head.get("cross-origin-opener-policy"), own ? "same-origin-allow-popups" : "same-origin", p); assert.equal(r.head.get("access-control-allow-origin"), null, p); }
});

test("all links and files a page names are there", { skip }, async () => {
  const { s, at } = await open(), seen = new Set<string>();
  for (const p of s.pages()) for (const [, a, set] of (await page(at, p)).text.matchAll(/(?:href|src|data-src)="(\/[^"#]*)|srcset="([^"]+)"/g)) for (const f of set ? set.split(", ").map((x) => x.split(" ")[0]) : [a]) seen.add(f);
  assert.ok(seen.size > 45);
  for (const f of seen) assert.equal((await page(at, f)).status, 200, f);
});

test("parts of a page that are linked to exist", { skip }, async () => {
  const { s, at } = await open(), text = new Map<string, string>();
  for (const p of s.pages()) text.set(p, (await page(at, p)).text);
  for (const [p, t] of text) for (const [, to, id] of t.matchAll(/href="(\/[^"#]*)?#([\w-]+)"/g)) assert.ok(text.get(to || p)?.includes(`id="${id}"`), `${p} links to ${to ?? ""}#${id}`);
});

test("the pages say only what is true in the setting of this moment", { skip }, async () => {
  const everyone = await open(), holders = await open({ relayOptions: { secret: "s", holder: { mint: MINT, amount: "25,000" } }, buy: "https://swap.test/x?a=1&b=2" });
  for (const p of ["/", "/your-phone", "/token", "/questions", "/terms", "/privacy", "/status"]) {
    const a = words((await page(everyone.at, p)).text), b = words((await page(holders.at, p)).text);
    assert.match(a, /open for everybody|Everybody|asks for a wallet right now|Not asked for right now/, p); assert.doesNotMatch(a, /25,000|at least/, p);
    assert.doesNotMatch(b, /open for everybody|Everybody|asks for a wallet right now|Not asked for right now/, p);
    if (p !== "/privacy") assert.match(b, /25,000/, p);
  }
  const t0 = (await page(everyone.at, "/token")).text, t1 = (await page(holders.at, "/token")).text;
  assert.match(t0, /There is no address yet/); assert.match(t0, /nothing to buy yet/); assert.doesNotMatch(t0, new RegExp(MINT));
  assert.ok(t1.includes(MINT)); assert.ok(t1.includes('href="https://swap.test/x?a=1&amp;b=2"')); assert.doesNotMatch(t1, /no address yet|nothing to buy/);
  const own = await open({ token: MINT }); assert.ok((await page(own.at, "/token")).text.includes(MINT), "an address can be shown while everybody may use the phone");
  assert.throws(() => settle("<!--when odd-->x<!--/when-->", { holder: null, token: null, buy: null }));
});

test("a relay somewhere else: pages follow its setting, requests and sockets go through, and an outage is said", { skip }, async () => {
  const relay = createRelay({ secret: "s", holder: { mint: MINT, amount: "7" }, fetch: noNpm, solana: ["http://x"], behindProxy: true });
  await new Promise<void>((ok) => relay.server.listen(0, "127.0.0.1", ok));
  let now = Date.now();
  const { at } = await open({ relay: `http://127.0.0.1:${(relay.server.address() as AddressInfo).port}/relay`, now: () => now, fetch: ((u: string, o?: RequestInit) => (String(u).startsWith("http://127") ? fetch(u, o) : noNpm(u))) as typeof fetch });
  assert.match(words((await page(at, "/status")).text), /at least 7 \$NEFAS/);
  assert.deepEqual((await (await fetch(`${at}/relay/about`)).json()).holder.amount, "7");
  assert.equal((await fetch(`${at}/relay/words`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status, 400);
  const ws = new WebSocket(`${at.replace("http", "ws")}/relay?room=${"0".repeat(32)}&as=phone`);
  assert.ok(await new Promise<boolean>((ok) => { ws.on("open", () => ok(true)); ws.on("message", () => ok(true)); ws.on("close", () => ok(true)); ws.on("unexpected-response", (_q, r) => ok(r.statusCode! < 500)); ws.on("error", () => ok(false)); }), "the socket reached the relay");
  ws.terminate();
  await relay.close(); now += 60_000;
  assert.match(words((await page(at, "/status")).text), /does not answer right now/);
  assert.equal((await page(at, "/relay/about")).status, 502);
  assert.equal((await page(at, "/")).status, 200, "the site itself stays up");
});

test("updates appear when their time has come", { skip }, async () => {
  const l = readUpdates(readFileSync(join(dir, "updates.json"), "utf8")), first = Date.parse(l.at(-1)!.at);
  let now = first - 1000; const { at } = await open({ now: () => now });
  assert.ok(!(await page(at, "/updates")).text.includes(`id="${l.at(-1)!.id}"`)); assert.ok(!(await page(at, "/updates.xml")).text.includes("<item>"));
  now = first + 1000;
  assert.ok((await page(at, "/updates")).text.includes(`id="${l.at(-1)!.id}"`)); assert.ok((await page(at, "/updates.xml")).text.includes("<item>"));
  const u = (id: string, t: string) => ({ id, at: t, title: "T", text: ["x"] });
  assert.deepEqual(due([u("one", "2027-01-01T10:00Z"), u("two", "2027-01-02T10:00Z"), u("three", "2027-01-03T10:00Z")], Date.parse("2027-01-02T10:00Z")).map((x) => x.id), ["two", "one"]);
  for (const bad of [{ ...u("a b", "2027-01-01T10:00Z") }, u("one", "tomorrow"), u("one", "2027-13-01T10:00Z"), { ...u("one", "2027-01-01T10:00Z"), text: [] }, { ...u("one", "2027-01-01T10:00Z"), link: { to: "javascript:1", says: "x" } }]) assert.throws(() => readUpdates(JSON.stringify([bad])));
  assert.throws(() => readUpdates(JSON.stringify([u("one", "2027-01-01T10:00Z"), u("one", "2027-01-01T10:00Z")])));
});

test("every sample on the site also stands in the docs, where a test runs it", { skip }, () => {
  const flat = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ").trim(), docs = flat(["code", "connect"].map((d) => readFileSync(join(repo, `docs/${d}.md`), "utf8")).join("\n"));
  let n = 0;
  for (const f of readdirSync(join(repo, "web/pages"))) for (const [, c] of readFileSync(join(repo, "web/pages", f), "utf8").matchAll(/<pre[^>]*data-code="\w+"[^>]*>([\s\S]*?)<\/pre>/g)) { n++; assert.ok(docs.includes(flat(c)), `${f}: ${c.slice(0, 80)}`); }
  assert.ok(n >= 7);
});
