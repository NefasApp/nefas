// Answers shown well: lists, tables, code and maths. The text of a model never becomes HTML: every piece is built as an
// element of its own, links only lead to web addresses, and pictures in an answer are named but never fetched.
import MarkdownIt from "markdown-it";
import { Fragment, type ComponentChildren, type VNode } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { Copy, Tool } from "./bits.tsx";
import { saveAs } from "./talk.ts";
import type { Source } from "./types.ts";

type Token = ReturnType<InstanceType<typeof MarkdownIt>["parse"]>[number];
interface Node { t: Token; kids: Node[] }
const md = new MarkdownIt({ html: false, linkify: true, breaks: false });
md.linkify.set({ fuzzyLink: false, fuzzyEmail: false });

// maths: $…$, $$…$$, \(…\) and \[…\]
md.inline.ruler.before("escape", "maths", (s, silent) => {
  const at = s.pos, src = s.src;
  const take = (open: string, close: string, show: boolean): boolean => {
    if (!src.startsWith(open, at)) return false;
    const from = at + open.length, to = src.indexOf(close, from);
    if (to <= from) return false;
    const x = src.slice(from, to);
    // "$5 and $10" is money
    if (open === "$" && (/^\s|\s$/.test(x) || /^\d/.test(src.slice(to + 1)) || x.includes("\n\n") || (/^[\d.,]+\s/.test(x) && !/[\\^_=+*/<>]/.test(x)))) return false;
    if (!silent) { const t = s.push("maths", "", 0); t.content = x; t.meta = { show }; }
    s.pos = to + close.length;
    return true;
  };
  return take("$$", "$$", true) || take("\\[", "\\]", true) || take("\\(", "\\)", false) || take("$", "$", false);
});
md.block.ruler.before("fence", "maths_block", (s, line, end, silent) => {
  const start = s.bMarks[line] + s.tShift[line], first = s.src.slice(start, s.eMarks[line]).trim();
  const close = first.startsWith("$$") ? "$$" : first.startsWith("\\[") ? "\\]" : "";
  if (!close) return false;
  let body = first.slice(2), n = line, over = false;
  if (body.trimEnd().endsWith(close) && body.trim() !== "") { body = body.trimEnd().slice(0, -2); over = true; }
  while (!over && ++n < end) { const l = s.src.slice(s.bMarks[n] + s.tShift[n], s.eMarks[n]); if (l.trimEnd().endsWith(close)) { body += `\n${l.trimEnd().slice(0, -2)}`; over = true; } else body += `\n${l}`; }
  if (!over) return false;
  if (silent) return true;
  const t = s.push("maths", "", 0); t.content = body.trim(); t.meta = { show: true }; t.block = true;
  s.line = n + 1;
  return true;
});

function tree(list: Token[]): Node[] {
  const root: Node[] = [], stack: Node[][] = [root];
  for (const t of list) {
    if (t.nesting === 1) { const n = { t, kids: [] }; stack.at(-1)!.push(n); stack.push(n.kids); }
    else if (t.nesting === -1) { if (stack.length > 1) stack.pop(); }
    else stack.at(-1)!.push({ t, kids: t.children ? tree(t.children) : [] });
  }
  return root;
}

let katex: Promise<{ render: (x: string, at: HTMLElement, o: object) => void }> | null = null;
function Maths({ x, show }: { x: string; show: boolean }) {
  const at = useRef<HTMLSpanElement>(null);
  useEffect(() => { let here = true; (katex ??= import("./maths.ts").then((m) => m.default)).then((k) => { if (here && at.current) { at.current.textContent = ""; k.render(x, at.current, { displayMode: show, throwOnError: false, errorColor: "currentColor", trust: false, maxSize: 30, maxExpand: 300, strict: "ignore" }); } }).catch(() => {}); return () => { here = false; }; }, [x, show]);
  return <span class={show ? "maths show" : "maths"} ref={at}>{x}</span>;
}

