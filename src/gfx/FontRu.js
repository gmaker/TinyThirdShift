/**
 * 5×7 pixel font: Cyrillic and Latin capitals, digits and basic punctuation.
 * The template's Font.js (3×5, ASCII) stays for the debug HUD; this one is for in-game Russian text.
 * Text is drawn upper-case; lower-case input is folded automatically.
 */
const SRC = {
  ' ': '...../...../...../...../...../...../.....',
  'А': '.###./#...#/#...#/#####/#...#/#...#/#...#',
  'Б': '#####/#..../#..../####./#...#/#...#/####.',
  'В': '####./#...#/#...#/####./#...#/#...#/####.',
  'Г': '#####/#..../#..../#..../#..../#..../#....',
  'Д': '..##./.#.#./.#.#./.#.#./.#.#./#####/#...#',
  'Е': '#####/#..../#..../####./#..../#..../#####',
  'Ж': '#.#.#/#.#.#/.###./..#../.###./#.#.#/#.#.#',
  'З': '.###./#...#/....#/..##./....#/#...#/.###.',
  'И': '#...#/#...#/#..##/#.#.#/##..#/#...#/#...#',
  'Й': '.#.#./..#../#...#/#..##/#.#.#/##..#/#...#',
  'К': '#...#/#..#./#.#../##.../#.#../#..#./#...#',
  'Л': '..###/.#..#/.#..#/.#..#/.#..#/.#..#/#...#',
  'М': '#...#/##.##/#.#.#/#.#.#/#...#/#...#/#...#',
  'Н': '#...#/#...#/#...#/#####/#...#/#...#/#...#',
  'О': '.###./#...#/#...#/#...#/#...#/#...#/.###.',
  'П': '#####/#...#/#...#/#...#/#...#/#...#/#...#',
  'Р': '####./#...#/#...#/####./#..../#..../#....',
  'С': '.###./#...#/#..../#..../#..../#...#/.###.',
  'Т': '#####/..#../..#../..#../..#../..#../..#..',
  'У': '#...#/#...#/#...#/.####/....#/#...#/.###.',
  'Ф': '..#../.###./#.#.#/#.#.#/#.#.#/.###./..#..',
  'Х': '#...#/#...#/.#.#./..#../.#.#./#...#/#...#',
  'Ц': '#..#./#..#./#..#./#..#./#..#./#####/....#',
  'Ч': '#...#/#...#/#...#/.####/....#/....#/....#',
  'Ш': '#.#.#/#.#.#/#.#.#/#.#.#/#.#.#/#.#.#/#####',
  'Щ': '#.#.#/#.#.#/#.#.#/#.#.#/#.#.#/#####/....#',
  'Ъ': '##.../.#.../.#.../.###./.#..#/.#..#/.###.',
  'Ы': '#...#/#...#/#...#/##..#/#.#.#/#.#.#/##..#',
  'Ь': '#..../#..../#..../####./#...#/#...#/####.',
  'Э': '.###./#...#/....#/..###/....#/#...#/.###.',
  'Ю': '#..#./#.#.#/#.#.#/###.#/#.#.#/#.#.#/#..#.',
  'Я': '.####/#...#/#...#/.####/..#.#/.#..#/#...#',
  'D': '####./#...#/#...#/#...#/#...#/#...#/####.',
  'F': '#####/#..../#..../####./#..../#..../#....',
  'G': '.###./#...#/#..../#.###/#...#/#...#/.###.',
  'I': '.###./..#../..#../..#../..#../..#../.###.',
  'J': '..###/...#./...#./...#./...#./#..#./.##..',
  'L': '#..../#..../#..../#..../#..../#..../#####',
  'N': '#...#/##..#/##..#/#.#.#/#..##/#..##/#...#',
  'Q': '.###./#...#/#...#/#...#/#.#.#/#..#./.##.#',
  'R': '####./#...#/#...#/####./#.#../#..#./#...#',
  'S': '.####/#..../#..../.###./....#/....#/####.',
  'U': '#...#/#...#/#...#/#...#/#...#/#...#/.###.',
  'V': '#...#/#...#/#...#/#...#/#...#/.#.#./..#..',
  'W': '#...#/#...#/#...#/#.#.#/#.#.#/##.##/#...#',
  'Y': '#...#/#...#/.#.#./..#../..#../..#../..#..',
  'Z': '#####/....#/...#./..#../.#.../#..../#####',
  '0': '.###./#...#/#..##/#.#.#/##..#/#...#/.###.',
  '1': '..#../.##../..#../..#../..#../..#../.###.',
  '2': '.###./#...#/....#/...#./..#../.#.../#####',
  '3': '.###./#...#/....#/..##./....#/#...#/.###.',
  '4': '...#./..##./.#.#./#..#./#####/...#./...#.',
  '5': '#####/#..../####./....#/....#/#...#/.###.',
  '6': '.###./#..../#..../####./#...#/#...#/.###.',
  '7': '#####/....#/...#./..#../..#../..#../..#..',
  '8': '.###./#...#/#...#/.###./#...#/#...#/.###.',
  '9': '.###./#...#/#...#/.####/....#/....#/.###.',
  '.': '...../...../...../...../...../.##../.##..',
  ',': '...../...../...../...../.##../..#../.#...',
  '!': '..#../..#../..#../..#../..#../...../..#..',
  '?': '.###./#...#/....#/...#./..#../...../..#..',
  ':': '...../.##../.##../...../.##../.##../.....',
  '-': '...../...../...../#####/...../...../.....',
  '+': '...../..#../..#../#####/..#../..#../.....',
  '×': '...../#...#/.#.#./..#../.#.#./#...#/.....',
  '=': '...../...../#####/...../#####/...../.....',
  '/': '....#/....#/...#./..#../.#.../#..../#....',
  '(': '...#./..#../.#.../.#.../.#.../..#../...#.',
  ')': '.#.../..#../...#./...#./...#./..#../.#...',
  '«': '...../..#.#/.#.#./#.#../.#.#./..#.#/.....',
  '»': '...../#.#../.#.#./..#.#/.#.#./#.#../.....',
  '→': '...../..#../...#./#####/...#./..#../.....',
  '%': '##..#/##..#/...#./..#../.#.../#..##/#..##',
};

