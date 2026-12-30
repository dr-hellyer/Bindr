// @ts-ignore: only the tests run in Node
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCatalog, sets } from './catalog';
import { artists, cards } from './catalog';
import { artistGoal, find, follow, progress, read, setGoal } from './goal';
import { inMaster } from './ui/sets';
import { spotFor } from './order';
import type { Binder, Goal } from './store';

beforeAll(async () => {
  globalThis.fetch = (async (u: string) => ({ ok: true, json: async () => JSON.parse(readFileSync(`public/${String(u).replace(/^\//, '')}`, 'utf8')) })) as any;
  await loadCatalog(['english', 'japanese']);
});
const ask = (text: string, more: Partial<Goal> = {}) => { const r = read({ text, ...more }); return { r, ...find(r, more) }; };
const who = (text: string) => ask(text).pokemon.map((p) => p[0]);

describe('goals in plain words', () => {
  it('reads the one this was made for', () => {
    const g = ask('I want to collect every English variant of ghost type pokemon from generations I and II');
    expect(g.r.unknown).toEqual([]);
    expect(g.pokemon.map((p) => p[0])).toEqual(['Gastly', 'Haunter', 'Gengar', 'Alolan Marowak', 'Hisuian Typhlosion', 'Misdreavus', 'Galarian Corsola']);
    expect(g.items.every((i) => i.card!.language === 'english')).toBe(true);
    expect(g.items.length).toBeGreaterThan(150);
    expect(g.items[0].card!.name).toContain('Gastly');
  });
  it('reads generations however they are written', () => {
    for (const [t, gens] of [['gen 1-3', [1, 2, 3]], ['generation 1 and 2', [1, 2]], ['gens I, II and IV', [1, 2, 4]], ['first two generations', [1, 2]], ['second generation', [2]],
      ['1st and 3rd gen', [1, 3]], ['gen 5', [5]], ['Kanto and Johto', [1, 2]], ['the original 151', [1]], ['gen ii to v', [2, 3, 4, 5]]] as const)
      expect(read({ text: `fire types from ${t}` }).include.gens, t).toEqual(gens);
  });
  it('reads names, families, sets, years, rarities and finishes', () => {
    expect(who('all Eeveelutions')).toEqual(['Eevee', 'Vaporeon', 'Jolteon', 'Flareon', 'Espeon', 'Umbreon', 'Leafeon', 'Glaceon', 'Sylveon']);
    expect(who('Gastly evolution line')).toEqual(['Gastly', 'Haunter', 'Gengar']);
    expect(who('every Rattata and Raticate').filter((n) => !/Alolan/.test(n))).toEqual(['Rattata', 'Raticate']);
    expect(who('every Mew card')).toEqual(['Mew']);
    const jungle = ask('complete Jungle set'); expect(new Set(jungle.items.map((i) => sets[i.card!.set].name))).toEqual(new Set(['Jungle'])); expect(jungle.items.length).toBe(64);
    expect(ask('Gengar before 2003').items.every((i) => sets[i.card!.set].date < '2003')).toBe(true);
    expect(ask('illustration rares from Scarlet & Violet 151').items.every((i) => i.card!.rarity === 'Illustration Rare')).toBe(true);
    const rev = ask('reverse holo Pikachu'); expect(rev.items.length).toBeGreaterThan(20); expect(rev.items.every((i) => i.variant)).toBe(true);
    expect(ask('Japanese Pikachu').items.every((i) => i.card!.language === 'japanese')).toBe(true);
  });
  it('leaves out what it is told to', () => {
    expect(who('ghost types from gen 1, no Alolan forms')).toEqual(['Gastly', 'Haunter', 'Gengar']);
    expect(who('ghost types from gen 1 except Haunter')).toEqual(['Gastly', 'Gengar', 'Alolan Marowak']);
    const all = ask('every Gengar').items.length, some = ask('every Gengar without promos').items.length;
    expect(some).toBeLessThan(all); expect(some).toBeGreaterThan(0);
    expect(ask('every Gengar', { decks: true }).items.length).toBe(all + ask('every Gengar').decks);
  });
  it('can ask for one card of each Pokémon, or every finish', () => {
    const dex = ask('one of each Pokémon from gen 1'); expect(dex.items.map((i) => i.dex)).toEqual(Array.from({ length: 151 }, (_, i) => i + 1));
    expect(ask('master set of Jungle').items.length).toBeGreaterThan(64);
  });
  it('says what it did not understand, and asks for more when there is nothing to go on', () => {
    expect(read({ text: 'fire types drawn by Nobody' }).unknown).toEqual(['nobody']);
    expect(read({ text: 'all my cards' }).empty).toBe(true); expect(read({ text: '' }).empty).toBe(true);
  });
});

