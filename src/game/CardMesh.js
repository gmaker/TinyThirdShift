import { GeomBuilder } from '../gfx/Geom.js';
import { quat }        from '../math/m4.js';
import { TYPES, STAMPS, printed } from './Rules.js';
import { CARD_ART }    from './CardArt.js';

/**
 * Cards: their geometry and the layouts they are held in.
 *
 * A card is upright, 15 x 21 "pixels". A dark outline goes all the way round, so cards that overlap never
 * run into each other; a strip in the colour of its kind runs down the left edge and the number sits in
 * the top left corner — both stay visible when the next card of the hand lies over this one. The rest is
 * a 12 x 11 picture of what the card does.
 *
 * A rare card is told from the others at a glance: black stock in a gold frame, gold number, picture drawn
 * light on dark. A stamped card is an ordinary one with its top right corner inked black and the stamp's
 * mark on it, in the stamp's own bright colour. A gold card is printed on foil: gold stock in a bright rim,
 * lighter towards the top and deeper towards the bottom, its mark in the same corner — and every now and
 * then a gleam runs across it (see SHEEN), so it is the one card on the table that moves by itself.
 *
 * Local frame matches the markers exported in room.glb: the card lies in the XZ plane facing +Y with its
 * top edge towards -Z, so any pose taken from the scene (deck, reader, tray, slot) fits as is.
 * Geometry is built at its real size; make a card bigger with the node's scale.
 */
export const CARD_W = 0.125, CARD_H = 0.175;
export const ICON = CARD_ART.pictures;

/** One "pixel" of the face, in metres, and the row the picture starts on. */
const U = CARD_W / 15, PICTURE_Y = 7.25;
const WHITE = [0.86, 0.84, 0.76], GREY = [0.30, 0.32, 0.34], AMBER = [0.80, 0.36, 0.05];
const BACK = [0.07, 0.10, 0.13];
/** Rare cards: the black stock they are printed on, the gold of their frame and number, a grey that shows on black. */
const STOCK = [0.03, 0.035, 0.05], GOLD = [0.80, 0.56, 0.12], PALE = [0.55, 0.58, 0.62];
/** Gold cards: the foil they are printed on, its lighter top and deeper bottom, the bright rim round it. */
const FOIL = [0.78, 0.52, 0.10], FOIL_TOP = [0.92, 0.70, 0.22], FOIL_LOW = [0.58, 0.36, 0.06], RIM = [1.0, 0.86, 0.40];
/** A card that shines by itself shines like something under the table lamp: warm. */
const WARM = [1.12, 0.86, 0.58];
/**
 * The gleam of a gold card: a slanted band that crosses the face from left to right, measured in face
 * pixels, in `sweep` seconds once every `period` (see Sheen in Scene3D.js).
 */
export const SHEEN = { axis: [1 / U, 0, 0.45 / U], from: -14, to: 15, sweep: 0.7, period: 2.6, gain: 1.1 };

/** The colours the letters of a picture stand for, for one kind of card; on a rare card's black stock ink would not show. */
function palette(tone, ink, rare = false) {
  return {
    '#': tone, '+': tone.map(v => v + (1 - v) * 0.45), '-': tone.map(v => v * 0.5),
    o: rare ? GOLD : ink, w: WHITE, g: rare ? PALE : GREY, y: AMBER,
  };
}

/**
 * @param {import('./Rules.js').Card} card  a card with `hidden` lies face down with a question mark on its back
 * @param {Record<string, {color: number[]}>} mats  materials from room.glb (card, ink, suit_*)
 * @param {{ emit?: number }} [opts]  `emit` makes the card shine by itself (0..1 of its colours) — for cards
 *        held in front of the camera, away from the lamp; a node's tint alpha turns it up and down
 * @returns {import('../gfx/Gltf.js').Geom}
 */
