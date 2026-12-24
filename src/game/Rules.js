/**
 * Pure game rules — no rendering, no timing, no storage.
 *
 * A run is one quarter: eight shifts, each a duel against one of the machine's programs.
 * Every turn the machine shows the cards it is about to play, you answer with two cards from your hand
 * (three or four once you have bought the extra hands), in order, and both sides resolve at once. Whoever runs out of reserve loses the shift.
 *
 * Three layers of growth:
 *   cards   — bought for the deck from the supply manager, last for the run
 *   modules — toggles on the console, last for the run
 *   perks   — bought with seniority in the personnel office, last forever (see Save.js)
 */

/**
 * Ten kinds of card. Seven stand on their own; three only make sense next to others:
 *   copy — carbon paper: repeats the card played before it, no stronger than its own number
 *   ram  — strikes for its number plus all the shield you put up this turn
 *   amp  — overclock: every strike of yours is that much stronger until the shift ends
 * @typedef {'atk'|'def'|'heal'|'gear'|'pierce'|'counter'|'drain'|'copy'|'ram'|'amp'} CardType
 */
/**
 * `v` is what the card is worth; `plus` is the part of it added on top of the printed number (the machine's
 * traits do that), so a card with v 6 and plus 2 is printed as 4 and shown as 4 +2.
 * @typedef {{ t: CardType, v: number, plus?: number, hidden?: boolean }} Card
 */

/** `suit` picks a colour from room.glb, `color` gives one directly (linear RGB). Names are in src/i18n. */
export const TYPES = {
  atk:     { suit: 'r' },
  def:     { suit: 'b' },
  heal:    { suit: 'g' },
  gear:    { suit: 'y' },
  pierce:  { color: [0.22, 0.07, 0.42] },
  counter: { color: [0.75, 0.22, 0.02] },
  drain:   { color: [0.45, 0.02, 0.22] },
  copy:    { color: [0.02, 0.36, 0.40] },
  ram:     { color: [0.33, 0.17, 0.05] },
  amp:     { color: [0.80, 0.12, 0.45] },
};

export const HAND_SIZE       = 5;
export const BASE_PLAYS      = 2;
export const BASE_DISCARDS   = 2;
export const BASE_HP         = 20;
export const BASE_REPRIMANDS = 3;
export const MOD_SLOTS       = 6;
export const SHIFTS          = 8;
export const MIN_DECK        = 8;
export const SCRAP_PRICE     = 2;

// ── The machine ──────────────────────────────────────────────────────────────

/**
 * Traits make each program play differently: armor (+2 shield a turn), triple (three cards a turn),
 * regen (+2 reserve a turn), grow (cards get stronger each turn), hidden (one card face down),
 * cut (your hand is 4), pierce (plays piercing cards), rage (strikes +2 below half reserve).
 * Their wording, like every other text, is in src/i18n.
 */
/** `w` are draw weights per card type, `dv` shifts card values for programs whose trait already hits hard. */
const FIRST = { id: 'ledger', trait: null, w: { atk: 5, def: 3 } };
const BOSS  = { id: 'committee', trait: 'triple', w: { atk: 5, def: 4, heal: 2, gear: 2 }, dv: -1 };
const PROGRAMS = [
  { id: 'audit', trait: 'armor',  w: { atk: 4, def: 3, heal: 1 } },
  { id: 'crunch', trait: 'triple', w: { atk: 6, def: 2, gear: 1 }, dv: -1 },
  { id: 'service', trait: 'regen',  w: { atk: 5, def: 3 } },
  { id: 'optimizer', trait: 'grow',   w: { atk: 5, def: 3, heal: 1 }, dv: -1 },
  { id: 'inspection', trait: 'hidden', w: { atk: 5, def: 3, heal: 1, gear: 2 } },
  { id: 'layoffs', trait: 'cut',    w: { atk: 5, def: 3, heal: 1, gear: 1 } },
  { id: 'stocktake', trait: 'pierce', w: { atk: 3, pierce: 3, def: 3, heal: 1 } },
  { id: 'deadline', trait: 'rage',   w: { atk: 6, def: 2, heal: 1, gear: 1 } },
];

/** Reserve and card values by shift, for the first quarter. */
const TIERS = [
  { hp: 15, lo: 2, hi: 4 }, { hp: 19, lo: 2, hi: 5 }, { hp: 22, lo: 2, hi: 5 }, { hp: 26, lo: 3, hi: 5 },
  { hp: 29, lo: 3, hi: 6 }, { hp: 33, lo: 3, hi: 7 }, { hp: 36, lo: 4, hi: 7 }, { hp: 52, lo: 4, hi: 7 },
];

