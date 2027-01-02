import { Scene }       from './Scene.js';
import { Scene3D }     from '../gfx/Scene3D.js';
import { Hall }        from './Hall.js';
import { FontRu }      from '../gfx/FontRu.js';
import { Tip, tipOf, printColor, wrap } from '../gfx/Tip.js';
import { GeomBuilder } from '../gfx/Geom.js';
import { W, H }        from '../gfx/Renderer.js';
import { mat4, quat, lerp, lerp3 } from '../math/m4.js';
import { Tweens, easeOut, linear } from '../game/Tween.js';
import { cardGeom, handPose, heldPose, gridLayout, CARD_W, CARD_H } from '../game/CardMesh.js';
import { CARD_ART }    from '../game/CardArt.js';
import { wasLook }     from '../input/Pointer.js';
import { Save }        from '../game/Save.js';
import { LOOKS, lookOf } from '../game/Looks.js';
import { t }           from '../i18n/I18n.js';
import {
  HAND_SIZE, MOD_SLOTS, SHIFTS, MIN_DECK, SCRAP_PRICE, MOD_BY_ID, OVERLOAD_BACKFIRE, TABLE, STAMPS, STAMP_PRICE, stampBonus, stampable, stamped, mayPlay, stackOf, served,
  isGold, gildable, gilded, cardPrice, stillPlayed, comesBack, accepted, AWARDS, carried, shockOf, prizeShown, sealChoices, guardLeft, overheated,
  doorChoices, programOf, starterDeck, startMods, startTalons, shuffle, enemyMove, tally, foeTally, jammed, resolve, mirrored, settle, effective, reading, printed, TYPES,
  playsPerTurn, handSize, discardsPerShift, maxHp, reprimandLimit, talonsFor, prizeCards, isRare, shopOffers, rerollPrice, seniorityFor,
} from '../game/Rules.js';

/** Nodes that move, blink or change material at runtime (everything else is baked into one mesh). */
const DYNAMIC = /^(machine$|tablo_d?(norm|out)_\d_[a-g]$|btn_start$|key_7$|toggle_(\d|lamp_|nut_)|eye_[LR]$|pupil_|brow_|mouth_lamp_|reprimand_\d|hatch_slat_|hatch_bell$|hatch_reroll$|hatch_lamp_(shade|glow)$|score_foe_eye_|play_mark_\d|route_lamp_\d|rack_reel_|rack_lamp_|wall_(back|front|left)_lo$|wall_right_(below|side_[ab]_lo)$|desk_baize$|foe_ledge_felt$|desk_top$|desk_pedestal_|glamp_shade$)/;

const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgecd', 7: 'abc', 8: 'abcdefg', 9: 'abfgcd', '-': 'g' };

/**
 * How much bigger than life a card is in its place on the table, on the machine's tray and in the stack.
 * In the hand it is held in front of the camera (see HAND in CardMesh.js) and shines by itself, HAND_GLOW
 * of its colours — the lamp does not reach that far.
 */
const PLAY_SCALE = 1.6, FOE_SCALE = 1.75, FOE_STEP = 0.24, DECK_SCALE = 1.3;
const HAND_GLOW = 0.78;
/** A face-down prize card comes this far off the tray under the pointer. */
const PRIZE_LIFT = 0.03;
/** How dark the two prize cards you did not pick lie on the tray. */
const MISSED_SHADE = 0.5;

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

/** Cards on the shelves behind the shutter are shown large; goods stand where the scene's shelf_slot_N markers say. */
const SHELF_CARD = 1.25;
/** The deck fanned out for a write-off: how far from your eyes, how wide, how far above the middle of the view, and the order of kinds. */
const PILE_DIST = 0.62, PILE_WIDTH = 0.55, PILE_RISE = 0.05;
const PILE_ORDER = ['atk', 'echo', 'overload', 'pierce', 'crowbar', 'drain', 'ram', 'counter', 'amp', 'heat',
                    'def', 'guard', 'smoke', 'heal', 'jam', 'gear', 'copy', 'moonlight'];

const AMBER = [255, 190, 90], GREY = [205, 210, 220], GREEN = [150, 240, 170], RED = [255, 110, 90];
const BLUE = [130, 185, 255], YELLOW = [255, 235, 120];
/** The band on everything that is counted in coupons: price tags and the purse on the counter. */
const COUPON = [214, 168, 52];

/**
 * What a card that has had its say is labelled with. The eighteen kinds come down to a few words — the same
 * ones the tags of the forecast displays count in (see fire.* in the dictionaries).
 */
const FIRE = { atk: 'hit', echo: 'hit', overload: 'hit', ram: 'hit', drain: 'hit', pierce: 'pierce', crowbar: 'pierce',
               def: 'shield', heal: 'heal', smoke: 'heal', gear: 'gear', amp: 'amp', counter: 'counter', jam: 'jam',
               moonlight: 'talons', guard: 'guard', heat: 'heat' };
const FIRE_INK = { hit: RED, pierce: RED, shield: BLUE, guard: BLUE, heal: GREEN, heat: AMBER };
/** A turn is counted a card every FIRE_STEP seconds; that is also how long a card's word stays over it. */
const FIRE_STEP = 0.4;
/** @returns {[string, number[]]} the words and their colour; a card played for nothing (`kind` null) says so */
function fireWord(kind, worth) {
  const word = FIRE[kind];
  return word ? [t('fire.' + word, worth), FIRE_INK[word] ?? YELLOW] : [t('fire.idle'), GREY];
}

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

/** Things that only stand there: the node to point at, how generous its bounds are, and the line it gets. */
const PROPS = [
  ['glamp_shade', 0.03, 'prop.lamp'], ['tea_holder', 0.03, 'prop.tea'], ['ashtray', 0.02, 'prop.ashtray'],
  ['ficus_trunk', 0.14, 'prop.ficus'], ['rack_L', 0, 'prop.rack'], ['rack_R', 0, 'prop.rack'],
];

/** Dust hangs in the cone of the table lamp: a box of air over the table (x, up, towards you), the lamp and how wide it shines. */
const DUST = { n: 40, min: [-0.62, 0.86, -0.62], max: [0.62, 1.80, 0.55], lamp: [0, 2.1, 0.18], spread: 0.80 };

const signed = n => (n > 0 ? '+' : '') + n;
/** A card by name: its kind and its number, and its stamp if it has one; a kind that has no number (carbon paper) goes by the kind alone. */
const cardName = c => (TYPES[c.t].blank ? t('type.' + c.t) : `${t('type.' + c.t)} ${c.v}`) + (c.s ? ` «${t('stamp.' + c.s)}»` : '');
/** The stamp of a card as its tag shows it: the mark that is on the card, the stamp's name and what it does. */
export const stampTip = s => ({ name: t('stamp.' + s), text: t(`stamp.${s}.text`, stampBonus(s)), mark: CARD_ART.stamps[s], color: printColor(STAMPS[s].color) });
/**
 * The tag of a card: its name and number on a strip of its colour, what it does — and what its stamp does,
 * if it has one — and `foot` under the perforation. A gold card's tag is gold paper, as the card is.
 * @returns {import('../gfx/Tip.js').TipData}
 */
function cardTip(card, mats, foot) {
  const type = TYPES[card.t];
  return { title: t('type.' + card.t), num: type.blank ? '' : card.v, rare: !!type.rare, gold: isGold(card),
           color: printColor(type.color ?? mats['suit_' + type.suit].color),
           text: t('text.' + card.t, card.v, OVERLOAD_BACKFIRE), foot,
           ...(card.s ? { stamp: stampTip(card.s) } : {}) };
}
const TRAIT_INK = [176, 138, 84];
/** What is written on the sign over a door and on the key that swaps your cards; and on the red button. */
const SIGN_INK = [26, 24, 22], BUTTON_INK = [246, 232, 206], BUTTON_DEEP = [96, 14, 10];
/** The bands on a stub: one that takes or keeps, one that throws away. */
const STUB_YES = [70, 128, 76], STUB_NO = [150, 64, 52];
/**
 * The card you picked is held up at the bottom of the screen, left of the middle, half as big again as in
 * the hand; its slip lies right of it and the stub that files it under the slip — a tag hung on the card
 * itself would cover the two cards on the tray that are there to be looked at.
 */
export const PRIZE_HELD = { x: -0.112, y: -0.236, scale: 1.0 };
export const PRIZE_SLIP = { x: 100, y: 278, w: 134, h: 86 }, PRIZE_STUB = { x: 100, y: 370, w: 134, h: 36 };
/**
 * At the hatch and in the corridor a press cannot be taken back, so the thing pointed at is read first: off a
 * slip at the bottom of the screen. Under the slip, for a finger, lies the stub that does it.
 */
export const ASK_SLIP = { x: 6, y: 313, w: 228, h: 66 }, ASK_STUB = { x: 36, y: 384, w: 168, h: 36 };
/** The stub that puts away the deck spread out to look at. */
export const DECK_STUB = { x: 60, y: 384, w: 120, h: 34 };
/** Characters to a line of what is said at the top of the screen. */
export const LINE_MAX = 38;
/** Is the point inside the rectangle? */
const within = (p, b) => p.x >= b.x && p.x < b.x + b.w && p.y >= b.y && p.y < b.y + b.h;

/**
 * The machine room. You hang over a gaming table; across it, in the dark, stands the machine — a box with
 * tape reels for eyes and a loudspeaker for a mouth, a different one for every program. It deals its cards
 * onto the tray, leans in to strike and backs away to defend. One duel per shift, eight shifts to a quarter.
 * Between two shifts you are out in the corridor ('hall', see Hall.js): three doors, a program of its own
 * behind each, and the room you walk into is done up for it — the paint, the cloth, the machine (Looks.js).
 * Phases: 'busy' (animation running) → 'play' (⇄ 'deck': your deck spread out to look at) → 'prize' (a beaten
 * program has dropped three cards face down: one of them is yours, pick it) → 'taken' (the one you picked is
 * held up for you to read, the other two lie face up to show what you did not get) → 'shop' (⇄ 'scrap': picking a card to write off) → 'hall' (the corridor: pick a door) → … → 'over' (click returns to the main menu).
 *
 * The screen is upright, a phone held in one hand, and everything is laid out in rows from you to the machine:
 * your hand, the row of keys (swap, your reserve, launch), the places for your cards, the stack — reader —
 * clipboard, its tray with its reserve over it, and the machine itself between the two stands (route, modules).
 *
 * Whatever the pointer is on says what it is with a paper tag (see Tip.js). A mouse hovers and clicks. A
 * finger has nothing to hover with: a quick tap presses at once — a card goes to the table and comes back,
 * the keys say in words what they do — and a finger kept on a thing, or drawn across things, reads them:
 * the tag comes out, and letting go presses nothing. What cannot be taken back (a purchase, a door) is
 * pointed at first and done with the stub that comes out under its slip, or with one more tap.
 */
export class RoomScene extends Scene {
  #ctx;
  /** @type {Scene3D} */ #s3;
  #tw = new Tweens();
  #time = 0;

  #cam; #camConsole; #camShop; #atConsole = true;
  #deckPose; #readerPose; #readerDown; #slotPose = [];
  #marks = [];              // the stencilled places for your cards; the ones not bought yet are dim
  #route = [];              // eight lamps on the left panel: the shifts of this quarter
  #reels = []; #rackLamps = []; #beacon;
  #dust = []; #smokeAt; #steamAt;
  #lifted = null;           // the held card under the pointer: it rises out of the hand
  #foePose; #foeUp; #foeOut;
  #btnRest; #toggles = []; #slats = []; #hatchLamp = [];
  #eyes = []; #brows = []; #pupils = []; #wells = []; #mouth = [];
  #miniEyes = [];           // the little machine over its column of the scoreboard looks the way the big one does
  #spin = 0; #tilt = 0; #lift = 0;
  #machine; #parts = []; #persona = LOOKS.ledger;
  /** @type {Hall} */ #hall;
  #inHall = false;          // the corridor is what is on the screen
  #fade = 0;                // how dark the screen is, 0..1: it goes black between the room and the corridor
  #paint;                   // what a room is done up with: { wall, baize, wood: Node3D[], lamp, light, glow }
  #extras = {};             // the parts only some machines wear, by name
  #stance = 'idle'; #at = { z: 0, lean: 0, y: 0 };

