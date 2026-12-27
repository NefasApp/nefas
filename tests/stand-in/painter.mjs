// Stands in for the picture engine in the quick tests: same options, same progress lines, and a small gray picture at the end.
import { writeFileSync, readFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";

const arg = (n) => process.argv[process.argv.indexOf(n) + 1], w = Number(arg("--width")), h = Number(arg("--height")), steps = Number(arg("--steps"));
const words = readFileSync(arg("--prompt-file"), "utf8");
if (/\bfail here\b/.test(words)) { console.error("ErrorOutOfDeviceMemory"); process.exit(1); }
function png(light) {
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(d.length); c.writeUInt32BE(crc32(b)); return Buffer.concat([n, b, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8;
  const dots = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) dots[y * (w + 1) + 1 + x] = Math.max(0, Math.min(255, light * (0.5 + 0.5 * Math.sin(Math.hypot(x - w / 2, y - h / 2) / 18 + Math.atan2(y - h / 2, x - w / 2) * 2))));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(dots, { level: 3 })), chunk("IEND", Buffer.alloc(0))]);
}
const pace = Number(process.env.NEFAS_PAINTER_PACE || 15);
for (let i = 1; i <= steps; i++) {
  await new Promise((ok) => setTimeout(ok, pace));
  writeFileSync(arg("--preview-path"), png(90 + 30 * i));
  process.stdout.write(`\r  |=====>    | ${i}/${steps} - 0.02s/it`);
}
await new Promise((ok) => setTimeout(ok, pace));
writeFileSync(arg("--output"), png(230));
