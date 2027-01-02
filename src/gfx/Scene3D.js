import { Renderer, W, H } from './Renderer.js';
import { mat4 }           from '../math/m4.js';

const MAXL   = 8;
const FLOATS = 12; // pos3 nrm3 col3 emit3

/**
 * Blender's glTF exporter writes point/spot lights in candela (W / 4π × 683) and suns in lux (W/m² × 683).
 * One factor turns both back into what the Standard view transform showed for a diffuse surface.
 */
const LIGHT_K = 1 / (683 * Math.PI);

/**
 * @typedef {object} Node3D
 * @property {string} name
 * @property {number[]} t  @property {number[]} r  @property {number[]} s   local transform (mutable)
 * @property {Node3D|null} parent
 * @property {boolean} visible
 * @property {boolean} shown        visible and every ancestor visible (refreshed by updateWorld)
 * @property {Float32Array} world
 * @property {{min:number[],max:number[]}|null} aabb   local-space bounds, for picking
 * @property {number[]} tint        rgb × albedo, a × emission
 * @property {number[]} glow        additive colour
 * @property {{color:number[],emit:number[]}|null} override   replaces the baked material
 * @property {Sheen|null} sheen     a gleam that runs across the node now and then; taken from the geometry it is made of
 * @property {number} pickPad       extra local-space margin around the bounds
 */

/**
 * A gleam: a band of light that crosses a node, as on gold foil. `axis` is in the node's own space, scaled
 * so that dot(point, axis) counts the units the band is measured in; the band goes from `from` to `to` in
 * `sweep` seconds, once every `period`, and makes what it runs over `gain` times brighter on top of what it is.
 * @typedef {{ axis: number[], from: number, to: number, sweep: number, period: number, gain: number }} Sheen
 */

/** A glTF scene: static geometry baked into one buffer, plus individually drawn dynamic nodes. */
export class Scene3D {
  /** Shared program + uniform locations (one WebGL context per page). */
  static #P = null;

