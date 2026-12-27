// Talking to the engines Nefas started itself. Always 127.0.0.1, always with the secret they were started with.
import { createServer } from "node:net";
import { request, type IncomingMessage } from "node:http";
import { pref } from "./prefs.ts";
import { Trouble } from "./trouble.ts";

export async function freePort(): Promise<number> {
  const start = pref("port") + 1;
  for (let p = start; p < start + 40; p++) if (await isFree(p)) return p;
  throw new Trouble("no-port", "Nefas could not find a free place to run the model.", "Close programs you do not need and try again.");
}

export const isFree = (port: number, host = "127.0.0.1") => new Promise<boolean>((ok) => {
  const s = createServer();
  s.once("error", () => ok(false));
  s.listen({ port, host, exclusive: true }, () => s.close(() => ok(true)));
});

export function inside(port: number, path: string, o: { secret: string; body?: unknown; signal?: AbortSignal; wait?: number }): Promise<IncomingMessage> {
  const body = o.body === undefined ? undefined : JSON.stringify(o.body);
  return new Promise((ok, no) => {
    const r = request({ host: "127.0.0.1", port, path, method: body === undefined ? "GET" : "POST", signal: o.signal, headers: { authorization: `Bearer ${o.secret}`, ...(body === undefined ? {} : { "content-type": "application/json", "content-length": Buffer.byteLength(body) }) } }, ok);
    if (o.wait) r.setTimeout(o.wait, () => r.destroy(new Error("slow")));
    r.on("error", no);
    r.end(body);
  });
}

export async function insideJson<T>(port: number, path: string, o: { secret: string; body?: unknown; signal?: AbortSignal; wait?: number }): Promise<{ status: number; data: T }> {
  const res = await inside(port, path, o);
  const parts: Buffer[] = [];
  for await (const c of res) parts.push(c as Buffer);
  const t = Buffer.concat(parts).toString("utf8");
  return { status: res.statusCode ?? 0, data: (t ? JSON.parse(t) : {}) as T };
}

/** Server sent events, one parsed object at a time. */
export async function* eventsOf(res: IncomingMessage): AsyncGenerator<Record<string, unknown>> {
  const dec = new TextDecoder();
  let held = "";
  for await (const c of res) {
    held += dec.decode(c as Buffer, { stream: true });
    let i: number;
    while ((i = held.indexOf("\n")) >= 0) {
      const l = held.slice(0, i).trim();
      held = held.slice(i + 1);
      if (!l.startsWith("data:")) continue;
      const d = l.slice(5).trim();
      if (d === "[DONE]") return;
      yield JSON.parse(d) as Record<string, unknown>;
    }
  }
}

/** The command talks to the Nefas that is running already. */
export async function handJson<T>(port: number, method: "GET" | "POST", path: string, secret: string, body?: unknown): Promise<{ status: number; data: T }> {
  const text = body === undefined ? undefined : JSON.stringify(body);
  const res = await new Promise<IncomingMessage>((ok, no) => {
    const r = request({ host: "127.0.0.1", port, path, method, timeout: 5000, headers: { authorization: `Bearer ${secret}`, ...(text ? { "content-type": "application/json", "content-length": Buffer.byteLength(text) } : {}) } }, ok);
    r.on("timeout", () => r.destroy(new Error("slow")));
    r.on("error", no);
    r.end(text);
  });
  const parts: Buffer[] = [];
  for await (const c of res) parts.push(c as Buffer);
  return { status: res.statusCode ?? 0, data: JSON.parse(Buffer.concat(parts).toString("utf8")) as T };
}
