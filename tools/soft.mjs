// A WebGL that really draws — in software, into a W×H picture. It knows exactly as much of WebGL as
// Scene3D uses and shades the way src/gfx/shaders/scene.frag.glsl does (flat colour, point / spot / sun
// lights, fog, 15-bit colour with an ordered dither), so a frame of the game can be looked at without a
// browser: see tools/shot.mjs. The overlay half (texts, tags, particles) is the same pixel buffer the real
// Renderer keeps, blended over the 3D pass when the picture is written out.
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const MAXL = 8, FLOATS = 12;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/**
 * @param {number} W  @param {number} H  the backbuffer
 * @returns a stand-in for the Renderer: `gl`, the overlay drawing calls, begin3D/end3D, and `png(path, scale)`
 */
export function softScreen(W, H) {
  const color = new Uint8Array(W * H * 3), depth = new Float32Array(W * H);
  const pixels = new Uint8Array(W * H * 4);
  const u = {};                      // uniforms by name
  let vao = null, arrayBuf = null;

  const quant = (v, b) => Math.floor(Math.min(1, Math.max(0, v)) ** (1 / 2.2) * 31 + b) / 31 * 255;

  function draw(count) {
    const data = vao.vbuf.data, idx = vao.index.data;
    const vp = u.u_viewProj, m = u.u_model, nm = u.u_nrmMat;
    const tint = u.u_tint, glow = u.u_glow, ovr = u.u_useOvr > 0.5, oc = u.u_ovrCol, oe = u.u_ovrEmit;
    const amb = u.u_ambient, fog = u.u_fog, eye = u.u_eye, sheen = u.u_sheen ?? [0, 0, 0, 0], gain = u.u_sheenGain ?? 0;
    const lpos = u['u_lpos[0]'], lcol = u['u_lcol[0]'], ldir = u['u_ldir[0]'], lcin = u['u_lcin[0]'], nl = Math.min(MAXL, u.u_lcount);

    const vert = i => {
      const o = i * FLOATS, x = data[o], y = data[o + 1], z = data[o + 2];
      const wx = m[0] * x + m[4] * y + m[8] * z + m[12], wy = m[1] * x + m[5] * y + m[9] * z + m[13], wz = m[2] * x + m[6] * y + m[10] * z + m[14];
      return { wx, wy, wz, sh: x * sheen[0] + y * sheen[1] + z * sheen[2] - sheen[3],
               cx: vp[0] * wx + vp[4] * wy + vp[8] * wz + vp[12], cy: vp[1] * wx + vp[5] * wy + vp[9] * wz + vp[13],
               cz: vp[2] * wx + vp[6] * wy + vp[10] * wz + vp[14], cw: vp[3] * wx + vp[7] * wy + vp[11] * wz + vp[15] };
    };
    const mix = (a, b, k) => ({ wx: a.wx + (b.wx - a.wx) * k, wy: a.wy + (b.wy - a.wy) * k, wz: a.wz + (b.wz - a.wz) * k, sh: a.sh + (b.sh - a.sh) * k,
                                cx: a.cx + (b.cx - a.cx) * k, cy: a.cy + (b.cy - a.cy) * k, cz: a.cz + (b.cz - a.cz) * k, cw: a.cw + (b.cw - a.cw) * k });
    const project = v => { v.iw = 1 / v.cw; v.x = (v.cx * v.iw * 0.5 + 0.5) * W; v.y = (0.5 - v.cy * v.iw * 0.5) * H; v.z = v.cz * v.iw; return v; };

    for (let t = 0; t < count; t += 3) {
      const i0 = idx[t], o = i0 * FLOATS;
      // flat faces: the first vertex speaks for the normal and the material of all three
      let nx = data[o + 3], ny = data[o + 4], nz = data[o + 5];
      const wnx = nm[0] * nx + nm[3] * ny + nm[6] * nz, wny = nm[1] * nx + nm[4] * ny + nm[7] * nz, wnz = nm[2] * nx + nm[5] * ny + nm[8] * nz;
      const nlen = Math.hypot(wnx, wny, wnz) || 1;
      nx = wnx / nlen; ny = wny / nlen; nz = wnz / nlen;
      const al = ovr ? oc : [data[o + 6], data[o + 7], data[o + 8]], em = ovr ? oe : [data[o + 9], data[o + 10], data[o + 11]];
      const ar = al[0] * tint[0], ag = al[1] * tint[1], ab = al[2] * tint[2];
      const er = em[0] * tint[3], eg = em[1] * tint[3], eb = em[2] * tint[3];

      // clip against the near plane, then fan
      let poly = [vert(i0), vert(idx[t + 1]), vert(idx[t + 2])];
      const inside = v => v.cz > -v.cw;
      if (!poly.some(inside)) continue;
      if (!poly.every(inside)) {
        const out = [];
        for (let k = 0; k < poly.length; k++) {
          const a = poly[k], b = poly[(k + 1) % poly.length], ia = inside(a), ib = inside(b);
          if (ia) out.push(a);
          if (ia !== ib) { const da = a.cz + a.cw, db = b.cz + b.cw; out.push(mix(a, b, da / (da - db))); }
        }
        poly = out;
      }
      poly.forEach(project);
      for (let k = 1; k + 1 < poly.length; k++) {
        const a = poly[0], b = poly[k], c = poly[k + 1];
        const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
        if (!area) continue;
        const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x))), x1 = Math.min(W - 1, Math.ceil(Math.max(a.x, b.x, c.x)));
        const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y))), y1 = Math.min(H - 1, Math.ceil(Math.max(a.y, b.y, c.y)));
        for (let py = y0; py <= y1; py++) {
          for (let px = x0; px <= x1; px++) {
            const sx = px + 0.5, sy = py + 0.5;
            const w0 = ((b.x - sx) * (c.y - sy) - (b.y - sy) * (c.x - sx)) / area;
            const w1 = ((c.x - sx) * (a.y - sy) - (c.y - sy) * (a.x - sx)) / area;
            const w2 = 1 - w0 - w1;
            if (w0 < 0 || w1 < 0 || w2 < 0) continue;
            const z = w0 * a.z + w1 * b.z + w2 * c.z, at = py * W + px;
            if (z >= depth[at]) continue;
            depth[at] = z;
            const q0 = w0 * a.iw, q1 = w1 * b.iw, q2 = w2 * c.iw, iw = q0 + q1 + q2;
            const wx = (q0 * a.wx + q1 * b.wx + q2 * c.wx) / iw, wy = (q0 * a.wy + q1 * b.wy + q2 * c.wy) / iw, wz = (q0 * a.wz + q1 * b.wz + q2 * c.wz) / iw;
            let lr = amb[0], lg = amb[1], lb = amb[2];
            for (let i = 0; i < nl; i++) {
              let Lx, Ly, Lz, att = 1;
              const kind = lpos[i * 4 + 3];
              if (kind > 1.5) { Lx = -ldir[i * 4]; Ly = -ldir[i * 4 + 1]; Lz = -ldir[i * 4 + 2]; }
              else {
                const dx = lpos[i * 4] - wx, dy = lpos[i * 4 + 1] - wy, dz = lpos[i * 4 + 2] - wz, d2 = dx * dx + dy * dy + dz * dz, inv = 1 / Math.sqrt(d2);
                Lx = dx * inv; Ly = dy * inv; Lz = dz * inv;
                att = 1 / Math.max(d2, 0.02);
                if (kind > 0.5) {
                  const e0 = ldir[i * 4 + 3], e1 = lcin[i], cos = -(Lx * ldir[i * 4] + Ly * ldir[i * 4 + 1] + Lz * ldir[i * 4 + 2]);
                  const s = Math.min(1, Math.max(0, (cos - e0) / (e1 - e0)));
                  att *= s * s * (3 - 2 * s);
                }
              }
              const k2 = att * Math.max(0, nx * Lx + ny * Ly + nz * Lz);
              lr += lcol[i * 3] * k2; lg += lcol[i * 3 + 1] * k2; lb += lcol[i * 3 + 2] * k2;
            }
            let r = ar * lr + er, g = ag * lg + eg, bl = ab * lb + eb;
            if (gain) {                                  // the gleam of gold foil, as the shader has it
              const sh = (q0 * a.sh + q1 * b.sh + q2 * c.sh) / iw, k = 1 + gain * ((Math.abs(sh) <= 1 ? 1 : 0) + (Math.abs(sh + 2.4) <= 0.45 ? 0.6 : 0));
              r *= k; g *= k; bl *= k;
            }
            r += glow[0]; g += glow[1]; bl += glow[2];
            if (fog[3] > 0) {
              const d = Math.hypot(eye[0] - wx, eye[1] - wy, eye[2] - wz) * fog[3], f = 1 - Math.exp(-d * d);
              r += (fog[0] - r) * f; g += (fog[1] - g) * f; bl += (fog[2] - bl) * f;
            }
            const bay = (BAYER[((H - 1 - py) & 3) * 4 + (px & 3)] + 0.5) / 16;
            color[at * 3] = quant(r, bay); color[at * 3 + 1] = quant(g, bay); color[at * 3 + 2] = quant(bl, bay);
          }
        }
      }
    }
  }

  const real = {
    ARRAY_BUFFER: 1, ELEMENT_ARRAY_BUFFER: 2,
    getShaderParameter: () => true, getProgramParameter: () => true,
    getUniformLocation: (_, name) => name,
    createVertexArray: () => ({ vbuf: null, index: null }),
    bindVertexArray(v) { vao = v; },
    createBuffer: () => ({ data: null }),
    bindBuffer(target, b) { if (target === 1) arrayBuf = b; else if (vao) vao.index = b; },
    bufferData(target, data) { (target === 1 ? arrayBuf : vao.index).data = data; },
    vertexAttribPointer() { vao.vbuf = arrayBuf; },
    uniformMatrix4fv(loc, _, v) { u[loc] = Float32Array.from(v); },
    uniformMatrix3fv(loc, _, v) { u[loc] = Float32Array.from(v); },
    uniform1f(loc, v) { u[loc] = v; }, uniform1i(loc, v) { u[loc] = v; },
    uniform3f(loc, a, b, c) { u[loc] = [a, b, c]; }, uniform4f(loc, a, b, c, d) { u[loc] = [a, b, c, d]; },
    uniform3fv(loc, v) { u[loc] = Array.from(v); }, uniform4fv(loc, v) { u[loc] = Array.from(v); }, uniform1fv(loc, v) { u[loc] = Array.from(v); },
    drawElements(_, count) { if (!out.dry) draw(count); },
  };
  const gl = new Proxy(real, { get: (o, k) => (k in o ? o[k] : typeof k === 'string' && /^[A-Z][A-Z_0-9]*$/.test(k) ? 0 : () => ({})) });

  const out = {
    /** Set to skip the rasteriser: the scene goes through its whole frame (cameras, matrices), nothing is drawn. */
    dry: false,
    gl, pixels, W, H,
    countDraw() {},
    begin3D(r = 0, g = 0, b = 0) {
      for (let i = 0; i < W * H; i++) { color[i * 3] = r * 255; color[i * 3 + 1] = g * 255; color[i * 3 + 2] = b * 255; }
      depth.fill(Infinity);
    },
    end3D() {},
    clear(r = 0, g = 0, b = 0, a = 255) { for (let i = 0; i < W * H; i++) pixels.set([r, g, b, a], i * 4); },
    setPixel(x, y, r, g, b, a = 255) { if (x >= 0 && x < W && y >= 0 && y < H) pixels.set([r, g, b, a], ((y | 0) * W + (x | 0)) * 4); },
    fillRect(x, y, w, h, r, g, b, a = 255) {
      const x0 = Math.max(0, x | 0), y0 = Math.max(0, y | 0), x1 = Math.min(W, (x + w) | 0), y1 = Math.min(H, (y + h) | 0);
      for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) pixels.set([r, g, b, a], (j * W + i) * 4);
    },
    /** The frame as the player would see it: the 3D pass with the overlay blended over it, `scale` times its size. */
    png(path, scale = 2) {
      const w = W * scale, h = H * scale, raw = Buffer.alloc((w * 3 + 1) * h);
      for (let y = 0; y < h; y++) {
        const row = y * (w * 3 + 1);
        for (let x = 0; x < w; x++) {
          const at = ((y / scale) | 0) * W + ((x / scale) | 0), a = pixels[at * 4 + 3] / 255;
          for (let c = 0; c < 3; c++) raw[row + 1 + x * 3 + c] = Math.round(color[at * 3 + c] * (1 - a) + pixels[at * 4 + c] * a);
        }
      }
      writeFileSync(path, png(w, h, raw));
    },
  };
  return out;
}

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  let c = 0xffffffff;
  for (let i = 4; i < 8 + data.length; i++) c = CRC[(c ^ out[i]) & 255] ^ (c >>> 8);
  out.writeUInt32BE((c ^ 0xffffffff) >>> 0, 8 + data.length);
  return out;
}
function png(w, h, raw) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4);
  head[8] = 8; head[9] = 2;          // 8 bits a channel, RGB
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
