import "./kit.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { Handshake, newPair, randomBytes, shortNumber, toBytes, toText } from "../app/src/phone/wire/noise.ts";
import { Answerer, Asker, type Answered, type Question } from "../app/src/phone/wire/tunnel.ts";

const hex = (s: string) => new Uint8Array(Buffer.from(s, "hex")), un = (b: Uint8Array) => Buffer.from(b).toString("hex");

// From the public "cacophony" set of test vectors for the Noise protocol.
const V = { prologue: "4a6f686e2047616c74", psk: "54686973206973206d7920417573747269616e20706572737065637469766521", is: "e61ef9919cde45dd5f82166404bd08e38bceb5dfdfded0a34c8df7ed542214d1", ie: "893e28b9dc6ca8d611ab664754b8ceb7bac5117349a4439a6b0569da977c464a", rs: "4a3acbfdb163dec651dfa3194dece676d437029c62a408b4c5ea9114246e4893", re: "bbdb4cdbd309f1a1f2e1456967fe288cadd6f712d65dc7b7793d5e63da6b375b", hash: "2474cc7525e37a139f3f2d82cefa382b6844f36a8c179c3c057bc2b8bc171454",
  messages: [["4c756477696720766f6e204d69736573", "ca35def5ae56cec33dc2036731ab14896bc4c75dbb07a61f879f8e3afa4c7944aca3ea34785c66af6434ba8f3dab19e712ff67a31bd13557517309fc09a510a9"], ["4d757272617920526f746862617264", "95ebc60d2b1fa672c1f46a8aa265ef51bfe38e7ccb39ec5be34069f14480884330ae3686f5afe73385a0a6430723306d35b21256240033263dc4050e154e7f"], ["462e20412e20486179656b", "1b33e3523e2d3c4cd6bb605131932646aa01f18e22ee6543877d3f16967f4593bd2ca855b17d09782a6d56bdc3eedae57e8015be06a0bcfb5c9ac4e768459601d9162e731f9fc8117a2b22"], ["4361726c204d656e676572", "1eae06397036f6d40337d43b0f49cfe2b2093a2c2e14c804b5fe7a"], ["4a65616e2d426170746973746520536179", "b4aafd07a4cebcc8b913a243a145db81dc029b57f9e8676eb78cf0b3f9cdcaf240"], ["457567656e2042f6686d20766f6e2042617765726b", "1d36724066ad1c685e1e245a29cffac296d1a97f6393d3dddbed940e04c348f9b4cd45266b"]] };

test("the handshake gives exactly the bytes of the published test vectors", () => {
  const r = newPair(hex(V.rs)), a = new Handshake({ first: true, self: newPair(hex(V.is)), them: r.open, prologue: hex(V.prologue), fixedForTests: hex(V.ie) }), b = new Handshake({ first: false, self: r, prologue: hex(V.prologue), fixedForTests: hex(V.re) });
  const [m1, m2, m3, ...rest] = V.messages;
  assert.equal(un(a.write(hex(m1[0]))), m1[1]); assert.equal(un(b.read(hex(m1[1]))), m1[0]);
  assert.equal(un(b.write(hex(m2[0]))), m2[1]); assert.equal(un(a.read(hex(m2[1]))), m2[0]);
  assert.equal(un(a.write(hex(m3[0]), hex(V.psk))), m3[1]); assert.equal(un(b.read(hex(m3[1]), () => hex(V.psk))), m3[0]);
  assert.equal(un(a.print), V.hash); assert.equal(un(b.print), V.hash);
  const x = a.split(), y = b.split();
  assert.deepEqual(x.next, y.next);
  rest.forEach(([p, c], i) => { const [from, to] = i % 2 ? [x, y] : [y, x]; assert.equal(un(from.out.close(hex(p))), c); assert.equal(un(to.into.open(hex(c))), p); });
});

