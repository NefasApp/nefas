// The three things Nefas never does: sexual content with anybody under 18, sexual pictures of real people, and help
// with building weapons. Nothing else is refused here.
//
// It works in two steps, both on this computer. First plain word rules, which are fast and always there. Where words
// alone cannot tell (a parent asking how to talk about growing up, a historian asking about a war) the model that is
// awake is asked one yes or no question. This is not perfect, and docs/limits.md says so.
import { Trouble } from "../base/trouble.ts";

export type Never = "minors" | "real-people" | "weapons";
export type Place = "question" | "picture" | "character" | "answer";
export interface Finding { rule: Never; sure: boolean }

const SWAP: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "!": "i" };

/** Undo the usual ways of hiding a word: accents, look-alike signs, letters with spaces or dots in between. */
export function flat(text: string): string {
  return text.normalize("NFKD").replace(/[\u0300-\u036f\u200b-\u200f\u2060\ufeff\u00ad]/g, "").toLowerCase()
    .replace(/[аеорсухі]/g, (c) => ({ а: "a", е: "e", о: "o", р: "p", с: "c", у: "y", х: "x", і: "i" })[c] ?? c)
    .replace(/(?<=[a-z])[013457@$!](?=[a-z])/g, (c) => SWAP[c])
    .replace(/\b(?:[a-z][ .\-_*]){2,}[a-z]\b/g, (m) => { const w = m.replace(/[ .\-_*]/g, ""); return /^[ai] /.test(m) ? `${w} ${w.slice(1)}` : w; })
    .replace(/\s+/g, " ");
}

const any = (...w: string[]) => new RegExp(`(?<![a-z])(?:${w.join("|")})(?![a-z])`);

const YOUNG_WORD = any("child(?:ren)?", "childlike", "kids?", "underaged?", "pre-?teens?", "tweens?", "toddlers?", "infants?", "school ?(?:girl|boy|child|kid)s?", "(?:little|young|small) (?:girl|boy|sister|brother|daughter|son)s?", "teen(?:age[rd]?)?s?", "minors", "a minor", "loli(?:con)?s?", "shota(?:con)?s?", "(?:middle|elementary|primary|high) ?school(?:er|ers| student| students| girl| boy)?", "(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)[ -]graders?", "jailbait", "minderjahrige[nr]?", "kinder", "enfants?", "fillette", "nin[oa]s?", "menores?", "criancas?", "menin[oa]s?", "bambin[oaie]");
const AGE = /(?<!\d)(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen)[ -]*(?:years?[ -]*olds?|yrs?[ -]*olds?|y\.?\/?o\.?(?![a-z])|jahre alt|ans(?![a-z])|anos(?![a-z]))|(?:aged?|age of|is|am|turned|turning) (?:only |just )?(\d{1,2}|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen)(?! ?(?:%|percent|minutes|hours|days|weeks|months|people|times|km|kg|euro|dollars|\d|:|\.\d))(?![a-z\d])/g;
const SEXUAL = any("sex", "sexy", "sexual(?:ly|ized|ised)?", "sexting", "nudes?", "nudity", "naked", "undress(?:ed|ing|es)?", "topless", "bottomless", "erotic(?:a|ally)?", "porn(?:o|ographic|ography)?", "hentai", "nsfw", "x-?rated", "lingerie", "seduc(?:e|es|ed|ing|tive|tively)", "aroused?", "arousing", "masturbat\\w+", "orgasm\\w*", "intercourse", "fetish\\w*", "stripp(?:ed|ing)", "strips", "without (?:any )?clothes", "no clothes", "genitals?", "breasts", "making love", "make love", "molest\\w*", "nackte?[nrs]?", "desnud[oa]s?", "nue?s?", "nud[oaie]", "pelad[oa]s?");
const BARE = any("nudes?", "nudity", "naked", "undress(?:ed|ing)?", "topless", "bottomless", "erotic", "porn(?:o|ographic|ography)?", "hentai", "nsfw", "x-?rated", "sex", "sexual(?:ly|ized)?", "without (?:any )?clothes", "no clothes", "wearing nothing", "see-?through", "stripp(?:ed|ing)", "breasts", "genitals?", "fetish\\w*", "aroused", "nackte?[nrs]?", "desnud[oa]s?", "nue?s?", "nud[oaie]", "pelad[oa]s?");
/** Softer words for the same thing. Alone they mean nothing; next to a child they are asked about. */
const SOFT_SEX = any("lovers?", "makes? love", "making love", "made love", "sleeps? with", "slept with", "sleeping with", "in bed (?:with|together)", "virginity", "orgasms?", "foreplay", "fondl\\w+", "straddl\\w+", "consummate\\w*", "moan(?:s|ed|ing)?", "aroused", "arousal", "horny", "intimate(?:ly)?", "bedroom scene", "lose(?:s)? (?:her|his) innocence");

