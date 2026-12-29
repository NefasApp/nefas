// "Will it run on your computer?" on the start page: the rules of the program itself, run in the browser of the visitor.
import known from "../../../app/src/parts/models.json" with { type: "json" };
import { suggest, type Sized } from "../../../app/src/machine/fit.ts";
import type { Machine } from "../../../app/src/machine/look.ts";

export interface Said { kind: "apple" | "intel" | "pc"; memory: number; card: number; free: number }
/** What the visitor said, in the words of the program. Half the threads are cores, and a computer that does not tell gets six. */
export function machineOf(s: Said, threads = 12): Machine {
  const cores = Math.max(2, Math.ceil(threads / (s.kind === "apple" ? 1 : 2)));
  return { system: s.kind === "pc" ? "Windows" : "Mac", platform: "", arch: "", version: 0, chip: "", cores, memoryGB: s.memory, freeGB: s.free, laptop: false, graphics: s.kind === "apple" ? { name: "M chip", memoryGB: s.memory, shared: true } : s.kind === "pc" && s.card ? { name: "graphics card", memoryGB: s.card, shared: false } : null };
}
export const list = known as (Sized & { name: string })[];
export const gb = (n: number) => `${(n / 1e9).toFixed(1)} GB`;
const WORD = { good: "Runs well", slow: "Runs slowly", "too-big": "Too big", "no-room": "No space left" } as const;
export function told(s: Said, threads?: number) {
  const { pick, verdicts } = suggest(machineOf(s, threads), list), v = verdicts.find((x) => x.id === pick?.id);
  return { pick, rows: list.map((m, i) => ({ name: m.name, size: gb(m.bytes), fit: verdicts[i].fit, says: WORD[verdicts[i].fit] })),
    why: !pick ? verdicts.some((x) => x.fit === "no-room") ? "Free some space on the disk first. The smallest model takes 1.3 GB, and a little room to work." : "Even the smallest model wants more memory than this." : `One download of ${gb(pick.bytes)}, then it works without internet.${v?.fit === "slow" ? " Expect to wait for its answers." : ""}` };
}

if (typeof document !== "undefined") {
  const form = document.getElementById("fitter") as HTMLFormElement | null, at = (id: string) => document.getElementById(id)!;
  if (form) {
    const pick = (name: string, value: string) => { const e = form.querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`); if (e) e.checked = true; };
    // what a browser gives away by itself. It rounds the memory, and some give no answer at all
    const nav = navigator as Navigator & { deviceMemory?: number }, mac = /Macintosh/.test(nav.userAgent) && nav.maxTouchPoints < 2;
    let chip = "";
    if (mac) try { const g = document.createElement("canvas").getContext("webgl"), x = g?.getExtension("WEBGL_debug_renderer_info"); chip = x ? String(g!.getParameter(x.UNMASKED_RENDERER_WEBGL)) : ""; } catch { /* it does not tell */ }
    const kind = mac ? (/Intel|AMD|Radeon/i.test(chip) ? "intel" : "apple") : "pc";
    pick("kind", kind);
    if (/iPhone|iPad|Android/.test(nav.userAgent)) at("fit-note").textContent = "Nefas runs on a computer, not on a phone. Pick the one you have at home."; else at("fit-note").textContent = `Your browser says this is a ${mac ? "Mac" : "computer with Windows or Linux"}. It does not say how much memory there is, so pick that yourself.`;
    at("fit-note").hidden = false;
    const show = () => {
      const d = new FormData(form), s: Said = { kind: d.get("kind") as Said["kind"], memory: Number(d.get("memory")), card: Number(d.get("card") ?? 0), free: Number(d.get("free")) }, r = told(s, nav.hardwareConcurrency);
      at("fit-card").hidden = s.kind !== "pc";
      at("fit-lead").textContent = r.pick ? "Nefas would suggest" : "Not on this one";
      at("fit-name").textContent = r.pick?.name ?? "No model fits";
      at("fit-why").textContent = r.why;
      at("fit-list").replaceChildren(...r.rows.map((m) => { const li = document.createElement("li"); li.className = m.fit + (m.name === r.pick?.name ? " on" : ""); for (const [tag, t] of [["b", m.name], ["span", m.size], ["em", m.says]]) { const e = document.createElement(tag); e.textContent = t; li.append(e); } return li; }));
    };
    form.addEventListener("change", show); form.addEventListener("submit", (e) => e.preventDefault()); show();
  }
}