/**
 * The eight programs of one run: the tutorial one, six of the eight specials in random order, the boss.
 * Each next quarter gives them a fifth more reserve and stronger cards (the top value first, then the bottom one).
 */
export function makeEnemies(quarter = 1, rnd = Math.random) {
  const q = Math.max(0, quarter - 1);
  const picks = [FIRST, ...shuffle([...PROGRAMS], rnd).slice(0, SHIFTS - 2), BOSS];
  return picks.map((p, i) => ({
    id: p.id, trait: p.trait, w: p.w,
    hp: Math.round(TIERS[i].hp * (1 + 0.2 * q)),
    lo: Math.max(1, TIERS[i].lo + (p.dv ?? 0) + Math.floor(q / 2)), hi: Math.max(2, TIERS[i].hi + (p.dv ?? 0) + Math.ceil(q / 2)),
  }));
}

const randInt = (lo, hi, rnd) => lo + Math.floor(rnd() * (hi - lo + 1));

function weighted(w, rnd) {
  const keys = Object.keys(w);
  let r = rnd() * keys.reduce((a, k) => a + w[k], 0);
  for (const k of keys) { r -= w[k]; if (r < 0) return k; }
  return keys[0];
}

/**
 * The cards the machine will play this turn. What its trait adds to a card goes into both `v` and `plus`.
 * A boost never comes last, and there is at most one of them.
 * @param {{ turn?: number, hpFrac?: number }} state  turn counts from 0
 * @returns {Card[]}
 */
export function enemyMove(enemy, { turn = 0, hpFrac = 1 } = {}, rnd = Math.random) {
  const n = enemy.trait === 'triple' ? 3 : 2;
  const grow = enemy.trait === 'grow' ? Math.min(2, turn) : 0;
  const cards = [];
  while (cards.length < n) {
    const t = weighted(enemy.w, rnd);
    if (t === 'gear' && cards.some(c => c.t === 'gear')) continue;
    const c = { t, v: randInt(enemy.lo, enemy.hi, rnd) + grow };
    if (grow) c.plus = grow;
    cards.push(c);
  }
  cards.sort((a, b) => (b.t === 'gear') - (a.t === 'gear'));
  if (enemy.trait === 'rage' && hpFrac < 0.5) {
    for (const c of cards) if (c.t === 'atk') { c.v += 2; c.plus = (c.plus ?? 0) + 2; }
  }
  if (enemy.trait === 'hidden') cards[Math.floor(rnd() * n)].hidden = true;
  return cards;
}

// ── Resolving a turn ─────────────────────────────────────────────────────────

/**
 * Rationalisation proposals: modules bought from the supply manager, kept until the run ends.
 * A module with `needs` is only offered once you own the one it builds on.
 */
export const MODS = [
  { id: 'ground', price: 3, color: [0.08, 0.20, 0.50] },
  { id: 'boost', price: 4, color: [0.60, 0.08, 0.06] },
  { id: 'thermos', price: 3, color: [0.10, 0.40, 0.15] },
  { id: 'kettle', price: 3, color: [0.55, 0.55, 0.60] },
  { id: 'first', price: 3, color: [0.70, 0.45, 0.20] },
  { id: 'fuse', price: 5, color: [0.75, 0.55, 0.05] },
  { id: 'combo', price: 4, color: [0.20, 0.07, 0.40], needs: 'hand3' },
  { id: 'mirror', price: 5, color: [0.25, 0.50, 0.60] },
  { id: 'hand3', price: 6, color: [0.70, 0.50, 0.05] },
  { id: 'hand4', price: 8, color: [0.80, 0.35, 0.05], needs: 'hand3' },
  { id: 'nerves', price: 3, color: [0.35, 0.20, 0.45] },
  { id: 'discard', price: 2, color: [0.45, 0.43, 0.36] },
  { id: 'bonus', price: 3, color: [0.30, 0.45, 0.10] },
];
export const MOD_BY_ID = Object.fromEntries(MODS.map(m => [m.id, m]));

/** The number printed on a card. */
export function printed(card) { return card.v - (card.plus ?? 0); }

/**
 * A set of cards read in play order: what kind each one acts as, what it is really worth, and how far
 * the overclock has got by the end.
 *
 * Carbon paper takes the kind of the card before it and that card's printed number, capped by its own;
 * played first it copies nothing and is worth nothing. An overclock card is never boosted — it raises
 * `power` by exactly its number, and strikes after it (this turn and every later one) get that much.
 * A ram adds the whole turn's shield, wherever the shields stand in the order.
 * @param {Card[]} cards
 * @param {string[]} [mods]
 * @param {number} [power]  overclock gathered in the turns before
 * @returns {{ kinds: (CardType|null)[], worth: number[], power: number }}
 */
