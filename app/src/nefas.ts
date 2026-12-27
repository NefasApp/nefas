#!/usr/bin/env node
// npx nefas
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 18) || major === 23) { // older ones have no word search in their SQLite
  console.error(`\n  Nefas needs Node 22.18 or newer. This is Node ${process.versions.node}.\n  Get the newest one at https://nodejs.org and type the same line again.\n`);
  process.exit(1);
}
process.removeAllListeners("warning"); // node:sqlite prints a line about being new
process.title = "nefas";

const args = process.argv.slice(2), at = args.findIndex((a) => /^--port(=|$)/.test(a));
if (at >= 0) {
  const [one] = args.splice(at, args[at].includes("=") ? 1 : 2), port = Number(one.split("=")[1] ?? process.argv[2 + at + 1]);
  if (!Number.isInteger(port) || port < 1024 || port > 65_500) { console.error("\n  --port wants a number from 1024 to 65500, for instance: npx nefas --port 4800\n"); process.exit(1); }
  process.env.NEFAS_PORT = String(port); // read by everything that is started from here
}
const { main } = await import("./command/main.ts");
process.exitCode = await main(args);
export {};
