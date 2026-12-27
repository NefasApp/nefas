// Opening archives. Small readers for exactly what Nefas needs: tar.gz and zip. Every name inside is checked before a
// file is written, so an archive can never put something outside its own folder.
import { inflateRawSync, createGunzip } from "node:zlib";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, open, symlink, writeFile, type FileHandle } from "node:fs/promises";
import { dirname, join, normalize, isAbsolute, sep } from "node:path";
import { once } from "node:events";
import { Trouble } from "../base/trouble.ts";

const bad = (name: string) => new Trouble("bad-archive", `The archive holds a file with a name that is not allowed (${name.slice(0, 80)}).`, "It was not opened. Download it again from its own source.");

export function innerPath(root: string, name: string): string {
  const n = normalize(name.replaceAll("\\", "/"));
  if (!name || name.includes("\0") || isAbsolute(n) || /^[a-z]:/i.test(name) || n === ".." || n.startsWith(".." + sep) || n.startsWith("../")) throw bad(name);
  return join(root, n);
}

export async function untar(file: string, into: string, strip?: string): Promise<void> {
  const src = createReadStream(file).pipe(createGunzip());
  let held: Buffer = Buffer.alloc(0);
  const it = src[Symbol.asyncIterator]();
  const take = async (n: number): Promise<Buffer | null> => {
    const parts: Buffer[] = [held];
    let have = held.length;
    while (have < n) {
      const { value, done } = await it.next();
      if (done) return have === 0 ? null : (() => { throw new Trouble("bad-archive", "The archive ends too early.", "Download it again."); })();
      parts.push(value as Buffer);
      have += (value as Buffer).length;
    }
    const all = parts.length === 1 ? held : Buffer.concat(parts);
    held = all.subarray(n);
    return all.subarray(0, n);
  };
  const str = (b: Buffer, a: number, n: number) => { const s = b.subarray(a, a + n); const z = s.indexOf(0); return s.subarray(0, z < 0 ? n : z).toString("utf8"); };
  let longName = "", longLink = "";
  for (;;) {
    const h = await take(512);
    if (!h || h.every((x) => x === 0)) break;
    const size = h[124] & 0x80 ? Number(h.readBigUInt64BE(128)) : parseInt(str(h, 124, 12).trim() || "0", 8);
    const mode = parseInt(str(h, 100, 8).trim() || "0", 8);
    const type = String.fromCharCode(h[156] || 48);
    const prefix = str(h, 257, 5) === "ustar" ? str(h, 345, 155) : "";
    let name = longName || (prefix ? prefix + "/" : "") + str(h, 0, 100);
    const link = longLink || str(h, 157, 100);
    const pad = (512 - (size % 512)) % 512;
    if (type === "L" || type === "K" || type === "x" || type === "g") {
      const body = (await take(size + pad))?.subarray(0, size) ?? Buffer.alloc(0);
      if (type === "L") longName = str(body, 0, body.length);
      else if (type === "K") longLink = str(body, 0, body.length);
      else if (type === "x") { const m = body.toString("utf8"); longName = m.match(/\d+ path=(.*)\n/)?.[1] ?? longName; longLink = m.match(/\d+ linkpath=(.*)\n/)?.[1] ?? longLink; }
      continue;
    }
    longName = ""; longLink = "";
    if (strip) { if (name.replace(/\/$/, "") === strip) { await take(size + pad); continue; } if (!name.startsWith(strip + "/")) throw bad(name); name = name.slice(strip.length + 1); }
    const to = innerPath(into, name);
    if (type === "5") await mkdir(to, { recursive: true });
    else if (type === "2") {
      if (!/^[\w.+-]+$/.test(link)) throw bad(link);
      await mkdir(dirname(to), { recursive: true });
      await symlink(link, to);
    } else if (type === "0" || type === "7") {
      await mkdir(dirname(to), { recursive: true });
      const out = createWriteStream(to, { mode: mode & 0o755 || 0o644, flags: "wx" });
      let left = size;
      while (left > 0) {
        const part = await take(Math.min(left, 1 << 20));
        if (!part) throw new Trouble("bad-archive", "The archive ends too early.", "Download it again.");
        left -= part.length;
        if (!out.write(part)) await once(out, "drain");
      }
      await new Promise<void>((ok, no) => out.end((e?: Error | null) => (e ? no(e) : ok())));
      if (pad) await take(pad);
      continue;
    } else throw bad(name);
    if (size + pad) await take(size + pad);
  }
}

