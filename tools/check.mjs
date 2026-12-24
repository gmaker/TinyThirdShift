// Checks that need no browser: run with `node tools/check.mjs` from the game folder.
//  1. every text key used in the code exists in both dictionaries, and the dictionaries match
//  2. every scene object the code asks for by name exists in art/room.glb
//  3. the supply cabinet: goods stand upright facing the camera; the fanned deck faces you and fits the frame
//  4. the cards: every kind has a face, a colour and a place in the write-off layout; the kinds that work together add up
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { quat } from '../src/math/m4.js';
import { ru } from '../src/i18n/ru.js';
import { en } from '../src/i18n/en.js';
import { MODS, PERKS, TYPES, reading, tally, shopOffers, starterDeck } from '../src/game/Rules.js';
import { ICON, cardGeom } from '../src/game/CardMesh.js';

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
for (const side of 'LR') asked.add(`score_foe_eye_${side}`);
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

// 4 ── the cards
{
  const kinds = Object.keys(TYPES);
  const mats = { card: { color: [1, 1, 1] }, ink: { color: [0, 0, 0] } };
  for (const s of 'rgby') mats['suit_' + s] = { color: [0.5, 0.5, 0.5] };
  const order = room.match(/PILE_ORDER = \[([^\]]+)\]/)[1].split(',').map(s => s.trim().replace(/'/g, ''));
  for (const k of kinds) {
    ok(ICON[k]?.length === 7 && ICON[k].every(row => row.length === 7), `card "${k}" has no 7x7 picture`);
    ok(order.includes(k), `card "${k}" has no place in the write-off layout`);
    try { cardGeom({ t: k, v: 7 }, mats); cardGeom({ t: k, v: 12, hidden: true }, mats, 1.5); } catch (e) { ok(false, `card "${k}" cannot be drawn: ${e.message}`); }
  }
  for (const a of kinds) for (const b of kinds) {
    if (a < b) ok(ICON[a].join() !== ICON[b].join(), `cards "${a}" and "${b}" share a picture`);
  }
  const c = (t, v) => ({ t, v }), same = (got, want, what) => ok(JSON.stringify(got) === JSON.stringify(want), `${what}: got ${JSON.stringify(got)}`);
  same(reading([c('atk', 5), c('copy', 4)]).worth, [5, 4], 'carbon paper after a strike of 5 is a strike of 4');
  same(reading([c('atk', 3), c('copy', 8)]).worth, [3, 3], 'carbon paper repeats no more than the card before it');
  same(reading([c('copy', 6), c('atk', 5)]).worth, [0, 5], 'carbon paper played first is worth nothing');
  same(reading([c('amp', 1), c('copy', 9)]).power, 2, 'carbon paper cannot overclock harder than the card it repeats');
  same(tally([c('def', 5), c('ram', 2)]).atk, 7, 'a ram strikes for its number plus the shield');
  same(tally([c('ram', 2), c('def', 5), c('copy', 6)], ['ground']).atk, 13, 'a ram counts every shield of the turn, whatever the order');
  same(tally([c('amp', 2), c('atk', 3)], [], 1), { ...tally([]), atk: 6, power: 3 }, 'overclock adds to strikes after it and stays');
  same(tally([c('gear', 3), c('amp', 2), c('atk', 3)]).power, 2, 'a boost does not make an overclock bigger');
  same(tally([c('atk', 3), c('copy', 5), c('copy', 2)], ['combo']).extra, 5, 'carbon papers keep a streak of one kind going');
  const seen = new Set(starterDeck({}).map(x => x.t));
  for (let k = 0; k < 400; k++) for (const o of shopOffers([], { counter: 1, drain: 1 })) if (o.kind === 'card') seen.add(o.card.t);
  for (const k of kinds) ok(seen.has(k), `card "${k}" never turns up in a deck or on the shelf`);
  console.log(`cards: ${kinds.length} kinds - ${kinds.join(', ')}`);
}

console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nall checks passed');
process.exit(failed ? 1 : 0);
