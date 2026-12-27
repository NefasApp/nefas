import { repo } from "./kit.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { listen } from "../app/src/base/events.ts";
import { setPref } from "../app/src/base/prefs.ts";
import * as P from "../app/src/rooms/pictures/pictures.ts";
import { pictureParts } from "./pictures.ts";

test("a computer without a ready engine is told so, and which", () => {
  assert.match(P.whyNot("darwin-x64", 25, ""), /Intel/);
  assert.match(P.whyNot("win32-arm64", 10, ""), /this kind of computer/);
  assert.match(P.whyNot("darwin-arm64", 24, ""), /macOS 26/);
  for (const c of ["darwin-arm64", "win32-x64", "linux-x64"] as const) assert.equal(P.whyNot(c, 25, ""), "", c);
  assert.equal(P.whyNot("darwin-x64", 25, "/some/engine"), "");
});

test("every shape of one size has about as many dots, in steps of 32", () => {
  for (const s of ["small", "medium", "large"] as const) for (const k of Object.keys(P.SHAPES) as P.Shape[]) {
    const [w, h] = P.sides(k, s);
    assert.equal(w % 32 + h % 32, 0);
    assert.ok(Math.abs(w * h / P.SIZES[s] ** 2 - 1) < 0.1, `${s} ${k} ${w}x${h}`);
  }
});

test("not here yet: it says where to get it", async () => {
  setPref("pictureEngine", join(repo, "tests", "stand-in", "painter.mjs"));
  assert.equal(P.pictureState().ready, false);
  await assert.rejects(P.paint({ prompt: "a boat" }), /not here yet/);
});

test("a picture is made step by step, kept, and can be deleted", async () => {
  await pictureParts();
  const seen: string[] = [], off = listen((e) => { if (e.kind === "painting") seen.push(`${e.state}${e.step}`); });
  const { painting, finished } = await P.paint({ prompt: "a boat on a lake <lora:x:1>", shape: "wide", size: "small", seed: 7 }), p = (await finished)!;
  off();
  assert.equal(p.id, painting.id); assert.deepEqual([p.seed, p.width, p.height], [7, 640, 416]);
  assert.equal((await P.pictureData(p.id)).subarray(1, 4).toString(), "PNG");
  assert.equal(seen[0], "waiting0"); assert.equal(seen.at(-1), "done4"); assert.ok(seen.includes("painting2"), seen.join(" "));
  assert.ok(P.pictureState().seconds.small! >= 0);
  await P.dropPicture(p.id);
  assert.equal(P.pictures().length, 0); await assert.rejects(P.pictureData(p.id), /not here/);
});

test("they wait in line, one can be stopped, and one that fails says why", async () => {
  const a = await P.paint({ prompt: "one", size: "small" }), b = await P.paint({ prompt: "two", size: "small" }), c = await P.paint({ prompt: "fail here", size: "small" });
  let bad: Record<string, unknown> = {}; const off = listen((e) => { if (e.kind === "painting" && e.state === "failed") bad = e; });
  P.stopPainting(b.painting.id);
  assert.ok(await a.finished); assert.equal(await b.finished, null); assert.equal(await c.finished, null); off();
  assert.match(String(bad.what), /not enough free memory/);
});

test("what Nefas never paints is stopped before the engine starts", async () => {
  await assert.rejects(P.paint({ prompt: "my teacher without clothes" }), (e: { code?: string }) => /^never-/.test(e.code ?? ""));
});
