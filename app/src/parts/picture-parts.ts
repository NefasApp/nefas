// The files behind Pictures: FLUX.2 klein 4B, which needs only four steps, with its text reader and its picture maker.
import type { Part } from "./shelf.ts";

export const PICTURE_MODEL = {
  name: "FLUX.2 klein 4B", licence: "Apache-2.0", from: "https://huggingface.co/black-forest-labs/FLUX.2-klein-4B", steps: 4, memoryGB: 8,
  parts: [
    { as: "painter", repo: "leejet/FLUX.2-klein-4B-GGUF", revision: "3b1f5a9dc3abb32238b053aeb3d823c30afdacbd", file: "flux-2-klein-4b-Q4_0.gguf", bytes: 2460378560, sha256: "d1023499ef3f2f82ff7c50e6778495195c1b6cc34835741778868428111f9ff4" },
    { as: "reader", repo: "unsloth/Qwen3-4B-GGUF", revision: "22c9fc8a8c7700b76a1789366280a6a5a1ad1120", file: "Qwen3-4B-Q4_K_M.gguf", bytes: 2497281312, sha256: "f6f851777709861056efcdad3af01da38b31223a3ba26e61a4f8bf3a2195813a" },
    { as: "finisher", repo: "black-forest-labs/FLUX.2-small-decoder", revision: "a3efc24f613ef42d9428af62fdbd6f5fd8856c4a", file: "full_encoder_small_decoder.safetensors", bytes: 249519092, sha256: "ea4273f02d1fafbf8e1d1c2cf6018ed8748652eb0bf34f2dd91171f16f15ab62" },
    { as: "peeker", repo: "madebyollin/taef2", revision: "bd244ebfe4398c84fbf312a2f1c868c676b500e3", file: "taef2.safetensors", bytes: 10723524, sha256: "701d31c0ecbef3b609fe236e2e3a65ffb17f3a94237acdd771e8ea3194df557a" },
  ] as (Part & { as: "painter" | "reader" | "finisher" | "peeker"; repo: string; revision: string })[],
};
