// Small pieces every room uses.
import type { ComponentChildren, JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { gb, left, oops } from "./state.ts";
import { post, shown } from "./talk.ts";
import type { Load } from "./types.ts";

const PATHS: Record<string, string> = {
  send: "M3 12h17M13 5l7 7-7 7", stop: "M6 6h12v12H6z", plus: "M12 4v16M4 12h16", close: "M5 5l14 14M19 5L5 19", more: "M5 12h.01M12 12h.01M19 12h.01",
  find: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM15.5 15.5 21 21", moon: "M20.5 14.200A8.600 8.600 0 0 1 9.800 3.5a8.600 8.600 0 1 0 10.700 10.700Z",
  sun: "M12 7.600a4.400 4.400 0 1 0 0 8.800 4.400 4.400 0 0 0 0-8.800ZM12 2v2.400M12 19.600V22M2 12h2.400M19.600 12H22M4.900 4.900l1.700 1.700M17.400 17.400l1.700 1.700M19.100 4.900l-1.700 1.700M6.600 17.400l-1.700 1.700",
  set: "M4 7h9M17 7h3M4 17h3M11 17h9M13 4.5v5h4v-5zM7 14.5v5h4v-5z", down: "M6 9l6 6 6-6", right: "M9 6l6 6-6 6", left: "M15 6l-6 6 6 6", up: "M12 20V5M5 12l7-7 7 7",
  copy: "M8 8h12v12H8zM16 8V4H4v12h4", again: "M4 12a8 8 0 1 0 2.600-5.900M4 4v5h5", edit: "M4 20h4L20 8l-4-4L4 16zM13.5 6.5l4 4", bin: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5",
  save: "M12 4v11M6 10l6 6 6-6M4 20h16", folder: "M3 6h7l2 3h9v11H3z", file: "M6 3h8l4 4v14H6zM14 3v4h4", mic: "M9 4h6v9H9zM5.5 11v1.5a6.5 6.5 0 0 0 13 0V11M12 19v3", sound: "M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12",
  picture: "M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15.5 8.5h.01", web: "M3 12h18M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 3c3 3 3.5 6 3.5 9s-.5 6-3.5 9c-3-3-3.5-6-3.5-9S9 6 12 3", yes: "M4 12.5 10 18 20 6", list: "M4 6h16M4 12h16M4 18h16", out: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6", two: "M4 5h7v14H4zM13 5h7v14h-7z",
};
export const Icon = ({ is, size = 18 }: { is: keyof typeof PATHS | string; size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={is === "more" ? 2.6 : 1.7} stroke-linecap={is === "more" ? "square" : "butt"} aria-hidden="true"><path d={PATHS[is]} /></svg>;

type BP = Omit<JSX.IntrinsicElements["button"], "icon"> & { kind?: "sun" | "line" | "plain"; icon?: string; small?: boolean; busy?: boolean };
export function Button({ kind = "line", icon, small, busy, children, class: c, ...p }: BP) { return <button type="button" {...p} disabled={!!p.disabled || busy} class={`btn btn-${kind}${small ? " small" : ""} ${c ?? ""}`}>{icon && <Icon is={icon} size={small ? 15 : 17} />}{children && <span>{children}</span>}</button>; }
export const Tool = ({ icon, says, ...p }: { icon: string; says: string } & Omit<JSX.IntrinsicElements["button"], "icon">) => <button type="button" {...p} class={`tool ${p.class ?? ""}`} aria-label={says} title={says}><Icon is={icon} size={17} /></button>;

export function Switch({ on, says, flip, hint, disabled }: { on: boolean; says: ComponentChildren; hint?: ComponentChildren; flip: (on: boolean) => void; disabled?: boolean }) {
  return <label class={`switch${disabled ? " off" : ""}`}><span><b>{says}</b>{hint && <small>{hint}</small>}</span><input type="checkbox" role="switch" checked={on} disabled={disabled} onChange={(e) => flip(e.currentTarget.checked)} /><i /></label>;
}
export function Pick<T extends string>({ now, of, pick, says }: { now: T; of: readonly (readonly [T, string])[]; pick: (v: T) => void; says: string }) {
  return <div class="pickone" role="radiogroup" aria-label={says}>{of.map(([v, t]) => <button type="button" key={v} role="radio" aria-checked={v === now} class={v === now ? "on" : ""} onClick={() => pick(v)}>{t}</button>)}</div>;
}
/** A menu that opens under its button. */
export function Menu({ face, says, children, right, up, class: c }: { face: ComponentChildren; says: string; children: (shut: () => void) => ComponentChildren; right?: boolean; up?: boolean; class?: string }) {
  const [open, setOpen] = useState(false), at = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: Event) => { if (!at.current?.contains(e.target as Node)) setOpen(false); }, esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    addEventListener("pointerdown", off); addEventListener("keydown", esc);
    return () => { removeEventListener("pointerdown", off); removeEventListener("keydown", esc); };
  }, [open]);
  return <div class={`menu-at ${c ?? ""}`} ref={at}><button type="button" class="menu-face" aria-label={says} title={says} aria-expanded={open} onClick={() => setOpen(!open)}>{face}</button>{open && <div class={`menu${right ? " to-right" : ""}${up ? " upward" : ""}`}>{children(() => setOpen(false))}</div>}</div>;
}
export function Sheet({ title, shut, children, wide }: { title: string; shut: () => void; children: ComponentChildren; wide?: boolean }) {
  const at = useRef<HTMLDivElement>(null);
  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === "Escape") shut(); }; addEventListener("keydown", esc); at.current?.querySelector<HTMLElement>("input,textarea,button.btn")?.focus(); return () => removeEventListener("keydown", esc); }, []);
  return <div class="over" onPointerDown={(e) => { if (e.target === e.currentTarget) shut(); }}><div class={`sheet${wide ? " wide" : ""}`} role="dialog" aria-label={title} ref={at}><header><h3>{title}</h3><Tool icon="close" says="Close" onClick={shut} /></header>{children}</div></div>;
}
export function Sure({ title, says, yes, shut, does }: { title: string; says: ComponentChildren; yes: string; shut: () => void; does: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  return <Sheet title={title} shut={shut}><p class="say">{says}</p><div class="acts"><Button kind="sun" busy={busy} onClick={() => { setBusy(true); does().then(shut, (e) => { setBusy(false); oops(e); }); }}>{yes}</Button><Button onClick={shut}>Leave it</Button></div></Sheet>;
}
export function Loading({ l, says }: { l: Load; says?: string }) {
  const p = l.all ? Math.min(1, l.have / l.all) : 0;
  return <div class="load"><div class="bar"><i style={{ transform: `scaleX(${Math.max(0.004, p)})` }} /></div>
    <div class="load-n"><span><b>{gb(l.have)}</b> of {gb(l.all)}</span><span>{l.state === "waiting" ? "Waiting for its turn" : l.state === "checking" ? "Checking the file" : l.state === "loading" ? [l.pace ? `${gb(l.pace)} a second` : "Starting", left(l)].filter(Boolean).join(", ") : l.state === "stopped" ? "Stopped. It goes on from here next time." : l.state === "done" ? "Done" : l.what}</span></div>
    {says && <p class="hush">{says}</p>}{l.state === "failed" && <p class="hush">{l.next}</p>}</div>;
}
export const stopLoad = (id: string) => void post(`/loads/${encodeURIComponent(id)}/stop`).catch(oops);
export const running = (l?: Load) => !!l && ["waiting", "loading", "checking"].includes(l.state);

/** A picture that lives in the house. */
export function Img({ path, alt, class: c, onClick }: { path: string; alt: string; class?: string; onClick?: () => void }) {
  const [src, setSrc] = useState("");
  useEffect(() => { let here = true; shown(path).then((u) => { if (here) setSrc(u); }, () => { if (here) setSrc(""); }); return () => { here = false; }; }, [path]);
  return src ? <img src={src} alt={alt} class={c} onClick={onClick} /> : <span class={`noimg ${c ?? ""}`} aria-label={alt} />;
}
/** Somebody without a picture gets a wall with their own cut of light on it. */
export function Face({ who, size = 44 }: { who: { id: string; name: string; face?: string | null }; size?: number }) {
  if (who.face) return <span class="face" style={{ width: `${size}px`, height: `${size}px` }}><Img path={`/characters/${who.id}/face?${who.face}`} alt={who.name} /></span>;
  let n = 0; for (const c of who.name) n = (n * 31 + c.charCodeAt(0)) % 997;
  const a = 10 + (n % 34), w = 26 + (n % 23), lean = (n % 2 ? 1 : -1) * (14 + (n % 17)), tone = ["f0", "f1", "f2", "f3"][n % 4];
  return <span class={`face ${tone}`} style={{ width: `${size}px`, height: `${size}px` }} aria-hidden="true"><svg viewBox="0 0 100 100" preserveAspectRatio="none"><polygon points={`${a + lean},0 ${a + lean + w},0 ${a + w},100 ${a},100`} /></svg><b style={{ fontSize: `${Math.round(size * 0.4)}px` }}>{who.name.trim()[0]?.toUpperCase()}</b></span>;
}
export const Mark = () => <span class="mark" aria-hidden="true" />;
export function Grow({ value, set, rows = 1, most = 14, ...p }: { value: string; set: (v: string) => void; rows?: number; most?: number } & Omit<JSX.IntrinsicElements["textarea"], "value" | "rows">) {
  const at = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { const t = at.current; if (!t) return; t.style.height = "auto"; const line = parseFloat(getComputedStyle(t).lineHeight) || 24; t.style.height = `${Math.min(t.scrollHeight, line * most + 24)}px`; }, [value]);
  return <textarea {...p} ref={at} rows={rows} value={value} onInput={(e) => set(e.currentTarget.value)} />;
}
export async function copy(text: string): Promise<void> { try { await navigator.clipboard.writeText(text); } catch { const t = document.createElement("textarea"); t.value = text; document.body.append(t); t.select(); document.execCommand("copy"); t.remove(); } }
export function Copy({ text, says = "Copy" }: { text: string | (() => string); says?: string }) {
  const [did, setDid] = useState(false);
  return <Tool icon={did ? "yes" : "copy"} says={did ? "Copied" : says} onClick={() => void copy(typeof text === "string" ? text : text()).then(() => { setDid(true); setTimeout(() => setDid(false), 1400); })} />;
}
