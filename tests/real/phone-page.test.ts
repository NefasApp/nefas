/// <reference lib="dom" />
// The whole way of the phone in real browsers: the site with its relay, a Nefas at home with its window open, and a phone.
// NEFAS_CHROME=/path/to/chrome [NEFAS_WEBKIT=/path/to/webkit] node tests/run.ts real phone-page
import { pretendModel, repo, script } from "../kit.ts";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { ed25519 } from "@noble/curves/ed25519.js";
import { chromium, webkit, type Browser, type BrowserContext, type Page } from "playwright-core";
import { toBase58 } from "../../relay/src/base58.ts";
import { createSite } from "../../web/src/server.ts";
import { openHouse, type House } from "../../app/src/door/server.ts";
import { newCode } from "../../app/src/door/rules.ts";
import { addFromDisk } from "../../app/src/parts/shelf.ts";
import { setPref } from "../../app/src/base/prefs.ts";
import * as host from "../../app/src/phone/host.ts";

const chrome = process.env.NEFAS_CHROME, safari = process.env.NEFAS_WEBKIT, dir = join(repo, "web/dist/site");
const skip = !chrome || !existsSync(chrome) ? "set NEFAS_CHROME" : !existsSync(join(dir, "phone.html")) || !existsSync(join(repo, "app/dist/ui/main.js")) ? "build first" : false;
const MINT = "So11111111111111111111111111111111111111112"; let held = 0n;
const world = (async (u: string) => (String(u).includes("npmjs") ? new Response("{}", { status: 404 }) : { ok: true, json: async () => ({ result: { value: held ? [{ account: { data: { parsed: { info: { tokenAmount: { amount: String(held), decimals: 6 } } } } } }] : [] } }) })) as unknown as typeof fetch;
const everyone = createSite({ dir, fetch: world, relayOptions: { secret: "s", fetch: world } }), holders = createSite({ dir, fetch: world, relayOptions: { secret: "s", fetch: world, solana: ["http://x"], holder: { mint: MINT, amount: "1000" } } });
let h: House, b: Browser, w: Browser | null = null, home: Page, at = "", atHolders = "";
const IPHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1" };
const shot = async (p: Page, n: string) => { if (process.env.NEFAS_SHOTS) { await p.waitForTimeout(500); await p.screenshot({ path: join(process.env.NEFAS_SHOTS, `${n}.png`) }); } };
const wrong: string[] = [], watch = (p: Page) => { p.on("pageerror", (e) => wrong.push(e.message)); p.on("console", (m) => { if (m.type() === "error" && !/WebSocket|status of 40/.test(m.text()) && !(process.env.NEFAS_SHOTS && /stylesheet/.test(m.text()))) wrong.push(m.text()); }); return p; };

before(async () => {
  if (skip) return;
  for (const s of [everyone, holders]) await new Promise<void>((ok) => s.server.listen(0, "127.0.0.1", ok));
  at = `http://localhost:${(everyone.server.address() as AddressInfo).port}`; atHolders = `http://localhost:${(holders.server.address() as AddressInfo).port}`;
  setPref("model", (await addFromDisk(pretendModel())).id); setPref("firstRunDone", true); setPref("relay", `${at.replace("http", "ws")}/relay`);
  h = await openHouse();
  b = await chromium.launch({ executablePath: chrome, args: ["--disable-gpu", "--use-mock-keychain"] });
  if (safari && existsSync(safari)) w = await webkit.launch({ executablePath: safari });
  home = watch(await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage());
  await home.goto(`${h.address}/#in=${newCode()}`); await home.waitForSelector(".composer textarea"); await home.goto(`${h.address}/#/phone`);
  script([{ when: ".", say: "Ask for a month to decide. Nobody who wants you says no to that." }]);
});
after(async () => { if (skip) return; await b.close(); await w?.close(); await h.stop(); await everyone.close(); await holders.close(); });

