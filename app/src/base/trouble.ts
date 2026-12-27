// Every failure a person can meet has two halves: what happened, and what to do about it.

export class Trouble extends Error {
  readonly what: string;
  readonly next: string;
  readonly code: string;
  readonly status: number;
  constructor(code: string, what: string, next: string, status = 400) {
    super(`${what} ${next}`);
    this.name = "Trouble";
    this.code = code;
    this.what = what;
    this.next = next;
    this.status = status;
  }
}

export interface PlainTrouble { code: string; what: string; next: string }

const SYSTEM: Record<string, [string, string]> = {
  ENOSPC: ["The disk is full.", "Free some space and try again."],
  EACCES: ["Nefas is not allowed to use that file or folder.", "Pick another folder, or change who may open it."],
  EPERM: ["The system said no to that file or folder.", "Close programs that use it, or pick another folder. On a Mac, check Files and Folders in the privacy settings."],
  ENOENT: ["That file or folder is not there any more.", "Check that it was not moved, renamed or unplugged."],
  EMFILE: ["Too many files are open at once.", "Close some programs and try again."],
  EROFS: ["That disk can only be read.", "Pick a folder on another disk."],
};

export function plain(e: unknown): PlainTrouble {
  if (e instanceof Trouble) return { code: e.code, what: e.what, next: e.next };
  const code = (e as NodeJS.ErrnoException)?.code;
  if (code && SYSTEM[code]) return { code: code.toLowerCase(), what: SYSTEM[code][0], next: SYSTEM[code][1] };
  const text = e instanceof Error ? e.message : String(e);
  return { code: "unexpected", what: "Something went wrong that Nefas did not expect.", next: `Try again. If it keeps happening, run "npx nefas doctor". (${text.slice(0, 200)})` };
}

export const isStop = (e: unknown) => (e as Error)?.name === "AbortError" || (e as { code?: string })?.code === "ABORT_ERR";
