// What the whole window knows, and the events that keep it fresh.
import { useEffect, useState } from "preact/hooks";
import { beats, get, isFar, patch, plain, type Trouble } from "./talk.ts";
import type { Character, Chat, Drawer, House, Load, Shelf } from "./types.ts";

export interface Shared { house: House | null; chats: Chat[]; drawers: Drawer[]; loads: Record<string, Load>; way: string[]; toast: { what: string; next: string; good?: boolean } | null; cut: boolean; out: boolean }
export const now: Shared = { house: null, chats: [], drawers: [], loads: {}, way: ["ask"], toast: null, cut: false, out: false };
let turns = 0;
const ears = new Set<() => void>();
export function set(o: Partial<Shared>): void { Object.assign(now, o); turns++; for (const e of ears) e(); }
/** What arrives between the drawing and the first listening is not lost: then it is drawn once more. */
export function useShared(): Shared { const [, turn] = useState(0), seen = turns; useEffect(() => { const f = () => turn((n) => n + 1); ears.add(f); if (seen !== turns) f(); return () => { ears.delete(f); }; }, []); return now; }

/** A folder the way people write it: ~ instead of the whole way to their home. */
export const tilde = (path: string): string => { const u = now.house?.user; return u && u.length > 1 && (path === u || path.startsWith(`${u}/`) || path.startsWith(`${u}\\`)) ? `~${path.slice(u.length)}` : path; };

/** The folders and characters as they were last seen, so that a room does not start with "No files" and correct itself. */
export const seen: { shelves: Pick<Shelf, "id" | "name" | "files">[]; people: Pick<Character, "id" | "name" | "line" | "opening">[] } = { shelves: [], people: [] };

/** nefas.app/inside shows this same window with recorded answers. There the window offers what it has an answer to, and says what it is. */
export interface Guide { asks: (at: { shelf: string | null; character: string | null; said: string[] }) => string[]; wishes: (folder: string) => string[]; where: string; leaves: string; chip: string }
export const guide: { on: Guide | null } = { on: null };

// ---- where we are: #/ask/<chat> ----
export const go = (...way: (string | null | undefined)[]) => { location.hash = `#/${way.filter(Boolean).map((w) => encodeURIComponent(w!)).join("/")}`; };
const readWay = () => { const w = location.hash.startsWith("#/") ? location.hash.slice(2).split("/").filter(Boolean).map(decodeURIComponent) : []; set({ way: w.length ? w : ["ask"] }); };
export const watchWay = () => { addEventListener("hashchange", readWay); readWay(); };

// ---- short messages at the foot of the window ----
let timer = 0;
export function toast(what: string, next = "", good = true): void { set({ toast: { what, next, good } }); clearTimeout(timer); timer = window.setTimeout(() => set({ toast: null }), good ? 3200 : 9000); }
export function oops(e: unknown): void { if ((e as Error)?.name === "AbortError") return; const t: Trouble = plain(e); if (t.status === 401) { set({ out: true }); return; } toast(t.what, t.next, false); }
export const attempt = <A extends unknown[]>(f: (...a: A) => Promise<unknown>) => (...a: A) => { void f(...a).catch(oops); };

// ---- loading ----
export async function freshHouse(): Promise<void> { const h = await get<House>("/house"); set({ house: h, loads: Object.fromEntries((h.loads ?? []).map((l) => [l.id, l])), cut: false }); }
export async function freshChats(): Promise<void> { set(await get<{ chats: Chat[]; drawers: Drawer[] }>("/chats")); }
export async function savePrefs(o: Record<string, unknown>): Promise<void> { const p = await patch<House["prefs"]>("/prefs", o); if (now.house) set({ house: { ...now.house, prefs: p, web: p.web } }); }

type Told = { kind: string; [more: string]: any };
const listeners = new Set<(e: Told) => void>();
export function useTold(f: (e: Told) => void, deps: unknown[] = []): void { useEffect(() => { listeners.add(f); return () => { listeners.delete(f); }; }, deps); }

let wait = 0;
const soon = (f: () => Promise<void>, slot: { t: number }) => { clearTimeout(slot.t); slot.t = window.setTimeout(() => void f().catch(() => {}), 120); };
const houseSlot = { t: 0 }, chatSlot = { t: 0 };
/** Listens as long as the window is open; after a break it asks for everything once more. */
export async function listenOn(signal?: AbortSignal): Promise<void> {
  for (;;) {
    try {
      for await (const e of beats<Told>("GET", "/events", undefined, signal)) {
        wait = 0;
        if (e.kind === "hello") { await Promise.all([freshHouse(), freshChats()]); if (now.cut) set({ cut: false }); }
        else if (e.kind === "download") { set({ loads: { ...now.loads, [e.id as string]: e as unknown as Load } }); if (e.state === "done" || e.state === "stopped" || e.state === "failed") soon(freshHouse, houseSlot); }
        else if (e.kind === "model" && now.house) set({ house: { ...now.house, mood: e as unknown as House["mood"] } });
        else if (["shelf", "voice", "phone", "pictures"].includes(e.kind)) soon(freshHouse, houseSlot);
        else if (e.kind === "chats") soon(freshChats, chatSlot);
        for (const l of listeners) l(e);
      }
    } catch (e) { if (signal?.aborted) return; if (plain(e).status === 401) { set({ out: true }); return; } }
    if (signal?.aborted) return;
    if (!isFar()) set({ cut: true });
    await new Promise((ok) => setTimeout(ok, Math.min(8000, 500 * 2 ** wait++)));
  }
}

// ---- light and dark ----
export type Theme = "system" | "light" | "dark";
export function wear(t: Theme): void { const dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches); document.documentElement.dataset.theme = dark ? "dark" : "light"; try { localStorage.setItem("nefas-theme", t); } catch { /* fine */ } }
export const isDark = () => document.documentElement.dataset.theme === "dark";

// ---- numbers people can read ----
export const gb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
export const many = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : more}`;
export function left(l: Load): string { if (!l.pace || l.state !== "loading") return ""; const s = (l.all - l.have) / l.pace; return s < 90 ? "about a minute left" : s < 3600 ? `about ${Math.round(s / 60)} minutes left` : `about ${(s / 3600).toFixed(1)} hours left`; }
export function when(t: number): string { const d = new Date(t), n = new Date(); return d.toDateString() === n.toDateString() ? d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(d.getFullYear() === n.getFullYear() ? {} : { year: "numeric" }) }); }
export const nameOf = (id: string | null | undefined) => now.house?.models?.find((m) => m.id === id)?.name ?? id ?? "";
