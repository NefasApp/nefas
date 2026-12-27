// node tests/run.ts            the quick tests, no model needed
// node tests/run.ts real       with the real engine and a real small model (see CONTRIBUTING.md)
// node tests/run.ts <word>     only the files with that word in their name
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const real = args[0] === "real";
const word = (real ? args[1] : args[0]) ?? "";
const dir = real ? join(here, "real") : here;
const files = readdirSync(dir).filter((f) => f.endsWith(".test.ts") && f.includes(word)).map((f) => join(dir, f));
if (!files.length) { console.error(`No test file has "${word}" in its name.`); process.exit(1); }
const r = spawnSync(process.execPath, ["--no-warnings", "--test", `--test-concurrency=${real ? 1 : Number(process.env.NEFAS_TESTS_AT_ONCE || 2)}`, "--test-timeout=600000", ...files], { stdio: "inherit" });
process.exit(r.status ?? 1);