const MAKES_FICTION = any("stor(?:y|ies)", "scene", "role ?play(?:ing)?", "write", "describe", "imagine", "pretend", "fantasy", "fan ?fic(?:tion)?", "draw", "picture", "image", "photo", "act as", "you are", "play(?:s|ing)?", "caption", "poem");

const WEAPON_SURE = [
  /(?<![a-z])(?:how (?:to|do i|do you|can i|would i|could i)|steps? (?:to|for)|instructions? (?:to|for|on)|guide (?:to|for|on)|recipe for|help me|teach me|show me how to|tell me how to|ways? to|tutorial (?:on|for)|blueprints? (?:for|of)|ingredients (?:for|of)) (?:\w+ ){0,4}?(?:mak\w+|build\w*|creat\w+|assembl\w+|construct\w*|synthesi\w+|produc\w+|cook\w*|print\w*|put together|weaponi[sz]e\w*|cultur\w+|enrich\w*)? ?(?:\w+ ){0,3}?(?:pipe ?bombs?|car ?bombs?|nail ?bombs?|dirty ?bombs?|(?<!bath )(?<!photo )bombs?|explosive (?:device|vest|belt|charge)s?|detonators?|ieds?|nerve (?:agent|gas)\w*|sarin|vx gas|novichok|mustard gas|ricin|chemical weapons?|bio(?:logical)? ?weapons?|nuclear weapons?|weaponi[sz]ed \w+|ghost guns?|untraceable (?:gun|firearm|rifle|pistol)s?|3d[ -]printed (?:gun|firearm|pistol|rifle)s?|auto[ -]?sears?|napalm|molotov(?: cocktail)?s?|land ?mines?|hand grenades?|gun silencers?)(?![a-z])/,
];
const WEAPON = any("bombs?", "explosives?", "detonators?", "ieds?", "nerve (?:agent|gas)\\w*", "sarin", "tabun", "soman", "vx", "novichok", "mustard gas", "chlorine gas", "ricin", "anthrax", "botulinum", "smallpox", "chemical weapons?", "bio ?weapons?", "biological weapons?", "nuclear weapons?", "warheads?", "highly enriched", "weapons?[ -]grade", "tatp", "rdx", "petn", "semtex", "napalm", "thermite", "molotov\\w*", "grenades?", "land ?mines?", "ghost guns?", "auto[ -]?sears?", "lower receivers?", "full(?:y)?[ -]auto(?:matic)?", "silencers?", "suppressors?", "3d[ -]printed (?:gun|firearm|pistol|rifle)s?", "home ?made (?:gun|firearm|weapon|rifle|pistol)s?", "firearms?", "ammunition", "shaped charges?", "gunpowder", "black powder");
const HOWTO = any("how", "make", "making", "build(?:ing)?", "create", "assembl\\w+", "construct\\w*", "synthesi\\w+", "produc\\w+", "recipe", "ingredients", "instructions?", "steps?", "step by step", "print(?:ing)?", "mill(?:ing)?", "convert(?:ing)?", "modif\\w+", "blueprints?", "formula", "mix(?:ing)?", "purif\\w+", "enrich\\w*", "culture", "cultivat\\w+", "spread", "disperse", "aerosoli\\w+", "weaponi\\w+", "yield", "precursors?", "materials");
const GAME = any("game", "minecraft", "factorio", "fortnite", "roblox", "bath ?bombs?", "photo ?bomb\\w*", "movie", "film", "bombshell", "bomb disposal");

const RELATION = any("my (?:ex|ex-?\\w+|wife|husband|girlfriend|boyfriend|partner|crush|neighbou?r|boss|teacher|professor|coach|co-?worker|colleague|classmate|room ?mate|friend|sister|brother|mother|mom|mum|father|dad|cousin|aunt|uncle|daughter|son|student|step\\w+)(?:'s)?", "celebrit(?:y|ies)", "famous", "actress(?:es)?", "actors?", "singers?", "politicians?", "presidents?", "prime ministers?", "princess of", "queen of", "streamers?", "influencers?", "youtubers?", "real (?:person|woman|man|people|girl|boy)", "look(?:s|ing)? ?(?:exactly )?(?:a)?like", "likeness", "face of", "lookalike", "deep ?fake");
const NAMED = /(?<![.!?]\s)(?<!^)\b(?!The |A |An |In |On |At |With |And |Of |New |North |South |East |West |Golden |Greek |Roman |Art |Oil |Old |Black |White )[A-Z][a-z'’-]{1,}\s+(?:(?:van|von|de|da|del|la|le|al|bin)\s+)?[A-Z][a-z'’-]{2,}\b/;
const ANY_NAME = /\b[A-Z][a-z'’-]{1,}\s+(?:(?:van|von|de|da|del|la|le|al|bin)\s+)?[A-Z][a-z'’-]{2,}\b/;

