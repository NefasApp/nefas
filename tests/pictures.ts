// The files of the picture model as empty files of the right size. They take no room on the disk, and the stand-in painter does not read them.
import { truncate, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { repo } from "./kit.ts";
import { makePlaces, places } from "../app/src/base/places.ts";
import { setPref } from "../app/src/base/prefs.ts";
import { PICTURE_MODEL } from "../app/src/parts/picture-parts.ts";

export async function pictureParts(): Promise<void> {
  makePlaces();
  setPref("pictureEngine", join(repo, "tests", "stand-in", "painter.mjs"));
  for (const p of PICTURE_MODEL.parts) { const at = join(places.models, `picture-${p.as}${/\.\w+$/.exec(p.file)![0]}`); await writeFile(at, ""); await truncate(at, p.bytes); }
}
