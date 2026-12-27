// Small helpers for sound files: reading and writing WAV, and making written text fit to be spoken.
import { Trouble } from "../../base/trouble.ts";

/** Any plain WAV becomes one channel at 16000 a second. */
export function fromWav(b: Buffer): Float32Array {
  const no = () => new Trouble("bad-sound", "That recording cannot be read.", "Try to record again.");
  if (b.length < 44 || b.toString("latin1", 0, 4) !== "RIFF" || b.toString("latin1", 8, 12) !== "WAVE") throw no();
  let at = 12, ch = 0, rate = 0, bits = 0, kind = 0, data: Buffer | null = null;
  while (at + 8 <= b.length) {
    const id = b.toString("latin1", at, at + 4), n = Math.min(b.readUInt32LE(at + 4), b.length - at - 8);
    if (id === "fmt " && n >= 16) { kind = b.readUInt16LE(at + 8); ch = b.readUInt16LE(at + 10); rate = b.readUInt32LE(at + 12); bits = b.readUInt16LE(at + 22); }
    if (id === "data") { data = b.subarray(at + 8, at + 8 + n); break; }
    at += 8 + n + (n % 2);
  }
  if (!data || ch < 1 || ch > 8 || rate < 8000 || rate > 192000 || !((kind === 1 && bits === 16) || (kind === 3 && bits === 32))) throw no();
  const w = bits / 8, frames = Math.floor(data.length / w / ch);
  if (frames > rate * 1800) throw new Trouble("too-long", "That recording is longer than half an hour.", "Record it in parts.");
  const s = new Float32Array(frames);
  for (let i = 0; i < frames; i++) { let v = 0; for (let c = 0; c < ch; c++) { const o = (i * ch + c) * w; v += w === 2 ? data.readInt16LE(o) / 32768 : data.readFloatLE(o); } s[i] = v / ch; }
  if (rate === 16000) return s;
  const step = rate / 16000, out = new Float32Array(Math.floor(frames / step));
  for (let i = 0; i < out.length; i++) { const a = i * step, e = Math.min(frames, a + Math.max(1, step)); let v = 0, n = 0; for (let k = Math.floor(a); k < e; k++) { v += s[k]; n++; } out[i] = v / n; }
  return out;
}

export function toWav(s: Float32Array, rate: number): Buffer {
  const b = Buffer.alloc(44 + s.length * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + s.length * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(s.length * 2, 40);
  for (let i = 0; i < s.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(s[i] * 32767))), 44 + i * 2);
  return b;
}

/** Code, tables, links and signs are for the eye. What is left can be read out loud. */
export function speakable(t: string): string {
  return t.replace(/```[\s\S]*?(```|$)/g, " The code is on the screen. ").replace(/(^\|.*\|\s*$\n?)+/gm, " The table is on the screen. ").replace(/\$\$[\s\S]*?\$\$/g, " The formula is on the screen. ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\s*\[\d+\]/g, "").replace(/https?:\/\/\S+/g, "the link").replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, "").replace(/[*_`~#|<>\\^{}]/g, "")
    .replace(/\p{Extended_Pictographic}/gu, "").replace(/\s*[\u2013\u2014]\s*/g, ", ").replace(/([^\s.!?:;,])\n+/g, "$1. ").replace(/\s+/g, " ").trim();
}

const LANGS: [string, RegExp][] = [["ko", /[\uac00-\ud7af]/], ["ja", /[\u3040-\u30ff]/], ["ru", /[ыэъё]/i], ["uk", /[іїєґ]/i], ["bg", /[\u0400-\u04ff]/], ["el", /[\u0370-\u03ff]/], ["ar", /[\u0600-\u06ff]/], ["hi", /[\u0900-\u097f]/], ["vi", /[ăơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i]];
const COMMON: [string, RegExp][] = [["de", /\b(und|nicht|ist|der|die|das|ich|ein|mit)\b/gi], ["fr", /\b(le|la|les|et|est|une|pas|vous|je|des)\b/gi], ["es", /\b(el|los|que|una|es|por|con|para|no|las)\b/gi], ["pt", /\b(não|uma|para|com|os|você|que|é|do|da)\b/gi], ["it", /\b(il|che|non|una|per|sono|di|della|gli)\b/gi], ["nl", /\b(het|een|niet|van|dat|ik|zijn|voor|met)\b/gi], ["pl", /\b(nie|jest|się|na|że|do|to|jak)\b/gi], ["en", /\b(the|and|is|of|to|you|that|it|in|for)\b/gi]];
/** A plain guess at the language, so that an answer in German is not read with English sounds. */
export function langOf(t: string): string {
  for (const [l, r] of LANGS) if (r.test(t)) return l;
  const best = COMMON.map(([l, r]) => [l, t.match(r)?.length ?? 0] as const).sort((a, b) => b[1] - a[1])[0];
  return best[1] > 1 ? best[0] : "en";
}
