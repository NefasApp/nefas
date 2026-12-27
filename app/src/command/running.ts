// Is Nefas running already? The note it left says where, and only somebody who can read that note may talk to it.
import { readFile } from "node:fs/promises";
import { places } from "../base/places.ts";
import { handJson } from "../base/inside.ts";

export interface Running { pid: number; port: number; hand: string; version: string; started: number }

export async function running(): Promise<Running | null> {
  try {
    const r = JSON.parse(await readFile(places.running, "utf8")) as Running;
    const s = await handJson<{ port?: number }>(r.port, "GET", "/hand/state", r.hand);
    return s.data.port === r.port ? r : null;
  } catch { return null; }
}
export const hand = async <T>(r: Running, method: "GET" | "POST", path: string) => (await handJson<T>(r.port, method, path, r.hand)).data;
