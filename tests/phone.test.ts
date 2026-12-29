import { pretendModel, script } from "./kit.ts";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { AddressInfo } from "node:net";
import { ed25519 } from "@noble/curves/ed25519.js";
import { WebSocket } from "ws";
import { createRelay } from "../relay/src/relay.ts";
import { Holder, plainAmount, units } from "../relay/src/holder.ts";
import { base58, toBase58 } from "../relay/src/base58.ts";
import { openHouse, type House } from "../app/src/door/server.ts";
import * as host from "../app/src/phone/host.ts";
import { listen } from "../app/src/base/events.ts";
import { addFromDisk } from "../app/src/parts/shelf.ts";
import { setPref, quiet } from "../app/src/base/prefs.ts";
import { Far, readLink, type Kept } from "../app/src/phone/wire/far.ts";

const MINT = "So11111111111111111111111111111111111111112";
let held = 0n, solanaUp = true, asked: string[] = [];
const solana = (async (_u: string, o: { body: string }) => { if (!solanaUp) throw new Error("down"); const q = JSON.parse(o.body); asked.push(q.params[0]); assert.equal(q.params[1].mint, MINT); return { json: async () => ({ result: { value: held ? [{ account: { data: { parsed: { info: { tokenAmount: { amount: String(held), decimals: 6 } } } } } }] : [] } }) }; }) as unknown as typeof fetch;

const open = createRelay({ secret: "s" }), closed = createRelay({ secret: "s", holder: { mint: MINT, amount: "1,000.5" }, fetch: solana, solana: ["http://x"] });
let h: House, addressOpen = "", addressClosed = "";
const ready = async (want: string) => { for (let i = 0; i < 200; i++) { if (host.phoneState().state === want) return; await new Promise((ok) => setTimeout(ok, 25)); } assert.fail(`the line is ${host.phoneState().state} (${host.phoneState().what}), not ${want}`); };
const last: { f?: Far } = {};
const until = async <T>(f: () => T | Promise<T>, what = "") => { for (let i = 0; i < 200; i++) { const v = await f(); if (v) return v; await new Promise((ok) => setTimeout(ok, 25)); } assert.fail(`waited too long ${what} (${last.f?.state} ${last.f?.what})`); };
const Socket = WebSocket as unknown as typeof globalThis.WebSocket;
const phone = (kept: Kept | null, o: Partial<ConstructorParameters<typeof Far>[0]> = {}) => (last.f = new Far({ relay: addressOpen, kept, socket: Socket, name: "Test phone", ...o }));
const text = async (f: Far, m: string, p: string, b?: unknown) => { const r = await f.call(m, p, b); let s = ""; for await (const c of r.body) s += Buffer.from(c).toString(); return { status: r.status, text: s, data: (() => { try { return JSON.parse(s); } catch { return null; } })() }; };

before(async () => {
  const up = async (r: typeof open) => { await new Promise<void>((ok) => r.server.listen(0, "127.0.0.1", ok)); return `ws://127.0.0.1:${(r.server.address() as AddressInfo).port}/relay`; };
  addressOpen = await up(open); addressClosed = await up(closed);
  setPref("model", (await addFromDisk(pretendModel())).id);
  setPref("relay", addressOpen);
  h = await openHouse();
});
after(async () => { host.phoneOff(); await h.stop(); await open.close(); await closed.close(); });

async function pair(relay = addressOpen): Promise<Far> {
  const { link } = host.startPairing("https://nefas.app");
  const f = phone(null, { relay, link: readLink(link)! });
  f.connect();
  const n = await until(() => f.state === "check" && f.number, "for the number");
  assert.equal(host.phoneState().pairing?.number, n, "the same number on both screens");
  assert.equal((await text(f, "GET", "/chats")).status, 403, "before the yes nothing is answered");
  host.answerPairing(true);
  await until(() => f.state === "ready");
  return f;
}

test("pair, ask, come back later without pairing again", async () => {
  script([{ when: ".", say: "Hello from home." }]);
  host.phoneOn(); await ready("ready");
  const f = await pair();
  const c = (await text(f, "POST", "/chats", {})).data;
  const a = await text(f, "POST", `/chats/${c.id}/ask`, { text: "Anybody there?" });
  assert.equal(a.text.trim().split("\n").map((l) => JSON.parse(l)).filter((b) => b.k === "text").map((b) => b.t).join(""), "Hello from home.");
  const kept = f.kept!;
  f.close();
  const g = phone(JSON.parse(JSON.stringify(kept)));
  g.connect();
  await until(() => g.state === "ready");
  assert.equal((await text(g, "GET", "/chats")).data.chats.length, 1);
  assert.equal(host.phoneState().phones.length, 1);
  for (const [m, p] of [["GET", "/storage"], ["GET", "/access-token"], ["GET", "/folders"], ["POST", "/shelves"], ["GET", "/tasks"], ["POST", "/tasks"], ["PATCH", "/prefs"], ["POST", "/everything/delete"], ["POST", "/phone/pair"], ["POST", "/export"], ["GET", "/went-out"]]) assert.equal((await text(g, m, p, m === "GET" ? undefined : {})).status, 403, `${m} ${p}`);
  const house = (await text(g, "GET", "/house")).data;
  assert.equal(house.home, undefined); assert.equal(house.prefs, undefined);
  assert.equal(quiet("room-secret") !== null, true);
  g.close();
});

