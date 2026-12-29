// Builds the Hugging Face Space, "Look inside Nefas", into web/dist/space: the page nefas.app/inside with paths that work in
// any folder, and the card with the models Nefas can download. Run `node tools/web.ts` first.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), site = join(root, "web/dist/site"), out = join(root, "web/dist/space");
if (!existsSync(join(site, "inside.html"))) throw new Error("Run node tools/web.ts first.");
rmSync(out, { recursive: true, force: true }); mkdirSync(join(out, "app"), { recursive: true });

// the page itself
const page = readFileSync(join(site, "inside.html"), "utf8").replace(/\?v=[0-9a-f]+/g, "").replace(/(href|src|data-record)="\/(?!\/)/g, '$1="./').replace('<div id="nefas"', '<div id="nefas" data-site="https://nefas.app"');
writeFileSync(join(out, "index.html"), page);
for (const f of ["mark.svg", "early.js", "app/inside.css", "app/record.json"]) cpSync(join(site, f), join(out, f));
cpSync(join(site, "app/fonts"), join(out, "app/fonts"), { recursive: true });

// its script and only the parts that one asks for
const take = (f: string) => {
  if (existsSync(join(out, "app", f))) return;
  cpSync(join(site, "app", f), join(out, "app", f));
  for (const m of readFileSync(join(site, "app", f), "utf8").matchAll(/["'`]\.\/(part-[A-Z0-9]+\.js)["'`]/g)) take(m[1]);
};
take("inside.js");

// the card
interface Model { name: string; repo: string; bytes: number }
const models = JSON.parse(readFileSync(join(root, "app/src/parts/models.json"), "utf8")) as Model[];
const card = readFileSync(join(root, "web/space/README.md"), "utf8")
  .replace("\nmodels:\n", `\nmodels:\n${models.map((m) => `  - ${m.repo}`).join("\n")}\n`)
  .replace("\nMODELS\n", `\n${models.map((m) => `| ${m.name} | ${(m.bytes / 1e9).toFixed(1)} GB | [${m.repo}](https://huggingface.co/${m.repo}) |`).join("\n")}\n`);
writeFileSync(join(out, "README.md"), card);
console.log(`the Space is in web/dist/space, ${models.length} models on its card`);