/** Latin capitals that are drawn exactly like Cyrillic ones share their glyphs. */
const ALIAS = { 'Ё': 'Е', 'A': 'А', 'B': 'В', 'C': 'С', 'E': 'Е', 'H': 'Н', 'K': 'К', 'M': 'М', 'O': 'О',
                'P': 'Р', 'T': 'Т', 'X': 'Х', 'Y': 'У', '—': '-', '–': '-' };

const GLYPHS = Object.fromEntries(Object.entries(SRC).map(([ch, rows]) =>
  [ch, rows.split('/').map(r => [...r].reduce((bits, c) => (bits << 1) | (c === '#' ? 1 : 0), 0))]));

/**
 * The heavy face: every glyph twice the size with its stairs smoothed (Scale2x), so a stroke is two pixels
 * thick and a diagonal is a diagonal. 10 × 14, twelve pixels from one letter to the next. For what is
 * pressed and for headings — a caption in the thin face on a big key looks pencilled in.
 */
const HEAVY = new Map();
function heavy(ch) {
  let rows = HEAVY.get(ch);
  if (rows) return rows;
  const src = GLYPHS[ch] ?? GLYPHS[ALIAS[ch]] ?? GLYPHS[' '];
  const at = (x, y) => (x >= 0 && x < 5 && y >= 0 && y < 7 && (src[y] & (16 >> x)) ? 1 : 0);
  rows = new Array(14).fill(0);
  for (let y = 0; y < 7; y++) for (let x = 0; x < 5; x++) {
    const p = at(x, y), a = at(x, y - 1), b = at(x + 1, y), c = at(x - 1, y), d = at(x, y + 1);
    const q = [c === a && c !== d && a !== b ? a : p, a === b && a !== c && b !== d ? b : p,
               d === c && d !== b && c !== a ? c : p, b === d && b !== a && d !== c ? d : p];
    for (let k = 0; k < 4; k++) if (q[k]) rows[y * 2 + (k >> 1)] |= 512 >> (x * 2 + (k & 1));
  }
  HEAVY.set(ch, rows);
  return rows;
}

export class FontRu {
  static CHAR_W = 5;
  static CHAR_H = 7;
  static STRIDE = 6;

  /**
   * @param {import('./Renderer.js').Renderer} renderer
   * @param {string} text
   * @param {number} x  @param {number} y  top-left
   * @param {number} r  @param {number} g  @param {number} b
   * @param {number} [scale=1]
   */
  static drawText(renderer, text, x, y, r, g, b, scale = 1) {
    const s = text.toUpperCase();
    for (let i = 0; i < s.length; i++) {
      const rows = GLYPHS[s[i]] ?? GLYPHS[ALIAS[s[i]]];
      if (!rows) continue;
      const ox = x + i * FontRu.STRIDE * scale;
      for (let row = 0; row < 7; row++) {
        for (let col = 0; col < 5; col++) {
          if (!(rows[row] & (16 >> col))) continue;
          for (let dy = 0; dy < scale; dy++) {
            for (let dx = 0; dx < scale; dx++) renderer.setPixel(ox + col * scale + dx, y + row * scale + dy, r, g, b);
          }
        }
      }
    }
  }

  static HEAVY_H = 14;
  static HEAVY_STRIDE = 12;

  /** A line in the heavy face (see `heavy`), top-left at x, y; `gap` pixels between letters (1 sets it tight). */
  static drawHeavy(renderer, text, x, y, r, g, b, gap = 2) {
    const s = String(text).toUpperCase();
    for (let i = 0; i < s.length; i++) {
      const rows = heavy(s[i]), ox = x + i * (10 + gap);
      for (let row = 0; row < 14; row++) {
        for (let col = 0; col < 10; col++) if (rows[row] & (512 >> col)) renderer.setPixel(ox + col, y + row, r, g, b);
      }
    }
  }

  static measureHeavy(text, gap = 2) {
    const n = String(text).length;
    return n ? n * (10 + gap) - gap : 0;
  }

  /** Row bitmasks (5 bits each, 7 rows) of one character — for building glyphs out of geometry. */
  static rows(ch) {
    return GLYPHS[ch] ?? GLYPHS[ALIAS[ch]] ?? GLYPHS[' '];
  }

  static measure(text, scale = 1) {
    return text.length ? (text.length * FontRu.STRIDE - 1) * scale : 0;
  }

  /** Centred line with a translucent dark plate behind it. */
  static plate(renderer, text, cx, y, r, g, b, scale = 1) {
    const w = FontRu.measure(text, scale), x = Math.round(cx - w / 2);
    renderer.fillRect(x - 3, y - 2, w + 6, 7 * scale + 4, 0, 0, 0, 170);
    FontRu.drawText(renderer, text, x, y, r, g, b, scale);
  }
}
