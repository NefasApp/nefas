// Conversations. A chat is a tree: editing a question or trying again grows a new branch, nothing is overwritten.
import { newId, row, rows, run, together } from "../base/store.ts";
import { Trouble } from "../base/trouble.ts";
import { tell } from "../base/events.ts";
import { forget, tidyRead } from "../brain/kept.ts";

export interface Source { n: number; kind: "file" | "web"; title: string; where: string; page?: number; piece?: number; paper?: number; text: string;
  /** The words that were typed into the web search. */
  asked?: string;
  /** It was found for an earlier question of this chat, and this answer names it. */
  again?: true }
export interface ChatLine {
  id: string; chat: string; above: string | null; role: "user" | "assistant"; text: string; thought: string | null; model: string | null;
  sources: Source[] | null; images: string[] | null; state: "done" | "writing" | "stopped" | "failed" | "long" | "looped"; pair: string | null; pace: number | null; made: number;
  turn?: { at: number; of: string[] };
}
export interface Chat {
  id: string; title: string; named: number; drawer: string | null; character: string | null; shelf: string | null; words: string; tip: string | null;
  recap: string | null; recap_to: string | null; from_phone: number; made: number; changed: number;
}

type Raw = Omit<ChatLine, "sources" | "images"> & { sources: string | null; images: string | null };
const open = (r: Raw): ChatLine => ({ ...r, sources: r.sources ? JSON.parse(r.sources) : null, images: r.images ? JSON.parse(r.images) : null });

const missing = () => new Trouble("no-chat", "That chat is not here any more.", "Start a new one.", 404);

export function chat(id: string): Chat {
  const c = row<Chat>("SELECT * FROM chats WHERE id=?", id);
  if (!c) throw missing();
  return c;
}

export function chatList(): (Chat & { last: string })[] {
  return rows<Chat & { last: string }>("SELECT c.*, substr(coalesce((SELECT text FROM lines WHERE id=c.tip),''),1,140) AS last FROM chats c ORDER BY changed DESC LIMIT 2000");
}

export function newChat(o: Partial<Pick<Chat, "title" | "drawer" | "character" | "shelf" | "words" | "from_phone">> = {}): Chat {
  const id = newId(), t = Date.now();
  run("INSERT INTO chats(id,title,named,drawer,character,shelf,words,from_phone,made,changed) VALUES(?,?,?,?,?,?,?,?,?,?)", id, o.title ?? "", o.title ? 1 : 0, o.drawer ?? null, o.character ?? null, o.shelf ?? null, o.words ?? "", o.from_phone ? 1 : 0, t, t);
  tell("chats");
  return chat(id);
}

export function changeChat(id: string, o: Partial<Pick<Chat, "title" | "drawer" | "character" | "shelf" | "words">>): Chat {
  chat(id);
  for (const k of ["title", "drawer", "character", "shelf", "words"] as const) if (k in o) run(`UPDATE chats SET ${k}=? WHERE id=?`, (o[k] ?? (k === "title" || k === "words" ? "" : null)) as string | null, id);
  if (o.title) run("UPDATE chats SET named=1 WHERE id=?", id);
  tell("chats");
  return chat(id);
}

export function dropChat(id: string): void { run("DELETE FROM chats WHERE id=?", id); forget(id); tell("chats"); }
/** The copies of what a model read (brain/kept.ts) go when their chat goes. */
export const tidyCopies = () => tidyRead(new Set(rows<{ id: string }>("SELECT id FROM chats").map((r) => r.id)));

export function line(id: string): ChatLine {
  const r = row<Raw>("SELECT * FROM lines WHERE id=?", id);
  if (!r) throw missing();
  return open(r);
}

/** From the first question down to the tip, with the other branches next to each line. */
export function thread(id: string, tip = chat(id).tip): ChatLine[] {
  if (!tip) return [];
  const list = rows<Raw>(`WITH RECURSIVE up(id, above, depth) AS (SELECT id, above, 0 FROM lines WHERE id=? AND chat=? UNION ALL SELECT l.id, l.above, up.depth+1 FROM lines l JOIN up ON l.id=up.above)
    SELECT l.* FROM up JOIN lines l ON l.id=up.id ORDER BY up.depth DESC`, tip, id).map(open);
  const kids = new Map<string, string[]>();
  for (const r of rows<{ id: string; above: string | null }>("SELECT id, above FROM lines WHERE chat=? ORDER BY made, id", id)) { const k = r.above ?? ""; (kids.get(k) ?? kids.set(k, []).get(k)!).push(r.id); }
  for (const l of list) { const of = kids.get(l.above ?? "") ?? [l.id]; l.turn = { at: of.indexOf(l.id), of }; }
  return list;
}