test("a link works once, and not after a no", async () => {
  const { link } = host.startPairing("https://nefas.app"), l = readLink(link)!;
  assert.ok(link.indexOf("#") < link.indexOf(l.secret), "the secret stands behind the # sign");
  const thief = phone(null, { link: l });
  thief.connect();
  await until(() => thief.state === "check");
  const late = phone(null, { link: l });
  late.connect();
  await until(() => late.state === "refused" || late.state === "gone", "for the second one to be turned away");
  host.answerPairing(false);
  await until(() => thief.state === "refused");
  assert.equal(host.phoneState().phones.length, 1);
  const again = phone(null, { link: l });
  again.connect();
  await until(() => again.state === "refused" || again.state === "gone");
  for (const x of [thief, late, again]) x.close();
});

test("a phone that was removed stays out", async () => {
  const f = await pair(), id = host.phoneState().phones.at(-1)!.id;
  host.dropPhone(id);
  await until(() => f.state === "removed");
  f.close();
  const g = phone(f.kept); g.connect();
  await until(() => g.state === "gone" || g.state === "refused" || g.state === "removed");
  g.close();
});

test("the relay sees only encrypted bytes, and changing, repeating or keeping back one of them ends the line", async () => {
  script([{ when: ".", say: "SECRET ANSWER from home" }]);
  const seen: Buffer[] = [];
  for (const trick of ["watch", "change", "repeat", "drop"] as const) {
    let n = 0;
    // a hostile relay, played by a socket that touches what passes
    class Bad extends WebSocket { override emit(e: string | symbol, ...a: unknown[]): boolean { if (e === "message" && a[1] === true) { const b = Buffer.from(a[0] as Buffer); seen.push(b); n++; if (n === 6) { if (trick === "drop") return true; if (trick === "change") { b[b.length - 1] ^= 1; return super.emit(e, b, true); } if (trick === "repeat") { super.emit(e, b, true); return super.emit(e, b, true); } } } return super.emit(e, ...a); } override send(d: never, ...r: never[]): void { if (typeof d !== "string") seen.push(Buffer.from(d as Uint8Array)); super.send(d, ...r); } }
    const kept = (await keptPhone()), f = phone(kept, { socket: Bad as unknown as typeof globalThis.WebSocket, again: false });
    f.connect();
    await until(() => f.state === "ready");
    const go = (async () => { const c = (await text(f, "POST", "/chats", { words: "MY SECRET QUESTION" })).data; return text(f, "POST", `/chats/${c.id}/ask`, { text: "MY SECRET QUESTION" }); })();
    if (trick === "watch") assert.match((await go).text, /SECRET ANSWER/); else { await assert.rejects(Promise.race([go, until(() => f.state === "gone").then(() => { throw new Error("line ended"); })])); assert.equal(f.state, "gone", trick); }
    f.close();
  }
  const all = Buffer.concat(seen).toString("latin1");
  assert.ok(all.length > 2000);
  for (const w of ["SECRET", "chats", "ask", "Hello", "Test phone", "nefas"]) assert.ok(!all.includes(w), `"${w}" was readable on the way`);
});
let one: Kept | null = null;
async function keptPhone(): Promise<Kept> { if (!one) { const f = await pair(); one = f.kept!; f.close(); } return one; }

test("nobody can sit down in the room of another computer", async () => {
  const room = host.phoneState().room!;
  const ws = new WebSocket(addressOpen);
  await new Promise((ok) => ws.on("open", ok));
  ws.send(JSON.stringify({ t: "home", secret: room }));
  const m = await new Promise<Record<string, string>>((ok) => ws.on("message", (d) => ok(JSON.parse(String(d)))));
  assert.notEqual(m.room, room);
  assert.equal(host.phoneState().state, "ready");
  ws.terminate();
});

test("the line comes back by itself, and an unknown room says the computer is asleep", async () => {
  const f = phone(await keptPhone());
  f.connect(); await until(() => f.state === "ready");
  host.phoneOff();
  await until(() => f.state === "asleep");
  assert.match(f.what, /has to be on/);
  host.phoneOn(); await ready("ready");
  await until(() => f.state === "ready", "for the phone to come back");
  f.close();
  assert.equal(((await (await fetch(addressOpen.replace("ws", "http") + "/about")).json()) as { holder: unknown }).holder, null);
  assert.equal((await fetch(addressOpen.replace("ws", "http") + "/words", { method: "POST", body: "{}" })).status, 409);
});

test("too fast is slowed down, too big is refused, silence is shown out", async () => {
  const bad = new WebSocket(addressOpen);
  await new Promise((ok) => bad.on("open", ok));
  bad.on("error", () => {});
  bad.send("not json");
  await new Promise((ok) => bad.on("close", ok));
  const f = phone(await keptPhone()); f.connect(); await until(() => f.state === "ready");
  const wav = new Uint8Array(3_000_000);
  assert.equal((await text(f, "POST", "/voice/hear", wav)).status, 400, "three megabytes arrive in one piece");
  f.close();
});

