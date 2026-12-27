import "./kit.ts";
import test from "node:test";
import assert from "node:assert/strict";
import type { Machine } from "../app/src/machine/look.ts";
import { look, readNvidia, readWindows } from "../app/src/machine/look.ts";
import { judge, needs, roomTokens, suggest, usable } from "../app/src/machine/fit.ts";
import { KNOWN } from "../app/src/parts/shelf.ts";

const pc = (o: Partial<Machine>): Machine => ({ system: "Windows", platform: "win32", arch: "x64", version: 10, chip: "Processor", cores: 4, memoryGB: 16, freeGB: 200, graphics: null, laptop: false, ...o });
const mac = (memoryGB: number, o: Partial<Machine> = {}) => pc({ system: "Mac", platform: "darwin", arch: "arm64", cores: 4, memoryGB, graphics: { name: "Apple chip", memoryGB, shared: true }, ...o });
const card = (memoryGB: number) => ({ name: "a card", memoryGB, shared: false });
const picked = (c: Machine) => suggest(c, KNOWN).pick?.id ?? null;

const HOMES: [string, Machine, (string | null)[]][] = [
  ["old laptop, 4 GB, two cores", pc({ memoryGB: 4, cores: 2, laptop: true }), [null, "qwen3.5-2b"]],
  ["laptop, 8 GB, two cores", pc({ memoryGB: 8, cores: 2, laptop: true }), ["qwen3.5-2b"]],
  ["laptop, 8 GB, four cores", pc({ memoryGB: 8, cores: 4, laptop: true }), ["qwen3.5-2b", "qwen3.5-4b"]],
  ["laptop, 16 GB, no card", pc({ memoryGB: 16, cores: 4 }), ["qwen3.5-4b", "gemma-4-e4b"]],
  ["laptop, 16 GB, eight cores", pc({ memoryGB: 16, cores: 8 }), ["qwen3.5-4b", "gemma-4-e4b"]],
  ["Intel Mac, 16 GB", pc({ system: "Mac", platform: "darwin", memoryGB: 16, cores: 6 }), ["qwen3.5-4b", "gemma-4-e4b"]],
  ["Intel Mac, 32 GB", pc({ system: "Mac", platform: "darwin", memoryGB: 32, cores: 8 }), ["gemma-4-e4b", "gemma-4-26b"]],
  ["Mac, 8 GB", mac(8), ["qwen3.5-2b", "qwen3.5-4b"]],
  ["Mac, 16 GB", mac(16), ["qwen3.5-9b", "gemma-4-12b", "gemma-4-e4b"]],
  ["Mac, 24 GB", mac(24), ["gemma-4-12b", "gemma-4-26b", "qwen3.5-9b"]],
  ["Mac, 36 GB", mac(36), ["qwen3.6-35b", "gemma-4-26b", "qwen3.8-27b"]],
  ["Mac, 64 GB", mac(64), ["qwen3.6-35b", "qwen3.8-27b"]],
  ["PC with an 8 GB card", pc({ memoryGB: 16, cores: 6, graphics: card(8) }), ["qwen3.5-9b", "gemma-4-e4b", "qwen3.5-4b"]],
  ["PC with a 12 GB card", pc({ memoryGB: 32, cores: 8, graphics: card(12) }), ["gemma-4-12b", "qwen3.5-9b", "gemma-4-26b", "qwen3.6-35b"]],
  ["PC with a 24 GB card", pc({ memoryGB: 64, cores: 12, graphics: card(24) }), ["qwen3.8-27b", "qwen3.6-35b"]],
  ["Linux server, 64 GB, no card", pc({ system: "Linux", platform: "linux", memoryGB: 64, cores: 16 }), ["gemma-4-e4b", "gemma-4-26b", "qwen3.6-35b"]],
  ["small board, 8 GB, ARM", pc({ system: "Linux", platform: "linux", arch: "arm64", memoryGB: 8, cores: 4 }), ["qwen3.5-2b", "qwen3.5-4b"]],
];

for (const [name, c, right] of HOMES) test(`suggestion for: ${name}`, () => {
  const p = picked(c);
  assert.ok(right.includes(p), `it suggested ${p}`);
  const m = KNOWN.find((x) => x.id === p);
  if (m) {
    assert.ok(needs(m) <= Math.max(usable(c), usable(c) + (c.graphics && !c.graphics.shared ? c.graphics.memoryGB : 0)), "it fits in the memory");
    assert.ok(roomTokens(c, m) >= 4096);
  }
});

test("a full disk is noticed, and a smaller model suggested", () => {
  const c = pc({ memoryGB: 64, cores: 12, graphics: card(24), freeGB: 6 });
  assert.equal(judge(c, KNOWN.find((m) => m.id === "qwen3.8-27b")!).fit, "no-room");
  const p = suggest(c, KNOWN).pick!;
  assert.ok(p.bytes + 1.5e9 <= 6e9);
  assert.equal(suggest(pc({ freeGB: 1 }), KNOWN).pick, null);
});

test("no computer is ever told that something bigger than its memory fits", () => {
  for (const memoryGB of [4, 8, 12, 16, 24, 32, 48, 64, 128]) for (const cores of [2, 4, 8, 16]) for (const g of [null, card(4), card(8), card(16)]) for (const m of KNOWN) {
    const v = judge(pc({ memoryGB, cores, graphics: g }), m);
    if (v.fit === "good" || v.fit === "slow") assert.ok(m.bytes / 1e9 < memoryGB + (g?.memoryGB ?? 0) - 2, `${m.id} on ${memoryGB} GB`);
  }
});

test("graphics cards are read from what the system prints", () => {
  assert.deepEqual(readNvidia("NVIDIA GeForce RTX 4070, 12282\n"), { name: "GeForce RTX 4070", memoryGB: 12, shared: false });
  assert.deepEqual(readNvidia("NVIDIA A, 4096\nNVIDIA B, 24576\n")?.name, "B");
  assert.equal(readNvidia("NVIDIA-SMI has failed because it couldn't communicate with the driver"), null);
  assert.equal(readNvidia(""), null);
  assert.equal(readWindows("Intel(R) UHD Graphics 620\t1073741824\r\nAMD Radeon RX 7800 XT\t17163091968\r\n")?.memoryGB, 16);
  assert.equal(readWindows("Intel(R) UHD Graphics 620\t1073741824\r\nMicrosoft Basic Display Adapter\t\r\n"), null);
});

test("this computer can be read", async () => {
  const c = await look();
  assert.ok(c.memoryGB >= 1 && c.cores >= 1 && c.freeGB >= 0 && c.chip.length > 1);
  assert.equal(c.graphics, null, "graphics are off in tests");
});

test("the model list is complete", () => {
  assert.ok(KNOWN.length >= 5 && KNOWN.length <= 8);
  for (const m of KNOWN) {
    assert.match(m.sha256, /^[0-9a-f]{64}$/); assert.match(m.revision, /^[0-9a-f]{40}$/); assert.ok(m.bytes > 9e8 && m.bytes < 23e9, m.id);
    assert.equal(m.licence, "Apache-2.0"); assert.ok(m.says.length > 20 && !/[\u2013\u2014]/.test(m.says));
    if (m.eyes) assert.match(m.eyes.sha256, /^[0-9a-f]{64}$/);
  }
  assert.equal(new Set(KNOWN.map((m) => m.id)).size, KNOWN.length);
});