export function addLine(l: Pick<ChatLine, "chat" | "above" | "role" | "text"> & Partial<ChatLine>): ChatLine {
  const id = newId(), t = Date.now();
  run("INSERT INTO lines(id,chat,above,role,text,thought,model,sources,images,state,pair,pace,made) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)", id, l.chat, l.above, l.role, l.text, l.thought ?? null, l.model ?? null,
    l.sources ? JSON.stringify(l.sources) : null, l.images ? JSON.stringify(l.images) : null, l.state ?? "done", l.pair ?? null, l.pace ?? null, l.made ?? t);
  run("UPDATE chats SET tip=?, changed=? WHERE id=?", id, t, l.chat);
  return line(id);
}

export function changeLine(id: string, o: Partial<Pick<ChatLine, "text" | "thought" | "state" | "pace" | "sources" | "model" | "pair">>): void {
  for (const [k, v] of Object.entries(o)) run(`UPDATE lines SET ${k}=? WHERE id=?`, k === "sources" ? (v ? JSON.stringify(v) : null) : (v as string | number | null), id);
}

/** Walk down from a line to the newest end of its branch and stand there. */
export function turnTo(chatId: string, lineId: string): void {
  if (line(lineId).chat !== chatId) throw missing();
  let at = lineId;
  for (;;) { const k = row<{ id: string }>("SELECT id FROM lines WHERE above=? ORDER BY made DESC, id DESC LIMIT 1", at); if (!k) break; at = k.id; }
  run("UPDATE chats SET tip=? WHERE id=?", at, chatId);
}

/** Of two answers to one question, go on with this one. */
export function keep(chatId: string, lineId: string): void {
  const l = line(lineId);
  if (l.chat !== chatId) throw missing();
  if (l.pair) run("UPDATE lines SET pair=NULL WHERE pair=?", l.pair);
  run("UPDATE chats SET tip=? WHERE id=?", lineId, chatId);
}

export const pairOf = (p: string) => rows<Raw>("SELECT * FROM lines WHERE pair=? ORDER BY made, id", p).map(open);

export function titleFrom(text: string): string {
  const t = text.replace(/```[\s\S]*?```/g, " ").replace(/\s+/g, " ").trim();
  const s = t.match(/^.{8,64}?[?!.](?=\s|$)/)?.[0] ?? t;
  if (s.length <= 64) return s.replace(/[.]$/, "") || "New chat";
  const cut = s.slice(0, 60);
  return cut.slice(0, Math.max(30, cut.lastIndexOf(" "))) + "…";
}

// ---- finding ----
export const words = (q: string) => (q.normalize("NFKC").match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, 24);

export function findChats(q: string): { chat: string; title: string; line: string; snip: string; made: number }[] {
  const w = words(q);
  if (!w.length) return [];
  const match = w.map((x, i) => `"${x}"${i === w.length - 1 ? "*" : ""}`).join(" ");
  const inText = rows<{ chat: string; title: string; line: string; snip: string; made: number }>(
    `SELECT l.chat AS chat, c.title AS title, l.id AS line, snippet(lines_find, 0, char(2), char(3), ' … ', 16) AS snip, l.made AS made
     FROM lines_find f JOIN lines l ON l.rowid=f.rowid JOIN chats c ON c.id=l.chat WHERE lines_find MATCH ? ORDER BY rank LIMIT 60`, match);
  const like = `%${q.trim().replace(/[%_\\]/g, "\\$&")}%`;
  const inTitle = rows<{ chat: string; title: string; line: string; snip: string; made: number }>("SELECT id AS chat, title, coalesce(tip,'') AS line, '' AS snip, changed AS made FROM chats WHERE title LIKE ? ESCAPE '\\' ORDER BY changed DESC LIMIT 20", like);
  const seen = new Set<string>();
  return [...inTitle, ...inText].filter((x) => !seen.has(x.chat) && seen.add(x.chat));
}

// ---- drawers ----
export interface Drawer { id: string; name: string; made: number }
export const drawers = () => rows<Drawer>("SELECT * FROM drawers ORDER BY name COLLATE NOCASE");
export function newDrawer(name: string): Drawer { const d = { id: newId(), name: name.trim().slice(0, 80) || "Folder", made: Date.now() }; run("INSERT INTO drawers VALUES(?,?,?)", d.id, d.name, d.made); tell("chats"); return d; }
export function nameDrawer(id: string, name: string): void { run("UPDATE drawers SET name=? WHERE id=?", name.trim().slice(0, 80) || "Folder", id); tell("chats"); }
export function dropDrawer(id: string): void { run("DELETE FROM drawers WHERE id=?", id); tell("chats"); }

