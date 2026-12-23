import type { Fortification, PcSize, Terrain } from '../../../engine/types';
import { hash } from '../brush';
import { createKit, type Material, type Top } from './kit';
import { bayer, createStage, FIRE, FLAG, FOAM, H, INK, moods, PANE, SHORE, W, type Foreground, type Ramp } from './stage';

export interface Place { key: string; scenario: string; nation: number; size: PcSize; fort: Fortification; terrain: Terrain; harbor: boolean; color: string }

type Culture = 'woodmen' | 'northmen' | 'horse' | 'dunedain' | 'silvan' | 'gondor' | 'dwarf' | 'galadhrim' | 'noldor' | 'shadow' | 'umbar' | 'harad' | 'dunland' | 'rhudaur' | 'east' | 'isengard';
function cultureOf(nation: number, late: boolean): Culture {
  if (nation >= 11 && nation <= 20) return 'shadow';
  if (nation === 5) return late ? 'silvan' : 'dunedain';
  if (nation === 9) return late ? 'galadhrim' : 'silvan';
  if (nation === 22) return late ? 'east' : 'harad';
  if (nation === 24) return late ? 'isengard' : 'rhudaur';
  return (({ 1: 'woodmen', 2: 'northmen', 3: 'horse', 4: 'dunedain', 6: 'gondor', 7: 'gondor', 8: 'dwarf', 10: 'noldor', 21: 'umbar', 23: 'dunland', 25: 'east' }) as Record<number, Culture>)[nation] ?? 'dunedain';
}

/** Places with a composition of their own. Everything else is composed from culture, size, walls and terrain. */
const landmarks: Record<string, string> = {
  maethelburg: 'vale', buhrwidufiras: 'vale', esgaroth: 'laketown', edoras: 'edoras', hornburg: 'hornburg', aglarond: 'hornburg',
  tharbad: 'tharbad', osgiliath: 'osgiliath', minasanor: 'whitecity', minastirith: 'whitecity', minasithil: 'moontower', minasmorgul: 'moontower',
  dolamroth: 'dolamroth', havensofumbar: 'umbar', erebor: 'erebor', khazaddum: 'moria', azanulinbardum: 'moria', mtgundabad: 'gundabad', gundabad: 'gundabad', moria: 'moria',
  goblingate: 'gundabad', mtgram: 'gundabad', aradhrynd: 'halls', cerinamroth: 'lorien', carasgaladhon: 'lorien', imladris: 'rivendell', rivendell: 'rivendell',
  mithlond: 'havens', mithlondwest: 'havens', mithlondeast: 'havens', carndum: 'carndum', dolguldur: 'dolguldur', morannon: 'blackgate',
  baraddur: 'baraddur', baradungol: 'volcano', orthanc: 'orthanc', angrenost: 'orthanc', isengard: 'orthanc', amonsul: 'amonsul', annuminas: 'annuminas',
  fornosterain: 'fornost', camethbrin: 'camethbrin', kasshadoul: 'kasshadoul', sturlurtsakhand: 'khand', khand: 'khand',
};

