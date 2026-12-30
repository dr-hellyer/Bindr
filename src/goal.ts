// Reads a collecting goal written in plain words ("every English ghost type
// from generations I and II, no promos") and finds the cards it asks for.
import { artists, byKey, cards, LANGUAGES, languageName, loaded, plain, sets, species, type Card, type CardSet, type Species } from './catalog';
import { dexOf } from './order';
import { plan, type Binder, type Goal, type Slot } from './store';

export type Each = 'card' | 'finish' | 'pokemon';
export type Order = 'dex' | 'date';

interface Filter {
  types: string[]; gens: number[]; dex: number[]; range: [number, number] | null; status: string[]; regions: string[];
  sets: string[]; rarities: RegExp[]; names: RegExp[]; finishes: ((label: string) => boolean)[]; from: string; to: string; promo: boolean; decks: boolean; artists: string[];
}
export interface Reading {
  include: Filter; exclude: Filter; languages: string[]; each: Each; order: Order;
  /** what was understood, in words */ said: string[]; /** words that meant nothing here */ unknown: string[]; empty: boolean;
  /** a whole set: a card with only left-out finishes still counts */ whole?: true;
}

const TYPES: Record<string, string> = Object.fromEntries([...['normal', 'fire', 'water', 'grass', 'electric', 'ice', 'fighting', 'poison', 'ground', 'flying',
  'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy'].map((t) => [t, t]), ['lightning', 'electric'], ['metal', 'steel'], ['darkness', 'dark']]);
const REGIONS = ['kanto', 'johto', 'hoenn', 'sinnoh', 'unova', 'kalos', 'alola', 'galar', 'paldea'];
const NTH = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth'];
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix'];
const COUNT = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
/** first Pokémon of each generation's three starter families */
const STARTERS = [1, 4, 7, 152, 155, 158, 252, 255, 258, 387, 390, 393, 495, 498, 501, 650, 653, 656, 722, 725, 728, 810, 813, 816, 906, 909, 912];
const FORM = /\b(Alolan|Galarian|Hisuian|Paldean)\b/;

