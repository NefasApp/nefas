// Builds what is published: every package becomes one or a few plain files, so installing Nefas brings no other packages with it.
import { build, type BuildOptions } from "esbuild";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), at = (...p: string[]) => join(root, ...p), only = process.argv.slice(2);
const want = (n: string) => !only.length || only.includes(n);
const node: BuildOptions = { bundle: true, platform: "node", target: "node22.18", format: "esm", minifySyntax: true, legalComments: "none", logLevel: "warning", banner: { js: 'import { createRequire as nefasRequire } from "node:module"; const require = nefasRequire(import.meta.url);' }, external: ["sherpa-onnx-node", "canvas", "@napi-rs/canvas", "bufferutil", "utf-8-validate"] };
const window: BuildOptions = { bundle: true, platform: "browser", target: ["es2022", "safari16"], format: "esm", splitting: true, minify: true, legalComments: "none", logLevel: "warning", jsx: "automatic", jsxImportSource: "preact", loader: { ".woff": "empty", ".ttf": "empty", ".woff2": "file" }, assetNames: "fonts/[name]", chunkNames: "part-[hash]" };

const copyPapers = (to: string) => { for (const f of ["LICENSE", "NOTICES.md"]) if (existsSync(at(f))) cpSync(at(f), at(to, f)); };

if (want("app")) {
  rmSync(at("app/dist"), { recursive: true, force: true });
  await build({ ...node, entryPoints: { nefas: at("app/src/nefas.ts"), reader: at("app/src/rooms/files/reader.ts"), speech: at("app/src/rooms/voice/speech.ts") }, outdir: at("app/dist") });
  const js = readFileSync(at("app/dist/nefas.js"), "utf8");
  if (!js.startsWith("#!")) writeFileSync(at("app/dist/nefas.js"), `#!/usr/bin/env node\n${js}`);
  await build({ ...window, entryPoints: [at("app/ui/main.tsx")], outdir: at("app/dist/ui") });
  await build({ ...window, splitting: false, entryPoints: { ear: at("app/ui/ear.worklet.js"), early: at("app/ui/early.js") }, format: "iife", outdir: at("app/dist/ui") });
  await build({ ...window, splitting: false, entryPoints: [at("app/ui/connect.ts")], outdir: at("app/dist/ui") });
  for (const f of ["index.html", "connect.html", "mark.svg"]) cpSync(at("app/ui", f), at("app/dist/ui", f));
  copyPapers("app");
}
if (want("sdk")) {
  rmSync(at("packages/sdk/dist"), { recursive: true, force: true });
  await build({ ...node, banner: {}, platform: "neutral", external: ["node:*"], target: "es2022", entryPoints: [at("packages/sdk/src/index.ts")], outfile: at("packages/sdk/dist/index.js") });
  await build({ ...window, splitting: false, minify: false, minifySyntax: true, entryPoints: [at("packages/sdk/src/connect.ts")], outfile: at("packages/sdk/dist/connect.js") });
  // the types for people who write TypeScript
  execFileSync(process.execPath, [at("node_modules/typescript/bin/tsc"), at("packages/sdk/src/index.ts"), at("packages/sdk/src/connect.ts"), "--declaration", "--emitDeclarationOnly", "--outDir", at("packages/sdk/dist"), "--target", "es2022", "--module", "nodenext", "--moduleResolution", "nodenext", "--lib", "es2023,dom", "--strict", "--skipLibCheck", "--types", "node", "--ignoreConfig"], { stdio: "inherit", cwd: at() });
  copyPapers("packages/sdk");
}
if (want("mcp")) { rmSync(at("packages/mcp/dist"), { recursive: true, force: true }); await build({ ...node, banner: { js: `#!/usr/bin/env node\n${node.banner!.js}` }, entryPoints: [at("packages/mcp/src/main.ts")], outfile: at("packages/mcp/dist/nefas-mcp.js") }); copyPapers("packages/mcp"); }
if (want("relay")) { rmSync(at("relay/dist"), { recursive: true, force: true }); await build({ ...node, entryPoints: [at("relay/src/main.ts")], outfile: at("relay/dist/relay.js") }); }
mkdirSync(at("app/dist"), { recursive: true });