  /** Compile the scene shader. Await once before constructing any Scene3D. */
  static async init(gl) {
    const prog = await Renderer.loadProgram(gl, 'src/gfx/shaders/scene.vert.glsl', 'src/gfx/shaders/scene.frag.glsl');
    const u = name => gl.getUniformLocation(prog, name);
    Scene3D.#P = {
      prog,
      viewProj: u('u_viewProj'), model: u('u_model'), nrmMat: u('u_nrmMat'),
      lpos: u('u_lpos[0]'), lcol: u('u_lcol[0]'), ldir: u('u_ldir[0]'), lcin: u('u_lcin[0]'), lcount: u('u_lcount'),
      ambient: u('u_ambient'), eye: u('u_eye'), fog: u('u_fog'),
      tint: u('u_tint'), glow: u('u_glow'), useOvr: u('u_useOvr'), ovrCol: u('u_ovrCol'), ovrEmit: u('u_ovrEmit'),
      sheen: u('u_sheen'), sheenGain: u('u_sheenGain'),
    };
  }

  #gl;
  #renderer;
  /** @type {Map<string, Node3D>} */
  #byName = new Map();
  /** Parents always precede children. @type {Node3D[]} */
  #order = [];
  /** Nodes drawn one by one. @type {Set<Node3D>} */
  #drawn = new Set();
  #static = null;

  /** @type {{node: Node3D, type: number, color: number[], intensity: number, cosOuter: number, cosInner: number, gain: number}[]} */
  lights = [];
  ambient = [0.01, 0.01, 0.015];
  /** rgb + density; density 0 disables fog. */
  fog = [0, 0, 0, 0];
  /** View-projection of the last draw() — use it to project points for overlay effects. */
  viewProj = mat4.create();
  /** The scene's clock, in seconds: gleams go by it. Whoever owns the scene keeps it running. */
  time = 0;

  #view = mat4.create();
  #proj = mat4.create();
  #inv  = mat4.create();
  #nrm  = new Float32Array(9);

  /**
   * @param {Renderer} renderer
   * @param {Awaited<ReturnType<import('./Gltf.js').loadGlb>>} glb
   * @param {{ dynamic?: (name: string) => boolean }} [opts]  nodes (and their subtrees) kept out of the static batch
   */
  constructor(renderer, glb, { dynamic = () => false } = {}) {
    this.#renderer = renderer;
    this.#gl       = renderer.gl;
    this.materials = glb.materials;

    const make = (i, parent, dyn) => {
      const d = glb.nodes[i];
      dyn ||= dynamic(d.name);
      const n = this.#node(d.name, d.geom, parent, d.t, d.r, d.s);
      n.dyn    = dyn;
      n.camera = d.camera;
      if (d.light) {
        const L = d.light;
        this.lights.push({
          node: n, type: L.type === 'spot' ? 1 : L.type === 'directional' ? 2 : 0,
          color: L.color ?? [1, 1, 1], intensity: L.intensity ?? 1,
          cosOuter: Math.cos(L.spot?.outerConeAngle ?? Math.PI / 4), cosInner: Math.cos(L.spot?.innerConeAngle ?? 0),
          gain: 1,
        });
      }
      for (const c of d.children) make(c, n, dyn);
    };
    for (const r of glb.roots) make(r, null, false);
    this.updateWorld();

    // Bake everything that never moves into a single world-space buffer.
    const still = this.#order.filter(n => n.geom && !n.dyn);
    const nv = still.reduce((a, n) => a + n.geom.pos.length / 3, 0);
    const ni = still.reduce((a, n) => a + n.geom.idx.length, 0);
    const g  = { pos: new Float32Array(nv * 3), nrm: new Float32Array(nv * 3), col: new Float32Array(nv * 3),
                 emit: new Float32Array(nv * 3), idx: new Uint32Array(ni) };
    let v0 = 0, i0 = 0;
    for (const n of still) {
      const { pos, nrm, col, emit, idx } = n.geom, m = n.world, nm = mat4.normalMat3(this.#nrm, m);
      const cnt = pos.length / 3;
      for (let i = 0; i < cnt; i++) {
        const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], o = (v0 + i) * 3;
        g.pos[o]     = m[0] * x + m[4] * y + m[8] * z + m[12];
        g.pos[o + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
        g.pos[o + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
        const a = nrm[i * 3], b = nrm[i * 3 + 1], c = nrm[i * 3 + 2];
        g.nrm[o]     = nm[0] * a + nm[3] * b + nm[6] * c;
        g.nrm[o + 1] = nm[1] * a + nm[4] * b + nm[7] * c;
        g.nrm[o + 2] = nm[2] * a + nm[5] * b + nm[8] * c;
      }
      g.col.set(col, v0 * 3);
      g.emit.set(emit, v0 * 3);
      for (let i = 0; i < idx.length; i++) g.idx[i0 + i] = idx[i] + v0;
      v0 += cnt;
      i0 += idx.length;
    }
    this.#static = this.#upload(g);

    for (const n of this.#order) {
      if (n.geom && n.dyn) { n.mesh = this.#upload(n.geom); this.#drawn.add(n); }
    }
  }

  // ── Nodes ────────────────────────────────────────────────────────────────

  /** @returns {Node3D} */
  node(name) {
    const n = this.#byName.get(name);
    if (!n) throw new Error(`Scene3D: no node "${name}"`);
    return n;
  }

  has(name) { return this.#byName.has(name); }

  /** All nodes whose name starts with the prefix. */
  nodesWith(prefix) { return this.#order.filter(n => n.name.startsWith(prefix)); }

  /** Add a runtime node with its own geometry. */
  add(name, geom, { parent = null, t = [0, 0, 0], r = [0, 0, 0, 1], s = [1, 1, 1] } = {}) {
    const n = this.#node(name, geom, parent, t, r, s);
    n.dyn  = true;
    n.mesh = this.#upload(geom);
    n.own  = true;
    this.#drawn.add(n);
    return n;
  }

  /** New node sharing the mesh of an existing dynamic node. */
  clone(src, name, { t = src.t, r = src.r, s = src.s } = {}) {
    const n = this.#node(name, src.geom, src.parent, t, r, s);
    n.dyn  = true;
    n.mesh = src.mesh;
    this.#drawn.add(n);
    return n;
  }

  remove(n) {
    if (n.own && n.mesh) {
      this.#gl.deleteVertexArray(n.mesh.vao);
      n.mesh.buffers.forEach(b => this.#gl.deleteBuffer(b));
    }
    this.#drawn.delete(n);
    this.#byName.delete(n.name);
    this.#order.splice(this.#order.indexOf(n), 1);
  }

  light(name) { return this.lights.find(l => l.node.name === name); }

  /** Camera pose copied from a glTF camera node. */
  camera(name) {
    const n = this.node(name);
    return { pos: [...n.t], rot: [...n.r], yfov: n.camera.yfov, near: n.camera.znear, far: 300 };
  }

  /** World-space position and rotation of a node (assumes no scale up the chain). */
  pose(name) {
    this.updateWorld();
    return mat4.decompose(this.node(name).world);
  }

  // ── Frame ────────────────────────────────────────────────────────────────

  /** Recompute world matrices and effective visibility. Called by draw(); call earlier if you pick first. */
  updateWorld() {
    const local = this.#inv;
    for (const n of this.#order) {
      mat4.fromTRS(local, n.t, n.r, n.s);
      if (n.parent) { mat4.multiply(n.world, n.parent.world, local); n.shown = n.visible && n.parent.shown; }
      else          { n.world.set(local); n.shown = n.visible; }
    }
  }

  /**
   * Draw into the currently bound target (between renderer.begin3D() and end3D()).
   * @param {{pos:number[], rot:number[], yfov:number, near:number, far:number}} cam
   */
  draw(cam) {
    const gl = this.#gl, P = Scene3D.#P;
    this.updateWorld();
    this.#camMatrices(cam);

    gl.useProgram(P.prog);
    gl.disable(gl.CULL_FACE);
    gl.uniformMatrix4fv(P.viewProj, false, this.viewProj);
    gl.uniform3fv(P.eye, cam.pos);
    gl.uniform3fv(P.ambient, this.ambient);
    gl.uniform4fv(P.fog, this.fog);

    const lpos = new Float32Array(MAXL * 4), lcol = new Float32Array(MAXL * 3);
    const ldir = new Float32Array(MAXL * 4), lcin = new Float32Array(MAXL);
    let k = 0;
    for (const L of this.lights) {
      if (k >= MAXL || L.gain <= 0 || !L.node.shown) continue;
      const m = L.node.world, i = L.intensity * L.gain * LIGHT_K;
      lpos.set([m[12], m[13], m[14], L.type], k * 4);
      lcol.set([L.color[0] * i, L.color[1] * i, L.color[2] * i], k * 3);
      const dl = Math.hypot(m[8], m[9], m[10]) || 1; // a light shines down its local -Z
      ldir.set([-m[8] / dl, -m[9] / dl, -m[10] / dl, L.cosOuter], k * 4);
      lcin[k] = L.cosInner;
      k++;
    }
    gl.uniform4fv(P.lpos, lpos);
    gl.uniform3fv(P.lcol, lcol);
    gl.uniform4fv(P.ldir, ldir);
    gl.uniform1fv(P.lcin, lcin);
    gl.uniform1i(P.lcount, k);

    // static batch: already in world space
    gl.uniformMatrix4fv(P.model, false, IDENTITY4);
    gl.uniformMatrix3fv(P.nrmMat, false, IDENTITY3);
    gl.uniform4f(P.tint, 1, 1, 1, 1);
    gl.uniform3f(P.glow, 0, 0, 0);
    gl.uniform1f(P.useOvr, 0);
    gl.uniform4f(P.sheen, 0, 0, 0, 0);
    gl.uniform1f(P.sheenGain, 0);
    gl.bindVertexArray(this.#static.vao);
    gl.drawElements(gl.TRIANGLES, this.#static.count, gl.UNSIGNED_INT, 0);
    let calls = 1;

    for (const n of this.#drawn) {
      if (!n.shown) continue;
      gl.uniformMatrix4fv(P.model, false, n.world);
      gl.uniformMatrix3fv(P.nrmMat, false, mat4.normalMat3(this.#nrm, n.world));
      gl.uniform4fv(P.tint, n.tint);
      gl.uniform3fv(P.glow, n.glow);
      if (n.override) {
        gl.uniform1f(P.useOvr, 1);
        gl.uniform3fv(P.ovrCol, n.override.color);
        gl.uniform3fv(P.ovrEmit, n.override.emit);
      } else {
        gl.uniform1f(P.useOvr, 0);
      }
      const sh = n.sheen, k = sh ? (this.time % sh.period) / sh.sweep : 1;     // k under 1: the gleam is on its way across
      if (k < 1) gl.uniform4f(P.sheen, sh.axis[0], sh.axis[1], sh.axis[2], sh.from + (sh.to - sh.from) * k);
      gl.uniform1f(P.sheenGain, k < 1 ? sh.gain : 0);
      gl.bindVertexArray(n.mesh.vao);
      gl.drawElements(gl.TRIANGLES, n.mesh.count, gl.UNSIGNED_INT, 0);
      calls++;
    }
    gl.bindVertexArray(null);
    this.#renderer.countDraw(calls);
  }

  /**
   * Nearest candidate under a backbuffer pixel, or null.
   * Tests the ray against each node's local bounding box, so rotated cards pick exactly.
   * @param {number} px  @param {number} py  backbuffer pixel
   * @param {object} cam
   * @param {Iterable<Node3D>} candidates
   * @returns {Node3D|null}
   */
  pick(px, py, cam, candidates) {
    this.#camMatrices(cam);
    const ivp = mat4.invert(mat4.create(), this.viewProj);
    const nx = (px + 0.5) / W * 2 - 1, ny = 1 - (py + 0.5) / H * 2;
    const o = mat4.transformPoint(ivp, [nx, ny, -1]), f = mat4.transformPoint(ivp, [nx, ny, 1]);
    const d = [f[0] - o[0], f[1] - o[1], f[2] - o[2]];

    let best = null, bestT = Infinity;
    for (const n of candidates) {
      if (!n || !n.shown || !n.aabb) continue;
      if (!mat4.invert(this.#inv, n.world)) continue;
      const lo = mat4.transformPoint(this.#inv, o), ld = mat4.transformDir(this.#inv, d);
      let t0 = 0, t1 = 1, hit = true;
      for (let a = 0; a < 3 && hit; a++) {
        const mn = n.aabb.min[a] - n.pickPad, mx = n.aabb.max[a] + n.pickPad;
        if (Math.abs(ld[a]) < 1e-9) { hit = lo[a] >= mn && lo[a] <= mx; continue; }
        let ta = (mn - lo[a]) / ld[a], tb = (mx - lo[a]) / ld[a];
        if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta);
        t1 = Math.min(t1, tb);
        hit = t0 <= t1;
      }
      if (hit && t0 < bestT) { bestT = t0; best = n; }
    }
    return best;
  }

  // ── Private ──────────────────────────────────────────────────────────────

  #camMatrices(cam) {
    mat4.fromTRS(this.#view, cam.pos, cam.rot, ONE3);
    mat4.invert(this.#view, this.#view);
    mat4.perspective(this.#proj, cam.yfov, W / H, cam.near, cam.far);
    mat4.multiply(this.viewProj, this.#proj, this.#view);
  }

  /** @returns {Node3D} */
  #node(name, geom, parent, t, r, s) {
    let aabb = null;
    if (geom && geom.pos.length) {
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < geom.pos.length; i++) {
        const a = i % 3, v = geom.pos[i];
        if (v < min[a]) min[a] = v;
        if (v > max[a]) max[a] = v;
      }
      aabb = { min, max };
    }
    const n = {
      name, geom, parent, t: [...t], r: [...r], s: [...s],
      visible: true, shown: true, world: mat4.create(), aabb, mesh: null, dyn: false, own: false,
      tint: [1, 1, 1, 1], glow: [0, 0, 0], override: null, pickPad: 0, camera: null, sheen: geom?.sheen ?? null,
    };
    this.#byName.set(name, n);
    this.#order.push(n);
    return n;
  }

  #upload(g) {
    const gl = this.#gl, n = g.pos.length / 3;
    const data = new Float32Array(n * FLOATS);
    for (let i = 0; i < n; i++) {
      data.set(g.pos.subarray(i * 3, i * 3 + 3), i * FLOATS);
      data.set(g.nrm.subarray(i * 3, i * 3 + 3), i * FLOATS + 3);
      data.set(g.col.subarray(i * 3, i * 3 + 3), i * FLOATS + 6);
      data.set(g.emit.subarray(i * 3, i * 3 + 3), i * FLOATS + 9);
    }
    const vao = gl.createVertexArray(), vbo = gl.createBuffer(), ibo = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    for (let a = 0; a < 4; a++) {
      gl.enableVertexAttribArray(a);
      gl.vertexAttribPointer(a, 3, gl.FLOAT, false, FLOATS * 4, a * 12);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, g.idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, count: g.idx.length, buffers: [vbo, ibo] };
  }
}

const IDENTITY4 = mat4.create();
const IDENTITY3 = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
const ONE3      = [1, 1, 1];
