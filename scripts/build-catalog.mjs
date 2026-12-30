// Turns the CardCorpus dataset into the compact files the app loads, one per language.
//   node scripts/build-catalog.mjs <path to pokemon-card-dataset/v1>
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2];
if (!root) throw new Error('usage: build-catalog.mjs <dataset>/v1');
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));

// Copies nobody taps through in a binder: factory tests, misprints, jumbo cards.
const SKIP_ROLES = new Set(['test', 'error', 'oversized']);

const intern = () => {
  const list = [], at = new Map();
  return { list, id(value) {
    const key = JSON.stringify(value);
    if (!at.has(key)) { at.set(key, list.length); list.push(value); }
    return at.get(key);
  } };
};
mkdirSync('public/data', { recursive: true });
for (const { id: catalog } of read('index.json').catalogs) {
  const rarities = intern(), variants = intern(), artists = intern();
  const sets = [], cards = [], by = []; // by: who drew each card, one number, several, or none
  for (const s of read(`sets/${catalog}.json`).sets) {
    const set = read(`sets/${s.id}.json`);
    const si = sets.length;
    sets.push([s.id, s.englishName ?? s.name, s.released?.date ?? '', s.cardCount]);
    for (const c of set.cards) {
      const all = c.variants.filter((v) => !SKIP_ROLES.has(v.role));
      const kept = all.length ? all : c.variants;
      // the default copy first: it is the one a fresh scan assumes
      kept.sort((a, b) => (b.id === c.defaultVariant) - (a.id === c.defaultVariant));
      const english = c.englishName ?? c.name;
      cards.push([
        si, c.id, english, c.number?.printed ?? c.number?.short ?? '',
        rarities.id(c.rarity ?? null), c.picture?.front?.image ?? '',
        (c.species ?? []).map((x) => x.id),
        kept.map((v) => variants.id([v.id, v.name ?? '', v.finish ?? ''])),
        ...(c.name !== english ? [c.name] : []),
      ]);
      const drew = [...new Set((c.artists ?? []).map((a) => artists.id(a.name)))];
      by.push(drew.length > 1 ? drew : drew[0] ?? -1);
    }
  }
  writeFileSync(`public/data/${catalog}.json`, JSON.stringify({ sets, rarities: rarities.list, variants: variants.list, cards, artists: artists.list, by }));
  console.log(`${catalog}: ${sets.length} sets, ${cards.length} cards`);
}
writeFileSync('public/data/species.json', JSON.stringify(read('pokemon.json').species.map((s) => [s.dex, s.name, s.generation])));
