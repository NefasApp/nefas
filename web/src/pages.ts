// The frame of every page, and the few sentences that depend on how the phone connection is set right now.
export interface Setting {
  /** What a wallet has to hold for the phone connection. null: it is open for everybody. */
  holder: { mint: string; amount: string } | null;
  /** The address of $NEFAS on Solana, once there is one. */
  token: string | null;
  /** Where it can be bought. */
  buy: string | null;
}

/** <!--when holders--> ... <!--/when-->. A page never says anything that is not true in the setting of this moment. */
export function settle(html: string, s: Setting): string {
  const on: Record<string, boolean> = { holders: !!s.holder, everyone: !s.holder, token: !!s.token, "no-token": !s.token, buy: !!s.buy, "no-buy": !s.buy };
  let out = html;
  for (let i = 0; i < 4 && out.includes("<!--when "); i++) out = out.replace(/<!--when ([a-z-]+)-->((?:(?!<!--when )[\s\S])*?)<!--\/when-->/g, (_m, k: string, inner: string) => { if (!(k in on)) throw new Error(`unknown setting ${k}`); return on[k] ? inner : ""; });
  return out.replaceAll("{{amount}}", plain(s.holder?.amount ?? "")).replaceAll("{{token}}", plain(s.token ?? "")).replaceAll("{{buy}}", plain(s.buy ?? "/token"));
}
export const plain = (t: string) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
export const dateOf = (at: string) => DATE.format(new Date(at));

export interface Update { id: string; at: string; title: string; text: string[]; about?: string; picture?: string; alt?: string; link?: { to: string; says: string } }
/** The file is checked as a whole, so that a typing slip is noticed before it goes online and not by a visitor. */
export function readUpdates(text: string): Update[] {
  const l = JSON.parse(text) as Update[], seen = new Set<string>();
  if (!Array.isArray(l)) throw new Error("updates.json has to be a list");
  for (const u of l) {
    if (!/^[a-z0-9-]{3,60}$/.test(u.id) || seen.has(u.id)) throw new Error(`the id "${u.id}" is odd or there twice`);
    seen.add(u.id);
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\dZ$/.test(u.at) || Number.isNaN(Date.parse(u.at))) throw new Error(`${u.id}: "at" has to look like 2027-01-31T16:00Z`);
    if (!u.title || !Array.isArray(u.text) || !u.text.length) throw new Error(`${u.id}: a title and a list of paragraphs are needed`);
    if (u.link && !/^(\/|https:\/\/)/.test(u.link.to)) throw new Error(`${u.id}: the link has to start with / or https://`);
  }
  return l;
}
/** Posts whose time has come, newest first. */
export const due = (l: Update[], now = Date.now()) => l.filter((u) => Date.parse(u.at) <= now).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
