// Everything the window can ask for. The doors marked `phone` are also open to a paired phone; the rest never is.
import { readdir, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, parse, resolve } from "node:path";
import { listen } from "../base/events.ts";
import { places } from "../base/places.ts";
import { allPrefs, setPref, type Prefs } from "../base/prefs.ts";
import { openOutside } from "../base/run.ts";
import { closeStore, rows } from "../base/store.ts";
import { Trouble } from "../base/trouble.ts";
import { bringFinder, FINDER, finderHere, stopFinder } from "../brain/meaning.ts";
import { inLine, mood, rest, wake } from "../brain/runner.ts";
import { look } from "../machine/look.ts";
import { suggest, type Sized } from "../machine/fit.ts";
import * as shelf from "../parts/shelf.ts";
import { ANSWERING, PAINTING, SPEAKING } from "../parts/engines.ts";
import * as host from "../phone/host.ts";
import { ask, follow, isBusy, judgeWith, stopAnswer } from "../rooms/answer.ts";
import * as chars from "../rooms/characters.ts";
import * as chats from "../rooms/chats.ts";
import { closeReader } from "../rooms/files/desk.ts";
import * as files from "../rooms/files/shelves.ts";
import * as pics from "../rooms/pictures/pictures.ts";
import * as tasks from "../rooms/tasks/tasks.ts";
import * as voice from "../rooms/voice/voice.ts";
import { door, given, need, num, orNull, Raw, strings, text, yesNo, type Call } from "./desk.ts";
import { newToken, onlyThisWindow, readToken } from "./rules.ts";
import { askFor, knows, letIn, originOf, sendAway, sites, stateFor } from "./sites.ts";
import { VERSION } from "../version.ts";

const PHONE = { phone: true };
let port = 0;
export const houseAt = (p: number) => { port = p; };

// ---- the house ----
const HIDDEN: (keyof Prefs)[] = ["searchToken"];
const shownPrefs = () => { const p = allPrefs(); return { ...p, searchToken: p.searchToken ? "set" : "" }; };
async function models() {
  const all = await shelf.allModels(), c = await look(), { pick, verdicts } = suggest(c, all as Sized[]);
  const own = shelf.KNOWN.some((m) => m.id === pick?.id) ? pick : suggest(c, shelf.KNOWN).pick;
  return { machine: c, pick: own?.id ?? null, engineBytes: shelf.answeringReady() ? 0 : shelf.answeringArchive().bytes, loads: shelf.loadList(),
    models: all.map((m, i) => ({ id: m.id, name: m.name, maker: m.maker, says: m.says, licence: m.licence, from: m.repo ? `https://huggingface.co/${m.repo}` : "", bytes: m.bytes, sees: !!m.eyes, eyesBytes: m.eyes?.bytes ?? 0, here: shelf.isHere(m), eyes: shelf.hasEyes(m), own: !!m.own, path: m.path ?? null, memoryGB: m.memoryGB, fit: verdicts[i].fit, why: verdicts[i].why })) };
}

