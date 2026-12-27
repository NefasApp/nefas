// Which files Nefas reads, and which it leaves alone.
import { extname, basename } from "node:path";

export type Kind = "pdf" | "word" | "sheet" | "slides" | "table" | "text" | "page" | "picture";

const BY_END: Record<string, Kind> = { ".pdf": "pdf", ".docx": "word", ".xlsx": "sheet", ".pptx": "slides", ".csv": "table", ".tsv": "table", ".html": "page", ".htm": "page", ".png": "picture", ".jpg": "picture", ".jpeg": "picture", ".webp": "picture" };
const TEXT = new Set(".txt .md .markdown .rst .org .tex .log .srt .vtt .eml .json .jsonl .yaml .yml .toml .ini .cfg .conf .xml .svg .js .mjs .cjs .ts .tsx .jsx .py .rb .go .rs .java .kt .swift .c .h .cpp .hpp .cc .cs .php .lua .r .jl .sql .sh .bash .zsh .ps1 .bat .css .scss .less .vue .svelte .dart .scala .hs .ex .exs .clj .pl .m .mm .gradle .cmake .make .dockerfile .graphql .proto .tf .ipynb".split(" "));
const PLAIN_NAMES = new Set(["readme", "license", "makefile", "dockerfile", "notes", "todo"]);

/** Files that often hold passwords or keys are never read, also when they lie in the folder. */
const SECRET = /^(id_(rsa|dsa|ecdsa|ed25519)|wallet\.dat|credentials|.*\.(pem|p12|pfx|key|keystore|jks|kdbx|ppk|asc|gpg|env)|\.?env(\..*)?|secrets?\.(json|ya?ml|toml))$/i;
export const SKIP_FOLDERS = new Set(["node_modules", "__pycache__", "venv", "vendor", "dist", "build", "target", "Library", "$RECYCLE.BIN", "System Volume Information", "AppData"]);

export function kindOf(path: string): Kind | null {
  const name = basename(path), end = extname(name).toLowerCase();
  if (name.startsWith(".") || name.startsWith("~$") || SECRET.test(name)) return null;
  return BY_END[end] ?? (TEXT.has(end) || (!end && PLAIN_NAMES.has(name.toLowerCase())) ? "text" : null);
}

export const MOST_BYTES: Record<Kind, number> = { pdf: 200e6, word: 60e6, sheet: 40e6, slides: 200e6, table: 30e6, text: 5e6, page: 10e6, picture: 25e6 };