// ---- taking chats out and bringing them in ----
export interface Bundle { nefas: "chats"; version: 1; chats: (Omit<Chat, "from_phone"> & { drawer_name?: string | null; lines: ChatLine[] })[] }

export function exportChats(ids?: string[]): Bundle {
  const names = new Map(drawers().map((d) => [d.id, d.name]));
  const list = (ids ?? rows<{ id: string }>("SELECT id FROM chats ORDER BY made").map((r) => r.id)).map((id) => {
    const { from_phone: _p, ...c } = chat(id);
    return { ...c, drawer_name: c.drawer ? names.get(c.drawer) : null, lines: rows<Raw>("SELECT * FROM lines WHERE chat=? ORDER BY made, id", id).map(open) };
  });
  return { nefas: "chats", version: 1, chats: list };
}

export function asText(id: string): string {
  const c = chat(id);
  return `# ${c.title || "Chat"}\n\n${thread(id).map((l) => `**${l.role === "user" ? "You" : "Nefas"}**\n\n${l.text}${l.sources?.length ? `\n\n${l.sources.map((s) => `[${s.n}] ${s.title}${s.page ? `, page ${s.page}` : ""}`).join("\n")}` : ""}`).join("\n\n")}\n`;
}

const isText = (x: unknown): x is string => typeof x === "string";

/** A file from anywhere: only known fields are taken, every id is made new. */
export function importChats(data: unknown): number {
  const b = data as Partial<Bundle>;
  if (b?.nefas !== "chats" || !Array.isArray(b.chats)) throw new Trouble("not-chats", "That file does not hold Nefas chats.", "Pick a file that was saved with Export.");
  if (b.chats.length > 20_000) throw new Trouble("too-big", "That file holds too many chats.", "Split it up.");
  return together(() => {
    let n = 0;
    const byName = new Map(drawers().map((d) => [d.name, d.id]));
    for (const c of b.chats!) {
      if (!c || !Array.isArray(c.lines)) continue;
      const id = newId();
      let drawer: string | null = null;
      if (isText(c.drawer_name) && c.drawer_name) { drawer = byName.get(c.drawer_name) ?? null; if (!drawer) { drawer = newId(); run("INSERT INTO drawers VALUES(?,?,?)", drawer, c.drawer_name.slice(0, 80), Date.now()); byName.set(c.drawer_name, drawer); } }
      const made = Number(c.made) || Date.now();
      run("INSERT INTO chats(id,title,named,drawer,words,made,changed) VALUES(?,?,?,?,?,?,?)", id, isText(c.title) ? c.title.slice(0, 200) : "", 1, drawer, isText(c.words) ? c.words.slice(0, 8000) : "", made, Number(c.changed) || made);
      const ids = new Map<string, string>();
      for (const l of c.lines) if (isText(l?.id)) ids.set(l.id, newId());
      let tip: string | null = null;
      for (const l of c.lines) {
        if (!isText(l?.id) || !isText(l.text) || (l.role !== "user" && l.role !== "assistant")) continue;
        const above = l.above ? ids.get(l.above) ?? null : null;
        const src = Array.isArray(l.sources) ? l.sources.filter((s) => s && isText(s.title) && isText(s.text)).map((s, i) => ({ n: Number(s.n) || i + 1, kind: s.kind === "web" ? "web" : "file", title: s.title, where: isText(s.where) ? s.where : "", page: Number(s.page) || undefined, text: s.text })) : null;
        const img = Array.isArray(l.images) ? l.images.filter((x) => isText(x) && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(x)) : null;
        run("INSERT INTO lines(id,chat,above,role,text,thought,model,sources,images,state,made) VALUES(?,?,?,?,?,?,?,?,?,?,?)", ids.get(l.id)!, id, above, l.role, l.text, isText(l.thought) ? l.thought : null, isText(l.model) ? l.model : null, src?.length ? JSON.stringify(src) : null, img?.length ? JSON.stringify(img) : null, "done", Number(l.made) || made);
        tip = ids.get(l.id)!;
      }
      run("UPDATE chats SET tip=? WHERE id=?", (isText(c.tip) && ids.get(c.tip)) || tip, id);
      n++;
    }
    tell("chats");
    return n;
  });
}
