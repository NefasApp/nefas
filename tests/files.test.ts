import { folder, temp } from "./kit.ts";
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, realpathSync, renameSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { docx, pdf, pptx, xlsx } from "./papers.ts";
import { pagesOf, closeReader } from "../app/src/rooms/files/desk.ts";
import { cells } from "../app/src/rooms/files/read.ts";
import { kindOf } from "../app/src/rooms/files/kinds.ts";
import * as S from "../app/src/rooms/files/shelves.ts";
import { searchShelf } from "../app/src/rooms/files/search.ts";
import { listen } from "../app/src/base/events.ts";
import { Trouble } from "../app/src/base/trouble.ts";
import { FINDER, finderHere } from "../app/src/brain/meaning.ts";
import { makePlaces, places } from "../app/src/base/places.ts";

after(closeReader);
const f = folder("home papers", {
  "lease.pdf": pdf(["Lease agreement\nBetween the owner and the tenant.", "Pets are allowed\nwith a deposit of 300.", "The notice period is three months."]),
  "letters/letter.docx": docx(["Dear landlord,", "the heating is broken & cold.", null, "Second page: please call before Friday."]),
  "money.xlsx": xlsx({ Bills: [["Month", "Electricity", "Paid on"], ["January", 84.5, "date:45306"], ["February", 91, "date:45337"]], Notes: [["Ask about the meter"]] }),
  "talk.pptx": pptx(["Welcome", "Our roof needs repair"]),
  "list.csv": "name;phone\n\"Smith; Ann\";555\nBob;777\n",
  "notes.md": "# Garden\n\nTomatoes go out in May.",
  "code/app.py": "def total(x):\n    return sum(x)\n",
  "old.txt": Buffer.from("caf\xe9 du monde", "latin1"),
  ".env": "TOKEN=hello", "id_rsa": "secret", "wallet.dat": "secret", "node_modules/a/index.js": "x", ".git/config": "x", "broken.pdf": "%PDF-1.4 nothing", "movie.mp4": "x",
});
const at = (n: string) => join(f, n);

test("each kind of file becomes pages of text", async () => {
  const p = await pagesOf(at("lease.pdf"), "pdf");
  assert.equal(p.length, 3);
  assert.deepEqual([p[1].page, p[1].text], [2, "Pets are allowed\nwith a deposit of 300."]);
  const w = await pagesOf(at("letters/letter.docx"), "word");
  assert.match(w[0].text, /broken & cold/);
  assert.deepEqual([w[1].page, w[1].text], [2, "Second page: please call before Friday."]);
  const s = await pagesOf(at("money.xlsx"), "sheet");
  assert.match(s[0].text, /Month: January \| Electricity: 84\.5 \| Paid on: 2024-01-15/);
  assert.equal(s[0].spot, "sheet Bills, rows 2 to 3");
  assert.match(s[1].text, /Ask about the meter/);
  assert.equal((await pagesOf(at("talk.pptx"), "slides"))[1].spot, "slide 2");
  assert.equal((await pagesOf(at("list.csv"), "table"))[0].text, "name: Smith; Ann | phone: 555\nname: Bob | phone: 777");
  assert.equal((await pagesOf(at("old.txt"), "text"))[0].text, "café du monde");
});

test("tables with quotes, line ends and tabs", () => {
  assert.deepEqual(cells('a,"b ""c""",d\r\n"x\ny",,z'), [["a", 'b "c"', "d"], ["x\ny", "", "z"]]);
});

test("a broken file says so and does not stop the next one", async () => {
  await assert.rejects(pagesOf(at("broken.pdf"), "pdf"), Trouble);
  assert.equal((await pagesOf(at("notes.md"), "text")).length, 1);
});

test("files that hold passwords, and folders of programs, are left alone", async () => {
  for (const n of [".env", "id_rsa", "wallet.dat", "server.key", "cert.pem", "my.kdbx", "secrets.json", "credentials", ".bashrc", "prod.env"]) assert.equal(kindOf(n), null, n);
  const found = (await S.walk(f)).map((x) => x.path.replaceAll("\\", "/")).sort();
  assert.deepEqual(found, ["broken.pdf", "code/app.py", "lease.pdf", "letters/letter.docx", "list.csv", "money.xlsx", "notes.md", "old.txt", "talk.pptx"]);
});

test("links in a folder are not followed", { skip: process.platform === "win32" }, async () => {
  const g = folder("with a link", { "a.txt": "a" });
  symlinkSync("/etc/hosts", join(g, "hosts.txt"));
  symlinkSync(homedir(), join(g, "home"));
  assert.deepEqual((await S.walk(realpathSync(g))).map((x) => x.path), ["a.txt"]);
});

