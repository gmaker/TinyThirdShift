/**
 * Every program sits in a room of its own, and the door to it in the corridor is painted to match.
 *
 * The room: `wall` is the paint on the lower half of the walls, `baize` the cloth on the table and on the
 * machine's tray, `wood` the table itself, `lamp` the shade of the little lamp in the far corner (and the
 * light it gives). `door` is the leaf of the door in the corridor.
 *
 * The machine: `body` tints the casing, `eyes` are the sizes of the two reels (left, right), `brow` and
 * `browLift` how the brows sit at rest (radians, metres), `spin` how fast the reels idle, `wide` how broad
 * the box is, `mouth` how many lamps its mouth has (3, 5 or 7), `extra` the parts only this one wears:
 * 'visor' (a peak over the eyes), 'third' (a third eye between the two), 'horns' (loudspeakers on the sides).
 *
 * Plain JSON between the markers: art/build_hall.py and art/build_room.py read the same numbers for their previews.
 */
export const LOOKS = /*json*/{
  "ledger":     { "wall": [0.09, 0.19, 0.13], "baize": [0.05, 0.14, 0.09], "wood": [0.21, 0.10, 0.045], "lamp": [0.02, 0.30, 0.12], "door": [0.20, 0.12, 0.06],
                  "body": [1.00, 1.00, 1.00], "eyes": [1.00, 1.00], "brow": 0,     "browLift": 0,      "spin": 1.3, "wide": 1.00, "mouth": 7, "extra": [] },
  "audit":      { "wall": [0.07, 0.13, 0.25], "baize": [0.04, 0.08, 0.19], "wood": [0.12, 0.08, 0.06],  "lamp": [0.05, 0.16, 0.36], "door": [0.09, 0.19, 0.40],
                  "body": [0.72, 0.88, 1.12], "eyes": [0.78, 0.78], "brow": -0.08, "browLift": -0.010, "spin": 0.8, "wide": 1.08, "mouth": 5, "extra": ["visor"] },
  "crunch":     { "wall": [0.26, 0.20, 0.05], "baize": [0.19, 0.14, 0.02], "wood": [0.24, 0.12, 0.04],  "lamp": [0.38, 0.28, 0.03], "door": [0.45, 0.33, 0.05],
                  "body": [1.22, 0.84, 0.68], "eyes": [1.10, 1.10], "brow": -0.14, "browLift": 0,      "spin": 3.5, "wide": 1.00, "mouth": 7, "extra": ["horns"] },
  "service":    { "wall": [0.08, 0.20, 0.20], "baize": [0.04, 0.14, 0.14], "wood": [0.22, 0.17, 0.10],  "lamp": [0.03, 0.30, 0.28], "door": [0.10, 0.34, 0.32],
                  "body": [0.78, 1.06, 0.84], "eyes": [1.00, 1.00], "brow": 0.14,  "browLift": 0.010,  "spin": 0.6, "wide": 0.94, "mouth": 3, "extra": [] },
  "optimizer":  { "wall": [0.17, 0.21, 0.07], "baize": [0.10, 0.14, 0.03], "wood": [0.18, 0.12, 0.05],  "lamp": [0.22, 0.32, 0.03], "door": [0.28, 0.36, 0.10],
                  "body": [1.06, 1.06, 0.78], "eyes": [1.20, 0.72], "brow": 0,     "browLift": 0.005,  "spin": 2.0, "wide": 0.90, "mouth": 5, "extra": [] },
  "inspection": { "wall": [0.15, 0.11, 0.23], "baize": [0.10, 0.06, 0.17], "wood": [0.13, 0.08, 0.06],  "lamp": [0.20, 0.08, 0.34], "door": [0.22, 0.14, 0.34],
                  "body": [0.84, 0.78, 1.02], "eyes": [0.70, 0.70], "brow": 0,     "browLift": -0.030, "spin": 1.0, "wide": 1.00, "mouth": 3, "extra": ["visor"] },
  "layoffs":    { "wall": [0.15, 0.16, 0.17], "baize": [0.10, 0.11, 0.12], "wood": [0.11, 0.10, 0.09],  "lamp": [0.22, 0.24, 0.26], "door": [0.25, 0.26, 0.27],
                  "body": [0.58, 0.60, 0.66], "eyes": [0.90, 0.90], "brow": -0.12, "browLift": -0.015, "spin": 1.0, "wide": 0.86, "mouth": 3, "extra": [] },
  "stocktake":  { "wall": [0.22, 0.12, 0.13], "baize": [0.16, 0.07, 0.09], "wood": [0.17, 0.11, 0.05],  "lamp": [0.34, 0.12, 0.16], "door": [0.38, 0.20, 0.22],
                  "body": [1.12, 1.00, 0.72], "eyes": [0.85, 1.15], "brow": 0.06,  "browLift": 0,      "spin": 1.6, "wide": 1.10, "mouth": 5, "extra": [] },
  "deadline":   { "wall": [0.32, 0.14, 0.04], "baize": [0.24, 0.10, 0.02], "wood": [0.20, 0.08, 0.03],  "lamp": [0.42, 0.16, 0.02], "door": [0.50, 0.20, 0.04],
                  "body": [1.28, 0.74, 0.58], "eyes": [1.15, 1.15], "brow": -0.20, "browLift": 0,      "spin": 4.5, "wide": 1.04, "mouth": 7, "extra": ["horns"] },
  "committee":  { "wall": [0.14, 0.07, 0.04], "baize": [0.20, 0.02, 0.04], "wood": [0.10, 0.05, 0.03],  "lamp": [0.36, 0.04, 0.04], "door": [0.30, 0.04, 0.04],
                  "body": [0.62, 0.50, 0.72], "eyes": [1.25, 1.25], "brow": -0.10, "browLift": -0.010, "spin": 0.9, "wide": 1.12, "mouth": 7, "extra": ["third", "horns"] }
}/*json*/;

/** The look of a program; one that has none of its own gets the plain room. */
export const lookOf = id => LOOKS[id] ?? LOOKS.ledger;
