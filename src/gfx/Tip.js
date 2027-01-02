import { W, H }   from './Renderer.js';
import { FontRu } from './FontRu.js';

/**
 * Paper on top of the picture: the tag that says what a thing is, and the sheet an order is typed on.
 *
 * A tag is a slip of the same stock the cards are printed on, with a corner cut off like a punch card's:
 * a strip in the colour of the thing with its name (and its number, if it has one), a line or two of what
 * it does, and under a perforation — what a press will do. A rare card's tag is black in a gold frame, as
 * the card is; a gold card's is gold paper. It hangs beside the thing it is about and points at it with a notch.
 *
 * A stub is what is pressed. It is not paper: it is a key of the console, with its word in the heavy face.
 * A label is a scrap of it with a number: a price tag, or what you have to pay with.
 * A slip is a tag that hangs on nothing: it lies in a place of its own, as wide as that place, to be read.
 *
 * @typedef {object} TipData
 * @property {string} [title]   goes on the strip
 * @property {string|number} [num]  right end of the strip
 * @property {number[]} [color] the strip, sRGB 0..255; slate if not given
 * @property {boolean} [rare]   black stock, gold frame
 * @property {boolean} [gold]   gold paper
 * @property {string} [text]    wrapped to WRAP characters a line; a line feed starts a new one
 * @property {{ name: string, text: string, mark: string[], color: number[] }} [stamp]  the stamp on a card:
 *           under the text, its mark as it is on the card (rows of a 5×5 picture in `color`, on black),
 *           its name beside the mark and what it does under them
 * @property {string} [foot]    under the perforation, faded
 */

const PAPER = [226, 212, 174], INK = [44, 36, 32], FADED = [124, 106, 84], EDGE = [22, 18, 16];
const SLATE = [66, 72, 86];
const STOCK = [20, 21, 28], GOLD = [224, 172, 64], PALE = [178, 182, 192], DIM = [118, 110, 92];
const STAMP = [176, 52, 44], PEN = [44, 56, 128], LIT = [248, 238, 208], WORN = [168, 158, 134];
/** A gold card's tag: the foil, its dark rim, and what is written faded on it. */
const FOIL = [238, 200, 104], FOIL_EDGE = [92, 62, 14], FOIL_FADED = [134, 98, 34];

const TICKET = [226, 176, 64];
/** How far a key's cap stands above its foot. */
const FOOT = 4;
/** A flat colour made lighter (k > 0) or darker (k < 0). */
const tone = (c, k) => c.map(v => Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k)));

const LINE = 9, PAD = 4, CUT = 3;
/** The gap between what a card's tag says of the card and what it says of its stamp. */
export const NOTE_GAP = 3;
/** Characters to a line of a tag. */
export const WRAP = 27;

/**
 * Break a text into lines no longer than `max` characters: at every line feed, and within a paragraph at
 * spaces — as evenly as it goes once the number of lines is settled: a last line of one short word looks
 * like a mistake.
 */
export function wrap(text, max = WRAP) {
  return String(text).split('\n').flatMap(piece => wrapPiece(piece, max));
}

function wrapPiece(text, max) {
  const words = text.split(' ').filter(Boolean);
  const broken = width => {
    const out = [];
    let line = '';
    for (const word of words) {
      if (line && line.length + 1 + word.length > width) { out.push(line); line = word; }
      else line = line ? line + ' ' + word : word;
    }
    if (line) out.push(line);
    return out;
  };
  const greedy = broken(max);
  for (let width = Math.ceil(words.join(' ').length / Math.max(1, greedy.length)); width < max; width++) {
    const even = broken(width);
    if (even.length === greedy.length && even.every(l => l.length <= max)) return even;
  }
  return greedy;
}

/**
 * A hint written as one line becomes a tag: what stands before the first colon or full stop is its title,
 * if that is short enough to be one («ПУСК: РАЗЫГРАТЬ ХОД» → ПУСК / РАЗЫГРАТЬ ХОД).
 * @returns {TipData}
 */
