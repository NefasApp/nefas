// Hearing and speaking, on this computer. The sound of your voice is turned into text and then forgotten: it is never
// written to the disk and never sent anywhere.
import { fork, type ChildProcess } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { places } from "../../base/places.ts";
import { pref } from "../../base/prefs.ts";
import { tell } from "../../base/events.ts";
import { Trouble } from "../../base/trouble.ts";
import { SPEAKING, thisComputer } from "../../parts/engines.ts";
import { bringAll, installArchive, queue } from "../../parts/shelf.ts";
import { HEARING, PAUSES, TALKING, type VoiceSet } from "../../parts/voice-parts.ts";
import { threads } from "../../brain/runner.ts";
import { helper } from "../../base/run.ts";
import { fromWav, langOf, speakable, toWav } from "./sound.ts";

/** The ten voices, named by how they sound (their pitch and brightness were measured). The number is the voice in the model. */
export const VOICES = [
  { id: "low", name: "Low", sid: 9 }, { id: "deep", name: "Deep", sid: 6 }, { id: "steady", name: "Steady", sid: 7 }, { id: "calm", name: "Calm", sid: 8 }, { id: "even", name: "Even", sid: 5 },
  { id: "soft", name: "Soft", sid: 4 }, { id: "warm", name: "Warm", sid: 0 }, { id: "clear", name: "Clear", sid: 2 }, { id: "bright", name: "Bright", sid: 1 }, { id: "light", name: "Light", sid: 3 },
];

const home = () => join(places.voice, `engine-${SPEAKING.version}`);
const at = (s: VoiceSet) => join(places.voice, s.id);
const whole = (s: VoiceSet) => s.parts.every((p) => { try { return statSync(join(at(s), p.file)).size === p.bytes; } catch { return false; } });
const size = (s: VoiceSet) => s.parts.reduce((n, p) => n + p.bytes, 0);
const enginePlaces = () => { const p = thisComputer(); return [[SPEAKING.wrapper, join(home(), "node_modules", "sherpa-onnx-node")], [SPEAKING.archives[p]!, join(home(), "node_modules", `sherpa-onnx-${p.replace("win32", "win")}`)]] as const; };
const engineHere = () => !!SPEAKING.archives[thisComputer()] && enginePlaces().every(([, to]) => existsSync(join(to, "ready")));

export function voiceState() {
  const can = !!SPEAKING.archives[thisComputer()], h = HEARING[pref("hearing")];
  const need = [engineHere() ? 0 : enginePlacesBytes(), ...[h, TALKING, PAUSES].map((s) => (whole(s) ? 0 : size(s)))].reduce((a, b) => a + b, 0);
  return { can, ready: can && need === 0, bytes: need, hearing: pref("hearing"), many: { bytes: size(HEARING.many), here: whole(HEARING.many) }, voices: VOICES.map(({ id, name }) => ({ id, name })), voice: pref("voice"), speed: pref("voiceSpeed") };
}
const enginePlacesBytes = () => (SPEAKING.archives[thisComputer()] ? enginePlaces().reduce((n, [a]) => n + a.bytes, 0) : 0);

export async function bringVoice(): Promise<void> {
  if (!SPEAKING.archives[thisComputer()]) throw new Trouble("no-engine", "There is no voice engine for this kind of computer.", "Everything else in Nefas works without it.");
  const sets = [HEARING[pref("hearing")], TALKING, PAUSES].filter((s) => !whole(s)), eng = engineHere() ? [] : enginePlaces();
  const all = eng.reduce((n, [a]) => n + a.bytes, 0) + sets.reduce((n, s) => n + size(s), 0);
  if (all) await queue("voice", "Voice", all, async (l, s) => {
    let before = 0;
    for (const [a, to] of eng) { await installArchive(a, to, l, s, before); before += a.bytes; }
    await bringAll(l, sets.flatMap((v) => v.parts.map((p) => ({ url: `https://huggingface.co/${v.repo}/resolve/${v.revision}/${p.file}`, to: join(at(v), p.file), bytes: p.bytes, sha256: p.sha256, label: "Voice" }))), s, before);
  });
  await stopVoice();
  tell("voice");
}