  /** @type {import('../game/Save.js').SaveData} */ #save;
  #perks = {};              // what you carry in from the personnel office: the perks, and the awards taken along
  #sealDue = false;         // «личный штамп» is still to be put on a card: before the first hand of the quarter
  #sealing = false;         // the cards laid out are the ones to stamp, not a prize
  #run;                     // { quarter, enemies, shift, reprimands, talons, mods: string[], deck: Card[], wins, results: ('won'|'lost')[] }
  #duel;                    // { foe, foeHp, foeMax, hp, hpMax, discards, size, turn, draw: Card[], used: Card[], move: {card, node}[] }
  #hand = [];               // { card, slot, node, held, token } | null per slot; `held` is false while it waits in the stack
  #program = [];
  #prize = [];              // the cards a beaten program has dropped on its tray: { card, node, i, of, lift, open, at } — face down, but the `open` ones
                            // while you choose, then the two you did not pick, face up
  #opened = null;           // the one you picked: held up until you have read it
  #offers = [];             // what stands on the shelves behind the shutter, each with its cell and node
  #shelf = [];              // poses of the four cells
  #rerolls = 0;             // swaps of the goods bought in this visit
  #pile = [];               // the deck fanned out for a write-off: { card, node, home, lift }
  #marked = null;           // the card pulled out of the fan
  #phase = 'busy';
  #hover = null;

  #face = 'calm'; #faceTmp = 'hurt'; #faceT = 0;
  #focus = null;            // the thing a finger touched last: it stays pointed at until another is touched
  #tipNode = null; #tipT = 0;   // whose tag is out, and how far it has slid out (0..1)
  #paper = null;            // { k } while the order is held up to your eyes: the room waits
  #passArmed = false;       // «ПУСК» was pressed with nothing on the table: once more plays a turn without cards
  #view = [];               // your deck spread out just to look at: { card, node }
  #last = '';
  #msg = ''; #msgT = 0; #talkT = 0;
  #compute = 0;             // seconds of "thinking" left: reels race, pupils flicker
  #flash = 0;               // red screen flash when you are hit
  #pops = [];               // floating numbers: { text, p, t, color }
  #fired = [];              // the cards that have had their say this turn: { at, text, short, color, t }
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

