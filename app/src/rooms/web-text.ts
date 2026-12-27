// Getting the readable words out of a web page. No scripts are run and nothing is loaded.

export const strip = (h: string) => unescapeHtml(h.slice(0, 20_000).replace(/<[^<>]{0,2000}>/g, " ")).replace(/\s+/g, " ").trim();
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "-", mdash: "-", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", copy: "©", euro: "€", pound: "£", deg: "°" };
export const unescapeHtml = (s: string) => s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (m, e: string) => {
  if (e[0] !== "#") return NAMED[e.toLowerCase()] ?? m;
  const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 31 && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : " ";
});

const RAW = new Set(["script", "style", "noscript", "template", "svg", "iframe", "math", "object"]), ASIDE = new Set(["nav", "footer", "header", "form", "aside", "select", "button"]), VOID = new Set(["br", "img", "hr", "input", "meta", "link", "source", "wbr", "area", "base", "col", "embed", "track"]);
const BREAK = new Set(["br", "p", "div", "li", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "section", "article", "ul", "ol", "table", "blockquote", "pre", "dt", "dd"]);
const HIDDEN = /\shidden(?=[\s=]|$)|display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?![.\d])|aria-hidden\s*=\s*["']?true/i;

/** The readable words of a page. Scripts, menus and hidden parts are left out. It walks through the page once, so that no page, however odd, can keep it busy. */
export function readable(html: string): { title: string; text: string } {
  const low = html.replace(/[A-Z]/g, (c) => c.toLowerCase());
  const first = walk(html, low, true);
  let text = first.text;
  // some pages put everything inside a form or a header that is never closed: then the careful way finds almost nothing
  if (text.length < 200) { const wide = walk(html, low, false).text; if (wide.length > text.length * 4 + 200) text = wide; }
  return { title: strip(first.title).slice(0, 300), text };
}

function walk(html: string, low: string, choosy: boolean): { title: string; text: string } {
  const all: string[] = [], main: string[] = [];
  let title = "", at = 0, inMain = 0, skip = "", deep = 0;
  const put = (t: string) => { if (skip || !t) return; all.push(t); if (inMain > 0) main.push(t); };
  while (at < html.length) {
    const lt = html.indexOf("<", at);
    if (lt < 0) { put(html.slice(at)); break; }
    put(html.slice(at, lt));
    if (low.startsWith("<!--", lt)) { const e = html.indexOf("-->", lt + 4); if (e < 0) break; at = e + 3; continue; }
    const m = low.slice(lt, lt + 24).match(/^<(\/?)([a-z][a-z0-9]*)/);
    if (!m) { if (/^<[!?]/.test(low.slice(lt, lt + 2))) { const e = html.indexOf(">", lt); if (e < 0) break; at = e + 1; } else { put("<"); at = lt + 1; } continue; }
    const gt = html.indexOf(">", lt);
    if (gt < 0) break;
    const name = m[2], close = m[1] === "/", bare = VOID.has(name) || html[gt - 1] === "/";
    at = gt + 1;
    if (!close && RAW.has(name)) { if (html[gt - 1] === "/") continue; const e = low.indexOf(`</${name}`, at); if (e < 0) break; const g = html.indexOf(">", e); if (g < 0) break; at = g + 1; put(" "); continue; }
    if (!close && name === "title") { const e = low.indexOf("</title", at); if (e < 0) break; if (!title) title = html.slice(at, Math.min(e, at + 400)); const g = html.indexOf(">", e); if (g < 0) break; at = g + 1; continue; }
    if (skip) { if (name === skip) { deep += close ? -1 : bare ? 0 : 1; if (deep <= 0) skip = ""; } continue; }
    if (!close && !bare && ((choosy && ASIDE.has(name)) || HIDDEN.test(html.slice(lt + name.length + 1, Math.min(gt, lt + 2000))))) { skip = name; deep = 1; continue; }
    if (name === "main" || name === "article") inMain = Math.max(0, inMain + (close ? -1 : 1));
    put(BREAK.has(name) ? (name === "li" && !close ? "\n- " : "\n") : " ");
  }
  const tidy = (l: string[]) => unescapeHtml(l.join("")).replace(/[\u200b-\u200f\u2060-\u2064\u202a-\u202e\ufeff]/g, "").replace(/[ \t\u00a0\r]+/g, " ").split("\n").map((x) => x.trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const a = tidy(main);
  return { title, text: a.length >= 40 ? a : tidy(all) };
}
