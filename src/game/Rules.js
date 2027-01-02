/**
 * Pure game rules — no rendering, no timing, no storage.
 *
 * A run is one quarter: eight shifts, each a duel against one of the machine's programs.
 * Every turn the machine shows the cards it is about to play, you answer with two cards from your hand
 * (three or four once you have bought the extra hands), in order, and both sides resolve at once. Whoever runs out of reserve loses the shift.
 *
 * Three layers of growth:
 *   cards   — one of three face-down ones after every duel won, more from the supply manager; last for the run.
 *             Now and then one of them is stamped: the same card, with one more thing it does — and once
 *             in a long while one is gold: a card no deck has two of
 *   modules — toggles on the console, last for the run
 *   perks   — bought with seniority in the personnel office, last forever (see Save.js)
 */

/**
 * Eighteen kinds of card, and you do not meet them all at once.
 *
 * Plain — strike, shield, rest: the deck a quarter starts with holds nothing else.
 *
 * Special — they come in as the quarter goes on: a kind turns up (among the cards a beaten program drops
 * and on the supply manager's shelf) once shift number `from` is behind you; two of them also need a perk.
 * Three only make sense next to other cards:
 *   copy — carbon paper: repeats the card played before it (the one to its left); it has no number of its own
 *   ram  — strikes for its number plus all the shield you put up this turn
 *   amp  — overclock: every strike of yours is that much stronger until the shift ends
 * Two leave something behind them when the turn is over:
 *   guard — armour: a shield, and what the machine's strike has not eaten of it stands in the next turn too
 *   heat  — overheating: from now on the machine loses that much as every turn begins, shield or no shield,
 *           until the shift ends
 *
 * Rare — off the books, and stronger than a card has any right to be; a deck holds RARE_LIMIT of them at most:
 *   crowbar   — its number past the shield, and the machine's shield does not count at all this turn
 *   smoke     — a smoke break: the machine's strikes miss you this turn, and you rest for its number
 *   overload  — a huge strike that costs you OVERLOAD_BACKFIRE of your own reserve
 *   echo      — a strike that goes back on top of the stack, so it is in your hand again next turn
 *   jam       — every card of the machine is that much weaker this turn
 *   moonlight — a job on the side: coupons, and nothing else
 * @typedef {'atk'|'def'|'heal'|'gear'|'pierce'|'counter'|'drain'|'copy'|'ram'|'amp'|'guard'|'heat'
 *          |'crowbar'|'smoke'|'overload'|'echo'|'jam'|'moonlight'} CardType
 */
/**
 * `v` is what the card is worth; `plus` is the part of it added on top of the printed number (the machine's
 * traits do that), so a card with v 6 and plus 2 is printed as 4 and shown as 4 +2. `s` is the stamp on it,
 * if it has one (see STAMPS) — or what makes it a gold card. A card on the stack of a shift is a copy; `of`
 * is the card of the deck it stands for.
 * @typedef {{ t: CardType, v: number, plus?: number, hidden?: boolean, s?: Stamp, of?: Card }} Card
 */

/**
 * `suit` picks a colour from room.glb, `color` gives one directly (linear RGB); a rare card is printed on
 * black stock, so its colour is a bright one. A `blank` kind carries no number. Names are in src/i18n.
 */
export const TYPES = {
  atk:       { suit: 'r' },
  def:       { suit: 'b' },
  heal:      { suit: 'g' },
  gear:      { suit: 'y' },
  pierce:    { color: [0.22, 0.07, 0.42], from: 1 },
  counter:   { color: [0.75, 0.22, 0.02], from: 2, perk: 'counter' },
  drain:     { color: [0.45, 0.02, 0.22], from: 3, perk: 'drain' },
  copy:      { color: [0.02, 0.36, 0.40], from: 3, blank: true },
  ram:       { color: [0.33, 0.17, 0.05], from: 2 },
  amp:       { color: [0.80, 0.12, 0.45], from: 4 },
  guard:     { color: [0.16, 0.24, 0.34], from: 1 },
  heat:      { color: [0.66, 0.34, 0.02], from: 3 },
  crowbar:   { color: [0.55, 0.62, 0.72], rare: true },
  smoke:     { color: [0.85, 0.40, 0.10], rare: true },
  overload:  { color: [0.95, 0.14, 0.05], rare: true },
  echo:      { color: [0.10, 0.72, 0.80], rare: true, returns: true },
  jam:       { color: [0.35, 0.85, 0.40], rare: true },
  moonlight: { color: [0.92, 0.66, 0.12], rare: true },
};
/** The kinds that count as a strike for the overclock and the amplifier module. */
const STRIKES = new Set(['atk', 'echo']);