export async function dropVoice(): Promise<void> { await stopVoice(); await rm(places.voice, { recursive: true, force: true }); tell("voice"); }

// ---- the process ----
interface Back { id: number; text?: string; samples?: Float32Array; rate?: number; trouble?: string }
let p: ChildProcess | null = null, next = 1, idle: NodeJS.Timeout | null = null;
const open = new Map<number, (b: Back) => void>();

function send(o: Record<string, unknown>): Promise<Back> {
  return new Promise((ok) => { const id = next++; open.set(id, (b) => { open.delete(id); ok(b); }); p!.send({ id, ...o }); });
}

async function awake(): Promise<void> {
  if (idle) clearTimeout(idle);
  idle = setTimeout(() => void stopVoice(), 10 * 60_000);
  idle.unref();
  if (p?.connected) return;
  if (!voiceState().ready) throw new Trouble("no-voice", "Voice is not here yet.", "Open Voice and press Get it.", 409);
  const libs = enginePlaces()[1][1];
  const c = fork(helper("speech.js", "../rooms/voice/speech.ts"), [], { serialization: "advanced", stdio: ["ignore", "ignore", "ignore", "ipc"], execArgv: ["--permission", "--allow-addons", "--allow-fs-read=*", "--no-warnings"], env: { PATH: process.env.PATH ?? "", LD_LIBRARY_PATH: libs, SystemRoot: process.env.SystemRoot ?? "" } });
  c.on("message", (b) => open.get((b as Back).id)?.(b as Back));
  c.on("exit", () => { if (p === c) p = null; for (const f of [...open.values()]) f({ id: 0, trouble: "stopped" }); });
  c.on("error", () => {});
  p = c;
  const h = pref("hearing");
  await send({ do: "setup", setup: { engine: home(), hearing: { kind: h, at: at(HEARING[h]) }, talking: at(TALKING), pauses: join(at(PAUSES), PAUSES.parts[0].file), threads: Math.min(4, await threads()) } });
}

export async function stopVoice(): Promise<void> { const c = p; p = null; if (c && c.exitCode === null) { c.kill(); await new Promise((ok) => { c.once("exit", ok); setTimeout(ok, 1500).unref(); }); } }
process.on("exit", () => p?.kill());

const failed = (b: Back) => { if (b.trouble) throw new Trouble("voice-failed", "The voice engine stopped.", `Try again. (${b.trouble.slice(0, 120)})`, 500); return b; };

export async function hear(wav: Buffer): Promise<string> {
  const samples = fromWav(wav);
  if (samples.length < 16000 * 0.25) return "";
  // silence makes these models invent words, so silence is not sent to them
  let loud = 0;
  for (let i = 0; i + 1600 <= samples.length; i += 1600) { let s = 0; for (let k = i; k < i + 1600; k++) s += samples[k] ** 2; loud = Math.max(loud, Math.sqrt(s / 1600)); }
  if (loud < 0.004) return "";
  await awake();
  return failed(await send({ do: "hear", samples })).text ?? "";
}

export async function speak(text: string, voice?: string | null, speed?: number): Promise<Buffer> {
  const t = speakable(text);
  if (!t) return toWav(new Float32Array(1600), 16000);
  if (t.length > 3000) throw new Trouble("too-long", "That is too much to say in one go.", "Send it in parts.");
  await awake();
  const v = VOICES.find((x) => x.id === (voice || pref("voice"))) ?? VOICES[0];
  const b = failed(await send({ do: "say", text: t, sid: v.sid, speed: Math.min(2, Math.max(0.6, speed ?? pref("voiceSpeed"))), lang: langOf(t) }));
  return toWav(b.samples!, b.rate!);
}