    // Markers in the scene say where things go; the hand is not among them — it is held up to the camera.
    this.#deckPose    = s3.pose('deck_top');
    this.#slotPose    = [0, 1, 2, 3].map(k => s3.pose(`play_slot_${k}`));
    this.#marks       = [0, 1, 2, 3].map(k => s3.node(`play_mark_${k}`));
    this.#readerPose  = s3.pose('reader_card');
    this.#readerDown  = quat.rotate(this.#readerPose.r, [0, 0, 1]);
    this.#foePose     = s3.pose('foe_slot');
    this.#foeUp       = quat.rotate(this.#foePose.r, [0, 0, -1]);      // towards the card's top edge
    this.#foeOut      = quat.rotate(this.#foePose.r, [0, 1, 0]);       // out of the tray's surface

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
    this.#machine = { node: machine, t0: [...machine.t], s0: [...machine.s] };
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
    // The room around the table: the quarter's route on the left panel, the racks in the dark, the dust.
    this.#route     = [...Array(SHIFTS).keys()].map(k => s3.node(`route_lamp_${k}`));
    this.#reels     = s3.nodesWith('rack_reel_').filter(n => /^rack_reel_[LR]_\d$/.test(n.name)).map(node => ({ node, r0: [...node.r] }));
    this.#rackLamps = s3.nodesWith('rack_lamp_');
    this.#beacon    = s3.node('machine_beacon');
    this.#smokeAt   = s3.pose('fx_smoke').t;
    this.#steamAt   = s3.pose('fx_steam').t;
    const rnd = (a, b) => a + Math.random() * (b - a);
    this.#dust = Array.from({ length: DUST.n }, () => ({
      p: [0, 1, 2].map(a => rnd(DUST.min[a], DUST.max[a])), v: [rnd(-0.012, 0.012), rnd(-0.010, 0.004), rnd(-0.010, 0.010)], ph: rnd(0, 6.3),
    }));
    for (const [name, pad] of PROPS) s3.node(name).pickPad = pad;
    for (const n of this.#route) n.pickPad = 0.012;
    // what tells one room from another: paint on the walls, cloth, wood, the lamp in the corner, the machine's own parts
    const glow = s3.light('L_green');
    this.#paint = {
      wall: s3.nodesWith('wall_').filter(n => n.dyn), baize: [s3.node('desk_baize'), s3.node('foe_ledge_felt')],
      wood: [s3.node('desk_top'), ...s3.nodesWith('desk_pedestal_')], lamp: [s3.node('glamp_shade'), s3.node('hatch_lamp_shade')], light: glow, glow: [...glow.color],
    };
    for (const key of ['visor', 'third', 'horns']) this.#extras[key] = s3.nodesWith('acc_' + key);
    this.#hall = new Hall(this.#ctx.renderer, this.#ctx.assets.hall);

    this.#slats   = s3.nodesWith('hatch_slat_');
    this.#hatchLamp = [s3.node('hatch_lamp_shade'), s3.node('hatch_lamp_glow')];
    this.#shelf   = [0, 1, 2, 3].map(k => s3.pose(`shelf_slot_${k}`));
    this.#btnRest = [...s3.node('btn_start').t];
    s3.node('key_7').pickPad = 0.012;
    s3.node('btn_start').pickPad = 0.015;
    this.#shopLight(0);
    s3.light('L_hand').gain = 0;
    s3.node('hatch_bell').pickPad = s3.node('hatch_reroll').pickPad = 0.02;

    this.#save = Save.load();
    if (this.#ctx.debug.seniority) this.#save.seniority = this.#ctx.debug.seniority;
    const own = this.#ctx.debug.awards ? this.#ctx.debug.awards.split(',').filter(id => AWARDS.some(a => a.id === id)) : null;
    this.#perks = own ? carried(this.#save.perks, own, own) : carried(this.#save.perks, this.#save.awards, this.#save.worn);
    this.#ctx.pointer.consumeClick();
    this.#newRun();
    this.#startShift();
    if (this.#ctx.debug.shop || this.#ctx.debug.prize || this.#ctx.debug.hall) {   // test shortcuts: skip the duel, go straight to the hatch, the prize or the corridor
      this.#tw.clear();
      for (const m of this.#duel.move) s3.remove(m.node);
      this.#duel.move = [];
      this.#clearCards();
      this.#msgT = this.#talkT = this.#compute = 0;
      if (this.#ctx.debug.prize) {
        this.#face = this.#stance = 'dead';
        this.#dealPrize();
      } else if (this.#ctx.debug.hall) {
        this.#fade = 1;
        this.#toHall();
      } else {
        this.#run.talons = Math.max(this.#run.talons, 12);
        this.#openShop();
      }
    } else if (!this.#save.runs && !this.#ctx.debug.shift) {
      this.#paper = { k: 0 };              // a first night begins with the order: what is wanted of you
    }
  }

  update(dt) {
    this.#time += dt;
    this.#s3.time = this.#time;            // the gleam of a gold card goes by the room's clock
    const ptr = this.#ctx.pointer;
    if (this.#paper) {                     // the order is being read: the room breathes, but nothing moves on
      this.#paper.k = Math.min(1, this.#paper.k + dt * 4);
      this.#animateFace(dt);
      this.#animateBody(dt);
      this.#animateRoom(dt);
      if (ptr.takeClicks().length && this.#paper.k >= 1) { this.#paper = null; this.#fx('card'); }
      return;
    }
    this.#tw.update(dt);

    this.#compute = Math.max(0, this.#compute - dt);
    this.#faceT   = Math.max(0, this.#faceT - dt);
    this.#flash   = Math.max(0, this.#flash - dt);
    this.#msgT    = Math.max(0, this.#msgT - dt);
    this.#talkT   = Math.max(0, this.#talkT - dt);
    this.#animateFace(dt);
    this.#animateBody(dt);
    this.#animateRoom(dt);
    this.#holdHand(dt);
    this.#holdPrize(dt);
    this.#showForecast();
    for (const p of this.#pops) p.t += dt;
    this.#pops = this.#pops.filter(p => p.t < 1.2);

    for (const c of ptr.takeClicks()) this.#click(c.x, c.y, !!c.touch, wasLook(c));
    if (this.#hover) this.#hover.node.glow = [0, 0, 0];
    this.#hover  = this.#paper ? null : this.#pointed(ptr);
    this.#lifted = this.#hover?.held ?? null;
    if (this.#hover?.act) this.#hover.node.glow = this.#phase === 'shop' ? [0.22, 0.17, 0.08] : this.#inHall ? [0.16, 0.12, 0.06] : [0.10, 0.075, 0.03];
    // a tag slides out anew for every new thing
    const shown = this.#shown(), tagged = shown ? shown.hang ?? shown.node : null;
    if (tagged !== this.#tipNode) { this.#tipNode = tagged; this.#tipT = 0; }
    this.#tipT = Math.min(1, this.#tipT + dt / 0.12);
  }

  /**
   * What is pointed at. A mouse points at what is under it. A finger points at what is under it while it
   * is on the glass, and after that at the thing it touched last (see #click).
   */
  #pointed(ptr) {
    if (!ptr.touch || ptr.down) return ptr.inside ? this.#hit(ptr.x, ptr.y) : null;
    return this.#focus ? this.#targets().find(tg => tg.node === this.#focus) ?? null : null;
  }

  /**
   * The thing whose tag is out: what is pointed at. Under a finger that has only just come down nothing
   * is out yet: if the tag has come out, letting go will press nothing — that is how the two are told apart.
   */
  #shown() {
    const ptr = this.#ctx.pointer;
    return ptr.touch && ptr.down && !ptr.looking ? null : this.#hover;
  }

  render(renderer) {
    renderer.begin3D(0, 0, 0);
    if (this.#inHall) this.#hall.draw(); else this.#s3.draw(this.#cam);
    renderer.end3D();

    renderer.clear(0, 0, 0, 0);
    if (this.#fade > 0) renderer.fillRect(0, 0, W, H, 0, 0, 0, Math.round(this.#fade * 255));
    if (this.#inHall) {                    // over every open door, on its sign: the program that runs behind it
      for (const d of this.#hall.doors) {
        if (!d.choice || this.#fade > 0.6) continue;
        // a name too long for the plate is written in two lines (see sign.* in the dictionaries)
        const w = d.sign.world, [x, y] = this.#project([w[12], w[13], w[14]]), key = 'sign.' + d.choice.id, lines = (t(key) === key ? t('prog.' + d.choice.id) : t(key)).split('|');
        lines.forEach((l, i) => FontRu.drawText(renderer, l, x - Math.round(FontRu.measure(l) / 2), y - ((lines.length * 9 - 2) >> 1) + i * 9, ...SIGN_INK));
      }
    }
    if (this.#flash > 0) renderer.fillRect(0, 0, W, H, 220, 30, 20, Math.round(this.#flash / 0.4 * 110));

    const [where, purse] = this.#status();
    renderer.fillRect(0, 0, W, 11, 0, 0, 0, 150);
    FontRu.drawText(renderer, where, 3, 2, ...GREY);
    FontRu.drawText(renderer, purse, W - 3 - FontRu.measure(purse), 2, ...YELLOW);

    if (this.#atConsole && !this.#inHall) {
      this.#drawAir(renderer);
      this.#drawCaptions(renderer);
      this.#drawBadges(renderer);
      // the turn being counted: on every card that has had its say, the number it added, in the colour of
      // what it is; and over the card that is having its say right now, the same in words
      for (const f of this.#fired) {
        const [x, y] = this.#project(f.at);
        FontRu.plate(renderer, f.short, x, y - 2, ...f.color);
      }
      for (const f of this.#fired) {
        if (this.#time - f.t >= FIRE_STEP) continue;
        const [x, y] = this.#project(f.at);
        FontRu.plate(renderer, f.text, x, y - 15, ...f.color);
      }
    }

    if (this.#phase === 'shop') {
      const purse = this.#run.talons;
      // a price tag under every cell that still has something in it; one beyond your means is faded
      for (const o of this.#offers) {
        const [x, y] = this.#project(this.#shelf[o.cell].t);
        const text = o.kind === 'mod' ? t('shop.tagMod', o.price) : o.kind === 'scrap' ? t('shop.tagScrap', o.price) : String(o.price);
        Tip.label(renderer, text, x, y + 1, { color: COUPON, faded: o.price > purse });
      }
      // …beside the key that swaps the goods, what the next swap costs…
      const [kx, ky] = this.#project(this.#s3.node('hatch_reroll').t), swap = rerollPrice(this.#rerolls, this.#perks);
      Tip.label(renderer, String(swap), kx + 21, ky - 27, { color: COUPON, faded: swap > purse });
      // …and on the counter, right under the goods, the coupons you have to pay with
      const counter = this.#s3.node('hatch_shelf').world, [cx, cy] = this.#project([counter[12], counter[13], counter[14]]);
      Tip.label(renderer, t('shop.purse', purse), cx, cy - 4, { color: COUPON });
    }
    if ((this.#atConsole || this.#phase === 'shop') && !this.#inHall) {
      for (const p of this.#pops) {                // one with no place of its own is about coupons: it goes up into the purse
        const [x, y] = p.p ? this.#project([p.p[0], p.p[1] + p.t * 0.07, p.p[2]]) : [W - 20, 34 - Math.round(p.t * 14)];
        FontRu.plate(renderer, p.text, x, y - 7, ...p.color, 2);
      }
    }
    const ptr = this.#ctx.pointer;
    if (this.#phase === 'taken') {                // the card you picked: what it is on a slip beside it
      const e = this.#opened, have = this.#run.deck.filter(c => c.t === e.card.t).length;
      Tip.slip(renderer, cardTip(e.card, this.#s3.materials, this.#sealing ? t('foot.seal') : have ? t('foot.have', have) : t('foot.new')), PRIZE_SLIP);
    }
    // the lines under the bar: what has just been said — or, while nothing is, who you are up against
    const said = (text, ink) => wrap(text, LINE_MAX).forEach((l, i) => FontRu.plate(renderer, l, W / 2, 15 + i * 11, ...ink));
    if (this.#msgT > 0 && this.#msg) said(this.#msg, AMBER);
    else if (this.#phase === 'play') {
      const foe = this.#duel.foe, name = t('prog.' + foe.id);
      // a first night on a phone: how to read a card without playing it
      if (ptr.touch && !this.#save.runs && this.#run.shift === 0 && this.#duel.turn <= 2 && !this.#program.length) said(t('hint.touch'), GREY);
      else said(foe.trait ? t('status.trait', name, t('trait.' + foe.trait)) : `«${name}»`, TRAIT_INK);
    }
    if (this.#phase === 'over' && this.#last) FontRu.plate(renderer, this.#last, W / 2, H - 24, ...GREEN);

    const shown = this.#paper ? null : this.#shown();
    if (shown) {
      const press = shown.act && shown.verb ? t(ptr.touch ? 'tip.tap' : 'tip.click', shown.verb) : undefined;
      // what cannot be taken back is read off a slip at the bottom; a finger gets a stub for it and needs no foot
      if (shown.ask) Tip.slip(renderer, { ...shown.tip, foot: shown.tip.foot ?? (ptr.touch ? undefined : press) }, ASK_SLIP);
      else Tip.draw(renderer, { ...shown.tip, foot: shown.tip.foot ?? press }, this.#anchor(shown.hang ?? shown.node), this.#tipT);
    }
    if (!this.#paper) for (const b of this.#stubs()) {
      const hot = !!b.act && ptr.inside && within(ptr, b) && (!ptr.touch || ptr.down);
      Tip.stub(renderer, b.text, b, { color: b.color, price: b.price, faded: b.faded ?? !b.act, hot, down: hot && ptr.down });
    }
    if (this.#paper) Tip.sheet(renderer, this.#orderSheet(), this.#paper.k);
  }

  /**
   * The backbuffer rectangle a thing covers, through the camera of the last draw — its tag hangs on it.
   * A thing too big to hang a tag on (the machine, a rack) gives the spot the pointer is on instead.
   */
  #anchor(node) {
    const ptr = this.#ctx.pointer, spot = { x0: ptr.x - 5, y0: ptr.y - 7, x1: ptr.x + 5, y1: ptr.y + 9 };
    if (!node.aabb) return spot;
    const { min, max } = node.aabb;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < 8; i++) {
      const [x, y] = this.#project(mat4.transformPoint(node.world, [i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]]));
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    return x1 - x0 > 90 || y1 - y0 > 90 || !Number.isFinite(x0 + x1 + y0 + y1) ? spot : { x0, y0, x1, y1 };
  }

  /** The order on the clipboard, typed out: the aim of the quarter, how a turn goes, what a reprimand costs. */
  #orderSheet() {
    const run = this.#run, limit = reprimandLimit(this.#perks);
    const lines = t('order.text', SHIFTS, limit, t(this.#ctx.pointer.touch ? 'order.touch' : 'order.mouse')).split('|');
    if (run.reprimands) lines.push('', t('order.now', run.reprimands, limit));
    return { title: t('order.title'), sub: t('order.sub'), lines, sign: t('order.sign'), foot: t('order.foot') };
  }

  destroy() {
    this.#tw.clear();
  }

  /**
   * The bar at the top, its left and its right end: where you are in the quarter, and your coupons. Who you
   * are up against is said under it (see render), how many swaps are left is written on their key.
   * @returns {[string, string]}
   */
  #status() {
    const run = this.#run, hall = this.#inHall;
    const where = [t('status.quarter', run.quarter), t('status.shift', run.shift + (hall ? 2 : 1), SHIFTS)];
    if (hall) where.push(t('status.hall'));
    return [where.join('  '), t('status.talons', run.talons)];
  }

  // ── Run and duel flow ────────────────────────────────────────────────────

  /** A fresh quarter: what you carry in comes from the personnel office, everything else starts over. */
  #newRun() {
    const s = this.#save, perks = this.#perks, dbg = this.#ctx.debug, first = Math.min(SHIFTS, dbg.shift || 1) - 1;
    // the programs of the quarter, shift by shift: the one you start with, the commission at the end, and
    // in between whatever is behind the doors you pick (null until you have)
    const enemies = Array(SHIFTS).fill(null), doors = doorChoices(first, [], s.quarter);
    enemies[SHIFTS - 1] = doorChoices(SHIFTS - 1, [], s.quarter)[0];
    enemies[first] = (dbg.prog && programOf(dbg.prog, first, s.quarter)) || doors[Math.floor(Math.random() * doors.length)];
    this.#run = {
      quarter: s.quarter, enemies, shift: first,
      reprimands: 0, wins: 0, talons: startTalons(perks), mods: startMods(perks), deck: starterDeck(perks),
      results: [],
    };
    if (dbg.trait) for (const e of enemies) if (e) e.trait = dbg.trait;
    // «atk5,def4.rush»: a strike 5 and a shield 4 stamped «срочно»
    const forced = [...(dbg.deck ?? '').matchAll(/([a-z]+)(\d+)(?:\.([a-z]+))?/g)].filter(m => m[1] in TYPES)
      .map(m => ({ t: m[1], v: TYPES[m[1]].blank ? 0 : Number(m[2]), ...(m[3] in STAMPS && stampable(m[1], m[3]) ? { s: m[3] } : {}) }));
    if (forced.length) this.#run.deck = [...forced, ...forced.map(c => ({ ...c }))];     // twice over, so the pile does not run dry
    this.#sealDue = !!perks.seal && !(dbg.shop || dbg.prize || dbg.hall);
    this.#syncMods();
    this.#syncReprimands();
  }

  #startShift() {
    const run = this.#run, dbg = this.#ctx.debug, perks = this.#perks, foe = run.enemies[run.shift];
    const foeMax = dbg.foeHp || foe.hp, hpMax = dbg.hp || maxHp(run.mods, perks);
    this.#duel = {
      foe, foeMax, foeHp: foeMax, hpMax, hp: hpMax, discards: discardsPerShift(run.mods, perks),
      size: handSize(foe), turn: 0, draw: stackOf(run.deck), used: [], move: [],
      power: 0,               // overclock gathered in this shift: every strike of yours is that much stronger
      fresh: true,            // no card of yours has been played in this shift yet (see shockOf)
      guard: 0,               // armour left standing from the turns before: a shield you have not had to put up
      heat: 0,                // overheating stoked up in this shift: the machine loses that much as every turn begins
    };
    this.#hand    = Array(HAND_SIZE).fill(null);
    this.#program = [];
    this.#last    = '';
    this.#face    = 'calm';
    this.#wheelIn(foe.id);
    this.#syncRoute();
    this.#syncMods();
    this.#setDisplay('tablo_norm', foeMax);
    this.#setDisplay('tablo_out', hpMax);
    if (this.#sealDue) return this.#dealSeal();     // first the stamp, then the first hand
    this.#beginShift();
  }

  /** The machine says who it is tonight, and the first turn begins. */
  #beginShift() {
    const foe = this.#duel.foe;
    // said from the queue, not at once: while the order is being read the queue stands still
    this.#tw.after(0.01, () => this.#say(t('say.shiftStart', t('prog.' + foe.id), t('trait.' + (foe.trait ?? 'none'))), 4, 'evm'));
    this.#startTurn();
  }

  /** «Ударник»: how many of the cards on the table work once more this turn. */
  #shock() {
    return shockOf(this.#perks, this.#duel.fresh);
  }

  /** The machine lays out what it is about to do, then you draw up to a full hand. */
  #startTurn() {
    const s3 = this.#s3, d = this.#duel;
    this.#phase   = 'busy';
    this.#compute = 0.45;
    this.#frozen  = null;
    this.#passArmed = false;
    const cards = enemyMove(d.foe, { turn: d.turn++, hpFrac: d.foeHp / d.foeMax });
    // it takes its stance first, then deals the cards out of its mouth onto the tray
    const seen = cards.filter(c => !c.hidden);
    const hits = seen.some(c => c.t === 'atk' || c.t === 'pierce'), guards = seen.some(c => c.t === 'def');
    this.#tw.after(0.45, () => {
      this.#face   = hits ? 'angry' : 'calm';
      this.#stance = hits && guards ? 'mixed' : hits ? 'attack' : guards ? 'defend' : seen.some(c => c.t === 'heal') ? 'heal' : 'idle';
    });
    d.move = cards.map((card, i) => {
      const node = s3.add(`foe_${this.#seq++}`, cardGeom(card, s3.materials), { t: this.#mouthPos(), r: this.#foePose.r, s: [FOE_SCALE, FOE_SCALE, FOE_SCALE] });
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

  /**
   * A new program is a new room and a new machine: the paint, the cloth and the wood are its own, the lamp
   * in the corner has its colour, and the box that rolls out of the dark is built its way — broader or
   * narrower, with a mouth of its own width and the parts only it wears.
   */
  #wheelIn(id) {
    const p = this.#persona = lookOf(id), paint = this.#paint, plain = p === LOOKS.ledger;
    const flat = c => (plain ? null : { color: c, emit: [0, 0, 0] });          // the plain room is the one the scene was built as
    for (const n of paint.wall)  n.override = flat(p.wall);
    for (const n of paint.baize) n.override = flat(p.baize);
    for (const n of paint.wood)  n.override = flat(p.wood);
    for (const n of paint.lamp) n.override = plain ? null : { color: p.lamp, emit: p.lamp.map(v => v * 1.1) };
    const top = Math.max(...p.lamp);
    paint.light.color = plain ? paint.glow : p.lamp.map(v => 0.4 + 0.6 * v / top);
    for (const [key, nodes] of Object.entries(this.#extras)) for (const n of nodes) n.visible = p.extra.includes(key);
    const box = this.#machine;
    box.node.s = [box.s0[0] * p.wide, box.s0[1], box.s0[2]];
    const mid = (this.#mouth.length - 1) / 2;
    this.#mouth.forEach((n, i) => { n.visible = Math.abs(i - mid) <= (p.mouth - 1) / 2; });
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
    const d = this.#duel, s3 = this.#s3;
    let delay = 0.1;
    for (let slot = 0; slot < d.size; slot++) {
      if (this.#hand[slot]) continue;
      if (!d.draw.length) d.draw = shuffle(d.used.splice(0));
      if (!d.draw.length) break;
      // the card waits on the stack, face lit only by the lamp; once dealt, #holdHand flies it up to the others
      const card = d.draw.pop();
      const node = s3.add(`card_${this.#seq++}`, cardGeom(card, s3.materials, { emit: HAND_GLOW }),
                          { ...this.#deckPose, s: [DECK_SCALE, DECK_SCALE, DECK_SCALE] });
      const c = this.#hand[slot] = { card, slot, node, held: false, token: 0 };
      node.tint    = [1, 1, 1, 0];
      node.visible = false;
      this.#tw.after(delay, () => { node.visible = true; c.held = true; this.#fx('deal'); });
      delay += 0.09;
    }
    this.#tw.after(Math.max(delay + 0.3, 1.0), done);
  }

  /** The cards still in your hand, left to right. */
  #inHand() {
    return this.#hand.filter(c => c && !this.#program.includes(c));
  }

  /**
   * Every frame the held cards ease towards their places in the hand: the fan closes up when a card
   * leaves it and opens when one comes back, and the card under the pointer rises clear of the others.
   */
  #holdHand(dt) {
    const cards = this.#inHand(), cam = this.#camConsole, k = 1 - Math.exp(-dt * 13);
    cards.forEach((c, i) => {
      if (!c.held) return;
      const to = handPose(cam, i, cards.length, c === this.#lifted && this.#phase === 'play'), n = c.node;
      n.t = lerp3(n.t, to.t, k);
      n.r = quat.slerp(n.r, to.r, k);
      n.s = lerp3(n.s, to.s, k);
      n.tint = [1, 1, 1, lerp(n.tint[3], 1, k)];
    });
  }

  /**
   * Send a card of yours somewhere on the table: there it is `scale` times life size and lit by the lamp
   * alone. A later flight of the same card takes over from an earlier one.
   */
  #fly(c, pose, scale, dur, opts = {}) {
    const node = c.node, token = ++c.token;
    let from = null;
    this.#tw.add(dur, k => {
      if (c.token !== token) return;
      from ??= { t: [...node.t], r: [...node.r], s: node.s[0], a: node.tint[3] };
      const s = lerp(from.s, scale, k);
      node.t = lerp3(from.t, pose.t, k);
      node.r = quat.slerp(from.r, pose.r, k);
      node.s = [s, s, s];
      node.tint = [1, 1, 1, lerp(from.a, 0, k)];
    }, { ...opts, done: () => { if (c.token === token) opts.done?.(); } });
  }

  /** The chosen cards lie in the numbered places, in the order they will be played. */
  #layoutProgram() {
    this.#program.forEach((c, i) => {
      c.held = false;
      this.#fly(c, this.#slotPose[i], PLAY_SCALE, 0.18, { ease: easeOut });
    });
  }

  /**
   * The places lit on the table: as many as you may play, and one more for every card stamped «срочно» you
   * hold; all of them while the gold «пятилетка» is in your hand or on the table.
   */
  #places() {
    if (this.#hand.some(c => c && c.card.s === 'plan')) return TABLE;
    return Math.min(TABLE, playsPerTurn(this.#run.mods) + this.#hand.filter(c => c && c.card.s === 'rush').length);
  }

  #toProgram(c) {
    const max = playsPerTurn(this.#run.mods), laid = this.#program.map(p => p.card);
    if (!mayPlay(c.card, laid, this.#run.mods)) {
      this.#fx('deny');
      return this.#say(laid.length >= TABLE ? t('say.tableFull', TABLE) : laid.some(x => x.s === 'rush') ? t('say.maxPlain', max) : t('say.maxCards', max));
    }
    this.#program.push(c);
    this.#passArmed = false;
    this.#fx('card');
    this.#layoutProgram();
  }

  #toHand(c) {
    this.#program.splice(this.#program.indexOf(c), 1);
    this.#fx('card');
    // the card that let the turn take more (the gold «пятилетка») takes the cards laid over the usual number back with it
    const keep = stillPlayed(this.#program.map(p => p.card), this.#run.mods);
    for (const p of [c, ...this.#program.filter(p => !keep.includes(p.card))]) {
      p.token++;               // whatever flight it was on is over
      p.held = true;
    }
    this.#program = this.#program.filter(p => keep.includes(p.card));
    this.#layoutProgram();
  }

  /**
   * The whole calculation of a turn if `cards` were played against the machine's move: both sides' totals,
   * the exchange and the reserves before and after. The forecast (`all` = false) leaves out a face-down
   * card and is marked `blind`; the real exchange counts it. `signed` is the gold «акт приёмки» at work:
   * the machine would be left with next to nothing, so it is left with nothing. `guard1` is the armour
   * that will still be standing when the turn is counted.
   */
  #calc(cards, all) {
    const d = this.#duel;
    const theirs = d.move.map(m => m.card).filter(c => all || !c.hidden);
    const you = tally(cards, this.#run.mods, d.power, this.#shock(), d.guard), foe = foeTally(theirs, d.foe, you.jam), ex = resolve(you, foe);
    const left = settle(d.foeHp, d.foeMax, ex.dmgFoe, ex.healFoe), act = accepted(cards, left);
    return { you, foe, ex, foe0: d.foeHp, hp0: d.hp, signed: act, guard1: guardLeft(you, foe),
             foe1: act ? 0 : left, hp1: settle(d.hp, d.hpMax, ex.dmgYou, ex.healYou),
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
    // a turn with no cards is a turn too (nothing in the hand is worth playing) — but not by a slip of the hand
    if (!this.#program.length && !this.#passArmed) { this.#passArmed = true; this.#fx('deny'); return this.#say(t('say.passSure'), 4); }
    this.#passArmed = false;
    this.#phase = 'busy';
    this.#say('', 0);
    this.#fx('button');

    const btn = s3.node('btn_start');
    this.#tw.add(0.22, k => { btn.t = [this.#btnRest[0], this.#btnRest[1] - 0.014 * Math.sin(k * Math.PI), this.#btnRest[2]]; });

    const mine = this.#program.splice(0), played = mine.map(c => c.card), out = this.#calc(played, true);
    this.#frozen = this.#calc(played, false);        // the displays hold this turn's numbers until the next one
    const STEP = FIRE_STEP, n = d.move.length;
    const read = reading(played, this.#run.mods, d.power, this.#shock(), d.guard), foeHits = out.foe.atk + out.foe.pierce > 0;
    if (mine.length) d.fresh = false;                // the shift has had its first card: «ударник» has done his bit
    d.heat += out.you.heat;                          // stoked up from this moment on; it takes its toll when the next turn begins

    // your cards have their say first, left to right, each in its own place: nothing leaves the table
    // until the turn is counted
    mine.forEach((c, i) => {
      this.#hand[c.slot] = null;
      // an echo — and the gold «вечная» — goes back on top of the stack: it is the first card dealt next turn
      (comesBack(c.card) ? d.draw : d.used).push(c.card);
      const rest = this.#slotPose[i].t, kind = read.kinds[i], dud = read.idle[i] || (kind === 'counter' && !foeHits);
      this.#fire(() => c.node, rest, 0.15 + i * STEP, fireWord(dud ? null : kind, read.worth[i]),
                 b => { c.node.t = [rest[0], rest[1] + 0.025 * b, rest[2]]; });
    });

    // then the machine's, the same way; a face-down card turns over before the first of them
    const t1 = 0.15 + mine.length * STEP + 0.15;
    const theirs = jammed(d.move.map(m => m.card), out.you.jam), theirWorth = effective(theirs);
    d.move.forEach((m, i) => {
      if (m.card.hidden) {
        this.#tw.after(t1 - 0.12, () => {
          s3.remove(m.node);
          m.card = { ...m.card, hidden: false };
          m.node = s3.add(`foe_${this.#seq++}`, cardGeom(m.card, s3.materials), { t: this.#foeAt(i, n, 0, 0), r: this.#foePose.r, s: [FOE_SCALE, FOE_SCALE, FOE_SCALE] });
          this.#frozen = out;
        });
      }
      const missed = out.you.dodge && (m.card.t === 'atk' || m.card.t === 'pierce');
      this.#fire(() => m.node, this.#foeAt(i, n, 0, 0), t1 + i * STEP,
                 missed ? [t('fire.miss'), GREEN] : fireWord(m.card.t, theirWorth[i]),
                 b => { m.node.t = this.#foeAt(i, n, 0, 0.025 * b); });
    });

    // and both reserves move at once
    this.#tw.after(t1 + n * STEP + 0.1, () => {
      const foe0 = d.foeHp, hp0 = d.hp;
      d.foeHp = out.foe1;
      d.hp    = out.hp1;
      d.power = out.you.power;
      d.guard = out.guard1;
      if (d.foeHp !== foe0) this.#pop(signed(d.foeHp - foe0), this.#above('tablo_norm_window'), d.foeHp < foe0 ? RED : GREEN);
      if (d.hp !== hp0)     this.#pop(signed(d.hp - hp0), this.#above('tablo_out_window'), d.hp < hp0 ? RED : GREEN);
      if (d.foeHp < foe0) { this.#faceTmp = 'hurt'; this.#faceT = 0.9; }
      if (d.hp < hp0)     this.#flash = 0.4;
      // a card stamped «выслуга» has served once more: from now on it is worth one more
      // …and the gold «вечная» too, until the shift is over
      mine.forEach((c, i) => {
        const note = { tenure: 'note.tenure', eternal: 'note.eternal' }[c.card.s], at = this.#slotPose[i].t;
        if (note) this.#pop(t(note, stampBonus(c.card.s)), [at[0], at[1] + 0.04, at[2]], GREEN);
      });
      served(played);
      // the gold «акт приёмки»: what was left of the machine is written off
      if (out.signed) mine.forEach((c, i) => { if (c.card.s === 'accept') { const at = this.#slotPose[i].t; this.#pop(t('note.accept'), [at[0], at[1] + 0.04, at[2]], YELLOW); } });
      if (out.you.talons) {                              // a job on the side pays on the spot
        this.#run.talons += out.you.talons;
        this.#pop(signed(out.you.talons), null, YELLOW);
        this.#tw.after(0.36, () => this.#fx('buy'));
      }
      this.#fx(d.foeHp < foe0 ? 'hit' : d.foeHp > foe0 ? 'foeHeal' : null);
      this.#tw.after(d.foeHp === foe0 ? 0 : 0.18, () => this.#fx(d.hp < hp0 ? 'hurt' : d.hp > hp0 ? 'heal' : null));
      this.#tw.add(0.5, k => {
        this.#setDisplay('tablo_norm', Math.round(lerp(foe0, d.foeHp, k)));
        this.#setDisplay('tablo_out', Math.round(lerp(hp0, d.hp, k)));
      });
      // the turn is counted, and the table is cleared from both sides together: your cards go down the
      // reader, the machine's back into its mouth
      const LEAVE = 0.45, sink = CARD_H * PLAY_SCALE + 0.02;
      this.#tw.after(LEAVE, () => { this.#fired = []; });
      mine.forEach((c, i) => {
        this.#fly(c, this.#readerPose, PLAY_SCALE, 0.18, {
          delay: LEAVE + i * 0.06,
          done: () => {
            this.#fx('feed');
            const from = [...c.node.t], dn = this.#readerDown;
            this.#tw.add(0.14, k => { c.node.t = [from[0] + dn[0] * sink * k, from[1] + dn[1] * sink * k, from[2] + dn[2] * sink * k]; },
                         { done: () => s3.remove(c.node) });
          },
        });
      });
      d.move.forEach(m => this.#tw.move(m.node, this.#mouthPos(), this.#foePose.r, 0.25,
                                        { delay: LEAVE, done: () => s3.remove(m.node) }));
      d.move = [];
      this.#tw.after(1.0, () => {
        if (d.foeHp <= 0) return this.#shiftWon();
        if (d.hp <= 0)    return this.#shiftLost();
        this.#overheat(() => this.#startTurn());
      });
    });
  }

  /**
   * «Перегрев»: before the machine lays out its next move it loses what has been stoked up — no shield is
   * up yet, and no rest taken. If that is the last of its reserve, the shift is won there and then.
   * @param {() => void} then  the turn that begins, if it is still standing
   */
  #overheat(then) {
    const d = this.#duel;
    if (!d.heat) return then();
    const foe0 = d.foeHp;
    d.foeHp = overheated(foe0, d.heat);
    this.#frozen = null;                                   // the last turn's numbers are no longer what the displays count from
    this.#pop(t('note.heatTick', foe0 - d.foeHp), this.#above('tablo_norm_window'), AMBER);
    this.#faceTmp = 'hurt'; this.#faceT = 0.7;
    this.#fx('hit');
    this.#tw.add(0.4, k => this.#setDisplay('tablo_norm', Math.round(lerp(foe0, d.foeHp, k))));
    this.#tw.after(0.7, () => (d.foeHp <= 0 ? this.#shiftWon() : then()));
  }

  /**
   * A card on the table has its say: it comes up off its place and lights, and a word over it tells what
   * it adds to the turn («УДАР 8»). The word goes when the next card speaks; the number stays on the card
   * until the table is cleared, so the whole sum can be read off the table.
   * @param {() => object} node  the card's node at that moment (a face-down card is another node once turned over)
   * @param {number[]} at        where the card lies
   * @param {[string, number[]]} word
   * @param {(b: number) => void} lift  moves the card: b goes from 0 up to 1 and back
   */
  #fire(node, at, delay, [text, color], lift) {
    const short = text.replace(/^[^\d+-]*/, '') || '0';          // «ДАЛЬШЕ +3» → «+3», «ВПУСТУЮ» → «0»
    this.#tw.after(delay, () => { this.#fx('tick'); this.#fired.push({ at, text, short, color, t: this.#time }); });
    this.#tw.add(0.3, k => {
      const b = Math.sin(k * Math.PI);
      lift(b);
      node().glow = [0.30 * b, 0.24 * b, 0.12 * b];
    }, { delay, ease: linear });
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
      this.#fly(c, { t: [c.node.t[0] - 1.6, c.node.t[1] + 0.05, c.node.t[2] + 0.2], r: c.node.r }, PLAY_SCALE, 0.3,
                { done: () => this.#s3.remove(c.node) });
    }
    this.#tw.after(0.3, () => this.#refill(() => { this.#phase = 'play'; }));
  }

  #clearCards() {
    for (const c of this.#hand) if (c) { c.token++; this.#s3.remove(c.node); }
    this.#hand    = Array(HAND_SIZE).fill(null);
    this.#program = [];
    this.#lifted  = null;
    this.#fired   = [];
  }

  #shiftWon() {
    const run = this.#run, d = this.#duel;
    run.wins++;
    run.results[run.shift] = 'won';
    this.#syncRoute();
    this.#frozen = null;
    this.#clearCards();
    this.#face   = 'dead';
    this.#stance = 'dead';
    if (run.shift + 1 >= SHIFTS) return this.#endRun('passed');
    const earned = talonsFor(d.hp, run.mods);
    run.talons += earned;
    this.#say(t('say.won', t('prog.' + d.foe.id), earned), 3, 'evm');
    this.#tw.after(2.0, () => this.#dealPrize());
  }

  #shiftLost() {
    const run = this.#run, limit = reprimandLimit(this.#perks);
    run.reprimands++;
    run.results[run.shift] = 'lost';
    this.#syncRoute();
    this.#frozen = null;
    this.#syncReprimands();
    this.#clearCards();
    this.#face   = 'glad';
    this.#stance = 'glad';
    this.#phase  = 'busy';
    if (run.reprimands >= limit)  return this.#endRun('fired');
    if (run.shift + 1 >= SHIFTS)  return this.#endRun('failed');
    this.#say(t('say.lost', run.reprimands, limit), 3.5, 'evm');
    this.#tw.after(2.6, () => this.#toHall());
  }

  // ── The corridor: three doors, a program of its own behind each ──

  /**
   * Out of the room into the corridor, won or lost. The doors there are the programs you may walk in on
   * next (see `doorChoices`): none you have met this quarter, none before its time; before the last shift
   * only one door is open, and the commission is behind it.
   */
  #toHall() {
    const run = this.#run, hall = this.#hall;
    this.#phase = 'busy';
    this.#tw.add(0.4, k => { this.#fade = Math.max(this.#fade, k); }, { done: () => {
      const doors = doorChoices(run.shift + 1, run.enemies.slice(0, run.shift + 1).filter(Boolean).map(e => e.id), run.quarter);
      if (this.#ctx.debug.trait) for (const e of doors) e.trait = this.#ctx.debug.trait;
      hall.set(doors);
      this.#inHall = true;
      this.#focus  = null;
      this.#say(t(doors.length > 1 ? 'say.hall' : 'say.hallLast'), 1e9);
      this.#tw.add(0.5, k => { this.#fade = 1 - k; }, { done: () => { this.#phase = 'hall'; } });
    } });
  }

  /** The door is pushed: it swings in, light falls out of the room, you walk into it — and the next shift begins there. */
  #enterDoor(door) {
    const run = this.#run, hall = this.#hall;
    this.#phase = 'busy';
    this.#say('', 0);
    this.#fx('door');
    this.#tw.add(0.6, k => hall.swing(door.k, k), { ease: easeOut });
    this.#tw.add(0.9, k => hall.walk(door.k, k * k), { delay: 0.35 });
    this.#tw.add(0.4, k => { this.#fade = k; }, { delay: 0.85, done: () => {
      run.shift++;
      run.enemies[run.shift] = door.choice;
      this.#inHall    = false;
      this.#focus     = null;
      this.#cam       = { ...this.#camConsole };
      this.#atConsole = true;
      this.#startShift();
      this.#tw.add(0.5, k => { this.#fade = 1 - k; });
    } });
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

  // ── The prize: three cards face down, and one of them is yours ──

  /**
   * A beaten program drops three cards out of its memory onto the tray, face down. You pick one, blind: it
   * goes into your deck whatever it turns out to be. The other two are turned over too, so that you see
   * what you did not get, and go back into the slot they fell out of.
   * With «глаз-алмаз» some of them fall face up (see prizeShown): those you pick knowing what they are.
   */
  #dealPrize() {
    const s3 = this.#s3, run = this.#run, S = [FOE_SCALE, FOE_SCALE, FOE_SCALE];
    const dbg = this.#ctx.debug;
    const cards = prizeCards(run.shift + 1, run.deck, this.#perks).map(c => (dbg.gold ? gilded(c) : dbg.stamps ? stamped(c, 1) : c));
    const shown = prizeShown(cards, this.#perks);
    this.#phase   = 'busy';
    this.#opened  = null;
    this.#sealing = false;
    this.#compute = 0.7;                                   // the dead box shudders as they come out
    this.#prize   = cards.map((card, i) => {
      const open = shown.includes(i);
      const node = s3.add(`prize_${this.#seq++}`, open ? cardGeom(card, s3.materials, { emit: HAND_GLOW }) : cardGeom({ ...card, hidden: true }, s3.materials),
                          { t: this.#mouthPos(), r: this.#foePose.r, s: S });
      if (open) node.tint = [1, 1, 1, 0];                  // on the tray it is lit by the room alone
      node.visible = false;
      this.#tw.after(i * 0.16, () => { node.t = this.#mouthPos(); node.visible = true; this.#fx('deal'); });
      this.#tw.move(node, this.#foeAt(i, cards.length, 0, 0), this.#foePose.r, 0.3, { delay: i * 0.16, ease: easeOut });
      return { card, node, i, of: cards.length, lift: 0, open, at: lift => this.#foeAt(i, cards.length, 0, lift) };
    });
    this.#tw.after(0.9, () => { this.#phase = 'prize'; this.#say(shown.length ? t('say.prizeEye', shown.length) : t('say.prize'), 1e9); });
  }

  /**
   * «Личный штамп»: before the first hand of the quarter three cards of your deck come off the stack onto
   * the places of the table, face up, each with a stamp it could carry. The one you pick keeps the stamp
   * for the quarter; the other two go back into the stack as they were. It goes the way a prize does —
   * pick, read, file — only these cards are yours already.
   */
  #dealSeal() {
    const s3 = this.#s3, S = [PLAY_SCALE, PLAY_SCALE, PLAY_SCALE], choices = sealChoices(this.#run.deck);
    this.#sealDue = false;
    if (!choices.length) return this.#beginShift();
    this.#phase   = 'busy';
    this.#opened  = null;
    this.#sealing = true;
    this.#prize   = choices.map(({ card: from, stamp }, i) => {
      const card = { ...from, s: stamp }, slot = this.#slotPose[i];
      const node = s3.add(`prize_${this.#seq++}`, cardGeom(card, s3.materials, { emit: HAND_GLOW }), { t: [...this.#deckPose.t], r: this.#deckPose.r, s: S });
      node.tint = [1, 1, 1, 0];
      node.visible = false;
      this.#tw.after(i * 0.16, () => { node.visible = true; this.#fx('deal'); });
      this.#tw.move(node, slot.t, slot.r, 0.3, { delay: i * 0.16, ease: easeOut });
      return { card, from, node, i, of: choices.length, lift: 0, open: true, at: lift => [slot.t[0], slot.t[1] + lift, slot.t[2]] };
    });
    this.#tw.after(0.9, () => { this.#phase = 'prize'; this.#say(t('say.seal'), 1e9); });
  }

  /** The face-down card under the pointer comes up off the tray; the others lie where they fell. */
  #holdPrize(dt) {
    if (this.#phase !== 'prize') return;
    const k = 1 - Math.exp(-dt * 14);
    for (const e of this.#prize) {
      e.lift = lerp(e.lift, this.#hover?.prize === e ? PRIZE_LIFT : 0, k);
      e.node.t = e.at(e.lift);
    }
  }

  /**
   * Turn a prize card over where it lies: up on its edge with its back to you, down again face up.
   * `emit` and `shade` are for the face: how much it shines by itself once lifted, and how dark it lies there.
   * A card that lies face up already only takes its shade.
   */
  #turnOver(e, delay, emit, shade, done) {
    const s3 = this.#s3, n = e.of, base = this.#foePose.r;
    if (e.open) return this.#tw.after(delay, () => { e.node.tint = [shade, shade, shade, 0]; done?.(); });
    const hop = CARD_W / 2 * FOE_SCALE + 0.01;             // on its edge the card must clear the tray
    const at = (angle, rest) => {
      e.node.r = quat.multiply(base, quat.fromAxisAngle([0, 0, 1], angle));
      e.node.t = this.#foeAt(e.i, n, 0, rest + (hop - rest) * Math.abs(Math.sin(angle)));
    };
    this.#tw.add(0.15, k => at(k * Math.PI / 2, e.lift), { delay, ease: linear, done: () => {
      const back = e.node;
      e.node = s3.add(`prize_${this.#seq++}`, cardGeom(e.card, s3.materials, { emit }), { t: back.t, r: back.r, s: back.s });
      e.node.tint = [shade, shade, shade, 0];
      s3.remove(back);
      this.#fx('card');
      this.#tw.add(0.15, k => at((k - 1) * Math.PI / 2, 0), { ease: linear, done });
    } });
  }

  /**
   * Pick one: it turns over and comes up to your eyes, and a slip beside it says what it is. It is yours —
   * there is nothing to decide, only to read. The other two turn over where they lie, darker: those stay
   * with the machine.
   */
  #openPrize(e) {
    const rare = isRare(e.card), gold = isGold(e.card), rest = this.#prize.filter(o => o !== e);
    this.#phase  = 'busy';
    this.#prize  = rest;
    this.#opened = e;
    this.#say('', 0);
    this.#turnOver(e, 0, HAND_GLOW, 1, () => {
      const to = heldPose(this.#camConsole, PRIZE_HELD), n = e.node, from = { t: [...n.t], r: [...n.r], s: n.s[0] };
      this.#fx(rare || gold ? 'rare' : 'card');
      this.#tw.add(0.35, k => {
        const s = lerp(from.s, to.s[0], k);
        n.t = lerp3(from.t, to.t, k);
        n.r = quat.slerp(from.r, to.r, k);
        n.s = [s, s, s];
        n.tint = [1, 1, 1, k];
      }, { ease: easeOut });
    });
    rest.forEach((o, i) => this.#turnOver(o, 0.4 + i * 0.2, 0, MISSED_SHADE));
    this.#tw.after(0.4 + rest.length * 0.2 + 0.35, () => {
      this.#phase = 'taken';
      this.#say(t(this.#sealing ? 'say.sealOpen' : gold ? 'say.prizeGold' : rare ? 'say.prizeRare' : e.card.s ? 'say.prizeStamp' : 'say.prizeOpen', cardName(e.card)), 1e9);
    });
  }

  /** The stub under the slip of the card that is held up: read the card, then file it. Big enough for a thumb. */
  #prizeButtons() {
    return [{ ...PRIZE_STUB, text: t('prize.take'), color: STUB_YES, act: () => this.#keepPrize() }];
  }

  /**
   * Yours goes into your stack, the two you did not pick go back into the slot they fell out of. Then the hatch opens.
   * With «личный штамп» all three go back into the stack — one of them stamped — and the shift begins.
   */
  #keepPrize() {
    const s3 = this.#s3, e = this.#opened, n = e.node, from = { t: [...n.t], r: [...n.r], s: n.s[0] };
    const to = { ...this.#deckPose, s: DECK_SCALE }, sealing = this.#sealing;
    this.#phase  = 'busy';
    this.#opened = null;
    if (sealing) e.from.s = e.card.s;
    else this.#run.deck.push(e.card);
    this.#fx('buy');
    this.#say(t('say.prizeTaken', cardName(e.card)), 2);
    this.#tw.add(0.3, k => {
      const s = lerp(from.s, to.s, k);
      n.t = lerp3(from.t, to.t, k);
      n.r = quat.slerp(from.r, to.r, k);
      n.s = [s, s, s];
      n.tint = [1, 1, 1, 1 - k];
    }, { done: () => s3.remove(n) });
    this.#prize.splice(0).forEach((o, i) => this.#tw.move(o.node, sealing ? this.#deckPose.t : this.#mouthPos(), sealing ? this.#deckPose.r : this.#foePose.r, 0.25,
                                                           { delay: 0.1 + i * 0.1, done: () => s3.remove(o.node) }));
    this.#tw.after(0.75, () => {
      if (!sealing) return this.#openShop();
      this.#sealing = false;
      this.#duel.draw = stackOf(this.#run.deck);          // the stack is laid anew: the card is in it with its stamp
      this.#beginShift();
    });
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
      this.#say(t(this.#goldOnShelf() ? 'shop.gold' : 'shop.open'), 4, 'clerk');
    });
  }

  /** Whether there is a gold card on the shelves: the supply manager says so himself. */
  #goldOnShelf() {
    return this.#offers.some(o => o.kind === 'card' && isGold(o.card));
  }

  /** The lamp over the hatch — its light, its shade and the strip under it — and the light on its shelves go on and off together. */
  #shopLight(k) {
    this.#s3.light('L_shop').gain  = k;
    this.#s3.light('L_shelf').gain = k;
    const [shade, strip] = this.#hatchLamp;                      // alpha scales what a thing gives off
    shade.tint = [1, 1, 1, k];
    strip.tint = [1 - k, 1 - k, 1 - k, k];                       // lit, it shows its own colour alone: the light right under it would bleach it
  }

  /** Fill the shelves: three goods from the rules in the first cells and the write-off bin in the last. */
  #stock(delay) {
    const s3 = this.#s3, m = s3.materials;
    for (const o of this.#offers) s3.remove(o.node);
    const run = this.#run;
    const goods = [...shopOffers(run.mods, this.#perks, run.shift + 1, run.deck), { kind: 'scrap', price: SCRAP_PRICE }];
    if (this.#ctx.debug.stamps) for (const o of goods) if (o.kind === 'card' && !o.card.s && (o.card = stamped(o.card, 1)).s) o.price += STAMP_PRICE;
    if (this.#ctx.debug.gold) {            // a gold card on the shelf whatever the odds: the first card that can be one
      const o = goods.find(x => x.kind === 'card' && gildable(x.card));
      if (o) { o.card = gilded(o.card); o.price = cardPrice(o.card); }
    }
    this.#offers = goods.map((offer, cell) => {
      const slot = this.#shelf[cell];
      let node;
      if (offer.kind === 'card') {
        const up = quat.rotate(slot.r, [0, 0, -1]), h = CARD_H / 2 * SHELF_CARD + 0.004;   // a card stands on its bottom edge
        node = s3.add(`offer_${this.#seq++}`, cardGeom(offer.card, m),
                      { t: [slot.t[0] + up[0] * h, slot.t[1] + up[1] * h, slot.t[2] + up[2] * h], r: slot.r,
                        s: [SHELF_CARD, SHELF_CARD, SHELF_CARD] });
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
    this.#tw.after(1.0, () => this.#toHall());
  }

  #buy(offer) {
    const run = this.#run;
    if (run.talons < offer.price) { this.#fx('deny'); return this.#say(t('shop.noTalons', offer.price)); }
    if (offer.kind === 'card') {
      run.deck.push(offer.card);
      this.#say(t('shop.toDeck', cardName(offer.card)));
    } else {
      if (run.mods.length >= MOD_SLOTS) { this.#fx('deny'); return this.#say(t('shop.noSlots')); }
      run.mods.push(offer.mod.id);
      this.#syncMods();
      this.#say(t('shop.installed', t('mod.' + offer.mod.id)));
    }
    this.#pay(offer.price);
    this.#offers.splice(this.#offers.indexOf(offer), 1);
    // the thing comes off the shelf towards you: it is yours now
    const node = offer.node, eye = this.#camShop.pos, to = lerp3(node.t, eye, 0.8);
    this.#tw.move(node, [to[0], to[1] - 0.3, to[2]], node.r, 0.3, { done: () => this.#s3.remove(node) });
  }

  /** Coupons leave the purse on the counter: the number goes down where you are looking. */
  #pay(price) {
    this.#run.talons -= price;
    this.#fx('buy');
    this.#pop(signed(-price), this.#above('hatch_shelf'), YELLOW);
  }

  /** Swap whatever is on the shelves for new goods; every swap in the same visit costs one coupon more. */
  #reroll() {
    const run = this.#run, price = rerollPrice(this.#rerolls, this.#perks);
    if (run.talons < price) { this.#fx('deny'); return this.#say(t('shop.noTalons', price)); }
    this.#pay(price);
    this.#rerolls++;
    this.#fx('button');
    this.#stock(0.1);
    if (this.#goldOnShelf()) this.#say(t('shop.gold'), 4, 'clerk');
  }

  // ── Writing a card off: the whole deck in your hands, you pick one ───────

  #openScrap() {
    const run = this.#run, s3 = this.#s3, cam = this.#camShop;
    if (run.deck.length <= MIN_DECK) { this.#fx('deny'); return this.#say(t('shop.minDeck', MIN_DECK)); }
    if (run.talons < SCRAP_PRICE)    { this.#fx('deny'); return this.#say(t('shop.noTalons', SCRAP_PRICE)); }
    this.#phase  = 'scrap';
    this.#marked = null;
    // the hatch goes dark behind the deck — its keys are right where the last row of cards comes, and must not
    // look like something to press — and the cards shine by themselves, as they do over the table
    this.#shopLight(0.1);
    this.#pile = this.#spread(run.deck, cam, HAND_GLOW);
    this.#say(t('scrap.title'), 1e9);
  }

  /**
   * A deck fanned out in a grid right in front of the camera, sorted by kind and value. With `emit` the
   * cards shine by themselves: no lamp reaches them where they are held.
   * @returns {{ card: object, node: object, home: number[], lift: number[] }[]}
   */
  #spread(deck, cam, emit = 0) {
    const s3 = this.#s3;
    const fwd = quat.rotate(cam.rot, [0, 0, -1]), right = quat.rotate(cam.rot, [1, 0, 0]), up = quat.rotate(cam.rot, [0, 1, 0]);
    const facing = quat.multiply(cam.rot, quat.fromAxisAngle([1, 0, 0], Math.PI / 2));
    const cards = [...deck].sort((a, b) => PILE_ORDER.indexOf(a.t) - PILE_ORDER.indexOf(b.t) || a.v - b.v);
    const { cols, rows, stepX, stepY, scale } = gridLayout(cards.length, PILE_WIDTH);
    return cards.map((card, i) => {
      const cx = (i % cols - (cols - 1) / 2) * stepX, cy = ((rows - 1) / 2 - Math.floor(i / cols)) * stepY + PILE_RISE;
      const home = [0, 1, 2].map(a => cam.pos[a] + fwd[a] * PILE_DIST + right[a] * cx + up[a] * cy);
      const node = s3.add(`pile_${this.#seq++}`, cardGeom(card, s3.materials, { emit }), { t: home, r: facing, s: [scale, scale, scale] });
      this.#tw.after(i * 0.012, () => this.#fx('deal'));
      return { card, node, home, lift: fwd.map(v => -v * 0.035) };
    });
  }

  // ── A look through your own deck, at the table ───────────────────────────

  /** The stack on the table is yours to look through: the whole deck, the cards already played this shift lying dark. */
  #openDeck() {
    const d = this.#duel, run = this.#run;
    this.#phase = 'deck';
    this.#fx('card');
    for (const c of this.#inHand()) c.node.visible = false;         // the hand is out of the way meanwhile
    const gone = d.used.map(c => c.t + c.v);                         // they come back when the stack runs out
    this.#view = this.#spread(run.deck, this.#camConsole, HAND_GLOW);
    for (const e of this.#view) {
      const k = gone.indexOf(e.card.t + e.card.v);
      if (k < 0) continue;
      gone.splice(k, 1);
      e.used = true;
      e.node.tint = [0.4, 0.4, 0.4, 0.35];
    }
    this.#say(t('say.deck', run.deck.length), 1e9);
  }

  #closeDeck() {
    for (const e of this.#view) this.#s3.remove(e.node);
    this.#view = [];
    for (const c of this.#inHand()) c.node.visible = true;
    this.#phase = 'play';
    this.#say('', 0);
    this.#fx('card');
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
    this.#pay(SCRAP_PRICE);
    this.#closeScrap(t('shop.scrapped', cardName(entry.card), run.deck.length));
  }

  #closeScrap(line = '') {
    const s3 = this.#s3;
    for (const e of this.#pile) s3.remove(e.node);
    this.#pile   = [];
    this.#marked = null;
    this.#shopLight(1);
    this.#phase = 'shop';
    this.#say(line, line ? 2.6 : 0);
  }

  /** The two buttons under the fanned deck: confirm (once a card is pulled out) and cancel. */
  #scrapButtons() {
    return [
      { x: 6, y: H - 44, w: 142, h: 36, text: t('key.scrap'), price: SCRAP_PRICE, color: STUB_NO, act: this.#marked ? () => this.#confirmScrap() : null },
      { x: 154, y: H - 44, w: 80, h: 36, text: t('scrap.cancel'), act: () => { this.#fx('tick'); this.#closeScrap(); } },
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

  /**
   * Everything the pointer can land on right now: the node, its tag, what a press does and how the tag
   * words that (`verb`; `key` is the word and the price for the key that does it). `ask` marks a press that cannot be taken back: a finger points at such a thing
   * first and presses it with the stub (see #askStub). `now` marks one that is itself no more than a look.
   */
  #targets() {
    const s3 = this.#s3, m = s3.materials, run = this.#run, d = this.#duel, out = [];
    const add = (node, tip, act = null, verb = '', key = null) => {
      const tg = { node, tip: typeof tip === 'string' ? tipOf(tip) : tip, act, verb, key };
      out.push(tg);
      return tg;
    };
    const modTip = mod => ({ title: t('mod.' + mod.id), color: printColor(mod.color), text: t(`mod.${mod.id}.desc`) });

    if (this.#phase === 'hall') {
      // a door says what runs behind it, what that does to a duel and how strong it is tonight; the tag hangs on the sign
      for (const d of this.#hall.doors) {
        const c = d.choice, tip = !c ? tipOf(t('hint.doorShut'))
          : { title: `«${t('prog.' + c.id)}»`, text: t('trait.' + (c.trait ?? 'plain')) + '\n' + t('door.stats', c.hp, c.lo, c.hi) };
        for (const node of [d.leaf, d.sign]) add(node, tip, c ? () => this.#enterDoor(d) : null, t('do.enter')).ask = true;
      }
      return out;
    }

    if (this.#phase === 'shop') {
      // a thing you cannot pay for says so at the bottom of its tag, where the price of a press would be
      const short = (tg, price) => { if (run.talons < price) { tg.tip.foot = t('shop.poor', price, run.talons); tg.poor = true; } };
      for (const o of this.#offers) {
        if (o.kind === 'scrap') { short(add(o.node, t('hint.scrapBin'), () => this.#openScrap(), t('do.scrap', o.price), [t('key.pick'), o.price]), o.price); continue; }
        short(add(o.node, o.kind === 'card' ? cardTip(o.card, m) : modTip(o.mod), () => this.#buy(o), t('do.buy', o.price), [t('key.buy'), o.price]), o.price);
      }
      const swap = rerollPrice(this.#rerolls, this.#perks);
      short(add(s3.node('hatch_reroll'), t('hint.reroll'), () => this.#reroll(), t('do.reroll', swap), [t('key.swap'), swap]), swap);
      add(s3.node('hatch_bell'), t('hint.bell'), () => this.#closeShop(), t('do.close'));
      for (const tg of out) tg.ask = true;
      return out;
    }
    if (this.#phase === 'scrap') {
      for (const e of this.#pile) add(e.node, cardTip(e.card, m), () => this.#mark(e)).now = true;
      return out;
    }
    if (this.#phase === 'deck') {
      for (const e of this.#view) add(e.node, cardTip(e.card, m, e.used ? t('foot.used') : undefined));
      return out;
    }
    if (this.#phase === 'prize') {
      // a card that lies face up says what it is, and is not taken by a slip of the finger: what you see you choose
      for (const e of this.#prize) {
        const tg = e.open ? add(e.node, cardTip(e.card, m), () => this.#openPrize(e), t('do.pick'), [t('key.pick')])
                          : add(e.node, t('hint.prize'), () => this.#openPrize(e), t('do.pick'));
        tg.prize = e;
        tg.ask = e.open;
      }
      return out;
    }
    if (this.#phase === 'taken') {                 // the card held up has a slip of its own (see render); the other two have tags
      for (const o of this.#prize) add(o.node, cardTip(o.card, m, t(this.#sealing ? 'foot.unsealed' : 'foot.missed')));
      return out;
    }
    if (this.#phase !== 'play') return out;

    const prog = this.#program, read = reading(prog.map(c => c.card), run.mods, d.power, this.#shock(), d.guard);
    for (const c of this.#hand) {
      if (!c || !c.node.visible) continue;
      const at = prog.indexOf(c), tip = cardTip(c.card, m);
      if (at >= 0 && c.card.t === 'copy') {              // carbon paper on the table says what it has turned into
        const kind = read.kinds[at];
        tip.text += '\n' + (kind ? t('text.copyNow', `${t('type.' + kind)} ${read.worth[at]}`) : t('text.copyNone'));
      } else if (at >= 0 && read.idle[at]) {             // a boost with no card after it to take it
        tip.text += '\n' + t('text.gearNone');
      }
      const tg = add(c.node, tip, () => (at >= 0 ? this.#toHand(c) : this.#toProgram(c)), t(at >= 0 ? 'do.back' : 'do.play'));
      if (at < 0) tg.held = c;
    }
    const plays = playsPerTurn(run.mods), places = this.#places();
    this.#marks.forEach((n, k) => add(n, k < places ? t('hint.slot', k + 1) : t('hint.slotLocked')));
    const program = e => ({ title: `«${t('prog.' + e.id)}»`, text: t('trait.' + (e.trait ?? 'plain')) });
    const unknown = { title: t('route.unknown'), text: t('route.unknownText') };       // a shift whose door you have not picked yet
    // the lamps and the toggles are too small to tell apart with a finger: under one, either stand reads out whole
    const touch = this.#ctx.pointer.touch, whole = (plate, tip, nodes) => { for (const n of [plate, ...nodes]) add(n, tip).hang = plate; };
    if (touch) whole(s3.node('route_plate'), this.#routeTip(), this.#route);
    else this.#route.forEach((n, k) => add(n, { ...(run.enemies[k] ? program(run.enemies[k]) : unknown), num: `${k + 1}/${SHIFTS}` }));
    for (const [name, , key] of PROPS) add(s3.node(name), t(key));
    for (const mv of d.move) {
      add(mv.node, mv.card.hidden ? { ...tipOf(t('hint.foeHidden')), foot: t('foot.foe') } : cardTip(mv.card, m, t('foot.foe')));
    }
    add(s3.node('btn_start'), t('hint.start', plays), () => this.#launch(), t('do.launch'));
    add(s3.node('key_7'), { ...tipOf(t('hint.discard', d.discards)), num: d.discards }, () => this.#discard(), t('do.discard'));
    add(s3.node('deck'), { ...tipOf(t('hint.deck', d.draw.length, d.used.length)), num: run.deck.length }, () => this.#openDeck(), t('do.deck'));
    add(s3.node('tablo_norm_window'), { ...tipOf(t('hint.foeHp')), num: `${d.foeHp}/${d.foeMax}` });
    add(s3.node('tablo_dnorm_window'), this.#calcTip(true));
    add(s3.node('tablo_out_window'), { ...tipOf(t('hint.hp')), num: `${d.hp}/${d.hpMax}` });
    add(s3.node('tablo_dout_window'), this.#calcTip(false));
    const face = program(d.foe);
    add(s3.node('machine_body'), face);            // the whole box answers, so nothing behind it shows through
    add(s3.node('eye_L_well'), face);
    add(s3.node('eye_R_well'), face);
    add(s3.node('speaker_plate'), t('hint.mouth'));
    add(s3.node('foe_ledge'), t('hint.tray'));
    add(s3.node('reader_bezel'), t('hint.reader'));
    add(s3.node('clipboard'), { ...tipOf(t('hint.reprimands')), num: `${run.reprimands}/${reprimandLimit(this.#perks)}` },
        () => { this.#paper = { k: 0 }; this.#fx('card'); }, t('do.order'));
    if (touch) whole(s3.node('toggle_plate'), this.#modsTip(), this.#toggles.flatMap(tg => [tg.nut, tg.lamp, tg.lever]));
    else this.#toggles.forEach((tg, k) => {
      const mod = MOD_BY_ID[run.mods[k]], tip = mod ? modTip(mod) : t('hint.modEmpty');
      add(tg.nut, tip); add(tg.lamp, tip);
      if (mod) add(tg.lever, tip);
    });
    return out;
  }

  /** The whole left stand on one tag: the shifts of the quarter, each with its program and how it went. */
  #routeTip() {
    const run = this.#run;
    const line = (e, k) => `${k + 1}. ` + (!e ? t('route.ahead') : `«${t('prog.' + e.id)}»` + (run.results[k] ? ' ' + t('route.' + run.results[k]) : k === run.shift ? ' ' + t('route.now') : ''));
    return { title: t('route.title'), num: `${run.shift + 1}/${SHIFTS}`, text: run.enemies.map(line).join('\n') };
  }

  /** The whole right stand on one tag: the modules you have, each with what it does. */
  #modsTip() {
    const mods = this.#run.mods;
    return { title: t('mods.title'), num: `${mods.length}/${MOD_SLOTS}`,
             text: mods.length ? mods.map(id => `${t('mod.' + id)}: ${t(`mod.${id}.desc`)}`).join('\n') : t('hint.modEmpty') };
  }

  /**
   * The tag of a forecast display: the number it shows, taken apart — whose strike met whose shield and
   * what else went into it. Here one learns that the cards of a side are counted together, not one against one.
   */
  #calcTip(theirs) {
    const d = this.#duel, b = this.#calc(this.#program.map(c => c.card), false), { you, foe, ex } = b, parts = [];
    let over;
    if (theirs) {
      if (you.atk) parts.push(you.breach ? t('calc.breach', you.atk) : t('calc.hit', you.atk, foe.def, Math.max(0, you.atk - foe.def)));
      if (you.pierce) parts.push(t('calc.pierce', you.pierce));
      if (you.counter && foe.atk + foe.pierce > 0) parts.push(t('calc.counter', you.counter));
      if (mirrored(you, foe)) parts.push(t('calc.mirror', mirrored(you, foe)));
      if (you.extra) parts.push(t('calc.combo', you.extra));
      if (ex.healFoe) parts.push(t('calc.heal', ex.healFoe));
      if (d.heat + you.heat) parts.push(t('calc.heat', d.heat + you.heat));      // not in this number: it comes off as the next turn begins
      over = b.foe0 + ex.healFoe - ex.dmgFoe > d.foeMax;
    } else {
      if (you.dodge) parts.push(t('calc.dodge'));
      else {
        if (foe.atk) parts.push(t('calc.foeHit', foe.atk, you.def, Math.max(0, foe.atk - you.def)));
        if (foe.pierce) parts.push(t('calc.pierce', foe.pierce));
      }
      if (you.self) parts.push(t('calc.self', you.self));
      if (you.guard) parts.push(t('calc.guard', b.guard1));
      if (ex.healYou) parts.push(t('calc.heal', ex.healYou));
      over = b.hp0 + ex.healYou - ex.dmgYou > d.hpMax;
    }
    if (over) parts.push(t('calc.full'));
    if (b.blind) parts.push(t('calc.blind'));
    return { title: t(theirs ? 'calc.foe' : 'calc.you'), num: signed(theirs ? b.foe1 - b.foe0 : b.hp1 - b.hp0),
             text: parts.length ? parts.join('\n') : t('calc.none') };
  }

  /**
   * The target under a backbuffer pixel, or null. Held cards are tested where they rest, not where they
   * are right now: the risen card comes forward over its neighbour, and would otherwise keep the pointer
   * to itself. Only when nothing else is there does the risen card answer for the part that sticks out.
   * A prize card that has come up off the tray is tested where it lies, for the same reason.
   */
  #hit(x, y) {
    const targets = this.#targets();
    if (!targets.length) return null;
    if (this.#inHall) {
      const node = this.#hall.s3.pick(x, y, this.#hall.cam, targets.map(tg => tg.node));
      return targets.find(tg => tg.node === node) ?? null;
    }
    const s3 = this.#s3, cards = this.#inHand(), moved = [];
    cards.forEach((c, i) => {
      if (!c.held) return;
      const n = c.node;
      moved.push({ n, t: n.t, r: n.r, s: n.s });
      Object.assign(n, handPose(this.#camConsole, i, cards.length));
    });
    if (this.#phase === 'prize') for (const e of this.#prize) {
      const n = e.node;
      moved.push({ n, t: n.t, r: n.r, s: n.s });
      n.t = e.at(0);
    }
    s3.updateWorld();
    const node = s3.pick(x, y, this.#cam, targets.map(tg => tg.node));
    for (const m of moved) Object.assign(m.n, { t: m.t, r: m.r, s: m.s });
    s3.updateWorld();
    const hit = targets.find(tg => tg.node === node) ?? null;
    const risen = this.#lifted && targets.find(tg => tg.held === this.#lifted);
    if (risen && !hit?.held && s3.pick(x, y, this.#cam, [risen.node])) return risen;
    return hit;
  }

  /** The paper stubs that are out right now, each with what a press of it does (nothing yet, if `act` is null). */
  #stubs() {
    const phase = this.#phase;
    if (phase === 'scrap') return this.#scrapButtons();
    if (phase === 'taken') return this.#prizeButtons();
    if (phase === 'deck')  return [{ ...DECK_STUB, text: t('deck.close'), act: () => this.#closeDeck() }];
    const ask = this.#askStub();
    return ask ? [ask] : [];
  }

  /**
   * The stub under the slip of the thing a finger points at, if a press of that thing cannot be taken
   * back: it says in words what will be done, and does it. One you cannot pay for is faded, and says so when pressed.
   */
  #askStub() {
    const ptr = this.#ctx.pointer;
    if (!ptr.touch || ptr.down || !this.#focus || !['shop', 'hall', 'prize'].includes(this.#phase)) return null;
    const tg = this.#targets().find(k => k.node === this.#focus);
    if (!tg?.ask || !tg.act) return null;
    return { ...ASK_STUB, text: tg.key?.[0] ?? tg.verb, price: tg.key?.[1], color: STUB_YES, faded: !!tg.poor, act: () => { this.#focus = null; tg.act(); } };
  }

  /**
   * A press. A mouse click presses what it is on. A finger's quick tap does too — unless the press cannot
   * be taken back (`ask`): then the first tap points at the thing and the next one, or its stub, presses.
   * A finger that was only reading (`look`: kept down, or drawn across) presses nothing: the thing it
   * left stays pointed at, its tag out.
   */
  #click(x, y, touch = false, look = false) {
    if (this.#phase === 'over') return this.#ctx.goto('yard', 'perks');
    const stub = this.#stubs().find(b => within({ x, y }, b));
    if (stub) return stub.act?.();
    const hit = this.#hit(x, y);
    if (!touch) {
      if (this.#phase === 'deck') return hit ? undefined : this.#closeDeck();
      return hit?.act?.();
    }
    const again = !!hit && hit.node === this.#focus;
    this.#focus = hit?.node ?? null;
    if (this.#phase === 'deck') { if (!hit && !look) this.#closeDeck(); return; }
    if (!hit?.act || look) return;
    if (hit.ask && !again) return;
    if (!hit.now) this.#focus = null;              // pressed: the tag has done its job
    hit.act();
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
      } else if (name === 'glad') {            // a grin: the two lamps at the corners of its mouth, however wide that is
        const half = (who.mouth - 1) / 2, mid = (this.#mouth.length - 1) / 2;
        on = Math.abs(i - mid) === half;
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

  /** The route of the quarter: green for a shift won, red for one lost, the current one blinks (see #animateRoom). */
  #syncRoute() {
    const m = this.#s3.materials, run = this.#run;
    this.#route.forEach((n, k) => {
      n.override = run.results[k] === 'won' ? m.lamp_green : run.results[k] === 'lost' ? m.lamp_red : m.lamp_off;
    });
  }

  /**
   * What goes on around the table whatever you do: the racks in the dark turn their reels and blink, the
   * beacon on the machine pulses, the lamp of the shift you are in blinks on the route, dust drifts in the light.
   */
  #animateRoom(dt) {
    const m = this.#s3.materials, time = this.#time, run = this.#run;
    const speed = this.#compute > 0 ? 6 : 0.7;
    this.#reels.forEach((e, i) => {
      e.a = (e.a ?? i) + dt * speed * (i % 2 ? -1 : 1);
      e.node.r = quat.multiply(e.r0, quat.fromAxisAngle([0, 1, 0], e.a));
    });
    const colours = [m.lamp_amber, m.lamp_green, m.lamp_amber, m.lamp_red];
    this.#rackLamps.forEach((n, i) => {
      const h = Math.sin(i * 91.7 + Math.floor(time * (0.6 + (i % 5) * 0.35)) * 47.3) * 43758.5453;
      n.override = h - Math.floor(h) > 0.5 ? colours[i % 4] : m.lamp_off;
    });
    this.#beacon.override = Math.sin(time * 2.2) > 0.2 ? m.lamp_red : m.lamp_off;
    // a place for a card is lit only if a card may go there this turn
    const places = this.#places();
    this.#marks.forEach((n, k) => { n.tint = k < places ? [1, 1, 1, 1] : [0.22, 0.24, 0.22, 1]; });
    const now = this.#route[run.shift];
    if (now && !run.results[run.shift]) now.override = time % 1 < 0.6 ? m.lamp_amber : m.lamp_off;

    for (const d of this.#dust) {
      for (let a = 0; a < 3; a++) {
        d.p[a] += d.v[a] * dt;
        const span = DUST.max[a] - DUST.min[a];
        if (d.p[a] < DUST.min[a]) d.p[a] += span;
        if (d.p[a] > DUST.max[a]) d.p[a] -= span;
      }
    }
  }

  /** Reprimands pile up on the clipboard. */
  #syncReprimands() {
    for (const n of this.#s3.nodesWith('reprimand_')) n.visible = Number(n.name.split('_')[1]) < this.#run.reprimands;
  }

  // ── Overlay helpers ──────────────────────────────────────────────────────

  /**
   * Dust in the lamp's cone, smoke from the ashtray and steam over the tea: single pixels, drawn before any
   * text. They stay out of the bottom of the screen, where your hand is.
   */
  #drawAir(renderer) {
    const time = this.#time, floor = H - 66;
    for (const d of this.#dust) {
      const below = DUST.lamp[1] - d.p[1], off = Math.hypot(d.p[0] - DUST.lamp[0], d.p[2] - DUST.lamp[2]);
      const lit = 1 - off / (below * DUST.spread);                  // 1 on the lamp's axis, 0 at the edge of its cone
      if (lit <= 0) continue;
      const [x, y] = this.#project(d.p);
      if (y >= floor || y < 12) continue;
      const a = Math.min(1, lit * 1.6) * (0.55 + 0.45 * Math.sin(time * 1.7 + d.ph));
      renderer.setPixel(x, y, 255, 214, 150, Math.round(a * 105));
    }
    const wisp = (from, n, height, sway, rgb, alpha, speed) => {
      for (let i = 0; i < n; i++) {
        const k = (time * speed + i / n) % 1;
        const [x, y] = this.#project([from[0] + Math.sin(time * 1.3 + k * 7 + i) * sway * k, from[1] + k * height, from[2] + Math.cos(time * 0.9 + k * 5) * sway * k * 0.5]);
        if (y < floor && y >= 12) renderer.setPixel(x, y, ...rgb, Math.round(alpha * (1 - k) * (0.4 + 0.6 * Math.min(1, k * 6))));
      }
    };
    wisp(this.#smokeAt, 12, 0.30, 0.035, [176, 186, 198], 150, 0.16);
    wisp(this.#steamAt, 6, 0.13, 0.018, [230, 226, 210], 110, 0.22);
  }

  /**
   * The words on the two things you press at the table, «ПУСК» on the button and «СБРОС» with the number of
   * swaps left on the key: the game writes them, not the scene, because there are two languages of them.
   * A word is left out while a card is over its key — it is written on the key, not on the glass.
   */
  #drawCaptions(renderer) {
    if (this.#phase === 'deck') return;
    const s3 = this.#s3, over = [...this.#hand.filter(c => c?.node.visible).map(c => c.node), this.#opened?.node];
    const on = (node, top, write) => {
      const w = node.world, [x, y] = this.#project([w[12], w[13] + top, w[14]]);
      if (s3.pick(x, y, this.#cam, [node, ...over]) === node) write(x, y);
    };
    // the button: its word in the heavy face, pressed into the cap — a dark copy lies under the light one
    on(s3.node('btn_start'), 0.018, (x, y) => {
      const word = t('cap.start'), tx = x - Math.round(FontRu.measureHeavy(word, 1) / 2), ty = y - 7;   // set tight: the cap is round
      FontRu.drawHeavy(renderer, word, tx + 1, ty + 1, ...BUTTON_DEEP, 1);
      FontRu.drawHeavy(renderer, word, tx, ty, ...BUTTON_INK, 1);
    });
    // the key: its word small, and big under it how many swaps are left
    on(s3.node('key_7'), 0.011, (x, y) => {
      const word = t('cap.discard'), left = String(this.#duel.discards);
      FontRu.drawText(renderer, word, x - Math.round(FontRu.measure(word) / 2), y - 12, ...SIGN_INK);
      FontRu.drawHeavy(renderer, left, x - Math.round(FontRu.measureHeavy(left) / 2), y - 3, ...SIGN_INK);
    });
  }

  /**
   * What the printed number does not show: «+2» above the corner of every card that is worth more than it
   * says, and a note beside each row of cards for bonuses that belong to no card (traits, modules).
   */
  #drawBadges(renderer) {
    // a turn being counted keeps its notes: what the traits and the modules add is part of the sum
    const counting = this.#phase === 'busy' && !!this.#frozen && this.#fired.length > 0;
    if (this.#phase !== 'play' && !counting) return;
    const d = this.#duel, mods = this.#run.mods, prog = this.#program;
    const badge = (node, text, color = YELLOW) => {
      const [x, y] = this.#project(mat4.transformPoint(node.world, [CARD_W * 0.30, 0, -CARD_H / 2]));
      FontRu.plate(renderer, text, x, Math.max(13, y - 9), ...color);
    };
    const note = (text, p, color, dy = 0) => {      // centred on the point, in as many lines as it takes, never off the screen
      if (!text) return;
      const [x, y] = this.#project(p);
      wrap(text, LINE_MAX).forEach((l, i) => {
        const half = Math.ceil(FontRu.measure(l) / 2) + 4;
        FontRu.plate(renderer, l, Math.max(half, Math.min(W - half, x)), y - 3 + dy + i * 11, ...color);
      });
    };

    // the machine's side: what its trait adds to a card, and what your interference takes off it
    const b = counting ? this.#frozen : this.#calc(prog.map(c => c.card), false), foeHits = b.foe.atk + b.foe.pierce > 0;
    const shown = d.move.filter(m => !m.card.hidden), theirs = effective(jammed(shown.map(m => m.card), b.you.jam));
    shown.forEach((m, i) => { const plus = theirs[i] - printed(m.card); if (plus) badge(m.node, signed(plus), plus < 0 ? GREEN : YELLOW); });
    const chin = this.#above('foe_board');          // between its mouth and its numbers
    if (d.move.length) note(d.foe.trait === 'armor' ? t('note.shield', 2) : d.foe.trait === 'regen' ? t('note.heal', 2) : '',
         [chin[0], chin[1] + 0.045, chin[2]], d.foe.trait === 'armor' ? BLUE : GREEN);
    // what has been stoked up under it, and what the cards on the table add: it will cost it that much before its next move
    const heat = d.heat + (this.#phase === 'play' ? b.you.heat : 0);
    if (heat && d.move.length) note(t('note.heat', heat), [chin[0], chin[1] + 0.045, chin[2]], AMBER, d.foe.trait === 'armor' || d.foe.trait === 'regen' ? -11 : 0);

    // your side: chosen cards count their place in the order, cards still in hand only what always applies
    const shock = this.#shock(), mine = reading(prog.map(c => c.card), mods, d.power, shock, d.guard), always = mods.filter(id => id !== 'first');
    prog.forEach((c, i) => {
      const worth = mine.worth[i];
      if (mine.kinds[i] === 'counter' && !foeHits) return badge(c.node, '=0', RED);
      // carbon paper shows what it has turned into: the kind is the card before it, the number is here
      if (c.card.t === 'copy') return badge(c.node, '=' + worth, worth ? YELLOW : RED);
      if (mine.idle[i]) return badge(c.node, '=0', RED);        // a boost with nothing after it
      if (worth !== c.card.v) badge(c.node, signed(worth - c.card.v));
    });
    for (const c of this.#inHand()) {
      if (!c.held || c.card.t === 'copy') continue;
      const plus = effective([c.card], always, d.power, 0, d.guard)[0] - c.card.v;     // a ram counts the armour that stands
      if (plus) badge(c.node, signed(plus));
    }
    const back = mirrored(b.you, b.foe);
    const extras = [
      shock && !counting && t('note.shock'),                      // «ударник» is still to come: the first card down gets it
      mods.includes('ground') && t('note.shield', 1), mods.includes('kettle') && t('note.heal', 1),
      // the armour that stands this turn — and, once the machine's strike is known to eat into it, what will be left
      b.you.guard && (b.guard1 < b.you.guard ? t('note.guardLeft', b.you.guard, b.guard1) : t('note.guard', b.you.guard)),
      b.you.extra && t('note.combo', b.you.extra), back && t('note.mirror', back),
      b.you.power && t('note.amp', b.you.power), b.you.breach && t('note.breach'), b.you.dodge && t('note.dodge'),
      b.you.self && t('note.self', b.you.self), b.you.talons && t('note.talons', b.you.talons),
      b.ex.healYou > 0 && b.hp0 + b.ex.healYou - b.ex.dmgYou > d.hpMax && t('note.full'),   // a rest above the brim is a rest wasted
    ].filter(Boolean).join(' ');
    note(extras, this.#above('reader_bezel'), YELLOW);             // over the reader, between your row and hers
  }

  /** World point → backbuffer pixel, through the camera of the last draw. */
  #project(p) {
    const m = (this.#inHall ? this.#hall.s3 : this.#s3).viewProj;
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