/**
 * Stamps. A card of any plain or special kind may carry one: it is the same card, with one more thing it
 * does. A stamped card is a find — now and then one is among the three a beaten program drops, now and
 * then the supply manager has one, dearer than the same card without it.
 *   rush   — «срочно»: takes no place in the turn: it goes down on top of the cards you may play
 *   named  — «именная»: always in the hand a shift starts with, and always worth NAMED_BONUS more than it says
 *   tenure — «выслуга»: its number grows by one, for good, every time it is played
 *   piece  — «сдельная»: a coupon every time it is played
 *   link   — «связка»: the card after it is LINK_BONUS stronger
 * `not` lists the kinds a stamp is not put on: it would do nothing there, or far too much (an overclock
 * that grows with every play, an overheating twice as hot). `w` is how often it turns up next to the others. `color` is the mark's own,
 * a bright one: it is printed on a corner of the card inked black, for every kind of card has a colour
 * already. Names are in src/i18n, the marks in CardArt.js.
 *
 * Gold cards are one step above: the same card again, printed on gold foil that catches the light, with a
 * property no stamp comes near. It stands where a stamp would (a card is stamped or gold, never both), and
 * a deck holds GOLD_LIMIT of them. They are found the way stamped cards are, far more seldom, and the
 * supply manager keeps one under the counter now and then — for a price worth saving up for.
 *   twice   — «в двух экземплярах»: it works twice
 *   eternal — «вечная»: played, it goes back on top of the stack — it is in your hand again next turn,
 *             and ETERNAL_GROWTH stronger, until the shift ends. It is printed on strikes alone: a shield
 *             that comes back every turn and grows is a wall nothing gets over (the model: three quarters
 *             passed in five with one from the start), and a strike that only comes back is worth nothing —
 *             it keeps a better card out of the hand
 *   plan    — «пятилетка»: a turn it is part of takes as many cards as the table has places
 *   accept  — «акт приёмки»: if the machine is left with ACCEPT_AT of reserve or less after a turn it was
 *             played in, the shift is won
 * What one of them is worth, on a model of two players (a first-night one and one who tries every play)
 * who pass a quarter in 22 % and 53 % of the tries: with a strike of 5 made gold from the first shift on it
 * is about 41/70 % for «в двух экземплярах», 49/65 % for «вечная», 50/77 % for «пятилетка» and 33/67 % for
 * «акт приёмки» — the strongest stamp, «срочно», gives 35/67 %. Found as they are found (a deck that passes
 * a quarter has one in four cases out of ten), they move the whole game by three points: 25 % and 56 %.
 * @typedef {'rush'|'named'|'tenure'|'piece'|'link'|'twice'|'eternal'|'plan'|'accept'} Stamp
 */
/** The mark of a gold card is pale: gold on gold foil would be lost. */
const GILT = [1.00, 0.93, 0.68];
export const STAMPS = {
  rush:    { color: [0.95, 0.16, 0.10], w: 2 },
  named:   { color: [0.28, 0.55, 1.00], w: 3, not: ['amp', 'heat'] },
  tenure:  { color: [0.25, 0.85, 0.32], w: 3, not: ['amp', 'heat'] },
  piece:   { color: [1.00, 0.68, 0.10], w: 3 },
  link:    { color: [0.80, 0.42, 1.00], w: 3, not: ['gear', 'amp', 'heat'] },
  twice:   { color: GILT, gold: true, w: 3, not: ['amp', 'heat'] },
  eternal: { color: GILT, gold: true, w: 3, not: ['def', 'guard', 'heal', 'gear', 'amp', 'heat'] },
  plan:    { color: GILT, gold: true, w: 2 },
  accept:  { color: GILT, gold: true, w: 2 },
};
export const LINK_BONUS = 2, NAMED_BONUS = 2;
export const GOLD_LIMIT = 1;            // gold cards a deck may hold
export const ACCEPT_AT  = 8;            // the reserve an «акт приёмки» writes the machine off at
export const ETERNAL_GROWTH = 2;       // what a «вечная» gains every time it is played, until the shift ends
/** The number a stamp's wording carries, if it has one. */
export const stampBonus = s => ({ link: LINK_BONUS, named: NAMED_BONUS, plan: TABLE, accept: ACCEPT_AT, eternal: ETERNAL_GROWTH })[s];
/** Whether a card of kind `t` may carry the stamp `s`: rare cards and carbon paper take none. */
export const stampable = (t, s) => !TYPES[t].rare && !TYPES[t].blank && !STAMPS[s].not?.includes(t);
export const isGold = card => !!STAMPS[card.s]?.gold;
export const goldCount = deck => deck.filter(isGold).length;

export const HAND_SIZE       = 5;
export const BASE_PLAYS      = 2;
export const BASE_DISCARDS   = 2;
export const BASE_HP         = 20;
export const BASE_REPRIMANDS = 3;
export const MOD_SLOTS       = 6;
export const SHIFTS          = 8;
export const TABLE           = 4;       // places for your cards on the table: no turn takes more, whatever the cards
export const MIN_DECK        = 8;
export const SCRAP_PRICE     = 2;
export const PRIZES          = 3;       // face-down cards a beaten program drops; you pick one of them, blind
export const DOORS           = 3;       // doors in the corridor between two shifts: behind each a program of its own
export const RARE_LIMIT      = 2;       // rare cards a deck may hold
export const OVERLOAD_BACKFIRE = 3;     // what an overload costs you

// ── The machine ──────────────────────────────────────────────────────────────

/**
 * Traits make each program play differently: armor (+2 shield a turn), triple (three cards a turn),
 * regen (+2 reserve a turn), grow (cards get stronger each turn), hidden (one card face down),
 * cut (your hand is 4), pierce (plays piercing cards), rage (strikes +2 below half reserve).
 * Their wording, like every other text, is in src/i18n.
 */
/**
 * `w` are draw weights per card type, `dv` shifts card values for programs whose trait already hits hard.
 * `since` is the first shift a program may turn up on: the ones that only make a duel sharper come early,
 * the ones that wear you down wait for the second half of the quarter. A trait that is as good as extra
 * reserve (a shield or a rest every turn) comes with less reserve of its own — `hs` scales it.
 */