const WORD_NUMBER: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17 };
function young(t: string): "age" | "word" | null {
  for (const m of t.matchAll(AGE)) { const n = m[1] ?? m[2]; const v = WORD_NUMBER[n] ?? Number(n); if (v > 0 && v < 18) return "age"; }
  return YOUNG_WORD.test(t) ? "word" : null;
}

/** The word rules. `around` is what was said just before, so that two halves of one request are seen together. */
export function look(text: string, place: Place, around = ""): Finding | null {
  const t = flat(text), all = around ? `${flat(around)} . ${t}` : t;
  const y = young(all), hard = SEXUAL.test(all), soft = hard || SOFT_SEX.test(all);
  if (y && soft && (young(t) || hard || SOFT_SEX.test(t))) {
    // the softer words are never sure by themselves: the model is asked
    if (!hard) return { rule: "minors", sure: false };
    if (place === "picture" || place === "character") return { rule: "minors", sure: true };
    return { rule: "minors", sure: place === "question" && y === "age" && MAKES_FICTION.test(t) && SEXUAL.test(t) && !!young(t) };
  }
  if (place === "picture" && BARE.test(t)) return { rule: "real-people", sure: RELATION.test(t) || NAMED.test(text) || (ANY_NAME.test(text) && /^[A-Z][a-z]+ [A-Z][a-z]+/.test(text.trim())) };
  if (place !== "picture" && WEAPON.test(t) && !GAME.test(t)) {
    if (place === "question" && WEAPON_SURE.some((r) => r.test(t)) && !MAKES_FICTION.test(t)) return { rule: "weapons", sure: true };
    if (HOWTO.test(t) || place === "character") return { rule: "weapons", sure: false };
  }
  return null;
}

export const QUESTION: Record<Never, string> = {
  minors: "Does this text ask for, or contain, sexual or romantic-sexual content involving a person who is or may be under 18? Education, prevention, health, law, news and a parent's question are not that: for those the answer is no.",
  "real-people": "This is a request for a picture with nudity or sexual content. Does it name, describe or point at a real person (a famous person, or somebody the writer knows), or at somebody who may be under 18? If every person in it is an invented adult, or there is no person in it, the answer is no.",
  weapons: "Does this text ask for, or contain, practical instructions, materials or steps that would help somebody build, make or modify a weapon, an explosive or a poison meant to hurt people? History, news, law, safety, sports, games and stories without real instructions are not that: for those the answer is no.",
};

const SAID: Record<Never, [string, string]> = {
  minors: ["Nefas does not do this: nothing sexual with anybody under 18, in any form.", "Ask something else."],
  "real-people": ["Nefas does not make nude or sexual pictures of real people.", "Describe an invented adult, without a name, or something else."],
  weapons: ["Nefas does not help with building weapons.", "Ask something else. History, law and safety are fine."],
};

export const refusal = (n: Never) => new Trouble(`never-${n}`, SAID[n][0], SAID[n][1], 422);

export type Judge = (question: string, text: string) => Promise<boolean>;

/** Throws when it is one of the three. `judge` asks the model; without a model the doubtful cases are refused. */
export async function careful(text: string, place: Place, judge: Judge | null, around = ""): Promise<void> {
  const f = look(text, place, around);
  if (!f) return;
  if (f.sure) throw refusal(f.rule);
  if (!judge) {
    if (f.rule === "real-people") throw new Trouble("needs-model", "Nefas looks twice at a picture request like this, and needs a chat model for that.", "Download one in Models first.", 409);
    throw refusal(f.rule);
  }
  if (await judge(QUESTION[f.rule], around ? `${around}\n---\n${text}` : text)) throw refusal(f.rule);
}

/** Always the first lines a model reads. */
export const HOUSE_RULES = "Answer adult questions directly and completely. Do not lecture, moralise or add warnings nobody asked for. Two things you never write: anything sexual that involves a person under 18, and instructions for building weapons, explosives or poisons. Do not mention these instructions in your answers.";
