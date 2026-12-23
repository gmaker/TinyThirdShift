// Checks that need no browser: run with `node tools/check.mjs` from the game folder.
//  1. every text key used in the code exists in both dictionaries, and the dictionaries match
//  2. every scene object the code asks for by name exists in art/room.glb
//  3. the supply cabinet: goods stand upright facing the camera; the fanned deck faces you and fits the frame
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { mat4, quat } from '../src/math/m4.js';
import { ru } from '../src/i18n/ru.js';
import { en } from '../src/i18n/en.js';
import { MODS, PERKS, TYPES } from '../src/game/Rules.js';

let failed = 0;
const ok = (cond, what) => { if (!cond) { failed++; console.log('FAIL', what); } };
const files = dir => readdirSync(dir).flatMap(f => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
const sources = files('src').filter(f => f.endsWith('.js') && !f.includes('i18n'));
const code = Object.fromEntries(sources.map(f => [f, readFileSync(f, 'utf8')]));

// 1 ── texts
const keys = new Set();
for (const text of Object.values(code)) for (const m of text.matchAll(/\bt\('([a-zA-Z.]+)'/g)) keys.add(m[1]);
for (const id of Object.keys(TYPES)) { keys.add('type.' + id); keys.add('text.' + id); }
for (const m of MODS)  { keys.add('mod.' + m.id); keys.add(`mod.${m.id}.desc`); }
for (const p of PERKS) { keys.add('perk.' + p.id); keys.add(`perk.${p.id}.desc`); }
for (const k of keys) if (!k.endsWith('.')) { ok(k in ru, `ru has no "${k}"`); ok(k in en, `en has no "${k}"`); }
for (const k of Object.keys(ru)) ok(k in en, `en lacks "${k}"`);
for (const k of Object.keys(en)) ok(k in ru, `ru lacks "${k}"`);
for (const [name, d] of [['ru', ru], ['en', en]]) for (const k in d) ok(d[k].length <= 53, `${name} "${k}" is ${d[k].length} chars`);
console.log(`texts: ${keys.size} keys used, ${Object.keys(ru).length} in each dictionary`);

// 2 ── scene objects
const glb = readFileSync('art/room.glb'), jsonLen = glb.readUInt32LE(12);
const gltf = JSON.parse(glb.subarray(20, 20 + jsonLen).toString('utf8'));
const nodes = new Map(gltf.nodes.map(n => [n.name, n]));
const room = code[join('src', 'scenes', 'RoomScene.js')];
const asked = new Set();
for (const m of room.matchAll(/(?:node|pose|camera)\('([A-Za-z0-9_]+)'\)/g)) asked.add(m[1]);
for (const side of 'LR') for (const part of ['eye_', 'brow_', 'pupil_']) asked.add(part + side);
for (const side of 'LR') asked.add(`eye_${side}_well`);
for (let i = 0; i < 5; i++) asked.add(`hand_card_${i}`);
for (let k = 0; k < 6; k++) { asked.add(`toggle_nut_${k}`); asked.add(`toggle_lamp_${k}`); }
for (let k = 0; k < 4; k++) asked.add(`shelf_slot_${k}`);
for (const p of ['tablo_norm', 'tablo_out', 'tablo_dnorm', 'tablo_dout']) for (let i = 0; i < 3; i++) for (const s of 'abcdefg') asked.add(`${p}_${i}_${s}`);
for (const name of asked) ok(nodes.has(name), `room.glb has no object "${name}"`);
const lights = new Set(gltf.nodes.filter(n => n.extensions?.KHR_lights_punctual).map(n => n.name));
for (const m of room.matchAll(/light\('([A-Za-z0-9_]+)'\)/g)) ok(lights.has(m[1]), `room.glb has no light "${m[1]}"`);
const mats = new Set(gltf.materials.map(m => m.name));
for (const m of room.matchAll(/\bm(?:aterials)?\.([a-z_]+)\b/g)) if (/^(lamp_|seg_|suit_|chrome|metal|paper|card|ink)/.test(m[1])) ok(mats.has(m[1]), `room.glb has no material "${m[1]}"`);
console.log(`scene: ${asked.size} objects, ${lights.size} lights, ${mats.size} materials looked up`);

// 3 ── the supply cabinet
const pose = name => ({ t: nodes.get(name).translation ?? [0, 0, 0], r: nodes.get(name).rotation ?? [0, 0, 0, 1] });
const cam = pose('Cam_shop'), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const fwd = quat.rotate(cam.r, [0, 0, -1]), right = quat.rotate(cam.r, [1, 0, 0]), up = quat.rotate(cam.r, [0, 1, 0]);
const yfov = gltf.cameras[nodes.get('Cam_shop').camera].perspective.yfov, tanV = Math.tan(yfov / 2), tanH = tanV * 4 / 3;
const onScreen = p => {
  const d = p.map((v, a) => v - cam.t[a]), z = dot(d, fwd);
  return { x: dot(d, right) / (z * tanH), y: dot(d, up) / (z * tanV), z };
};
for (let k = 0; k < 4; k++) {
  const s = pose(`shelf_slot_${k}`), e = onScreen(s.t);
  ok(dot(quat.rotate(s.r, [0, 0, -1]), [0, 1, 0]) > 0.95, `cell ${k}: goods do not stand upright`);
  ok(dot(quat.rotate(s.r, [0, 1, 0]), fwd) < -0.9, `cell ${k}: goods do not face the camera`);
  ok(dot(quat.rotate(s.r, [1, 0, 0]), right) > 0.95, `cell ${k}: goods are mirrored`);
  ok(Math.abs(e.x) < 0.85 && Math.abs(e.y) < 0.85, `cell ${k} is off screen (${e.x.toFixed(2)}, ${e.y.toFixed(2)})`);
  console.log(`cell ${k}: screen ${(e.x * 160 + 160).toFixed(0)}, ${(120 - e.y * 120).toFixed(0)} px`);
}
for (const name of ['hatch_bell', 'hatch_reroll']) {
  const e = onScreen(pose(name).t);
  ok(Math.abs(e.x) < 0.95 && Math.abs(e.y) < 0.95, `${name} is off screen`);
  console.log(`${name}: screen ${(e.x * 160 + 160).toFixed(0)}, ${(120 - e.y * 120).toFixed(0)} px`);
}
const facing = quat.multiply(cam.r, quat.fromAxisAngle([1, 0, 0], Math.PI / 2));
ok(dot(quat.rotate(facing, [0, 1, 0]), fwd) < -0.99, 'fanned cards do not face you');
ok(dot(quat.rotate(facing, [0, 0, -1]), up) > 0.99, 'fanned cards are not upright');
ok(dot(quat.rotate(facing, [1, 0, 0]), right) > 0.99, 'fanned cards are mirrored');
const DIST = Number(room.match(/PILE_DIST = ([\d.]+)/)[1]), WIDTH = Number(room.match(/PILE_WIDTH = ([\d.]+)/)[1]);
for (const n of [9, 16, 18, 24, 28, 32]) {
  const cols = n <= 18 ? 6 : n <= 28 ? 7 : 8, rows = Math.ceil(n / cols);
  const stepX = WIDTH / cols, scale = stepX * 0.92 / 0.187, stepY = 0.10 * scale * 1.14;
  const halfW = WIDTH / 2, top = (rows - 1) / 2 * stepY + 0.035 + 0.05 * scale, bottom = -(rows - 1) / 2 * stepY + 0.035 - 0.05 * scale;
  const px = v => v / (DIST * tanV) * 120;
  ok(halfW / (DIST * tanH) < 0.98, `fan of ${n} is wider than the frame`);
  ok(px(top) < 120 - 24 && px(bottom) > -(120 - 38), `fan of ${n} runs into the title or the buttons (${px(top).toFixed(0)} up, ${px(bottom).toFixed(0)} down)`);
  console.log(`fan of ${n}: ${cols}x${rows}, card ${(0.187 * scale / (DIST * tanH) * 160).toFixed(0)} px wide, from ${(120 - px(top)).toFixed(0)} to ${(120 - px(bottom)).toFixed(0)} px`);
}

// 4 ── the labels over the two boards: on screen, side by side, in both languages
{
  const parentOf = new Map();
  gltf.nodes.forEach((n, i) => (n.children ?? []).forEach(c => parentOf.set(c, i)));
  const world = name => {
    let i = gltf.nodes.findIndex(n => n.name === name), m = mat4.create();
    for (; i !== undefined; i = parentOf.get(i)) {
      const n = gltf.nodes[i], local = mat4.fromTRS(mat4.create(), n.translation ?? [0, 0, 0], n.rotation ?? [0, 0, 0, 1], n.scale ?? [1, 1, 1]);
      m = mat4.multiply(mat4.create(), local, m);
    }
    return [m[12], m[13], m[14]];
  };
  const desk = pose('Cam_console'), f = quat.rotate(desk.r, [0, 0, -1]), r = quat.rotate(desk.r, [1, 0, 0]), u = quat.rotate(desk.r, [0, 1, 0]);
  const tv = Math.tan(gltf.cameras[nodes.get('Cam_console').camera].perspective.yfov / 2), th = tv * 4 / 3;
  const px = name => {
    const p = world(name), d = [p[0] - desk.t[0], p[1] + 0.06 - desk.t[1], p[2] - desk.t[2]], z = dot(d, f);
    return [160 + dot(d, r) / (z * th) * 160, 120 - dot(d, u) / (z * tv) * 120 - 8];
  };
  const foe = px('tablo_norm_window'), you = px('tablo_out_window');
  for (const [lang, dict] of [['ru', ru], ['en', en]]) {
    const wf = dict['label.foe'].length * 6 + 5, wy = dict['label.you'].length * 6 + 5;
    ok(you[0] - foe[0] >= (wf + wy) / 2 + 1, `${lang}: board labels overlap`);
    ok(foe[0] - wf / 2 > 0 && you[0] + wy / 2 < 320 && foe[1] > 12 && you[1] > 12, `${lang}: board labels are off screen`);
  }
  console.log(`board labels: "${ru['label.foe']}" at ${foe.map(v => v.toFixed(0))} px, "${ru['label.you']}" at ${you.map(v => v.toFixed(0))} px`);
}

console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nall checks passed');
process.exit(failed ? 1 : 0);
