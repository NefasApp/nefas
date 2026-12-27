// Runs beside the page: takes the microphone, brings it down to 16 kHz and hands it over in tenths of a second.
class Ear extends AudioWorkletProcessor {
  constructor() { super(); this.step = sampleRate / 16000; this.at = 0; this.sum = 0; this.n = 0; this.out = new Float32Array(1600); this.k = 0; }
  process(inputs) {
    const x = inputs[0]?.[0];
    if (!x) return true;
    for (let i = 0; i < x.length; i++) {
      this.sum += x[i]; this.n++; this.at++;
      if (this.at >= this.step) {
        this.out[this.k++] = this.sum / this.n; this.sum = 0; this.n = 0; this.at -= this.step;
        if (this.k === 1600) { this.port.postMessage(this.out.slice()); this.k = 0; }
      }
    }
    return true;
  }
}
registerProcessor("ear", Ear);