export function cardGeom(card, mats, { emit = 0 } = {}) {
  const type = TYPES[card.t], rare = !!type.rare, gold = !rare && !!STAMPS[card.s]?.gold;
  const ink = mats.ink.color, paper = rare ? STOCK : gold ? FOIL : mats.card.color, print = rare ? GOLD : ink;
  const own = type.color ?? mats['suit_' + type.suit].color;
  // on foil a colour too near the foil's own would be lost (a boost is yellow): such a kind is printed dark
  const tone = gold && Math.hypot(...own.map((v, a) => v - FOIL[a])) < 0.25 ? own.map(v => v * 0.36) : own;
  const g = new GeomBuilder();
  /** Face pixels (x from the left edge, y down from the top) → glTF local. */
  const P = (x, y, lift) => [(x - 7.5) * U, lift, (y - 10.5) * U];
  const glow = col => col.map((v, a) => v * emit * WARM[a]);
  const rect = (x0, y0, x1, y1, col, lift = 0.0006) =>
    g.quad(P(x0, y1, lift), P(x1, y1, lift), P(x1, y0, lift), P(x0, y0, lift), col, glow(col));
  /** The sheet with clipped corners, `inset` pixels in from the card's edge. */
  const sheet = (inset, col, lift) => {
    const a = inset, b = 15 - inset, c = inset, d = 21 - inset, k = 1.2 - inset * 0.4;
    g.poly([[a + k, d], [b - k, d], [b, d - k], [b, c + k], [b - k, c], [a + k, c], [a, c + k], [a, d - k]].map(([x, y]) => P(x, y, lift)),
           col, glow(col));
  };
  /** Runs of one colour become one quad. With `shade` the whole picture is drawn in that colour instead. */
  const picture = (rows, colours, x0, y0, shade = null, lift = 0.0006) => rows.forEach((row, r) => {
    for (let k = 0; k < row.length; k++) {
      if (row[k] === '.') continue;
      let end = k + 1;
      while (end < row.length && (shade ? row[end] !== '.' : row[end] === row[k])) end++;
      rect(x0 + k, y0 + r, x0 + end, y0 + r + 1, shade ?? colours[row[k]], lift);
      k = end - 1;
    }
  });

  sheet(0, ink, 0);                                      // the outline is the whole card in ink…
  if (card.hidden) {
    sheet(0.55, BACK, 0.0003);
    for (let k = 0; k < 6; k++) rect(2, 1.5 + k * 3.25, 13, 2 + k * 3.25, BACK.map(v => v * 1.9));   // ruled like a blank form
    picture(CARD_ART.hidden, palette(tone, ink), 1.5, 5);
    return g.build();
  }
  if (rare || gold) sheet(0.4, rare ? GOLD : RIM, 0.00015);   // …a gold frame inside it, if the card is a rare one or a gold one…
  sheet(rare || gold ? 0.95 : 0.55, paper, 0.0003);      // …and the paper laid over that
  if (gold) {                                            // foil is lighter where the light falls on it
    rect(1.6, 1.4, 14.05, 6.5, FOIL_TOP, 0.00036);
    rect(1.6, 15.5, 14.05, 19.6, FOIL_LOW, 0.00036);
  }
  rect(rare || gold ? 0.95 : 0.55, 1.4, 1.6, 19.6, tone);   // the strip of its kind down the left edge
  if (!rare) rect(2, 20, 14, 20.45, tone);

  const digits = type.blank ? '' : String(printed(card));     // carbon paper has no number: the tab runs the whole width
  [...digits].forEach((ch, i) => {
    const bits = CARD_ART.digits[ch];
    for (let b = 0; b < 15; b++) {
      if (bits[b] === '1') rect(2.25 + i * 4 + b % 3, 1.5 + (b / 3 | 0), 3.25 + i * 4 + b % 3, 2.5 + (b / 3 | 0), print);
    }
  });
  const stamp = rare ? null : card.s;
  // a tab of the same colour beside the number; on a stamped card the corner is the stamp's, and the tab stops short of it
  const corner = digits.length > 1 ? 9.55 : 9.05;
  if (!stamp || digits.length < 2) rect(2.25 + digits.length * 4, 1.5, rare ? 13.6 : stamp ? corner - 0.5 : 14, 2.4, tone);
  if (stamp) {
    rect(corner, gold ? 0.95 : 0.55, gold ? 14.05 : 14.45, 7, ink, 0.00045);
    picture(CARD_ART.stamps[stamp], { '#': STAMPS[stamp].color }, corner + 0.2, 1.45, null, 0.0006);
  }
  if (!rare) picture(ICON[card.t], null, 2.5, PICTURE_Y + 0.5, paper.map(v => v * (gold ? 0.3 : 0.42)), 0.00045);   // its shadow lifts the picture off the paper
  picture(ICON[card.t], palette(tone, ink, rare), 2, PICTURE_Y);
  const geom = g.build();
  if (gold) geom.sheen = SHEEN;
  return geom;
}