test("the whole disk, Nefas's own folder and missing places are not taken", async () => {
  makePlaces();
  for (const p of ["/", places.home, places.models, join(temp, "nothing here"), at("notes.md"), ""]) await assert.rejects(S.addShelf(p), Trouble, p);
});

test("a folder is read with progress, answers name file and page", async () => {
  const s = await S.addShelf(f);
  const seen: string[] = [];
  const off = listen((e) => { if (e.kind === "reading") seen.push(`${e.state} ${e.done}/${e.all}`); });
  await S.readShelf(s.id);
  off();
  assert.equal(seen[0], "looking 0/0");
  assert.equal(seen.at(-1), "done 9/9");
  assert.equal(S.papers(s.id).find((p) => p.path === "broken.pdf")!.state, "failed");
  const r = await searchShelf(s.id, "Can I keep a pet, and what is the deposit?");
  assert.deepEqual([r[0].title, r[0].page], ["lease.pdf", 2]);
  assert.equal((await searchShelf(s.id, "when do tomatoes go out"))[0].title, "notes.md");
  assert.match((await searchShelf(s.id, "electricity in February"))[0].text, /91/);
  const l = await searchShelf(s.id, "Which files are in this folder?");
  assert.match(l[0].text, /9 files:[\s\S]*money\.xlsx/);
  assert.equal((await searchShelf(s.id, "summarise letter.docx"))[0].title, "letters/letter.docx");
});

test("changed, new, moved and deleted files are noticed", async () => {
  const s = await S.addShelf(f);
  writeFileSync(at("notes.md"), "# Garden\n\nTomatoes go out in June this year, says the almanac.");
  writeFileSync(at("new.txt"), "The boiler was serviced in October.");
  renameSync(at("talk.pptx"), at("speech.pptx"));
  rmSync(at("old.txt"));
  await S.readShelf(s.id);
  assert.match((await searchShelf(s.id, "when do tomatoes go out"))[0].text, /June/);
  assert.equal((await searchShelf(s.id, "boiler serviced"))[0].title, "new.txt");
  const names = S.papers(s.id).map((p) => p.path);
  assert.ok(names.includes("speech.pptx") && !names.includes("talk.pptx") && !names.includes("old.txt"));
});

test("search by meaning runs when the file finder is here", async () => {
  mkdirSync(places.models, { recursive: true });
  const m = join(places.models, FINDER.file);
  writeFileSync(m, "GGUF"); truncateSync(m, FINDER.bytes);
  assert.ok(finderHere());
  const s = await S.addShelf(f);
  await S.readShelf(s.id);
  const v = S.vectors(s.id);
  assert.equal(v.n, 384);
  assert.equal(v.ids.length, S.shelves()[0].pieces, "files read before the finder came were read again");
  assert.equal((await searchShelf(s.id, "the notice period, how many months"))[0].page, 3);
  const { stopFinder } = await import("../app/src/brain/meaning.ts");
  await stopFinder();
});

test("a file can only be opened from inside its folder", { skip: process.platform === "win32" }, async () => {
  const s = await S.addShelf(f);
  const p = S.papers(s.id).find((x) => x.path === "new.txt")!;
  assert.equal(await S.placeOf(p), realpathSync(at("new.txt")));
  rmSync(at("new.txt")); symlinkSync("/etc/hosts", at("new.txt"));
  await assert.rejects(S.placeOf(p), (e: Trouble) => e.code === "outside");
});

test("many files at once", async () => {
  const many = folder("many", Object.fromEntries(Array.from({ length: 1500 }, (_, i) => [`d${i % 30}/note ${i}.txt`, `Note number ${i}. The code word of this note is word${i}x.`])));
  const s = await S.addShelf(many);
  const { stopFinder } = await import("../app/src/brain/meaning.ts");
  const t = Date.now();
  await S.readShelf(s.id);
  const first = Date.now() - t;
  const t2 = Date.now();
  await S.readShelf(s.id);
  assert.ok(Date.now() - t2 < Math.max(1500, first / 2), "the second look only checks what changed");
  assert.equal((await searchShelf(s.id, "which note has word777x"))[0].title, `d${777 % 30}/note 777.txt`);
  appendFileSync(join(many, "d0/note 0.txt"), " And a bicycle.");
  assert.equal((await searchShelf(s.id, "bicycle"))[0].title, "d0/note 0.txt");
  await stopFinder();
  S.dropShelf(s.id);
  assert.throws(() => S.shelf(s.id));
});
