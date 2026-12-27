// Writes NOTICES.md: whose work is inside the packages, and whose programs and models Nefas downloads.
//   node tools/notices.ts          write it
//   node tools/notices.ts check    fail if it is not up to date
import { build } from "esbuild";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FINDER } from "../app/src/brain/meaning.ts";
import { ANSWERING, PAINTING, SPEAKING } from "../app/src/parts/engines.ts";
import { PICTURE_MODEL } from "../app/src/parts/picture-parts.ts";
import { KNOWN } from "../app/src/parts/shelf.ts";
import { HEARING, PAUSES, TALKING } from "../app/src/parts/voice-parts.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), at = (...p: string[]) => join(root, ...p);
const list = async (platform: "node" | "browser", entryPoints: string[]) => Object.keys((await build({ entryPoints: entryPoints.map((e) => at(e)).filter(existsSync), bundle: true, write: false, metafile: true, platform, format: "esm", outdir: "x", logLevel: "error", jsx: "automatic", jsxImportSource: "preact", external: ["sherpa-onnx-node", "canvas", "@napi-rs/canvas", "bufferutil", "utf-8-validate"], loader: { ".woff": "empty", ".woff2": "empty", ".ttf": "empty" } })).metafile!.inputs);
const inputs = [...await list("node", ["app/src/nefas.ts", "app/src/rooms/files/reader.ts", "app/src/rooms/voice/speech.ts", "packages/mcp/src/main.ts", "relay/src/main.ts", "web/src/server.ts"]), ...await list("browser", ["app/ui/main.tsx", "web/src/browser/phone.tsx", "web/src/browser/wallet.ts"])];
const names = [...new Set(inputs.map((f) => /.*node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(f.replaceAll("\\", "/"))?.[1]).filter((x): x is string => !!x))].sort();

const texts = new Map<string, string[]>(), rows: string[] = [];
for (const n of names) {
  const d = at("node_modules", n), p = JSON.parse(readFileSync(join(d, "package.json"), "utf8")), f = readdirSync(d).find((x) => /^licen[cs]e/i.test(x));
  const from = String(p.homepage ?? (typeof p.repository === "string" ? p.repository : p.repository?.url) ?? "").replace(/^git\+/, "").replace(/\.git$/, "").replace(/^git:/, "https:").replace(/^(?=[\w-]+\/[\w-]+$)/, "https://github.com/");
  rows.push(`| [${n}](${from}) | ${p.version} | ${p.license} |`);
  if (!f) { console.warn(`${n} brings no licence text`); continue; }
  const t = readFileSync(join(d, f), "utf8").replace(/\r/g, "").replace(/[\u2013\u2014]/g, "-").trim();
  texts.set(t, [...(texts.get(t) ?? []), n]);
}
const part = (what: string, name: string, licence: string, from: string) => `| ${what} | [${name}](${from}) | ${licence} |`;
const out = `# Whose work this stands on

Nefas is Apache-2.0. It would not exist without the people below.

## Inside the packages

| Package | Version | Licence |
|---|---|---|
${rows.join("\n")}

The typefaces Funnel Sans, Funnel Display and Reddit Mono are under the SIL Open Font License 1.1. Their licence texts lie next to the font files.

## Downloaded when you ask for it

These are not part of the packages. Nefas gets them from their own places, at one fixed version, and checks the fingerprint.

| What for | From | Licence |
|---|---|---|
${[part("Runs the models", `llama.cpp ${ANSWERING.version}`, ANSWERING.licence, ANSWERING.from), part("Makes pictures", `stable-diffusion.cpp ${PAINTING.version}`, PAINTING.licence, PAINTING.from), part("Runs the voice", `sherpa-onnx ${SPEAKING.version}`, SPEAKING.licence, SPEAKING.from), part("Picture model", PICTURE_MODEL.name, PICTURE_MODEL.licence, PICTURE_MODEL.from), part("Reads the words for a picture", "Qwen3 4B", "Apache-2.0", "https://huggingface.co/Qwen/Qwen3-4B"), part("Shows a picture while it is made", "taef2", "MIT", "https://huggingface.co/madebyollin/taef2"), part("Finds things in files", FINDER.name, FINDER.licence, FINDER.from), ...[HEARING.english, HEARING.many, TALKING, PAUSES].map((v) => part({ "hear-english": "Hears English", "hear-many": "Hears 25 languages", talk: "Speaks", pauses: "Notices speech" }[v.id] ?? v.id, v.name, v.licence, v.from)), ...KNOWN.map((m) => part("Answers", `${m.name}, ${m.maker}`, m.licence, `https://huggingface.co/${(m as unknown as { repo: string }).repo}`))].join("\n")}

## Licence texts

${[...texts].map(([t, who]) => `### ${who.join(", ")}\n\n\`\`\`text\n${t}\n\`\`\``).join("\n\n")}
`;
if (process.argv[2] === "check") { if (!existsSync(at("NOTICES.md")) || readFileSync(at("NOTICES.md"), "utf8") !== out) { console.error("NOTICES.md is out of date. Run: node tools/notices.ts"); process.exit(1); } }
else { writeFileSync(at("NOTICES.md"), out); console.log(`${names.length} packages, ${out.length} letters`); }
process.exit(0);
