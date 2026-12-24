import { GeomBuilder } from '../gfx/Geom.js';
import { FontRu }      from '../gfx/FontRu.js';
import { TYPES, printed } from './Rules.js';

/**
 * Card geometry. A card keeps the punch-card blank (cut corner, coloured stripe), but its face is
 * just two things, both big: a symbol for what the card does and a number for how much.
 * Colour repeats the symbol, so the type reads even at a few pixels.
 *
 * Local frame matches the cards exported in room.glb: the card lies in the XZ plane facing +Y with its
 * top edge towards -Z, so any pose taken from the scene (hand slot, reader, deck) fits as is.
 */
const CW = 0.187, CH = 0.10;
/** One "pixel" of the face artwork, in metres (about two screen pixels in the hand). */
const PX = 0.009;
/** Two-digit values are drawn with a slightly smaller pixel so both digits fit. */
const PX_SMALL = 0.0075;

/** 7×7 symbols, top row first. */
export const ICON = {
  atk:     ['...##..', '..##...', '.##....', '.#####.', '....##.', '...##..', '..##...'],   // lightning
  def:     ['#######', '#######', '#######', '#######', '.#####.', '..###..', '...#...'],   // shield
  heal:    ['..###..', '..###..', '#######', '#######', '#######', '..###..', '..###..'],   // cross
  gear:    ['...#...', '..###..', '.#####.', '#######', '..###..', '..###..', '..###..'],   // arrow up: boosts the next card
  pierce:  ['...#...', '....#..', '.....#.', '#######', '.....#.', '....#..', '...#...'],   // arrow going through
  counter: ['#.....#', '##...##', '.##.##.', '..###..', '.##.##.', '##...##', '#.....#'],   // crossed blades
  drain:   ['...#...', '...#...', '..###..', '.#####.', '#######', '#######', '.#####.'],   // drop
  copy:    ['..#####', '..#...#', '#####.#', '#...#.#', '#...###', '#...#..', '#####..'],   // two sheets, one over the other
  ram:     ['#######', '#######', '#######', '..###..', '..###..', '..###..', '..###..'],   // sledgehammer
  amp:     ['......#', '......#', '....#.#', '....#.#', '..#.#.#', '..#.#.#', '#.#.#.#'],   // bars climbing
};
const HIDDEN_TONE = [0.12, 0.12, 0.14];

/**
 * @param {import('./Rules.js').Card} card  a card with `hidden` shows a question mark instead of its face
 * @param {Record<string, {color: number[]}>} mats  materials from room.glb (card, ink, suit_*)
 * @param {number} [scale=1]  the machine's cards are printed larger
 * @returns {import('../gfx/Gltf.js').Geom}
 */
export function cardGeom(card, mats, scale = 1) {
  const type = TYPES[card.t];
  const paper = mats.card.color, ink = mats.ink.color;
  const tone = card.hidden ? HIDDEN_TONE : (type.color ?? mats['suit_' + type.suit].color);
  const g = new GeomBuilder(), c = 0.014, w = CW / 2, h = CH / 2, z = 0.0006;
  /** Card-local (x, y up the card, z out of the face) → glTF local. */
  const P = (x, y, lift = 0) => [x * scale, lift * scale, -y * scale];
  const q = (x0, y0, x1, y1, col) => g.quad(P(x0, y0, z), P(x1, y0, z), P(x1, y1, z), P(x0, y1, z), col);
  const top = h - 0.021;                                           // artwork hangs below the stripe
  const glyph = (ch, x0, col, px = PX) => FontRu.rows(ch).forEach((bits, r) => {
    for (let k = 0; k < 5; k++) {
      if (bits & (16 >> k)) q(x0 + k * px, top - (r + 1) * px, x0 + (k + 1) * px, top - r * px, col);
    }
  });

  g.poly([P(-w, -h), P(w, -h), P(w, h), P(-w + c, h), P(-w, h - c)], paper);   // blank with the cut corner
  q(-w + c + 0.004, h - 0.014, w, h - 0.002, tone);                           // type stripe

  if (card.hidden) {
    glyph('?', -2.5 * PX, ink);
    return g.build();
  }

  ICON[card.t].forEach((row, r) => [...row].forEach((bit, col) => {           // symbol, left half
    if (bit !== '#') return;
    const x = -w + 0.020 + col * PX;
    q(x, top - (r + 1) * PX, x + PX, top - r * PX, tone);
  }));

  const digits = String(printed(card));                                       // value, right half
  if (digits.length === 1) glyph(digits, 0.022, ink);
  else [...digits].forEach((d, i) => glyph(d, 0.004 + i * 6 * PX_SMALL, ink, PX_SMALL));
  return g.build();
}
