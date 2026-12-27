// The files behind Voice. All from Hugging Face at a fixed revision, each with its fingerprint.
import type { Part } from "./shelf.ts";

export interface VoiceSet { id: string; name: string; licence: string; from: string; repo: string; revision: string; parts: Part[] }

export const HEARING: Record<"english" | "many", VoiceSet> = {
  english: { id: "hear-english", name: "Moonshine base", licence: "MIT", from: "https://github.com/moonshine-ai/moonshine", repo: "csukuangfj2/sherpa-onnx-moonshine-base-en-quantized-2026-02-27", revision: "8f4d6c58c03d40bcea40043bb7120a878f2bbef6", parts: [
    { file: "encoder_model.ort", bytes: 31326816, sha256: "7c66495948d0d08ec1af454cd4b5514862ae6511e94712a60e6d83eaec8dc8cf" },
    { file: "decoder_model_merged.ort", bytes: 109424400, sha256: "d9d7b333af34bc552580576ddcf248a1c6c839e0d3b43b09afb9376ed009899d" },
    { file: "tokens.txt", bytes: 549350, sha256: "2870d843e14c1e187bf1913a521562a63b53933814bd7f2145120468f494a049" },
  ] },
  many: { id: "hear-many", name: "Parakeet v3", licence: "CC-BY-4.0", from: "https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3", repo: "csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8", revision: "1b9656b62082e659d631466eedad15e7fa75b2e0", parts: [
    { file: "encoder.int8.onnx", bytes: 653312901, sha256: "75746d7d8c3c386eb12e4a853f97bc821c577f2635aba078777ed3466c5dfd2f" },
    { file: "decoder.int8.onnx", bytes: 11845274, sha256: "0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5" },
    { file: "joiner.int8.onnx", bytes: 6355277, sha256: "cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98" },
    { file: "tokens.txt", bytes: 93939, sha256: "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d" },
  ] },
};

export const TALKING: VoiceSet = { id: "talk", name: "Supertonic 3", licence: "OpenRAIL-M", from: "https://huggingface.co/Supertone/supertonic-3", repo: "csukuangfj2/sherpa-onnx-supertonic-3-tts-int8-2026-05-11", revision: "cca5a0e6c96e1d2c720986bf7e75fcc81dee3ae4", parts: [
  { file: "duration_predictor.int8.onnx", bytes: 3700147, sha256: "c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db" },
  { file: "text_encoder.int8.onnx", bytes: 36416150, sha256: "c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff" },
  { file: "vector_estimator.int8.onnx", bytes: 78400833, sha256: "20cd86fa5c6effedfda0e7cffe5b0569ca401c440a0c3a1d72bf39286c0db3fd" },
  { file: "vocoder.int8.onnx", bytes: 25991073, sha256: "e923d60f53f95eb1ce235f1dc33ec56d9c057823c96fa6f8acf98f32b0da6152" },
  { file: "voice.bin", bytes: 517168, sha256: "67d5209b0ee8ce6c74105ffbe12fe6a7628aea3b4ba2fcb308a4a67938a93ce8" },
  { file: "tts.json", bytes: 8253, sha256: "42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09" },
  { file: "unicode_indexer.bin", bytes: 262144, sha256: "8402ca48e5189a8950138580b0fff64db6f072f24ac07cd54ba8b2fbb9883b30" },
] };

export const PAUSES: VoiceSet = { id: "pauses", name: "Silero VAD", licence: "MIT", from: "https://github.com/snakers4/silero-vad", repo: "csukuangfj/vad", revision: "fba88cd2e921609e7675c3aaf51e0b9b295da4bc", parts: [{ file: "silero_vad.onnx", bytes: 1807522, sha256: "a35ebf52fd3ce5f1469b2a36158dba761bc47b973ea3382b3186ca15b1f5af28" }] };
