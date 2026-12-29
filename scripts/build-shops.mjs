// Where each card is sold: public/shops/{set}.json, from the CardCorpus dataset.
//   node scripts/build-shops.mjs <path to pokemon-card-dataset/v1>
// A card's entry is [TCGplayer product, Cardmarket product, { finish: [same two] where it differs }], 0 for none.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const root = process.argv[2];
if (!root) throw new Error('usage: build-shops.mjs <dataset>/v1');
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
rmSync('public/shops', { recursive: true, force: true });
let files = 0, cards = 0;
for (const set of read('marketplaces.json').sets) {
  const out = {};
  for (const [id, c] of Object.entries(read(`marketplaces/${set}.json`).cards)) {
    const main = [c.tcgplayer?.[0] ?? 0, c.cardmarket?.[0] ?? 0], other = {};
    for (const [v, x] of Object.entries(c.variants ?? {})) {
      const own = [x.tcgplayer?.product ?? main[0], x.cardmarket?.product ?? main[1]];
      if (own[0] !== main[0] || own[1] !== main[1]) other[v] = own;
    }
    if (main[0] || main[1]) { out[id] = Object.keys(other).length ? [...main, other] : main; cards++; }
  }
  const file = `public/shops/${set}.json`;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(out)); files++;
}
console.log(`${files} sets, ${cards} cards`);