export interface Entry { name: string; size: number; packed: number; method: number; at: number }

/** Reading a zip by its table at the end. Also used for docx and xlsx, which are zips. */
export class Zip {
  readonly entries = new Map<string, Entry>();
  #f: FileHandle;
  private constructor(f: FileHandle) { this.#f = f; }

  static async open(file: string): Promise<Zip> {
    const f = await open(file, "r");
    try {
      const z = new Zip(f);
      const { size } = await f.stat();
      const tail = Buffer.alloc(Math.min(size, 66_000));
      await f.read(tail, 0, tail.length, size - tail.length);
      const e = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
      if (e < 0) throw new Trouble("bad-archive", "This file is damaged and cannot be opened.", "Open it in its own program and save it again.");
      const n = tail.readUInt16LE(e + 10), len = tail.readUInt32LE(e + 12), at = tail.readUInt32LE(e + 16);
      if (n === 0xffff || at === 0xffffffff || len > 64_000_000 || at + len > size) throw new Trouble("bad-archive", "This file is too big or damaged.", "Try a smaller one.");
      const table = Buffer.alloc(len);
      await f.read(table, 0, len, at);
      for (let p = 0, i = 0; i < n && p + 46 <= len; i++) {
        const nl = table.readUInt16LE(p + 28);
        const name = table.subarray(p + 46, p + 46 + nl).toString("utf8");
        if (table.readUInt16LE(p + 8) & 1) throw new Trouble("has-password", "This file has a password on it.", "Save a copy without the password.");
        z.entries.set(name, { name, method: table.readUInt16LE(p + 10), packed: table.readUInt32LE(p + 20), size: table.readUInt32LE(p + 24), at: table.readUInt32LE(p + 42) });
        p += 46 + nl + table.readUInt16LE(p + 30) + table.readUInt16LE(p + 32);
      }
      return z;
    } catch (e) { await f.close(); throw e; }
  }

  async read(name: string, max = 200_000_000): Promise<Buffer | null> {
    const e = this.entries.get(name);
    if (!e) return null;
    if (e.size > max || e.packed > max) throw new Trouble("too-big", "A part of this file is too big to read.", "Split it into smaller files.");
    const head = Buffer.alloc(30);
    await this.#f.read(head, 0, 30, e.at);
    const body = Buffer.alloc(e.packed);
    await this.#f.read(body, 0, e.packed, e.at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28));
    if (e.method === 0) return body;
    if (e.method === 8) return inflateRawSync(body, { maxOutputLength: Math.max(1, Math.min(max, e.size || max)) });
    throw new Trouble("bad-archive", "This file is packed in a way Nefas does not know.", "Save it again in its own program.");
  }

  close = () => this.#f.close();
}

const RUNS = /(^|\/)(sd-cli|sd-server|llama-[\w-]+)$|\.(so|dylib)(\.|$)/;

export async function unzip(file: string, into: string): Promise<void> {
  const z = await Zip.open(file);
  try {
    for (const e of z.entries.values()) {
      const to = innerPath(into, e.name);
      if (e.name.endsWith("/")) { await mkdir(to, { recursive: true }); continue; }
      await mkdir(dirname(to), { recursive: true });
      await writeFile(to, (await z.read(e.name, 1_500_000_000))!, { mode: RUNS.test(e.name) ? 0o755 : 0o644, flag: "wx" });
    }
  } finally { await z.close(); }
}
