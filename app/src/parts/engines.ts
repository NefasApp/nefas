// The programs that do the heavy work. Every one comes from the release page of the project that makes it, at one fixed
// version, and is only used if its SHA-256 (or SHA-512 for npm) is the one written here.
//
// llama.cpp b13171 is the newest build that has a ready program for Intel Macs too, so all systems run the same version.

export interface Archive { url: string; bytes: number; sha256?: string; sha512?: string; kind: "zip" | "tar.gz"; inner?: string }
export type Computer = "darwin-arm64" | "darwin-x64" | "win32-x64" | "win32-arm64" | "linux-x64" | "linux-arm64";

export const thisComputer = () => `${process.platform}-${process.arch}` as Computer;

const LLAMA = "https://github.com/ggml-org/llama.cpp/releases/download/b13171/llama-b13171-bin-";
const PAINT = "https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1339-75c49f8/sd-master-75c49f8-bin-";
const SPEECH = (name: string) => `https://registry.npmjs.org/${name}/-/${name}-2.0.4.tgz`;

export const ANSWERING = {
  version: "b13171",
  licence: "MIT",
  from: "https://github.com/ggml-org/llama.cpp",
  program: "llama-server",
  archives: {
    "darwin-arm64": { url: LLAMA + "macos-arm64.tar.gz", bytes: 17281988, sha256: "2aabc6be47f7287c30c734c6af2118a765b8e1db17bde84af3a34c134561d84b", kind: "tar.gz", inner: "llama-b13171" },
    "darwin-x64": { url: LLAMA + "macos-x64.tar.gz", bytes: 12864698, sha256: "bae9cd399cb4d676a85c736edbc7c0ef4e186a5be615efd0b8d17bdaaff04b86", kind: "tar.gz", inner: "llama-b13171" },
    "win32-x64": { url: LLAMA + "win-vulkan-x64.zip", bytes: 39010051, sha256: "71436f810fce3195ce5f90603184cc14da31f5401c60d1624ef8c723ff74a0cd", kind: "zip" },
    "win32-arm64": { url: LLAMA + "win-cpu-arm64.zip", bytes: 13681975, sha256: "ce9979d10ef19cda45ffcec16fe32ccb390ab25b3316ddf2ccf4246cbbd12c98", kind: "zip" },
    "linux-x64": { url: LLAMA + "ubuntu-vulkan-x64.tar.gz", bytes: 36947787, sha256: "40233e459624654c2d05cc4e43df51c3072be4ac255e3d83e69380fe1a2708b0", kind: "tar.gz", inner: "llama-b13171" },
    "linux-arm64": { url: LLAMA + "ubuntu-vulkan-arm64.tar.gz", bytes: 29674076, sha256: "ca976ee4314b0555021d4592864b46f0529731bb13defbcd88d3b035d03c139f", kind: "tar.gz", inner: "llama-b13171" },
  } as Partial<Record<Computer, Archive>>,
};

/** The painter has no ready program for Intel Macs, Windows on ARM or Linux on ARM. Nefas says so instead of pretending. */
export const PAINTING = {
  version: "master-1339-75c49f8",
  licence: "MIT",
  from: "https://github.com/leejet/stable-diffusion.cpp",
  program: "sd-cli",
  archives: {
    "darwin-arm64": { url: PAINT + "Darwin-macOS-26.7.3-arm64.zip", bytes: 49971355, sha256: "d6f85fd373d21e0105792248a3ef4dda2ab15e14222c7ff245c9cdcf2e6754ce", kind: "zip" },
    "win32-x64": { url: PAINT + "win-vulkan-x64.zip", bytes: 23990201, sha256: "3b4370718652aa5590baa383454e9448ac58d2126f2208dbcd081f494f9db9cf", kind: "zip" },
    "linux-x64": { url: PAINT + "Linux-Ubuntu-24.04-x86_64-vulkan.zip", bytes: 40655466, sha256: "4e9da9028433ac046fcadcd5928ed004845ae1a2624660f085264b361c9b6974", kind: "zip" },
  } as Partial<Record<Computer, Archive>>,
};

const speech = (name: string, bytes: number, sha512: string): Archive => ({ url: SPEECH(name), bytes, sha512, kind: "tar.gz", inner: "package" });

export const SPEAKING = {
  version: "2.0.4",
  licence: "Apache-2.0",
  from: "https://github.com/k2-fsa/sherpa-onnx",
  wrapper: speech("sherpa-onnx-node", 15399, "VAwp1vsgjFH7k9OyLiAldKujzEGW7fUqXxBLgYfxIA4nQoJL5sHbpuMA+xfT0bo6XIIlOMPQUMTHaVR96++BhA=="),
  archives: {
    "darwin-arm64": speech("sherpa-onnx-darwin-arm64", 10822267, "s4NckU2HXB+cdWVELMnSGcTEzPUXB4lHGipESIuCWnUdsLWE68YmGuxczykgaWqci5uHFp2Szd19YRcjsSAv4Q=="),
    "darwin-x64": speech("sherpa-onnx-darwin-x64", 12045255, "5xy7EAeHETMxumpvH9XVNCu6ObK9SuSdqgYUoU73Ov3POAh7VM0axUGjPrfenRrdfkoomcs2jaTg48NvHama1Q=="),
    "win32-x64": speech("sherpa-onnx-win-x64", 9321134, "Lf1A2KpglbuiGpGDZYmZmsCmo52VzpKJD/3UU2ZGbva1vx2SdrOy6regSTJEJ5+qLS+eyJTYZ6O78gwWNFPR3g=="),
    "win32-arm64": speech("sherpa-onnx-win-arm64", 8901508, "kYLuNMj2Gl+smZhqwrxeVa1t+TyM4Q/flcQ05aAWgt9xZp82augzRZCOozrROZ+Ez/z4teI1d92KmNp5tB/lww=="),
    "linux-x64": speech("sherpa-onnx-linux-x64", 11957555, "jN2ZD8zg7WNLJtE9+qBytyQ6okyppEEfnjOZYE2dRQL1fLlfCwpA94y2W1RoF99dI6KxYHanvWILIqs0jsRSBQ=="),
    "linux-arm64": speech("sherpa-onnx-linux-arm64", 14753238, "iou2bxfwlEhQ+mx5D44dBL3RtpkZGdPmpFUrNEy2wORZRVJHZKSI4o+GyafWw/IkCpRF9eCGGZtFM0K1Nx6eMA=="),
  } as Partial<Record<Computer, Archive>>,
};
