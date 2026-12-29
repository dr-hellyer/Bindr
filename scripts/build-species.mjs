// Adds types, evolution families and regional forms to public/data/species.json,
// from PokeAPI's open data (BSD-3, see LICENSES). Run after build-catalog.mjs.
//   node scripts/build-species.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const table = (name) => {
  const text = execFileSync('curl', ['-sSf', `https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/${name}.csv`], { encoding: 'utf8', maxBuffer: 1e8 });
  const [head, ...rows] = text.trim().split('\n').map((l) => l.split(','));
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
};
const typeName = new Map(table('types').map((t) => [t.id, t.identifier]));
const types = new Map();
for (const t of table('pokemon_types')) types.set(t.pokemon_id, [...(types.get(t.pokemon_id) ?? []), typeName.get(t.type_id)]);
const REGION = { alola: 'Alolan', galar: 'Galarian', hisui: 'Hisuian', paldea: 'Paldean' };
const forms = new Map();
for (const p of table('pokemon')) {
  const region = REGION[/-(alola|galar|hisui|paldea)(?:-|$)/.exec(p.identifier)?.[1]];
  if (!region || p.is_default === '1') continue;
  const f = forms.get(p.species_id) ?? {};
  f[region] ??= types.get(p.id);
  forms.set(p.species_id, f);
}
const about = new Map(table('pokemon_species').map((s) => [s.id, s]));
const file = 'public/data/species.json';
const out = JSON.parse(readFileSync(file, 'utf8')).map(([dex, name, gen]) => {
  const id = String(dex), s = about.get(id);
  if (!s) throw new Error(`PokeAPI does not know ${dex} ${name}`);
  return [dex, name, gen, types.get(id), +s.evolution_chain_id, s.is_legendary === '1' ? 'legendary' : s.is_mythical === '1' ? 'mythical' : s.is_baby === '1' ? 'baby' : '', ...(forms.has(id) ? [forms.get(id)] : [])];
});
writeFileSync(file, JSON.stringify(out));
console.log(`${out.length} species`);
