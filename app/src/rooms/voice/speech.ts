// The separate process that hears and speaks. Started with Node's own permission system: it may load the speech engine
// and read files, but not write, and not start programs.
import { createRequire } from "node:module";
import { join } from "node:path";

interface Setup { engine: string; hearing?: { kind: "english" | "many"; at: string }; talking?: string; pauses?: string; threads: number }
interface Order { id: number; do: "setup" | "hear" | "say"; setup?: Setup; samples?: Float32Array; text?: string; sid?: number; speed?: number; lang?: string; steps?: number }

/* eslint-disable @typescript-eslint/no-explicit-any */
let set: Setup, ear: any, mouth: any, engine: any;
const load = () => (engine ??= createRequire(join(set.engine, "node_modules", "x.js"))("sherpa-onnx-node"));

function hearer() {
  if (ear) return ear;
  const { kind, at } = set.hearing!, f = (n: string) => join(at, n);
  const modelConfig = kind === "english" ? { moonshine: { encoder: f("encoder_model.ort"), mergedDecoder: f("decoder_model_merged.ort") } }
    : { transducer: { encoder: f("encoder.int8.onnx"), decoder: f("decoder.int8.onnx"), joiner: f("joiner.int8.onnx") }, modelType: "nemo_transducer" };
  return (ear = new (load().OfflineRecognizer)({ featConfig: { sampleRate: 16000, featureDim: 80 }, modelConfig: { ...modelConfig, tokens: f("tokens.txt"), numThreads: set.threads, provider: "cpu", debug: 0 } }));
}

/** Long speech is cut at the pauses, so that no piece is longer than the model was made for. */
function pieces(s: Float32Array): Float32Array[] {
  if (s.length < 16000 * 20 || !set.pauses) return [s];
  const vad = new (load().Vad)({ sileroVad: { model: set.pauses, threshold: 0.4, minSpeechDuration: 0.2, minSilenceDuration: 0.35, windowSize: 512, maxSpeechDuration: 18 }, sampleRate: 16000, numThreads: 1, provider: "cpu", debug: 0 }, 60);
  const out: Float32Array[] = [];
  const take = () => { while (!vad.isEmpty()) { out.push(Float32Array.from(vad.front(false).samples)); vad.pop(); } };
  for (let i = 0; i + 512 <= s.length; i += 512) { vad.acceptWaveform(s.subarray(i, i + 512)); take(); }
  vad.flush();
  take();
  return out;
}

function hear(s: Float32Array): string {
  const r = hearer();
  return pieces(s).map((p) => { const st = r.createStream(); st.acceptWaveform({ sampleRate: 16000, samples: p }); r.decode(st); return String(r.getResult(st).text ?? "").trim(); }).filter(Boolean).join(" ");
}

function say(o: Order): { samples: Float32Array; rate: number } {
  const f = (n: string) => join(set.talking!, n);
  mouth ??= new (load().OfflineTts)({ model: { supertonic: { durationPredictor: f("duration_predictor.int8.onnx"), textEncoder: f("text_encoder.int8.onnx"), vectorEstimator: f("vector_estimator.int8.onnx"), vocoder: f("vocoder.int8.onnx"), ttsJson: f("tts.json"), unicodeIndexer: f("unicode_indexer.bin"), voiceStyle: f("voice.bin") }, numThreads: set.threads, provider: "cpu", debug: 0 }, maxNumSentences: 1 });
  const g = mouth.generate({ text: o.text, enableExternalBuffer: false, generationConfig: { sid: o.sid ?? 0, speed: o.speed ?? 1, numSteps: o.steps ?? 5, silenceScale: 0.2, extra: { lang: o.lang ?? "en" } } });
  return { samples: Float32Array.from(g.samples), rate: g.sampleRate };
}

process.on("message", (o: Order) => {
  try {
    if (o.do === "setup") { set = o.setup!; ear = mouth = null; process.send!({ id: o.id }); }
    else if (o.do === "hear") process.send!({ id: o.id, text: hear(o.samples!) });
    else process.send!({ id: o.id, ...say(o) });
  } catch (e) { process.send!({ id: o.id, trouble: String((e as Error)?.message ?? e).slice(0, 400) }); }
});
process.on("disconnect", () => process.exit(0));
