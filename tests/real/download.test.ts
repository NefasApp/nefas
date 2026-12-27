import { temp } from "../kit.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { bring, isRight } from "../../app/src/parts/bring.ts";

// a small real file with a known fingerprint, from the place all models come from
const small = { url: "https://huggingface.co/madebyollin/taef2/resolve/bd244ebfe4398c84fbf312a2f1c868c676b500e3/taef2.safetensors", bytes: 10723524, sha256: "701d31c0ecbef3b609fe236e2e3a65ffb17f3a94237acdd771e8ea3194df557a", label: "a small file" };

test("a stopped download goes on where it stopped and is checked at the end", async () => {
  const to = join(temp, "small.bin"), stop = new AbortController();
  let first = 0;
  await assert.rejects(bring({ ...small, to }, (have) => { first = have; if (have > 0) stop.abort(); }, stop.signal));
  assert.ok(!existsSync(to));
  const left = statSync(to + ".part").size;
  assert.ok(left > 0 && left >= first && left < small.bytes, `stopped at ${left}`);
  let start = -1;
  await bring({ ...small, to }, (have) => { if (start < 0) start = have; });
  assert.ok(start >= left, `went on from ${start}, not from the beginning`);
  assert.equal(statSync(to).size, small.bytes);
  assert.ok(await isRight(to, small.sha256));
  assert.ok(!existsSync(to + ".part"));
});

test("a file that is not what the list says is thrown away", async () => {
  const to = join(temp, "other.bin");
  await assert.rejects(bring({ ...small, sha256: "0".repeat(64), to }), /not the file it should be/);
  assert.ok(!existsSync(to) && !existsSync(to + ".part"));
});
