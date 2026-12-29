// The shapes the house answers with.
export type Fit = "good" | "slow" | "too-big" | "no-room";
export interface ModelRow { id: string; name: string; maker: string; says: string; licence: string; from: string; bytes: number; sees: boolean; eyesBytes: number; here: boolean; eyes: boolean; own: boolean; path: string | null; memoryGB: number; fit: Fit; why: string }
export interface Load { id: string; label: string; have: number; all: number; pace: number; state: "waiting" | "loading" | "checking" | "stopped" | "failed" | "done"; what?: string; next?: string }
export interface Machine { system: string; platform: string; arch: string; chip: string; cores: number; memoryGB: number; freeGB: number; graphics: { name: string; memoryGB: number; shared: boolean } | null; laptop: boolean }
export interface Mood { state: "resting" | "waking" | "awake" | "failed"; model: string | null; tokens: number; eyes: boolean; what?: string; next?: string }
export interface VoiceState { can: boolean; ready: boolean; bytes: number; hearing: "english" | "many"; many: { bytes: number; here: boolean }; voices: { id: string; name: string }[]; voice: string; speed: number }
export interface Painting { id: string; prompt: string; width: number; height: number; seed: number; state: "waiting" | "reading" | "painting" | "finishing" | "done" | "failed" | "stopped"; step: number; steps: number; since: number; peek: number; left: number | null; what?: string; next?: string }
export interface Picture { id: string; prompt: string; width: number; height: number; seed: number; steps: number; model: string; took: number; made: number }
export interface PictureState { can: boolean; why: string; ready: boolean; bytes: number; model: string; licence: string; now: Painting | null; waiting: Painting[]; seconds: Record<string, number | null> }
export interface Prefs { model: string | null; web: boolean; searchWith: "tavily" | "wikipedia" | "searxng"; searchToken: string; searchAddress: string; phone: boolean; relay: string; words: string; idleMinutes: number; keepRead: number; memoryRoom: number; graphics: "auto" | "off"; threads: number; pictureEngine: string; voice: string; voiceSpeed: number; hearing: "english" | "many"; theme: "system" | "light" | "dark"; firstRunDone: boolean; port: number }
export interface PhoneState { on: boolean; state: "off" | "connecting" | "ready" | "no-pass" | "offline"; what: string; holder: { mint: string; amount: string } | null; room: string | null; phones: { id: string; name: string; made: number; seen: number | null; here: boolean }[]; pairing: { state: "waiting" | "check"; link: string; until: number; number: string | null; name: string | null } | null }
export interface House {
  version: string; phone: boolean; home: string; /** The folder of the person at this computer, shown as ~. */ user: string; mood: Mood; model: string | null; web: boolean; prefs: Prefs; machine: Machine; pick: string | null; engineBytes: number; loads: Load[];
  models: ModelRow[]; voice: VoiceState; pictures: PictureState; finder: { here: boolean; bytes: number }; line: PhoneState; port: number;
  /** Only told to a phone, which has no doors of its own to these. */
  shelves?: { id: string; name: string; files: number }[]; characters?: Pick<Character, "id" | "name" | "line" | "voice" | "opening">[];
}
export interface Source { n: number; kind: "file" | "web"; title: string; where: string; page?: number; piece?: number; paper?: number; text: string; asked?: string; again?: true }
export interface ChatLine { id: string; chat: string; above: string | null; role: "user" | "assistant"; text: string; thought: string | null; model: string | null; sources: Source[] | null; images: string[] | null; state: "done" | "writing" | "stopped" | "failed" | "long" | "looped"; pair: string | null; pace: number | null; made: number; turn?: { at: number; of: string[] } }
export interface Chat { id: string; title: string; drawer: string | null; character: string | null; shelf: string | null; words: string; tip: string | null; from_phone: number; made: number; changed: number; last?: string }
export interface Drawer { id: string; name: string }
export type Beat = { k: "line"; line: ChatLine } | { k: "stage"; text: string } | { k: "sources"; id: string; sources: Source[] } | { k: "text"; id: string; t: string } | { k: "thought"; id: string; t: string } | { k: "done"; line: ChatLine } | { k: "trouble"; code: string; what: string; next: string } | { k: "end" };
export interface Shelf { id: string; path: string; name: string; made: number; seen: number | null; files: number; ready: number; pieces: number }
export interface Reading { shelf: string; state: "looking" | "reading" | "done" | "failed"; done: number; all: number; file: string; what?: string; next?: string }
export interface Paper { id: number; shelf: string; path: string; kind: string; size: number; mtime: number; pages: number; state: "ready" | "no-text" | "failed" | "waiting"; note: string | null }
export interface Piece { id: number; page: number; spot: number; text: string }
export interface Character { id: string; name: string; line: string; manner: string; opening: string; voice: string | null; face: string | null; learns: number; ready: string | null; made: number; changed: number }
export interface Memory { id: string; character: string; text: string; by: "you" | "character"; made: number }
export interface Change { n: number; do: "make_folder" | "move" | "rename" | "write_file" | "make_table"; from?: string; to: string; size?: number; text?: string; off?: boolean }
export interface Entry { n: number; do: Change["do"]; from?: string; to: string; state: "doing" | "done" | "skipped" | "undone" | "kept"; what?: string }
export interface Task { id: string; folder: string; wish: string; state: "planning" | "waiting" | "nothing" | "doing" | "done" | "stopped" | "undone" | "declined" | "failed"; plan: { says: string; changes: Change[]; read: string[]; notes: string[]; seen: number }; journal: Entry[]; model: string | null; made: number; changed: number; stage?: string; what?: string; next?: string }