describe('a binder with a goal', () => {
  const binder = (): Binder => ({ id: 'b', name: 'b', rows: 3, cols: 3, pages: [] });
  it('fills with placeholders once, takes cards into them, and follows a changed goal', () => {
    const b = binder(), g = ask('Gastly evolution line');
    follow(b, g.items); const full = JSON.stringify(b); follow(b, g.items); expect(JSON.stringify(b)).toBe(full);
    expect(b.pages.length).toBe(Math.ceil(g.items.length / 9)); expect(progress(b, g.items)).toEqual({ have: 0, absent: [], stale: 0 });
    const card = g.items[20].card!, spot = spotFor(b, card, card.variants[0].id);
    expect([spot.why, spot.page * 9 + spot.at]).toEqual(['kept', 20]);
    b.pages[spot.page].slots[spot.at] = { card: card.key, variant: card.variants[0].id };
    expect(progress(b, g.items).have).toBe(1);
    const less = ask('Gengar'); expect(progress(b, less.items).stale).toBeGreaterThan(0);
    follow(b, less.items); expect(b.pages[spot.page].slots[spot.at]?.card).toBe(card.key); // cards never move
    expect(progress(b, less.items)).toMatchObject({ absent: [], stale: 0 });
  });
  it('knows placeholders already in a Pokédex binder', () => {
    const b = binder(), of = (dex: number) => ask('one of each Pokémon from gen 1').items[dex - 1];
    const card = (n: string) => ({ card: ask(`every ${n}`).items[0].card!.key });
    b.pages = [{ slots: [card('Bulbasaur'), { missing: true }, card('Venusaur'), card('Charmander'), { missing: true }, null, null, null, null] }];
    expect(progress(b, [1, 2, 3, 4, 5, 6].map(of))).toMatchObject({ have: 3, absent: [{ dex: 6 }] });
  });
});

describe('completing a set', () => {
  it('asks for exactly the cards the list of sets counts, in every set', () => {
    const card = sets.map(() => 0), finish = sets.map(() => 0);
    for (const c of cards) { card[c.set]++; finish[c.set] += inMaster(c).length; }
    sets.forEach((s, n) => {
      for (const [each, want] of [['card', card[n]], ['finish', finish[n]]] as const) {
        const g = setGoal(s, each), { items } = find(read(g), g);
        if (items.length !== want || items.some((i) => i.card!.set !== n)) throw new Error(`${s.id} ${each}: ${items.length}, not ${want}`);
      }
    });
  }, 30_000);
  it('leaves stamped copies out of a master set, and fills a binder in card order', () => {
    const jungle = sets.find((s) => s.id === 'english/jungle')!, g = setGoal(jungle, 'finish'), { items } = find(read(g), g);
    expect(items.length).toBe(128);
    const b: Binder = { id: 'b', name: 'Jungle', rows: 3, cols: 3, pages: [], goal: g };
    follow(b, items);
    expect(b.pages.length).toBe(15);
    expect(b.pages[0].slots.slice(0, 2).map((s) => s!.want)).toEqual(['english/jungle/1', 'english/jungle/1']);
    expect(progress(b, items)).toMatchObject({ have: 0, absent: [], stale: 0 });
  });
  it('knows who drew a card', () => {
    const g = ask('every Yuka Morii card');
    expect(g.r.unknown).toEqual([]);
    expect(g.items.length).toBeGreaterThan(100);
    expect(g.items.every((i) => i.card!.artists.includes('Yuka Morii') && i.card!.language === 'english')).toBe(true);
    const p = ask('Pikachu cards illustrated by Atsuko Nishida or Mitsuhiro Arita');
    expect(p.r.unknown).toEqual([]);
    expect(p.items.length).toBeGreaterThan(5);
    expect(p.items.every((i) => i.card!.dex.includes(25) && i.card!.artists.some((a) => /Nishida|Arita/.test(a)))).toBe(true);
    expect(read({ text: 'fire types drawn by Arita' }).include.artists).toEqual(['Mitsuhiro Arita']);
    expect(ask('Charizard, not by 5ban Graphics').items.some((i) => i.card!.artists.includes('5ban Graphics'))).toBe(false);
  });
  it('finds exactly one artist’s cards for every artist', () => {
    const wrong: string[] = [];
    for (const language of ['english', '']) {
      const count = new Map<string, number>();
      for (const c of cards) if ((!language || c.language === language) && !/World Championships Deck/.test(sets[c.set].name)) for (const a of c.artists) count.set(a, (count.get(a) ?? 0) + 1);
      for (const a of artists) { const g = artistGoal(a, language), r = read(g), n = find(r, g).items; if (r.unknown.length || r.include.artists.join() !== a || n.length !== (count.get(a) ?? 0)) wrong.push(`${a} ${n.length} ${count.get(a)} ${r.unknown} ${r.include.artists}`); }
    }
    expect(wrong).toEqual([]);
  }, 60000);
});
