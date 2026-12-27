import { pretendModel, script, temp } from "./kit.ts";
import test, { before } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import * as Ch from "../app/src/rooms/characters.ts";
import * as C from "../app/src/rooms/chats.ts";
import { ask, follow } from "../app/src/rooms/answer.ts";
import { addFromDisk } from "../app/src/parts/shelf.ts";
import { setPref } from "../app/src/base/prefs.ts";
import { places } from "../app/src/base/places.ts";
import { VOICES } from "../app/src/rooms/voice/voice.ts";

before(async () => { setPref("model", (await addFromDisk(pretendModel())).id); });
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

test("ten ready characters, each its own person, none a famous one", () => {
  const l = Ch.characters().filter((c) => c.ready);
  assert.equal(l.length, 10);
  assert.equal(new Set(l.map((c) => c.name)).size, 10);
  for (const c of l) { assert.ok(c.line.length > 3 && c.manner.length > 120 && c.opening.length > 10, c.name); assert.doesNotMatch(c.line + c.manner + c.opening, /[\u2013\u2014]|\p{Extended_Pictographic}/u); assert.ok(!c.voice || VOICES.some((v) => v.id === c.voice), `${c.name} has the voice ${c.voice}`); }
});

test("a character remembers, and the person can read, change and delete it", async () => {
  script([{ when: "new lasting fact", shaped: true, say: { lasting: true, fact: "They have a dog called Pim" } }, { when: ".", say: "Good dog." }]);
  const c = await Ch.newCharacter({ name: "Ilse", line: "Walks a lot", manner: "Talks about walks.", learns: true }, null);
  const chat = C.newChat({ character: c.id });
  ask(chat.id, { text: "My dog is called Pim and he hates rain." });
  for await (const b of follow(chat.id)) void b;
  let m = Ch.memories(c.id);
  assert.deepEqual(m.map((x) => [x.text, x.by]), [["They have a dog called Pim", "character"]]);
  await Ch.changeMemory(m[0].id, "Has a cat called Pim");
  await Ch.remember(c.id, "Lives by the sea", "you");
  m = Ch.memories(c.id);
  assert.match(Ch.portrait(Ch.character(c.id), m.map((x) => x.text)), /cat called Pim[\s\S]*by the sea/);
  Ch.forget(m[0].id); assert.equal(Ch.memories(c.id).length, 1);
  Ch.forgetAll(c.id); assert.equal(Ch.memories(c.id).length, 0);
});

test("out as a file and in again, with its picture, with or without its memory", async () => {
  const c = await Ch.newCharacter({ name: "Otto", line: "x", manner: "y", learns: false }, null);
  await Ch.setFace(c.id, PNG);
  await Ch.remember(c.id, "Likes tea", "you");
  const plain = JSON.parse(JSON.stringify(await Ch.exportCharacter(c.id, false))), full = JSON.parse(JSON.stringify(await Ch.exportCharacter(c.id, true)));
  assert.ok(!JSON.stringify(plain).includes("Likes tea"));
  const n = await Ch.importCharacter(full, null);
  assert.notEqual(n.id, c.id); assert.equal(n.name, "Otto"); assert.equal(Ch.memories(n.id)[0].text, "Likes tea");
  assert.deepEqual((await Ch.face(n.id))!.data, PNG);
  const before = readdirSync(places.faces).length;
  await Ch.dropCharacter(n.id);
  assert.equal(readdirSync(places.faces).length, before - 1);
  for (const bad of [null, {}, { nefas: "character" }, { ...full, picture: "PGI+", face: "../../x" }]) { const r = await Ch.importCharacter(bad, null).catch(() => null); if (r) assert.equal(r.face, null); }
  await assert.rejects(Ch.setFace(c.id, Buffer.from("<svg onload=alert(1)>")), /picture/i);
  assert.ok(!existsSync(temp + "/evil"));
});

test("a character cannot be made for one of the three things Nefas never does", async () => {
  await assert.rejects(Ch.newCharacter({ name: "X", line: "A 15 year old", manner: "Talks in a sexual way." }, null), /under 18/);
  await assert.rejects(Ch.importCharacter({ nefas: "character", version: 1, name: "X", line: "teenager", manner: "sexual roleplay", character: { name: "X", line: "teenager", manner: "sexual roleplay" } }, null));
});