export function tipOf(line, max = 22) {
  const at = [': ', '. '].map(sep => line.indexOf(sep)).filter(i => i > 0).sort((a, b) => a - b)[0];
  return at && at <= max ? { title: line.slice(0, at), text: line.slice(at + 2) } : { text: line };
}

/** A linear colour (0..1, as the scene keeps them) as the flat sRGB a tag is printed in. */
export function printColor(linear) {
  return linear.map(v => Math.round(255 * Math.min(1, Math.max(0, v)) ** (1 / 2.2)));
}

const bright = c => (c[0] * 0.30 + c[1] * 0.59 + c[2] * 0.11) > 150;

/** Characters to a line of a slip `w` pixels wide. */
export const slipWrap = w => Math.floor((w - PAD * 2 - 2) / 6);

/**
 * The paper itself at x, y: shadow, the slip with its corner cut off, the strip with the name and the number,
 * the lines, and at the bottom, under a perforation, the foot. `a` is how opaque all of it is.
 */
function paint(renderer, tip, x, y, w, h, lines, num, a = 255, notes = []) {
  const paper = tip.rare ? STOCK : tip.gold ? FOIL : PAPER, edge = tip.rare ? GOLD : tip.gold ? FOIL_EDGE : EDGE, ink = tip.rare ? PALE : INK;
  const faded = tip.rare ? DIM : tip.gold ? FOIL_FADED : FADED;
  const px = (xx, yy, c, alpha = a) => renderer.setPixel(xx, yy, c[0], c[1], c[2], alpha);
  const type = (text, tx, ty, c) => FontRu.drawText({ setPixel: (xx, yy, r, g, b) => renderer.setPixel(xx, yy, r, g, b, a) }, text, tx, ty, ...c);
  const cut = j => Math.max(0, CUT - j);

  for (let j = 0; j < h; j++) for (let i = cut(j); i < w; i++) px(x + i + 2, y + j + 2, [0, 0, 0], a * 0.4 | 0);
  const strip = tip.color ?? SLATE;
  for (let j = 0; j < h; j++) {
    for (let i = cut(j); i < w; i++) {
      const rim = j === 0 || j === h - 1 || i === cut(j) || i === w - 1 || (j < CUT && i === cut(j - 1) - 1 && j > 0);
      px(x + i, y + j, rim ? edge : tip.title && j <= 11 ? strip : paper);
    }
  }
  let ty = y + 1;
  if (tip.title) {
    const on = bright(strip) ? INK : PAPER;
    type(tip.title, x + PAD + 1, ty + 2, on);
    if (num) type(num, x + w - PAD - 1 - FontRu.measure(num), ty + 2, on);
    ty += 11;
  }
  lines.forEach((l, i) => type(l, x + PAD + 1, ty + 3 + i * LINE, ink));
  if (tip.stamp) {
    const sx = x + PAD + 1, sy = ty + 3 + lines.length * LINE + (lines.length ? NOTE_GAP : 0);
    for (let j = 0; j < 7; j++) for (let i = 0; i < 7; i++) px(sx + i, sy + j, EDGE);
    tip.stamp.mark.forEach((row, j) => [...row].forEach((c, i) => { if (c === '#') px(sx + 1 + i, sy + 1 + j, tip.stamp.color); }));
    type(tip.stamp.name, sx + 10, sy, ink);
    notes.forEach((l, i) => type(l, sx, sy + (i + 1) * LINE, ink));
  }
  if (tip.foot) {
    const fy = y + h - 13;
    for (let i = 2; i < w - 2; i += 3) px(x + i, fy, tip.rare ? GOLD : faded);       // the perforation
    type(tip.foot, x + PAD + 1, fy + 3, faded);
  }
  return { paper, edge, strip };
}