export function settlement(place: Place, buildingsOnly = false) {
  const { key, nation, terrain } = place;
  const late = place.scenario === '2950';
  const culture = cultureOf(nation, late);
  const rank = ['camp', 'village', 'town', 'major_town', 'city'].indexOf(place.size);
  const fort = ['none', 'tower', 'fort', 'castle', 'keep', 'citadel'].indexOf(place.fort);
  const wild = key.startsWith('wilds'), own = wild ? 'wilds' : landmarks[key], open = terrain === 'sea' || terrain === 'coastalWaters';
  const h = hash(key);
  const elvish = culture === 'galadhrim' || culture === 'silvan' || culture === 'noldor';
  const frosty = culture === 'shadow' && (nation === 11 || nation === 16) || (culture === 'dwarf' && terrain === 'mountains');
  const mood = own === 'moontower' ? (key === 'minasmorgul' || nation === 11 ? moods.sorcery : moods.night)
    : own === 'dolguldur' || own === 'gundabad' && culture === 'shadow' ? moods.gloom
    : own === 'whitecity' ? moods.noon : own === 'edoras' ? { ...moods.fair, start: 70 }
    : own === 'dolamroth' || own === 'osgiliath' ? moods.noon
    : own === 'rivendell' || own === 'havens' || own === 'vale' || own === 'orthanc' ? moods.fair
    : own === 'lorien' ? { ...moods.fair, start: 66 }
    : frosty || own === 'carndum' ? moods.frost
    : culture === 'shadow' ? (nation === 15 ? moods.sorcery : nation === 12 ? moods.gloom : moods.shadow)
    : culture === 'harad' || culture === 'east' || culture === 'umbar' || terrain === 'desert' ? moods.desert
    : terrain === 'wasteland' ? moods.shadow : terrain === 'swamp' ? moods.gloom
    : [moods.fair, moods.noon, moods.dawn, moods.noon][h % 4]!;
  const inland: Foreground = wild ? open ? 'sea' : 'land' : own === 'baraddur' || own === 'volcano' || (nation === 18 && culture === 'shadow') ? 'lava'
    : own === 'blackgate' || own === 'amonsul' || own === 'edoras' || own === 'moria' || own === 'camethbrin' || own === 'carndum' || own === 'orthanc' ? 'land'
    : own === 'vale' || own === 'rivendell' || own === 'osgiliath' || own === 'tharbad' || own === 'halls' || own === 'erebor' || own === 'lorien' || own === 'moontower' || own === 'annuminas' ? 'river'
    : own === 'laketown' || own === 'havens' || own === 'dolamroth' || own === 'umbar' || own === 'kasshadoul' ? 'sea'
    : culture === 'harad' ? 'river' : culture === 'east' || culture === 'horse' || culture === 'shadow' || terrain === 'mountains' ? 'land' : h % 5 < 3 ? 'river' : 'land';
  const s = createStage(key, mood, place.color, place.harbor && inland !== 'river' && own !== 'orthanc' ? 'sea' : place.harbor && !own ? 'sea' : inland, buildingsOnly);
  const k = createKit(s), { R } = k, { put, rect, line, tone, oval, rnd, ramp, build, backdrop, plot, block, disc } = s;
  const wet = s.wet;

  const rock = ramp('#2a2433 #474050 #6b626e #948880 #c2b49a #ecdcb8');
  const ash = ramp('#120d17 #231a26 #3a2a34 #574048 #7a5a5a');
  const snow = ramp('#5a6f98 #8ba3c4 #bfd2e4 #e8f2f6 #ffffff');
  const sand = ramp('#8a4d38 #b8703f #db9a50 #f1c474 #fde6a4');
  const straw = ramp('#5c4a26 #857030 #ae9640 #d0ba58 #eddc88');
  const grass = ramp('#1c3526 #2c5130 #447037 #66913f #94b34d');
  const marble = ramp('#5a5668 #8b8792 #bdb6b4 #e6dcca #fffbe6');
  const slate = ramp('#16203a #243a60 #3a5c88 #5f88b0 #9cc0d6');
  const brick = ramp('#3c1a20 #6e2a26 #a04430 #cc6a3e #eb9a58');
  const iron = ramp('#0b0912 #191522 #2c2436 #443a4c #6e6070');
  const night = ramp('#0a0a16 #14162a #232744 #3a4166 #6d7aa4');
  const jade = ramp('#0d3438 #17595a #2b8478 #55b498 #a8e4bc');
  const adobe = ramp('#6e3a30 #9c5c3c #c78850 #e6b470 #fbe0a0');
  const teal = ramp('#0c3a50 #136a78 #24989a #66c8b4 #c4f0d0');
  const hide = ramp('#30201e #54382a #7c5838 #a67e4e #d0ac70');
  const felt = ramp('#6c5650 #a08468 #cfb68c #eedcb4 #fff8e0');
  const crimson = ramp('#3a0f1a #741c22 #ac3428 #dc6238 #f8a858');
  const cold = ramp('#1a2140 #2f3d66 #50689a #86a8cc #cfeaf4');
  const M = {
    woodmen: { wall: R.log, roof: R.thatch, trim: R.gold, tex: 'log' }, northmen: { wall: R.log, roof: slate, trim: R.gold, tex: 'log' },
    horse: { wall: R.log, roof: ramp('#5a3a1c #8f6424 #c4922e #e8bc48 #ffe48c'), trim: R.gold, tex: 'log' },
    dunedain: { wall: rock, roof: nation === 5 ? brick : slate, trim: R.gold, tex: 'stone' }, gondor: { wall: marble, roof: nation === 7 ? teal : slate, trim: R.gold, tex: 'stone' },
    silvan: { wall: R.log, roof: ramp('#17332a #28553a #3f7c48 #6ba350 #b0ca66'), trim: R.gold, tex: 'plaster' }, galadhrim: { wall: R.pale, roof: R.goldLeaf, trim: R.gold, tex: 'plaster' },
    noldor: { wall: marble, roof: jade, trim: R.gold, tex: 'plaster' }, dwarf: { wall: rock, roof: slate, trim: R.gold, tex: 'stone' },
    shadow: { wall: frosty ? night : iron, roof: frosty ? cold : ash, trim: crimson, tex: 'iron' }, umbar: { wall: adobe, roof: crimson, trim: R.gold, tex: 'stone' },
    harad: { wall: adobe, roof: teal, trim: R.gold, tex: 'plaster' }, dunland: { wall: rock, roof: hide, trim: R.path, tex: 'stone' },
    rhudaur: { wall: rock, roof: hide, trim: R.gold, tex: 'stone' }, east: { wall: felt, roof: crimson, trim: R.gold, tex: 'plaster' }, isengard: { wall: night, roof: iron, trim: R.steel, tex: 'stone' },
  } satisfies Record<Culture, Material>;
  const m: Material = M[culture];
  const kin = culture === 'shadow' || culture === 'isengard' ? 'orc' : culture === 'dwarf' ? 'dwarf' : elvish ? 'elf' : 'man';
  const soil = own === 'edoras' || culture === 'horse' ? straw : frosty ? snow : culture === 'shadow' || terrain === 'wasteland' ? ash
    : mood === moods.desert && terrain !== 'forest' ? sand : terrain === 'swamp' ? R.darkLeaf : grass;

  // ---- Backdrops. ----------------------------------------------------------------------------
  function ridge(r: Ramp, y: number, amp: number, d = 1, cap?: Ramp, period = 96) {
    const p = rnd(90);
    for (let x = 0; x < W; x++) {
      const a = (x + p) % period, near = Math.abs(a - period / 2), far = Math.abs(((x + p * 3) % (period * 0.65)) - period * 0.325);
      const top = Math.round(Math.min(y + near * (amp / 48), y + amp * 0.18 + far * (amp / 46)) + Math.sin(x * 0.9) * 1.2);
      for (let j = top; j < 98; j++) {
        const v = a < period / 2 ? 0.75 - (j - top) / 62 : 0.3 - (j - top) / 90;
        put(x, j, cap && j - top < amp * 0.36 + Math.sin(x * 0.7) * 3 - near * 0.12 ? tone(cap, a < period / 2 ? 0.95 : 0.35, x, j) : tone(r, v, x, j), d);
      }
    }
  }
  function treeline(r: Ramp, base: number, height: number, d: number, kind: 'pine' | 'round' | 'dead' = 'pine', white?: Ramp) {
    for (let x = -4; x < W + 4; x += kind === 'pine' ? 4 + d : 11) {
      const at = x + rnd(5), tall = height * 0.6 + rnd(height * 0.7);
      if (kind === 'pine') k.pine(at, base, tall, r, d, white);
      else if (kind === 'round') k.leaves(at, Math.round(base - tall * 0.55), 9 + rnd(6), Math.round(tall * 0.6), d, 0, r);
      else if (rnd(3)) k.deadTree(at, base, tall, d);
    }
  }
  const hazy = culture === 'shadow' ? ramp('#2c1c28 #452832 #6a3a3a') : [ramp('#5b4a78 #7b5f8a #a27c96'), ramp('#3f5478 #5f7894 #8fa6b4'), ramp('#4a5a6c #6c7f80 #98a590'), ramp('#6a4a64 #94687a #c49490')][h % 4]!;
  function ground(r = soil, crest = 7, wide = 95) {
    for (let x = 0; x < W; x++) {
      const top = Math.round(94 - crest * Math.exp(-(((x - 285) / wide) ** 2)) + Math.sin(x * 0.07) * 1.5);
      for (let y = top; y < s.floor; y++) put(x, y, tone(r, y === top ? 0.95 : 0.74 - (y - top) / (wet || s.foreground === 'lava' ? 62 : 120) + Math.sin(x * 0.09 + y * 0.6) * 0.09, x, y), 4);
      if (wet) for (let y = SHORE - 3 + Math.round(Math.sin(x * 0.13)); y < SHORE; y++) put(x, y, tone(R.path, 0.15 + (SHORE - y) * 0.13, x, y), 4);
    }
    for (let i = 0; i < (wet ? 420 : 760); i++) { const x = rnd(W), y = 97 + rnd(s.floor - 100); put(x, y, r.at + r.n - 1, 4); put(x + 1, y + 1, r.at, 4); }
  }
  function dunes() {
    const p = rnd(9);
    for (let j = 0; j < 3; j++) for (let x = 0; x < W; x++) {
      const a = x * (0.024 - j * 0.004) + p + j * 2, top = Math.round(74 + j * 9 - Math.abs(Math.sin(a)) * (15 - j * 3));
      for (let y = top; y < 100; y++) put(x, y, tone(sand, y === top ? 1 : (Math.cos(a) * Math.sin(a) > 0 ? 0.75 : 0.35) - (y - top) / 90 + j * 0.05, x, y), 1 + j);
    }
  }
  function sea(y = 74, d = 3, to = 98) {
    const wave = ramp('#1c5478 #2e7a98 #56a8b4 #a4dcd4');
    for (let j = y; j < to; j++) for (let x = 0; x < W; x++) put(x, j, tone(wave, 0.42 - (j - y) * 0.005 + (Math.sin(x * 0.11 + j * 2.3) + Math.sin(x * 0.043 - j * 1.7) > 1.5 ? 0.6 : 0), x, j), d);
    s.act(t => { for (let i = 0; i < 60; i++) block((i * 97 + Math.sin(t * 0.7 + i) * 9 + W) % W, y + 1 + ((i * 7) % 20), 3 + (i % 5), 1, FOAM + (i % 3 ? 0 : 1), d); });
  }
  function grove(kind: 'tree' | 'pine' | 'dead' | 'palm' | 'gold' | 'none', inner = false) {
    if (kind === 'none') return;
    const spots = [20, 58, 96, 134, 426, 464, 502, 540, ...(inner ? [168, 398] : [])];
    for (const x of spots) {
      const y = 103 + rnd(6), at = x + rnd(9) - 4;
      if (kind === 'tree') k.tree(at, y, 9 + rnd(6)); else if (kind === 'gold') k.tree(at, y, 11 + rnd(7), 5, R.goldLeaf, R.pale);
      else if (kind === 'pine') k.pine(at, y, 22 + rnd(16), R.darkLeaf, 5, frosty ? snow : undefined);
      else if (kind === 'dead') k.deadTree(at, y, 22 + rnd(14)); else k.palm(at, y, 17 + rnd(12));
    }
  }
  function country() {
    if (mood === moods.desert && terrain !== 'forest') { if (terrain === 'coast' || place.harbor) sea(78, 1); else ridge(ramp('#6d3f54 #a05a58 #d08460'), 58, 30, 1); dunes(); }
    else if (culture === 'shadow' || terrain === 'wasteland') { ridge(frosty ? cold : hazy, 30, 44, 1, frosty ? snow : undefined); ridge(frosty ? night : ash, 52, 30, 2, frosty ? snow : undefined, 62); if (nation === 12 || terrain === 'forest') treeline(R.darkLeaf, 97, 34, 3, 'dead'); }
    else {
      if (terrain === 'coast' || place.harbor) sea();
      if (terrain === 'mountains' || culture === 'dwarf') { ridge(ramp('#3c4468 #5d6a90 #8d9cb8'), 22, 50, 1, snow); ridge(ramp('#2d3048 #474d68 #6e758c'), 50, 30, 2, snow, 70); }
      else { ridge(hazy, 34 + (h % 13), 22 + (h % 5) * 5, terrain === 'coast' || place.harbor ? 0 : 1, undefined, 84 + (h % 7) * 11); if (terrain !== 'coast' && !place.harbor) treeline(ramp('#3f4468 #505a76 #677488'), 88, 24, 2); }
      if (terrain === 'forest' || elvish) treeline(culture === 'galadhrim' ? R.goldLeaf : ramp('#24384a #2f4d55 #42675d'), 97, 32, 3, culture === 'galadhrim' ? 'round' : 'pine');
      else if (terrain === 'hills' || culture === 'horse') for (const [x, w, u] of [[60, 120, 22], [210, 110, 17], [380, 130, 24], [530, 110, 19]] as const) k.mound(x, 99, w, u, soil, 3);
    }
  }
  const flora = own === 'dolguldur' || culture === 'shadow' || wild && (terrain === 'wasteland' || terrain === 'swamp') ? 'dead' : mood === moods.desert ? 'palm' : culture === 'galadhrim' ? 'gold' : frosty || terrain === 'mountains' ? 'pine' : 'tree';
  function setting(crest = 7) { backdrop(() => { country(); ground(soil, crest); grove(flora); }); }

  // ---- Shared town plan. ---------------------------------------------------------------------
  const top: Record<Culture, Top> = { woodmen: 'cone', northmen: 'cone', horse: 'cone', dunedain: 'cone', silvan: 'cone', gondor: fort > 3 ? 'crenel' : 'cone', dwarf: 'crenel', galadhrim: 'cone', noldor: 'onion', shadow: 'spike', umbar: 'onion', harad: 'onion', dunland: 'cone', rhudaur: 'crenel', east: 'onion', isengard: 'spike' };
  const round = culture === 'east' || culture === 'dunland';
  const wooden = culture === 'woodmen' || culture === 'northmen' || culture === 'horse' || culture === 'dunland';
  function dwelling(x: number, y: number, size: number, dir: 1 | -1) {
    // On a hex the houses huddle together and stand larger.
    if (s.small) { x = Math.round(280 + (x - 280) * (rank < 2 ? 0.5 : 0.72)); size = Math.round(size * (rank < 2 ? 1.35 : 1.25)); }
    if (round) k.ger(x, y, Math.round(size * 1.2), culture === 'east' && x % 3 === 0 ? { ...m, roof: felt } : m);
    else if (culture === 'harad') { k.keep(x, y, size + 3, size + 6, { ...m, tex: 'plaster' }); k.window(x - 4, y - size, 2, 4); k.arch(x + 3, y, 2, 6); s.lamp(x, y - 5, 18); }
    else if (culture === 'shadow') { k.tower(x, y, Math.max(4, size - 4), size + 9 + (x % 7), m, 'spike'); }
    else k.cottage(x, y, size, dir, m);
  }
  function market() {
    if (s.small) return;
    const cloths = [ramp('#6e1f22 #b83a2c #ec7a42'), ramp('#1c4058 #2f7c92 #7cc4c0'), ramp('#6a4a18 #c48a2c #f6d062')];
    for (const [i, x] of [232, 322].entries()) {
      rect(x, 109, 1, 9, R.log.at + 1, 8); rect(x + 16, 109, 1, 9, R.log.at + 1, 8); rect(x + 1, 114, 15, 4, R.log.at + 3, 8);
      for (let a = 0; a < 19; a++) rect(x - 1 + a, 106 + (a % 4 === 3 ? 0 : 1), 1, 4, a % 4 < 2 ? cloths[(i + h) % 3]!.at + 2 : felt.at + 3, 8);
      for (let a = 0; a < 6; a++) put(x + 2 + a * 2, 113, [FIRE + 2, R.leaf.at + 4, FIRE + 1][a % 3]!, 8);
    }
  }
  function heart(x: number, y: number) {
    // The building everyone looks up to, by culture and size.
    const g = Math.min(4, rank);
    if (culture === 'woodmen' || culture === 'horse') { k.house(x - 12, y, 15 + g * 3, 13 + g * 2, 23 + g * 5, 22 + g * 4, 1, m); k.arch(x - 12, y, 4, 13); k.window(x + 14, y - 11, 4, 5); s.lamp(x - 12, y - 6, 34); k.smoke(x + 10, y - 38 - g * 5, 0.9); }
    else if (culture === 'northmen') { for (let i = 0; i < 3; i++) k.house(x - 8, y - i * 13, 22 + g * 2 - i * 6, 13, 16, 20 - i * 6, 1, m, 6, 1.35); k.arch(x - 8, y, 4, 11); s.lamp(x - 8, y - 6, 32); k.smoke(x + 22, y - 34, 0.8); }
    else if (culture === 'east') { k.ger(x, y, 22 + g * 2, m); k.tower(x - 34, y, 4, 34 + g * 3, m, 'onion'); k.tower(x + 34, y, 4, 34 + g * 3, m, 'onion'); }
    else if (culture === 'dunland' || culture === 'rhudaur') { k.crag(x, y + 2, 52, 26, rock, 5, 2.4, grass); k.ger(x, y - 22, 17 + g, M.dunland); if (culture === 'rhudaur') k.tower(x + 28, y - 14, 7, 32, m, 'crenel'); k.torch(x - 24, y - 24); }
    else if (culture === 'harad') { k.keep(x, y, 26 + g * 2, 26, m); for (const d of [-1, 1]) k.tower(x + d * (24 + g * 2), y, 5, 42 + g * 3, m, 'onion'); k.tower(x, y - 24, 15, 9, m, 'onion'); k.arch(x, y, 6, 15); s.lamp(x, y - 8, 36); }
    else if (culture === 'umbar') { k.keep(x, y, 24 + g, 33, m); k.tower(x, y - 30, 11, 16 + g * 2, m, 'onion'); for (const d of [-1, 1]) k.tower(x + d * 27, y, 6, 46, m, 'onion'); k.arch(x, y, 5, 14); s.lamp(x, y - 8, 34); }
    else if (culture === 'noldor') { k.house(x - 6, y, 17 + g * 2, 20, 30 + g * 3, 18, 1, m, 6, 1.5); for (const [d, u] of [[-30, 50], [36, 62], [18, 74]] as const) k.tower(x + d, y, 5, u, m, 'onion', d === 18 ? 5 : 6); k.arch(x - 6, y, 5, 16); s.lamp(x - 6, y - 8, 36); }
    else if (culture === 'dwarf') { k.crag(x, y + 3, 82, 74, rock, 5, 1.7, terrain === 'mountains' ? snow : undefined); dwarfGate(x, y, 13 + g); }
    else if (culture === 'shadow') { const w = 9 + g; k.tower(x, y, w, 44 + g * 6 + fort * 3, m, 'spike'); for (const d of [-1, 1]) { k.tower(x + d * (w + 13), y, 6, 30 + g * 3 + (d > 0 ? 6 : 0), m, 'spike'); } k.arch(x, y, 5, 14); s.lamp(x, y - 8, 40); }
    else if (culture === 'isengard') { k.keep(x, y, 18, 44, m); k.tower(x, y - 40, 9, 20, m, 'spike'); k.arch(x, y, 5, 14); s.lamp(x, y - 8, 34); }
    else { k.keep(x, y, 18 + g * 2, 30 + g * 3, m); k.tower(x + 11, y - 26 - g * 3, 7, 18 + g * 3, m, top[culture]); k.tower(x - 22 - g * 2, y, 7, 40 + g * 4, m, 'cone'); k.arch(x, y, 5, 14); for (const d of [-12, 9]) k.window(x + d, y - 22, 3, 6); s.lamp(x, y - 8, 34); }
  }
  function dwarfGate(x: number, y: number, w: number) {
    if (s.small) { y -= 14; w = Math.round(w * 1.35); }
    // Two stone kings guard a door cut into the living rock.
    for (const d of [-1, 1]) {
      const at = x + d * (w + 11);
      rect(at - 6, y - 8, 13, 8, rock.at + 2, 6); rect(at - 6, y - 8, 13, 1, rock.at + 5, 6);
      for (let j = 0; j < 30; j++) { const half = j < 4 ? 3 : j < 10 ? 4 : 6; for (let i = -half; i <= half; i++) put(at + i, y - 38 + j, tone(rock, 0.95 - ((i + half) / (2 * half)) * 0.6 - (j === 10 ? 0.4 : 0), at + i, j), 6); }
      rect(at - 2, y - 33, 1, 1, INK, 6); rect(at + 2, y - 33, 1, 1, INK, 6); for (let j = 0; j < 10; j++) rect(at - 3 + j * 0.3, y - 30 + j, 7 - j * 0.6, 1, rock.at + 4, 6);
      rect(at - d * 7, y - 40, 2, 40, R.steel.at + 1, 6); rect(at - d * 7 - 3, y - 41, 8, 7, R.steel.at + 2, 6); rect(at - d * 7 - 3, y - 41, 8, 1, R.steel.at + 3, 6);
      k.torch(x + d * (w + 2), y - 14, 3, 32);
    }
    for (let i = 0; i < 3; i++) { rect(x - w - 3 + i * 2, y - w * 2 - 8 + i * 2, w * 2 + 7 - i * 4, 3, i % 2 ? rock.at + 1 : R.gold.at + 2, 6); }
    k.arch(x, y, w - 3, w * 2, 6); rect(x, y - w * 2 + 3, 1, w * 2 - 3, INK, 6);
    for (let j = 6; j < w * 2; j += 6) for (const d of [-1, 1]) line(x + d * 2, y - j, x + d * (w - 5), y - j - 3, R.gold.at + 1, 6);
    s.lamp(x, y - w, 46);
    if (!buildingsOnly) k.stairs(x, y, s.floor, rock, w - 2, 0.6);
  }
  function town() {
    setting(rank > 2 ? 9 : 6);
    const spots: [number, number, number, 1 | -1][] = [[232, 101, 8, -1], [328, 101, 8, 1], [206, 106, 9, -1], [354, 106, 9, 1], [180, 103, 8, -1], [380, 103, 8, 1], [248, 97, 7, -1], [312, 97, 7, 1], [152, 107, 9, -1], [410, 107, 9, 1]];
    build(() => {
      if (rank === 0) {
        if (culture === 'shadow' || culture === 'isengard' || culture === 'east' || culture === 'harad') for (const [x, r] of [[s.small ? 256 : 238, 13], [s.small ? 304 : 322, 12], [280, 17]] as const) k.tent(x, x === 280 ? 107 : 110, r, culture === 'shadow' ? crimson : culture === 'east' ? felt : hide);
        else { dwelling(244, 104, 9, -1); dwelling(318, 104, 9, 1); k.tent(281, 107, 13, elvish ? jade : hide); }
      } else if (culture === 'galadhrim' || culture === 'silvan') {
        k.oak(280, 1, 113, leaf, bark, m, 58);
        if (rank > 1) k.oak(202, 1, 113, leaf, bark, m, 72); if (rank > 1) k.oak(358, -1, 113, leaf, bark, m, 72);
        for (const [x, y, z, d] of spots.slice(0, rank)) k.cottage(x, y + 5, z, d, m);
        if (rank > 1) for (const d of [-1, 1]) for (let i = 0; i < 48; i++) { const y = 62 + (i / 48) * 12 + Math.sin((i / 48) * 3.14) * 8; put(280 + d * (18 + i), y, m.wall.at + 3, 8); put(280 + d * (18 + i), y + 1, m.wall.at, 8); if (i % 4 === 0) line(280 + d * (18 + i), y - 5, 280 + d * (18 + i), y, m.trim.at + 2, 8); }
      } else {
        const big = rank > 1 || fort > 1;
        if (culture === 'dwarf') heart(280, 104);
        for (const [x, y, z, d] of spots.slice(big ? 0 : 2, big ? rank * 2 + 2 : 6)) if (culture !== 'dwarf' || Math.abs(x - 280) > 60) dwelling(x, y, z, d);
        if (big && culture !== 'dwarf') heart(280, 103); else if (!big) dwelling(278, 105, 12, 1);
        if (rank > 2) market();
      }
      if (fort) walls();
      if (s.foreground === 'land' && culture !== 'dwarf') backdrop(() => k.road(279, fort > 1 ? 114 : 107, H, soil === snow ? rock : R.path, 8));
      if (wet) k.jetty(place.harbor || s.foreground === 'sea' ? 300 : 279, place.harbor ? 9 : 5);
    });
    if (culture !== 'shadow' && culture !== 'dwarf' && !round) for (const x of [226, 338]) k.smoke(x, 80, 0.5);
    if (rank > 1 && !elvish) k.banner(culture === 'shadow' ? 252 : 300, 20 + (4 - rank) * 6, 40, 0.9);
    if (rank === 0) k.campfire(300, 117, kin); else if (rank < 3 && !wet) k.campfire(338, 128, kin);
    life();
  }
  const leaf = culture === 'galadhrim' ? R.goldLeaf : R.leaf, bark = culture === 'galadhrim' ? R.pale : R.bark;
  function walls() {
    const reach = 74 + rank * 9, y = 115, tall = 9 + fort * 2;
    if (elvish && culture !== 'noldor') { for (const d of [-1, 1]) k.palisade(280 + d * 16, 280 + d * reach, y, 9, 8, bark); return; }
    if (wooden && fort < 4) { for (const d of [-1, 1]) { k.palisade(280 + d * 16, 280 + d * reach, y, 10 + fort); rect(280 + d * 15 - 2, y - 22, 5, 23, INK, 8); rect(280 + d * 15 - 1, y - 21, 3, 21, R.log.at + 3, 8); k.torch(280 + d * 15, y - 23); if (fort > 1) { k.keep(280 + d * reach, y, 8, 20, { ...m, wall: R.log, tex: 'log' }); k.house(280 + d * reach, y - 18, 9, 5, 11, 4, 1, { ...m, wall: R.log, tex: 'log' }, 8); } } return; }
    if (culture === 'dwarf') return;
    if (fort === 1) { k.tower(280 + reach - 10, 113, 8, 42, m, top[culture], 7); k.torch(280 + reach - 24, 108); return; }
    const spikes = culture === 'shadow' || culture === 'isengard';
    for (const d of [-1, 1]) {
      k.wall(280 + d * 14, 280 + d * reach, y, tall, m, 8, 0.02, spikes);
      k.tower(280 + d * reach, y + 1, 8, tall + 17 + fort * 2, m, top[culture], 8);
      if (fort > 2) k.tower(280 + d * (reach / 2 + 8), y + 1, 7, tall + 13 + fort * 2, m, fort > 3 ? 'crenel' : top[culture], 8);
      k.torch(280 + d * 19, y - tall - 6, 3, 28);
    }
    k.gate(280, y + 1, 14, tall + 8, m); k.hanging(268, y - tall - 5, 5, 11); k.hanging(288, y - tall - 5, 5, 11);
  }
  function life() {
    const coats = [FLAG + 1, R.cloth.at + 1, R.path.at + 1, FLAG];
    if (wet) k.walkers(2 + rank, 122, 170, 390, kin, coats, culture === 'shadow'); else k.walkers(3 + rank, 124, 164, 396, kin, coats, fort > 2);
    if (!wet && s.foreground === 'land') k.walkers(3, 143, 120, 440, kin === 'man' || kin === 'orc' ? (kin === 'man' ? 'guard' : 'orc') : kin, [FLAG + 1], true, 0.8);
    if (culture === 'horse') k.riders(5, 146);
    if (culture === 'harad' || culture === 'umbar' || culture === 'east') k.dust(sand, 26);
    if (culture === 'shadow') { if (frosty) k.snowfall(); else k.embers(); if (rank > 2 || fort > 2) k.flyer(26, 1, nation === 12 ? R.scale : iron, nation === 12); }
    else if (frosty) k.snowfall(120);
    else if (culture === 'galadhrim') k.petals(34, R.goldLeaf.at + 4);
    else if (elvish) { k.petals(16, R.leaf.at + 5); k.fireflies(36, 70); }
    else if (terrain === 'forest' || terrain === 'swamp') k.fireflies();
    if (place.harbor || s.foreground === 'sea') { const kind = elvish ? 'swan' : culture === 'umbar' || culture === 'shadow' ? 'corsair' : culture === 'northmen' ? 'longship' : 'cog'; k.ship(222, 143, kind); if (rank > 1) k.ship(356, 151, kind === 'swan' ? 'swan' : 'boat', 2); if (rank > 2) k.ship(96, 147, kind, 4); }
    else if (s.foreground === 'river') { k.trout(236); if (mood !== moods.desert) k.reeds(); if (h % 2) k.ship(350, 146, 'boat', 1); }
  }

  // ---- Landmarks. ----------------------------------------------------------------------------
  const scenes: Record<string, () => void> = {
    vale() {
      backdrop(() => { ridge(ramp('#5b4a78 #7b5f8a #a27c96'), 36, 30); treeline(ramp('#3f4468 #505a76 #677488'), 88, 28, 2); treeline(ramp('#24384a #2f4d55 #42675d'), 97, 38, 3); ground(grass); grove('tree'); });
      build(() => {
        k.house(226, 104, 11, 12, 17, 15, -1, M.woodmen); k.window(224, 95, 4, 5); k.house(334, 104, 11, 12, 17, 14, 1, M.woodmen); k.window(332, 95, 4, 5);
        k.house(267, 105, 25, 20, 41, 36, 1, M.woodmen);
        for (const [x, y] of [[251, 89], [278, 89], [298, 90], [311, 90]] as const) k.window(x, y, 5, 6);
        rect(260, 86, 15, 20, INK, 6); rect(262, 88, 11, 18, PANE, 6); rect(264, 91, 7, 15, PANE + 1, 6); line(267, 88, 267, 105, R.log.at + 1, 6);
        const paw = R.thatch.at + 5;
        for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) if (i * i + j * j < 31) put(267 + i, 73 + j, i * i + j * j > 19 ? paw : FLAG, 6);
        rect(265, 74, 5, 3, paw, 6); for (const [x, y] of [[264, 72], [266, 70], [268, 70], [270, 72]] as const) rect(x, y, 1, 2, paw, 6);
        for (const [x, y] of [[267, 44], [226, 74], [334, 74]] as const) for (const d of [-1, 1]) line(x, y + 2, x + d * 5, y - 5, R.log.at + 4, 6, 2);
        k.oak(183, 1); k.oak(382, -1); k.palisade(190, 262, 111, 13); k.palisade(294, 368, 111, 13);
        for (const x of [262, 293]) { rect(x - 2, 90, 5, 23, INK, 8); rect(x - 1, 91, 3, 21, R.log.at + 3, 8); k.torch(x, 89); }
        backdrop(() => k.road(278, 105, SHORE, R.path));
      });
      s.lamp(267, 98, 40); s.lamp(226, 98, 20); s.lamp(334, 98, 20); s.lamp(306, 94, 24);
      k.smoke(290, 41, 1); k.smoke(213, 73, 0.6); k.smoke(345, 73, 0.6); k.banner(267, 21); k.woodcutter(227, 121); k.campfire(323, 119); k.bear(124); k.petals(16, R.leaf.at + 5); k.fireflies(); k.trout(244); k.reeds();
      s.act(t => { for (const x of [188, 377]) { const at = x + Math.round(Math.sin(t * 0.5 + x) * 2) + (x < 280 ? 14 : -14); k.folk(at, 66, x < 280 ? 1 : -1, R.cloth.at + 1); } });
    },
    laketown() {
      backdrop(() => { ridge(ramp('#3c4468 #5d6a90 #8d9cb8'), 14, 62, 1, snow, 280); treeline(ramp('#3f4468 #505a76 #677488'), 84, 18, 2); sea(82, 3, SHORE); for (let x = 0; x < W; x++) if (x < 120 || x > 440) for (let y = 96 + Math.round(Math.sin(x * 0.1) * 2 + Math.min(x, W - x) * 0.25); y < SHORE; y++) put(x, y, tone(grass, 0.7 - (y - 96) / 50, x, y), 4); });
      build(() => {
        for (const [a, b, y] of [[196, 364, 104], [180, 380, 118]] as const) { for (let x = a; x < b; x += 9) { rect(x, y, 3, 14, R.log.at, 5); rect(x, y, 1, 14, R.log.at + 2, 5); } rect(a - 3, y - 1, b - a + 8, 4, R.log.at + 1, 6); rect(a - 3, y - 1, b - a + 8, 1, R.log.at + 5, 6); }
        for (const [x, d] of [[210, -1], [238, -1], [330, 1], [354, 1]] as const) k.cottage(x, 103, 9, d, { ...M.northmen, roof: x % 4 ? brick : slate });
        heart(284, 103);
        for (const [x, d] of [[200, -1], [228, -1], [336, 1], [364, 1]] as const) k.cottage(x, 117, 10, d, { ...M.northmen, roof: x % 8 ? slate : brick });
        for (const x of [252, 308]) k.torch(x, 104); rect(180, 78, 3, 40, R.log.at + 2, 7); line(181, 78, 200, 72, R.log.at + 4, 7, 2); line(199, 73, 199, 90, INK, 7); rect(196, 90, 7, 5, R.path.at + 2, 7);
        k.jetty(290, 7, 119, 22);
      });
      k.banner(300, 14, 26); k.walkers(4, 116, 246, 322, 'man', [FLAG + 1, R.cloth.at + 1]); k.smoke(222, 72); k.smoke(346, 72); k.ship(222, 146, 'longship'); k.ship(352, 150, 'boat', 2); k.ship(90, 146, 'longship', 4); k.trout(262);
    },
    edoras() {
      backdrop(() => { ridge(ramp('#3c4468 #6a78a0 #a8b4cc'), 12, 56, 1, snow, 110); ridge(ramp('#3a4468 #5a6880 #869298'), 52, 30, 2, snow, 70); for (const [x, w, u] of [[40, 130, 20], [500, 150, 24]] as const) k.mound(x, 100, w, u, straw, 3); ground(straw, 3); });
      build(() => {
        backdrop(() => k.mound(280, 122, 130, 56, straw, 5)); if (buildingsOnly) k.mound(280, 118, 96, 48, straw, 5);
        for (const [x, y, d] of [[196, 105, -1], [222, 95, -1], [340, 95, 1], [366, 105, 1], [242, 86, -1], [322, 86, 1]] as const) k.cottage(x, y + 6, 9, d, M.horse);
        const w = 26; k.wall(236, 332, 74, 5, { ...M.dunedain, wall: rock }, 6);
        k.house(268, 70, w, 16, 36, 40, 1, { ...M.horse, roof: ramp('#7a4a18 #b87c22 #ecb434 #ffd85c #fff6b0') });
        for (let x = 250; x < 288; x += 7) { rect(x, 56, 3, 15, R.gold.at + 2, 7); rect(x, 56, 1, 15, R.gold.at + 3, 7); } k.arch(268, 70, 4, 13);
        for (const x of [300, 314]) k.window(x, 60, 4, 5); for (const d of [-1, 1]) { line(268, 19, 268 + d * 8, 10, R.gold.at + 3, 6, 2); }
        backdrop(() => k.stairs(268, 74, 118, R.path, 6, 0.28)); k.palisade(166, 258, 122, 13); k.palisade(282, 396, 122, 13); for (const x of [256, 282]) { rect(x - 2, 98, 5, 25, INK, 8); rect(x - 1, 99, 3, 23, R.log.at + 4, 8); k.torch(x, 97); }
        backdrop(() => k.road(269, 120, H, R.path, 9));
      });
      s.lamp(268, 62, 44); k.smoke(290, 18, 1); k.banner(238, 40, 32); k.banner(322, 40, 32); k.riders(6, 147); k.walkers(4, 128, 180, 380, 'guard', [FLAG + 1], true); k.petals(14, straw.at + 4, 30);
      s.front(t => { for (let i = 0; i < 90; i++) { const x = (i * 43) % W, tall = 6 + (i % 6); for (let j = 0; j < tall; j++) plot(x + Math.sin(t * 2 - x * 0.03) * (j / tall) ** 2 * 4, H - 1 - j, straw.at + (j > tall - 3 ? 4 : 1 + (i % 2))); } });
    },
    hornburg() {
      backdrop(() => { ridge(ramp('#3c4468 #6a78a0 #a8b4cc'), 6, 60, 1, snow, 120); for (const [x, w, u] of [[130, 130, 110], [440, 140, 118]] as const) k.crag(x, 118, w, u, rock, 3, 1.8); ground(grass, 3); });
      build(() => {
        k.crag(312, 112, 58, 40, rock, 5, 3); k.keep(314, 76, 20, 28, M.dunedain); k.tower(326, 60, 10, 40, M.dunedain, 'crenel'); k.tower(292, 80, 8, 30, M.dunedain, 'crenel'); k.arch(312, 76, 4, 11);
        k.wall(170, 262, 116, 24, M.dunedain); k.tower(262, 117, 9, 36, M.dunedain, 'crenel', 8); k.wall(270, 372, 117, 17, M.dunedain); k.gate(300, 118, 12, 25, M.dunedain); k.arch(206, 116, 4, 7, 8, false); for (const x of [190, 236, 340, 366]) k.torch(x, 94);
        k.arch(218, 92, 7, 19, 5); s.lamp(218, 84, 36); backdrop(() => k.road(298, 118, H, R.path, 8));
      });
      k.banner(326, 0, 20, 0.8); k.walkers(3, 91, 176, 252, 'guard', [FLAG + 1], true); k.riders(4, 147); k.walkers(4, 128, 180, 390, 'guard', [FLAG + 1], true); if (wet) k.trout(230);
    },
    tharbad() {
      setting(2);
      build(() => { for (const [x, y, z, d] of [[186, 104, 10, -1], [214, 100, 9, -1], [348, 100, 9, 1], [376, 104, 10, 1], [162, 108, 9, -1], [402, 108, 9, 1]] as const) k.cottage(x, y, z, d, { ...M.dunedain, roof: brick }); for (const d of [-1, 1]) { k.tower(280 + d * 52, 118, 10, 62, M.dunedain, 'cone', 8); k.wall(280 + d * 62, 280 + d * 118, 118, 12, M.dunedain); k.torch(280 + d * 66, 100); } k.bridge(228, 332, 100, rock, 3, 7); });
      k.banner(228, 6, 26); k.banner(332, 6, 26); k.walkers(4, 98, 240, 322, 'guard', [FLAG + 1, R.cloth.at + 1]); k.ship(280, 148, 'cog'); k.ship(120, 146, 'boat', 2); k.reeds();
    },
    osgiliath() {
      backdrop(() => { ridge(ramp('#3c4468 #6a78a0 #a8b4cc'), 20, 48, 1, snow); treeline(ramp('#3f4468 #505a76 #677488'), 90, 18, 2); ground(grass, 3); });
      const worn = { ...M.gondor, wall: late ? rock : marble };
      build(() => {
        for (const [x, w, u, t] of [[182, 9, 44, 'crenel'], [206, 11, 34, 'dome'], [350, 11, 38, 'dome'], [376, 9, 52, late ? 'none' : 'cone'], [160, 8, 28, 'none'], [402, 8, 32, 'crenel']] as const) k.tower(x, 110, w, u, worn, t);
        for (const d of [-1, 1]) { k.keep(280 + d * 50, 116, 12, 34, worn, 7); k.torch(280 + d * 66, 104); }
        k.bridge(214, 346, 96, worn.wall, 4, 7); k.keep(280, 98, 20, 26, worn, 6); k.tower(280, 74, 17, 12, { ...worn, roof: slate }, 'dome', 6); k.arch(280, 98, 6, 17); for (const d of [-13, 10]) k.window(280 + d, 80, 3, 7);
        if (late) for (let i = 0; i < 60; i++) rect(150 + rnd(260), 110 + rnd(10), 3 + rnd(4), 2, rock.at + 2 + rnd(3), 8);
      });
      s.lamp(280, 88, 44); k.banner(280, 18, 32); k.walkers(5, 95, 226, 334, 'guard', [FLAG + 1], true); k.ship(196, 147, 'cog'); k.ship(364, 151, 'boat', 2); k.trout(300);
    },
    whitecity() {
      backdrop(() => { ridge(ramp('#4a5478 #7a88ac #b4c0d4'), 4, 66, 1, snow, 130); k.crag(330, 120, 150, 118, rock, 2, 1.5, snow); ground(place.harbor || terrain === 'coast' ? grass : grass, 2); });
      build(() => {
        // Seven levels climb the hill of guard, split by the great prow of stone.
        for (let i = 0; i < 7; i++) {
          const y = 121 - i * 13.5, half = 112 - i * 14.5, tall = 14;
          for (let x = -half; x <= half; x++) {
            const arc = Math.round(Math.sqrt(1 - (x / (half + 2)) ** 2) * 7) - 7, u = (x + half) / (2 * half), pier = ((x + 420) % 21) < 3;
            for (let j = 0; j < tall; j++) put(280 + x, y - tall + j + arc, j === 0 ? marble.at + 4 : j === 1 ? marble.at + 1 : tone(marble, 0.78 - u * 0.55 + (pier ? 0.2 : 0) - (j / tall) * 0.32 - (((x + 420) % 21) === 3 ? 0.3 : 0), 280 + x, y + j), 6);
            if (((x + 400) % 6) < 3) rect(280 + x, y - tall - 3 + arc, 1, 3, marble.at + (u < 0.6 ? 4 : 2), 6);
            if (((x + 420) % 21) === 11 && Math.abs(x) < half - 6 && Math.abs(x) > 12) { rect(279 + x, y - tall + 5 + arc, 3, 5, INK, 6); rect(280 + x, y - tall + 6 + arc, 1, 4, PANE + 1, 6); }
          }
          for (let q = 0; q < 9 - i; q++) { const x = 280 + (q - (8 - i) / 2) * (half / (5 - i * 0.35)), low = y - tall - 1; if (Math.abs(x - 280) < 9 || Math.abs(x - 280) > half - 5) continue; const b = 5 + ((q * 5 + i * 3) % 6); rect(x - 4, low - b, 8, b + 1, marble.at + (q % 2 ? 3 : 2), 5); rect(x + 1, low - b, 3, b + 1, marble.at + 1, 5); for (let j = 0; j < 4; j++) rect(x - 4 + j, low - b - j, 8 - j * 2, 1, slate.at + 3 - (j & 1), 5); k.window(x - 2, low - b + 2, 2, 2, 5); }
          if (i % 2 === 0) s.lamp(280 + (i % 4 ? 40 : -40), y - 6, 34);
        }
        for (let j = 0; j < 92; j++) { const half = 4 + j * 0.045; for (let i = -half; i <= half; i++) put(280 + i, 29 + j, i < -half + 1 || i > half - 1 ? marble.at : tone(marble, i < 0 ? 0.95 : 0.3, i, j), 7); }
        k.tower(280, 29, 5, 22, { ...M.gondor, wall: ramp('#8b8792 #cfc8c4 #fffbe6 #ffffff') }, 'cone', 7);
        k.gate(280, 123, 13, 22, { ...M.gondor, wall: rock }); for (const d of [-1, 1]) { k.tower(280 + d * 112, 123, 8, 28, M.gondor, 'cone', 8); k.torch(280 + d * 18, 98); }
        if (s.foreground === 'land') backdrop(() => k.road(280, 122, H, R.path, 9));
      });
      k.banner(280, -8, 14, 0.8); k.walkers(4, 124, 170, 390, 'guard', [FLAG], true); if (wet) { k.ship(214, 148, 'cog'); k.ship(360, 150, 'boat', 2); } else { k.riders(5, 147); }
      s.act(t => { for (let i = 0; i < 9; i++) { const a = t * 0.35 + i * 0.7, x = 280 + Math.cos(a) * (60 + i * 7), y = 30 + Math.sin(a * 1.3) * 12 + i * 2; plot(x, y, marble.at + 4); plot(x + 1, y - 1 + Math.round(Math.sin(t * 8 + i)), marble.at + 3); plot(x - 1, y - 1 + Math.round(Math.sin(t * 8 + i)), marble.at + 3); } });
    },
    moontower() {
      const evil = mood === moods.sorcery;
      backdrop(() => { for (const [x, w, u] of [[150, 110, 116], [420, 120, 122], [280, 120, 74]] as const) k.crag(x, 112, w, u, evil ? night : rock, x === 280 ? 1 : 3, 1.3); if (!evil) treeline(ramp('#24384a #2f4d55 #42675d'), 98, 20, 3); ground(evil ? R.darkLeaf : grass, 5); });
      const pale = { ...M.gondor, wall: evil ? ramp('#142a34 #28505a #4c8482 #8cc4ac #dcffe0') : ramp('#444a70 #7680a8 #aeb8d4 #dce4f0 #ffffff'), roof: evil ? night : slate };
      build(() => {
        k.crag(280, 112, 84, 30, evil ? night : rock, 5, 3);
        for (const [x, u] of [[232, 34], [328, 38], [250, 48], [312, 50]] as const) k.tower(x, 96, 7, u, pale, evil ? 'spike' : 'cone'); k.keep(280, 98, 24, 34, pale); k.tower(280, 68, 11, 40, pale, 'none', 7);
        for (let i = 0; i < 7; i++) { const x = 268 + i * 4; for (let j = 0; j < 9 - Math.abs(i - 3); j++) rect(x, 26 - j, j > 5 ? 1 : 2, 1, pale.wall.at + 4 - (i > 3 ? 1 : 0), 7); }
        for (const d of [-1, 1]) { k.wall(280 + d * 13, 280 + d * 82, 116, 15, pale, 8, 0.05, evil); k.tower(280 + d * 82, 114, 8, 34, pale, evil ? 'spike' : 'crenel', 8); } k.gate(280, 117, 13, 25, pale);
        k.bridge(258, 302, 114, pale.wall, 1, 8);
      });
      s.lamp(280, 40, 40); s.lamp(280, 80, 40); s.lamp(232, 80, 22); s.lamp(328, 80, 22);
      // Its lamp turns slowly, first one way and then another.
      s.act((t, dark) => { const a = Math.sin(t * 0.35), glow = evil ? FIRE + 6 : FIRE + 4; for (let i = 14; i < 210; i++) { const x = 280 + i * (a < 0 ? -1 : 1), y = 22 + i * 0.16 * Math.cos(t * 0.35), half = 1 + i * 0.06; for (let j = -half; j <= half; j++) if (bayer(Math.round(x), Math.round(y + j)) < (5 - i * 0.02) * (0.4 + dark)) plot(x, y + j, glow, 3); } disc(280, 23, 5 + Math.sin(t * 3) * 0.5, 4, glow, 9); disc(280, 23, 2.5, 2, FIRE + 5, 9); });
      if (evil) { k.flyer(34, 0.95, iron); k.walkers(4, 122, 176, 386, 'orc', [FLAG + 1], true); s.front(t => { for (let i = 0; i < 34; i++) { const f = (t * 0.08 + i * 0.37) % 1; disc(150 + ((i * 71) % 260) + Math.sin(f * 6 + i) * 10, 124 - f * 40, 2 + f * 3, 1 + f * 2, FIRE + 6, 9, 4 - f * 4); } }); } else { k.walkers(4, 122, 180, 380, 'guard', [FLAG + 1], true); k.fireflies(); k.banner(236, 26, 34); }
    },
    dolamroth() {
      backdrop(() => { ridge(ramp('#5b6a98 #8a9cc0 #bccce0'), 46, 24, 0, undefined, 130); sea(70, 3, SHORE); });
      const coast = { ...M.gondor, roof: slate };
      build(() => {
        k.crag(286, 125, 116, 62, rock, 5, 2.2, grass);
        for (const [x, y, z, d] of [[212, 104, 8, -1], [232, 94, 8, -1], [348, 98, 8, 1], [368, 108, 8, 1], [330, 88, 8, 1]] as const) k.cottage(x, y, z, d, coast);
        k.keep(284, 72, 22, 26, coast); k.tower(260, 74, 8, 42, coast, 'cone'); k.tower(308, 74, 8, 46, coast, 'cone'); k.tower(284, 48, 9, 24, coast, 'cone', 7); k.arch(284, 72, 5, 13); for (const d of [-13, 11]) k.window(284 + d, 56, 3, 6); k.wall(226, 346, 88, 9, coast, 7, 0.1);
        for (const d of [-1, 1]) k.tower(286 + d * 62, 96, 7, 26, coast, 'crenel', 7); backdrop(() => k.stairs(284, 88, 118, marble, 4, 0.22)); k.jetty(286, 9, 118, 24);
        k.tower(172, 124, 7, 44, coast, 'none', 7); rect(168, 73, 9, 6, PANE + 1, 7);
      });
      s.lamp(172, 78, 40); s.lamp(284, 62, 40); k.banner(284, 0, 14, 1); k.ship(224, 146, 'swan'); k.ship(362, 150, 'swan', 2); k.ship(90, 145, 'cog', 4);
      s.act((t, dark) => { if (dark > 0.3) for (let i = 4; i < 150; i++) { const a = t * 0.5, x = 172 + i * Math.cos(a), y = 76 + i * 0.1; if (bayer(Math.round(x), Math.round(y)) < 7) for (let j = -i * 0.05; j <= i * 0.05; j++) plot(x, y + j, FIRE + 4, 3); } for (let i = 0; i < 8; i++) { const x = 200 + ((i * 41 + t * 9) % 190), y = 34 + Math.sin(t + i) * 9 + i * 3, w = Math.round(Math.sin(t * 6 + i)); plot(x, y, marble.at + 4); for (const d of [-1, 1]) block(x + d, y - w, 1, 1, marble.at + 4); } });
    },
    umbar() {
      backdrop(() => { ridge(ramp('#6d3f54 #a05a58 #d08460'), 44, 32, 1); sea(78, 2); ground(sand, 6); grove('palm'); });
      build(() => {
        k.crag(280, 118, 110, 36, adobe, 5, 2.6); for (const [x, y, z] of [[200, 106, 8], [224, 100, 8], [338, 100, 8], [362, 106, 8], [178, 112, 8], [384, 112, 8]] as const) { k.keep(x, y, z, 14, M.umbar); k.window(x - 3, y - 9, 2, 4); s.lamp(x, y - 6, 16); }
        k.keep(280, 94, 30, 32, M.umbar); k.tower(280, 64, 16, 14, M.umbar, 'onion'); for (const d of [-1, 1]) { k.tower(280 + d * 32, 95, 7, 52, M.umbar, 'onion'); k.tower(280 + d * 96, 122, 9, 40, M.umbar, 'onion', 8); k.wall(280 + d * 16, 280 + d * 90, 121, 14, M.umbar); k.torch(280 + d * 22, 102); }
        k.arch(280, 94, 6, 17); k.gate(280, 122, 14, 24, M.umbar); k.jetty(280, 10);
        rect(232, 82, 2, 14, INK, 7);
      });
      s.lamp(280, 76, 40); k.banner(280, 10, 26); k.ship(214, 145, 'corsair'); k.ship(354, 150, 'corsair', 2); k.ship(92, 146, 'corsair', 4); k.ship(470, 146, 'corsair', 5); k.walkers(4, 122, 190, 370, 'guard', [FLAG + 1], true);
    },
    erebor() {
      backdrop(() => { treeline(ramp('#3f4468 #505a76 #677488'), 90, 16, 2); ground(straw, 3); });
      build(() => { k.crag(280, 112, 190, 112, rock, 3, 1.15, snow); for (const [x, w, u] of [[196, 60, 62], [366, 64, 66]] as const) k.crag(x, 114, w, u, rock, 4, 1.3); dwarfGate(280, 114, 17); });
      k.banner(236, 48, 30); k.banner(322, 48, 30); k.waterfall(276, 118, 8, 9, 8); k.walkers(5, 121, 176, 388, 'dwarf', [FLAG + 1, brick.at + 2], true); k.flyer(22, 1.25, R.scale, true, 0.035); k.smoke(240, 60, 0.6); k.reeds(straw);
    },
    moria() {
      backdrop(() => { ridge(ramp('#3c4468 #5d6a90 #8d9cb8'), 8, 60, 1, snow, 120); ground(frosty ? snow : grass, 2); grove('pine'); });
      build(() => { for (const [x, w, u] of [[214, 76, 100], [350, 80, 106], [280, 90, 84]] as const) k.crag(x, 114, w, u, rock, 4, 1.35, snow); dwarfGate(280, 114, 18); for (const d of [-1, 1]) for (let i = 0; i < 3; i++) { k.arch(280 + d * (52 + i * 17), 92 - i * 9, 3, 9, 6); s.lamp(280 + d * (52 + i * 17), 88 - i * 9, 20); } if (key === 'azanulinbardum') for (const d of [-1, 1]) k.tower(280 + d * 78, 115, 8, 36, M.dwarf, 'crenel'); });
      k.banner(238, 40, 30); k.banner(320, 40, 30); k.walkers(6, 126, 150, 410, 'dwarf', [FLAG + 1, brick.at + 2], true); k.walkers(3, 145, 130, 430, 'dwarf', [FLAG + 1], true); k.snowfall(120);
      s.front(t => { const x = 120 + ((t * 14) % 360), y = 138; block(x, y - 7, 15, 6, INK); block(x + 1, y - 6, 13, 4, R.log.at + 3); for (let i = 0; i < 6; i++) disc(x + 3 + i * 2, y - 8 - (i % 2), 1.6, 1.6, i % 3 ? R.gold.at + 3 : FIRE + 6); for (const d of [3, 11]) { disc(x + d, y - 1, 2.6, 2.6, INK); plot(x + d + Math.cos(t * 6) * 1.6, y - 1 + Math.sin(t * 6) * 1.6, R.steel.at + 3); } k.folk(x + 22, y, 1, FLAG + 1, 'dwarf', t); });
    },
    gundabad() {
      const evil = culture === 'shadow';
      backdrop(() => { ridge(ramp('#1c2436 #34425a #5a6c84'), 16, 54, 1, snow, 104); ground(evil ? ash : grass, 3); grove(evil ? 'dead' : 'pine'); });
      build(() => {
        for (const [x, w, u] of [[212, 80, 92], [352, 78, 104], [280, 72, 116]] as const) k.crag(x, 114, w, u, evil ? night : rock, 4, 1.05, snow);
        // A fanged mouth in the mountain.
        const up = s.small ? 22 : 0;
        for (let j = 0; j < 36; j++) { const half = Math.round(24 * Math.sqrt(1 - (1 - j / 36) ** 2)); for (let i = -half; i <= half; i++) put(280 + i, 80 - up + j, Math.abs(i) > half - 2 ? INK : tone(ramp('#2a0c10 #6a1e14 #c84a1c #ff9a3a', true), j / 40 + 0.05 - Math.abs(i) / 80, i, j), 6); }
        for (let i = -3; i <= 3; i++) for (let j = 0; j < 12 - Math.abs(i); j++) rect(280 + i * 6 - 2 + j * 0.2, 83 - up + Math.abs(i) * 3 + j, Math.max(1, 5 - j * 0.45), 1, marble.at + (j < 6 ? 2 : 3), 7);
        for (const d of [-1, 1]) for (let i = 0; i < 3; i++) { k.tower(280 + d * (44 + i * 18), 112 - i * 8, 5, 18 + i * 9, M.shadow, 'spike'); k.torch(280 + d * (32 + i * 20), 100 - i * 6); } for (const d of [-1, 1]) k.wall(280 + d * 26, 280 + d * 92, 119, 9, M.shadow, 8, 0, true);
      });
      s.lamp(280, 104, 54); k.smoke(250, 62, 0.9); k.smoke(316, 58, 0.9); k.walkers(6, 123, 160, 400, 'orc', [FLAG + 1, iron.at + 3], true); if (!wet) k.walkers(4, 145, 130, 430, 'orc', [FLAG + 1], true, 1.3); k.snowfall(110); k.embers(20); k.flyer(24, 0.8, iron);
    },
    halls() {
      backdrop(() => { ridge(hazy, 40, 30); treeline(ramp('#1a2e3a #274550 #3a5f5c'), 92, 40, 2); treeline(R.darkLeaf, 98, 44, 3); ground(grass, 8); });
      build(() => { k.crag(280, 112, 104, 62, rock, 5, 2, grass); for (const [x, y, u] of [[236, 92, 12], [324, 92, 12], [256, 78, 10], [304, 78, 10]] as const) { k.arch(x, y, 4, u); s.lamp(x, y - 5, 22); }
        for (const d of [-1, 1]) { rect(280 + d * 15 - 3, 76, 7, 38, marble.at + 2, 7); rect(280 + d * 15 - 3, 76, 2, 38, marble.at + 4, 7); rect(280 + d * 15 - 5, 73, 11, 4, R.gold.at + 2, 7); k.torch(280 + d * 24, 98); } rect(262, 69, 37, 5, marble.at + 3, 7); rect(262, 69, 37, 1, marble.at + 4, 7); k.arch(280, 114, 10, 34, 6);
        for (const d of [-1, 1]) for (let i = 0; i < 5; i++) for (const e of [-1, 1]) line(280 + d * (2 + i), 68 - i * 3, 280 + d * (5 + i * 2 + e * 2), 63 - i * 3, R.gold.at + 3, 7);
        k.oak(188, 1, 113, R.leaf, R.bark, M.silvan); k.oak(374, -1, 113, R.leaf, R.bark, M.silvan); k.bridge(264, 298, 113, marble, 1, 8); });
      s.lamp(280, 100, 50); k.waterfall(330, 104, 20, 7, 8); k.walkers(4, 121, 180, 384, 'elf', [FLAG + 1, R.leaf.at + 3], true); k.fireflies(44, 60); k.petals(26, R.autumn.at + 4); k.reeds();
      s.act(t => { const u = (t * 0.02) % 1, x = 420 - u * 300, y = 122; if (u < 0.9) { const c = marble.at + 4; disc(x, y - 9, 7, 3.4, INK); disc(x, y - 9, 6, 2.6, c); for (const d of [-4, -2, 3, 5]) s.stroke(x + d, y - 6, x + d + Math.sin(t * 5 + d) * 2, y, c - 1); s.stroke(x - 6, y - 11, x - 9, y - 16, c, 2); disc(x - 11, y - 17, 2.4, 1.6, c); for (const e of [0, 3]) { s.stroke(x - 9 + e, y - 19, x - 7 + e * 1.5, y - 26, R.pale.at + 3); s.stroke(x - 8 + e, y - 22, x - 5 + e * 2, y - 23, R.pale.at + 3); } } });
    },
    lorien() {
      backdrop(() => { treeline(ramp('#6a4430 #94643a #be9048'), 92, 46, 2, 'round'); treeline(R.goldLeaf, 98, 40, 3, 'round'); ground(ramp('#3a4a26 #5f7030 #8c9a3c #bcc058 #ecdf80'), 8); grove('gold', true); });
      build(() => {
        k.oak(280, 1, 113, R.goldLeaf, R.pale, M.galadhrim, 52); k.oak(200, 1, 113, R.goldLeaf, R.pale, M.galadhrim, 70); k.oak(362, -1, 113, R.goldLeaf, R.pale, M.galadhrim, 70);
        for (let i = 0; i < 76; i++) { const a = i * 0.33, x = 280 + Math.cos(a) * 13, y = 112 - i * 0.74; if (Math.sin(a) > -0.2) { rect(x - 2, y, 5, 2, R.pale.at + 4, 8); put(x, y - 4, R.gold.at + 3, 8); } }
        for (const d of [-1, 1]) for (let i = 0; i < 52; i++) { const y = 55 + (i / 52) * 16 + Math.sin((i / 52) * 3.14) * 9; put(280 + d * (16 + i), y, R.pale.at + 4, 8); put(280 + d * (16 + i), y + 1, R.pale.at + 1, 8); if (i % 4 === 0) line(280 + d * (16 + i), y - 5, 280 + d * (16 + i), y, R.gold.at + 2, 8); }
        for (const [x, d] of [[238, -1], [322, 1]] as const) k.cottage(x, 113, 10, d, { ...M.noldor, roof: R.goldLeaf });
      });
      const lampGlow = [[222, 44], [250, 60], [310, 58], [338, 46], [180, 48], [388, 50], [262, 34], [298, 36]] as const;
      for (const [x, y] of lampGlow) s.lamp(x, y, 15);
      s.act((t, dark) => { for (const [i, [x, y]] of lampGlow.entries()) { const sway = Math.round(Math.sin(t + i) * 1.5); s.stroke(x, y - 9, x + sway, y - 2, R.pale.at + 1); disc(x + sway, y, 2.4, 2.4, dark > 0.3 ? FIRE + 4 : R.gold.at + 3); if (dark > 0.4) disc(x + sway, y, 5, 5, FIRE + 4, 9, 4); } });
      k.walkers(4, 121, 184, 384, 'elf', [marble.at + 4, FLAG + 1]); k.petals(60, R.goldLeaf.at + 5, 9); k.fireflies(30, 60); k.ship(236, 147, 'swan', 1);
    },
    rivendell() {
      backdrop(() => { ridge(ramp('#4a5478 #7a88ac #b4c0d4'), 6, 58, 1, snow, 116); for (const [x, w, u] of [[150, 108, 100], [418, 116, 108]] as const) k.crag(x, 118, w, u, rock, 3, 2, grass); treeline(ramp('#24384a #3a5a50 #5a7c50'), 97, 20, 3, 'round'); ground(grass, 8); for (const [x, y] of [[140, 60], [120, 44], [424, 54], [446, 40], [150, 84], [410, 82]] as const) k.pine(x, y, 20, R.darkLeaf, 4); });
      build(() => {
        k.crag(284, 118, 92, 34, rock, 5, 3, grass);
        k.house(262, 92, 18, 18, 30, 26, 1, M.noldor, 6, 1.5); k.house(318, 94, 14, 16, 22, 18, 1, M.noldor, 6, 1.5); k.house(236, 104, 13, 14, 20, 16, -1, M.noldor, 6, 1.5); k.tower(300, 94, 7, 58, M.noldor, 'onion', 5); k.tower(346, 102, 6, 46, M.noldor, 'onion');
        k.arch(262, 92, 5, 14); k.window(314, 82, 3, 6); k.window(234, 94, 3, 5); for (let i = 0; i < 6; i++) { k.arch(256 + i * 13, 114, 5, 13, 7, false); rect(249 + i * 13, 98, 3, 17, marble.at + 4, 7); } rect(248, 96, 82, 3, marble.at + 4, 7); rect(248, 99, 82, 1, marble.at + 1, 7);
        for (const [x, y, r] of [[206, 114, 12], [366, 114, 12], [222, 88, 8], [350, 86, 8]] as const) k.tree(x, y, r, 7, x % 4 ? R.autumn : R.leaf); k.bridge(196, 262, 112, marble, 2, 8);
      });
      s.lamp(262, 82, 40); s.lamp(290, 106, 40); s.lamp(318, 86, 26); s.lamp(236, 98, 24);
      k.waterfall(186, 44, 76, 9, 4); k.waterfall(388, 38, 82, 11, 4); k.waterfall(338, 100, 24, 6, 6); k.walkers(4, 121, 186, 380, 'elf', [FLAG + 1, jade.at + 3]); k.petals(34, R.autumn.at + 4); k.fireflies(26, 70); k.trout(238); k.smoke(278, 44, 0.5);
      s.act(t => { for (let i = 0; i < 50; i++) { const a = 3.3 + i * 0.05; for (const [q, c] of [[0, FIRE + 1], [1, FIRE + 3], [2, FIRE + 6]] as const) if (bayer(i, q) < 5 + Math.sin(t) * 2) plot(192 + Math.cos(a) * (32 - q), 116 + Math.sin(a) * (32 - q), c, 5); } });
    },
    havens() {
      backdrop(() => { ridge(ramp('#5b4a78 #8a74a0 #c09ab0'), 40, 32, 1); sea(76, 2); for (const [x, w, u] of [[70, 120, 58], [496, 120, 62]] as const) k.crag(x, 122, w, u, rock, 3, 2.2, grass); ground(grass, 5); });
      const pearl = { ...M.noldor, roof: slate };
      build(() => {
        for (const [x, w, u] of [[208, 7, 50], [232, 9, 66], [330, 9, 70], [356, 7, 52], [184, 6, 36], [380, 6, 38]] as const) k.tower(x, 112, w, u, pearl, 'onion'); k.house(272, 110, 20, 22, 34, 24, 1, pearl, 6, 1.5); k.arch(272, 110, 6, 18); for (const d of [-13, 11]) k.window(272 + d, 95, 3, 7);
        for (const d of [-1, 1]) for (let i = 0; i < 26; i++) { const a = (i / 26) * 1.57; rect(280 + d * Math.cos(a) * 108, 119 - Math.sin(a) * 74, 3, 3, marble.at + (d < 0 ? 4 : 3), 5); }
        for (const x of [192, 366]) { k.tower(x, 125, 6, 22, pearl, 'dome', 8); k.torch(x, 94, 3, 34); } k.jetty(250, 7, 121, 22); k.jetty(322, 7, 121, 22);
      });
      s.lamp(272, 98, 40); s.lamp(232, 80, 24); s.lamp(330, 80, 24); k.ship(286, 148, 'swan'); k.ship(194, 145, 'swan', 2); k.ship(386, 145, 'swan', 4); k.ship(100, 148, 'swan', 5); k.walkers(4, 121, 200, 370, 'elf', [FLAG + 1, marble.at + 4]); k.petals(12, marble.at + 4);
      s.act(t => { for (let i = 0; i < 12; i++) { const x = 160 + ((i * 37 + t * 8) % 250), y = 28 + Math.sin(t * 0.8 + i) * 8 + (i % 5) * 6, w = Math.round(Math.sin(t * 6 + i)); plot(x, y, marble.at + 4); for (const d of [-1, 1]) plot(x + d, y - w, marble.at + 4); } });
    },
    carndum() {
      backdrop(() => { ridge(ramp('#22305c #42588a #7a98c0'), 6, 62, 1, snow, 112); ridge(night, 44, 34, 2, snow, 74); ground(snow, 4); grove('pine'); });
      const ice = { ...M.shadow, wall: night, roof: cold };
      build(() => {
        k.crag(280, 114, 112, 58, night, 5, 1.6, snow); k.tower(280, 84, 14, 58, ice, 'spike'); for (const [x, y, w, u] of [[250, 90, 8, 44], [312, 90, 8, 48], [226, 100, 7, 36], [336, 100, 7, 36]] as const) k.tower(x, y, w, u, ice, 'spike');
        for (const d of [-1, 1]) { k.wall(280 + d * 14, 280 + d * 104, 118, 17, ice, 8, 0.03, true); k.tower(280 + d * 104, 118, 9, 40, ice, 'spike', 8); k.tower(280 + d * 60, 118, 7, 32, ice, 'spike', 8); k.torch(280 + d * 20, 94); for (let i = 0; i < 6; i++) { const x = 280 + d * (124 + i * 9), u = 14 + ((i * 11) % 22); for (let j = 0; j < u; j++) rect(x - j * 0.18, 118 - u + j, Math.max(1, j * 0.36), 1, cold.at + (j < u * 0.5 ? 4 : 3), 6); } }
        k.gate(280, 119, 14, 30, ice); for (let i = 0; i < 34; i++) { const x = 180 + i * 6; for (let j = 0; j < 3 + ((i * 7) % 7); j++) put(x, 104 + j, cold.at + 4, 9); }
      });
      s.lamp(280, 60, 36); s.lamp(250, 72, 20); s.lamp(312, 72, 20); k.banner(244, 24, 24); k.snowfall(230); k.flyer(24, 1, iron); k.walkers(5, 126, 150, 410, 'orc', [FLAG + 1], true); k.walkers(5, 146, 130, 430, 'orc', [FLAG + 1], true, 1.2);
    },
    dolguldur() {
      backdrop(() => { treeline(ramp('#1a2a30 #26404a #38585a'), 92, 44, 2); treeline(R.darkLeaf, 98, 46, 3); ground(R.darkLeaf, 6); grove('dead', true); });
      build(() => {
        k.crag(280, 114, 96, 40, night, 5, 2.2); k.tower(280, 88, 14, 62, M.shadow, 'spike'); for (const [x, y, u] of [[250, 94, 40], [312, 94, 46], [226, 104, 30], [336, 104, 34]] as const) k.tower(x, y, 7, u, M.shadow, 'spike');
        for (const d of [-1, 1]) { k.wall(280 + d * 14, 280 + d * 88, 118, 14, M.shadow, 8, 0, true); k.tower(280 + d * 88, 118, 7, 30, M.shadow, 'spike', 8); k.torch(280 + d * 20, 96); } k.gate(280, 119, 13, 26, M.shadow); for (const x of [176, 392]) k.deadTree(x, 120, 60, 8);
        // Webs between the branches.
        for (const [x, y] of [[176, 78], [392, 80]] as const) for (let i = 0; i < 7; i++) line(x, y, x + Math.cos(i * 0.9) * 15, y + Math.sin(i * 0.9) * 12, cold.at + 3, 8);
      });
      s.lamp(280, 60, 34); k.flyer(26, 0.9, iron); k.walkers(5, 122, 160, 400, 'orc', [FLAG + 1], true); k.fireflies(30, 84); if (wet) k.reeds(R.darkLeaf);
      s.act(t => { for (let i = 0; i < 9; i++) { const f = (t * 0.1 + i * 0.111) % 1; disc(280 + Math.sin(f * 7 + i) * 10, 26 - f * 26, 3 + f * 8, 2 + f * 4, FIRE + 6, 9, 6 - f * 6); } for (const [x, p] of [[176, 0], [392, 3]] as const) { const y = 96 + Math.sin(t * 0.7 + p) * 11; s.stroke(x + 6, 78, x + 6, y, cold.at + 3); disc(x + 6, y, 4, 3.4, INK); for (let i = 0; i < 4; i++) for (const d of [-1, 1]) s.stroke(x + 6, y, x + 6 + d * (6 + i), y - 4 + i * 3 + Math.sin(t * 6 + i), INK); plot(x + 5, y + 1, FIRE + 1); plot(x + 7, y + 1, FIRE + 1); } });
    },
    blackgate() {
      backdrop(() => { ridge(hazy, 20, 50, 1); for (const [x, w, u] of [[120, 130, 110], [444, 130, 116]] as const) k.crag(x, 122, w, u, ash, 3, 1.4); ground(ash, 1); });
      build(() => {
        for (const d of [-1, 1]) { k.crag(280 + d * 96, 120, 44, 56, ash, 5, 1.8); k.tower(280 + d * 92, 78, 11, 52, M.shadow, 'spike', 6); k.tower(280 + d * 57, 121, 11, 76, M.shadow, 'spike', 8); s.lamp(280 + d * 92, 50, 30); }
        k.wall(228, 332, 120, 46, M.shadow, 7, 0, true); for (let x = 234; x < 328; x++) for (let y = 78; y < 120; y++) { const i = x - 281, rib = Math.abs(i) % 11 === 0, band = (y - 78) % 13 < 3; put(x, y, Math.abs(i) < 1 ? INK : tone(band || rib ? R.steel : iron, band ? 0.5 - (y % 13) * 0.12 : rib ? 0.35 : 0.5 - (y - 78) / 90, x, y), 8); if (band && Math.abs(i) % 11 === 5) put(x, y, R.steel.at + 3, 8); }
        for (const d of [-1, 1]) k.torch(280 + d * 40, 68, 4, 38);
      });
      s.lamp(280, 116, 40); s.act(t => { const glow = 0.5 + Math.sin(t * 2) * 0.3; for (let y = 78; y < 120; y++) if (bayer(280, y) < 14 * glow) { plot(280, y, FIRE + 2); plot(281, y, FIRE + 1); } }); k.banner(188, 0, 20); k.flyer(24, 1.1, iron); k.embers(50);
      for (const [y, p] of [[126, 0], [135, 1], [145, 2]] as const) k.walkers(8, y, 110 + p * 10, 450 - p * 10, 'orc', [FLAG + 1, iron.at + 3], true, 1.2); k.smoke(140, 40, 1.2, 2); k.smoke(400, 36, 1.2, 2);
    },
    baraddur() {
      backdrop(() => { ridge(hazy, 40, 40, 1); for (let j = 0; j < 72; j++) { const half = 8 + j * 1.15; for (let i = -half; i <= half; i++) put(372 + i, 24 + j, tone(ash, 0.75 - ((i + half) / (2 * half)) * 0.6 + Math.sin(i * 0.4 + j * 0.2) * 0.1, 372 + i, j), 2); for (const q of [-0.4, 0.1, 0.5]) if (j > 2 && j < 62) { const x = 372 + q * half + Math.sin(j * 0.3 + q * 9) * 3; rect(x, 24 + j, 2, 1, FIRE + (j % 5 ? 1 : 2), 2); } } ground(ash, 5); });
      build(() => {
        k.crag(262, 122, 104, 38, iron, 5, 1.8);
        for (const [x, y, w, u] of [[206, 116, 7, 38], [224, 108, 8, 56], [302, 108, 8, 60], [322, 116, 7, 40], [240, 98, 9, 66], [286, 98, 9, 70]] as const) k.tower(x, y, w, u, M.shadow, 'spike', 6);
        for (let i = 0; i < 4; i++) k.keep(262, 104 - i * 19, 22 - i * 4, 24, M.shadow, 6); k.tower(262, 46, 6, 20, M.shadow, 'none', 7); for (const d of [-1, 1]) for (let j = 0; j < 25; j++) rect(262 + d * (5 + Math.sin(j * 0.12) * 5) - 1, 28 - j, 3 - (j > 15 ? 1 : 0), 1, iron.at + (d < 0 ? 4 : 2), 7);
        for (let i = 0; i < 16; i++) k.window(246 + ((i * 13) % 33), 46 + ((i * 17) % 52), 1, 3, 7); for (const d of [-1, 1]) k.wall(262 + d * 13, 262 + d * 78, 121, 13, M.shadow, 8, 0, true); k.gate(262, 122, 12, 24, M.shadow);
        if (s.small) { oval(262, 14, 13, 9, FIRE + 1, 9); oval(262, 14, 10, 6, FIRE + 3, 9); rect(260, 9, 4, 11, INK, 9); }
      });
      s.lamp(262, 14, 56); s.lamp(262, 112, 44); s.lamp(372, 26, 40);
      s.act(t => { const look = Math.round(Math.sin(t * 0.4) * 3); for (let i = 0; i < 16; i++) { const a = i * 0.39 + t * 0.6, r = 8 + Math.sin(t * 9 + i * 2) * 2; s.stroke(262 + Math.cos(a) * 6, 14 + Math.sin(a) * 4, 262 + Math.cos(a) * r * 1.2, 14 + Math.sin(a) * r * 0.75, FIRE + 1); } disc(262, 14, 9, 5.4, FIRE + 1); disc(262, 14, 7.5, 4.2, FIRE + 3); disc(262, 14, 4.5, 3, FIRE + 4); block(262 + look, 11, 2, 7, INK);
        for (let i = 0; i < 120; i++) { const x = 262 + look * 0.4 * i + (look < 0 ? -9 : 9), y = 15 + i * 0.6; if (bayer(Math.round(x), Math.round(y)) < 5) block(x, y, 2, 1 + i * 0.05, FIRE + 2, 4); }
        for (let i = 0; i < 26; i++) { const f = (t * 0.35 + i * 0.137) % 1, d = ((i * 7) % 11) - 5; plot(372 + d * f * 6, 24 - Math.sin(f * 2.6) * 25 + f * 12, FIRE + (f > 0.5 ? 1 : 3)); } disc(372, 24, 8, 2.4, FIRE + 3); for (let i = 0; i < 10; i++) { const f = (t * 0.06 + i / 10) % 1; disc(376 + f * 50, 20 - f * 22, 5 + f * 13, 4 + f * 6, i % 2 ? iron.at + 2 : ash.at + 3, 2, 15 - f * 10); } });
      k.flyer(38, 1, iron); k.embers(70); k.walkers(6, 121, 176, 370, 'orc', [FLAG + 1], true);
    },
    volcano() { town(); k.smoke(280, 30, 1.3); },
    orthanc() {
      const evil = late;
      backdrop(() => { ridge(ramp('#3c4468 #6a78a0 #a8b4cc'), 8, 60, 1, snow, 118); ridge(ramp('#2d3048 #474d68 #6e758c'), 46, 34, 2, snow, 74); ground(evil ? R.darkLeaf : grass, 3); if (!evil) grove('tree', true); else for (const x of [30, 70, 116, 440, 486, 530]) k.deadTree(x, 106, 18); });
      build(() => {
        const black = { ...M.isengard, wall: ramp('#080810 #14141f #242635 #3e4258 #7a80a0'), tex: 'iron' as const };
        for (let j = 0; j < 104; j++) { const u = j / 104, half = 11 + u ** 3 * 13; for (let i = -half; i <= half; i++) { const rib = Math.sin((i / half) * 7.5); put(280 + i, 14 + j, tone(black.wall, 0.42 + rib * 0.3 - (i / half) * 0.3 - (j % 23 === 0 ? 0.3 : 0), 280 + i, j), 6); } }
        for (const q of [-10, -4, 4, 10]) for (let j = 0; j < 19; j++) rect(280 + q + (q > 0 ? 1 : -1) * j * 0.18 - 1, 15 - j, j > 12 ? 1 : 3, 1, black.wall.at + (q < 0 ? 4 : 2), 6);
        for (let i = 0; i < 9; i++) k.window(273 + ((i * 7) % 14), 24 + i * 9, 1, 4, 6); k.arch(280, 118, 4, 12, 7); backdrop(() => k.stairs(280, 116, 124, night, 6, 0.8));
        for (let x = 158; x <= 402; x++) { const u = (x - 280) / 122, y = Math.round(126 + Math.sqrt(1 - u * u) * 9); for (let j = -15; j < 0; j++) put(x, y + j, k.wallTone({ ...M.dunedain, wall: rock }, 0.75 - u * 0.25 + (j < -13 ? 0.3 : 0), x, j + 40, x, y + j), 8); if (x % 7 < 4) rect(x, y - 19, 1, 4, rock.at + 4, 8); }
        k.gate(280, 137, 13, 26, { ...M.dunedain, wall: rock }); for (const d of [-1, 1]) k.torch(280 + d * 20, 110);
        if (evil) for (const x of [198, 232, 330, 364]) { oval(x, 120, 9, 3, INK, 7); oval(x, 120, 7, 2, FIRE + 1, 7); rect(x - 8, 103, 1, 17, R.log.at + 2, 7); rect(x + 8, 103, 1, 17, R.log.at + 2, 7); rect(x - 9, 102, 19, 2, R.log.at + 4, 7); s.lamp(x, 118, 30); } else for (const x of [200, 230, 332, 362]) k.tree(x, 122, 9, 6);
        backdrop(() => k.road(280, 138, H, R.path, 9));
      });
      s.lamp(280, 108, 34); if (evil) { for (const x of [198, 364, 330]) k.smoke(x, 116, 1, 5); s.act(t => { for (const [i, x] of [198, 232, 330, 364].entries()) { const y = 104 + ((t * 5 + i * 5) % 14); block(x, 103, 1, y - 103, R.steel.at + 2); block(x - 2, y, 5, 3, R.steel.at + 1); for (let q = 0; q < 4; q++) { const a = t * 2 + q * 1.57 + i; plot(x - 9 + Math.cos(a) * 4, 103 + Math.sin(a) * 4, R.log.at + 5); } } }); k.embers(30); }
      k.banner(262, 22, 0, 0); k.walkers(5, 146, 140, 420, evil ? 'orc' : 'guard', [evil ? marble.at + 4 : FLAG + 1], true); k.walkers(4, 124, 190, 370, evil ? 'orc' : 'guard', [FLAG + 1], true);
      s.act(t => { for (let i = 0; i < 9; i++) { const a = t * 0.6 + i * 0.8, x = 280 + Math.cos(a) * (28 + i * 5), y = 22 + Math.sin(a) * 9 + i, w = Math.round(Math.sin(t * 9 + i)); plot(x, y, INK, Math.sin(a) > 0 ? 9 : 5); plot(x - 1, y - w, INK); plot(x + 1, y - w, INK); } });
    },
    amonsul() {
      backdrop(() => { ridge(hazy, 44, 28); for (const [x, w, u] of [[60, 130, 26], [500, 140, 30]] as const) k.mound(x, 104, w, u, straw, 3); ground(straw, 2); });
      build(() => { k.mound(280, 126, 150, 76, straw, 5); k.crag(280, 66, 48, 16, rock, 5, 4, grass); for (let i = 0; i < 9; i++) { const x = 240 + i * 10, u = [26, 14, 30, 9, 20, 33, 12, 24, 17][i]!; for (let j = 0; j < u; j++) rect(x - 3 + (j < 4 ? rnd(2) : 0), 56 - u + j, j < 4 ? 4 : 7, 1, k.wallTone(M.dunedain, 0.8 - i * 0.04, i * 9, j, x, j), 6); } if (fort > 2) { k.keep(280, 58, 16, 20, M.dunedain); k.tower(296, 58, 7, 36, M.dunedain, 'crenel'); } for (const d of [-1, 1]) k.wall(280 + d * 6, 280 + d * 46, 62, 5, M.dunedain, 7); });
      k.campfire(280, 116, 'man'); k.torch(258, 50); k.banner(296, 2, 20); k.walkers(4, 122, 180, 380, 'guard', [R.leaf.at + 1, FLAG + 1], true); k.walkers(2, 145, 140, 420, 'guard', [R.leaf.at + 1], true, 0.7); k.petals(18, straw.at + 4, 26);
    },
    annuminas() {
      backdrop(() => { ridge(hazy, 44, 26, 1); sea(76, 2); ground(grass, 6); grove('tree'); });
      const old = { ...M.dunedain, wall: rock };
      build(() => {
        for (const [x, w, u] of [[206, 8, 42], [236, 10, 60], [330, 10, 52], [360, 8, 34]] as const) k.tower(x, 112, w, u, old, 'none'); k.keep(282, 110, 26, 40, old); k.arch(282, 110, 8, 24, 6, false); for (let i = 0; i < 6; i++) { rect(186 + i * 36, 90 + (i % 3) * 4, 6, 26 - (i % 3) * 4, marble.at + 2, 7); rect(186 + i * 36, 90 + (i % 3) * 4, 2, 26, marble.at + 4, 7); }
        for (const [x, y, r] of [[222, 62, 9], [268, 72, 10], [340, 66, 9], [300, 74, 8], [204, 78, 7]] as const) k.leaves(x, y, r, Math.round(r * 0.6), 7, 0); for (let i = 0; i < 50; i++) rect(176 + rnd(210), 110 + rnd(9), 3 + rnd(5), 2, rock.at + 2 + rnd(3), 8);
      });
      k.campfire(308, 119); k.walkers(3, 122, 190, 370, 'guard', [R.leaf.at + 1], true); k.fireflies(36, 80); k.reeds(); k.trout(240); k.ship(360, 147, 'boat', 1);
    },
    fornost() {
      setting(3);
      build(() => { k.crag(280, 118, 128, 48, rock, 5, 2.6, grass); for (const [x, y, z, d] of [[212, 100, 9, -1], [240, 92, 9, -1], [330, 92, 9, 1], [356, 100, 9, 1]] as const) k.cottage(x, y, z, d, M.dunedain); k.keep(284, 84, 24, 38, M.dunedain); k.tower(260, 86, 9, 54, M.dunedain, 'cone'); k.tower(310, 86, 9, 60, M.dunedain, 'cone'); k.tower(284, 48, 9, 20, M.dunedain, 'cone', 7); k.arch(284, 84, 5, 15); for (const d of [-1, 1]) { k.wall(280 + d * 14, 280 + d * 108, 118, 18, M.dunedain); k.tower(280 + d * 108, 119, 9, 38, M.dunedain, 'cone', 8); k.tower(280 + d * 60, 119, 8, 34, M.dunedain, 'cone', 8); k.torch(280 + d * 20, 92); } k.gate(280, 119, 14, 30, M.dunedain); k.hanging(267, 92, 5, 14); k.hanging(289, 92, 5, 14); if (!wet) backdrop(() => k.road(280, 118, H, R.path, 9)); });
      s.lamp(284, 76, 40); k.banner(284, 0, 16); k.walkers(4, wet ? 122 : 128, 170, 390, 'guard', [FLAG + 1], true); if (!wet) k.riders(4, 147); else { k.trout(240); k.reeds(); }
    },
    camethbrin() {
      setting(4);
      build(() => { k.crag(280, 116, 74, 74, rock, 5, 3.4, grass); k.keep(272, 48, 15, 18, M.rhudaur); k.tower(296, 50, 7, 28, M.rhudaur, 'crenel'); backdrop(() => { for (let j = 0; j < 62; j++) rect(280 + Math.sin(j * 0.21) * (12 + j * 0.45) - 3, 50 + j, 7, 1, R.path.at + (j % 3 ? 2 : 1), 6); }); for (const [x, y] of [[214, 108], [190, 113], [350, 108], [376, 113]] as const) k.ger(x, y, 12, M.dunland); for (const d of [-1, 1]) { k.palisade(280 + d * 18, 280 + d * 108, 120, 12); k.torch(280 + d * 17, 98); } });
      k.banner(272, 8, 24); k.smoke(214, 90); k.smoke(350, 90); k.walkers(3, 126, 180, 390, 'man', [FLAG + 1, hide.at + 2], true);
      // A hill-troll leans on his club and mutters.
      s.front(t => { const x = 206 + Math.sin(t * 0.15) * 26, y = 151, b = Math.round(Math.sin(t * 1.4)), c = rock.at; for (const d of [-1, 1]) { block(x + d * 6 - 3, y - 14, 7, 14, INK); block(x + d * 6 - 2, y - 14, 5, 13, c + 2); } disc(x, y - 23 + b, 13, 13, INK); disc(x, y - 23 + b, 12, 12, c + 2); disc(x - 3, y - 27 + b, 8, 7, c + 3); block(x - 11, y - 17 + b, 22, 6, hide.at + 1); disc(x + 7, y - 37 + b, 7, 6, INK); disc(x + 7, y - 37 + b, 6, 5, c + 3); plot(x + 9, y - 38 + b, FIRE + 3); plot(x + 5, y - 38 + b, FIRE + 3); block(x + 4, y - 34 + b, 7, 1, INK); s.stroke(x + 12, y - 27 + b, x + 19, y - 16, INK, 7); s.stroke(x + 13, y - 27 + b, x + 19, y - 17, c + 3, 5); s.stroke(x + 20, y - 1, x + 22, y - 27, R.log.at + 1, 5); s.stroke(x + 21, y - 20, x + 22, y - 32, R.log.at + 3, 7); });
    },
    /** Open country, for armies, battles and travellers. */
    wilds() {
      if (open) { backdrop(() => { if (terrain === 'coastalWaters') ridge(hazy, 62, 16, 1); sea(82, 3, SHORE); }); return; }
      if (terrain === 'coast') backdrop(() => { ridge(hazy, 62, 14, 1); sea(76); ground(soil, 3); grove(flora); }); else setting(3);
      backdrop(() => {
        // Stones and tufts give the empty foreground its scale.
        const stone = soil === sand ? adobe : rock, blade = soil === sand ? straw : soil === ash ? ash : soil === snow ? cold : soil;
        for (let i = 0; i < 16; i++) { const x = rnd(W), y = 104 + rnd(50), size = 1 + Math.round((y - 96) / 16); oval(x, y, size + 1, size - 1 || 1, stone.at + 1, 4); oval(x, y - 1, size, size - 1 || 1, stone.at + 3, 4); rect(x - size + 1, y - size, size, 1, stone.at + 4, 4); }
        for (let i = 0; i < 90; i++) { const x = rnd(W), y = 102 + rnd(54), tall = 2 + Math.round((y - 96) / 14); for (const d of [-1, 0, 1]) line(x + d, y, x + d * 2 + 1, y - tall + Math.abs(d), blade.at + (d < 0 ? blade.n - 1 : 1), 4); }
      });
    },
    kasshadoul() { town(); k.ship(420, 146, 'corsair', 3); },
    khand() {
      backdrop(() => { ridge(ramp('#6d3f54 #a05a58 #d08460'), 36, 40, 1); dunes(); ground(sand, 4); grove('palm'); });
      build(() => { for (const [x, y, r] of [[192, 108, 12], [218, 102, 11], [342, 102, 11], [368, 108, 12], [166, 113, 11], [394, 113, 11]] as const) k.ger(x, y, r, x % 4 ? M.east : { ...M.east, roof: teal }); for (let i = 0; i < 3; i++) { k.keep(280, 104 - i * 20, 34 - i * 8, 16, { ...M.east, wall: adobe }, 6); for (let j = 0; j < 7; j++) { const half = 42 - i * 8 - j * 2; for (let x = -half; x <= half; x++) put(280 + x, 89 - i * 20 - j - (Math.abs(x) > half - 4 ? 2 : 0), tone(crimson, 0.9 - ((x + half) / (2 * half)) * 0.6 - (x % 5 === 0 ? 0.2 : 0), x, j), 6); } } k.tower(280, 44, 7, 8, M.east, 'onion', 7); k.arch(280, 104, 6, 13, 7); for (const d of [-1, 1]) { k.wall(280 + d * 14, 280 + d * 104, 119, 13, { ...M.east, wall: adobe, tex: 'stone' }); k.tower(280 + d * 104, 120, 8, 36, { ...M.east, wall: adobe }, 'onion', 8); k.torch(280 + d * 20, 98); } k.gate(280, 120, 14, 24, { ...M.east, wall: adobe, tex: 'stone' }); backdrop(() => k.road(280, 120, H, R.path, 9)); });
      s.lamp(280, 96, 44); s.lamp(280, 70, 34); k.banner(236, 40, 40); k.banner(324, 40, 40); k.riders(6, 147); k.walkers(4, 128, 170, 390, 'guard', [FLAG + 1], true); k.dust(sand, 50);
    },
  };
  (scenes[own ?? ''] ?? town)();
  return { paint: s.paint, cutout: s.cutout, features: s.features, bank: wet, harbor: s.foreground === 'sea' };
}
