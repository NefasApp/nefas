import { repo } from "./kit.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { goOut, isInside, phoneLine } from "../app/src/base/outside.ts";
import { pref, setPref } from "../app/src/base/prefs.ts";
import { rows } from "../app/src/base/store.ts";
import { Trouble } from "../app/src/base/trouble.ts";

const code = (c: string) => (e: unknown) => e instanceof Trouble && e.code === c;
const all = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((x) => (x.isDirectory() ? all(join(d, x.name)) : [join(d, x.name)]));

test("only two files in the program can open a connection, and only one of them leads out", () => {
  const door = /from "(?:node:)?(?:https?|net|tls|dgram|http2|dns|dns\/promises|undici|ws)"|require\(["'](?:node:)?(?:https?|net|tls|dgram)|(?<![\w.])fetch\(|new WebSocket|XMLHttpRequest|EventSource|sendBeacon/;
  const allowed = ["app/src/base/outside.ts", "app/src/base/inside.ts", "app/src/door/server.ts"];
  const found = all(join(repo, "app", "src")).filter((f) => f.endsWith(".ts")).filter((f) => door.test(readFileSync(f, "utf8").replace(/import type [^;]+;|, type IncomingHttpHeaders|import \{ type [^}]+\}[^;]+;/g, ""))).map((f) => f.slice(repo.length + 1).replaceAll("\\", "/"));
  assert.deepEqual(found.sort(), allowed.sort());
  // the server file only makes a server, it never calls anybody
  assert.doesNotMatch(readFileSync(join(repo, "app/src/door/server.ts"), "utf8"), /import \{[^}]*\brequest\b/);
  assert.match(readFileSync(join(repo, "app/src/base/inside.ts"), "utf8"), /host: "127\.0\.0\.1"/);
});

test("the window itself calls nothing but its own address", () => {
  const ui = join(repo, "app", "ui");
  const text = all(ui).filter((f) => /\.(tsx?|css|html)$/.test(f)).map((f) => [f, readFileSync(f, "utf8")] as const);
  for (const [f, t] of text) for (const m of t.matchAll(/(?:fetch|open|src|href|url)\s*[=(]\s*["'`](https?:[^"'`]+)/g)) assert.match(m[1], /^https:\/\/(nefas\.app|huggingface\.co|github\.com|phantom\.(com|app)|solana\.com)/, `${f}: ${m[1]}`);
  for (const [f, t] of text) assert.doesNotMatch(t, /innerHTML|dangerouslySetInnerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/, f);
});

test("no counting of visitors, no reports home", () => {
  for (const d of ["app/src", "app/ui", "packages", "relay/src"]) for (const f of all(join(repo, d)).filter((x) => /\.(tsx?|json)$/.test(x) && !x.includes("node_modules") && !x.includes("/dist/"))) assert.doesNotMatch(readFileSync(f, "utf8"), /google-analytics|gtag|segment\.(io|com)|mixpanel|posthog|sentry|amplitude|plausible|telemetry/i, f);
});

test("addresses inside the home are never opened for a web page", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.1.1", "172.16.0.1", "172.31.255.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fe80::1", "fd00::1", "fc00::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "64:ff9b::7f00:1", "2002:7f00:1::", "::ffff:10.0.0.1", "not an address"]) assert.equal(isInside(ip), true, ip);
  for (const ip of ["1.1.1.1", "8.8.8.8", "172.32.0.1", "2606:4700::1111", "100.128.0.1"]) assert.equal(isInside(ip), false, ip);
});

test("each way out needs its switch and its own address", async () => {
  const page = (a: string) => goOut(a, { why: "page", what: "x" });
  await assert.rejects(page("https://example.com"), code("not-allowed-out"), "web is off");
  await assert.rejects(goOut("https://api.tavily.com/search", { why: "search", what: "x" }), code("not-allowed-out"));
  assert.throws(() => phoneLine(), code("not-allowed-out"));
  setPref("web", true);
  await assert.rejects(page("http://example.com"), code("not-allowed-out"));
  for (const a of ["https://localhost/", "https://127.0.0.1:4747/", "https://[::1]/", "https://169.254.169.254/latest", "https://0x7f.1/", "https://2130706433/"]) await assert.rejects(page(a), code("inside-address"), a);
  await assert.rejects(goOut("https://example.com/", { why: "search", what: "x" }), code("not-allowed-out"));
  for (const a of ["ftp://example.com", "file:///etc/passwd", "nonsense"]) await assert.rejects(page(a), Trouble);
  process.env.NEFAS_STAY_IN = "1";
  await assert.rejects(page("https://example.com"), code("not-allowed-out"));
  delete process.env.NEFAS_STAY_IN;
  setPref("web", false);
  assert.equal(pref("web"), false);
  assert.ok(rows<{ why: string }>("SELECT why FROM went_out").every((r) => r.why === "page"));
});
