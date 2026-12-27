import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createSite, siteDir } from "./server.ts";

const e = process.env, fail = (t: string): never => { console.error(t); process.exit(1); };
if (!!e.MINT !== !!e.AMOUNT) fail("Set MINT and AMOUNT together, or neither. With neither the phone connection is open for everybody.");
if (e.RELAY_URL && e.MINT) fail("With RELAY_URL the other relay decides who may in. Set MINT and AMOUNT there.");
if (e.BUY && !/^https:\/\//.test(e.BUY)) fail("BUY has to start with https://");
if (e.MINT && !e.RELAY_SECRET) console.warn("RELAY_SECRET is not set: after a restart everybody has to sign again.");
const links = JSON.parse(readFileSync(join(siteDir(), "../links.json"), "utf8")) as { buy: string | null; token: string | null };
const site = createSite({
  dir: siteDir(), relay: e.RELAY_URL?.replace(/\/$/, "") || null, token: e.TOKEN || links.token, buy: e.BUY || links.buy, behindProxy: e.BEHIND_PROXY === "1", hidden: e.HIDDEN === "1",
  relayOptions: { holder: e.MINT ? { mint: e.MINT, amount: e.AMOUNT! } : null, secret: e.RELAY_SECRET || randomBytes(32).toString("hex"), solana: e.SOLANA_RPC?.split(",").map((s) => s.trim()).filter(Boolean), behindProxy: e.BEHIND_PROXY === "1" },
});
const port = Number(e.PORT || 3000);
site.server.listen(port, e.HOST || "::", () => console.log(`nefas.app on ${port}, ${site.pages().length} pages, ${e.RELAY_URL ? `relay at ${e.RELAY_URL}` : "with its own relay"}`));
for (const s of ["SIGTERM", "SIGINT"] as const) process.on(s, () => void site.close().then(() => process.exit(0)));