const RARITY: [RegExp, RegExp, string][] = [
  [/special (?:illustration|art) rares?|\bsirs?\b|\bsars?\b/, /^Special (Illustration|Art) Rare/, 'special illustration rares'],
  [/illustration rares?|\bart rares?\b/, /^(Illustration|Art) Rare/, 'illustration rares'],
  [/(?:mega )?hyper rares?/, /Hyper Rare/, 'hyper rares'], [/secret rares?/, /^Secret Rare/, 'secret rares'], [/rainbow rares?/, /^(Rainbow|Hyper) Rare/, 'rainbow rares'],
  [/amazing rares?/, /^Amazing/, 'amazing rares'], [/radiants?(?: rares?)?/, /^Radiant/, 'radiant cards'], [/gold stars?/, /^Gold Star/, 'gold stars'],
  [/ultra rares?/, /Ultra Rare/, 'ultra rares'], [/double rares?/, /^Double Rare/, 'double rares'], [/triple rares?/, /^Triple Rare/, 'triple rares'],
  [/super rares?/, /Super Rare/, 'super rares'], [/ace specs?/, /^ACE SPEC/, 'ACE SPECs'], [/shin(?:y|ies|ing)(?: rares?)?/, /^(Shiny|Shining|Gold Star|Radiant)/, 'shinies'],
  [/holo rares?/, /^Holo Rare/, 'holo rares'], [/uncommons?/, /^Uncommon/, 'uncommons'], [/commons?/, /^Common/, 'commons'],
  [/\brares?\b(?: cards?)?/, /Rare|LEGEND|Gold Star/, 'rares'],
];
const NAMES: [RegExp, RegExp, string][] = [
  [/\bvmax\b/, /\bVMAX\b/, 'VMAX'], [/\bvstar\b/, /\bVSTAR\b/, 'VSTAR'], [/\bv-?union\b/, /V-?UNION/i, 'V-UNION'], [/\bgx\b/, /\bGX\b/, 'GX'],
  [/\bex(?:es|s)?\b/, /\b(ex|EX)\b/, 'ex'], [/\bpokemon v\b|\bvs? cards?\b/, /\bV\b/, 'V'], [/\blv\.? ?x\b/, /LV\.X/i, 'LV.X'], [/\bbreak\b/, /\bBREAK\b/, 'BREAK'],
  [/\btag teams?\b/, / & /, 'TAG TEAM'], [/\bmegas?\b(?: evolutions?)?/, /^(M|Mega) /, 'Megas'], [/\bdelta(?: species)?\b/, /δ/, 'delta species'],
];
const FINISH: [RegExp, (l: string) => boolean, string][] = [
  [/reverse(?: ?holo(?:foil|graphic)?)?s?\b/, (l) => /reverse/i.test(l), 'reverse holo'], [/non-? ?holo(?:foil|graphic)?s?\b/, (l) => !/holo/i.test(l), 'non-holo'],
  [/(?:1st|first) editions?/, (l) => /1st edition/i.test(l), '1st Edition'], [/shadowless/, (l) => /shadowless/i.test(l), 'Shadowless'], [/\bunlimited\b/, (l) => /unlimited/i.test(l), 'Unlimited'],
  [/poke ?ball (?:pattern|foil|holo)s?/, (l) => /Poké Ball/i.test(l), 'Poké Ball pattern'], [/master ?ball (?:pattern|foil|holo)s?/, (l) => /Master Ball/i.test(l), 'Master Ball pattern'],
  [/cosmos(?: holo)?s?/, (l) => /cosmos/i.test(l), 'cosmos holo'], [/stamped|stamps?/, (l) => /stamp/i.test(l), 'stamped'], [/holo(?:foil|graphic)?s?\b/, (l) => /holo/i.test(l) && !/reverse/i.test(l), 'holo'],
];
const FILLER = new Set(('illustrated illustration illustrations illustrator drawn painted art artwork artist a an and or the of in on to for from with by at as is are be it its that this these those i im my me we want wants would like need collect collecting collection collector get got have having '
  + 'every all each any single possible ever made printed print prints printing printings version versions variant variants variation variations copy copies card cards pokemon pokemons mons type types typed set sets '
  + 'binder binders goal trying try complete completed full whole entire please only just also both plus era cards. tcg trading game species ones one them their there which who whose was were released made order ordered sorted sort generation generations gen').split(' '));