function meet(o: { psk?: Uint8Array; other?: Uint8Array } = {}) {
  const house = newPair(), psk = o.psk ?? randomBytes(32), phone = new Handshake({ first: true, self: newPair(), them: house.open }), home = new Handshake({ first: false, self: house });
  home.read(phone.write()); phone.read(home.write());
  home.read(phone.write(new Uint8Array([1]), o.other ?? psk), () => psk);
  return { phone, home };
}

test("without the secret from the link there is no line, and both screens show the same number", () => {
  assert.throws(() => meet({ other: randomBytes(32) }));
  const m = meet();
  assert.equal(shortNumber(m.phone.print), shortNumber(m.home.print));
  assert.match(shortNumber(m.phone.print), /^\d{3} \d{3}$/);
  assert.notEqual(shortNumber(m.phone.print), shortNumber(meet().phone.print));
});

test("somebody in the middle with another key is noticed at once", () => {
  const house = newPair(), other = newPair(), phone = new Handshake({ first: true, self: newPair(), them: house.open });
  assert.throws(() => new Handshake({ first: false, self: other }).read(phone.write()));
});

test("a message that comes twice, changed, late or not at all does not open", () => {
  const { phone, home } = meet(), a = phone.split(), b = home.split();
  const one = a.out.close(new Uint8Array([1])), two = a.out.close(new Uint8Array([2]));
  assert.throws(() => b.into.open(two), "one is missing");
  const c = meet(), x = c.phone.split(), y = c.home.split(), m = x.out.close(new Uint8Array([7]));
  assert.throws(() => y.into.open(m.map((v, i) => (i === 0 ? v ^ 1 : v))));
  assert.deepEqual(y.into.open(m), new Uint8Array([7]));
  assert.throws(() => y.into.open(m), "a second time");
  assert.ok(one);
});

test("text and bytes", () => { const b = randomBytes(33); assert.deepEqual(toBytes(toText(b)), b); assert.doesNotMatch(toText(new Uint8Array(40).fill(255)), /[+/=]/); });

test("many questions at once, big ones in pieces, streams and stops", async () => {
  const { phone, home } = meet(), a = phone.split(), b = home.split();
  let asker!: Asker;
  const stopped: string[] = [];
  const answer = async (q: Question): Promise<Answered> => {
    if (q.path === "/stream") return { status: 200, type: "x", body: (async function* () { for (let i = 0; i < 100; i++) { if (q.signal.aborted) { stopped.push(q.path); return; } yield Buffer.from(`${i} `); await new Promise((ok) => setTimeout(ok, 2)); } })() };
    return { status: 201, type: "application/json", body: Buffer.from(JSON.stringify({ path: q.path, size: q.bytes?.length ?? 0, body: q.body ?? null })) };
  };
  const answerer = new Answerer((x) => { queueMicrotask(() => asker.take(x)); }, b.out, b.into, answer);
  asker = new Asker((x) => { answerer.take(x); }, a.out, a.into);
  const text = async (g: AsyncIterable<Uint8Array>) => { let s = ""; for await (const c of g) s += Buffer.from(c).toString(); return s; };
  const all = await Promise.all([asker.call("GET", "/a"), asker.call("POST", "/b", { x: 1 }), asker.call("POST", "/c", new Uint8Array(200_000))]);
  assert.deepEqual(await Promise.all(all.map(async (r) => JSON.parse(await text(r.body)))), [{ path: "/a", size: 0, body: null }, { path: "/b", size: 0, body: { x: 1 } }, { path: "/c", size: 200_000, body: null }]);
  const s = await asker.call("GET", "/stream");
  assert.equal((await text(s.body)).trim().split(" ").length, 100);
  const stop = new AbortController(), t = await asker.call("GET", "/stream", undefined, stop.signal);
  await assert.rejects(async () => { let n = 0; for await (const _ of t.body) if (++n === 3) stop.abort(); });
  await new Promise((ok) => setTimeout(ok, 20));
  assert.deepEqual(stopped, ["/stream"]);
  const u = asker.call("GET", "/stream").then((r) => text(r.body));
  await new Promise((ok) => setTimeout(ok, 10));
  asker.end(new Error("line gone"));
  await assert.rejects(u, /line gone/);
});
