import { Scene }       from './Scene.js';
import { Scene3D }     from '../gfx/Scene3D.js';
import { FontRu }      from '../gfx/FontRu.js';
import { GeomBuilder } from '../gfx/Geom.js';
import { W, H }        from '../gfx/Renderer.js';
import { mat4, quat, lerp, lerp3 } from '../math/m4.js';
import { Tweens, easeOut, linear } from '../game/Tween.js';
import { cardGeom }    from '../game/CardMesh.js';
import { Save }        from '../game/Save.js';
import { t }           from '../i18n/I18n.js';
import {
  HAND_SIZE, MOD_SLOTS, SHIFTS, MIN_DECK, SCRAP_PRICE, MOD_BY_ID,
  makeEnemies, starterDeck, startMods, startTalons, shuffle, enemyMove, tally, foeTally, resolve, settle, effective, reading, printed, TYPES,
  playsPerTurn, handSize, discardsPerShift, maxHp, reprimandLimit, talonsFor, shopOffers, rerollPrice, seniorityFor,
} from '../game/Rules.js';

/** Nodes that move, blink or change material at runtime (everything else is baked into one mesh). */
const DYNAMIC = /^(machine$|hand_card_|reader_card$|deck_top$|tablo_d?(norm|out)_\d_[a-g]$|btn_start$|key_7$|toggle_(\d|lamp_|nut_)|eye_[LR]$|pupil_|brow_|mouth_lamp_|reprimand_\d|hatch_slat_|hatch_bell$|hatch_reroll$|score_foe_eye_)/;

const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgecd', 7: 'abc', 8: 'abcdefg', 9: 'abfgcd', '-': 'g' };

/** Your cards lie flat on the table and are a quarter larger than the punch-card blank; the machine's are larger still. */
const HAND_SCALE = 1.25, PROGRAM_STEP = 0.25;
const FOE_SCALE = 1.5, FOE_STEP = 0.30;

/** The machine's face: brows tilt (radians, left brow; the right one mirrors) and lift (metres), pupils change colour. */
const MOODS = {
  calm:  { tilt: 0,     lift: 0,      pupil: 'lamp_amber' },
  angry: { tilt: -0.34, lift: -0.012, pupil: 'lamp_red' },
  hurt:  { tilt: 0.36,  lift: 0.012,  pupil: 'lamp_red' },
  glad:  { tilt: 0,     lift: 0.03,   pupil: 'lamp_green' },
  dead:  { tilt: 0,     lift: -0.085, pupil: 'lamp_off' },
};

/**
 * Where the machine's box stands and how it holds itself: `z` metres towards you (out of the shadow),
 * `lean` radians forward, `y` metres up. It looms when it is about to strike and backs into the dark to defend.
 */
const STANCE = {
  idle:   { z: 0,     lean: 0,     y: 0 },
  attack: { z: 0.24,  lean: 0.04,  y: 0 },
  mixed:  { z: 0.10,  lean: 0.03,  y: 0 },
  defend: { z: -0.26, lean: -0.03, y: 0 },
  heal:   { z: -0.14, lean: -0.05, y: -0.03 },
  dead:   { z: -0.30, lean: -0.14, y: -0.06 },
  glad:   { z: 0.34,  lean: 0.06,  y: 0.01 },
  away:   { z: -0.75, lean: 0,     y: 0 },
};
/** How far back it can go and how dark it gets there: the box is shaded by how close it stands. */
const FAR_Z = -0.30, NEAR_Z = 0.30, FAR_SHADE = 0.2;

/**
 * Every program is a different machine: casing colour, eye sizes (left, right), how the brows sit at rest
 * (tilt in radians, lift in metres) and how fast the reels idle.
 */
const PERSONAS = {
  ledger:     { body: [1.00, 1.00, 1.00], eyes: [1.00, 1.00], brow: 0,     browLift: 0,      spin: 1.3 },
  audit:      { body: [0.72, 0.88, 1.12], eyes: [0.78, 0.78], brow: -0.08, browLift: -0.010, spin: 0.8 },
  crunch:     { body: [1.22, 0.84, 0.68], eyes: [1.10, 1.10], brow: -0.14, browLift: 0,      spin: 3.5 },
  service:    { body: [0.78, 1.06, 0.84], eyes: [1.00, 1.00], brow: 0.14,  browLift: 0.010,  spin: 0.6 },
  optimizer:  { body: [1.06, 1.06, 0.78], eyes: [1.20, 0.72], brow: 0,     browLift: 0.005,  spin: 2.0 },
  inspection: { body: [0.84, 0.78, 1.02], eyes: [0.70, 0.70], brow: 0,     browLift: -0.030, spin: 1.0 },
  layoffs:    { body: [0.58, 0.60, 0.66], eyes: [0.90, 0.90], brow: -0.12, browLift: -0.015, spin: 1.0 },
  stocktake:  { body: [1.12, 1.00, 0.72], eyes: [0.85, 1.15], brow: 0.06,  browLift: 0,      spin: 1.6 },
  deadline:   { body: [1.28, 0.74, 0.58], eyes: [1.15, 1.15], brow: -0.20, browLift: 0,      spin: 4.5 },
  committee:  { body: [0.62, 0.50, 0.72], eyes: [1.25, 1.25], brow: -0.10, browLift: -0.010, spin: 0.9 },
};

/** Cards on the shelves behind the shutter are shown large; goods stand where the scene's shelf_slot_N markers say. */
const SHELF_CARD = 1.5;
/** The deck fanned out for a write-off: how far from your eyes, how wide, and the order of kinds. */
const PILE_DIST = 0.62, PILE_WIDTH = 0.96;
const PILE_ORDER = ['atk', 'pierce', 'drain', 'ram', 'counter', 'amp', 'def', 'heal', 'gear', 'copy'];

const AMBER = [255, 190, 90], GREY = [205, 210, 220], GREEN = [150, 240, 170], RED = [255, 110, 90];
const BLUE = [130, 185, 255], YELLOW = [255, 235, 120];

/**
 * Goods that are not cards. Like a card, each is built in the frame of its shelf marker:
 * x to your right, y towards you, -z up; the origin is where it stands.
 */
function moduleBox(color, m) {
  return new GeomBuilder()
    .box([0, 0, -0.07], [0.16, 0.12, 0.14], color)
    .box([0, 0.062, -0.078], [0.11, 0.004, 0.06], m.paper.color)
    .box([0, 0, -0.162], [0.02, 0.02, 0.045], m.chrome.color)
    .build();
}

/** The write-off bin: a grey box with a slot and a strip of paper going in. */
function scrapBin(m) {
  return new GeomBuilder()
    .box([0, 0, -0.07], [0.17, 0.13, 0.14], [0.16, 0.17, 0.19])
    .box([0, 0, -0.142], [0.12, 0.045, 0.006], m.ink.color)
    .box([0.012, 0, -0.165], [0.08, 0.004, 0.05], m.card.color)
    .box([0, 0.067, -0.065], [0.075, 0.004, 0.022], m.suit_r.color)
    .build();
}