const blank = (): Filter => ({ types: [], gens: [], dex: [], range: null, status: [], regions: [], sets: [], rarities: [], names: [], finishes: [], from: '', to: '', promo: false, decks: false, artists: [] });
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const tidy = (s: string) => plain(s).replace(/[’‘`]/g, "'").replace(/[“”]/g, '"').replace(/&/g, ' and ').replace(/[–—]/g, '-').replace(/\s+/g, ' ');
const list = (a: string[], and = 'and') => (a.length < 2 ? a.join() : `${a.slice(0, -1).join(', ')} ${and} ${a.at(-1)}`);

/** The goal of completing one set: each card once, or every finish but stamped copies. */
export const setGoal = (s: CardSet, each: 'card' | 'finish'): Goal =>
  ({ text: `${each === 'finish' ? 'Master set of' : 'Every card in'} ${s.name}${s.language === 'english' ? '' : ` (${languageName(s.language)})`}`, set: s.id, each, order: 'date' });

/** The goal of every card one person drew. No language: all that are loaded. */
export const artistGoal = (name: string, language: string): Goal =>
  ({ text: `Every ${language ? `${languageName(language)} ` : ''}card by ${name}${language ? '' : ', in every language'}`, order: 'date' });

export function read(goal: Pick<Goal, 'text'> & Partial<Goal>): Reading {
  const set = goal.set && sets.find((s) => s.id === goal.set);
  if (set) {
    const each = goal.each ?? 'card', master = each === 'finish';
    return { include: { ...blank(), sets: [set.id] }, exclude: { ...blank(), finishes: master ? [(l) => /stamp/i.test(l)] : [] }, languages: [set.language], each, order: goal.order ?? 'date',
      said: [`${languageName(set.language)} cards`, `from ${set.name}`, ...(master ? ['not stamped'] : [])], unknown: [], empty: false, whole: true };
  }
  let text = ` ${tidy(goal.text)} `;
  /** Takes every match out of the text, so nothing is read twice. */
  const take = (re: RegExp, f: (m: RegExpExecArray) => void | false) => {
    const g = new RegExp(re.source, 'g'); let m: RegExpExecArray | null, out = '', at = 0;
    while ((m = g.exec(text))) { if (!m[0]) { g.lastIndex++; continue; } if (f(m) === false) continue; out += text.slice(at, m.index) + ' ; '; at = m.index + m[0].length; }
    text = out + text.slice(at);
  };

  // about the whole goal, wherever it is written
  let languages: string[] = [], each = 'card' as Each, order = null as Order | null, everywhere = false;
  take(/\b(?:any|all|every|each) languages?\b/, () => { everywhere = true; });
  take(/\bchinese\b/, () => { languages.push(...loaded.map((l) => l.language).filter((l) => l.startsWith('zh'))); if (!languages.length) languages.push('zh-hans'); });
  for (const [id, name] of LANGUAGES) if (!name.includes('Chinese')) take(new RegExp(`\\b${esc(plain(name).replace(/ \(.*/, ''))}\\b`), () => { languages.push(id); });
  if (everywhere) languages = loaded.map((l) => l.language);
  if (!languages.length) languages = loaded.some((l) => l.language === 'english') ? ['english'] : loaded.slice(0, 1).map((l) => l.language);
  languages = [...new Set(languages)];
  take(/\b(?:in )?(?:national )?(?:poke)?dex (?:number )?order\b|\bby (?:poke)?dex(?: number)?\b/, () => { order = 'dex'; });
  take(/\b(?:in |by )?(?:release(?: date)?|chronological(?:ly)?|set)(?: order)\b|\bby (?:release(?: date)?|set|date|year)\b|\boldest first\b/, () => { order = 'date'; });
  take(/\b(?:just |only )?(?:one|a|1)(?: single)?(?: card)? (?:of|for|per|from) (?:each|every)(?: pokemon| species)?\b|\b(?:one|1) (?:card )?per (?:pokemon|species)\b|\b(?:living |national |complete |full )*(?:poke)?dex\b/, () => { each = 'pokemon'; });
  take(/\bmaster sets?\b|\b(?:every|all|each) (?:finish(?:es)?|parallels?|foils?)\b/, () => { each = 'finish'; });

  const said: string[] = [];
  const wanted = sets.filter((s) => languages.includes(s.language));
  const names = [...species].sort((a, b) => b.name.length - a.name.length);
  const parse = (): { f: Filter; words: string[] } => {
    const f = blank(), words: string[] = [];
    // who drew it; a name of one word, such as "match", needs "by" before it
    for (const a of [...artists].sort((p, q) => q.length - p.length)) {
      const n = tidy(a).trim();
      if (text.includes(n)) take(new RegExp(`(?<![\\w'])(?:by |artists? |illustrators? )${n.includes(' ') ? '?' : ''}${esc(n)}(?:'s)?(?![\\w'])`), () => { f.artists.push(a); });
    }
    // or a surname: "drawn by Arita"
    take(/\b(?:by|artist|illustrator) ([\w'-]+)/, (m) => { const some = artists.filter((a) => tidy(a).trim().endsWith(` ${m[1].replace(/'s$/, '')}`)); if (!some.length) return false; f.artists.push(...some); });
    if (f.artists.length) words.push(`illustrated by ${list(f.artists, 'or')}`);
    take(/"([^"]+)"/, (m) => { f.names.push(new RegExp(esc(m[1].trim()), 'i')); words.push(`“${m[1].trim()}” in the name`); });
    take(/\bworld championships?(?: decks?)?(?: cards?)?\b/, () => { f.decks = true; words.push('World Championships decks'); });
    take(/\b(?:the )?original 1(?:50|51)\b/, () => { f.gens.push(1); });
    // sets, longest name first; a name that is also an everyday word or a Pokémon needs "set" after it
    const setNames = new Map<string, string[]>();
    for (const s of wanted) { const n = tidy(s.name).trim(); setNames.set(n, [...(setNames.get(n) ?? []), s.id]); }
    for (const [n, ids] of [...setNames].sort((a, b) => b[0].length - a[0].length)) {
      if (n.length < 4 || !text.includes(n)) continue;
      const vague = /^(generations|evolutions|platinum|unleashed|celebrations|team rocket|double crisis)$/.test(n) || species.some((s) => tidy(s.name) === n);
      take(new RegExp(`(?<![\\w'])${esc(n)}(?![\\w'])${vague ? ' (?:expansion |tcg )?set' : '(?: set)?'}`), () => { f.sets.push(...ids); words.push(`from ${wanted.find((s) => s.id === ids[0])!.name}`); });
    }
    // Pokémon, alone or with their family
    const spoken = new Set<string>();
    const family = (s: Species) => { f.dex.push(...species.filter((x) => x.family === s.family).map((x) => x.dex)); spoken.add(`the ${s.name} family`); };
    take(/\beevee ?lutions?\b/, () => family(species[132]));
    for (const s of names) {
      const n = tidy(s.name).trim();
      if (!text.includes(n)) continue;
      take(new RegExp(`(?<![\\w'])(evolutions? (?:line |family )?of )?${esc(n)}(?:'s|s|es)?(?![\\w'])( (?:and |with |plus )?(?:all |its |it's |their |all of its )*(?:pre-?)?(?:evolution(?:ary)?s?(?: line| family| chain)?|evos?|line|family)\\b)?`),
        (m) => { if (m[1] || m[2]) family(s); else { f.dex.push(s.dex); spoken.add(s.name); } });
    }
    if (spoken.size) words.push(list([...spoken]));
    // generations: "generations I and II", "gen 1-3", "first two generations", "Kanto"
    const num = `(?:[1-9]|${[...ROMAN].reverse().join('|')})`, joint = '\\s*(?:,\\s*(?:and\\s+)?|and|or|to|through|thru|-|\\/|\\+)\\s*(?:gen(?:eration)?s?\\.?\\s*)?';
    take(new RegExp(`\\bgen(?:eration)?s?\\.?\\s*(${num}\\b(?:${joint}${num}\\b)*)`), (m) => {
      const value = (x: string) => (/\d/.test(x) ? +x : ROMAN.indexOf(x) + 1);
      let last = 0, span = false;
      for (const p of m[1].match(new RegExp(`\\b${num}\\b|to|through|thru|-`, 'g')) ?? []) {
        if (/^(to|through|thru|-)$/.test(p)) { span = true; continue; }
        const v = value(p); if (span) for (let g = last + 1; g < v; g++) f.gens.push(g);
        f.gens.push(v); last = v; span = false;
      }
    });
    take(new RegExp(`\\bfirst (${COUNT.join('|')}|[1-9]) gen(?:eration)?s?\\b`), (m) => { const n = COUNT.indexOf(m[1]) + 1 || +m[1]; for (let g = 1; g <= n; g++) f.gens.push(g); });
    take(new RegExp(`\\b(${NTH.join('|')}|[1-9](?:st|nd|rd|th))((?:\\s*(?:,|and)\\s*(?:${NTH.join('|')}|[1-9](?:st|nd|rd|th)))*) gen(?:eration)?s?\\b`), (m) => {
      for (const p of `${m[1]} ${m[2]}`.match(new RegExp(`${NTH.join('|')}|[1-9]`, 'g')) ?? []) f.gens.push(NTH.indexOf(p) + 1 || +p);
    });
    REGIONS.forEach((r, i) => take(new RegExp(`\\b${r}(?: region)?\\b`), () => { f.gens.push(i + 1); }));
    for (const r of ['Alolan', 'Galarian', 'Hisuian', 'Paldean']) take(new RegExp(`\\b${r.toLowerCase()}(?: forms?)?\\b`), () => { f.regions.push(r); words.push(`${r} forms`); });
    take(/\bregional (?:forms?|variants?)\b/, () => { f.regions.push('Alolan', 'Galarian', 'Hisuian', 'Paldean'); words.push('regional forms'); });
    f.gens = [...new Set(f.gens)].sort();
    // years
    const year = '((?:19|20)\\d\\d)';
    take(new RegExp(`\\b(?:from |between )?${year}\\s*(?:-|to|and|through|until)\\s*${year}\\b`), (m) => { f.from = m[1]; f.to = `${m[2]}-99`; words.push(`${m[1]} to ${m[2]}`); });
    take(new RegExp(`\\b(?:before|pre-?) ?${year}\\b`), (m) => { f.to = m[1]; words.push(`before ${m[1]}`); });
    take(new RegExp(`\\b(?:until|up to|through) ${year}\\b`), (m) => { f.to = `${m[1]}-99`; words.push(`up to ${m[1]}`); });
    take(new RegExp(`\\bafter ${year}\\b`), (m) => { f.from = `${m[1]}-99`; words.push(`after ${m[1]}`); });
    take(new RegExp(`\\b(?:since|starting(?: in| from)?) ${year}\\b`), (m) => { f.from = m[1]; words.push(`since ${m[1]}`); });
    take(new RegExp(`\\b${year}\\b`), (m) => { f.from = m[1]; f.to = `${m[1]}-99`; words.push(`from ${m[1]}`); });
    take(/\bvintage\b|\bwotc\b|\bwizards(?: of the coast)?\b/, () => { f.to = '2003-06'; words.push('Wizards era (to 2003)'); });
    take(/(?:#|\bnumbers? |\bnos?\.? )\s*(\d{1,4})\s*(?:-|to|through)\s*#?\s*(\d{1,4})\b/, (m) => { f.range = [+m[1], +m[2]]; words.push(`Pokédex numbers ${m[1]} to ${m[2]}`); });
    take(/\blegendar(?:y|ies)\b(?: pokemon)?/, () => { f.status.push('legendary'); });
    take(/\bmythicals?\b/, () => { f.status.push('mythical'); });
    take(/\bbab(?:y|ies)\b/, () => { f.status.push('baby'); });
    take(/\bstarters?\b/, () => { f.status.push('starter'); });
    if (f.status.length) words.push(`${list(f.status)} Pokémon`);
    for (const [re, want, name] of RARITY) take(re, () => { f.rarities.push(want); words.push(name); });
    for (const [re, want, name] of NAMES) take(re, () => { f.names.push(want); words.push(name); });
    take(/\bpromo(?:tional)?s?\b/, () => { f.promo = true; words.push('promos'); });
    take(/\bnormal(?:-| )types?\b/, () => { f.types.push('normal'); });
    for (const [re, want, name] of FINISH) take(re, () => { f.finishes.push(want); words.push(name); });
    for (const [t, id] of Object.entries(TYPES)) if (t !== 'normal') take(new RegExp(`\\b${t}(?:-?types?)?\\b`), () => { f.types.push(id); });
    f.types = [...new Set(f.types)];
    if (f.types.length) words.push(`${list(f.types.map((t) => t[0].toUpperCase() + t.slice(1)), 'or')} type`);
    if (f.gens.length) words.push(`generation${f.gens.length > 1 ? 's' : ''} ${list(f.gens.map(String))}`);
    return { f, words };
  };

  // "no promos", "except Gengar": the part after such a word is what to leave out
  const cut = /\b(?:except(?:ing)?(?: for)?|excluding|exclude|without(?: any)?|but not|not including|leaving out|leave out|skip(?:ping)?|minus|no|not)\b/;
  const at = text.search(cut);
  let rest = '';
  if (at >= 0) { rest = text.slice(at).replace(new RegExp(cut.source, 'g'), ' ; '); text = text.slice(0, at); }
  const yes = parse(); let left = text;
  text = rest; const no = parse(); left += ` ${text}`;
  said.push(`${list(languages.map((l) => languageName(l)))} cards`, ...yes.words);
  if (no.words.length) said.push(`not ${list(no.words, 'or')}`);
  const unknown = [...new Set(left.replace(/[^a-z0-9' -]/g, ' ').split(/\s+/).map((w) => w.replace(/^['-]+|['-]+$/g, '')).filter((w) => w.length > 1 && !FILLER.has(w)))];
  const f = yes.f, asks = (x: Filter) => !!(x.types.length || x.gens.length || x.dex.length || x.range || x.status.length || x.regions.length || x.sets.length || x.rarities.length || x.names.length || x.finishes.length || x.from || x.to || x.promo || x.decks || x.artists.length);
  const bySet = (f.sets.length > 0 || f.artists.length > 0) && !pokemonIn(f);
  return { include: f, exclude: no.f, languages, each: goal.each ?? each, order: goal.order ?? order ?? (bySet ? 'date' : 'dex'), said, unknown, empty: !asks(f) && each !== 'pokemon' };
}

const pokemonIn = (f: Filter) => f.types.length + f.gens.length + f.dex.length + f.status.length > 0 || !!f.range;

/** Does this Pokémon, in the form this card shows, fit? */
function fits(f: Filter, s: Species, form: string): boolean {
  if (f.dex.includes(s.dex)) return true;
  if (!(f.types.length || f.gens.length || f.status.length || f.range)) return false;
  // named Pokémon narrow by themselves: "Pikachu from gen 1" is about Pikachu
  if (f.dex.length && !f.types.length && !f.status.length && !f.range) return false;
  const types = (form && s.forms?.[form]) || s.types;
  return (!f.types.length || f.types.some((t) => types.includes(t))) && (!f.gens.length || f.gens.includes(s.gen))
    && (!f.range || (s.dex >= f.range[0] && s.dex <= f.range[1]))
    && (!f.status.length || f.status.some((k) => (k === 'starter' ? species.some((x) => x.family === s.family && STARTERS.includes(x.dex)) : s.status === k)));
}

export interface Item { /** card, or null for any card of this Pokémon */ card: Card | null; variant?: string; dex: number; pokemon: string }
export interface Found { items: Item[]; /** Pokémon asked for, and how many cards each has */ pokemon: [string, number][]; decks: number }

const isDeck = (c: Card) => /World Championships Deck/.test(sets[c.set].name);

export function find(r: Reading, goal: Partial<Goal>): Found {
  if (r.empty) return { items: [], pokemon: [], decks: 0 };
  const f = r.include, x = r.exclude, skip = new Set(goal.skip ?? []), byNumber = new Map(species.map((s) => [s.dex, s]));
  const bySpecies = pokemonIn(f), promo = (c: Card) => /^Promo/.test(c.rarity ?? '') || /promo/i.test(sets[c.set].name);
  const items: Item[] = [], counts = new Map<string, number>(), order = new Map<string, number>(); let decks = 0;
  const inSets = new Set(f.sets), notSets = new Set(x.sets);
  for (const c of cards) {
    if (!r.languages.includes(c.language)) continue;
    const set = sets[c.set];
    if (inSets.size && !inSets.has(set.id) || notSets.has(set.id)) continue;
    const form = FORM.exec(c.name)?.[1] ?? '';
    if (f.from && set.date < f.from || f.to && set.date >= f.to || (x.from || x.to) && set.date >= (x.from || '0') && set.date < (x.to || '9')) continue;
    if (f.regions.length && !f.regions.includes(form) || form && x.regions.includes(form) && !x.dex.length) continue;
    if (f.rarities.length && !f.rarities.some((q) => q.test(c.rarity ?? '')) || x.rarities.some((q) => q.test(c.rarity ?? ''))) continue;
    if (f.names.length && !f.names.some((q) => q.test(c.name)) || x.names.some((q) => q.test(c.name))) continue;
    if (f.artists.length && !f.artists.some((a) => c.artists.includes(a)) || x.artists.some((a) => c.artists.includes(a))) continue;
    if (f.promo && !promo(c) || x.promo && promo(c)) continue;
    let who = c.dex.map((d) => byNumber.get(d)!).filter(Boolean);
    if (r.each === 'pokemon' && !who.length) continue;
    if (bySpecies) who = who.filter((s) => fits(f, s, form));
    if (pokemonIn(x)) { const all = who.length; who = who.filter((s) => !(fits(x, s, form) && (!x.regions.length || x.regions.includes(form)))); if (all && !who.length) continue; }
    if (bySpecies && !who.length) continue;
    let copies = c.variants;
    if (f.finishes.length) copies = copies.filter((v) => f.finishes.some((q) => q(v.label)));
    if (x.finishes.length) copies = copies.filter((v) => !x.finishes.some((q) => q(v.label)));
    if (!copies.length) { if (!r.whole) continue; copies = c.variants.slice(0, 1); }
    if (x.decks && isDeck(c)) continue;
    if (isDeck(c) && !f.decks && !inSets.size) { decks++; if (!goal.decks) continue; }
    if (r.each === 'pokemon') {
      // a pocket for any card of a Pokémon can't ask for a form of it
      for (const s of who) if (!bySpecies || fits(f, s, '')) { counts.set(s.name, (counts.get(s.name) ?? 0) + 1); order.set(s.name, s.dex); }
      continue;
    }
    const labels = who.map((s) => (form ? `${form} ${s.name}` : s.name));
    who.forEach((s, i) => { counts.set(labels[i], (counts.get(labels[i]) ?? 0) + 1); order.set(labels[i], s.dex + (form ? 0.5 : 0)); });
    if (labels.length && labels.every((l) => skip.has(l))) continue;
    const dex = who[0]?.dex ?? 9999, pokemon = labels.find((l) => !skip.has(l)) ?? c.name;
    const narrow = f.finishes.length > 0 || x.finishes.length > 0;
    for (const v of r.each === 'finish' ? copies : copies.slice(0, 1)) items.push({ card: c, dex, pokemon, ...(r.each === 'finish' || narrow ? { variant: v.id } : {}) });
  }
  const pokemon = [...counts].sort((a, b) => order.get(a[0])! - order.get(b[0])!);
  if (r.each === 'pokemon') for (const [name] of pokemon) if (!skip.has(name)) items.push({ card: null, dex: order.get(name)!, pokemon: name });
  const place = (i: Item) => order.get(i.pokemon) ?? i.dex, date = (i: Item) => (i.card ? sets[i.card.set].date : '');
  // the catalog itself runs by date, then by number
  items.sort((a, b) => (r.order === 'dex' ? place(a) - place(b) : 0) || date(a).localeCompare(date(b)) || (a.card?.i ?? 0) - (b.card?.i ?? 0) || a.dex - b.dex);
  return { items, pokemon, decks };
}

const idOf = (i: Item) => (i.card ? `${i.card.key} ${i.variant ?? ''}` : `#${i.dex}`);

/** Which of the goal's cards a binder holds, keeps a pocket for, or knows nothing of. */
export function progress(b: Binder, items: Item[]): { have: number; absent: Item[]; stale: number } {
  const own = new Set<string>(), kept = new Set<string>(), asked = new Set(items.map(idOf));
  let stale = 0;
  b.pages.forEach((p, n) => {
    let guess: ((at: number) => number | null) | undefined;
    p.slots.forEach((s, at) => {
      if (!s) return;
      if (s.card) {
        const c = byKey.get(s.card);
        own.add(`${s.card} `); own.add(`${s.card} ${s.variant ?? c?.variants[0].id}`);
        for (const d of c?.dex ?? []) own.add(`#${d}`);
      } else if (s.missing) {
        const id = s.want ? `${s.want} ${s.variant ?? ''}` : `#${s.dex ?? (guess ??= dexOf(b, n))(at)}`;
        kept.add(id);
        if (s.auto && !asked.has(id)) stale++;
      }
    });
  });
  const absent = items.filter((i) => !own.has(idOf(i)) && !kept.has(idOf(i)));
  return { have: items.filter((i) => own.has(idOf(i))).length, absent, stale };
}

/**
 * Makes a binder follow its goal: placeholders the goal no longer asks for go,
 * and new ones take the empty pockets in order. Cards never move. A binder with
 * nothing but the goal's own placeholders is laid out afresh.
 */
export function follow(b: Binder, items: Item[]): void {
  const asked = new Set(items.map(idOf));
  const mine = (s: Slot | null) => !!s?.missing && !!s.auto;
  if (b.pages.every((p) => p.slots.every((s) => !s || mine(s)))) b.pages = [];
  else for (const p of b.pages) p.slots = p.slots.map((s) => (mine(s) && !asked.has(s!.want ? `${s!.want} ${s!.variant ?? ''}` : `#${s!.dex}`) ? null : s));
  const { absent } = progress(b, items);
  plan(b, 0, 0, absent.map((i): Slot => ({ missing: true, auto: true, ...(i.card ? { want: i.card.key } : { dex: i.dex }), ...(i.variant ? { variant: i.variant } : {}) })));
}