export class Tip {
  /** The size a tag takes and its text broken into lines of no more than `max` characters. */
  static measure(tip, max = WRAP) {
    const lines = tip.text ? wrap(tip.text, max) : [], num = tip.num === undefined || tip.num === '' ? '' : String(tip.num);
    const notes = tip.stamp ? wrap(tip.stamp.text, max) : [];
    const head = tip.title ? FontRu.measure(tip.title) + (num ? 8 + FontRu.measure(num) : 0) : 0;
    const inner = Math.max(head, tip.foot ? FontRu.measure(tip.foot) : 0, tip.stamp ? 10 + FontRu.measure(tip.stamp.name) : 0,
                           ...[...lines, ...notes].map(l => FontRu.measure(l)), 30);
    const body = lines.length * LINE + (tip.stamp ? (notes.length + 1) * LINE + (lines.length ? NOTE_GAP : 0) : 0);
    const h = 2 + (tip.title ? 11 : 0) + (body ? body + 4 : 0) + (tip.foot ? 12 : 0);
    return { w: inner + PAD * 2 + 2, h, lines, num, notes };
  }

  /**
   * Where a tag goes: over the thing if there is room between it and the status bar, under it if not,
   * and never off the screen.
   * @param {{x0: number, y0: number, x1: number, y1: number}} anchor  the thing, in backbuffer pixels
   * @returns {{ x: number, y: number, w: number, h: number, above: boolean, nx: number }}
   */
  static place(tip, anchor) {
    const { w, h } = Tip.measure(tip), cx = Math.round((anchor.x0 + anchor.x1) / 2);
    const x = Math.max(2, Math.min(W - w - 3, cx - (w >> 1)));
    const above = anchor.y0 - h - 6 >= 12;
    const y = above ? anchor.y0 - h - 6 : Math.max(13, Math.min(H - h - 7, anchor.y1 + 6));
    return { x, y, w, h, above, nx: Math.max(x + 8, Math.min(x + w - 9, cx)) };
  }

  /**
   * @param {import('./Renderer.js').Renderer} renderer
   * @param {TipData} tip
   * @param {{x0: number, y0: number, x1: number, y1: number}} anchor
   * @param {number} [k]  0..1: the tag slides out from the thing and fades in
   */
  static draw(renderer, tip, anchor, k = 1) {
    const { lines, num, notes } = Tip.measure(tip), at = Tip.place(tip, anchor);
    const a = Math.round(255 * Math.min(1, k * 1.4)), slide = Math.round((1 - k) * 5) * (at.above ? 1 : -1);
    const { x, w, h } = at, y = at.y + slide;
    const px = (xx, yy, c) => renderer.setPixel(xx, yy, c[0], c[1], c[2], a);
    const { paper, edge, strip } = paint(renderer, tip, x, y, w, h, lines, num, a, notes);

    // the notch that points at the thing
    const ny = at.above ? y + h - 1 : y, dir = at.above ? 1 : -1;
    const top = !at.above && tip.title ? strip : paper;
    for (let r = 0; r < 4; r++) {
      const half = 3 - r;
      for (let i = -half; i <= half; i++) px(at.nx + i, ny + r * dir, top);
      px(at.nx - half - 1, ny + r * dir, edge);
      px(at.nx + half + 1, ny + r * dir, edge);
    }
    px(at.nx, ny + 4 * dir, edge);
  }

  /**
   * A slip lying in a place of its own: as wide and as tall as `box`, its text broken to fit, the foot at
   * the bottom whatever the number of lines — so that a row of slips shown one after another does not jump.
   * @param {TipData} tip
   * @param {{x: number, y: number, w: number, h: number}} box
   */
  static slip(renderer, tip, box) {
    const { lines, num, notes } = Tip.measure(tip, slipWrap(box.w));
    paint(renderer, tip, box.x, box.y, box.w, box.h, lines, num, 255, notes);
  }