const signed = n => (n > 0 ? '+' : '') + n;
const cardName = c => `${t('type.' + c.t)} ${c.v}`;
const cardLine = c => t('hint.card', t('type.' + c.t), c.v, t('text.' + c.t, c.v));

/**
 * The machine room. You hang over a gaming table; across it, in the dark, stands the machine — a box with
 * tape reels for eyes and a loudspeaker for a mouth, a different one for every program. It deals its cards
 * onto the tray, leans in to strike and backs away to defend. One duel per shift, eight shifts to a quarter.
 * Phases: 'busy' (animation running) → 'play' → 'shop' (⇄ 'scrap': picking a card to write off) → … →
 * 'over' (click returns to the main menu).
 */
export class RoomScene extends Scene {
  #ctx;
  /** @type {Scene3D} */ #s3;
  #tw = new Tweens();
  #time = 0;

  #cam; #camConsole; #camShop; #atConsole = true;
  #handPose = []; #deckPose; #readerPose; #readerDown; #programPose;
  #foePose; #foeUp; #foeOut;
  #btnRest; #toggles = []; #slats = [];
  #eyes = []; #brows = []; #pupils = []; #wells = []; #mouth = [];
  #miniEyes = [];           // the little machine over its column of the scoreboard looks the way the big one does
  #spin = 0; #tilt = 0; #lift = 0;
  #machine; #parts = []; #persona = PERSONAS.ledger;
  #stance = 'idle'; #at = { z: 0, lean: 0, y: 0 };

  /** @type {import('../game/Save.js').SaveData} */ #save;
  #run;                     // { quarter, enemies, shift, reprimands, talons, mods: string[], deck: Card[], wins }
  #duel;                    // { foe, foeHp, foeMax, hp, hpMax, discards, size, turn, draw: Card[], used: Card[], move: {card, node}[] }
  #hand = [];               // { card, slot, node } | null per slot; a chosen card keeps its slot reserved
  #program = [];
  #offers = [];             // what stands on the shelves behind the shutter, each with its cell and node
  #shelf = [];              // poses of the four cells
  #rerolls = 0;             // swaps of the goods bought in this visit
  #pile = [];               // the deck fanned out for a write-off: { card, node, home, lift }
  #marked = null;           // the card pulled out of the fan
  #phase = 'busy';
  #hover = null;

  #face = 'calm'; #faceTmp = 'hurt'; #faceT = 0;
  #hint = '';
  #last = '';
  #msg = ''; #msgT = 0; #talkT = 0;
  #compute = 0;             // seconds of "thinking" left: reels race, pupils flicker
  #flash = 0;               // red screen flash when you are hit
  #pops = [];               // floating numbers: { text, p, t, color }
  #frozen = null;           // the calculation of the turn being resolved; null while you are still choosing
  #seq = 0;

  constructor(ctx) {
    super();
    this.#ctx = ctx;
  }

  // ── Lifecycle ────────────────────────────────────────────────────────────

