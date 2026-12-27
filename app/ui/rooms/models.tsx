// The model shelf: what is here, what fits, and bringing more.
import { useState } from "preact/hooks";
import { Button, Icon, Loading, Menu, running, Sheet, stopLoad, Sure } from "../bits.tsx";
import { tilde, attempt, freshHouse, gb, oops, toast, useShared } from "../state.ts";
import { drop, post } from "../talk.ts";
import type { ModelRow } from "../types.ts";

const FIT = { good: "Fits well", slow: "Works, slowly", "too-big": "Too big for this computer", "no-room": "No room on the disk" };
interface Found { repo: string; licence: string; files: { file: string; bytes: number }[] }

export function Models() {
  const s = useShared(), h = s.house!, c = h.machine, [bin, setBin] = useState<ModelRow | null>(null), [own, setOwn] = useState(false);
  const here = h.models.filter((m) => m.here), rest = h.models.filter((m) => !m.here);
  const row = (m: ModelRow) => {
    const l = m.here ? undefined : s.loads[m.id], el = m.here ? s.loads[m.id] : undefined, on = running(l);
    return <li key={m.id} class={`model${m.id === h.model ? " cur" : ""}${m.fit === "too-big" ? " dim" : ""}`}>
      <div class="m-name"><b>{m.name}</b><small>{m.own ? "Added by you" : m.maker}</small></div>
      <p>{m.says || (m.path && tilde(m.path))}{m.sees && <span class="eyes">{m.eyes ? " It can see pictures." : ""}</span>}</p>
      <div class="m-size"><b>{gb(m.bytes)}</b><small>{m.own && !m.memoryGB ? "" : `${m.memoryGB} GB memory`}</small></div>
      <div class="m-fit" title={m.why}><i class={`fit ${m.fit}`} />{m.here ? (m.id === h.model ? "In use" : "Here") : m.id === h.pick ? "Fits best" : FIT[m.fit]}</div>
      <div class="acts">{m.here ? <>{m.id !== h.model && <Button small kind="sun" onClick={attempt(async () => { await post("/model", { id: m.id, wake: true }); await freshHouse(); })}>Use it</Button>}{m.sees && !m.eyes && !running(el) && <Button small onClick={attempt(() => post(`/models/${encodeURIComponent(m.id)}/bring`, { eyes: true }))}>Add eyes, {gb(m.eyesBytes)}</Button>}
        <Menu says="More" right face={<Icon is="more" />}>{(shut) => <>{m.from && <a href={m.from} target="_blank" rel="noopener noreferrer">Where it comes from<small>{m.licence}</small></a>}<button type="button" onClick={() => { shut(); setBin(m); }}>{m.path ? "Take it off the shelf" : "Delete from this computer"}</button></>}</Menu></>
        : on ? <Button small onClick={() => stopLoad(m.id)}>Stop</Button> : <><Button small kind={m.id === h.pick ? "sun" : "line"} disabled={m.fit === "no-room"} onClick={attempt(() => post(`/models/${encodeURIComponent(m.id)}/bring`))}>{l?.state === "stopped" ? "Go on" : "Download"}</Button>{m.from && <Menu says="More" right face={<Icon is="more" />}>{() => <a href={m.from} target="_blank" rel="noopener noreferrer">Where it comes from<small>{m.licence}</small></a>}</Menu>}</>}</div>
      {(on || l?.state === "failed" || (l?.state === "stopped" && !m.here)) && <div class="m-load"><Loading l={l!} /></div>}{running(el) && <div class="m-load"><Loading l={el!} says="Its eyes" /></div>}
    </li>;
  };
  return <><header class="top"><div><h1>Models</h1><p class="say">This computer: {c.chip}, {c.memoryGB} GB memory{c.graphics && !c.graphics.shared ? `, ${c.graphics.name} with ${c.graphics.memoryGB} GB` : ""}, {c.freeGB} GB free on the disk.</p></div><Button icon="plus" onClick={() => setOwn(true)}>Add your own</Button></header>
    {here.length > 0 && <section class="block"><h2>On this computer</h2><ul class="models">{here.map(row)}</ul></section>}
    <section class="block"><h2>{here.length ? "More to get" : "Pick the first one"}</h2><p class="hush">Open models with their refusals taken out by the people named under them. Bigger ones answer better and need more memory. Every download is checked before it is used.</p><ul class="models">{rest.map(row)}</ul></section>
    {bin && <Sure title={bin.path ? `Take ${bin.name} off the shelf?` : `Delete ${bin.name}?`} says={bin.path ? "The file itself stays where it is." : `This frees ${gb(bin.bytes + (bin.eyes ? bin.eyesBytes : 0))}. You can download it again.`} yes={bin.path ? "Take it off" : "Delete it"} shut={() => setBin(null)} does={async () => { await drop(`/models/${encodeURIComponent(bin.id)}`); await freshHouse(); }} />}
    {own && <Own shut={() => setOwn(false)} />}</>;
}
export function Own({ shut }: { shut: () => void }) {
  const [t, setT] = useState(""), [f, setF] = useState<Found | null>(null), [busy, setBusy] = useState(false), disk = /^[~/\\]|^[A-Za-z]:\\/.test(t.trim());
  const go = async () => { setBusy(true); try { if (disk) { await post("/models/own", { path: t.trim() }); await freshHouse(); toast("It stands on the shelf now."); shut(); } else setF(await post<Found>("/models/look", { address: t.trim() })); } catch (e) { oops(e); } setBusy(false); };
  return <Sheet title="Add your own model" shut={shut} wide><p class="say">Any GGUF file works: one on your disk, or one on Hugging Face. Nefas cannot tell you how good or how honest a stranger's model is.</p>
    <form class="path-row" onSubmit={(e) => { e.preventDefault(); void go(); }}><input value={t} onInput={(e) => { setT(e.currentTarget.value); setF(null); }} placeholder="huggingface.co/name/model or /Users/you/model.gguf" aria-label="Where the model is" spellcheck={false} /><Button kind="sun" type="submit" busy={busy} disabled={!t.trim()}>{disk ? "Add it" : "Look"}</Button></form>
    {f && <><p class="hush">{f.repo}{f.licence ? `, licence ${f.licence}` : ", no licence named"}. Q4_K_M is a good middle between size and quality.</p><ul class="folders">{f.files.map((x) => <li key={x.file}><button type="button" onClick={() => { post<{ id: string }>("/models/own", { address: t.trim(), file: x.file }).then(async (m) => { await post(`/models/${encodeURIComponent(m.id)}/bring`); await freshHouse(); shut(); }).catch(oops); }}><Icon is="save" size={16} />{x.file}<small>{gb(x.bytes)}</small></button></li>)}</ul></>}
  </Sheet>;
}
