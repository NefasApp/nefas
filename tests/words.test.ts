// The words Nefas uses about itself: plain, and nothing it cannot keep.
import { repo } from "./kit.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: repo, encoding: "utf8" }).split("\n").filter((f) => /\.(ts|tsx|js|mjs|md|html|css|json|yml)$/.test(f) && !/package-lock|NOTICES|tests\/words/.test(f));
const read = (f: string) => { try { return readFileSync(join(repo, f), "utf8"); } catch { return ""; } };
const find = (re: RegExp, l = files, but: RegExp | null = null) => l.flatMap((f) => read(f).split("\n").flatMap((t, i) => (re.test(t) && !but?.test(t) ? [`${f}:${i + 1}: ${t.trim().slice(0, 140)}`] : [])));

test("no long dashes and no emojis anywhere", () => {
  assert.deepEqual(find(/[\u2013\u2014]/), []);
  assert.deepEqual(find(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u), []);
});
const shown = files.filter((f) => /^(web\/pages|web\/updates|docs|app\/ui|packages\/.*README|README|CONTRIBUTING|SECURITY|app\/README)/.test(f));
test("no promises nobody can keep, on any page or screen", () => {
  assert.deepEqual(find(/\b(anonymous|unstoppable|no limits|no rules|guaranteed|answers everything|unhackable|military|bulletproof|coming soon|placeholder|lorem)\b/i, shown, /placeholder=|::placeholder|:placeholder-shown/), []);
  assert.deepEqual(find(/\b100 ?%(?!["';)}\s]*[;,)"'}])/, shown.filter((f) => !/\.(css|tsx|ts)$/.test(f))), []);
  assert.deepEqual(find(/\bprivate(ly)?\b/i, shown.filter((f) => /\.(md|html)$/.test(f)), /a private vulnerability|"private"/i), []);
});
test("plain words instead of security jargon", () => {
  assert.deepEqual(find(/\b(guards?|shields?|vaults?|gates?|gated|gating|sealed|seals?|API key)\b/i, files.filter((f) => !f.startsWith("tests/")), /d\.gated|gated\?: unknown/), []);
  assert.deepEqual(find(/\b(keys?|locks?|locked)\b/i, shown.filter((f) => /\.(md|html)$/.test(f))), []);
});
