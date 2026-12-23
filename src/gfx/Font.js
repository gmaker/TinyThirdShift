/**
 * Static pixel-font utility.
 * Each glyph is 3 px wide × 5 px tall; characters are drawn with a 4 px horizontal stride
 * (3 px glyph + 1 px implicit gap).
 *
 * Glyph encoding: 5 numbers, one per row, each a 3-bit mask.
 * Bit weight: 0b100 = left column, 0b010 = centre, 0b001 = right column.
 */
export class Font {
  // ── Glyph table ─────────────────────────────────────────────────────────

  /**
   * Full printable ASCII (U+0020 – U+007E) encoded as 5 × 3-bit row masks.
   * @type {Readonly<Record<string, readonly [number,number,number,number,number]>>}
   */
  static #G = Object.freeze({
    // ── Whitespace ────────────────────────────────────────────────────────
    ' ': [0b000, 0b000, 0b000, 0b000, 0b000],

    // ── Punctuation & symbols ─────────────────────────────────────────────
    //       row0  row1  row2  row3  row4
    '!': [0b010, 0b010, 0b010, 0b000, 0b010],
    '"': [0b101, 0b101, 0b000, 0b000, 0b000],
    '#': [0b101, 0b111, 0b101, 0b111, 0b101],
    '$': [0b010, 0b111, 0b110, 0b111, 0b010], // S with implied centre bar
    '%': [0b101, 0b001, 0b010, 0b100, 0b101],
    '&': [0b010, 0b101, 0b010, 0b101, 0b011],
    "'": [0b010, 0b010, 0b000, 0b000, 0b000],
    '(': [0b010, 0b100, 0b100, 0b100, 0b010],
    ')': [0b010, 0b001, 0b001, 0b001, 0b010],
    '*': [0b000, 0b101, 0b010, 0b101, 0b000],
    '+': [0b000, 0b010, 0b111, 0b010, 0b000],
    ',': [0b000, 0b000, 0b000, 0b010, 0b100],
    '-': [0b000, 0b000, 0b111, 0b000, 0b000],
    '.': [0b000, 0b000, 0b000, 0b000, 0b010],
    '/': [0b001, 0b001, 0b010, 0b100, 0b100],

    // ── Digits ────────────────────────────────────────────────────────────
    '0': [0b111, 0b101, 0b101, 0b101, 0b111],
    '1': [0b010, 0b110, 0b010, 0b010, 0b111],
    '2': [0b111, 0b001, 0b111, 0b100, 0b111],
    '3': [0b111, 0b001, 0b111, 0b001, 0b111],
    '4': [0b101, 0b101, 0b111, 0b001, 0b001],
    '5': [0b111, 0b100, 0b111, 0b001, 0b111],
    '6': [0b111, 0b100, 0b111, 0b101, 0b111],
    '7': [0b111, 0b001, 0b001, 0b001, 0b001],
    '8': [0b111, 0b101, 0b111, 0b101, 0b111],
    '9': [0b111, 0b101, 0b111, 0b001, 0b111],

    // ── More punctuation ──────────────────────────────────────────────────
    ':': [0b000, 0b010, 0b000, 0b010, 0b000],
    ';': [0b000, 0b010, 0b000, 0b010, 0b100],
    '<': [0b001, 0b010, 0b100, 0b010, 0b001],
    '=': [0b000, 0b111, 0b000, 0b111, 0b000],
    '>': [0b100, 0b010, 0b001, 0b010, 0b100],
    '?': [0b011, 0b001, 0b010, 0b000, 0b010],
    '@': [0b011, 0b101, 0b111, 0b100, 0b011],

    // ── Uppercase A–Z ─────────────────────────────────────────────────────
    'A': [0b010, 0b101, 0b111, 0b101, 0b101],
    'B': [0b110, 0b101, 0b110, 0b101, 0b110],
    'C': [0b011, 0b100, 0b100, 0b100, 0b011],
    'D': [0b110, 0b101, 0b101, 0b101, 0b110],
    'E': [0b111, 0b100, 0b110, 0b100, 0b111],
    'F': [0b111, 0b100, 0b110, 0b100, 0b100],
    'G': [0b011, 0b100, 0b100, 0b101, 0b011], // inner bar on bottom-right
    'H': [0b101, 0b101, 0b111, 0b101, 0b101],
    'I': [0b111, 0b010, 0b010, 0b010, 0b111],
    'J': [0b001, 0b001, 0b001, 0b101, 0b010],
    'K': [0b101, 0b101, 0b110, 0b101, 0b101],
    'L': [0b100, 0b100, 0b100, 0b100, 0b111],
    'M': [0b101, 0b111, 0b101, 0b101, 0b101], // XXX in row 1 shows the two peaks
    'N': [0b110, 0b101, 0b101, 0b101, 0b101], // XX. top-left corner for the diagonal
    'O': [0b010, 0b101, 0b101, 0b101, 0b010],
    'P': [0b110, 0b101, 0b110, 0b100, 0b100],
    'Q': [0b010, 0b101, 0b101, 0b101, 0b011], // tail on bottom-right
    'R': [0b110, 0b101, 0b110, 0b110, 0b101],
    'S': [0b011, 0b100, 0b010, 0b001, 0b110], // true S-curve, distinct from digit 5
    'T': [0b111, 0b010, 0b010, 0b010, 0b010],
    'U': [0b101, 0b101, 0b101, 0b101, 0b111], // square bottom (vs V)
    'V': [0b101, 0b101, 0b101, 0b101, 0b010], // pointed bottom
    'W': [0b101, 0b101, 0b101, 0b111, 0b101], // connecting bar near bottom
    'X': [0b101, 0b101, 0b010, 0b101, 0b101],
    'Y': [0b101, 0b101, 0b010, 0b010, 0b010],
    'Z': [0b111, 0b001, 0b010, 0b100, 0b111],

