// Words in the terminal. Calm, no colours when the output goes into a file.
const tty = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (n: number) => (s: string) => (tty ? `\u001b[${n}m${s}\u001b[0m` : s);
export const bold = paint(1), dim = paint(2);
export const say = (s = "") => process.stdout.write(`${s}\n`);
export const wrong = (what: string, next = "") => process.stderr.write(`\n  ${bold(what)}\n${next ? `  ${next}\n` : ""}\n`);

export async function askLine(q: string): Promise<string> {
  if (!process.stdin.isTTY) return "";
  const { createInterface } = await import("node:readline/promises");
  const r = createInterface({ input: process.stdin, output: process.stdout });
  try { return (await r.question(`  ${q} `)).trim(); } finally { r.close(); }
}
