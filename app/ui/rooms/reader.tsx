// The place an answer came from, opened next to the answer.
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { Button, Icon, Tool } from "../bits.tsx";
import { fitting, joined, marks, type Span } from "../lines.ts";
import { attempt, oops } from "../state.ts";
import { data, get, isFar, post } from "../talk.ts";
import type { Paper, Piece, Source } from "../types.ts";

/** The question and the answer a source was opened from. They say which lines of it matter. */
export interface From { question: string; answer: string; n: number }
type Full = Paper & { pieces: Piece[] };

/** Text with places marked in it. Marked lines that are whole become a block, a sentence inside a paragraph stays in it. */
function Marked({ text, at, piece }: { text: string; at: Span[]; piece?: Span }) {
  const out: ComponentChildren[] = [];
  let done = 0;
  for (const s of at) {
    const whole = s === piece || (s.from === 0 || text[s.from - 1] === "\n") && (s.to === text.length || text[s.to] === "\n");
    out.push(text.slice(done, s.from), <mark key={s.from} class={whole ? "hit" : "hit in"}>{text.slice(s.from, s.to)}</mark>);
    done = s.to + (whole && text[s.to] === "\n" ? 1 : 0);
  }
  return <p>{out}{text.slice(done)}</p>;
}

export function Reader({ s: next, from: nextFrom, shut }: { s: Pick<Source, "kind" | "title" | "where" | "page" | "piece" | "paper" | "text">; from?: From; shut: () => void }) {
  const [got, setGot] = useState<{ paper: number; p: Full | null } | null>(null), [url, setUrl] = useState(""), [asPage, setAsPage] = useState(false), box = useRef<HTMLElement>(null);
  const far = next.kind !== "file" || !next.paper || isFar(), ready = far || got?.paper === next.paper;
  // until the next file is here the one before stays, its name and its text together
  const last = useRef({ s: next, from: nextFrom });
  if (ready || !got) last.current = { s: next, from: nextFrom };
  const { s, from } = last.current, p = far || !got ? null : got.p;
  useEffect(() => { if (far) return; const paper = next.paper!; let here = true; const put = (p: Full | null) => { if (here) { setGot({ paper, p }); setUrl(""); setAsPage(false); } }; get<Full>(`/papers/${paper}`).then(put, (e) => { put(null); oops(e); }); return () => { here = false; }; }, [next.paper, far]);
  useLayoutEffect(() => { box.current?.querySelector(".hit")?.scrollIntoView({ block: "center" }); }, [p, s, asPage]);
  useEffect(() => { if (!p || !(p.kind === "picture" || asPage)) return; let u = "", here = true; data("GET", `/papers/${p.id}/file`).then((b) => { u = URL.createObjectURL(b); if (here) setUrl(u); else URL.revokeObjectURL(u); }).catch(oops); return () => { here = false; if (u) { URL.revokeObjectURL(u); setUrl(""); } }; }, [p, asPage]);
  const blocks = useMemo(() => (p ? joined(p.pieces, s.piece).map((b) => ({ ...b, at: b.hit ? marks(b.text, b.hit, from) : [] })) : []), [p, s, from]);
  // the piece alone, as a phone gets it, or when the file is not there any more
  const alone = useMemo(() => { const top = s.where && s.text.startsWith(`(${s.where})\n`) ? s.where.length + 3 : 0; return from && s.paper ? fitting(s.text, from.question, from.answer, from.n, { from: top, to: s.text.length }) : []; }, [s, from]);
  const name = s.title.split("/").at(-1);
  if (s.kind === "web") return <aside class="reader"><header><Icon is="web" /><b>{s.title}</b><Tool icon="close" says="Close" onClick={shut} /></header><p class="path">{s.where}</p><div class="paper"><p>{s.text}</p></div><div class="acts"><a class="btn btn-line small" href={s.where} target="_blank" rel="noopener noreferrer nofollow"><span>Open the page itself</span></a></div></aside>;
  return <aside class="reader" ref={box}><header><Icon is="file" /><b>{name}</b><Tool icon="close" says="Close" onClick={shut} /></header>
    {s.title !== name && <p class="path">{s.title}</p>}
    {!p ? <div class="paper" key="alone">{(ready || !!got) && <Marked text={s.text} at={alone} />}</div>
      : asPage && url ? <iframe class="pages" title={name} src={`${url}#page=${s.page ?? 1}`} />
      : <div class="paper" key={p.id}>{p.kind === "picture" && url && <img src={url} alt={name} />}{blocks.map((b, i) => <div key={i}>{p.pages > 1 && b.page !== blocks[i - 1]?.page && <h5>Page {b.page}</h5>}<Marked text={b.text} at={b.at} piece={b.hit} /></div>)}{!p.pieces.length && <p class="hush">{p.note ?? "There is no text in this file."}</p>}</div>}
    {p && <div class="acts">{p.kind === "pdf" && <Button small onClick={() => setAsPage(!asPage)}>{asPage ? "Show the words" : "Show the page"}</Button>}<Button small icon="out" onClick={attempt(() => post(`/papers/${p.id}/open`))}>Open the file</Button></div>}
  </aside>;
}
