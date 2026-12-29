// Settings. Each one has a default that is the careful choice.
import { row, run } from "./store.ts";

export interface Prefs {
  model: string | null;
  web: boolean;
  searchWith: "tavily" | "wikipedia" | "searxng";
  searchToken: string;
  searchAddress: string;
  phone: boolean;
  relay: string;
  words: string;
  idleMinutes: number;
  /** Gigabytes on disk for what the models have read in the chats. 0 switches it off. */
  keepRead: number;
  memoryRoom: number;
  graphics: "auto" | "off";
  threads: number;
  pictureEngine: string;
  voice: string;
  voiceSpeed: number;
  hearing: "english" | "many";
  theme: "system" | "light" | "dark";
  firstRunDone: boolean;
  port: number;
}

export const DEFAULTS: Prefs = {
  model: null,
  web: false,
  searchWith: "tavily",
  searchToken: "",
  searchAddress: "",
  phone: false,
  relay: "wss://nefas.app/relay",
  words: "",
  idleMinutes: 15,
  keepRead: 4,
  memoryRoom: 0,
  graphics: "auto",
  threads: 0,
  pictureEngine: "",
  voice: "low",
  voiceSpeed: 1,
  hearing: "english",
  theme: "system",
  firstRunDone: false,
  port: 4747,
};

const FIXED: Partial<Prefs> = {};
if (process.env.NEFAS_GRAPHICS === "off") FIXED.graphics = "off";
if (process.env.NEFAS_THREADS) FIXED.threads = Math.max(1, Number(process.env.NEFAS_THREADS) || 1);
if (process.env.NEFAS_PORT) FIXED.port = Number(process.env.NEFAS_PORT);
if (process.env.NEFAS_RELAY) FIXED.relay = process.env.NEFAS_RELAY;

export function pref<K extends keyof Prefs>(name: K): Prefs[K] {
  if (name in FIXED) return FIXED[name] as Prefs[K];
  const r = row<{ value: string }>("SELECT value FROM prefs WHERE name=?", name);
  return r ? (JSON.parse(r.value) as Prefs[K]) : DEFAULTS[name];
}

export function allPrefs(): Prefs {
  return Object.fromEntries((Object.keys(DEFAULTS) as (keyof Prefs)[]).map((k) => [k, pref(k)])) as unknown as Prefs;
}

const CHOICES: Partial<Record<keyof Prefs, readonly unknown[]>> = {
  searchWith: ["tavily", "wikipedia", "searxng"], graphics: ["auto", "off"], hearing: ["english", "many"], theme: ["system", "light", "dark"], keepRead: [0, 4, 20],
};

export function setPref<K extends keyof Prefs>(name: K, value: Prefs[K]): void {
  if (!(name in DEFAULTS)) throw new TypeError(`no setting called ${String(name)}`);
  const d = DEFAULTS[name];
  if (d !== null && typeof value !== typeof d) throw new TypeError(`${name} has the wrong shape`);
  if (d === null && value !== null && typeof value !== "string") throw new TypeError(`${name} has the wrong shape`);
  if (typeof value === "string" && value.length > 8000) throw new TypeError(`${name} is too long`);
  if (typeof value === "number" && (!Number.isFinite(value) || value < 0)) throw new TypeError(`${name} must be a number`);
  if (CHOICES[name] && !CHOICES[name].includes(value)) throw new TypeError(`${name} has no such choice`);
  run("INSERT INTO prefs(name,value) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value", name, JSON.stringify(value));
}

/** Small secrets of the house itself, never shown in Settings and never part of an export. */
export const quiet = (name: string) => row<{ value: string }>("SELECT value FROM quiet WHERE name=?", name)?.value ?? null;
export const setQuiet = (name: string, value: string | null) => (value === null ? run("DELETE FROM quiet WHERE name=?", name) : run("INSERT INTO quiet(name,value) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value", name, value));