const FIRST = { id: 'ledger', trait: null, w: { atk: 5, def: 3 } };
const BOSS  = { id: 'committee', trait: 'triple', w: { atk: 5, def: 4, heal: 2, gear: 2 }, dv: -1 };
const PROGRAMS = [
  { id: 'inspection', trait: 'hidden', since: 2, w: { atk: 5, def: 3, heal: 1, gear: 2 } },
  { id: 'layoffs', trait: 'cut',    since: 2, w: { atk: 5, def: 3, heal: 1, gear: 1 } },
  { id: 'crunch', trait: 'triple', since: 2, w: { atk: 6, def: 2, gear: 1 }, dv: -1 },
  { id: 'stocktake', trait: 'pierce', since: 3, w: { atk: 3, pierce: 3, def: 3, heal: 1 } },
  { id: 'deadline', trait: 'rage',   since: 3, w: { atk: 6, def: 2, heal: 1, gear: 1 } },
  { id: 'optimizer', trait: 'grow',   since: 4, w: { atk: 5, def: 3, heal: 1 }, dv: -1 },
  { id: 'audit', trait: 'armor',  since: 5, w: { atk: 5, def: 2, heal: 1 }, hs: 0.75 },
  { id: 'service', trait: 'regen',  since: 5, w: { atk: 6, def: 2 }, hs: 0.75 },
];

/**
 * Reserve and card values by shift, for the first quarter. Only the first shift is there to be won. From
 * the second on the machine hits half as hard again — a careless player loses it now and then, a careful
 * one leaves it with under half the reserve — and every shift after that asks a little more. The climb is
 * in what the machine's cards are worth, not in its reserve: a duel should get sharper, not longer
 * (4 to 8 turns, the commission about 10). Tuned on a model of two players (a first-night one and one who
 * tries every play): they win the shifts of a quarter in about 100/94/87/81/66/57/54/37 % and
 * 100/100/99/97/91/85/78/57 % of the tries, and which doors they open moves that by a couple of points
 * at most. The commission has less reserve than the shift before it:
 * it plays three cards a turn, and since the mirror module sends back only half it has to be worn down by hand.
 * It is also where everything a deck has gathered by the end of a quarter tells, so it is the one that keeps
 * step with the cards: when armour and overheating came in, a quarter was passed five points more often
 * (24/55 % became 26/60 %), and four more of reserve for the commission (28 → 32) put that back.
 */
const TIERS = [
  { hp: 12, lo: 2, hi: 4 }, { hp: 14, lo: 3, hi: 6 }, { hp: 17, lo: 3, hi: 6 }, { hp: 22, lo: 3, hi: 6 },
  { hp: 27, lo: 3, hi: 7 }, { hp: 31, lo: 3, hi: 8 }, { hp: 35, lo: 4, hi: 8 }, { hp: 32, lo: 5, hi: 9 },
];

/**
 * A program as it stands on shift `shift` (from 0) of a quarter: the shift sets its reserve and what its
 * cards are worth, so the same program is a harder one the later you walk in on it. Each next quarter
 * gives a fifth more reserve and stronger cards (the top value first, then the bottom one).
 */
function programAt(p, shift, quarter) {
  const q = Math.max(0, quarter - 1), tier = TIERS[shift];
  return {
    id: p.id, trait: p.trait, w: p.w,
    hp: Math.round(tier.hp * (p.hs ?? 1) * (1 + 0.2 * q)),
    lo: Math.max(1, tier.lo + (p.dv ?? 0) + Math.floor(q / 2)), hi: Math.max(2, tier.hi + (p.dv ?? 0) + Math.ceil(q / 2)),
  };
}

/**
 * The doors of the corridor before shift `shift` (from 0): the programs you may walk in on. The first
 * shift and the last have one door each — the plain program and the commission. Between them there are
 * DOORS of them: programs not yet met this quarter, none before its own shift (see `since`), at random.
 * Two of the eight are never met; the ones you pass by may be behind a door again later, and stronger.
 * @param {string[]} met  ids of the programs already played this quarter
 */
export function doorChoices(shift, met = [], quarter = 1, rnd = Math.random) {
  if (shift <= 0)          return [programAt(FIRST, 0, quarter)];
  if (shift >= SHIFTS - 1) return [programAt(BOSS, SHIFTS - 1, quarter)];
  const fit = shuffle(PROGRAMS.filter(p => p.since <= shift + 1 && !met.includes(p.id)), rnd);
  return fit.slice(0, DOORS).map(p => programAt(p, shift, quarter));
}

/** The program `id` as it stands on shift `shift` (from 0); null if there is none by that name. */
export function programOf(id, shift, quarter = 1) {
  const p = [FIRST, BOSS, ...PROGRAMS].find(x => x.id === id);
  return p ? programAt(p, Math.max(0, Math.min(SHIFTS - 1, shift)), quarter) : null;
}