  init() {
    const s3 = this.#s3 = new Scene3D(this.#ctx.renderer, this.#ctx.assets.room, { dynamic: n => DYNAMIC.test(n) });
    // One lamp over the table and nothing else: the room is dark, and the machine shows only where it
    // glows by itself — until it leans into the light.
    s3.ambient = [0.008, 0.009, 0.013];
    s3.light('L_window').gain = 0;
    s3.light('L_fill').gain   = 0.10;

    this.#camConsole = s3.camera('Cam_console');
    this.#camShop    = s3.camera('Cam_shop');
    this.#cam        = { ...this.#camConsole };

    // The exported sample cards and slot markers only say where things go.
    for (let i = 0; i < HAND_SIZE; i++) {
      const n = s3.node(`hand_card_${i}`);
      this.#handPose.push({ t: [...n.t], r: [...n.r] });
      n.visible = false;
    }
    this.#deckPose    = s3.pose('deck_top');
    this.#programPose = s3.pose('program_slot');
    this.#readerPose  = s3.pose('reader_card');
    this.#readerDown  = quat.rotate(this.#readerPose.r, [0, 0, 1]);
    this.#foePose     = s3.pose('foe_slot');
    this.#foeUp       = quat.rotate(this.#foePose.r, [0, 0, -1]);      // towards the card's top edge
    this.#foeOut      = quat.rotate(this.#foePose.r, [0, 1, 0]);       // out of the tray's surface
    s3.node('deck_top').visible = s3.node('reader_card').visible = false;

    // The face.
    for (const side of ['L', 'R']) {
      const eye = s3.node(`eye_${side}`), brow = s3.node(`brow_${side}`);
      const well = s3.node(`eye_${side}_well`), pupil = s3.node(`pupil_${side}`);
      this.#eyes.push({ node: eye, r0: [...eye.r], s0: [...eye.s] });
      this.#wells.push({ node: well, s0: [...well.s] });
      this.#brows.push({ node: brow, t0: [...brow.t], sign: side === 'L' ? 1 : -1 });
      this.#pupils.push({ node: pupil, s0: [...pupil.s] });
    }
    this.#mouth = s3.nodesWith('mouth_lamp_');
    this.#miniEyes = s3.nodesWith('score_foe_eye_');
    // The whole box hangs on one node, so it can be moved and shaded as one thing.
    const machine = s3.node('machine');
    const within = n => { for (let p = n.parent; p; p = p.parent) if (p === machine) return true; return false; };
    this.#machine = { node: machine, t0: [...machine.t] };
    this.#parts   = s3.nodesWith('').filter(within);

    // Six module slots; levers exist for the first two, the rest are copies standing on their own nuts.
    const lever0 = s3.node('toggle_0'), nut0 = s3.node('toggle_nut_0');
    for (let k = 0; k < MOD_SLOTS; k++) {
      const nut = s3.node(`toggle_nut_${k}`);
      const lever = s3.has(`toggle_${k}`) ? s3.node(`toggle_${k}`)
                  : s3.clone(lever0, `toggle_${k}`, { t: lever0.t.map((v, a) => v + nut.t[a] - nut0.t[a]) });
      lever.visible = false;
      this.#toggles.push({ lever, lamp: s3.node(`toggle_lamp_${k}`), nut });
    }
    this.#slats   = s3.nodesWith('hatch_slat_');
    this.#shelf   = [0, 1, 2, 3].map(k => s3.pose(`shelf_slot_${k}`));
    this.#btnRest = [...s3.node('btn_start').t];
    s3.node('key_7').pickPad = 0.15;
    s3.node('btn_start').pickPad = 0.015;
    this.#shopLight(0);
    s3.light('L_hand').gain = 0;
    s3.node('hatch_bell').pickPad = s3.node('hatch_reroll').pickPad = 0.02;

    this.#save = Save.load();
    if (this.#ctx.debug.seniority) this.#save.seniority = this.#ctx.debug.seniority;
    this.#ctx.pointer.consumeClick();
    this.#newRun();
    this.#startShift();
    if (this.#ctx.debug.shop) {                    // test shortcut: skip the duel, go straight to the hatch
      this.#tw.clear();
      for (const m of this.#duel.move) s3.remove(m.node);
      this.#duel.move = [];
      this.#clearCards();
      this.#run.talons = Math.max(this.#run.talons, 12);
      this.#msgT = this.#talkT = this.#compute = 0;
      this.#openShop();
    }
  }

  update(dt) {
    this.#time += dt;
    this.#tw.update(dt);

    this.#compute = Math.max(0, this.#compute - dt);
    this.#faceT   = Math.max(0, this.#faceT - dt);
    this.#flash   = Math.max(0, this.#flash - dt);
    this.#msgT    = Math.max(0, this.#msgT - dt);
    this.#talkT   = Math.max(0, this.#talkT - dt);
    this.#animateFace(dt);
    this.#animateBody(dt);
    this.#showForecast();
    for (const p of this.#pops) p.t += dt;
    this.#pops = this.#pops.filter(p => p.t < 1.2);

    const ptr = this.#ctx.pointer;
    for (const c of ptr.takeClicks()) this.#click(c.x, c.y);
    if (this.#hover) this.#hover.node.glow = [0, 0, 0];
    this.#hover = ptr.inside ? this.#hit(ptr.x, ptr.y) : null;
    this.#hint  = this.#hover?.hint ?? '';
    if (this.#hover?.act) this.#hover.node.glow = this.#phase === 'shop' ? [0.22, 0.17, 0.08] : [0.10, 0.075, 0.03];
  }

  render(renderer) {
    renderer.begin3D(0, 0, 0);
    this.#s3.draw(this.#cam);
    renderer.end3D();

    renderer.clear(0, 0, 0, 0);
    if (this.#flash > 0) renderer.fillRect(0, 0, W, H, 220, 30, 20, Math.round(this.#flash / 0.4 * 110));

    renderer.fillRect(0, 0, W, 11, 0, 0, 0, 150);
    FontRu.drawText(renderer, this.#status(), 3, 2, ...GREY);

    if (this.#atConsole) {
      this.#drawBadges(renderer);
      for (const p of this.#pops) {
        const [x, y] = this.#project([p.p[0], p.p[1] + p.t * 0.07, p.p[2]]);
        FontRu.plate(renderer, p.text, x, y - 7, ...p.color, 2);
      }
    }

    if (this.#phase === 'shop') {
      // a price tag under every cell that still has something in it
      for (const o of this.#offers) {
        const [x, y] = this.#project(this.#shelf[o.cell].t);
        FontRu.plate(renderer, String(o.price), x, y + 3, ...YELLOW);
      }
    }
    if (this.#phase === 'scrap') {
      const ptr = this.#ctx.pointer;
      for (const b of this.#scrapButtons()) {
        const hot = b.act && ptr.inside && ptr.x >= b.x && ptr.x < b.x + b.w && ptr.y >= b.y && ptr.y < b.y + b.h;
        renderer.fillRect(b.x, b.y, b.w, b.h, ...(hot ? [70, 50, 20, 240] : [20, 22, 30, 235]));
        FontRu.drawText(renderer, b.text, Math.round(b.x + (b.w - FontRu.measure(b.text)) / 2), b.y + 4, ...(b.act ? (hot ? AMBER : GREY) : [90, 94, 104]));
      }
    }
    if (this.#msgT > 0 && this.#msg) FontRu.plate(renderer, this.#msg, W / 2, 14, ...AMBER);
    if (this.#phase === 'over' && this.#last) FontRu.plate(renderer, this.#last, W / 2, H - 24, ...GREEN);
    if (this.#hint) FontRu.plate(renderer, this.#hint, W / 2, H - 11, ...GREY);
  }

  destroy() {
    this.#tw.clear();
  }

  #status() {
    const run = this.#run, d = this.#duel;
    const parts = [t('status.quarter', run.quarter), t('status.shift', run.shift + 1, SHIFTS), `«${t('prog.' + d.foe.id)}»`,
                   t('status.discards', d.discards), t('status.talons', run.talons)];
    const wide = parts.join('  ');
    return wide.length <= 52 ? wide : parts.join(' ');
  }

  // ── Run and duel flow ────────────────────────────────────────────────────

  /** A fresh quarter: what you carry in comes from the personnel office, everything else starts over. */
  #newRun() {
    const s = this.#save, dbg = this.#ctx.debug;
    this.#run = {
      quarter: s.quarter, enemies: makeEnemies(s.quarter), shift: Math.min(SHIFTS, dbg.shift || 1) - 1,
      reprimands: 0, wins: 0, talons: startTalons(s.perks), mods: startMods(s.perks), deck: starterDeck(s.perks),
    };
    if (dbg.trait) for (const e of this.#run.enemies) e.trait = dbg.trait;
    const forced = [...(dbg.deck ?? '').matchAll(/([a-z]+)(\d+)/g)].filter(m => m[1] in TYPES).map(m => ({ t: m[1], v: Number(m[2]) }));
    if (forced.length) this.#run.deck = [...forced, ...forced.map(c => ({ ...c }))];     // twice over, so the pile does not run dry
    this.#syncMods();
    this.#syncReprimands();
  }

  #startShift() {
    const run = this.#run, dbg = this.#ctx.debug, perks = this.#save.perks, foe = run.enemies[run.shift];
    const foeMax = dbg.foeHp || foe.hp, hpMax = dbg.hp || maxHp(run.mods, perks);
    this.#duel = {
      foe, foeMax, foeHp: foeMax, hpMax, hp: hpMax, discards: discardsPerShift(run.mods, perks),
      size: handSize(foe), turn: 0, draw: shuffle(run.deck.map(c => ({ ...c }))), used: [], move: [],
      power: 0,               // overclock gathered in this shift: every strike of yours is that much stronger
    };
    this.#hand    = Array(HAND_SIZE).fill(null);
    this.#program = [];
    this.#last    = '';
    this.#face    = 'calm';
    this.#wheelIn(foe.id);
    this.#setDisplay('tablo_norm', foeMax);
    this.#setDisplay('tablo_out', hpMax);
    this.#say(t('say.shiftStart', t('prog.' + foe.id), t('trait.' + (foe.trait ?? 'none'))), 4, 'evm');
    this.#startTurn();
  }

  /** The machine lays out what it is about to do, then you draw up to a full hand. */
  #startTurn() {
    const s3 = this.#s3, d = this.#duel;
    this.#phase   = 'busy';
    this.#compute = 0.45;
    this.#frozen  = null;
    const cards = enemyMove(d.foe, { turn: d.turn++, hpFrac: d.foeHp / d.foeMax });
    // it takes its stance first, then deals the cards out of its mouth onto the tray
    const seen = cards.filter(c => !c.hidden);
    const hits = seen.some(c => c.t === 'atk' || c.t === 'pierce'), guards = seen.some(c => c.t === 'def');
    this.#tw.after(0.45, () => {
      this.#face   = hits ? 'angry' : 'calm';
      this.#stance = hits && guards ? 'mixed' : hits ? 'attack' : guards ? 'defend' : seen.some(c => c.t === 'heal') ? 'heal' : 'idle';
    });
    d.move = cards.map((card, i) => {
      const node = s3.add(`foe_${this.#seq++}`, cardGeom(card, s3.materials, FOE_SCALE), { t: this.#mouthPos(), r: this.#foePose.r });
      node.visible = false;
      this.#tw.after(0.75 + i * 0.16, () => { node.t = this.#mouthPos(); node.visible = true; this.#fx('deal'); });
      this.#tw.move(node, this.#foeAt(i, cards.length, 0, 0), this.#foePose.r, 0.3, { delay: 0.75 + i * 0.16, ease: easeOut });
      return { card, node };
    });
    this.#tw.after(0.3, () => this.#refill(() => { this.#phase = 'play'; }));
  }

  /** Where its mouth is right now, in the room: cards fly out of it and back in. */
  #mouthPos() {
    this.#s3.updateWorld();
    const w = this.#s3.node('speaker_plate').world;
    return [w[12], w[13], w[14] + 0.03];
  }

  /** A new program is a new machine: the old box is gone in the dark, this one rolls out in its own colours. */
  #wheelIn(id) {
    const p = this.#persona = PERSONAS[id] ?? PERSONAS.ledger;
    this.#eyes.forEach((e, i) => { e.node.s = e.s0.map(v => v * p.eyes[i]); });
    this.#wells.forEach((w, i) => { w.node.s = [w.s0[0] * p.eyes[i], w.s0[1] * p.eyes[i], w.s0[2]]; });
    this.#pupils.forEach((q, i) => { q.node.s = [q.s0[0] * p.eyes[i], q.s0[1] * p.eyes[i], q.s0[2]]; });
    this.#at     = { ...STANCE.away };
    this.#stance = 'idle';
  }

  /** Where the machine's i-th card of n lies on its tray; `along` slides it up the slope, `out` lifts it off the surface. */
  #foeAt(i, n, along, out) {
    const p = this.#foePose.t, u = this.#foeUp, o = this.#foeOut;
    return [p[0] + (i - (n - 1) / 2) * FOE_STEP + u[0] * along + o[0] * out,
            p[1] + u[1] * along + o[1] * out, p[2] + u[2] * along + o[2] * out];
  }

  /** Deal into every empty hand slot (reshuffling the played cards when the stack runs out), then call `done`. */
  #refill(done) {
    const d = this.#duel;
    let delay = 0.1;
    for (let slot = 0; slot < d.size; slot++) {
      if (this.#hand[slot]) continue;
      if (!d.draw.length) d.draw = shuffle(d.used.splice(0));
      if (!d.draw.length) break;
      const c = { card: d.draw.pop(), slot, node: null };
      c.node = this.#s3.add(`card_${this.#seq++}`, cardGeom(c.card, this.#s3.materials, HAND_SCALE), this.#deckPose);
      this.#hand[slot] = c;
      const p = this.#handPose[slot];
      this.#tw.move(c.node, p.t, p.r, 0.28, { delay, ease: easeOut });
      this.#tw.after(delay, () => this.#fx('deal'));
      delay += 0.09;
    }
    this.#tw.after(Math.max(delay + 0.3, 1.0), done);
  }

  #layoutProgram() {
    const n = this.#program.length, p = this.#programPose;
    this.#program.forEach((c, i) => {
      this.#tw.move(c.node, [p.t[0] + (i - (n - 1) / 2) * PROGRAM_STEP, p.t[1], p.t[2]], p.r, 0.16, { ease: easeOut });
    });
  }

  #toProgram(c) {
    const max = playsPerTurn(this.#run.mods);
    if (this.#program.length >= max) { this.#fx('deny'); return this.#say(t('say.maxCards', max)); }
    this.#program.push(c);
    this.#fx('card');
    this.#layoutProgram();
  }

  #toHand(c) {
    this.#program.splice(this.#program.indexOf(c), 1);
    this.#fx('card');
    const p = this.#handPose[c.slot];
    this.#tw.move(c.node, p.t, p.r, 0.16, { ease: easeOut });
    this.#layoutProgram();
  }

  /**
   * The whole calculation of a turn if `cards` were played against the machine's move: both sides' totals,
   * the exchange and the reserves before and after. The forecast (`all` = false) leaves out a face-down
   * card and is marked `blind`; the real exchange counts it.
   */
  #calc(cards, all) {
    const d = this.#duel;
    const theirs = d.move.map(m => m.card).filter(c => all || !c.hidden);
    const you = tally(cards, this.#run.mods, d.power), foe = foeTally(theirs, d.foe), ex = resolve(you, foe);
    return { you, foe, ex, foe0: d.foeHp, hp0: d.hp,
             foe1: settle(d.foeHp, d.foeMax, ex.dmgFoe, ex.healFoe), hp1: settle(d.hp, d.hpMax, ex.dmgYou, ex.healYou),
             blind: !all && d.move.some(m => m.card.hidden) };
  }

  /** What the forecast displays show right now: the turn being resolved, or the cards chosen so far. */
  #forecast() {
    const d = this.#duel;
    if (this.#frozen) return this.#frozen;
    const live = d.move.length && (this.#phase === 'play' || this.#phase === 'busy');
    return live ? this.#calc(this.#program.map(c => c.card), false) : null;
  }

  #launch() {
    const d = this.#duel, s3 = this.#s3;
    if (!this.#program.length) { this.#fx('deny'); return this.#say(t('say.pickFirst')); }
    this.#phase = 'busy';
    this.#fx('button');

    const btn = s3.node('btn_start');
    this.#tw.add(0.22, k => { btn.t = [this.#btnRest[0], this.#btnRest[1] - 0.014 * Math.sin(k * Math.PI), this.#btnRest[2]]; });

    const mine = this.#program.splice(0), played = mine.map(c => c.card), out = this.#calc(played, true);
    this.#frozen = this.#calc(played, false);        // the displays hold this turn's numbers until the next one
    const STEP = 0.36, FOE_FIRE = 0.34, n = d.move.length;

    // your cards stand up and drop into the reader one by one
    mine.forEach((c, i) => {
      this.#hand[c.slot] = null;
      d.used.push(c.card);
      this.#tw.move(c.node, this.#readerPose.t, this.#readerPose.r, 0.22, {
        delay: 0.2 + i * STEP,
        done: () => {
          this.#fx('feed');
          const from = [...c.node.t], dn = this.#readerDown;
          this.#tw.add(0.14, k => { c.node.t = [from[0] + dn[0] * 0.16 * k, from[1] + dn[1] * 0.16 * k, from[2] + dn[2] * 0.16 * k]; },
                       { done: () => s3.remove(c.node) });
        },
      });
    });

    // a face-down card turns over, then the machine's cards fire
    const t1 = 0.2 + mine.length * STEP + 0.25;
    d.move.forEach((m, i) => {
      if (m.card.hidden) {
        this.#tw.after(t1 - 0.18, () => {
          s3.remove(m.node);
          m.card = { ...m.card, hidden: false };
          m.node = s3.add(`foe_${this.#seq++}`, cardGeom(m.card, s3.materials, FOE_SCALE), { t: this.#foeAt(i, n, 0, 0), r: this.#foePose.r });
          this.#frozen = out;
        });
      }
      this.#tw.add(0.3, k => {
        const b = Math.sin(k * Math.PI);
        m.node.t    = this.#foeAt(i, n, 0, 0.025 * b);
        m.node.glow = [0.30 * b, 0.24 * b, 0.12 * b];
      }, { delay: t1 + i * FOE_FIRE, ease: linear });
    });

    // and both reserves move at once
    this.#tw.after(t1 + n * FOE_FIRE + 0.1, () => {
      const foe0 = d.foeHp, hp0 = d.hp;
      d.foeHp = out.foe1;
      d.hp    = out.hp1;
      d.power = out.you.power;
      if (d.foeHp !== foe0) this.#pop(signed(d.foeHp - foe0), this.#above('tablo_norm_window'), d.foeHp < foe0 ? RED : GREEN);
      if (d.hp !== hp0)     this.#pop(signed(d.hp - hp0), this.#above('tablo_out_window'), d.hp < hp0 ? RED : GREEN);
      if (d.foeHp < foe0) { this.#faceTmp = 'hurt'; this.#faceT = 0.9; }
      if (d.hp < hp0)     this.#flash = 0.4;
      this.#fx(d.foeHp < foe0 ? 'hit' : d.foeHp > foe0 ? 'foeHeal' : null);
      this.#tw.after(d.foeHp === foe0 ? 0 : 0.18, () => this.#fx(d.hp < hp0 ? 'hurt' : d.hp > hp0 ? 'heal' : null));
      this.#tw.add(0.5, k => {
        this.#setDisplay('tablo_norm', Math.round(lerp(foe0, d.foeHp, k)));
        this.#setDisplay('tablo_out', Math.round(lerp(hp0, d.hp, k)));
      });
      d.move.forEach(m => this.#tw.move(m.node, this.#mouthPos(), this.#foePose.r, 0.25,
                                        { delay: 0.6, done: () => s3.remove(m.node) }));
      d.move = [];
      this.#tw.after(1.0, () => {
        if (d.foeHp <= 0) return this.#shiftWon();
        if (d.hp <= 0)    return this.#shiftLost();
        this.#startTurn();
      });
    });
  }

  #discard() {
    const d = this.#duel;
    if (!this.#program.length) { this.#fx('deny'); return this.#say(t('say.discardNeedsPick')); }
    if (d.discards <= 0)       { this.#fx('deny'); return this.#say(t('say.noDiscards')); }
    this.#phase = 'busy';
    d.discards--;
    this.#fx('button');
    for (const c of this.#program.splice(0)) {
      this.#hand[c.slot] = null;
      d.used.push(c.card);
      this.#tw.move(c.node, [c.node.t[0] - 1.6, c.node.t[1] + 0.05, c.node.t[2] + 0.2], c.node.r, 0.3,
                    { done: () => this.#s3.remove(c.node) });
    }
    this.#tw.after(0.3, () => this.#refill(() => { this.#phase = 'play'; }));
  }

  #clearCards() {
    for (const c of this.#hand) if (c) this.#s3.remove(c.node);
    this.#hand    = Array(HAND_SIZE).fill(null);
    this.#program = [];
  }

  #shiftWon() {
    const run = this.#run, d = this.#duel;
    run.wins++;
    this.#frozen = null;
    this.#clearCards();
    this.#face   = 'dead';
    this.#stance = 'dead';
    if (run.shift + 1 >= SHIFTS) return this.#endRun('passed');
    const earned = talonsFor(d.hp, run.mods);
    run.talons += earned;
    this.#say(t('say.won', t('prog.' + d.foe.id), earned), 3, 'evm');
    this.#tw.after(1.6, () => this.#openShop());
  }

  #shiftLost() {
    const run = this.#run, limit = reprimandLimit(this.#save.perks);
    run.reprimands++;
    this.#frozen = null;
    this.#syncReprimands();
    this.#clearCards();
    this.#face   = 'glad';
    this.#stance = 'glad';
    this.#phase  = 'busy';
    if (run.reprimands >= limit)  return this.#endRun('fired');
    if (run.shift + 1 >= SHIFTS)  return this.#endRun('failed');
    this.#say(t('say.lost', run.reprimands, limit), 3.5, 'evm');
    this.#tw.after(2.6, () => { run.shift++; this.#startShift(); });
  }

  /** The quarter is over: bank the seniority, move on to a harder quarter if the commission was passed. */
  #endRun(how) {
    const run = this.#run, s = this.#save, passed = how === 'passed';
    const gained = seniorityFor(run.wins, passed, run.quarter);
    s.seniority += gained;
    s.runs++;
    if (passed) { s.passed++; s.quarter = run.quarter + 1; }
    Save.store(s);
    this.#phase = 'over';
    this.#say(passed ? t('end.passed', s.quarter) : t('end.' + how), 1e9, 'evm');
    this.#last = t('end.gain', gained);
  }

  // ── The supply manager's hatch ───────────────────────────────────────────

  #openShop() {
    const s3 = this.#s3;
    this.#phase   = 'busy';
    this.#rerolls = 0;
    this.#moveCam(this.#camShop, 0.9);
    this.#tw.add(0.5, k => this.#shopLight(k), { delay: 0.7 });
    this.#slats.forEach((n, i) => this.#tw.after(0.9 + i * 0.05, () => { n.visible = false; }));   // the shutter rolls up
    this.#stock(1.35);
    this.#tw.after(1.8, () => {
      this.#phase = 'shop';
      this.#say(t('shop.open'), 4, 'clerk');
    });
  }

  /** The bulb over the hatch and the light on its shelves go on and off together. */
  #shopLight(k) {
    this.#s3.light('L_shop').gain  = k;
    this.#s3.light('L_shelf').gain = k;
  }

  /** Fill the shelves: three goods from the rules in the first cells and the write-off bin in the last. */
  #stock(delay) {
    const s3 = this.#s3, m = s3.materials;
    for (const o of this.#offers) s3.remove(o.node);
    const goods = [...shopOffers(this.#run.mods, this.#save.perks), { kind: 'scrap', price: SCRAP_PRICE }];
    this.#offers = goods.map((offer, cell) => {
      const slot = this.#shelf[cell];
      let node;
      if (offer.kind === 'card') {
        const up = quat.rotate(slot.r, [0, 0, -1]), h = 0.05 * SHELF_CARD + 0.004;     // a card stands on its bottom edge
        node = s3.add(`offer_${this.#seq++}`, cardGeom(offer.card, m, SHELF_CARD),
                      { t: [slot.t[0] + up[0] * h, slot.t[1] + up[1] * h, slot.t[2] + up[2] * h], r: slot.r });
      } else {
        node = s3.add(`offer_${this.#seq++}`, offer.kind === 'mod' ? moduleBox(offer.mod.color, m) : scrapBin(m), slot);
      }
      node.visible = false;
      this.#tw.after(delay + cell * 0.1, () => { node.visible = true; this.#fx('deal'); });
      return { ...offer, cell, node };
    });
  }

  #closeShop() {
    const s3 = this.#s3;
    this.#phase = 'busy';
    this.#fx('button');
    for (const o of this.#offers) s3.remove(o.node);
    this.#offers = [];
    this.#slats.forEach(n => { n.visible = true; });
    this.#tw.add(0.4, k => this.#shopLight(1 - k));
    this.#moveCam(this.#camConsole, 0.9);
    this.#tw.after(1.0, () => { this.#run.shift++; this.#startShift(); });
  }

  #buy(offer) {
    const run = this.#run;
    if (run.talons < offer.price) { this.#fx('deny'); return this.#say(t('shop.noTalons', offer.price)); }
    if (offer.kind === 'card') {
      run.deck.push(offer.card);
      this.#say(t('shop.toDeck', t('type.' + offer.card.t), offer.card.v));
    } else {
      if (run.mods.length >= MOD_SLOTS) { this.#fx('deny'); return this.#say(t('shop.noSlots')); }
      run.mods.push(offer.mod.id);
      this.#syncMods();
      this.#say(t('shop.installed', t('mod.' + offer.mod.id)));
    }
    run.talons -= offer.price;
    this.#fx('buy');
    this.#s3.remove(offer.node);
    this.#offers.splice(this.#offers.indexOf(offer), 1);
  }

  /** Swap whatever is on the shelves for new goods; every swap in the same visit costs one coupon more. */
  #reroll() {
    const run = this.#run, price = rerollPrice(this.#rerolls);
    if (run.talons < price) { this.#fx('deny'); return this.#say(t('shop.noTalons', price)); }
    run.talons -= price;
    this.#rerolls++;
    this.#fx('button');
    this.#stock(0.1);
  }

  // ── Writing a card off: the whole deck in your hands, you pick one ───────

  #openScrap() {
    const run = this.#run, s3 = this.#s3, cam = this.#camShop;
    if (run.deck.length <= MIN_DECK) { this.#fx('deny'); return this.#say(t('shop.minDeck', MIN_DECK)); }
    if (run.talons < SCRAP_PRICE)    { this.#fx('deny'); return this.#say(t('shop.noTalons', SCRAP_PRICE)); }
    this.#phase  = 'scrap';
    this.#marked = null;
    s3.light('L_hand').gain = 1;
    this.#shopLight(0.25);

    // the deck is fanned out in a grid right in front of you, sorted by kind and value
    const fwd = quat.rotate(cam.rot, [0, 0, -1]), right = quat.rotate(cam.rot, [1, 0, 0]), up = quat.rotate(cam.rot, [0, 1, 0]);
    const facing = quat.multiply(cam.rot, quat.fromAxisAngle([1, 0, 0], Math.PI / 2));
    const cards = [...run.deck].sort((a, b) => PILE_ORDER.indexOf(a.t) - PILE_ORDER.indexOf(b.t) || a.v - b.v);
    const cols = cards.length <= 18 ? 6 : cards.length <= 28 ? 7 : 8, rows = Math.ceil(cards.length / cols);
    const stepX = PILE_WIDTH / cols, scale = stepX * 0.92 / 0.187, stepY = 0.10 * scale * 1.14;
    this.#pile = cards.map((card, i) => {
      const cx = (i % cols - (cols - 1) / 2) * stepX, cy = ((rows - 1) / 2 - Math.floor(i / cols)) * stepY + 0.035;
      const home = [0, 1, 2].map(a => cam.pos[a] + fwd[a] * PILE_DIST + right[a] * cx + up[a] * cy);
      const node = s3.add(`pile_${this.#seq++}`, cardGeom(card, s3.materials, scale), { t: home, r: facing });
      this.#tw.after(i * 0.012, () => this.#fx('deal'));
      return { card, node, home, lift: fwd.map(v => -v * 0.035) };
    });
    this.#say(t('scrap.title'), 1e9);
  }

  /** Pull one card of the fan towards you: this is the one that goes. */
  #mark(entry) {
    if (this.#marked) this.#marked.node.t = [...this.#marked.home];
    this.#marked = entry === this.#marked ? null : entry;
    if (this.#marked) entry.node.t = entry.home.map((v, a) => v + entry.lift[a]);
    this.#fx('card');
  }

  #confirmScrap() {
    const run = this.#run, entry = this.#marked;
    if (!entry) return this.#fx('deny');
    run.deck.splice(run.deck.indexOf(entry.card), 1);
    run.talons -= SCRAP_PRICE;
    this.#fx('buy');
    this.#closeScrap(t('shop.scrapped', t('type.' + entry.card.t), entry.card.v, run.deck.length));
  }

  #closeScrap(line = '') {
    const s3 = this.#s3;
    for (const e of this.#pile) s3.remove(e.node);
    this.#pile   = [];
    this.#marked = null;
    s3.light('L_hand').gain = 0;
    this.#shopLight(1);
    this.#phase = 'shop';
    this.#say(line, line ? 2.6 : 0);
  }

  /** The two buttons under the fanned deck: confirm (once a card is pulled out) and cancel. */
  #scrapButtons() {
    return [
      { x: 48, y: H - 34, w: 134, h: 15, text: t('scrap.confirm', SCRAP_PRICE), act: this.#marked ? () => this.#confirmScrap() : null },
      { x: 194, y: H - 34, w: 78, h: 15, text: t('scrap.cancel'), act: () => { this.#fx('tick'); this.#closeScrap(); } },
    ];
  }

  #moveCam(to, dur) {
    const from = { pos: [...this.#cam.pos], rot: [...this.#cam.rot] };
    this.#atConsole = false;
    this.#tw.add(dur, k => {
      this.#cam.pos = lerp3(from.pos, to.pos, k);
      this.#cam.rot = quat.slerp(from.rot, to.rot, k);
    }, { done: () => { this.#atConsole = to === this.#camConsole; } });
  }

  // ── Pointer ──────────────────────────────────────────────────────────────

  /** Everything the pointer can land on right now, with what it says and does. */
  #targets() {
    const s3 = this.#s3, run = this.#run, d = this.#duel, out = [];
    const add = (node, hint, act = null) => out.push({ node, hint, act });

    if (this.#phase === 'shop') {
      for (const o of this.#offers) {
        if (o.kind === 'scrap') { add(o.node, t('hint.scrapBin', o.price), () => this.#openScrap()); continue; }
        const what = o.kind === 'card' ? cardLine(o.card) : t('hint.named', t('mod.' + o.mod.id), t(`mod.${o.mod.id}.desc`));
        add(o.node, t('hint.price', what, o.price), () => this.#buy(o));
      }
      add(s3.node('hatch_reroll'), t('hint.reroll', rerollPrice(this.#rerolls)), () => this.#reroll());
      add(s3.node('hatch_bell'), t('hint.bell'), () => this.#closeShop());
      return out;
    }
    if (this.#phase === 'scrap') {
      for (const e of this.#pile) add(e.node, cardLine(e.card), () => this.#mark(e));
      return out;
    }
    if (this.#phase !== 'play') return out;

    for (const c of this.#hand) {
      if (!c) continue;
      const chosen = this.#program.includes(c);
      add(c.node, cardLine(c.card) + (chosen ? t('hint.back') : ''), () => (chosen ? this.#toHand(c) : this.#toProgram(c)));
    }
    for (const m of d.move) add(m.node, m.card.hidden ? t('hint.foeHidden') : t('hint.foeCard', cardLine(m.card)));
    add(s3.node('btn_start'), t('hint.start', playsPerTurn(run.mods)), () => this.#launch());
    add(s3.node('key_7'), t('hint.discard', d.discards), () => this.#discard());
    add(s3.node('deck'), t('hint.deck', run.deck.length, d.draw.length, d.used.length));
    const blind = d.move.some(m => m.card.hidden) ? t('hint.blind') : '';
    add(s3.node('tablo_norm_window'), t('hint.foeHp', d.foeHp, d.foeMax));
    add(s3.node('tablo_dnorm_window'), t('hint.foeDelta') + blind);
    add(s3.node('tablo_out_window'), t('hint.hp', d.hp, d.hpMax));
    add(s3.node('tablo_dout_window'), t('hint.delta') + blind);
    const trait = t('hint.face', t('prog.' + d.foe.id), t('trait.' + (d.foe.trait ?? 'plain')));
    add(s3.node('eye_L_well'), trait);
    add(s3.node('eye_R_well'), trait);
    add(s3.node('speaker_plate'), t('hint.mouth'));
    add(s3.node('reader_bezel'), t('hint.reader'));
    add(s3.node('clipboard'), t('hint.reprimands', run.reprimands, reprimandLimit(this.#save.perks)));
    add(s3.node('talon_tray'), t('hint.talons', run.talons));
    this.#toggles.forEach((tg, k) => {
      const mod = MOD_BY_ID[run.mods[k]];
      const hint = mod ? t('hint.named', t('mod.' + mod.id), t(`mod.${mod.id}.desc`)) : t('hint.modEmpty');
      add(tg.nut, hint); add(tg.lamp, hint);
      if (mod) add(tg.lever, hint);
    });
    return out;
  }

  /** The target under a backbuffer pixel, or null. */
  #hit(x, y) {
    const targets = this.#targets();
    if (!targets.length) return null;
    this.#s3.updateWorld();
    const node = this.#s3.pick(x, y, this.#cam, targets.map(tg => tg.node));
    return targets.find(tg => tg.node === node) ?? null;
  }

  #click(x, y) {
    if (this.#phase === 'over') return this.#ctx.goto('yard', 'perks');
    if (this.#phase === 'scrap') {
      const b = this.#scrapButtons().find(k => x >= k.x && x < k.x + k.w && y >= k.y && y < k.y + k.h);
      if (b) return b.act?.();
    }
    this.#hit(x, y)?.act?.();
  }

  // ── Physical readouts ────────────────────────────────────────────────────

  /** Three seven-segment characters: digits, a minus, blanks. Leading zeros stay dark. */
  #setDisplay(prefix, text, mat = this.#s3.materials.seg_on) {
    const s3 = this.#s3, chars = String(text).slice(-3).padStart(3, ' ');
    for (let i = 0; i < 3; i++) {
      for (const seg of 'abcdefg') {
        s3.node(`${prefix}_${i}_${seg}`).override = (SEG[chars[i]] ?? '').includes(seg) ? mat : s3.materials.seg_off;
      }
    }
  }

  /**
   * The two forecast displays, one beside each reserve: what launching now would do to it.
   * Red for a loss, green for a gain; they blink while a face-down card makes the forecast unsure.
   */
  #showForecast() {
    const m = this.#s3.materials, b = this.#forecast();
    const show = (prefix, delta) => {
      if (!b || (b.blind && Math.sin(this.#time * 9) < -0.3)) return this.#setDisplay(prefix, '');
      this.#setDisplay(prefix, delta, delta < 0 ? m.lamp_red : delta > 0 ? m.lamp_green : m.seg_on);
    };
    show('tablo_dnorm', b ? b.foe1 - b.foe0 : 0);
    show('tablo_dout', b ? b.hp1 - b.hp0 : 0);
  }

  /** Reels turn (race while it thinks), brows and pupils show the mood, the mouth lamps jump while it talks. */
  #animateFace(dt) {
    const m = this.#s3.materials, time = this.#time;
    const name = this.#faceT > 0 ? this.#faceTmp : this.#face, mood = MOODS[name];
    const thinking = this.#compute > 0;

    const who = this.#persona;
    this.#spin += dt * (name === 'dead' ? 0 : thinking ? 11 : who.spin);
    for (const e of this.#eyes) e.node.r = quat.multiply(e.r0, quat.fromAxisAngle([0, 1, 0], this.#spin));

    const k = 1 - Math.exp(-dt * 14);
    // the mood sits on top of how this machine's brows rest; bigger eyes push their brow up
    this.#tilt = lerp(this.#tilt, mood.tilt + (name === 'dead' ? 0 : who.brow), k);
    this.#lift = lerp(this.#lift, mood.lift + who.browLift, k);
    this.#brows.forEach((b, i) => {
      b.node.t = [b.t0[0], b.t0[1] + this.#lift + (who.eyes[i] - 1) * 0.125, b.t0[2]];
      b.node.r = quat.fromAxisAngle([0, 0, 1], this.#tilt * b.sign);
    });

    const blink = (name === 'calm' || name === 'angry') && time % 4.3 < 0.13;
    const flicker = thinking && Math.sin(time * 40) < 0;
    const look = blink || flicker ? m.lamp_off : m[mood.pupil];
    for (const p of this.#pupils) p.node.override = look;
    for (const e of this.#miniEyes) e.override = look;

    const talking = this.#talkT > 0, tick = Math.floor(time * 13);
    this.#mouth.forEach((lamp, i) => {
      let on = false;
      if (talking) {
        const h = Math.sin(i * 12.9898 + tick * 37.719) * 43758.5453;
        on = h - Math.floor(h) > 0.45;
      } else if (name === 'glad') {
        on = i === 0 || i === this.#mouth.length - 1;
      }
      lamp.override = on ? (name === 'glad' ? m.lamp_green : m.lamp_amber) : m.lamp_off;
    });
  }

  /**
   * The box itself: it slides to where its stance puts it (heavily, like something on rails), flinches when
   * hit, trembles while it thinks, bobs when it talks — and is shaded by how deep in the dark it stands.
   */
  #animateBody(dt) {
    const time = this.#time, at = this.#at, goal = STANCE[this.#stance];
    const hurt = this.#faceT > 0 && this.#faceTmp === 'hurt';
    const k = 1 - Math.exp(-dt * (hurt ? 16 : 5));
    at.z    = lerp(at.z, goal.z - (hurt ? 0.2 : 0), k);
    at.lean = lerp(at.lean, goal.lean - (hurt ? 0.08 : 0), k);
    at.y    = lerp(at.y, goal.y, k);

    const shake = hurt ? Math.sin(time * 70) * 0.012 : this.#compute > 0 ? Math.sin(time * 90) * 0.004 : 0;
    const bob = Math.sin(time * 1.4) * 0.005 + (this.#talkT > 0 ? Math.abs(Math.sin(time * 17)) * 0.008 : 0);
    const { node, t0 } = this.#machine;
    node.t = [t0[0] + shake, t0[1] + at.y + bob, t0[2] + at.z];
    node.r = quat.fromAxisAngle([1, 0, 0], at.lean);

    const near = Math.max(0, Math.min(1, (at.z - FAR_Z) / (NEAR_Z - FAR_Z)));
    const shade = FAR_SHADE + (1 - FAR_SHADE) * near, body = this.#persona.body;
    for (const n of this.#parts) {
      const own = n.name.startsWith('machine_') ? body : [1, 1, 1];
      n.tint = [own[0] * shade, own[1] * shade, own[2] * shade, 1];
    }
  }

  #syncMods() {
    const m = this.#s3.materials;
    this.#toggles.forEach((tg, k) => {
      const on = k < this.#run.mods.length;
      tg.lever.visible = on;
      tg.lamp.override = on ? m.lamp_green : m.lamp_off;
      tg.nut.override  = on ? m.chrome : m.metal;
    });
  }

  /** Reprimands pile up on the clipboard. */
  #syncReprimands() {
    for (const n of this.#s3.nodesWith('reprimand_')) n.visible = Number(n.name.split('_')[1]) < this.#run.reprimands;
  }

  // ── Overlay helpers ──────────────────────────────────────────────────────

  /**
   * What the printed number does not show: «+2» above the corner of every card that is worth more than it
   * says, and a note beside each row of cards for bonuses that belong to no card (traits, modules).
   */
  #drawBadges(renderer) {
    if (this.#phase !== 'play') return;
    const d = this.#duel, mods = this.#run.mods, prog = this.#program;
    const badge = (node, scale, text, color = YELLOW) => {
      const [x, y] = this.#project(mat4.transformPoint(node.world, [0.075 * scale, 0, -0.05 * scale]));
      FontRu.plate(renderer, text, x, y - 9, ...color);
    };
    const note = (text, p, color) => {
      if (!text) return;
      const [x, y] = this.#project(p);
      FontRu.plate(renderer, text, x + Math.round(FontRu.measure(text) / 2) + 6, y - 3, ...color);
    };

    // the machine's side
    const shown = d.move.filter(m => !m.card.hidden), theirs = effective(shown.map(m => m.card));
    shown.forEach((m, i) => { const plus = theirs[i] - printed(m.card); if (plus) badge(m.node, FOE_SCALE, signed(plus)); });
    const n = d.move.length, edge = this.#foeAt(n - 1, n, 0, 0);
    note(d.foe.trait === 'armor' ? t('note.shield', 2) : d.foe.trait === 'regen' ? t('note.heal', 2) : '',
         [edge[0] + 0.14, edge[1], edge[2]], d.foe.trait === 'armor' ? BLUE : GREEN);

    // your side: chosen cards count their place in the order, cards still in hand only what always applies
    const b = this.#calc(prog.map(c => c.card), false), foeHits = b.foe.atk + b.foe.pierce > 0;
    const mine = reading(prog.map(c => c.card), mods, d.power), always = mods.filter(id => id !== 'first');
    prog.forEach((c, i) => {
      const worth = mine.worth[i];
      if (mine.kinds[i] === 'counter' && !foeHits) return badge(c.node, HAND_SCALE, '=0', RED);
      // carbon paper shows what it has turned into: the kind is the card before it, the number is here
      if (c.card.t === 'copy') return badge(c.node, HAND_SCALE, '=' + worth, worth ? YELLOW : RED);
      if (worth !== c.card.v) badge(c.node, HAND_SCALE, signed(worth - c.card.v));
    });
    for (const c of this.#hand) {
      if (!c || prog.includes(c) || c.card.t === 'copy') continue;
      const plus = effective([c.card], always, d.power)[0] - c.card.v;
      if (plus) badge(c.node, HAND_SCALE, signed(plus));
    }
    const back = Math.min(b.you.def, b.foe.atk);
    const extras = [
      mods.includes('ground') && t('note.shield', 1), mods.includes('kettle') && t('note.heal', 1),
      b.you.extra && t('note.combo', b.you.extra), b.you.mirror && back && t('note.mirror', back),
      b.you.power && t('note.amp', b.you.power),
    ].filter(Boolean).join(' ');
    const p = this.#programPose.t;
    note(extras, [p[0] + Math.max(0, prog.length - 1) / 2 * PROGRAM_STEP + 0.12, p[1], p[2]], YELLOW);
  }

  /** World point → backbuffer pixel, through the camera of the last draw. */
  #project(p) {
    const m = this.#s3.viewProj;
    const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
    const y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
    const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    return [Math.round((x / w * 0.5 + 0.5) * W), Math.round((0.5 - y / w * 0.5) * H)];
  }

  /** A point just above a node — where its floating number starts. */
  #above(name) {
    const w = this.#s3.node(name).world;
    return [w[12], w[13] + 0.06, w[14]];
  }

  /** Play a sound effect by name (see Sfx); null plays nothing. */
  #fx(name) {
    if (name) this.#ctx.sfx?.[name]();
  }

  /** A number that floats up from a reserve display. */
  #pop(text, p, color) {
    this.#pops.push({ text, p, t: 0, color });
  }

  /**
   * A line at the top of the screen. With `who` it is also spoken: 'evm' by the machine (its mouth lamps
   * jump while it talks), 'clerk' from behind the hatch.
   */
  #say(text, seconds = 2.6, who = null) {
    this.#msg  = text;
    this.#msgT = seconds;
    if (who === 'evm') this.#talkT = Math.min(seconds, 0.6 + text.length * 0.045);
    if (who) this.#ctx.voice?.say(text, who);
  }
}