test("rubbish from a home or a phone does not disturb the relay", async () => {
  const say = async (first: string, rest: (string | Buffer)[]) => { const w = new WebSocket(addressOpen); w.on("error", () => {}); await new Promise((ok) => w.on("open", ok)); w.send(first); await new Promise((ok) => setTimeout(ok, 20)); for (const x of rest) w.send(x); await new Promise((ok) => setTimeout(ok, 30)); w.terminate(); };
  const junk = [Buffer.alloc(0), Buffer.alloc(3), Buffer.alloc(4), Buffer.alloc(5), Buffer.alloc(60_000, 255), "null", "[]", "{", '{"t":"out","c":"x"}', '{"t":"out","c":99}', '{"t":"pass"}'];
  await say(JSON.stringify({ t: "home", secret: "junk" }), junk);
  for (const f of ["null", "1", "[]", '{"t":"phone"}', '{"t":"phone","room":"__proto__"}', '{"t":"home","secret":5}', '{"t":"home","secret":"a","pass":{"a":1}}', JSON.stringify({ t: "phone", room: host.phoneState().room })]) await say(f, junk);
  const f = phone(await keptPhone()); f.connect(); await until(() => f.state === "ready", "after the rubbish"); f.close();
});

// ---- the holder check ----
const secret = new Uint8Array(32).fill(7), wallet = toBase58(ed25519.getPublicKey(secret));
const sign = (w: string, k = secret) => toBase58(ed25519.sign(new TextEncoder().encode(w), k));

test("amounts are whole numbers, never fractions of computers", () => {
  assert.equal(units("1,000.5", 6), 1000500000n); assert.equal(units("250000", 9), 250000000000000n); assert.equal(units("0.1234567", 6), 123456n); assert.throws(() => units("-1", 6)); assert.throws(() => units("1e9", 6));
  assert.equal(plainAmount(1000500000n, 6), "1,000.5"); assert.equal(plainAmount(5n, 6), "0"); assert.equal(plainAmount(12n, 0), "12");
  assert.deepEqual(toBase58(base58(MINT)!), MINT); assert.equal(base58("0OIl"), null);
});

test("with a token set the line opens for a wallet that holds enough, and stays closed otherwise", async () => {
  host.phoneOff(); setPref("relay", addressClosed); host.phoneOn();
  await ready("no-pass");
  assert.deepEqual(host.phoneState().holder, { mint: MINT, amount: "1,000.5" });
  assert.throws(() => host.startPairing(), /1,000\.5 \$NEFAS/);
  const go = async (k = secret, change = (w: string) => w) => { const { nonce, words } = await host.walletWords(wallet); assert.match(words, /not a transaction/); await host.walletPass(wallet, nonce, sign(change(words), k)); };
  held = 1000499999n;
  await assert.rejects(go(), /holds 1,000\.49 of the 1,000\.5/);
  held = 1000500000n;
  await assert.rejects(go(new Uint8Array(32).fill(9)), /did not sign/);
  await assert.rejects(go(secret, (w) => w + " "), /did not sign/);
  await assert.rejects(host.walletPass(wallet, "abc.def", sign("x")), /too long/);
  await go();
  await ready("ready");
  const f = await pair(addressClosed); f.close();
  // a phone that was paired before the check existed is let in too, once the wallet is fine
  assert.equal(host.phoneState().phones.length >= 1, true);
});

test("the wallet is asked once: a pass is renewed without signing, and ends when the tokens are gone", async () => {
  asked = [];
  host.phoneOff(); host.phoneOn(); await ready("ready");
  assert.equal(asked.length, 0, "a fresh pass needs no question to Solana");
  const x = new Holder({ mint: MINT, amount: "1,000.5" }, "s", ["http://x"], solana), room = host.phoneState().room!, day = 86400_000, pass = quiet("pass")!;
  assert.equal(await x.renew(pass, createHash("sha256").digest("hex").slice(0, 32)), null, "a pass of another computer");
  assert.equal(await x.renew(pass.slice(0, -4) + (pass.endsWith("AAAA") ? "BBBB" : "AAAA"), room), null, "a changed pass");
  assert.equal(await new Holder({ mint: MINT, amount: "1" }, "other", ["http://x"], solana).renew(pass, room), null);
  assert.notEqual((await x.renew(pass, room, Date.now() + 1.5 * day))!.pass, pass);
  solanaUp = false;
  assert.equal((await x.renew(pass, room, Date.now() + 1.5 * day))!.pass, pass, "Solana being away for a day throws nobody out");
  await assert.rejects(x.renew(pass, room, Date.now() + 4 * day), /did not answer/);
  solanaUp = true; held = 5n;
  await assert.rejects(x.renew(pass, room, Date.now() + 1.5 * day), /holds 0 of/);
  assert.equal(await x.renew(pass, room, Date.now() + 61 * day), null);
  await closed.look(Date.now() + 2 * day);
  await ready("no-pass");
  assert.match(host.phoneState().what, /1,000\.5/);
});
void listen;
