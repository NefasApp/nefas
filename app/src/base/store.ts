// One SQLite file, using the database that comes with Node. Nothing to compile.
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { chmodSync } from "node:fs";
import { places, makePlaces } from "./places.ts";

const STEPS: string[] = [
  `
  CREATE TABLE prefs (name TEXT PRIMARY KEY, value TEXT NOT NULL);

  CREATE TABLE drawers (id TEXT PRIMARY KEY, name TEXT NOT NULL, made INTEGER NOT NULL);

  CREATE TABLE chats (
    id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', named INTEGER NOT NULL DEFAULT 0, drawer TEXT REFERENCES drawers(id) ON DELETE SET NULL,
    character TEXT, shelf TEXT, words TEXT NOT NULL DEFAULT '', tip TEXT, recap TEXT, recap_to TEXT, from_phone INTEGER NOT NULL DEFAULT 0,
    made INTEGER NOT NULL, changed INTEGER NOT NULL);
  CREATE INDEX chats_changed ON chats(changed DESC);

  CREATE TABLE lines (
    id TEXT PRIMARY KEY, chat TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE, above TEXT, role TEXT NOT NULL,
    text TEXT NOT NULL DEFAULT '', thought TEXT, model TEXT, sources TEXT, images TEXT, state TEXT NOT NULL DEFAULT 'done', pair TEXT,
    pace REAL, made INTEGER NOT NULL);
  CREATE INDEX lines_chat ON lines(chat, made);
  CREATE INDEX lines_above ON lines(above);
  CREATE VIRTUAL TABLE lines_find USING fts5(text, content='lines', content_rowid='rowid', tokenize='unicode61 remove_diacritics 2');
  CREATE TRIGGER lines_in AFTER INSERT ON lines BEGIN INSERT INTO lines_find(rowid, text) VALUES (new.rowid, new.text); END;
  CREATE TRIGGER lines_out AFTER DELETE ON lines BEGIN INSERT INTO lines_find(lines_find, rowid, text) VALUES ('delete', old.rowid, old.text); END;
  CREATE TRIGGER lines_new AFTER UPDATE OF text ON lines BEGIN
    INSERT INTO lines_find(lines_find, rowid, text) VALUES ('delete', old.rowid, old.text);
    INSERT INTO lines_find(rowid, text) VALUES (new.rowid, new.text); END;

  CREATE TABLE shelves (id TEXT PRIMARY KEY, path TEXT NOT NULL UNIQUE, name TEXT NOT NULL, made INTEGER NOT NULL, seen INTEGER);
  CREATE TABLE papers (
    id INTEGER PRIMARY KEY, shelf TEXT NOT NULL REFERENCES shelves(id) ON DELETE CASCADE, path TEXT NOT NULL, kind TEXT NOT NULL,
    size INTEGER NOT NULL, mtime INTEGER NOT NULL, pages INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL, note TEXT, UNIQUE(shelf, path));
  CREATE TABLE pieces (
    id INTEGER PRIMARY KEY, paper INTEGER NOT NULL REFERENCES papers(id) ON DELETE CASCADE, page INTEGER NOT NULL, spot TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL, vec BLOB);
  CREATE INDEX pieces_paper ON pieces(paper);
  CREATE VIRTUAL TABLE pieces_find USING fts5(text, content='pieces', content_rowid='id', tokenize='unicode61 remove_diacritics 2');
  CREATE TRIGGER pieces_in AFTER INSERT ON pieces BEGIN INSERT INTO pieces_find(rowid, text) VALUES (new.id, new.text); END;
  CREATE TRIGGER pieces_out AFTER DELETE ON pieces BEGIN INSERT INTO pieces_find(pieces_find, rowid, text) VALUES ('delete', old.id, old.text); END;

  CREATE TABLE characters (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, line TEXT NOT NULL DEFAULT '', manner TEXT NOT NULL DEFAULT '', opening TEXT NOT NULL DEFAULT '',
    voice TEXT, face TEXT, learns INTEGER NOT NULL DEFAULT 1, ready TEXT, made INTEGER NOT NULL, changed INTEGER NOT NULL);
  CREATE TABLE memories (id TEXT PRIMARY KEY, character TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE, text TEXT NOT NULL, by TEXT NOT NULL, made INTEGER NOT NULL);

  CREATE TABLE pictures (
    id TEXT PRIMARY KEY, prompt TEXT NOT NULL, file TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, seed INTEGER NOT NULL,
    steps INTEGER NOT NULL, model TEXT NOT NULL, took INTEGER NOT NULL, made INTEGER NOT NULL);

  CREATE TABLE tasks (
    id TEXT PRIMARY KEY, folder TEXT NOT NULL, wish TEXT NOT NULL, state TEXT NOT NULL, plan TEXT NOT NULL, journal TEXT NOT NULL DEFAULT '[]',
    model TEXT, made INTEGER NOT NULL, changed INTEGER NOT NULL);

  CREATE TABLE phones (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, their_key TEXT NOT NULL, pair_secret TEXT NOT NULL, made INTEGER NOT NULL, seen INTEGER);

  CREATE TABLE quiet (name TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE windows (print TEXT PRIMARY KEY, made INTEGER NOT NULL, seen INTEGER NOT NULL);

  CREATE TABLE went_out (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, why TEXT NOT NULL, host TEXT NOT NULL, what TEXT NOT NULL);
  `,
  `
  CREATE TABLE sites (
    id TEXT PRIMARY KEY, origin TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '', made INTEGER NOT NULL, seen INTEGER NOT NULL, asked INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE site_keys (print TEXT PRIMARY KEY, site TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE, seen INTEGER NOT NULL);
  `,
];

let db: DatabaseSync | null = null;

export function store(): DatabaseSync {
  if (db) return db;
  makePlaces();
  db = new DatabaseSync(places.store);
  try { chmodSync(places.store, 0o600); } catch { /* Windows keeps its own rules */ }
  db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=4000; PRAGMA secure_delete=ON;");
  const have = (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
  for (let i = have; i < STEPS.length; i++) {
    db.exec("BEGIN");
    try {
      db.exec(STEPS[i]);
      db.exec(`PRAGMA user_version=${i + 1}`);
      db.exec("COMMIT");
    } catch (e) { db.exec("ROLLBACK"); throw e; }
  }
  return db;
}

export function closeStore(): void { db?.close(); db = null; }

export const rows = <T>(sql: string, ...v: SQLInputValue[]) => store().prepare(sql).all(...v) as T[];
export const row = <T>(sql: string, ...v: SQLInputValue[]) => store().prepare(sql).get(...v) as T | undefined;
export const run = (sql: string, ...v: SQLInputValue[]) => store().prepare(sql).run(...v);

export function together<T>(fn: () => T): T {
  const d = store();
  d.exec("BEGIN IMMEDIATE");
  try { const r = fn(); d.exec("COMMIT"); return r; } catch (e) { d.exec("ROLLBACK"); throw e; }
}

let last = 0;
/** Short id that sorts by time. */
export function newId(): string {
  last = Math.max(last + 1, Date.now());
  return last.toString(36) + randomBytes(5).toString("hex");
}
