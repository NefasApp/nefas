// The microphone: the sound is turned into 16 kHz WAV here, in the window, and goes nowhere but to Nefas.
const RATE = 16_000;
export function wav(parts: Float32Array[]): Blob {
  const n = parts.reduce((a, p) => a + p.length, 0), b = new DataView(new ArrayBuffer(44 + n * 2));
  const w = (at: number, s: string) => { for (let i = 0; i < s.length; i++) b.setUint8(at + i, s.charCodeAt(i)); };
  w(0, "RIFF"); b.setUint32(4, 36 + n * 2, true); w(8, "WAVEfmt "); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, RATE, true); b.setUint32(28, RATE * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); w(36, "data"); b.setUint32(40, n * 2, true);
  let at = 44;
  for (const p of parts) for (const x of p) { b.setInt16(at, Math.max(-1, Math.min(1, x)) * 32767, true); at += 2; }
  return new Blob([b], { type: "audio/wav" });
}

export interface Heard { onLevel?: (v: number) => void; onSpeech?: () => void; onPhrase?: (b: Blob) => void }
/** Hands free: it notes how loud the room is by itself, and a phrase ends after a short silence. */
export class Ear {
  #ctx: AudioContext | null = null; #mic: MediaStream | null = null; #parts: Float32Array[] = []; #tail: Float32Array[] = []; #handsFree: boolean; #to: Heard;
  #room = 0.006; #talking = false; #still = 0; #loud = 0; deaf = false;
  constructor(handsFree: boolean, to: Heard) { this.#handsFree = handsFree; this.#to = to; }

  async start(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser gives no microphone to this page.");
    this.#mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    const c = new AudioContext(); this.#ctx = c;
    await c.audioWorklet.addModule(new URL("ear.js", document.baseURI).href);
    const node = new AudioWorkletNode(c, "ear", { numberOfInputs: 1, numberOfOutputs: 1 });
    node.port.onmessage = (e: MessageEvent<Float32Array>) => this.#take(e.data);
    c.createMediaStreamSource(this.#mic).connect(node); node.connect(c.destination);
    await c.resume();
  }
  #take(x: Float32Array) { // a tenth of a second at 16 kHz
    let s = 0; for (const v of x) s += v * v;
    const level = Math.sqrt(s / x.length);
    this.#to.onLevel?.(level);
    if (this.deaf) return;
    if (!this.#handsFree) { this.#parts.push(x); return; }
    const bar = Math.max(0.01, this.#room * 3.2);
    if (!this.#talking) {
      this.#tail.push(x); if (this.#tail.length > 4) this.#tail.shift();
      if (level > bar) { if (++this.#loud >= 2) { this.#talking = true; this.#still = 0; this.#parts = [...this.#tail]; this.#to.onSpeech?.(); } }
      else { this.#loud = 0; this.#room = this.#room * 0.95 + level * 0.05; }
    } else {
      this.#parts.push(x);
      this.#still = level > bar * 0.7 ? 0 : this.#still + 1;
      if (this.#still >= 9 || this.#parts.length > 600) { const p = this.#parts; this.#talking = false; this.#loud = 0; this.#parts = []; this.#tail = []; if (p.length - this.#still >= 3) this.#to.onPhrase?.(wav(p)); }
    }
  }
  /** Forget what was heard so far, for example Nefas's own voice. */
  clear(): void { this.#parts = []; this.#tail = []; this.#talking = false; this.#loud = 0; }
  stop(): Blob | null { const p = this.#parts; this.#parts = []; this.#mic?.getTracks().forEach((t) => t.stop()); void this.#ctx?.close(); this.#ctx = null; this.#mic = null; return p.length >= 3 ? wav(p) : null; }
}
export const micTrouble = (e: unknown): [string, string] => { const n = (e as Error)?.name; return n === "NotAllowedError" ? ["The browser did not give Nefas the microphone.", "Allow it for this page: the small icon left of the address."] : n === "NotFoundError" ? ["There is no microphone.", "Plug one in and try again."] : ["The microphone did not start.", (e as Error)?.message ?? ""]; };

// ---- speaking: sentence after sentence, so the first words come early ----
export class Mouth {
  #q: Promise<Blob>[] = []; #on: HTMLAudioElement | null = null; #over = false; #busy = false; onChange: (speaking: boolean) => void = () => {};
  readonly #make: (text: string) => Promise<Blob>;
  constructor(make: (text: string) => Promise<Blob>) { this.#make = make; }
  say(text: string): void { const t = text.trim(); if (!t || this.#over) return; const p = this.#make(t); p.catch(() => {}); this.#q.push(p); void this.#next(); }
  get speaking() { return this.#busy; }
  async #next(): Promise<void> {
    if (this.#busy) return;
    this.#busy = true; this.onChange(true);
    while (this.#q.length && !this.#over) {
      try {
        const b = await this.#q.shift()!; if (this.#over) break;
        const u = URL.createObjectURL(b), a = new Audio(u); this.#on = a;
        await new Promise<void>((ok) => { a.onended = a.onerror = a.onpause = () => ok(); a.play().catch(() => ok()); });
        URL.revokeObjectURL(u);
      } catch { /* one sentence is missing, the text is still there */ }
    }
    this.#on = null; this.#busy = false; this.onChange(false);
  }
  stop(): void { this.#over = true; this.#q = []; this.#on?.pause(); }
}
/** Whole sentences out of a text that is still growing. */
export class Sentences {
  #rest = ""; #code = false;
  take(t: string, over = false): string[] {
    this.#rest += t; const out: string[] = [];
    for (;;) {
      if (this.#code) { const e = this.#rest.indexOf("```"); if (e < 0) { if (over) this.#rest = ""; return out; } this.#rest = this.#rest.slice(e + 3); this.#code = false; }
      const c = this.#rest.indexOf("```"), m = this.#rest.match(/[.!?…:](?=["”’)]*\s)["”’)]*\s+|\n{1,}/);
      if (c >= 0 && (!m || c < m.index!)) { if (c > 0) out.push(this.#rest.slice(0, c)); this.#rest = this.#rest.slice(c + 3); this.#code = true; continue; }
      if (!m) break;
      const end = m.index! + m[0].length;
      // very short pieces ("Yes.") are spoken with what follows
      if (end < 18 && !m[0].includes("\n") && !over && this.#rest.length < 60) break;
      out.push(this.#rest.slice(0, end)); this.#rest = this.#rest.slice(end);
    }
    if (over && this.#rest.trim()) { out.push(this.#rest); this.#rest = ""; }
    return out.filter((s) => /[\p{L}\p{N}]/u.test(s));
  }
}
