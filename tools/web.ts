// Builds nefas.app into web/dist: pages from web/pages, docs from docs/*.md, photos in the sizes screens need, and the phone page.
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import MarkdownIt from "markdown-it";
import sharp from "sharp";
import { footer, header, top, type Links, type Meta } from "../web/src/frame.ts";
import { plain, readUpdates } from "../web/src/pages.ts";
import { KNOWN } from "../app/src/parts/shelf.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), web = join(root, "web"), out = join(web, "dist"), site = join(out, "site"), WIDTHS = [900, 1600, 2600];
rmSync(out, { recursive: true, force: true }); mkdirSync(join(site, "photos"), { recursive: true }); mkdirSync(join(site, "fonts"), { recursive: true });
const links = JSON.parse(readFileSync(join(web, "links.json"), "utf8")) as Links;
if (![links.github, links.x].every((l) => /^https:\/\//.test(l)) || (links.buy && !/^https:\/\//.test(links.buy)) || (links.token && !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(links.token))) throw new Error("web/links.json: links start with https://, and token is a Solana address or null");

// ---- scripts, styles, server ----
const browser = { bundle: true, platform: "browser" as const, target: ["es2020", "safari15"], minify: true, legalComments: "none" as const, logLevel: "warning" as const };
await build({ ...browser, entryPoints: [join(web, "src/browser/site.js"), join(web, "src/browser/early.js"), join(web, "src/browser/wallet.ts"), join(web, "src/browser/fit.ts")], format: "iife", outdir: site });
await build({ ...browser, entryPoints: [join(web, "style/site.css")], outdir: site, external: ["*.woff2"] });
await build({ ...browser, target: ["es2022", "safari16"], entryPoints: { phone: join(web, "src/browser/phone.tsx"), inside: join(web, "src/browser/inside.tsx") }, format: "esm", splitting: true, outdir: join(site, "app"), jsx: "automatic", jsxImportSource: "preact", loader: { ".woff": "empty", ".ttf": "empty", ".woff2": "file" }, assetNames: "fonts/[name]", chunkNames: "part-[hash]" });
// the button for other sites: https://nefas.app/connect.js, and the page that shows it working
await build({ ...browser, target: ["es2022", "safari16.4"], entryPoints: { connect: join(root, "packages/sdk/src/connect.ts") }, format: "esm", outdir: site });
await build({ ...browser, target: ["es2022", "safari16.4"], entryPoints: [join(web, "src/browser/try.ts")], format: "iife", outdir: site });
await build({ ...browser, entryPoints: { ear: join(root, "app/ui/ear.worklet.js") }, format: "iife", outdir: site });
await build({ entryPoints: { server: join(web, "src/main.ts") }, outdir: out, bundle: true, platform: "node", target: "node22.18", format: "esm", minifySyntax: true, legalComments: "none", logLevel: "warning", external: ["bufferutil", "utf-8-validate"], banner: { js: 'import { createRequire as nefasRequire } from "node:module"; const require = nefasRequire(import.meta.url);' } });
for (const f of readdirSync(join(root, "app/ui/fonts"))) cpSync(join(root, "app/ui/fonts", f), join(site, "fonts", f));
for (const f of ["mark.svg"]) cpSync(join(root, "app/ui", f), join(site, f));
for (const f of ["icon-180.png", "icon-512.png", "phone.webmanifest"]) cpSync(join(web, "style", f), join(site, f));
const marks = new Map<string, string>(), v = (f: string) => { if (!marks.has(f)) marks.set(f, createHash("sha256").update(readFileSync(join(site, f))).digest("hex").slice(0, 10)); return `/${f}?v=${marks.get(f)}`; };

// ---- photos: put a new file with the same name into web/photos and build again ----
const store = join(root, "node_modules/.cache/nefas-photos"); mkdirSync(store, { recursive: true });
const photos = new Map<string, { w: number; h: number }>();
for (const f of readdirSync(join(web, "photos")).filter((x) => /\.(jpe?g|png|webp)$/.test(x))) {
  const from = join(web, "photos", f), name = f.replace(/\.\w+$/, ""), data = readFileSync(from), print = createHash("sha256").update(data).update(`${WIDTHS} 80`).digest("hex").slice(0, 16), meta = await sharp(data).metadata();
  photos.set(name, { w: meta.width, h: meta.height });
  for (const w of WIDTHS) { const kept = join(store, `${print}-${w}.webp`); if (!existsSync(kept)) await sharp(data).resize({ width: Math.min(w, meta.width) }).webp({ quality: 80, effort: 5, smartSubsample: true }).toFile(kept); cpSync(kept, join(site, "photos", `${name}-${w}.webp`)); }
  if (name === "hero-day") { const kept = join(store, `${print}-share.jpg`); if (!existsSync(kept)) await sharp(data).resize({ width: 1600, height: 900, fit: "cover", position: "bottom" }).jpeg({ quality: 80, mozjpeg: true }).toFile(kept); cpSync(kept, join(site, "photos/hero-day-1600.jpg")); }
}
/** Each photo has a day and a night. The one that is not on the screen is fetched later, by site.js. */
function photo(tag: string): string {
  const name = /src="([\w-]+)\.jpg"/.exec(tag)![1], p = photos.get(name); if (!p) throw new Error(`there is no photo ${name}`);
  const night = /class="[^"]*\bnight\b/.test(tag), hero = name.startsWith("hero"), wide = /hero|post/.test(name) ? "100vw" : "(max-width: 900px) 100vw, 50vw", set = WIDTHS.map((w) => `/photos/${name}-${w}.webp ${w}w`).join(", ");
  return tag.replace(/src="[^"]+"/, `${night ? "data-" : ""}src="/photos/${name}-1600.webp" ${night ? "data-" : ""}srcset="${set}" sizes="${wide}" width="${p.w}" height="${p.h}"${hero ? night ? "" : ' fetchpriority="high"' : ' loading="lazy"'} decoding="async"`);
}

// ---- pages ----
const all: string[] = [];
function write(m: Meta, cls: string, page: string, body: string): void {
  const html = top(m, v) + `<body data-page="${page}" class="${cls}">\n` + header(m, links) + body.trim() + "\n" + footer(links, v, m.name === "start" ? ["fit.js"] : m.name === "connect" ? ["try.js"] : []);
  if (/\sstyle="|<script>|\son\w+="/.test(html)) throw new Error(`${m.name}: no inline styles or scripts, the policy of the site forbids them`);
  mkdirSync(dirname(join(site, `${m.name}.html`)), { recursive: true }); writeFileSync(join(site, `${m.name}.html`), html); all.push(m.name);
}
const gb = (n: number) => `${(n / 1e9).toFixed(1)} GB`, model = new Map(KNOWN.map((m) => [m.id, m]));
/** {{model:qwen3.5-4b:name}}: names and sizes come from the list the program itself uses, so they cannot be out of date. */
const facts = (h: string) => h.replace(/\{\{model:([\w.-]+):(name|size|memory|number)\}\}/g, (_x, id: string, what: string) => { const m = model.get(id); if (!m) throw new Error(`no model ${id}`); return what === "name" ? m.name : what === "size" ? gb(m.bytes) : what === "number" ? (m.bytes / 1e9).toFixed(1) : `${m.memoryGB} GB`; })
  .replaceAll("{{github}}", links.github).replaceAll("{{x}}", links.x).replace(/<img [^>]*src="[\w-]+\.jpg"[^>]*>/g, photo);
for (const f of readdirSync(join(web, "pages")).filter((x) => x.endsWith(".html"))) {
  const t = readFileSync(join(web, "pages", f), "utf8"), m = /^<!--page (.*?) \| (.*?) \| (.*?)-->\n/.exec(t); if (!m) throw new Error(`${f} has no first line`);
  const name = f.slice(0, -5);
  write({ name, title: m[1], desc: m[2] }, name === "index" ? "home" : `sub ${m[3]}`, name === "index" ? "home" : name, facts(t.slice(m[0].length)));
}

// ---- docs, from the same files that lie in the repository ----
const DOCS = [["start", "Start", "Basics"], ["models", "The model shelf", "Basics"], ["speed", "How fast it is", "Basics"], ["limits", "What it does not do", "Basics"], ["connect", "Connect Nefas", "Build"], ["code", "Call it from your code", "Build"], ["phone", "How the phone connects", "Under the floor"], ["security", "Protection", "Under the floor"]] as const;
const md = new MarkdownIt({ html: false, linkify: false, typographer: false }), slug = (t: string) => t.toLowerCase().replace(/<[^>]+>|&\w+;/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
md.renderer.rules.fence = (l, i) => { const [lang = ""] = l[i].info.trim().split(/\s+/); return `<div class="codebox"><div class="cap"><b>${{ sh: "Terminal", js: "JavaScript", json: "JSON", html: "HTML" }[lang] ?? "Text"}</b><button type="button" class="copy" data-c="${plain(l[i].content.trimEnd())}">Copy</button></div>\n<pre>${colour(l[i].content.trimEnd(), lang)}</pre></div>\n`; };
md.renderer.rules.table_open = () => '<table class="tbl">\n'; md.renderer.rules.bullet_list_open = () => '<ul class="dots">\n';
function colour(t: string, lang: string): string {
  const re = lang === "js" || lang === "html" ? /("(?:[^"\\]|\\.)*")|(\/\/[^\n]*)|\b(import|from|const|for|await|of|new|if|try|catch|instanceof|break)\b/g : lang === "json" ? /("(?:[^"\\]|\\.)*"(?=\s*:))|("(?:[^"\\]|\\.)*")/g : /("(?:[^"\\]|\\.)*"|'[^']*')|(#[^\n]*)|(?<=^|\n)(curl|npx|npm|export|PORT)\b/g;
  let o = "", at = 0;
  for (const m of t.matchAll(re)) { const c = lang === "json" ? (m[1] ? "k" : "s") : m[1] ? "s" : m[2] ? "c" : "k"; o += plain(t.slice(at, m.index)) + `<span class="${c}">${plain(m[0])}</span>`; at = m.index + m[0].length; }
  return o + plain(t.slice(at));
}
const menu = (cur: string) => { const g = new Map<string, string[]>(); for (const [n, t, k] of DOCS) g.set(k, [...(g.get(k) ?? []), `<li><a${n === cur ? ' class="cur"' : ""} href="/docs/${n}">${t}</a></li>`]); g.get("Basics")!.unshift(`<li><a${cur === "" ? ' class="cur"' : ""} href="/docs">How Nefas works</a></li>`); return `<aside class="docs-nav"><div>${[...g].map(([k, l]) => `<h4>${k}</h4><ul>${l.join("")}</ul>`).join("")}</div></aside>`; };
function doc(name: string, text: string, next: readonly [string, string] | null): string {
  const l = md.parse(text.replace(/\]\((\w+)\.md(#[\w-]+)?\)/g, "](/docs/$1$2)").replace(/\]\(\.\.\/([^)]+)\)/g, (_m, f) => `](${links.github.replace(/\/$/, "")}/blob/main/${f})`), {}), heads: [string, string][] = [];
  for (const [i, t] of l.entries()) if (t.type === "heading_open" && t.tag === "h2") { const says = md.renderer.renderInline(l[i + 1].children!, {} as never, {}), id = slug(says); t.attrSet("id", id); heads.push([id, says]); }
  const lead = l.findIndex((t) => t.type === "paragraph_open"); if (lead === 3) l[lead].attrSet("class", "lead");
  return `<main><div class="wrap docs-grid">${menu(name)}<article class="prose">${md.renderer.render(l, md.options, {})}${next ? `<div class="next-prev"><a href="/docs/${next[0]}"><small>Next</small>${next[1]}</a></div>` : ""}</article><aside class="docs-toc" data-spy><h4>On this page</h4>${heads.map(([id, t], i) => `<a${i ? "" : ' class="on"'} href="#${id}">${t}</a>`).join("")}</aside></div></main>`;
}
for (const [i, [n, t]] of DOCS.entries()) { const text = readFileSync(join(root, "docs", `${n}.md`), "utf8"), first = /\n\n([^#\n|`-][^\n]+)/.exec(text)![1].replace(/[`*]|\[([^\]]+)\]\([^)]+\)/g, "$1"); write({ name: `docs/${n}`, title: `${t}. Nefas docs.`, desc: plain(first.slice(0, 200)) }, "sub p-docs", "docs", doc(n, text, DOCS[i + 1] ? [DOCS[i + 1][0], DOCS[i + 1][1]] : null)); }
write({ name: "docs", title: "Docs. How Nefas works.", desc: "How Nefas works, where things are kept on your computer, and every command." }, "sub p-docs", "docs", doc("", readFileSync(join(web, "pages/docs.md"), "utf8"), ["start", "Start"]));

// ---- the phone page and the wallet page: their own frame, nothing around them ----
const small = (title: string, css: string, body: string, more = "") => `<!doctype html>\n<html lang="en" data-theme="light">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">\n<title>${title}</title>\n<meta name="robots" content="noindex">\n<meta name="color-scheme" content="light dark">\n<link rel="icon" href="/mark.svg" type="image/svg+xml">\n${more}<script src="${v("early.js")}"></script>\n<link rel="stylesheet" href="${css}">\n</head>\n${body}\n</html>\n`;
writeFileSync(join(site, "phone.html"), small("Nefas", v("app/phone.css"), `<body><div id="nefas"></div><script type="module" src="${v("app/phone.js")}"></script></body>`, '<meta name="apple-mobile-web-app-title" content="Nefas">\n<meta name="mobile-web-app-capable" content="yes">\n<meta name="theme-color" content="#0D0D0D">\n<link rel="apple-touch-icon" href="/icon-180.png">\n<link rel="manifest" href="/phone.webmanifest">\n'));
mkdirSync(join(site, "phone"), { recursive: true });
writeFileSync(join(site, "phone/wallet.html"), small("Nefas wallet check", v("app/phone.css"), `<body><div class="alone"><i class="beam"></i><div><span class="brand" role="img" aria-label="Nefas"><i class="mark"></i></span><h1 id="title">One moment.</h1><p id="says">Asking the relay what is needed.</p><div class="acts"><button type="button" class="btn btn-sun" id="go" hidden><span>Connect the wallet</span></button><a class="btn btn-sun" id="open" hidden><span>Open in Phantom</span></a></div></div></div><script src="${v("wallet.js")}" defer></script></body>`));

// ---- the window itself, playing back a recording (tools/inside.ts makes it) ----
cpSync(join(web, "inside/record.json"), join(site, "app/record.json"));
const INSIDE = "Look inside Nefas before you install it. The real window, with answers a model on a laptop gave to real questions, about real files.";
writeFileSync(join(site, "inside.html"), small("Look inside Nefas.", v("app/inside.css"), `<body><h1 class="unseen">Look inside Nefas</h1><div id="nefas" data-record="${v("app/record.json")}"><noscript>This page needs JavaScript.</noscript></div><script type="module" src="${v("app/inside.js")}"></script></body>`, `<meta name="description" content="${INSIDE}">\n<meta property="og:title" content="Look inside Nefas.">\n<meta property="og:description" content="${INSIDE}">\n<meta property="og:image" content="https://nefas.app/photos/hero-day-1600.jpg">\n<meta name="twitter:card" content="summary_large_image">\n<link rel="canonical" href="https://nefas.app/inside">\n`).replace('<meta name="robots" content="noindex">\n', ""));
all.push("inside");

// ---- updates and what search engines want ----
const text = readFileSync(join(web, "updates.json"), "utf8"), updates = readUpdates(text);
writeFileSync(join(site, "updates.json"), text); writeFileSync(join(out, "links.json"), JSON.stringify(links));
for (const u of updates) if (u.picture && !photos.has(`${u.picture}-day`)) throw new Error(`${u.id}: there is no photo ${u.picture}-day`);
writeFileSync(join(site, "robots.txt"), "User-agent: *\nAllow: /\nSitemap: https://nefas.app/sitemap.xml\n");
writeFileSync(join(site, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${all.filter((n) => n !== "404").map((n) => `<url><loc>https://nefas.app/${n === "index" ? "" : n}</loc></url>`).join("\n")}\n</urlset>\n`);
for (const n of all) for (const [, to] of readFileSync(join(site, `${n}.html`), "utf8").matchAll(/href="\/([^"#?]*)/g)) if (to && to !== "updates.xml" && !existsSync(join(site, `${to}.html`)) && !existsSync(join(site, to))) throw new Error(`${n} links to /${to}, which is not there`);

console.log(`${all.length} pages, ${photos.size} photos`);