// ── Layouts ──────────────────────────────────────────────────────────────────

/**
 * The hand is held up in front of the camera, the way you hold cards: `dist` metres from the eye, each card
 * `scale` times its real size, neighbours `step` apart and turned by `fan` radians, the outer ones sagging
 * by `sag`, all of them `drop` below the centre of the view — at the very bottom of the upright screen,
 * side by side across its whole width: the number and the picture are on the screen, the bottom edge is
 * not. The camera hangs low over the near edge of the table, so the hand is held close to it and small:
 * further out the cards would go into the table. The card under the pointer straightens, rises by `lift`
 * and comes `near` metres closer, clear of its neighbours.
 */
export const HAND = { dist: 0.45, scale: 0.66, step: 0.0768, drop: 0.311, fan: 0.035, sag: 0.001, tilt: 0.16, lift: 0.04, near: 0.014 };

/**
 * Where the i-th of n held cards is. Each card lies over the one to its left.
 * @param {{ pos: number[], rot: number[] }} cam
 * @returns {{ t: number[], r: number[], s: number[] }}
 */
export function handPose(cam, i, n, lifted = false) {
  const k = i - (n - 1) / 2;
  const local = [k * HAND.step, -HAND.drop - k * k * HAND.sag + (lifted ? HAND.lift : 0),
                 -(HAND.dist - i * 0.004 - (lifted ? HAND.near : 0))];
  const off = quat.rotate(cam.rot, local);
  const turn = quat.multiply(quat.fromAxisAngle([0, 0, 1], lifted ? 0 : -k * HAND.fan), quat.fromAxisAngle([1, 0, 0], Math.PI / 2 - HAND.tilt));
  return { t: [cam.pos[0] + off[0], cam.pos[1] + off[1], cam.pos[2] + off[2]], r: quat.multiply(cam.rot, turn),
           s: [HAND.scale, HAND.scale, HAND.scale] };
}

/**
 * One card held up to be read: `x` metres right of the centre of the view and `y` above it, at the distance
 * of the hand, `scale` times its real size, facing you squarely.
 * @returns {{ t: number[], r: number[], s: number[] }}
 */
export function heldPose(cam, { x, y, scale }) {
  const off = quat.rotate(cam.rot, [x, y, -(HAND.dist - HAND.near)]);
  return { t: [cam.pos[0] + off[0], cam.pos[1] + off[1], cam.pos[2] + off[2]],
           r: quat.multiply(cam.rot, quat.fromAxisAngle([1, 0, 0], Math.PI / 2 - HAND.tilt)), s: [scale, scale, scale] };
}

/**
 * A whole deck laid out in a grid `width` metres wide (for picking a card to write off). The screen is
 * narrow and tall, so the grid is too: few columns, as many rows as it takes.
 * @returns {{ cols: number, rows: number, stepX: number, stepY: number, scale: number }}
 */
export function gridLayout(n, width) {
  const cols = n <= 20 ? 5 : n <= 30 ? 6 : n <= 42 ? 7 : Math.max(8, Math.ceil(n / 7)), rows = Math.ceil(n / cols);
  const stepX = width / cols, scale = stepX * 0.9 / CARD_W;
  return { cols, rows, stepX, stepY: CARD_H * scale * 1.1, scale };
}
