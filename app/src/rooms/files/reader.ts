// The small separate process that opens strangers' files. It gets one file at a time on its input and answers with text.
// It is started with Node's own permission system: it may read, but not write, not start programs.
import { createInterface } from "node:readline";
import { readPages } from "./read.ts";
import { plain } from "../../base/trouble.ts";

const say = (o: unknown) => process.stdout.write(JSON.stringify(o) + "\n");
const real = console.log;
console.log = console.warn = console.info = () => {};
void real;

for await (const l of createInterface({ input: process.stdin })) {
  const { id, path, kind } = JSON.parse(l);
  try { say({ id, pages: await readPages(path, kind) }); } catch (e) { say({ id, trouble: plain(e) }); }
}