export function reading(cards, mods = [], power = 0) {
  const has = id => mods.includes(id);
  const kinds = [], base = [];
  cards.forEach((c, i) => {
    if (c.t !== 'copy') { kinds.push(c.t); base.push(c.v); return; }
    const k = i ? kinds[i - 1] : null;
    kinds.push(k);
    base.push(k ? Math.min(c.v, base[i - 1]) : 0);
  });
  let bonus = 0;
  const worth = cards.map((c, i) => {
    const k = kinds[i];
    if (!k) return 0;
    if (k === 'amp') { power += base[i]; return base[i]; }
    let v = base[i] + (i === 0 && has('first') ? 2 : 0);
    if (k === 'gear') { bonus += v; return v; }
    v += bonus;
    if (!has('fuse')) bonus = 0;
    if (k === 'atk')  v += power + (has('boost') ? 1 : 0);
    if (k === 'heal' && has('thermos')) v += 2;
    return v;
  });
  const shield = (has('ground') ? 1 : 0) + worth.reduce((a, v, i) => a + (kinds[i] === 'def' ? v : 0), 0);
  kinds.forEach((k, i) => { if (k === 'ram') worth[i] += shield; });
  return { kinds, worth, power };
}

/**
 * What each card is really worth when played in this order: boosts from the cards before it, from modules
 * and from the overclock are counted in. A boost card's own entry is how much it hands on.
 * @param {Card[]} cards
 * @param {string[]} [mods]
 * @param {number} [power]
 * @returns {number[]}
 */
export function effective(cards, mods = [], power = 0) {
  return reading(cards, mods, power).worth;
}

/**
 * What a set of cards adds up to, in play order. `power` in the result is the overclock after these cards.
 * @param {Card[]} cards
 * @param {string[]} [mods]
 * @param {number} [power]
 */
export function tally(cards, mods = [], power = 0) {
  const has = id => mods.includes(id);
  const read = reading(cards, mods, power);
  const r = { atk: 0, pierce: 0, def: has('ground') ? 1 : 0, heal: has('kettle') ? 1 : 0, drain: 0, counter: 0,
              extra: 0, mirror: has('mirror'), power: read.power };
  read.kinds.forEach((k, i) => {
    const v = read.worth[i];
    if (k === 'atk' || k === 'ram') r.atk += v;
    if (k === 'drain')   { r.atk += v; r.drain += v; }
    if (k === 'pierce')  r.pierce  += v;
    if (k === 'def')     r.def     += v;
    if (k === 'heal')    r.heal    += v;
    if (k === 'counter') r.counter += v;
  });
  if (has('combo') && cards.length >= 3 && read.kinds[0] && read.kinds.every(k => k === read.kinds[0])) r.extra = 5;
  return r;
}

/** The machine's side of a turn, with what its trait adds on top of the cards. */
export function foeTally(cards, enemy) {
  const r = tally(cards);
  if (enemy.trait === 'armor') r.def  += 2;
  if (enemy.trait === 'regen') r.heal += 2;
  return r;
}

/**
 * One simultaneous exchange.
 * @returns {{ dmgFoe: number, dmgYou: number, healFoe: number, healYou: number }}
 */
export function resolve(you, foe) {
  const through = Math.max(0, you.atk - foe.def), foeHits = foe.atk + foe.pierce > 0;
  return {
    dmgFoe: through + you.pierce + (foeHits ? you.counter : 0) + (you.mirror ? Math.min(you.def, foe.atk) : 0) + you.extra,
    dmgYou: Math.max(0, foe.atk - you.def) + foe.pierce,
    healFoe: foe.heal,
    healYou: you.heal + Math.min(you.drain, through),
  };
}

/**
 * A reserve after one exchange. Damage and healing land together: a rest played in the same turn as a
 * lethal hit saves you (8 in reserve, 9 damage, 5 healed → 4 left), and the same holds for the machine.
 * Healing cannot lift the reserve above its maximum.
 */
export function settle(hp, max, dmg, heal) {
  return Math.max(0, Math.min(max, hp + heal - dmg));
}

// ── The run ──────────────────────────────────────────────────────────────────

const lvl = (perks, id) => perks?.[id] ?? 0;

export function playsPerTurn(mods)            { return BASE_PLAYS + (mods.includes('hand3') ? 1 : 0) + (mods.includes('hand4') ? 1 : 0); }
export function handSize(enemy)               { return HAND_SIZE - (enemy.trait === 'cut' ? 1 : 0); }
export function discardsPerShift(mods, perks) { return BASE_DISCARDS + (mods.includes('discard') ? 2 : 0) + lvl(perks, 'pack'); }
export function maxHp(mods, perks)            { return BASE_HP + (mods.includes('nerves') ? 6 : 0) + 3 * lvl(perks, 'tough'); }
export function reprimandLimit(perks)         { return BASE_REPRIMANDS + lvl(perks, 'union'); }
export function startTalons(perks)            { return 2 * lvl(perks, 'blat'); }

