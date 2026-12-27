// The place an answer came from, opened next to the answer.
import { useEffect, useRef, useState } from "preact/hooks";
import { Button, Icon, Tool } from "../bits.tsx";
import { attempt, oops } from "../state.ts";
import { data, get, isFar, post } from "../talk.ts";
import type { Paper, Piece, Source } from "../types.ts";

/** Pieces overlap a little so that no sentence is cut in two. For reading, the double part is taken out again. */
const without = (a: string | undefined, b: string) => { if (a) for (let n = Math.min(240, a.length, b.length); n > 12; n--) if (a.endsWith(b.slice(0, n))) return b.slice(n); return b; };

export function Reader({ s, shut }: { s: Pick<Source, "kind" | "title" | "where" | "page" | "piece" | "paper" | "text">; shut: () => void }) {
  const [p, setP] = useState<(Paper & { pieces: Piece[] }) | null>(null), [url, setUrl] = useState(""), [asPage, setAsPage] = useState(false), hit = useRef<HTMLElement>(null);
  useEffect(() => { setP(null); setUrl(""); setAsPage(false); if (s.kind === "file" && s.paper && !isFar()) get<Paper & { pieces: Piece[] }>(`/papers/${s.paper}`).then(setP).catch(oops); }, [s.paper, s.kind]);
  useEffect(() => { hit.current?.scrollIntoView({ block: "center" }); }, [p, s.piece, asPage]);
  useEffect(() => { if (!p || !(p.kind === "picture" || asPage)) return; let u = "", here = true; data("GET", `/papers/${p.id}/file`).then((b) => { u = URL.createObjectURL(b); if (here) setUrl(u); }).catch(oops); return () => { here = false; if (u) URL.revokeObjectURL(u); }; }, [p, asPage]);
  const name = s.title.split("/").at(-1);
  if (s.kind === "web") return <aside class="reader"><header><Icon is="web" /><b>{s.title}</b><Tool icon="close" says="Close" onClick={shut} /></header><p class="path">{s.where}</p><div class="paper"><p>{s.text}</p></div><div class="acts"><a class="btn btn-line small" href={s.where} target="_blank" rel="noopener noreferrer nofollow"><span>Open the page itself</span></a></div></aside>;
  let page = -1;
  return <aside class="reader"><header><Icon is="file" /><b>{name}</b><Tool icon="close" says="Close" onClick={shut} /></header>
    {s.title !== name && <p class="path">{s.title}</p>}
    {!p ? <div class="paper"><p>{s.text}</p></div>
      : asPage && url ? <iframe class="pages" title={name} src={`${url}#page=${s.page ?? 1}`} />
      : <div class="paper">{p.kind === "picture" && url && <img src={url} alt={name} />}{p.pieces.map((x, i) => { const top = x.page !== page && p.pages > 1; page = x.page; const on = x.id === s.piece; return <div key={x.id}>{top && <h5>Page {x.page}</h5>}<p ref={on ? (hit as never) : undefined} class={on ? "hit" : ""}>{without(p.pieces[i - 1]?.page === x.page ? p.pieces[i - 1].text : undefined, x.text)}</p></div>; })}{!p.pieces.length && <p class="hush">{p.note ?? "There is no text in this file."}</p>}</div>}
    {p && <div class="acts">{p.kind === "pdf" && <Button small onClick={() => setAsPage(!asPage)}>{asPage ? "Show the words" : "Show the page"}</Button>}<Button small icon="out" onClick={attempt(() => post(`/papers/${p.id}/open`))}>Open the file</Button></div>}
  </aside>;
}
