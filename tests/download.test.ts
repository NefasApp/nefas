import { temp } from "./kit.ts";
import test from "node:test";

import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { bring, gb, isRight, roomFor } from "../app/src/parts/bring.ts";
import { Trouble } from "../app/src/base/trouble.ts";
import { ANSWERING, PAINTING, SPEAKING } from "../app/src/parts/engines.ts";

const body = randomBytes(700_000);
const sha = createHash("sha256").update(body).digest("hex");
process.env.NEFAS_STAY_IN = "1";
const code = (c: string) => (e: unknown) => e instanceof Trouble && e.code === c;

test("a file that is already here and right is not fetched again", async () => {
  const to = join(temp, "have.bin");
  writeFileSync(to, body);
  let n = 0;
  await bring({ url: "https://huggingface.co/nowhere/x", to, bytes: body.length, sha256: sha, label: "x" }, (h) => { n = h; });
  assert.ok(n === body.length || n === 0);
  assert.ok(await isRight(to, sha));
});

test("a finished part file with the wrong hash is thrown away and never used", async () => {
  const to = join(temp, "wrong.bin");
  writeFileSync(to + ".part", randomBytes(body.length));
  await assert.rejects(bring({ url: "https://huggingface.co/nowhere/x", to, bytes: body.length, sha256: sha, label: "x" }), code("not-allowed-out")); // it wanted to fetch it again
  assert.ok(!existsSync(to));
  assert.ok(!existsSync(to + ".part"));
});

test("a finished part file with the right hash becomes the file, without the internet", async () => {
  const to = join(temp, "right.bin");
  writeFileSync(to + ".part", body);
  await bring({ url: "https://huggingface.co/nowhere/x", to, bytes: body.length, sha256: sha, label: "x" });
  assert.deepEqual(readFileSync(to), body);
  assert.equal(statSync(to).size, body.length);
});

test("no room on the disk is said before a single byte is fetched", async () => {
  await assert.rejects(bring({ url: "https://huggingface.co/nowhere/x", to: join(temp, "big.bin"), bytes: 9e15, sha256: sha, label: "a model" }), (e: Trouble) => code("no-room")(e) && /free/i.test(e.next));
  const r = await roomFor(join(temp, "not", "made", "yet"), 1000);
  assert.ok(r.free > 0 && r.enough);
});

test("only known places are downloaded from", async () => {
  delete process.env.NEFAS_STAY_IN;
  for (const url of ["https://example.com/a.gguf", "http://huggingface.co/a.gguf", "https://huggingface.co.example.com/a", "https://user:pw@huggingface.co/a"]) await assert.rejects(bring({ url, to: join(temp, "n.bin"), bytes: 10, sha256: sha, label: "x" }), code("not-allowed-out"), url);
});

test("sizes are written the way shops write them", () => { assert.equal(gb(1270808032), "1.3 GB"); assert.equal(gb(24_300_000), "24 MB"); });

test("every engine for every system has a whole fingerprint, a size and an address", () => {
  const all = [ANSWERING, PAINTING, SPEAKING].flatMap((e) => Object.values(e.archives)).concat(SPEAKING.wrapper);
  assert.equal(all.length, 16);
  for (const a of all) {
    assert.match(a.url, /^https:\/\/(github\.com|registry\.npmjs\.org)\//); assert.ok(a.bytes > 10_000, a.url);
    if (a.sha256) assert.match(a.sha256, /^[0-9a-f]{64}$/, a.url);
    else { const b = Buffer.from(a.sha512!, "base64"); assert.equal(b.length, 64, a.url); assert.equal(b.toString("base64"), a.sha512, a.url); }
  }
});