  /**
   * A stub is what is pressed, and it is drawn as a key of the console: a cap in the colour of what it does,
   * lit along its top edge, standing on a darker foot; its word in the heavy face. Under the pointer (`hot`)
   * the cap lights up, under a press (`down`) it goes into its foot. A `faded` key will not answer yet.
   * `price` is what the press costs: a ticket with the number beside the word, its band in `chip`.
   * @param {{x: number, y: number, w: number, h: number}} box
   * @param {{ color?: number[], hot?: boolean, down?: boolean, faded?: boolean, price?: number|string, chip?: number[] }} [look]
   */
  static stub(renderer, text, box, { color = SLATE, hot = false, down = false, faded = false, price, chip = TICKET } = {}) {
    const { x, y, w } = box, sink = down ? 2 : 0, foot = FOOT - sink, h = box.h - sink, top = y + sink;
    const face = faded ? color.map(v => Math.round(v * 0.4 + 92 * 0.6)) : hot ? tone(color, 0.16) : color;
    const light = tone(face, 0.32), low = tone(face, -0.14), dark = tone(face, -0.46);
    const inside = (i, j) => i >= 0 && j >= 0 && i < w && j < h && Math.min(i, w - 1 - i) + Math.min(j, h - 1 - j) >= 2;
    const px = (i, j, c, a = 255) => renderer.setPixel(x + i, top + j, c[0], c[1], c[2], a);

    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (inside(i, j)) px(i + 2, j + 3, [0, 0, 0], 120);
    const lip = h - 1 - foot;                             // the first row of the foot
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      if (!inside(i, j)) continue;
      const rim = !inside(i - 1, j) || !inside(i + 1, j) || !inside(i, j - 1) || !inside(i, j + 1);
      px(i, j, rim ? EDGE : j >= lip ? dark : j === 1 ? light : j === lip - 1 ? low : face);
    }

