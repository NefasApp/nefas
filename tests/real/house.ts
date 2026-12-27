// The house for the real tests. It is kept between runs, so that the model is downloaded once: NEFAS_REAL_HOME, or a folder
// next to the other temporary things.
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
process.env.NEFAS_HOME = resolve(process.env.NEFAS_REAL_HOME || join(tmpdir(), "nefas-real"));
process.env.NEFAS_GRAPHICS = "off";
process.env.NEFAS_THREADS ??= "3";
process.env.NEFAS_NO_OPEN = "1";
delete process.env.NEFAS_ENGINE;
