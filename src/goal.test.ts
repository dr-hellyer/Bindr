// @ts-ignore: only the tests run in Node
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCatalog, sets } from './catalog';
import { artists, byKey, cards } from './catalog';
import { artistGoal, find, follow, inPlace, progress, read, setGoal } from './goal';
import { inMaster } from './ui/sets';
import { spotFor } from './order';
import type { Binder, Goal, Slot } from './store';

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

describe('a binder kept in order', () => {
  const card = (d: number): Slot => ({ card: cards.find((c) => c.dex.length === 1 && c.dex[0] === d)!.key });
  const have = [1, 2, 4, 7, 9, 10, 12, 13, 16, 18, 20, 21, 22, 25, 28, 29, 30, 33, 36];
  const page = (from: number, size = 9): (Slot | null)[] => Array.from({ length: size }, (_, i) => (have.includes(from + i) ? card(from + i) : null));
  let items: ReturnType<typeof ask>['items'] = []; beforeAll(() => { items = ask('one of every pokemon, in order').items; });
  const book = (...slots: (Slot | null)[][]): Binder => ({ id: 'b', name: 'b', rows: 3, cols: 3, pages: slots.map((s) => ({ slots: s })) });
  const say = (b: Binder, n: number) => b.pages.slice(0, n).map((p) => p.slots.map((s) => (!s ? '.' : s.card ? `${byKey.get(s.card)!.dex[0]}!` : s.missing ? s.dex ?? '?' : 'x')).join(' '));
  const ideal = ['1! 2! 3 4! 5 6 7! 8 9!', '10! 11 12! 13! 14 15 16! 17 18!', '19 20! 21! 22! 23 24 25! 26 27', '28! 29! 30! 31 32 33! 34 35 36!'];
  const done = (...slots: (Slot | null)[][]) => { const b = book(...slots); follow(b, items); const again = JSON.stringify(b); follow(b, items); expect(JSON.stringify(b)).toBe(again); expect(progress(b, items).absent).toEqual([]); return b; };
  it('puts each placeholder where its card belongs', () => {
    const b = done(page(1), page(10), page(19), page(28)); expect(say(b, 4)).toEqual(ideal); expect(b.pages.length).toBe(114);
  });
  it('keeps room for a page left out, and sorts pages scanned out of turn', () => {
    expect(say(done(page(1), page(28)), 4)).toEqual(['1! 2! 3 4! 5 6 7! 8 9!', '10 11 12 13 14 15 16 17 18', '19 20 21 22 23 24 25 26 27', ideal[3]]);
    expect(say(done(page(28), page(10), page(19), page(1)), 4)).toEqual(ideal);
  });
  it('is not thrown off by a card not recognised, a wrong one, or paper placeholders', () => {
    const a = page(1); a[4] = { photo: 'p' }; expect(say(done(a, page(10)), 2)).toEqual(['1! 2! 3 4! x 6 7! 8 9!', ideal[1]]);
    const w = page(1); w[4] = card(150); const b = done(w, page(10)); expect(say(b, 2)).toEqual(['1! 2! 3 4! 150! 6 7! 8 9!', ideal[1]]);
    expect(b.pages.flatMap((p) => p.slots).filter((s) => s?.dex === 5).length).toBe(1);
    expect(say(done(page(1).map((s) => s ?? { missing: true }), page(10)), 2)).toEqual(ideal.slice(0, 2));
  });
  it('puts right what an earlier goal filled in the wrong places', () => {
    const b = book(page(10)); b.pages[0].slots = b.pages[0].slots.map((s, i) => s ?? { missing: true, auto: true, dex: i }); follow(b, items); expect(say(b, 2)).toEqual(['1 2 3 4 5 6 7 8 9', ideal[1]]);
  });
  it('copes with a generation that starts on a new page', () => {
    const gen1 = [...Array.from({ length: 7 }, (_, i) => (i % 2 ? null : card(145 + i))), null, null], gen2 = Array.from({ length: 9 }, (_, i) => (i % 2 ? null : card(152 + i)));
    const b = done(gen1, gen2), at = b.pages.findIndex((p) => p.slots[0]?.card === gen1[0]!.card);
    expect(b.pages.slice(at, at + 2).map((p) => p.slots.map((s) => (s?.card ? '!' : s?.dex ?? '.')).join(' '))).toEqual(['! 146 ! 148 ! 150 ! . .', '! 153 ! 155 ! 157 ! 159 !']);
  });
  it('leaves jumbled binders as they are', () => {
    const slots = [[7, 1, 12, 4, 2, 30, 9, 21, 13], [36, 10, 16, 33, 18, 25, 28, 20, 29]].map((p) => p.map(card)), b = book(...slots); expect(inPlace(b, items)).toBe(null);
    follow(b, items); expect(b.pages.slice(0, 2).map((p) => p.slots)).toEqual(slots);
  });
  it('knows "every pokemon in order" means one of each', () => {
    for (const t of ['every pokemon in order', 'All Pokémon', 'all the pokemon in pokedex order']) expect(ask(t).items.length).toBe(items.length);
    expect(ask('every pokemon card').items.length).toBe(0); expect(ask('every ghost pokemon').r.each).toBe('card');
  });
  it('never loses a card or moves it to another pocket, however messy the binder', () => {
    let seed = 7; const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const by = Array.from({ length: 200 }, (_, i) => card(i + 1)), few = items.slice(0, 180);
    let ordered = 0;
    for (let t = 0; t < 1500; t++) {
      const [rows, cols] = [[3, 3], [5, 5], [2, 2], [3, 4]][rnd(4)], size = rows * cols, full = rnd(10), mess = rnd(4) * 8;
      const pages = Array.from({ length: 1 + rnd(7) }, () => { const from = rnd(8) * size + (rnd(5) ? 0 : rnd(size)); return { slots: Array.from({ length: size }, (_, at) => {
        if (rnd(100) < mess) return [by[rnd(200)], { photo: 'x' }, { missing: true as const }, { missing: true as const, auto: true as const, dex: 1 + rnd(200) }][rnd(4)];
        return rnd(10) < full ? by[(from + at) % 200] : null; }) }; });
      // each one marked, to follow it
      pages.forEach((p, n) => { p.slots = p.slots.map((s: Slot | null, at) => (s && !s.missing ? { ...s, note: { text: `${n} ${at}` } } : s)); });
      const marks = (b: Binder) => b.pages.map((p) => p.slots.flatMap((s, at) => (s && !s.missing ? [`${s.card ?? 'x'} ${s.note!.text} @${at}`] : [])).join()).filter(Boolean).sort();
      const b: Binder = { id: 'b', name: 'b', rows, cols, pages }, was = marks(b);
      const unknown = pages.flatMap((p) => p.slots as (Slot | null)[]).filter((x) => x && !x.card && !x.auto).length, sorted = !!inPlace(b, few); if (sorted) ordered++;
      follow(b, few);
      expect(marks(b)).toEqual(was);
      expect(b.pages.every((p) => p.slots.length === size)).toBe(true);
      // which Pokémon an unknown card may be can look different once the pages are sorted
      expect(progress(b, few).absent.length).toBeLessThanOrEqual(unknown);
      if (!sorted) continue;
      const kept = b.pages.flatMap((p) => p.slots).flatMap((s) => (s?.auto ? [s.dex] : [])); expect(new Set(kept).size).toBe(kept.length);
    }
    expect(ordered).toBeGreaterThan(300); expect(ordered).toBeLessThan(1400);
  }, 60_000);
});