    const num = price === undefined || price === '' ? '' : String(price);
    const ink = bright(face) ? INK : faded ? tone(face, 0.42) : LIT, under = bright(face) ? tone(face, 0.4) : dark;
    const tw = FontRu.measureHeavy(text), cw = num ? FontRu.measureHeavy(num) + 9 : 0, all = tw + (num ? 6 + cw : 0);
    const mid = top + 1 + ((lip - 1 - FontRu.HEAVY_H) >> 1);
    if (all > w - 8) {                                     // a word too long for the heavy face is set in the thin one
      const line = num ? `${text} ${num}` : text, lx = x + Math.round((w - FontRu.measure(line)) / 2);
      FontRu.drawText(renderer, line, lx, mid + 4, ...ink);
      return;
    }
    const tx = x + Math.round((w - all) / 2);
    FontRu.drawHeavy(renderer, text, tx + 1, mid + 1, ...under);
    FontRu.drawHeavy(renderer, text, tx, mid, ...ink);
    if (num) {                                             // the ticket: a scrap of the price tags' paper
      const cx = tx + tw + 6, cy = mid - 2, ch = FontRu.HEAVY_H + 4;
      renderer.fillRect(cx + 1, cy + 1, cw, ch, 0, 0, 0, 110);
      renderer.fillRect(cx, cy, cw, ch, ...EDGE);
      renderer.fillRect(cx + 1, cy + 1, cw - 2, ch - 2, ...(faded ? WORN : PAPER));
      renderer.fillRect(cx + 1, cy + 1, 3, ch - 2, ...(faded ? FADED : chip));
      FontRu.drawHeavy(renderer, num, cx + 6, cy + 2, ...(faded ? FADED : INK));
    }
  }

  /**
   * A label: a number (or a word and a number) on a scrap of paper with a band of colour, centred on `cx`.
   * `faded` is a price beyond your means.
   * @param {{ color?: number[], faded?: boolean }} [look]
   * @returns {{ x: number, y: number, w: number, h: number }}
   */
  static label(renderer, text, cx, y, { color = SLATE, faded = false } = {}) {
    const w = FontRu.measure(text) + 9, h = 11, x = Math.round(cx - w / 2);
    renderer.fillRect(x + 1, y + 1, w, h, 0, 0, 0, 120);
    renderer.fillRect(x, y, w, h, ...EDGE);
    renderer.fillRect(x + 1, y + 1, w - 2, h - 2, ...(faded ? WORN : PAPER));
    renderer.fillRect(x + 1, y + 1, 3, h - 2, ...(faded ? FADED : color));
    FontRu.drawText(renderer, text, x + 6, y + 2, ...(faded ? FADED : INK));
    return { x, y, w, h };
  }

  /**
   * A typed sheet in the middle of the screen, the room dimmed behind it: a heading, who it is for,
   * the lines, a signature with a stamp over it, and what to press.
   * @param {{ title: string, sub?: string, lines: string[], sign?: string, foot?: string }} sheet  an empty line is a gap
   * @param {number} [k]  0..1: the sheet comes up from under the table
   */
  static sheet(renderer, sheet, k = 1) {
    const { title, sub, lines, sign, foot } = sheet;
    const inner = Math.max(FontRu.measure(title, 2), sub ? FontRu.measure(sub) : 0, ...lines.map(l => FontRu.measure(l)));
    const gaps = lines.filter(l => !l).length, body = (lines.length - gaps) * LINE + gaps * 5;
    const w = inner + 26, h = 12 + 14 + (sub ? 11 : 0) + 8 + body + (sign ? 26 : 4) + (foot ? 12 : 0);
    const x = (W - w) >> 1, y = Math.max(2, (H - h) >> 1) + Math.round((1 - k) * (H * 0.6));
    const centred = (text, ty, c, scale = 1) => FontRu.drawText(renderer, text, Math.round(x + (w - FontRu.measure(text, scale)) / 2), ty, ...c, scale);

    const dim = Math.round(170 * k);
    renderer.fillRect(0, 0, W, H, 0, 0, 0, dim);
    renderer.fillRect(x + 3, y + 3, w, h, 0, 0, 0, 215);
    renderer.fillRect(x, y, w, h, ...EDGE);
    renderer.fillRect(x + 1, y + 1, w - 2, h - 2, ...PAPER);
    for (let j = 0; j < 7; j++) {                          // the cut corner shows the room behind
      renderer.fillRect(x, y + j, 7 - j, 1, 0, 0, 0, dim);
      renderer.setPixel(x + 7 - j, y + j, ...EDGE);
    }

    let ty = y + 9;
    centred(title, ty, INK, 2);
    ty += 17;
    if (sub) { centred(sub, ty, INK); ty += 11; }
    renderer.fillRect(x + 10, ty, w - 20, 1, ...STAMP);
    renderer.fillRect(x + 10, ty + 2, w - 20, 1, ...STAMP);
    ty += 8;
    for (const l of lines) {
      if (!l) { ty += 5; continue; }
      FontRu.drawText(renderer, l, x + 13, ty, ...INK);
      ty += LINE;
    }
    if (sign) {
      ty += 9;
      FontRu.drawText(renderer, sign, x + 13, ty, ...INK);
      // a signature in fountain-pen blue, and the round stamp over the end of it
      const sx = x + 13 + FontRu.measure(sign) + 10;
      for (let i = 0; i < 46; i++) {
        const yy = ty + 4 - Math.round(Math.sin(i * 0.55) * (3 - i * 0.045) + i * 0.05);
        renderer.setPixel(sx + i, yy, ...PEN);
        if (i % 9 === 4) renderer.setPixel(sx + i, yy - 1, ...PEN);
      }
      const cx = x + w - 34, cy = ty + 3;
      for (let j = -13; j <= 13; j++) for (let i = -13; i <= 13; i++) {
        const r = Math.hypot(i, j);
        if ((Math.abs(r - 12.5) < 0.7 || Math.abs(r - 9.2) < 0.55) && (i * 7 + j * 3) % 11 !== 0) renderer.setPixel(cx + i, cy + j, ...STAMP);
      }
      FontRu.drawText(renderer, 'НИИ', cx - 8, cy - 3, ...STAMP);
      ty += 13;
    }
    if (foot) centred(foot, y + h - 12, FADED);
  }
}
