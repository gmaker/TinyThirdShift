/**
 * Tiny flat-shaded geometry builder — the JS twin of the box()/bmesh helpers in art/build_*.py.
 * Output matches the Geom shape produced by Gltf.js, so Scene3D treats both the same way.
 */
export class GeomBuilder {
  #pos = []; #nrm = []; #col = []; #emit = []; #idx = [];

  /**
   * Flat quad a-b-c-d. The normal follows the winding (counter-clockwise = facing you).
   * @param {number[]} a @param {number[]} b @param {number[]} c @param {number[]} d
   * @param {number[]} color  @param {number[]} [emit]
   */
  quad(a, b, c, d, color, emit = [0, 0, 0]) {
    return this.poly([a, b, c, d], color, emit);
  }

  /** Convex polygon as a triangle fan. */
  poly(pts, color, emit = [0, 0, 0]) {
    const [a, b] = pts, d = pts[pts.length - 1];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    n = [n[0] / l, n[1] / l, n[2] / l];
    const base = this.#pos.length / 3;
    for (const p of pts) {
      this.#pos.push(...p); this.#nrm.push(...n); this.#col.push(...color); this.#emit.push(...emit);
    }
    for (let i = 1; i < pts.length - 1; i++) this.#idx.push(base, base + i, base + i + 1);
    return this;
  }

  /** Axis-aligned box centred at c with full size s. */
  box(c, s, color, emit = [0, 0, 0]) {
    const [x0, y0, z0] = [c[0] - s[0] / 2, c[1] - s[1] / 2, c[2] - s[2] / 2];
    const [x1, y1, z1] = [c[0] + s[0] / 2, c[1] + s[1] / 2, c[2] + s[2] / 2];
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color, emit); // +X
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color, emit); // -X
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], color, emit); // +Y
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color, emit); // -Y
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, emit); // +Z
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color, emit); // -Z
    return this;
  }

  /** @returns {import('./Gltf.js').Geom} */
  build() {
    return {
      pos: new Float32Array(this.#pos), nrm: new Float32Array(this.#nrm), col: new Float32Array(this.#col),
      emit: new Float32Array(this.#emit), idx: new Uint32Array(this.#idx),
    };
  }
}
