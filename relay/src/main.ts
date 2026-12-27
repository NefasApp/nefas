import { randomBytes } from "node:crypto";
import { createRelay } from "./relay.ts";

const e = process.env;
if (!!e.MINT !== !!e.AMOUNT) { console.error("Set MINT and AMOUNT together, or neither. With neither the phone connection is open for everybody."); process.exit(1); }
if (e.MINT && !e.RELAY_SECRET) console.warn("RELAY_SECRET is not set: after a restart everybody has to sign again.");

const relay = createRelay({
  holder: e.MINT ? { mint: e.MINT, amount: e.AMOUNT! } : null,
  secret: e.RELAY_SECRET || randomBytes(32).toString("hex"),
  solana: e.SOLANA_RPC?.split(",").map((s) => s.trim()).filter(Boolean),
  behindProxy: e.BEHIND_PROXY === "1",
});
const port = Number(e.PORT || 8080);
relay.server.listen(port, e.HOST || "::", () => console.log(`Relay on ${port}. ${e.MINT ? `Phones need ${e.AMOUNT} of ${e.MINT}.` : "Open for everybody."}`));
for (const s of ["SIGTERM", "SIGINT"] as const) process.on(s, () => void relay.close().then(() => process.exit(0)));