door("GET /house", async (c) => {
  if (c.from === "phone") { const m = await models(); return { version: VERSION, phone: true, mood: mood(), model: allPrefs().model, web: allPrefs().web, models: m.models.filter((x) => x.here).map(({ id, name, eyes, sees }) => ({ id, name, eyes, sees, here: true })), voice: voice.voiceState(), pictures: pics.pictureState(), shelves: files.shelves().map(({ id, name, files }) => ({ id, name, files })), characters: chars.characters().map(({ id, name, line, voice: v, opening }) => ({ id, name, line, voice: v, opening })) }; }
  const p = allPrefs();
  return { version: VERSION, phone: false, home: places.home, user: homedir(), mood: mood(), prefs: shownPrefs(), ...(await models()), voice: voice.voiceState(), pictures: pics.pictureState(), finder: { here: finderHere(), bytes: FINDER.bytes }, line: host.phoneState(), model: p.model, web: p.web, port };
}, PHONE);
door("GET /events", (c) => events(c), PHONE);
async function* events(c: Call): AsyncGenerator<unknown> {
  const q: unknown[] = [];
  let ring = () => {};
  // a phone hears about chats and pictures, not about the rest of the house
  const off = listen((e) => { if (c.from !== "window" && !["model", "chat", "chats", "painting", "pictures"].includes(e.kind)) return; q.push(e); ring(); });
  const stop = () => ring();
  c.signal.addEventListener("abort", stop);
  const beat = setInterval(() => { q.push({ kind: "beat" }); ring(); }, 20_000);
  try { yield { kind: "hello" }; for (;;) { while (q.length) yield q.shift(); if (c.signal.aborted) return; await new Promise<void>((ok) => { ring = ok; }); } } finally { off(); clearInterval(beat); c.signal.removeEventListener("abort", stop); }
}
door("PATCH /prefs", (c) => {
  for (const [k, v] of Object.entries(c.body)) {
    if (k === "phone" || k === "model") continue; // these two have their own doors
    if (k === "relay" && v && !/^wss:\/\/[^\s/?#@]+(\/[^\s?#]*)?$|^ws:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/[^\s?#]*)?$/.test(String(v))) throw new Trouble("bad-address", "A relay address starts with wss://", "Check it and try again.");
    if (k === "searchAddress" && v && !/^https?:\/\/[^\s@]+$/.test(String(v))) throw new Trouble("bad-address", "A search address starts with http:// or https://", "Check it and try again.");
    try { setPref(k as keyof Prefs, v as never); } catch (e) { throw new Trouble("bad-setting", "That setting cannot have that value.", (e as Error).message); }
    if (k === "keepRead") chats.tidyCopies();
  }
  return shownPrefs();
});
void HIDDEN;

// ---- models ----
door("GET /models", () => models());
door("POST /models/look", (c) => shelf.lookOnHub(need(c.body.address, "The address", 500)));
door("POST /models/own", async (c) => { const p = text(c.body.path, 2000); return p ? shelf.addFromDisk(p) : shelf.addFromHub(need(c.body.address, "The address", 500), need(c.body.file, "The file", 500)); });
door("POST /models/:id/bring", async (c) => { await shelf.model(c.v.id); void shelf.bringModel(c.v.id, !!yesNo(c.body.eyes)).catch(() => {}); return { ok: true }; });
door("POST /loads/:id/stop", (c) => { shelf.stopLoad(c.v.id); return { ok: true }; });
door("DELETE /models/:id", async (c) => { if (mood().model === c.v.id) await inLine(rest); await shelf.removeModel(c.v.id); return { ok: true }; });
door("POST /model", async (c) => { const m = await shelf.model(need(c.body.id, "The model")); if (!shelf.isHere(m)) throw new Trouble("not-here", `${m.name} is not on this computer yet.`, "Download it first."); setPref("model", m.id); if (yesNo(c.body.wake)) void inLine(() => wake(m.id)).catch(() => {}); return { ok: true }; }, PHONE);
door("POST /model/rest", async () => { await inLine(rest); return { ok: true }; });

// ---- chats ----
door("GET /chats", () => ({ chats: chats.chatList(), drawers: chats.drawers() }), PHONE);
door("POST /chats", (c) => chats.newChat({ ...given({ drawer: orNull(c.body.drawer), character: orNull(c.body.character), shelf: orNull(c.body.shelf), words: text(c.body.words, 8000) }), from_phone: c.from === "phone" ? 1 : 0 }), PHONE);
door("GET /chats/:id", (c) => ({ chat: chats.chat(c.v.id), lines: chats.thread(c.v.id), busy: isBusy(c.v.id) }), PHONE);
door("PATCH /chats/:id", (c) => chats.changeChat(c.v.id, given({ title: text(c.body.title, 200), drawer: orNull(c.body.drawer), character: orNull(c.body.character), shelf: orNull(c.body.shelf), words: text(c.body.words, 8000) })), PHONE);
door("DELETE /chats/:id", (c) => { stopAnswer(c.v.id); chats.dropChat(c.v.id); return { ok: true }; }, PHONE);
door("POST /chats/:id/ask", (c) => {
  const b = c.body, web = !!yesNo(b.web);
  ask(c.v.id, { text: text(b.text, 500_000), images: strings(b.images, 6), above: orNull(b.above), model: text(b.model, 200), second: text(b.second, 200), think: yesNo(b.think), spoken: yesNo(b.spoken), web, warmth: num(b.warmth), again: text(b.again, 60) });
  return follow(c.v.id);
}, PHONE);
door("GET /chats/:id/follow", (c) => follow(c.v.id), PHONE);
door("POST /chats/:id/stop", (c) => { stopAnswer(c.v.id); return { ok: true }; }, PHONE);
door("POST /chats/:id/turn", (c) => { chats.turnTo(c.v.id, need(c.body.line, "The line")); return { lines: chats.thread(c.v.id) }; }, PHONE);
door("POST /chats/:id/keep", (c) => { chats.keep(c.v.id, need(c.body.line, "The line")); return { lines: chats.thread(c.v.id) }; }, PHONE);
door("GET /pairs/:id", (c) => chats.pairOf(c.v.id), PHONE);
door("GET /chats/:id/text", (c) => new Raw(Buffer.from(chats.asText(c.v.id)), "text/markdown; charset=utf-8", "chat.md"));
door("GET /find", (c) => chats.findChats(c.query.get("q")?.slice(0, 300) ?? ""), PHONE);
door("POST /export", (c) => new Raw(Buffer.from(JSON.stringify(chats.exportChats(strings(c.body.ids)), null, 1)), "application/json", "nefas-chats.json"));
door("POST /import", (c) => ({ count: chats.importChats(c.body) }));
door("POST /drawers", (c) => chats.newDrawer(need(c.body.name, "The name", 200)));
door("PATCH /drawers/:id", (c) => { chats.nameDrawer(c.v.id, need(c.body.name, "The name", 200)); return { ok: true }; });
door("DELETE /drawers/:id", (c) => { chats.dropDrawer(c.v.id); return { ok: true }; });

// ---- files ----
/** Pictures in a folder are described once by a model that can see, if one is awake or picked. */
const see: files.See = async (file, signal) => {
  const { readFile } = await import("node:fs/promises");
  const b = await readFile(file), kind = chars.kindOfPicture(b);
  if (!kind) return "";
  const { say } = await import("../brain/runner.ts");
  return inLine(async () => { const a = await wake(null, signal); return (await say(a, { signal, max: 220, warmth: 0.2, lines: [{ role: "user", content: [{ type: "image_url", image_url: { url: `data:image/${kind};base64,${b.toString("base64")}` } }, { type: "text", text: "Describe this picture for a search list: what it shows, and every word that can be read in it. Plain sentences." }] }] })).text; });
};
const canSee = async () => { const id = allPrefs().model; const m = id ? await shelf.model(id).catch(() => null) : null; return !!m && shelf.hasEyes(m); };
const readNow = async (id: string, pictures = false) => { void files.readShelf(id, pictures && (await canSee()) ? see : undefined).catch(() => {}); };
door("GET /shelves", () => ({ shelves: files.shelves(), reading: files.readings(), finder: { here: finderHere(), bytes: FINDER.bytes } }));
door("POST /shelves", async (c) => { const s = await files.addShelf(need(c.body.path, "The folder", 4000)); await readNow(s.id); return s; });
door("POST /shelves/:id/read", async (c) => { files.shelf(c.v.id); if (c.body.pictures && !(await canSee())) throw new Trouble("no-eyes", "The model you use cannot see pictures yet.", "Pick one in Models that can, and add its eyes."); await readNow(c.v.id, !!c.body.pictures); return { ok: true }; });
door("GET /shelves/:id/papers", (c) => files.papers(c.v.id));
door("DELETE /shelves/:id", (c) => { files.dropShelf(c.v.id); return { ok: true }; });
door("POST /finder", async () => { void bringFinder().then(() => files.shelves().forEach((s) => void files.readShelf(s.id).catch(() => {}))).catch(() => {}); return { ok: true }; });
door("GET /papers/:id", async (c) => {
  const p = files.paper(Number(c.v.id));
  return { ...p, pieces: rows("SELECT id, page, spot, text FROM pieces WHERE paper=? ORDER BY id LIMIT 4000", p.id) };
});
/** The file itself, for the reading window. Only kinds that cannot run anything. */
door("GET /papers/:id/file", async (c) => {
  const p = files.paper(Number(c.v.id));
  if (!["pdf", "picture"].includes(p.kind)) throw new Trouble("no-view", "This file is shown as text.", "", 415);
  const { readFile } = await import("node:fs/promises");
  const b = await readFile(await files.placeOf(p));
  const kind = p.kind === "pdf" ? "application/pdf" : `image/${chars.kindOfPicture(b) ?? "png"}`;
  return new Raw(b, kind);
});
door("POST /papers/:id/open", async (c) => {
  const p = files.paper(Number(c.v.id));
  // scripts and web pages would run when they are opened, so those are only ever shown as text
  if (!["pdf", "word", "sheet", "slides", "picture"].includes(p.kind) && !/\.(txt|md|csv|tsv)$/i.test(p.path)) throw new Trouble("no-open", "Files of this kind are only shown as text here.", "Open it yourself from its folder.", 415);
  openOutside(await files.placeOf(p));
  return { ok: true };
});
/** Picking a folder: names of folders only. */
door("GET /folders", async (c) => {
  const at = resolve(files.fromHome((c.query.get("at") ?? "").trim() || "~"));
  const list = await readdir(at, { withFileTypes: true }).catch(() => { throw new Trouble("no-look", "Nefas may not look into that folder.", "Pick another one. On a Mac, check Files and Folders in the privacy settings."); });
  const up = dirname(at);
  return { at, up: up === at ? null : up, home: homedir(), folders: list.filter((d) => d.isDirectory() && !d.name.startsWith(".") && !d.name.startsWith("$")).map((d) => d.name).sort((a, b) => a.localeCompare(b, "en", { numeric: true })), files: list.filter((d) => d.isFile() && !d.name.startsWith(".")).length, whole: at === parse(at).root };
});

// ---- voice ----
door("GET /voice", () => voice.voiceState(), PHONE);
door("POST /voice/bring", () => { void voice.bringVoice().catch(() => {}); return { ok: true }; });
door("DELETE /voice", async () => { await voice.dropVoice(); return { ok: true }; });
door("POST /voice/hear", async (c) => ({ text: await voice.hear(c.bytes ?? Buffer.alloc(0)) }), PHONE);
door("POST /voice/say", async (c) => new Raw(await voice.speak(need(c.body.text, "The text", 6000), text(c.body.voice, 40), num(c.body.speed)), "audio/wav"), PHONE);

// ---- pictures ----
door("GET /pictures", (c) => ({ ...pics.pictureState(), pictures: pics.pictures(Number(c.query.get("before")) || undefined) }), PHONE);
door("POST /pictures/bring", () => { void pics.bringPictures().catch(() => {}); return { ok: true }; });
door("DELETE /picture-parts", async () => { await pics.dropPictureParts(); return { ok: true }; });
door("POST /pictures", async (c) => (await pics.paint({ prompt: need(c.body.prompt, "The picture", 4000), shape: text(c.body.shape, 20) as pics.Shape, size: text(c.body.size, 20) as pics.Size, seed: num(c.body.seed) })).painting, PHONE);
door("POST /pictures/:id/stop", (c) => { pics.stopPainting(c.v.id); return { ok: true }; }, PHONE);
door("GET /pictures/:id/file", async (c) => new Raw(await pics.pictureData(c.v.id), "image/png"), PHONE);
door("GET /pictures/:id/peek", async (c) => { const b = await pics.peekData(c.v.id); if (!b) throw new Trouble("no-peek", "Nothing to see yet.", "", 404); return new Raw(b, "image/png"); }, PHONE);
door("DELETE /pictures/:id", async (c) => { await pics.dropPicture(c.v.id); return { ok: true }; }, PHONE);

// ---- characters ----
const judge = async () => (allPrefs().model ? judgeWith(await wake()) : null);
const draft = (b: Record<string, unknown>): chars.Draft => given({ name: text(b.name, 200), line: text(b.line, 400), manner: text(b.manner, 8000), opening: text(b.opening, 2000), voice: orNull(b.voice), learns: yesNo(b.learns) });
/** The model is only woken when the word rules cannot tell by themselves. */
const later: import("../brain/careful.ts").Judge = async (q, t) => inLine(async () => { const j = await judge(); return j ? j(q, t) : true; });
door("GET /characters", () => chars.characters(), PHONE);
door("GET /characters/:id", (c) => ({ ...chars.character(c.v.id), memories: chars.memories(c.v.id) }), PHONE);
door("POST /characters", (c) => chars.newCharacter(draft(c.body), later));
door("PATCH /characters/:id", (c) => chars.changeCharacter(c.v.id, draft(c.body), later));
door("DELETE /characters/:id", async (c) => { await chars.dropCharacter(c.v.id); return { ok: true }; });
door("POST /characters/:id/memories", (c) => chars.remember(c.v.id, need(c.body.text, "The memory", 400), "you", later));
door("DELETE /characters/:id/memories", (c) => { chars.forgetAll(c.v.id); return { ok: true }; });
door("PATCH /memories/:id", async (c) => { await chars.changeMemory(c.v.id, need(c.body.text, "The memory", 400)); return { ok: true }; });
door("DELETE /memories/:id", (c) => { chars.forget(c.v.id); return { ok: true }; });
door("PUT /characters/:id/face", (c) => chars.setFace(c.v.id, c.bytes));
door("DELETE /characters/:id/face", (c) => chars.setFace(c.v.id, null));
door("GET /characters/:id/face", async (c) => { const f = await chars.face(c.v.id); if (!f) throw new Trouble("no-face", "This character has no picture.", "", 404); return new Raw(f.data, `image/${f.kind}`); }, PHONE);
door("GET /characters/:id/export", async (c) => new Raw(Buffer.from(JSON.stringify(await chars.exportCharacter(c.v.id, c.query.get("memory") === "yes"), null, 1)), "application/json", "character.json"));
door("POST /characters/import", (c) => chars.importCharacter(c.body, later));

// ---- tasks. None of these is open to the phone, and only the window can say yes. ----
door("GET /tasks", () => tasks.tasks());
door("GET /tasks/:id", (c) => tasks.task(c.v.id));
door("POST /tasks", (c) => tasks.propose(need(c.body.folder, "The folder", 4000), need(c.body.wish, "The task", 5000)));
door("POST /tasks/:id/yes", (c) => { if (c.from !== "window") throw new Trouble("only-window", "Only the Nefas window can say yes.", "Open it and look at the plan.", 403); return tasks.yes(c.v.id, (Array.isArray(c.body.off) ? c.body.off : []).filter((x): x is number => Number.isInteger(x))); });
door("POST /tasks/:id/no", (c) => tasks.no(c.v.id));
door("POST /tasks/:id/stop", (c) => { tasks.stopTask(c.v.id); return { ok: true }; });
door("POST /tasks/:id/undo", (c) => tasks.undo(c.v.id));
door("DELETE /tasks/:id", (c) => { tasks.dropTask(c.v.id); return { ok: true }; });

// ---- phone ----
door("GET /phone", () => host.phoneState());
door("POST /phone/on", () => { host.phoneOn(); return host.phoneState(); });
door("POST /phone/off", () => { host.phoneOff(); return host.phoneState(); });
door("POST /phone/pair", () => host.startPairing());
door("POST /phone/answer", (c) => { host.answerPairing(c.body.same === true); return host.phoneState(); });
door("POST /phone/stop-pairing", () => { host.stopPairing(); return { ok: true }; });
door("PATCH /phones/:id", (c) => { host.namePhone(c.v.id, need(c.body.name, "The name", 80)); return { ok: true }; });
door("DELETE /phones/:id", (c) => { host.dropPhone(c.v.id); return { ok: true }; });
door("POST /phone/new-house", () => { host.newHouse(); return host.phoneState(); });
door("POST /phone/wallet/words", (c) => host.walletWords(need(c.body.wallet, "The wallet", 60)));
door("POST /phone/wallet/pass", async (c) => { await host.walletPass(need(c.body.wallet, "The wallet", 60), need(c.body.nonce, "The number", 100), need(c.body.signature, "The signature", 200)); return host.phoneState(); });

// ---- settings: what is stored, what went out, and deleting everything ----
async function sizeOf(p: string): Promise<number> {
  const s = await stat(p).catch(() => null);
  if (!s) return 0;
  if (!s.isDirectory()) return s.size;
  let n = 0;
  for (const d of await readdir(p, { withFileTypes: true }).catch(() => [])) if (!d.isSymbolicLink()) n += await sizeOf(join(p, d.name));
  return n;
}
door("GET /storage", async () => ({ home: places.home, chats: (await sizeOf(places.store)) + (await sizeOf(`${places.store}-wal`)), models: await sizeOf(places.models), engines: await sizeOf(places.engines), voice: await sizeOf(places.voice), pictures: await sizeOf(places.pictures), scratch: await sizeOf(places.scratch), read: await sizeOf(places.read) }));
door("POST /storage/tidy", async () => { for (const f of shelf.strayParts()) await rm(join(places.models, f), { force: true }); await rm(places.scratch, { recursive: true, force: true }); return { ok: true }; });
door("GET /went-out", () => rows("SELECT at, why, host, what FROM went_out ORDER BY id DESC LIMIT 300"));
door("GET /engines", () => [{ what: "Answers", name: "llama.cpp", ...ANSWERING, archives: undefined }, { what: "Pictures", name: "stable-diffusion.cpp", ...PAINTING, archives: undefined }, { what: "Voice", name: "sherpa-onnx", version: SPEAKING.version, licence: SPEAKING.licence, from: SPEAKING.from }]);
door("GET /access-token", async () => ({ token: await readToken(), address: `http://localhost:${port}/v1` }));
door("POST /access-token", async () => ({ token: await newToken(), address: `http://localhost:${port}/v1` }));
door("POST /windows/close", () => ({ token: onlyThisWindow() }));

// ---- websites with Connect Nefas: only this window can say yes, and take it back ----
door("GET /sites", () => ({ sites: sites() }));
door("GET /sites/one", async (c) => ({ known: !!knows(originOf(c.query.get("origin"), port)), ...(await stateFor()) }));
door("POST /sites", async (c) => { const { key, site } = letIn(originOf(c.body.origin, port), c.body.name); return { key, id: site.id, ...(await stateFor()) }; });
door("DELETE /sites/:id", (c) => { sendAway(c.v.id); return { ok: true }; });
/** For browsers that keep a website away from this computer: the small window asks for the site. */
door("POST /sites/ask", (c) => { const s = knows(originOf(c.body.origin, port)); if (!s) throw new Trouble("not-connected", "This site is not connected to Nefas.", "Press Connect Nefas again.", 401); return askFor(s, { ...c, body: (c.body.body && typeof c.body.body === "object" ? c.body.body : {}) as Record<string, unknown> }); });

let bye: () => void = () => {};
export const onGoodbye = (f: () => void) => { bye = f; };
export async function deleteEverything(): Promise<void> {
  host.phoneStop();
  for (const l of shelf.loadList()) shelf.stopLoad(l.id);
  await Promise.all([inLine(rest), stopFinder(), voice.stopVoice()]);
  closeReader(); closeStore();
  for (const d of [places.models, places.engines, places.voice, places.pictures, places.faces, places.scratch, places.read, places.children, places.store, `${places.store}-wal`, `${places.store}-shm`, places.token, places.running, places.log]) await rm(d, { recursive: true, force: true, maxRetries: 5 });
  // the folder itself only if nothing else is in it: somebody may have put NEFAS_HOME in a place with other things
  const { rmdir } = await import("node:fs/promises");
  await rmdir(places.home).catch(() => {});
}
door("POST /everything/delete", (c) => { if (c.body.sure !== "delete everything") throw new Trouble("not-sure", "Nothing was deleted.", "Type: delete everything"); setTimeout(() => void deleteEverything().finally(() => bye()), 150); return { ok: true }; });
door("POST /stop", () => { setTimeout(() => bye(), 150); return { ok: true }; });
