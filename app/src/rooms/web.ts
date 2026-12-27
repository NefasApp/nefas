// The web, only while the switch is on. The words that go out are the search words, never the whole conversation.
import { goOut, goOutJson, readAll } from "../base/outside.ts";
import { pref } from "../base/prefs.ts";
import { Trouble } from "../base/trouble.ts";
import { shaped, type Awake } from "../brain/runner.ts";
import type { ChatLine, Source } from "./chats.ts";
import { readable, strip } from "./web-text.ts";

export interface Hit { title: string; url: string; text: string }

export async function readPage(address: string, signal?: AbortSignal): Promise<Hit> {
  const { res, url } = await goOut(/^https?:/i.test(address) ? address : `https://${address}`, { why: "page", what: address, signal, wait: 15_000, headers: { accept: "text/html,text/plain;q=0.9", "accept-language": "en,*;q=0.5" } });
  const type = String(res.headers["content-type"] ?? "");
  if ((res.statusCode ?? 0) >= 400) { res.resume(); throw new Trouble("page-closed", `${url.hostname} did not let Nefas read that page (${res.statusCode}).`, "Open it in your browser and paste the text here.", 502); }
  if (!/text\/|xhtml|json/.test(type)) { res.destroy(); throw new Trouble("not-a-page", "That address is a file, not a page.", "Download it and ask about it in Files."); }
  const body = (await readAll(res, 6_000_000)).toString(/charset=(iso-8859-1|windows-1252)/i.test(type) ? "latin1" : "utf8");
  const r = /html/.test(type) ? readable(body) : { title: "", text: body };
  return { title: r.title || url.hostname, url: url.href, text: r.text.slice(0, 60_000) };
}

export async function search(q: string, signal?: AbortSignal): Promise<Hit[]> {
  const query = q.replace(/\s+/g, " ").trim().slice(0, 380);
  const how = pref("searchWith");
  if (how === "searxng") {
    const base = pref("searchAddress").replace(/\/+$/, "");
    if (!base) throw new Trouble("no-address", "Your own search address is not set.", "Fill it in under Settings, Web.");
    const d = await goOutJson<{ results?: { title?: string; url?: string; content?: string }[] }>(`${base}/search?format=json&q=${encodeURIComponent(query)}`, { why: "search", what: query, signal });
    return (d.results ?? []).slice(0, 6).map((r) => ({ title: strip(r.title ?? ""), url: r.url ?? "", text: strip(r.content ?? "") }));
  }
  if (how === "tavily") {
    const token = pref("searchToken");
    try {
      const d = await goOutJson<{ results?: { title: string; url: string; content: string }[] }>("https://api.tavily.com/search", { why: "search", what: query, signal, method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : { "x-tavily-access-mode": "keyless" }) }, body: JSON.stringify({ query, max_results: 6 }) });
      const hits = (d.results ?? []).map((r) => ({ title: r.title, url: r.url, text: r.content }));
      if (hits.length) return hits;
    } catch (e) {
      // the free door has a limit for everybody together: fall through to Wikipedia instead of stopping
      if (!(e instanceof Trouble) || !/^http-4(29|32|33|01|03)$/.test(e.code)) throw e;
    }
  }
  return wikipedia(query, signal, how === "wikipedia");
}

async function wikipedia(q: string, signal?: AbortSignal, picked = true): Promise<Hit[]> {
  const words = q.replace(/[?"“”]/g, " ").replace(/\b(what|who|when|where|why|how|is|are|was|were|the|a|an|of|in|on|do|does|did)\b/gi, " ").replace(/\s+/g, " ").trim() || q;
  const u = `https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&generator=search&gsrlimit=4&prop=extracts%7Cinfo&inprop=url&exintro=0&explaintext=1&exlimit=max&exchars=1200&gsrsearch=${encodeURIComponent(words)}`;
  if (!picked) {
    // Tavily is the chosen service, so Wikipedia needs its own way through the door
    const { res } = await goOut(u, { why: "page", what: `Wikipedia: ${words}`, signal, headers: { accept: "application/json" } });
    return fromWiki(JSON.parse((await readAll(res, 4_000_000)).toString("utf8")));
  }
  return fromWiki(await goOutJson(u, { why: "search", what: words, signal }));
}
const fromWiki = (d: { query?: { pages?: { title: string; fullurl: string; extract?: string; index?: number }[] } }): Hit[] =>
  (d.query?.pages ?? []).sort((a, b) => (a.index ?? 9) - (b.index ?? 9)).filter((p) => p.extract).map((p) => ({ title: p.title, url: p.fullurl, text: p.extract! }));

const LINK = /https?:\/\/[^\s<>"')\]]+/g;

export async function searchWeb(a: Awake, question: string, before: ChatLine[], signal: AbortSignal): Promise<Source[]> {
  const links = [...new Set(question.match(LINK) ?? [])].slice(0, 3);
  const room = Math.min(1800, Math.floor((a.tokens * 1.4) / Math.max(4, links.length)));
  const hits: Hit[] = [];
  let asked = "";
  for (const l of links) hits.push(await readPage(l.replace(/[.,;:!?]+$/, ""), signal));
  if (!links.length) {
    const past = before.filter((l) => l.role === "user").slice(-2).map((l) => l.text.slice(0, 300)).join("\n");
    const r = await shaped<{ words: string }>(a, {
      signal, max: 60, warmth: 0, shape: { type: "object", properties: { words: { type: "string", maxLength: 160 } }, required: ["words"] },
      lines: [{ role: "system", content: `You turn a question into the words for a web search. Today is ${new Date().toISOString().slice(0, 10)}. Leave out names, addresses and private details of the person that the search does not need.` }, { role: "user", content: `${past ? `EARLIER:\n${past}\n\n` : ""}QUESTION:\n${question.slice(0, 1500)}` }],
    });
    asked = (r.words || question).replace(/\s+/g, " ").trim().slice(0, 380);
    hits.push(...(await search(asked, signal)));
  }
  const good = hits.filter((h) => h.text && /^https?:/.test(h.url)).slice(0, 6);
  if (!good.length) throw new Trouble("nothing-found", "The search found nothing useful.", "Ask with other words, or switch web search off for this question.", 404);
  const each = links.length ? Math.floor((a.tokens * 1.6) / links.length) : room;
  return good.map((h, i) => ({ n: i + 1, kind: "web", title: h.title.slice(0, 160), where: h.url, text: h.text.slice(0, each), ...(asked ? { asked } : {}) }));
}