    // ── More symbols ──────────────────────────────────────────────────────
    '[':  [0b110, 0b100, 0b100, 0b100, 0b110],
    '\\': [0b100, 0b100, 0b010, 0b001, 0b001],
    ']':  [0b011, 0b001, 0b001, 0b001, 0b011],
    '^':  [0b010, 0b101, 0b000, 0b000, 0b000],
    '_':  [0b000, 0b000, 0b000, 0b000, 0b111],
    '`':  [0b100, 0b010, 0b000, 0b000, 0b000],

    // ── Lowercase a–z ─────────────────────────────────────────────────────
    'a': [0b000, 0b011, 0b111, 0b101, 0b011],
    'b': [0b100, 0b100, 0b110, 0b101, 0b110],
    'c': [0b000, 0b011, 0b100, 0b100, 0b011],
    'd': [0b001, 0b001, 0b011, 0b101, 0b011],
    'e': [0b000, 0b011, 0b111, 0b100, 0b011],
    'f': [0b011, 0b100, 0b110, 0b100, 0b100],
    'g': [0b011, 0b101, 0b011, 0b001, 0b011], // descender curls back left
    'h': [0b100, 0b100, 0b110, 0b101, 0b101],
    'i': [0b010, 0b000, 0b010, 0b010, 0b010],
    'j': [0b001, 0b000, 0b001, 0b001, 0b011], // dot + descender curls left
    'k': [0b100, 0b101, 0b110, 0b101, 0b101],
    'l': [0b010, 0b010, 0b010, 0b010, 0b011],
    'm': [0b000, 0b111, 0b101, 0b101, 0b101],
    'n': [0b000, 0b110, 0b101, 0b101, 0b101],
    'o': [0b000, 0b010, 0b101, 0b101, 0b010],
    'p': [0b000, 0b110, 0b101, 0b110, 0b100], // descender on left
    'q': [0b000, 0b011, 0b101, 0b011, 0b001], // descender on right
    'r': [0b000, 0b110, 0b101, 0b100, 0b100],
    's': [0b000, 0b011, 0b110, 0b011, 0b110], // s-curve
    't': [0b010, 0b111, 0b010, 0b010, 0b010],
    'u': [0b000, 0b101, 0b101, 0b101, 0b011],
    'v': [0b000, 0b101, 0b101, 0b101, 0b010],
    'w': [0b000, 0b101, 0b101, 0b111, 0b101],
    'x': [0b000, 0b101, 0b010, 0b101, 0b000],
    'y': [0b000, 0b101, 0b101, 0b011, 0b001], // tail curls right then down
    'z': [0b000, 0b111, 0b010, 0b100, 0b111],

    // ── Remaining symbols ─────────────────────────────────────────────────
    '{': [0b011, 0b010, 0b110, 0b010, 0b011],
    '|': [0b010, 0b010, 0b010, 0b010, 0b010],
    '}': [0b110, 0b010, 0b011, 0b010, 0b110],
    '~': [0b000, 0b110, 0b011, 0b000, 0b000], // wave: XX. then .XX
  });

  // ── Public constants ─────────────────────────────────────────────────────

  /** Glyph width in pixels. */
  static CHAR_W = 3;
  /** Glyph height in pixels. */
  static CHAR_H = 5;
  /** Horizontal stride between character origins (glyph width + 1 px gap). */
  static STRIDE = 4;

  // ── Static API ───────────────────────────────────────────────────────────

  /**
   * Draw a single character into the renderer's pixel buffer.
   * Unknown characters fall back to a space (no-op).
   * @param {import('./Renderer.js').Renderer} renderer
   * @param {string}  ch  - Single character
   * @param {number}  x   @param {number} y
   * @param {number}  r   @param {number} g   @param {number} b
   * @param {number}  [a=255]
   */
  static drawChar(renderer, ch, x, y, r, g, b, a = 255) {
    const rows = Font.#G[ch] ?? Font.#G[' '];
    for (let row = 0; row < Font.CHAR_H; row++) {
      const bits = rows[row];
      for (let col = 0; col < Font.CHAR_W; col++) {
        if (bits & (0b100 >> col)) renderer.setPixel(x + col, y + row, r, g, b, a);
      }
    }
  }

  /**
   * Draw a string of text. Each character occupies {@link Font.STRIDE} pixels horizontally.
   * @param {import('./Renderer.js').Renderer} renderer
   * @param {string}  text
   * @param {number}  x   @param {number} y
   * @param {number}  r   @param {number} g   @param {number} b
   * @param {number}  [a=255]
   */
  static drawText(renderer, text, x, y, r, g, b, a = 255) {
    for (let i = 0; i < text.length; i++) {
      Font.drawChar(renderer, text[i], x + i * Font.STRIDE, y, r, g, b, a);
    }
  }

  /**
   * Measure the rendered pixel width of a string (no trailing gap).
   * Returns 0 for empty strings.
   * @param {string} text
   * @returns {number}
   */
  static measure(text) {
    if (!text.length) return 0;
    return text.length * Font.STRIDE - 1; // subtract the trailing implicit gap
  }

  /**
   * Check whether the font has a glyph for a character.
   * @param {string} ch
   * @returns {boolean}
   */
  static supports(ch) {
    return Object.prototype.hasOwnProperty.call(Font.#G, ch);
  }

  // ── No instances ─────────────────────────────────────────────────────────

  constructor() {
    throw new Error('Font is a static utility — do not instantiate');
  }
}