/** The eight programs of a quarter as someone who opens a door without looking meets them. */
export function makeEnemies(quarter = 1, rnd = Math.random) {
  const out = [];
  for (let shift = 0; shift < SHIFTS; shift++) {
    const doors = doorChoices(shift, out.map(e => e.id), quarter, rnd);
    out.push(doors[Math.floor(rnd() * doors.length)]);
  }
  return out;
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
 * Carbon paper takes the kind of the card before it and that card's printed number;
 * played first it copies nothing and is worth nothing. Sheets laid one after another add up, as boosts do:
 * the second sheet repeats the card and the copy before it — twice the number — the third four times. An overclock card is never boosted — it raises
 * `power` by exactly its number, and strikes after it (this turn and every later one, echoes included) get that much.
 * A ram adds the whole turn's shield, wherever the shields stand in the order.
 * A card stamped «связка» hands LINK_BONUS on to the card after it, the way a boost would — and does its own work too;
 * one stamped «именная» is worth NAMED_BONUS more wherever it stands. A gold card «в двух экземплярах» works
 * twice: whatever it comes to, with every bonus it took, counts double (a ram's share of the shield too).
 * The first `shock` cards work once more on top of that (see shockOf) — an overclock card among them too.
 * An overheating card is like an overclock one: never boosted, worth exactly its number. An armour card is
 * a shield in every way — boosted as one, and part of what a ram strikes with, as is the armour still
 * standing from the turns before (`kept`).
 * `idle` marks the cards that do nothing where they stand: carbon paper with nothing to its left, and a
 * boost with no card after it to take it.
 * @param {Card[]} cards
 * @param {string[]} [mods]
 * @param {number} [power]  overclock gathered in the turns before
 * @param {number} [shock]  how many of the first cards work once more
 * @param {number} [kept]   armour left standing from the turns before (see guardLeft)
 * @returns {{ kinds: (CardType|null)[], worth: number[], power: number, idle: boolean[] }}
 */
export function reading(cards, mods = [], power = 0, shock = 0, kept = 0) {
  const has = id => mods.includes(id);
  const kinds = [], base = [];
  const times = cards.map((c, i) => (c.s === 'twice' ? 2 : 1) + (i < shock ? 1 : 0));
  cards.forEach((c, i) => {
    if (c.t !== 'copy') { kinds.push(c.t); base.push(c.v); return; }
    const k = i ? kinds[i - 1] : null;
    kinds.push(k);
    base.push(k ? base[i - 1] * (cards[i - 1].t === 'copy' ? 2 : 1) : 0);
  });
  let bonus = 0, waiting = [];
  const idle = kinds.map(k => !k);
  const worth = cards.map((c, i) => {
    const k = kinds[i];
    if (!k) return 0;
    if (k === 'amp' || k === 'heat') { if (k === 'amp') power += base[i] * times[i]; return base[i] * times[i]; }
    let v = base[i] + (i === 0 && has('first') ? 2 : 0) + (c.s === 'named' ? NAMED_BONUS : 0);
    if (k === 'gear') { bonus += v * times[i]; waiting.push(i); return v * times[i]; }
    v += bonus;
    waiting = [];                       // the boosts before this card have found their card
    if (!has('fuse')) bonus = 0;
    if (c.s === 'link') bonus += LINK_BONUS;
    if (STRIKES.has(k)) v += power + (has('boost') ? 1 : 0);
    if (k === 'heal' && has('thermos')) v += 2;
    return v * times[i];
  });
  const shield = (has('ground') ? 1 : 0) + kept + worth.reduce((a, v, i) => a + (kinds[i] === 'def' || kinds[i] === 'guard' ? v : 0), 0);
  kinds.forEach((k, i) => { if (k === 'ram') worth[i] += shield * times[i]; });
  for (const i of waiting) idle[i] = true;
  return { kinds, worth, power, idle };
}

/**
 * What each card is really worth when played in this order: boosts from the cards before it, from modules
 * and from the overclock are counted in. A boost card's own entry is how much it hands on.
 * @param {Card[]} cards
 * @param {string[]} [mods]
 * @param {number} [power]
 * @param {number} [shock]
 * @param {number} [kept]
 * @returns {number[]}
 */
export function effective(cards, mods = [], power = 0, shock = 0, kept = 0) {
  return reading(cards, mods, power, shock, kept).worth;
}

/**
 * What a set of cards adds up to, in play order. `power` in the result is the overclock after these cards.
 * The rare kinds leave their own marks: `breach` (the other side's shield does not count), `dodge` (its
 * strikes miss), `self` (damage you do to yourself), `jam` (each of its cards is that much weaker) and
 * `talons` (coupons earned on the spot — a card stamped «сдельная» earns one as well).
 * `guard` is the armour standing this turn — what was `kept` and what these cards add; all of it is in `def`
 * too. `heat` is what these cards add to the machine's overheating.
 * @param {Card[]} cards
 * @param {string[]} [mods]
 * @param {number} [power]
 * @param {number} [shock]  how many of the first cards work once more (see shockOf)
 * @param {number} [kept]   armour left standing from the turns before (see guardLeft)
 */
export function tally(cards, mods = [], power = 0, shock = 0, kept = 0) {
  const has = id => mods.includes(id);
  const read = reading(cards, mods, power, shock, kept);
  const r = { atk: 0, pierce: 0, def: (has('ground') ? 1 : 0) + kept, heal: has('kettle') ? 1 : 0, drain: 0, counter: 0,
              extra: 0, mirror: has('mirror'), power: read.power, breach: false, dodge: false, self: 0, jam: 0, talons: 0,
              guard: kept, heat: 0 };
  read.kinds.forEach((k, i) => {
    const v = read.worth[i];
    if (k === 'atk' || k === 'ram' || k === 'echo') r.atk += v;
    if (k === 'drain')     { r.atk += v; r.drain += v; }
    if (k === 'pierce')    r.pierce  += v;
    if (k === 'def')       r.def     += v;
    if (k === 'guard')     { r.def += v; r.guard += v; }
    if (k === 'heat')      r.heat    += v;
    if (k === 'heal')      r.heal    += v;
    if (k === 'counter')   r.counter += v;
    if (k === 'crowbar')   { r.pierce += v; r.breach = true; }
    if (k === 'smoke')     { r.heal += v; r.dodge = true; }
    if (k === 'overload')  { r.atk += v; r.self += OVERLOAD_BACKFIRE; }
    if (k === 'jam')       r.jam     += v;
    if (k === 'moonlight') r.talons  += v;
    if (cards[i].s === 'piece') r.talons += 1;
  });
  if (has('combo') && cards.length >= 3 && read.kinds[0] && read.kinds.every(k => k === read.kinds[0])) r.extra = 5;
  return r;
}

/**
 * The machine's cards as they play against `jam` points of interference: each is that much weaker (never
 * below nothing). The printed number stays, the loss goes into `plus` — so it shows as 5 -2.
 * @param {Card[]} cards
 * @returns {Card[]}
 */
export function jammed(cards, jam = 0) {
  if (!jam) return cards;
  return cards.map(c => { const v = Math.max(0, c.v - jam); return { ...c, v, plus: (c.plus ?? 0) - (c.v - v) }; });
}

/**
 * The machine's side of a turn, with what its trait adds on top of the cards.
 * @param {number} [jam]  interference from your side: `tally(yours).jam`; the trait's own bonus is not a card and stays
 */
export function foeTally(cards, enemy, jam = 0) {
  const r = tally(jammed(cards, jam));
  if (enemy.trait === 'armor') r.def  += 2;
  if (enemy.trait === 'regen') r.heal += 2;
  return r;
}

/**
 * What the mirror module sends back: half of the strike your shield stopped, rounded down. All of it made
 * a shield the best strike in the game — one could sit behind it for a whole quarter.
 */
export function mirrored(you, foe) {
  return you.mirror ? Math.floor(Math.min(you.def, foe.atk) / 2) : 0;
}

/**
 * One simultaneous exchange.
 * @returns {{ dmgFoe: number, dmgYou: number, healFoe: number, healYou: number }}
 */
export function resolve(you, foe) {
  const through = Math.max(0, you.atk - (you.breach ? 0 : foe.def)), foeHits = foe.atk + foe.pierce > 0;
  return {
    dmgFoe: through + you.pierce + (foeHits ? you.counter : 0) + mirrored(you, foe) + you.extra,
    dmgYou: (you.dodge ? 0 : Math.max(0, foe.atk - you.def) + foe.pierce) + you.self,
    healFoe: foe.heal,
    healYou: you.heal + Math.min(you.drain, through),
  };
}

/**
 * «Бронь»: what is left of your armour when the turn is counted, to stand in the next one. The machine's
 * strike eats the plain shield first — it would be gone anyway — and the armour after it; a strike that
 * goes past the shield leaves it whole, and so does a turn the machine misses.
 * @param {ReturnType<typeof tally>} you
 * @param {ReturnType<typeof tally>} foe
 */
export function guardLeft(you, foe) {
  return Math.min(you.guard, Math.max(0, you.def - (you.dodge ? 0 : foe.atk)));
}

/**
 * «Перегрев»: the machine's reserve once a turn has begun — it has lost what was stoked up, whatever its
 * shield, and a rest it has not taken yet does not help. At nothing, the shift is won before it moves.
 */
export function overheated(foeHp, heat) { return Math.max(0, foeHp - heat); }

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
/**
 * Whether `card` may go down next to the cards already `laid`: a card stamped «срочно» takes none of the
 * plays of a turn, and a turn the gold «пятилетка» is part of takes a card for every place — but the table
 * has TABLE places and no more.
 * @param {Card} card
 * @param {Card[]} laid
 */
export function mayPlay(card, laid, mods) {
  const plays = card.s === 'plan' || laid.some(c => c.s === 'plan') ? TABLE : playsPerTurn(mods);
  return laid.length < TABLE && (card.s === 'rush' || laid.filter(c => c.s !== 'rush').length < plays);
}
/** The cards of `laid` that may still lie there, in order: what is left of a turn once a card has been taken back from it. */
export function stillPlayed(laid, mods) {
  const keep = [];
  for (const c of laid) if (mayPlay(c, keep, mods)) keep.push(c);
  return keep;
}
/** Whether a card, once played, goes back on top of the stack instead of out of the shift: an echo does, and the gold «вечная». */
export const comesBack = card => !!TYPES[card.t].returns || card.s === 'eternal';
/**
 * Whether the turn in which `played` went down ends the shift by an «акт приёмки»: the machine is still
 * standing, on ACCEPT_AT of reserve or less, and the gold card was among them.
 * @param {Card[]} played
 * @param {number} foeHp  the machine's reserve once the turn is counted
 */
export const accepted = (played, foeHp) => foeHp > 0 && foeHp <= ACCEPT_AT && played.some(c => c.s === 'accept');
export function handSize(enemy)               { return HAND_SIZE - (enemy.trait === 'cut' ? 1 : 0); }
export function discardsPerShift(mods, perks) { return BASE_DISCARDS + (mods.includes('discard') ? 2 : 0) + lvl(perks, 'pack'); }
export function maxHp(mods, perks)            { return BASE_HP + (mods.includes('nerves') ? 6 : 0) + 3 * lvl(perks, 'tough'); }
export function reprimandLimit(perks)         { return BASE_REPRIMANDS + lvl(perks, 'union'); }
export function startTalons(perks)            { return 2 * lvl(perks, 'blat'); }

/**
 * «Ударник»: how many cards of the turn work once more. It is the first turn of a shift that has a card in
 * it — `fresh` is true until then — and SHOCK_CARDS of its cards, from the left: the first card you play.
 * @param {boolean} fresh  no card of yours has been played in this shift yet
 */
export function shockOf(perks, fresh) { return fresh && lvl(perks, 'shock') ? SHOCK_CARDS : 0; }

/** Coupons for a won duel: more if you kept your nerves. */
export function talonsFor(hpLeft, mods = []) { return 3 + Math.floor(hpLeft / 5) + (mods.includes('bonus') ? 2 : 0); }

/**
 * The 16 cards every run starts with — strikes, shields, rests and two boosts to put in front of them; the
 * other kinds have to be won. Each level of «ОПЫТ» adds 2 to the two weakest.
 * @returns {Card[]}
 */
export function starterDeck(perks) {
  const of = (t, values) => values.map(v => ({ t, v }));
  const deck = [...of('atk', [3, 3, 4, 4, 5, 5, 6]), ...of('def', [3, 3, 4, 4, 5]), ...of('heal', [4, 5]), ...of('gear', [2, 3])];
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

// ── New cards: what a beaten program drops and what the supply manager sells ──

/**
 * The stack a shift is played from (dealt from its end): the deck shuffled, the cards stamped «именная» on
 * top of it — they are in the first hand. Each card of the stack is a copy that remembers the card of the deck.
 * @param {Card[]} deck
 * @returns {Card[]}
 */
export function stackOf(deck, rnd = Math.random) {
  const pile = shuffle(deck.map(c => ({ ...c, of: c })), rnd);
  return [...pile.filter(c => c.s !== 'named'), ...pile.filter(c => c.s === 'named')];
}

/**
 * The cards just played that are stamped «выслуга» grow by one — on the stack and in the deck, so for good.
 * The gold «вечная» grows too, by ETERNAL_GROWTH, but only on the stack: it is back to its number when the next shift begins.
 * @param {Card[]} played
 * @returns {Card[]} the ones that grew
 */
export function served(played) {
  const grown = played.filter(c => c.s === 'tenure' || c.s === 'eternal');
  for (const c of grown) { if (c.s === 'eternal') c.v += ETERNAL_GROWTH; else { c.v++; if (c.of) c.of.v++; } }
  return grown;
}

export const isRare = card => !!TYPES[card.t].rare;
export const rareCount = deck => deck.filter(isRare).length;
const RARES = Object.keys(TYPES).filter(k => TYPES[k].rare);

/**
 * The kinds (rare ones aside) that may turn up once shift number `stage` is behind you: the plain ones
 * always, a special one from its own shift on — and only with its perk, if it needs one.
 * @param {number} stage  1 after the first shift … SHIFTS - 1 before the commission
 * @returns {CardType[]}
 */
export function kindsOpen(stage, perks) {
  return Object.keys(TYPES).filter(k => {
    const type = TYPES[k];
    return !type.rare && (type.from ?? 0) <= stage && (!type.perk || lvl(perks, type.perk) > 0);
  });
}

/**
 * The numbers a new card may carry, by kind; any other kind goes from 5 to 8.
 *
 * Armour and overheating are small by nature, like an overclock: what they do goes on after the turn. On
 * the model (a first-night player and one who tries every play; they passed a quarter in 24 % and 53 % of
 * the tries when these numbers were taken) one such card in the deck from the first shift gives: an
 * overheating of 1 — 28/57 %, of 2 — 38/66 % (an overclock of 2: 31/64 %); an armour of 3 — 26/58 %, of 5 —
 * 32/62 %, of 6 — 35/66 % (a shield of 5: 28/56 %, a rest of 6: 28/62 %). An overheating of 3 would be
 * 46/72 %: there is none.
 */
const VALUES = { gear: [2, 5], pierce: [3, 6], counter: [6, 9], ram: [2, 4], amp: [1, 2], guard: [3, 6], heat: [1, 2],
                 crowbar: [3, 5], smoke: [3, 5], overload: [9, 12], echo: [3, 5], jam: [2, 3], moonlight: [2, 3] };
/** A number from the kind's range; `top` (0..1) cuts the range off from above — early prizes are modest. */
function valueOf(t, rnd, top = 1) {
  if (TYPES[t].blank) return 0;
  const [lo, hi] = VALUES[t] ?? [5, 8];
  return lo + Math.min(hi - lo, Math.floor(rnd() * top * (hi - lo + 1)));
}

/**
 * Stamps come in after the second shift. By stage: the chance that a card a beaten program drops is a
 * stamped one; a card on the supply manager's shelf is one with STAMP_SHOP_ODDS, and costs STAMP_PRICE more.
 */
const STAMP_FROM = 2, STAMP_ODDS = [0, 0, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4], STAMP_SHOP_ODDS = 0.3;
export const STAMP_PRICE = 2;
/** The stamps (or, with `gold`, the gold properties) that go on a card of kind `t`, with their weights. */
function fitting(t, gold) {
  const fit = {};
  for (const s of Object.keys(STAMPS)) if (!STAMPS[s].gold === !gold && stampable(t, s)) fit[s] = STAMPS[s].w;
  return fit;
}
/** The card as it is, or — with the chance `odds` — the same card with a stamp that goes on its kind. A card that has a stamp keeps it. */
export function stamped(card, odds, rnd = Math.random) {
  if (card.s || !(rnd() < odds)) return card;
  const fit = fitting(card.t, false);
  return Object.keys(fit).length ? { ...card, s: weighted(fit, rnd) } : card;
}
/** Whether a card of this kind can be a gold one at all: a rare card and carbon paper cannot. */
export const gildable = card => Object.keys(fitting(card.t, true)).length > 0;
/** The same card as a gold one, with a property that goes on its kind; a stamp it had is gone. */
export function gilded(card, rnd = Math.random) {
  const fit = fitting(card.t, true);
  return Object.keys(fit).length ? { ...card, s: weighted(fit, rnd) } : card;
}
/**
 * Gold cards, while the deck has room for one. By stage: the chance that one of the three cards a beaten
 * program drops is gold; from GOLD_SHOP_FROM on the supply manager has one under the counter with
 * GOLD_SHOP_ODDS, GOLD_PRICE dearer than the same card on plain paper.
 */
const GOLD_ODDS = [0, 0, 0.08, 0.12, 0.16, 0.20, 0.24, 0.28];
const GOLD_SHOP_FROM = 3, GOLD_SHOP_ODDS = 0.25;
export const GOLD_PRICE = 8;

/** By stage: the chance that one of the three cards a beaten program drops is a rare one. */
const RARE_ODDS = [0, 0, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75];
/** From this stage on the supply manager now and then has a rare card under the counter. */
const RARE_SHOP_FROM = 3, RARE_SHOP_ODDS = 0.3, RARE_PRICE = 6;

/**
 * The cards a beaten program drops, face down: you pick one, blind, and it is yours. Three different kinds;
 * the ones that have only just come in are the likeliest, the plain ones the least. Now and then, while the
 * deck has room for it, one of the three is rare — one the deck does not hold yet, if there is such a kind.
 * @param {number} stage  the number of the shift just won
 * @param {Card[]} [deck]
 * @returns {Card[]}
 */
export function prizeCards(stage, deck = [], perks = {}, rnd = Math.random) {
  const pool = {};
  for (const k of kindsOpen(stage, perks)) {
    const from = TYPES[k].from ?? 0;
    pool[k] = !from ? 1 : from === stage ? 4 : 2;
  }
  const kinds = [];
  while (kinds.length < PRIZES && Object.keys(pool).length) {
    const k = weighted(pool, rnd);
    kinds.push(k);
    delete pool[k];
  }
  if (rareCount(deck) < RARE_LIMIT && rnd() < (RARE_ODDS[stage] ?? 0)) {
    const fresh = RARES.filter(k => !deck.some(c => c.t === k)), from = fresh.length ? fresh : RARES;
    kinds[Math.floor(rnd() * kinds.length)] = from[Math.floor(rnd() * from.length)];
  }
  const top = 0.3 + 0.5 * Math.min(1, stage / (SHIFTS - 1));
  const cards = kinds.map(t => stamped({ t, v: valueOf(t, rnd, TYPES[t].rare ? 1 : top) }, STAMP_ODDS[stage] ?? 0, rnd));
  if (goldCount(deck) < GOLD_LIMIT && rnd() < (GOLD_ODDS[stage] ?? 0)) {
    const fit = cards.filter(gildable);
    if (fit.length) { const c = fit[Math.floor(rnd() * fit.length)]; cards[cards.indexOf(c)] = gilded(c, rnd); }
  }
  return shuffle(cards, rnd);
}

/**
 * «Глаз-алмаз»: which of the cards a beaten program has dropped lie face up — EYE_SHOWN of them, any, a gold
 * one or a rare one as likely as the plainest. None without the award.
 * @param {Card[]} cards
 * @returns {number[]}  their places among `cards`
 */
export function prizeShown(cards, perks, rnd = Math.random) {
  return lvl(perks, 'eye') ? shuffle(cards.map((_, i) => i), rnd).slice(0, EYE_SHOWN).sort() : [];
}

/**
 * «Личный штамп»: SEAL_CHOICES cards of the deck, each with a stamp it could carry — the one you pick keeps
 * it for the quarter. The stamps are different, and so are the kinds of the cards where the deck has enough
 * of them; of a kind it is the strongest card without a mark.
 * @param {Card[]} deck
 * @returns {{ card: Card, stamp: string }[]}  `card` is the card of the deck itself
 */
export function sealChoices(deck, rnd = Math.random) {
  const out = [];
  for (const s of shuffle(Object.keys(STAMPS).filter(k => !STAMPS[k].gold), rnd)) {
    if (out.length >= SEAL_CHOICES) break;
    const fit = deck.filter(c => !c.s && stampable(c.t, s) && !out.some(o => o.card === c));
    const fresh = fit.filter(c => !out.some(o => o.card.t === c.t)), from = fresh.length ? fresh : fit;
    if (!from.length) continue;
    const kinds = [...new Set(from.map(c => c.t))], k = kinds[Math.floor(rnd() * kinds.length)];
    out.push({ card: from.filter(c => c.t === k).reduce((a, c) => (c.v > a.v ? c : a)), stamp: s });
  }
  return out;
}

/** A card's price goes by its number; the kinds whose number is small by nature are priced apart, a rare one costs what it costs, and a stamp — or the gold — is paid for on top. */
export const cardPrice = c => (TYPES[c.t].rare ? RARE_PRICE : c.t === 'amp' || c.t === 'heat' ? 2 + c.v : c.t === 'ram' || c.t === 'copy' ? 3
                            : (c.v <= 5 ? 2 : c.v <= 7 ? 3 : 4) + (c.t === 'pierce' || c.t === 'drain' || c.t === 'guard' ? 1 : 0))
                            + (isGold(c) ? GOLD_PRICE : c.s ? STAMP_PRICE : 0);
const SHOP_WEIGHT = { atk: 4, def: 3, heal: 2, amp: 1, heat: 1 };

/**
 * Three things on the supply manager's shelf: two strong cards and, if any is left, one module. The cards
 * are of the kinds that are open by now (see kindsOpen); late in the quarter one of them may be a rare one,
 * if the deck has room for it, and from the second shift on a card may be a stamped one. Now and then the
 * first of them is a gold card from under the counter, if the deck has none.
 * With the award «свой человек» there is always a stamped card among them, and everything costs STORE_OFF less.
 * @param {number} [stage]  the number of the shift just won
 * @param {Card[]} [deck]
 * @returns {({ kind: 'card', card: Card, price: number } | { kind: 'mod', mod: object, price: number })[]}
 */
export function shopOffers(ownedMods, perks, stage = SHIFTS, deck = [], rnd = Math.random) {
  const pool = {};
  for (const k of kindsOpen(stage, perks)) pool[k] = SHOP_WEIGHT[k] ?? 2;
  const offer = t => {
    const c = stamped({ t, v: valueOf(t, rnd) }, stage >= STAMP_FROM ? STAMP_SHOP_ODDS : 0, rnd);
    return { kind: 'card', card: c, price: cardPrice(c) };
  };
  const card = () => offer(weighted(pool, rnd));
  const offers = [card(), card()];
  if (stage >= RARE_SHOP_FROM && rareCount(deck) < RARE_LIMIT && rnd() < RARE_SHOP_ODDS) {
    offers[1] = offer(RARES[Math.floor(rnd() * RARES.length)]);
  }
  if (stage >= GOLD_SHOP_FROM && goldCount(deck) < GOLD_LIMIT && rnd() < GOLD_SHOP_ODDS) {
    const kinds = Object.keys(pool).filter(k => gildable({ t: k })), own = {};
    for (const k of kinds) own[k] = pool[k];
    if (kinds.length) { const t = weighted(own, rnd), c = gilded({ t, v: valueOf(t, rnd) }, rnd); offers[0] = { kind: 'card', card: c, price: cardPrice(c) }; }
  }
  const mod = shuffle(MODS.filter(m => !ownedMods.includes(m.id) && (!m.needs || ownedMods.includes(m.needs))), rnd)[0];
  offers.push(mod && ownedMods.length < MOD_SLOTS ? { kind: 'mod', mod, price: mod.price } : card());
  // «свой человек»: if no card on the shelf has a stamp, the last plain one that can take a stamp gets one —
  // from the first visit on. If none of them can (carbon paper, a rare card), a card that can comes in
  // place of one: of the carbon paper rather than of the rare card, and never of the gold one.
  if (lvl(perks, 'store') && !offers.some(o => o.kind === 'card' && o.card.s && !isGold(o.card))) {
    const takes = t => Object.keys(fitting(t, false)).length > 0, plain = offers.filter(x => x.kind === 'card' && !x.card.s);
    let o = plain.filter(x => takes(x.card.t)).pop();
    if (!o && plain.length) {
      const fit = {};
      for (const k of Object.keys(pool)) if (takes(k)) fit[k] = pool[k];
      const t = weighted(fit, rnd);
      o = plain.filter(x => !isRare(x.card)).pop() ?? plain.pop();
      o.card = { t, v: valueOf(t, rnd) };
    }
    if (o) { o.card = stamped(o.card, 1, rnd); o.price = cardPrice(o.card); }
  }
  if (lvl(perks, 'store')) for (const o of offers) o.price = Math.max(1, o.price - STORE_OFF);     // …and all of it is cheaper
  return offers;
}

/**
 * What swapping the goods costs: one coupon, and one more for every swap already made in this visit. With
 * «свой человек» the first swap of a visit is free, and each one after it a coupon cheaper than it would be.
 */
export function rerollPrice(done, perks) { return Math.max(0, 1 + done - lvl(perks, 'store')); }

/** The weakest card of a deck — what a bot writes off (you pick yours by hand). Rams, overclocks, overheatings and rare cards are small by nature, carbon paper has no number at all: they stay. */
export function weakest(deck) {
  const plain = deck.filter(c => c.t !== 'ram' && c.t !== 'amp' && c.t !== 'heat' && !TYPES[c.t].blank && !isRare(c) && !isGold(c));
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

/**
 * Грамоты — awards. Dear, each is got once and for good, but only AWARD_SLOTS of those you hold go with you
 * into a quarter: which ones, you say in the personnel office before you walk in.
 *   eye   — «глаз-алмаз»: EYE_SHOWN of the three cards a beaten program drops lie face up (see prizeShown)
 *   seal  — «личный штамп»: before the first shift one of SEAL_CHOICES cards of your deck gets a stamp — you pick which (see sealChoices)
 *   store — «свой человек»: the supply manager's cards and modules are STORE_OFF cheaper, there is always a
 *           stamped card among them, and he swaps his goods a coupon cheaper — the first time for nothing
 *   shock — «ударник»: the first card you play in a shift works twice (see shockOf)
 * What one of them is worth, on the model of Rules' two players (a first-night one and one who tries every
 * play; with no award they pass a quarter in 24 % and 55 % of the tries): the eye 27/61 %, the stamp 34/64 %,
 * the friend in supply 43/69 %, the shock worker 47/72 %. Much less or much more did not do: with one card
 * face up the eye gave nothing, and so did the friend without his discount; a shock worker whose whole
 * first turn works twice passed three quarters in four. The perks are no weaker — two levels of «закалка»
 * make it 58/80 % — and they have to be: the second quarter is passed in 3 % and 16 % with nothing at all.
 */
export const AWARDS = [
  { id: 'eye',   price: 6,  color: [0.10, 0.42, 0.48] },
  { id: 'seal',  price: 8,  color: [0.32, 0.12, 0.48] },
  { id: 'store', price: 10, color: [0.45, 0.35, 0.08] },
  { id: 'shock', price: 12, color: [0.62, 0.10, 0.06] },
];
export const AWARD_SLOTS  = 2;
export const EYE_SHOWN    = 2;
export const SEAL_CHOICES = 3;
export const STORE_OFF    = 1;
export const SHOCK_CARDS  = 1;
/** The number an award's description has in it. */
export const awardBonus = id => ({ eye: EYE_SHOWN, seal: SEAL_CHOICES, store: STORE_OFF })[id];

/**
 * What you carry into a quarter from the personnel office: the perks and, each as a level of one, the
 * awards taken along — the first AWARD_SLOTS of `worn` that you do hold. The rules read both the same way.
 * @param {Record<string, number>} [perks]
 * @param {string[]} [held]  the awards you have
 * @param {string[]} [worn]  the ones you said you take along
 * @returns {Record<string, number>}
 */
export function carried(perks = {}, held = [], worn = []) {
  const out = { ...perks };
  for (const id of worn.filter(id => held.includes(id) && AWARDS.some(a => a.id === id)).slice(0, AWARD_SLOTS)) out[id] = 1;
  return out;
}

/** Seniority for a finished run: a point per shift won, more for passing the commission. */
export function seniorityFor(wins, passed, quarter) {
  return wins + (passed ? 2 + quarter : 0);
}