interface Hast { type: string; value?: string; properties?: { className?: string[] }; children?: Hast[] }
const paint = (n: Hast): ComponentChildren => (n.type === "text" ? n.value : n.children ? <span class={n.properties?.className?.join(" ")}>{n.children.map(paint)}</span> : null);
let colours: Promise<(lang: string, code: string) => Hast | null> | null = null;
function Code({ code, lang, live }: { code: string; lang: string; live?: boolean }) {
  const [is, setIs] = useState<Hast | null>(null);
  useEffect(() => { if (live || code.length > 60_000) return; let here = true; (colours ??= import("./colours.ts").then((m) => m.default)).then((f) => { if (here) setIs(f(lang, code)); }).catch(() => {}); return () => { here = false; }; }, [code, lang, live]);
  return <div class="code"><header><span>{lang || "text"}</span><Copy text={code} says="Copy this" /></header><pre tabIndex={0}><code>{is ? is.children!.map(paint) : code}</code></pre></div>;
}
function Table({ n, ctx }: { n: Node; ctx: Ctx }) {
  const at = useRef<HTMLTableElement>(null);
  const save = () => { const q = (s: string) => { const t = /^[=+@\t\r-]/.test(s) && !/^-?[\d.,\s]+$/.test(s) ? `'${s}` : s; return /[",\n]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t; }; saveAs(new Blob(["\ufeff" + [...at.current!.rows].map((r) => [...r.cells].map((c) => q(c.innerText.trim())).join(",")).join("\r\n")], { type: "text/csv" }), "table.csv"); };
  return <div class="table"><Tool icon="save" says="Save as a table file" onClick={save} /><div class="table-in" tabIndex={0}><table ref={at}>{n.kids.map((k) => one(k, ctx))}</table></div></div>;
}

interface Ctx { sources?: Source[] | null; onSource?: (s: Source) => void; live?: boolean; last?: Token }
const TAGS: Record<string, string> = { paragraph_open: "p", bullet_list_open: "ul", ordered_list_open: "ol", list_item_open: "li", blockquote_open: "blockquote", strong_open: "strong", em_open: "em", s_open: "s", thead_open: "thead", tbody_open: "tbody", tr_open: "tr", th_open: "th", td_open: "td" };
let nth = 0;
function one(n: Node, ctx: Ctx): ComponentChildren {
  const { t } = n, kids = () => n.kids.map((k) => one(k, ctx)), k = nth++;
  switch (t.type) {
    case "inline": return <Fragment key={k}>{kids()}</Fragment>;
    case "text": return cited(t.content, ctx);
    case "softbreak": return "\n";
    case "hardbreak": return <br key={k} />;
    case "code_inline": return <code key={k}>{t.content}</code>;
    case "maths": return <Maths key={k} x={t.content} show={!!(t.meta as { show?: boolean } | null)?.show} />;
    case "fence": case "code_block": return <Code key={`c${t.map?.[0]}`} code={t.content.replace(/\n$/, "")} lang={t.info.trim().split(/\s+/)[0].slice(0, 20)} live={ctx.live && t === ctx.last} />;
    case "hr": return <hr key={k} />;
    case "heading_open": { const H = `h${Math.min(6, Number(t.tag[1]) + 2)}` as "h3"; return <H key={k}>{kids()}</H>; }
    case "table_open": return <Table key={`t${t.map?.[0]}`} n={n} ctx={ctx} />;
    case "link_open": { const to = String(t.attrGet("href") ?? ""); return /^(https?:|mailto:)/i.test(to) ? <a key={k} href={to} target="_blank" rel="noopener noreferrer nofollow" title={to}>{kids()}</a> : <Fragment key={k}>{kids()}</Fragment>; }
    case "image": return <span key={k} class="nopic">[Picture: {t.content || "no name"}]</span>;
    case "paragraph_open": if (t.hidden) return <Fragment key={k}>{kids()}</Fragment>;
  }
  const T = TAGS[t.type] as "p" | undefined;
  if (!T) return n.kids.length ? <Fragment key={k}>{kids()}</Fragment> : t.content || null;
  const more = t.type === "ordered_list_open" && t.attrGet("start") ? { start: Number(t.attrGet("start")) } : /^t[hd]_open$/.test(t.type) && /right|center/.test(String(t.attrGet("style"))) ? { class: String(t.attrGet("style")).includes("right") ? "ar" : "ac" } : {};
  return <T key={k} {...more}>{kids()}</T>;
}
/** [2] in an answer opens the place it came from. */
function cited(s: string, ctx: Ctx): ComponentChildren {
  if (!ctx.sources?.length || !s.includes("[")) return s;
  return s.split(/(\[\d{1,3}(?:\s*,\s*\d{1,3})*\])/g).map((p, i) => {
    if (i % 2 === 0) return p;
    const found = p.match(/\d+/g)!.map((d) => ctx.sources!.find((x) => x.n === Number(d))).filter((x): x is Source => !!x);
    return found.length ? found.map((x) => <button type="button" class="cite" key={`${i}-${x.n}`} title={`${x.title}${x.page ? `, page ${x.page}` : ""}`} onClick={() => ctx.onSource?.(x)}>{x.n}</button>) : p;
  });
}

export function Words({ text, sources, onSource, live }: { text: string } & Ctx): VNode {
  const body = useMemo(() => { nth = 0; const list = md.parse(text, {}); return tree(list).map((n) => one(n, { sources, onSource, live, last: list.at(-1) })); }, [text, sources, live]);
  return <div class="words">{body}</div>;
}