async function pairIn(c: BrowserContext, name: string): Promise<Page> {
  await home.getByRole("button", { name: /Show the code/ }).click(); await home.waitForSelector(".qr"); await shot(home, `${name}-code`);
  const link = host.phoneState().pairing!.link; assert.ok(link.startsWith(`${at}/phone#`));
  const p = watch(await c.newPage()); await p.goto(link);
  const number = (await p.locator(".number").textContent())!; assert.equal(await home.locator(".check .number").textContent(), number, "the same number on both");
  assert.doesNotMatch(p.url(), /#./, "the code is gone from the address"); await shot(home, `${name}-check-home`); await shot(p, `${name}-check-phone`);
  await home.getByRole("button", { name: "Yes, the same" }).click(); await p.waitForSelector(".composer textarea");
  return p;
}

for (const [name, browser] of [["chrome", () => b], ["safari", () => w]] as const) test(`${name}: scan, compare, ask, come back, be removed`, { skip }, async (t) => {
  if (!browser()) return t.skip("set NEFAS_WEBKIT");
  if (!host.phoneState().on) await home.getByRole("checkbox").or(home.getByRole("switch")).first().click({ force: true });
  const c = await browser()!.newContext(IPHONE), p = await pairIn(c, name);
  await p.fill(".composer textarea", "They want an answer about the job today. What do I say?"); await p.locator(".composer .go").click();
  await p.getByText("Nobody who wants you says no to that.").waitFor(); assert.match((await p.locator(".composer .who").textContent())!, /tiny/, "the phone knows which model answers"); await shot(p, `${name}-asked`);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing sticks out at the side");
  for (const room of ["Tasks", "Files", "Phone"]) assert.equal(await p.getByRole("navigation").getByRole("button", { name: room, exact: true }).count(), 0, `${room} is not on the phone`);
  for (let i = 0; i < 5; i++) { await p.reload(); await p.waitForSelector(".composer textarea", { timeout: 9000 }).catch(async (e) => { await shot(p, `${name}-stuck`); throw new Error(`${await p.locator("body").innerText()} ${await p.evaluate(() => JSON.stringify(localStorage))} ${wrong}`, { cause: e }); }); } assert.ok(host.phoneState().phones.some((x) => x.here), "back without a new code");
  // an app on the home screen has a memory of its own and brings the pairing in its address
  await p.getByRole("button", { name: "This phone" }).click(); await p.getByText("Put it on the home screen").click(); await shot(p, `${name}-home-screen`);
  const carried = p.url(); assert.match(carried, /#p=[\w-]+$/);
  const other = await browser()!.newContext(IPHONE), app = watch(await other.newPage()); await app.goto(carried); await app.waitForSelector(".composer textarea"); await other.close();
  await home.getByRole("button", { name: "Remove" }).first().click(); await home.getByRole("button", { name: "Remove it" }).click();
  await p.getByText("This phone is not paired any more.").waitFor(); await shot(p, `${name}-removed`);
  await c.close();
  assert.deepEqual(wrong, []);
});

test("a phone that comes without a code is told what to do, and a used code does not work", { skip }, async () => {
  const c = await b.newContext(IPHONE), p = watch(await c.newPage());
  await p.goto(`${at}/phone`); await p.getByText("Pair this phone with your computer.").waitFor(); await shot(p, "phone-empty");
  await home.getByRole("button", { name: /Show the code/ }).click(); await home.waitForSelector(".qr"); const { link } = host.phoneState().pairing!;
  host.stopPairing();
  await p.goto("about:blank"); await p.goto(link); await p.getByText("This code does not work.").waitFor({ timeout: 15000 }); await shot(p, "phone-old-code");
  await c.close();
});

test("holders only: the wallet page on a phone refuses an empty wallet and opens for a full one", { skip }, async () => {
  host.phoneOff(); setPref("relay", `${atHolders.replace("http", "ws")}/relay`); host.phoneOn();
  await home.getByText("Show that you hold $NEFAS").waitFor({ timeout: 10000 }); await shot(home, "holders-home");
  const secret = new Uint8Array(32).fill(9), who = toBase58(ed25519.getPublicKey(secret)), c = await b.newContext(IPHONE), page = `${atHolders}/phone/wallet?room=${host.phoneState().room}`;
  const plain = watch(await c.newPage()); await plain.goto(page); await plain.getByText("Open in Phantom").waitFor(); await shot(plain, "wallet-browser");
  assert.match((await plain.locator("#open").getAttribute("href"))!, /^https:\/\/phantom\.app\/ul\/browse\/http/); await plain.close();
  await c.exposeFunction("signIt", (m: number[]) => [...ed25519.sign(new Uint8Array(m), secret)]);
  await c.addInitScript((who) => { (window as never as { phantom: unknown }).phantom = { solana: { connect: async () => ({ publicKey: { toString: () => who } }), signMessage: async (m: Uint8Array) => ({ signature: new Uint8Array(await (window as never as { signIt(m: number[]): Promise<number[]> }).signIt([...m])) }) } }; }, who);
  const p = watch(await c.newPage()); await p.goto(page);
  held = 999_999999n; await p.getByRole("button", { name: "Connect the wallet" }).click(); await p.getByText("That did not work.").waitFor(); await shot(p, "wallet-too-little"); assert.equal(host.phoneState().state, "no-pass");
  held = 1000_000000n; await p.getByRole("button", { name: "Connect the wallet" }).click(); await p.getByText("Done. Look at your computer.").waitFor(); await shot(p, "wallet-done");
  await home.getByRole("button", { name: /Show the code/ }).waitFor();
  await c.close(); assert.deepEqual(wrong, []);
});
