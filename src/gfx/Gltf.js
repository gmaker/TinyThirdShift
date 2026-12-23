/**
 * Minimal GLB reader for the scenes exported by art/build_*.py.
 * Supports exactly what those scripts emit: flat-colour materials (base colour + emission),
 * POSITION/NORMAL primitives with 16/32-bit indices, node hierarchy with TRS,
 * perspective cameras and KHR_lights_punctual.
 *
 * @typedef {{ pos: Float32Array, nrm: Float32Array, col: Float32Array, emit: Float32Array, idx: Uint32Array }} Geom
 * @typedef {{ name: string, t: number[], r: number[], s: number[], children: number[],
 *             geom: Geom|null, camera: object|null, light: object|null }} NodeDef
 */

const TYPED = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5121: Uint8Array };
const COMPS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

/**
 * @param {string} url
 * @returns {Promise<{ nodes: NodeDef[], roots: number[], materials: Record<string, {color: number[], emit: number[]}> }>}
 */
export async function loadGlb(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const buf = await res.arrayBuffer();
  const dv  = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error(`${url}: not a GLB file`);

  let off = 12;
  const jsonLen = dv.getUint32(off, true);
  const json    = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, jsonLen)));
  off += 8 + jsonLen;
  const binLen = dv.getUint32(off, true);
  const bin    = buf.slice(off + 8, off + 8 + binLen);

  const accessor = i => {
    const acc = json.accessors[i];
    const bv  = json.bufferViews[acc.bufferView];
    const n   = acc.count * COMPS[acc.type];
    return new TYPED[acc.componentType](bin, (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0), n);
  };

  const mats = (json.materials ?? []).map(m => {
    const c  = m.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1];
    const es = m.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1;
    const ef = m.emissiveFactor ?? [0, 0, 0];
    return { name: m.name, color: [c[0], c[1], c[2]], emit: [ef[0] * es, ef[1] * es, ef[2] * es] };
  });
  const materials = Object.fromEntries(mats.map(m => [m.name, m]));
  const WHITE = { color: [1, 1, 1], emit: [0, 0, 0] };

  /** Merge all primitives of a mesh into one geometry with per-vertex colour. */
  const buildGeom = mesh => {
    const parts = mesh.primitives.map(p => {
      const pos = accessor(p.attributes.POSITION);
      const nrm = accessor(p.attributes.NORMAL);
      const idx = p.indices !== undefined ? accessor(p.indices) : Uint32Array.from({ length: pos.length / 3 }, (_, i) => i);
      return { pos, nrm, idx, mat: mats[p.material] ?? WHITE };
    });
    const nv = parts.reduce((a, p) => a + p.pos.length / 3, 0);
    const ni = parts.reduce((a, p) => a + p.idx.length, 0);
    const g  = { pos: new Float32Array(nv * 3), nrm: new Float32Array(nv * 3), col: new Float32Array(nv * 3),
                 emit: new Float32Array(nv * 3), idx: new Uint32Array(ni) };
    let v0 = 0, i0 = 0;
    for (const p of parts) {
      g.pos.set(p.pos, v0 * 3);
      g.nrm.set(p.nrm, v0 * 3);
      const n = p.pos.length / 3;
      for (let i = 0; i < n; i++) {
        g.col.set(p.mat.color, (v0 + i) * 3);
        g.emit.set(p.mat.emit, (v0 + i) * 3);
      }
      for (let i = 0; i < p.idx.length; i++) g.idx[i0 + i] = p.idx[i] + v0;
      v0 += n;
      i0 += p.idx.length;
    }
    return g;
  };

  const geoms  = (json.meshes ?? []).map(buildGeom);
  const lights = json.extensions?.KHR_lights_punctual?.lights ?? [];

  const nodes = json.nodes.map(n => ({
    name: n.name ?? '',
    t: n.translation ?? [0, 0, 0],
    r: n.rotation ?? [0, 0, 0, 1],
    s: n.scale ?? [1, 1, 1],
    children: n.children ?? [],
    geom: n.mesh !== undefined ? geoms[n.mesh] : null,
    camera: n.camera !== undefined ? json.cameras[n.camera].perspective : null,
    light: n.extensions?.KHR_lights_punctual ? lights[n.extensions.KHR_lights_punctual.light] : null,
  }));

  return { nodes, roots: json.scenes[json.scene ?? 0].nodes, materials };
}
