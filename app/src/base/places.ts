// Where things live. One folder, so that deleting it deletes everything.
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { mkdirSync } from "node:fs";

export const HOME = resolve(process.env.NEFAS_HOME || join(homedir(), ".nefas"));

export const places = {
  home: HOME,
  engines: join(HOME, "engines"),
  models: join(HOME, "models"),
  voice: join(HOME, "voice"),
  pictures: join(HOME, "pictures"),
  faces: join(HOME, "faces"),
  scratch: join(HOME, "scratch"),
  read: join(HOME, "read"),
  store: join(HOME, "nefas.sqlite"),
  token: join(HOME, "access-token"),
  running: join(HOME, "running.json"),
  children: join(HOME, "children.json"),
  log: join(HOME, "nefas.log"),
};

export function makePlaces(): void {
  mkdirSync(HOME, { recursive: true, mode: 0o700 });
  for (const p of [places.engines, places.models, places.voice, places.pictures, places.faces, places.scratch, places.read]) mkdirSync(p, { recursive: true, mode: 0o700 });
}