/** Coupons for a won duel: more if you kept your nerves. */
export function talonsFor(hpLeft, mods = []) { return 3 + Math.floor(hpLeft / 5) + (mods.includes('bonus') ? 2 : 0); }

/** The 16 cards every run starts with, a carbon paper and a ram among them; each level of «ОПЫТ» adds 2 to the two weakest. @returns {Card[]} */
export function starterDeck(perks) {
  const of = (t, values) => values.map(v => ({ t, v }));
  const deck = [...of('atk', [2, 3, 3, 4, 5]), ...of('def', [2, 3, 4, 5]), ...of('heal', [3, 4]),
                ...of('gear', [2, 3]), ...of('pierce', [3]), ...of('copy', [3]), ...of('ram', [2])];
  for (let k = 0; k < lvl(perks, 'skill'); k++) {
    for (const c of [...deck].sort((a, b) => a.v - b.v).slice(0, 2)) c.v += 2;
  }
  return deck;
}

/** A module you start with if «НАСЛЕДСТВО» is bought. */
export function startMods(perks, rnd = Math.random) {
  return lvl(perks, 'legacy') ? [shuffle(MODS.filter(m => !m.needs && m.id !== 'hand3'), rnd)[0].id] : [];
}

export function shuffle(arr, rnd = Math.random) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** A card's price goes by its number; the kinds whose number is small by nature are priced apart. */
const cardPrice = c => c.t === 'amp' ? 2 + c.v : c.t === 'ram' ? 3
                     : (c.v <= 5 ? 2 : c.v <= 7 ? 3 : 4) + (c.t === 'pierce' || c.t === 'drain' ? 1 : 0);
const SHOP_VALUES = { pierce: [3, 6], counter: [6, 9], ram: [2, 4], amp: [1, 2] };

/**
 * Three things on the supply manager's shelf: two strong cards and, if any is left, one module.
 * @returns {({ kind: 'card', card: Card, price: number } | { kind: 'mod', mod: object, price: number })[]}
 */
export function shopOffers(ownedMods, perks, rnd = Math.random) {
  const pool = { atk: 4, def: 3, heal: 2, gear: 2, pierce: 2, copy: 2, ram: 2, amp: 1 };
  if (lvl(perks, 'counter')) pool.counter = 2;
  if (lvl(perks, 'drain'))   pool.drain   = 2;
  const card = () => {
    const t = weighted(pool, rnd);
    const c = { t, v: randInt(...(SHOP_VALUES[t] ?? [5, 8]), rnd) };
    return { kind: 'card', card: c, price: cardPrice(c) };
  };
  const offers = [card(), card()];
  const mod = shuffle(MODS.filter(m => !ownedMods.includes(m.id) && (!m.needs || ownedMods.includes(m.needs))), rnd)[0];
  offers.push(mod && ownedMods.length < MOD_SLOTS ? { kind: 'mod', mod, price: mod.price } : card());
  return offers;
}

/** What swapping the goods costs: one coupon, and one more for every swap already made in this visit. */
export function rerollPrice(done) { return 1 + done; }

/** The weakest card of a deck — what a bot writes off (you pick yours by hand). Rams and overclocks are small by nature and stay. */
export function weakest(deck) {
  const plain = deck.filter(c => c.t !== 'ram' && c.t !== 'amp');
  return (plain.length ? plain : deck).reduce((a, c) => (c.v < a.v ? c : a));
}

// ── Between runs ─────────────────────────────────────────────────────────────

/** Permanent perks from the personnel office. The price grows by one with every level. */
export const PERKS = [
  { id: 'tough', max: 4, base: 2, color: [0.50, 0.10, 0.08] },
  { id: 'blat', max: 3, base: 2, color: [0.45, 0.35, 0.08] },
  { id: 'pack', max: 2, base: 3, color: [0.40, 0.38, 0.32] },
  { id: 'skill', max: 3, base: 3, color: [0.10, 0.30, 0.45] },
  { id: 'union', max: 1, base: 6, color: [0.55, 0.05, 0.05] },
  { id: 'counter', max: 1, base: 3, color: [0.75, 0.22, 0.02] },
  { id: 'drain', max: 1, base: 3, color: [0.45, 0.02, 0.22] },
  { id: 'legacy', max: 1, base: 5, color: [0.15, 0.40, 0.20] },
];

export function perkPrice(perk, perks) { return perk.base + lvl(perks, perk.id); }

/** Seniority for a finished run: a point per shift won, more for passing the commission. */
export function seniorityFor(wins, passed, quarter) {
  return wins + (passed ? 2 + quarter : 0);
}
