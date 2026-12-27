// Checks that need no browser: run with `node tools/check.mjs` from the game folder.
//  1. every text key used in the code exists in both dictionaries, and the dictionaries match; a line fits the screen,
//     a tag's text fits its tag, the order fits its sheet
//  2. every scene object the code asks for by name exists in art/room.glb; the corridor (art/hall.glb) has its
//     doors, signs, lamps and cameras; every program has a room of its own look and no two doors are painted alike
//  3. the supply cabinet: goods stand upright facing the camera; the fanned deck faces you and fits the frame
//  4. the cards: every kind has a face, a colour and a place in the write-off layout; the kinds that work together add up;
//     a quarter starts with plain cards only, the other kinds come in shift by shift, rare ones stay rare;
//     only the first shift is a walk, the ones that wear you down come later; between two shifts there are
//     three doors, never a program already met, and a program passed by is stronger when it turns up again
//  5. the table as the player sees it: the hand is in the frame and every card of it can be told apart,
//     the places for cards, the machine's tray and the instruments are on screen and the hand covers none of them
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { quat, mat4 } from '../src/math/m4.js';
import { ru } from '../src/i18n/ru.js';
import { en } from '../src/i18n/en.js';
import { t, setLang } from '../src/i18n/I18n.js';
import {
  MODS, PERKS, TYPES, SHIFTS, PRIZES, RARE_LIMIT, OVERLOAD_BACKFIRE, reading, tally, foeTally, jammed, resolve, effective, printed,
  shopOffers, prizeCards, kindsOpen, isRare, rareCount, starterDeck, weakest, makeEnemies, maxHp, doorChoices, programOf, mirrored, DOORS,
} from '../src/game/Rules.js';
import { LOOKS, lookOf } from '../src/game/Looks.js';
import { ICON, cardGeom, handPose, gridLayout, CARD_W, CARD_H, HAND } from '../src/game/CardMesh.js';
import { Tip, tipOf, wrap, WRAP, slipWrap } from '../src/gfx/Tip.js';
import { perkSlip, PERK_SLIP } from '../src/scenes/YardScene.js';
import { PRIZE_SLIP } from '../src/scenes/RoomScene.js';
import { FontRu } from '../src/gfx/FontRu.js';
import { W as SCREEN_W } from '../src/gfx/Renderer.js';

let failed = 0;
const ok = (cond, what) => { if (!cond) { failed++; console.log('FAIL', what); } };
const files = dir => readdirSync(dir).flatMap(f => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
const sources = files('src').filter(f => f.endsWith('.js') && !f.includes('i18n'));
const code = Object.fromEntries(sources.map(f => [f, readFileSync(f, 'utf8')]));

// 1 ── texts
const keys = new Set();
for (const text of Object.values(code)) for (const m of text.matchAll(/\bt\('([a-zA-Z.]+)'/g)) keys.add(m[1]);
for (const text of Object.values(code)) for (const m of text.matchAll(/'(prop\.[a-z]+)'/g)) keys.add(m[1]);
for (const id of Object.keys(TYPES)) { keys.add('type.' + id); keys.add('text.' + id); }
for (const m of MODS)  { keys.add('mod.' + m.id); keys.add(`mod.${m.id}.desc`); }
for (const p of PERKS) { keys.add('perk.' + p.id); keys.add(`perk.${p.id}.desc`); }
for (const k of keys) if (!k.endsWith('.')) { ok(k in ru, `ru has no "${k}"`); ok(k in en, `en has no "${k}"`); }
for (const k of Object.keys(ru)) ok(k in en, `en lacks "${k}"`);
for (const k of Object.keys(en)) ok(k in ru, `ru lacks "${k}"`);
// A line drawn across the screen holds 53 characters. What goes on a tag is wrapped there instead: no word
// of it may be longer than a tag's line, it takes three lines at most, and the tag is narrower than the screen.
const ON_TAG = /^(hint|prop|calc|text|foot|do|tip)\.|^mod\.[a-z0-9]+\.desc$/, ORDER_LINE = 42;
const ON_SLIP = /^perk\.[a-z]+\.desc$|^perks\.(about|now|nowMax)$/;          // the slip in the personnel office: tested with the perks below
const tagFits = (name, k, line) => {
  const tip = tipOf(line.replace(/\{\d\}/g, '12')), lines = wrap(tip.text ?? '');
  ok(lines.every(l => l.length <= WRAP), `${name} "${k}": a word too long for a tag (${lines})`);
  ok(lines.length <= 3, `${name} "${k}" takes ${lines.length} lines of a tag`);
  ok(Tip.measure(tip).w <= SCREEN_W - 6, `${name} "${k}": the tag is wider than the screen`);
};
for (const [name, d] of [['ru', ru], ['en', en]]) for (const k in d) {
  if (k === 'order.text') { for (const l of d[k].split('|')) ok(l.length <= ORDER_LINE, `${name} order: "${l}" is ${l.length} chars`); continue; }
  if (ON_TAG.test(k)) { tagFits(name, k, d[k]); continue; }
  if (ON_SLIP.test(k)) continue;
  ok(d[k].length <= 53, `${name} "${k}" is ${d[k].length} chars`);
}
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
for (let k = 0; k < 4; k++) { asked.add(`play_slot_${k}`); asked.add(`play_mark_${k}`); }
for (let k = 0; k < 8; k++) asked.add(`route_lamp_${k}`);
for (const m of room.matchAll(/\['([A-Za-z_]+)', [\d.]+, 'prop\./g)) asked.add(m[1]);
for (const m of room.matchAll(/nodesWith\('([a-z_]+)'\)/g)) ok(gltf.nodes.some(n => n.name.startsWith(m[1])), `room.glb has nothing called "${m[1]}…"`);
for (let k = 0; k < 6; k++) { asked.add(`toggle_nut_${k}`); asked.add(`toggle_lamp_${k}`); }
for (let k = 0; k < 4; k++) asked.add(`shelf_slot_${k}`);
for (const side of 'LR') asked.add(`score_foe_eye_${side}`);
for (const p of ['tablo_norm', 'tablo_out', 'tablo_dnorm', 'tablo_dout']) for (let i = 0; i < 3; i++) for (const s of 'abcdefg') asked.add(`${p}_${i}_${s}`);
for (const name of asked) ok(nodes.has(name), `room.glb has no object "${name}"`);
const lights = new Set(gltf.nodes.filter(n => n.extensions?.KHR_lights_punctual).map(n => n.name));
for (const m of room.matchAll(/light\('([A-Za-z0-9_]+)'\)/g)) ok(lights.has(m[1]), `room.glb has no light "${m[1]}"`);
const mats = new Set(gltf.materials.map(m => m.name));
{ // the forecourt: what the menu asks of art/yard.glb, and that it is an institute and not a housing estate
  const file = readFileSync('art/yard.glb'), yard = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString('utf8'));
  const has = new Map(yard.nodes.map(n => [n.name, n])), menu = code[join('src', 'scenes', 'YardScene.js')];
  for (const m of menu.matchAll(/(?:node|pose|camera)\('([A-Za-z0-9_]+)'\)/g)) ok(has.has(m[1]), `yard.glb has no object "${m[1]}"`);
  for (let i = 0; i < 3; i++) ok(has.has(`roof_letter_${i}`), `yard.glb has no roof letter ${i}`);
  ok(yard.materials.some(m => m.name === 'neon'), 'yard.glb has no material "neon" for the letter that catches');
  for (const part of ['swing', 'balc', 'rack_', 'intercom', 'wing_', 'house_'])
    ok(!yard.nodes.some(n => n.name.startsWith(part)), `yard.glb still has "${part}…": that is a housing estate`);
  for (const part of ['nii_facade', 'porch', 'canopy', 'spruce_', 'tower'])
    ok(yard.nodes.some(n => n.name.startsWith(part)), `yard.glb has no "${part}…": the institute lost a part`);
  const at = name => has.get(name)?.translation ?? [0, 0, 0];
  const foot = at('walk_foot'), top = at('walk_top'), door = at('walk_door');
  ok([foot, top, door].every(p => Math.abs(p[0]) < 1e-3), 'the way in is not on the path');
  ok(Math.abs(foot[1]) < 1e-3 && top[1] > 0.5 && top[1] < 1.5 && Math.abs(door[1] - top[1]) < 1e-3, `the porch is ${top[1]} m up`);
  ok(foot[2] > top[2] && top[2] > door[2] + 0.5, 'the steps, their top and the doors are out of order');
  console.log(`forecourt: steps from ${(-foot[2]).toFixed(1)} to ${(-top[2]).toFixed(1)} m, ${top[1].toFixed(2)} m up; the doors at ${(-door[2]).toFixed(1)} m`);
}
for (const m of room.matchAll(/\bm(?:aterials)?\.([a-z_]+)\b/g)) if (/^(lamp_|seg_|suit_|chrome|metal|paper|card|ink)/.test(m[1])) ok(mats.has(m[1]), `room.glb has no material "${m[1]}"`);
console.log(`scene: ${asked.size} objects, ${lights.size} lights, ${mats.size} materials looked up`);

{ // the corridor: what Hall.js asks of art/hall.glb — it builds the names, so they are listed here
  const file = readFileSync('art/hall.glb'), hall = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString('utf8'));
  const has = new Map(hall.nodes.map(n => [n.name, n])), hallMats = new Set(hall.materials.map(m => m.name));
  ok(has.get('Cam_hall')?.camera !== undefined, 'hall.glb has no camera "Cam_hall"');
  for (let k = 0; k < DOORS; k++) {
    for (const name of [`door_${k}`, `door_${k}_leaf`, `door_sign_${k}`, `door_lamp_${k}`]) ok(has.has(name), `hall.glb has no object "${name}"`);
    for (const name of [`L_door_${k}`, `L_inside_${k}`]) ok(has.get(name)?.extensions?.KHR_lights_punctual, `hall.glb has no light "${name}"`);
    ok(has.get(`Cam_door_${k}`)?.camera !== undefined, `hall.glb has no camera "Cam_door_${k}"`);
    ok(hall.nodes[has.get(`door_${k}`)?.children?.find(c => hall.nodes[c].name === `door_${k}_leaf`)] !== undefined, `the leaf of door ${k} does not hang on its hinge`);
  }
  ok(!has.has(`door_${DOORS}`), `hall.glb has more than ${DOORS} doors`);
  for (const m of ['bulb', 'lamp_off', 'door_shut']) ok(hallMats.has(m), `hall.glb has no material "${m}"`);
  ok(hall.nodes.filter(n => n.extensions?.KHR_lights_punctual).length <= 8, 'the corridor has more lights than the shader takes');

  // a room of its own for every program, and a door to it that cannot be taken for another
  const programs = Object.keys(ru).filter(k => k.startsWith('prog.')).map(k => k.slice(5)), far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const rgb = c => Array.isArray(c) && c.length === 3 && c.every(v => v >= 0 && v <= 1.5);
  for (const id of programs) {
    const p = LOOKS[id];
    ok(p && lookOf(id) === p, `the program "${id}" has no look of its own`);
    if (!p) continue;
    ok(['wall', 'baize', 'wood', 'lamp', 'door', 'body'].every(key => rgb(p[key])), `the look of "${id}" lacks a colour`);
    ok(p.eyes?.length === 2 && [3, 5, 7].includes(p.mouth) && p.wide > 0.8 && p.wide < 1.2 && p.spin > 0, `the machine of "${id}" is not one the scene can build`);
    for (const key of p.extra) ok(gltf.nodes.some(n => n.name.startsWith('acc_' + key)), `room.glb has no part "${key}" for the machine of "${id}"`);
    ok(Math.max(...p.baize) <= 0.25, `the cloth of "${id}" is so bright the cards will not stand out on it`);
    for (const other of programs) if (other < id && LOOKS[other]) {
      ok(far(p.door, LOOKS[other].door) > 0.09, `the doors of "${id}" and "${other}" are painted alike`);
      ok(far(p.baize, LOOKS[other].baize) > 0.05, `the cloth of "${id}" and of "${other}" is the same`);
    }
  }
  ok(Object.keys(LOOKS).every(id => programs.includes(id)), 'there is a look for a program that does not exist');
  for (const n of ['wall_back_lo', 'wall_left_lo', 'wall_right_below', 'desk_baize', 'foe_ledge_felt', 'desk_top', 'glamp_shade']) ok(nodes.has(n), `room.glb has no "${n}" to paint`);
  console.log(`corridor: ${DOORS} doors with signs, lamps and cameras; ${programs.length} programs, each with a room and a door of its own`);
}

// 3 ── the supply cabinet
const pose = name => ({ t: nodes.get(name).translation ?? [0, 0, 0], r: nodes.get(name).rotation ?? [0, 0, 0, 1] });
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** A camera of the scene: its pose and how a world point lands on the 320 x 240 screen. */
const view = name => {
  const cam = pose(name), yfov = gltf.cameras[nodes.get(name).camera].perspective.yfov, tanV = Math.tan(yfov / 2), tanH = tanV * 4 / 3;
  const fwd = quat.rotate(cam.r, [0, 0, -1]), right = quat.rotate(cam.r, [1, 0, 0]), up = quat.rotate(cam.r, [0, 1, 0]);
  const onScreen = p => {
    const d = p.map((v, a) => v - cam.t[a]), z = dot(d, fwd);
    return { x: dot(d, right) / (z * tanH), y: dot(d, up) / (z * tanV), z };
  };
  return { cam: { pos: cam.t, rot: cam.r }, fwd, right, up, tanV, tanH, onScreen, px: p => { const e = onScreen(p); return [e.x * 160 + 160, 120 - e.y * 120]; } };
};
const shop = view('Cam_shop');
for (let k = 0; k < 4; k++) {
  const s = pose(`shelf_slot_${k}`), e = shop.onScreen(s.t);
  ok(dot(quat.rotate(s.r, [0, 0, -1]), [0, 1, 0]) > 0.95, `cell ${k}: goods do not stand upright`);
  ok(dot(quat.rotate(s.r, [0, 1, 0]), shop.fwd) < -0.9, `cell ${k}: goods do not face the camera`);
  ok(dot(quat.rotate(s.r, [1, 0, 0]), shop.right) > 0.95, `cell ${k}: goods are mirrored`);
  ok(Math.abs(e.x) < 0.85 && Math.abs(e.y) < 0.85, `cell ${k} is off screen (${e.x.toFixed(2)}, ${e.y.toFixed(2)})`);
  console.log(`cell ${k}: screen ${(e.x * 160 + 160).toFixed(0)}, ${(120 - e.y * 120).toFixed(0)} px`);
}
// the two keys beside the hatch: a picture on each, big enough for a finger, one clear of the other
const wallKeys = ['hatch_reroll', 'hatch_bell'].map(name => {
  const at = pose(name).t, e = shop.onScreen(at), away = dot(at.map((v, i) => v - shop.cam.pos[i]), shop.fwd);
  const wide = Math.max(...nodes.get(name).scale) / (away * shop.tanH) * 160;
  ok(Math.abs(e.x) < 0.95 && Math.abs(e.y) < 0.95, `${name} is off screen`);
  ok(wide >= 20, `${name} is ${wide.toFixed(0)} px wide: too small for a finger`);
  ok(gltf.nodes.filter(n => n.name.startsWith(name + '_icon_')).length >= 5, `${name} has no picture on it`);
  console.log(`${name}: screen ${(e.x * 160 + 160).toFixed(0)}, ${(120 - e.y * 120).toFixed(0)} px, ${wide.toFixed(0)} px wide`);
  return { y: 120 - e.y * 120, x: e.x * 160 + 160, wide };
});
ok(wallKeys[1].y - wallKeys[0].y >= (wallKeys[0].wide + wallKeys[1].wide) / 2 + 4, 'the two keys beside the hatch touch');
ok(wallKeys[0].x + wallKeys[0].wide / 2 + 24 + 6 <= SCREEN_W, 'the price of a swap does not fit beside its key');
const facing = quat.multiply(shop.cam.rot, quat.fromAxisAngle([1, 0, 0], Math.PI / 2));
ok(dot(quat.rotate(facing, [0, 1, 0]), shop.fwd) < -0.99, 'fanned cards do not face you');
ok(dot(quat.rotate(facing, [0, 0, -1]), shop.up) > 0.99, 'fanned cards are not upright');
ok(dot(quat.rotate(facing, [1, 0, 0]), shop.right) > 0.99, 'fanned cards are mirrored');
const DIST = Number(room.match(/PILE_DIST = ([\d.]+)/)[1]), WIDTH = Number(room.match(/PILE_WIDTH = ([\d.]+)/)[1]);
for (const n of [9, 16, 17, 24, 27, 28, 36, 40, 41, 48, 56]) {
  const { cols, rows, stepX, stepY, scale } = gridLayout(n, WIDTH);
  const half = CARD_H / 2 * scale, top = (rows - 1) / 2 * stepY + 0.035 + half, bottom = -(rows - 1) / 2 * stepY + 0.035 - half;
  const px = v => v / (DIST * shop.tanV) * 120;
  ok(stepX >= CARD_W * scale * 1.05, `grid of ${n}: cards touch`);
  ok(WIDTH / 2 / (DIST * shop.tanH) < 0.98, `grid of ${n} is wider than the frame`);
  ok(px(top) < 120 - 24 && px(bottom) > -(120 - 38), `grid of ${n} runs into the title or the buttons (${px(top).toFixed(0)} up, ${px(bottom).toFixed(0)} down)`);
  console.log(`grid of ${n}: ${cols}x${rows}, card ${(CARD_W * scale / (DIST * shop.tanH) * 160).toFixed(0)} px wide, from ${(120 - px(top)).toFixed(0)} to ${(120 - px(bottom)).toFixed(0)} px`);
}

// 4 ── the cards
{
  const kinds = Object.keys(TYPES);
  const mats = { card: { color: [1, 1, 1] }, ink: { color: [0, 0, 0] } };
  for (const s of 'rgby') mats['suit_' + s] = { color: [0.5, 0.5, 0.5] };
  const order = room.match(/PILE_ORDER = \[([^\]]+)\]/)[1].split(',').map(s => s.trim().replace(/'/g, ''));
  for (const k of kinds) {
    ok(ICON[k]?.length === 11 && ICON[k].every(row => row.length === 12 && /^[#+\-owgy.]+$/.test(row)), `card "${k}" has no 12x11 picture`);
    ok(ICON[k].join('').replace(/\./g, '').length >= 40, `the picture of "${k}" is too thin to read`);
    ok(order.includes(k), `card "${k}" has no place in the write-off layout`);
    try {
      const g = cardGeom({ t: k, v: 7 }, mats, { emit: 0.8 });
      cardGeom({ t: k, v: 12 }, mats); cardGeom({ t: k, v: 3, hidden: true }, mats);
      let w = 0, h = 0;
      for (let a = 0; a < g.pos.length; a += 3) { w = Math.max(w, Math.abs(g.pos[a])); h = Math.max(h, Math.abs(g.pos[a + 2])); }
      ok(Math.abs(w * 2 - CARD_W) < 1e-6 && Math.abs(h * 2 - CARD_H) < 1e-6, `card "${k}" is not ${CARD_W} x ${CARD_H}`);
    } catch (e) { ok(false, `card "${k}" cannot be drawn: ${e.message}`); }
  }
  for (const a of kinds) for (const b of kinds) {
    if (a < b) ok(ICON[a].join() !== ICON[b].join(), `cards "${a}" and "${b}" share a picture`);
  }
  const c = (t, v) => ({ t, v }), same = (got, want, what) => ok(JSON.stringify(got) === JSON.stringify(want), `${what}: got ${JSON.stringify(got)}`);
  same(reading([c('atk', 5), c('copy', 0)]).worth, [5, 5], 'carbon paper after a strike of 5 is a strike of 5');
  same(reading([c('def', 3), c('copy', 0)]).kinds, ['def', 'def'], 'carbon paper after a shield is a shield');
  same(reading([c('gear', 2), c('atk', 3), c('copy', 0)]).worth, [2, 5, 3], 'carbon paper repeats the printed number, not the boost on top of it');
  same(reading([c('copy', 0), c('atk', 5)]).worth, [0, 5], 'carbon paper played first is worth nothing');
  same(reading([c('atk', 5), c('copy', 0), c('copy', 0), c('copy', 0)]).worth, [5, 5, 10, 20], 'carbon papers in a row add up: each next sheet is worth twice the one before');
  same(reading([c('atk', 5), c('copy', 0), c('def', 3), c('copy', 0)]).worth, [5, 5, 3, 3], 'carbon papers that are not in a row do not add up');
  same(reading([c('gear', 2), c('copy', 0), c('copy', 0), c('atk', 3)]).worth, [2, 2, 4, 11], 'two carbon papers after a boost boost twice over');
  same(reading([c('copy', 0), c('copy', 0)]).idle, [true, true], 'carbon papers with nothing to copy are worth nothing, however many');
  same(reading([c('amp', 1), c('copy', 0)]).power, 2, 'carbon paper after an overclock overclocks as much again');
  ok(TYPES.copy.blank && kinds.filter(k => TYPES[k].blank).length === 1, 'only carbon paper goes without a number');
  ok(weakest([c('copy', 0), c('atk', 4), c('def', 5)]).t === 'atk', 'a bot would write off carbon paper for having no number');
  same(tally([c('def', 5), c('ram', 2)]).atk, 7, 'a ram strikes for its number plus the shield');
  same(tally([c('ram', 2), c('def', 5), c('copy', 0)], ['ground']).atk, 13, 'a ram counts every shield of the turn, whatever the order');
  same(tally([c('amp', 2), c('atk', 3)], [], 1), { ...tally([]), atk: 6, power: 3 }, 'overclock adds to strikes after it and stays');
  // the mirror module: half of what the shield stopped goes back, rounded down — and nothing without the module
  {
    const strike = n => tally([c('atk', n)]), wall = (n, mods) => tally([c('def', n)], mods);
    same(mirrored(wall(5, ['mirror']), strike(7)), 2, 'a shield of 5 against a strike of 7 sends back half of 5, rounded down');
    same(mirrored(wall(8, ['mirror']), strike(3)), 1, 'a shield of 8 against a strike of 3 sends back half of 3, rounded down');
    same(mirrored(wall(8, ['mirror']), strike(1)), 0, 'half of one point stopped is nothing');
    same(mirrored(wall(8, []), strike(6)), 0, 'without the module nothing goes back');
    same(resolve(wall(6, ['mirror']), strike(6)).dmgFoe, 3, 'what the mirror sends back is damage to the machine');
  }
  same(tally([c('gear', 3), c('amp', 2), c('atk', 3)]).power, 2, 'a boost does not make an overclock bigger');
  same(tally([c('atk', 3), c('copy', 0), c('copy', 0)], ['combo']).extra, 5, 'carbon papers keep a streak of one kind going');

  // the rare kinds
  const rares = kinds.filter(k => TYPES[k].rare), all = { counter: 1, drain: 1 };
  const plain = { trait: null }, turn = (mine, theirs, foe = plain, mods = []) => { const you = tally(mine, mods); return resolve(you, foeTally(theirs, foe, you.jam)); };
  same(turn([c('crowbar', 4), c('atk', 5)], [c('def', 9)], { trait: 'armor' }).dmgFoe, 9, 'a crowbar takes the shield away for the whole turn');
  same(turn([c('atk', 5)], [c('def', 9)]).dmgFoe, 0, 'without a crowbar the shield holds');
  same(turn([c('smoke', 4)], [c('atk', 7), c('pierce', 5)]), { dmgFoe: 0, dmgYou: 0, healFoe: 0, healYou: 4 }, 'a smoke break: nothing hits you, and you rest');
  same(turn([c('overload', 10)], [c('def', 4)]), { dmgFoe: 6, dmgYou: OVERLOAD_BACKFIRE, healFoe: 0, healYou: 0 }, 'an overload hits both sides');
  same(turn([c('overload', 10), c('def', 9)], []).dmgYou, OVERLOAD_BACKFIRE, 'your own shield does not stop an overload');
  same(tally([c('amp', 2), c('echo', 3)], ['boost']).atk, 6, 'an echo is a strike: the overclock and the amplifier count');
  ok(TYPES.echo.returns && kinds.filter(k => TYPES[k].returns).length === 1, 'only an echo goes back on the stack');
  same(tally([c('gear', 2), c('moonlight', 3), c('copy', 0)]).talons, 8, 'a side job pays coupons, and a boost and a carbon paper make it pay more');
  same(tally([c('moonlight', 3)]).atk + tally([c('jam', 3)]).atk, 0, 'a side job and static do no damage');
  const foeCards = [{ t: 'atk', v: 6, plus: 2 }, c('def', 1), c('heal', 3)], weak = jammed(foeCards, 2);
  same(weak.map(x => x.v), [4, 0, 1], 'static takes its number off every card of the machine, never below nothing');
  same(weak.map(printed), foeCards.map(printed), 'static does not change what is printed on the machine\'s cards');
  same(effective(weak).map((v, i) => v - printed(foeCards[i])), [0, -1, -2], 'the loss shows beside each of the machine\'s cards');
  same(turn([c('jam', 2)], [c('atk', 3), c('atk', 3), c('atk', 3)], { trait: 'triple' }).dmgYou, 3, 'static works on all three cards of a triple');
  same(foeTally([c('def', 1)], { trait: 'armor' }, 5).def, 2, 'static leaves the trait\'s own bonus alone');
  ok(jammed(foeCards, 0) === foeCards, 'no static, no change');
  ok(weakest([c('jam', 2), c('atk', 4), c('def', 5)]).t === 'atk', 'a bot would write off a rare card for its small number');

  // what a quarter starts with and how the rest comes in
  const start = starterDeck({});
  ok(start.every(x => !TYPES[x.t].from && !TYPES[x.t].rare), 'the starting deck holds a kind that has to be won');
  ok(['atk', 'def', 'heal', 'gear'].every(k => start.some(x => x.t === k)), 'the starting deck lacks one of the plain kinds');
  ok(start.filter(x => x.t === 'gear').length >= 2, 'the starting deck has no boosts to hit harder with');

  // the quarter as it is lined up: one shift to be won, then three that bite but are short and never wear you
  // down, then the ones that take a deck put together on the way
  {
    const hit = Math.max(...start.flatMap((a, i) => start.map((b, j) => (i === j ? 0 : tally([a, b]).atk))));
    const light = new Set([null, 'hidden', 'cut', 'triple', 'pierce', 'rage', 'grow']), late = {};
    for (let k = 0; k < 400; k++) {
      const foes = makeEnemies(1), traits = foes.map(f => f.trait);
      ok(foes.length === SHIFTS && new Set(foes.map(f => f.id)).size === SHIFTS, `a quarter of ${foes.length} programs, some of them twice`);
      ok(traits[0] === null && traits[SHIFTS - 1] === 'triple', 'the quarter does not run from the plain program to the commission');
      // what a program throws at you in a turn, on average, and at the very worst (a rage adds 2 a card, growth 2)
      const threat = f => (f.lo + f.hi) / 2 * (f.trait === 'triple' ? 3 : 2);
      const worst = f => (f.hi + (f.trait === 'rage' || f.trait === 'grow' ? 2 : 0)) * (f.trait === 'triple' ? 3 : 2);
      foes.slice(0, 4).forEach((f, i) => {
        ok(light.has(f.trait), `shift ${i + 1} is against a program that wears you down (${f.trait})`);
        ok(f.hp <= hit * 2.5, `shift ${i + 1}: a reserve of ${f.hp} is more than three good turns of the starting deck (${hit} a turn)`);
        ok(worst(f) < maxHp([], {}), `shift ${i + 1}: one turn of "${f.id}" can take the whole reserve (${worst(f)})`);
      });
      ok(foes[0].hi * 2 <= maxHp([], {}) / 2, `the first shift: two cards of ${foes[0].hi} take more than half your reserve`);
      ok(threat(foes[1]) >= threat(foes[0]) * 1.3, `the second shift (${threat(foes[1])} a turn) is as easy as the first (${threat(foes[0])})`);
      ok(foes[4].hp > foes[3].hp * 0.9 && foes[4].hi >= foes[3].hi, 'the fifth shift is easier than the fourth');
      for (const tr of traits.slice(4, SHIFTS - 1)) late[tr] = (late[tr] ?? 0) + 1;
    }
    ok(late.armor > 50 && late.regen > 50, `the programs that wear you down hardly ever turn up: ${JSON.stringify(late)}`);

    // the corridor between two shifts: one door before the first shift and the last, three in between —
    // three different programs, none already met; whichever doors are opened, the quarter never runs out of them
    for (let k = 0; k < 2000; k++) {
      const met = [];
      for (let shift = 0; shift < SHIFTS; shift++) {
        const doors = doorChoices(shift, met, 1), ids = doors.map(d => d.id), edge = shift === 0 || shift === SHIFTS - 1;
        ok(doors.length === (edge ? 1 : DOORS) && new Set(ids).size === doors.length, `before shift ${shift + 1} the doors are ${ids}`);
        ok(!ids.some(id => met.includes(id)), `before shift ${shift + 1} a program already met is behind a door (${ids}; met ${met})`);
        ok(doors.every(d => d.hp === programOf(d.id, shift, 1).hp && d.hi === programOf(d.id, shift, 1).hi), `a door of shift ${shift + 1} is not as strong as the shift`);
        met.push(ids[(k + shift) % ids.length]);
      }
      ok(met[0] === 'ledger' && met[SHIFTS - 1] === 'committee', `the quarter runs from "${met[0]}" to "${met[SHIFTS - 1]}"`);
    }
    // a program you pass by may be behind a door again — and it has grown by then
    for (const id of ['inspection', 'layoffs', 'crunch']) {
      const early = programOf(id, 1, 1), late2 = programOf(id, 5, 1);
      ok(late2.hp > early.hp && late2.hi > early.hi, `"${id}" is no stronger on the sixth shift than on the second`);
    }
    ok(programOf('nobody', 3, 1) === null, 'a program that does not exist can be asked for');
    ok(programOf('committee', SHIFTS - 1, 2).hp > programOf('committee', SHIFTS - 1, 1).hp, 'the commission of the second quarter is no stronger');
    // what a door says of itself fits its tag, for every program and every trait
    for (const lang of ['ru', 'en']) {
      setLang(lang);
      for (const id of Object.keys(LOOKS)) {
        const p = programOf(id, SHIFTS - 1, 3), tip = { title: `«${t('prog.' + id)}»`, text: t('trait.' + (p.trait ?? 'plain')) + '\n' + t('door.stats', p.hp, p.lo, p.hi), foot: t('tip.click', t('do.enter')) };
        const size = Tip.measure(tip);
        ok(size.lines.length <= 3 && size.w <= 180 && size.h <= 60, `${lang}: the tag of the door of "${id}" is ${size.w}x${size.h}, ${size.lines.length} lines`);
      }
    }
    setLang('ru');
    console.log(`quarter: best turn of the starting deck ${hit}; reserves ${makeEnemies(1).map(f => f.hp).join(' ')}`);
  }
  const range = k => (TYPES[k].blank ? [0, 0] : ({ gear: [2, 5], pierce: [3, 6], counter: [6, 9], ram: [2, 4], amp: [1, 2], crowbar: [3, 5],
                        smoke: [3, 5], overload: [9, 12], echo: [3, 5], jam: [2, 3], moonlight: [2, 3] })[k] ?? [5, 8]);
  const seen = new Set(start.map(x => x.t)), first = {}, rareAt = {};
  for (let stage = 1; stage < SHIFTS; stage++) {
    const open = new Set(kindsOpen(stage, all));
    ok(kindsOpen(stage, {}).every(k => !TYPES[k].perk && !TYPES[k].rare), `stage ${stage}: a kind is open without its perk`);
    ok(kindsOpen(stage, all).length >= kindsOpen(Math.max(1, stage - 1), all).length, `stage ${stage}: fewer kinds than the stage before`);
    for (let k = 0; k < 600; k++) {
      const three = prizeCards(stage, start, all), got = three.map(x => x.t), rare = three.filter(isRare);
      ok(three.length === PRIZES && new Set(got).size === PRIZES, `stage ${stage}: the prize is not three different kinds (${got})`);
      ok(three.every(x => isRare(x) || open.has(x.t)), `stage ${stage}: a prize of a kind that is not open yet (${got})`);
      ok(three.every(x => x.v >= range(x.t)[0] && x.v <= range(x.t)[1]), `stage ${stage}: a prize with a number out of range (${three.map(x => x.t + x.v)})`);
      ok(rare.length <= 1, `stage ${stage}: ${rare.length} rare cards in one prize`);
      if (rare.length) rareAt[stage] = (rareAt[stage] ?? 0) + 1;
      for (const x of three) { seen.add(x.t); first[x.t] ??= stage; }
      for (const o of shopOffers([], all, stage, start)) {
        if (o.kind !== 'card') continue;
        ok(isRare(o.card) ? stage >= 3 : open.has(o.card.t), `stage ${stage}: the shelf has a kind that is not open yet (${o.card.t})`);
        ok(o.price >= 2 && o.price <= 8, `a ${o.card.t} ${o.card.v} costs ${o.price}`);
        seen.add(o.card.t);
      }
    }
    // a deck that already holds its share of rare cards gets no more
    const full = [...start, ...rares.slice(0, RARE_LIMIT).map(k => c(k, 3))];
    ok(rareCount(full) === RARE_LIMIT, 'the test deck is not full of rare cards');
    for (let k = 0; k < 300; k++) {
      ok(!prizeCards(stage, full, all).some(isRare), `stage ${stage}: a rare prize for a deck that is full of them`);
      ok(!shopOffers([], all, stage, full).some(o => o.kind === 'card' && isRare(o.card)), `stage ${stage}: a rare card on the shelf for a deck that is full of them`);
    }
    // a rare prize is one the deck does not hold yet, while there is such a kind
    const one = [...start, c(rares[0], 3)];
    for (let k = 0; k < 300; k++) ok(!prizeCards(stage, one, all).some(x => x.t === rares[0]), `stage ${stage}: a second ${rares[0]} while other rare kinds are left`);
  }
  for (const k of kinds) ok(seen.has(k), `card "${k}" never turns up in a deck, in a prize or on the shelf`);
  ok(!rareAt[1], 'a rare card after the very first shift');
  for (let stage = 3; stage < SHIFTS; stage++) ok((rareAt[stage] ?? 0) > (rareAt[stage - 1] ?? 0) * 0.8, `rare prizes do not get likelier towards stage ${stage}`);
  const special = kinds.filter(k => TYPES[k].from);
  ok(special.every(k => first[k] === TYPES[k].from), `special kinds do not come in on their shift: ${special.map(k => k + ' ' + first[k])}`);
  ok(new Set(special.map(k => TYPES[k].from)).size >= 4, 'the special kinds come in all at once');
  ok(rares.length >= 6, 'rare kinds are missing');
  console.log(`cards: ${kinds.length} kinds - ${kinds.join(', ')}`);
  console.log(`comes in: ${[...Array(SHIFTS - 1).keys()].map(i => `${i + 1}: ${special.filter(k => TYPES[k].from === i + 1).join(' ') || '-'}`).join('; ')}`);
  console.log(`rare prizes per 100 wins, by shift: ${[...Array(SHIFTS - 1).keys()].map(i => Math.round((rareAt[i + 1] ?? 0) / 6)).join(' ')}`);

  // what a card's tag says fits the tag in both languages, with the biggest number the kind can carry;
  // a line that names a card fits the screen
  for (const lang of ['ru', 'en']) {
    setLang(lang);
    for (const k of kinds) {
      const big = Math.max(range(k)[1], !TYPES[k].from && !TYPES[k].rare || k === 'gear' || k === 'pierce' ? 14 : 0);   // the machine's own cards grow
      const text = t('text.' + k, big, OVERLOAD_BACKFIRE), lines = wrap(text);
      ok(!/\{\d\}/.test(text), `${lang}: "${text}" has a hole in it`);
      ok(lines.length <= 2 && lines.every(l => l.length <= WRAP), `${lang}: the tag of "${k}" does not hold "${text}" (${lines.length} lines)`);
      const name = TYPES[k].blank ? t('type.' + k) : `${t('type.' + k)} 12`;
      for (const line of [t('say.prize'), t('say.prizeOpen', name), t('say.prizeRare', name), t('say.prizeTaken', name),
                          t('shop.toDeck', name), t('shop.scrapped', name, 30)]) {
        ok(line.length <= 53, `${lang}: "${line}" is ${line.length} chars`);
      }
    }
    for (const verb of Object.keys(ru).filter(k => k.startsWith('do.'))) for (const how of ['tip.tap', 'tip.click']) {
      const foot = t(how, t(verb, 8));
      ok(foot.length <= WRAP, `${lang}: "${foot}" is too long for the bottom of a tag`);
    }
    const now = wrap(t('text.copy') + '\n' + t('text.copyNow', `${t('type.overload')} 14`));
    ok(now.length <= 3 && now.every(l => l.length <= WRAP), `${lang}: carbon paper cannot say what it has turned into (${now})`);
    // the slip beside a prize card holds whatever a card has to say, and whether the deck has such cards
    {
      const room = slipWrap(PRIZE_SLIP.w), inner = PRIZE_SLIP.w - 12, body = Math.floor((PRIZE_SLIP.h - 2 - 11 - 4 - 12) / 9);
      for (const k of kinds) for (const foot of [t('foot.have', 12), t('foot.new')]) {
        const tip = { title: t('type.' + k), num: TYPES[k].blank ? '' : 12, text: t('text.' + k, 12, OVERLOAD_BACKFIRE), foot };
        const { lines, num } = Tip.measure(tip, room);
        ok(lines.length <= body && lines.every(l => l.length <= room), `${lang}: the prize slip of "${k}" takes ${lines.length} lines of ${body} (${lines.join(' / ')})`);
        ok(FontRu.measure(tip.title) + 8 + FontRu.measure(num) <= inner && FontRu.measure(foot) <= inner, `${lang}: the prize slip does not hold "${tip.title} ${num}" or "${foot}"`);
      }
      ok(PRIZE_SLIP.x + PRIZE_SLIP.w <= SCREEN_W && PRIZE_SLIP.y + PRIZE_SLIP.h <= 240, 'the prize slip hangs off the screen');
    }
    // the slip in the personnel office holds whatever a perk has to say: at every level, rich or poor, mouse or finger
    const room = slipWrap(PERK_SLIP.w), inner = PERK_SLIP.w - 12, body = Math.floor((PERK_SLIP.h - 2 - 11 - 4 - 12) / 9);
    const slipFits = (tip, what) => {
      const { lines, num } = Tip.measure(tip, room);
      ok(lines.length <= body && lines.every(l => l.length <= room), `${lang}: the slip of ${what} takes ${lines.length} lines of ${body} (${lines.join(' / ')})`);
      ok(FontRu.measure(tip.title) + 8 + FontRu.measure(num) <= inner, `${lang}: the strip of ${what} does not hold "${tip.title}" and "${num}"`);
      ok(FontRu.measure(tip.foot) <= inner, `${lang}: "${tip.foot}" is too long for the bottom of a slip`);
      ok(!/\{\d\}|undefined|NaN/.test([tip.title, num, tip.text, tip.foot].join(' ')), `${lang}: the slip of ${what} has a hole in it: ${tip.text} / ${tip.foot}`);
    };
    for (const p of PERKS) for (let level = 0; level <= p.max; level++) for (const purse of [0, 99]) for (const touch of [false, true]) {
      slipFits(perkSlip(p, { [p.id]: level }, purse, touch), `${p.id} at level ${level}`);
    }
    for (const how of ['perks.hover', 'perks.touch']) slipFits({ title: t('perks.aboutTitle'), text: t('perks.about'), foot: t(how) }, 'the office itself');
    const tough = perkSlip(PERKS.find(p => p.id === 'tough'), { tough: 1 }, 99).text;
    ok(tough.includes(String(maxHp([], { tough: 1 }))) && tough.includes(String(maxHp([], { tough: 2 }))), `${lang}: the slip does not say what the reserve is and what it would be: ${tough}`);
    for (const key of Object.keys(ru).filter(k => k.startsWith('prog.'))) for (const tr of Object.keys(ru).filter(k => k.startsWith('trait.'))) {
      ok(t('status.trait', t(key), t(tr)).length <= 53, `${lang}: «${t(key)}» with "${t(tr)}" does not fit the line`);
    }
  }
  setLang('ru');
}

// 5 ── the table as the player sees it
{
  const table = view('Cam_console'), U = CARD_W / 15;
  const num = name => Number(room.match(new RegExp(name + ' = ([\\d.]+)'))[1]);
  const PLAY = num('PLAY_SCALE'), FOE = num('FOE_SCALE'), FOE_STEP = num('FOE_STEP');
  /** Screen pixel of a point of a card's face (x from its left edge, y down from its top, in card "pixels"). */
  const facePx = (p, x, y) => table.px(mat4.transformPoint(mat4.fromTRS(mat4.create(), p.t, p.r, p.s), [(x - 7.5) * U, 0, (y - 10.5) * U]));
  const box = pts => ({ x0: Math.min(...pts.map(p => p[0])), x1: Math.max(...pts.map(p => p[0])), y0: Math.min(...pts.map(p => p[1])), y1: Math.max(...pts.map(p => p[1])) });
  const cardBox = p => box([[0, 0], [15, 0], [0, 21], [15, 21]].map(([x, y]) => facePx(p, x, y)));
  const inFrame = b => b.x0 >= 0 && b.x1 <= 320 && b.y0 >= 12 && b.y1 <= 240;
  const apart = (a, b) => a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0;

  // the hand: the number and the whole picture of every card are on screen; of a card lying under its
  // neighbour the strip, the number and a third of the picture still show
  let handTop = 240, handBox = null;
  for (let n = 1; n <= 5; n++) for (let i = 0; i < n; i++) {
    const p = handPose(table.cam, i, n), b = box([[0.5, 0.5], [14.5, 0.5], [2, 18.25], [14, 18.25]].map(([x, y]) => facePx(p, x, y)));
    ok(b.x0 >= 0 && b.x1 <= 320 && b.y1 <= 243.5, `hand of ${n}: card ${i} is cut by the frame (${b.x0.toFixed(0)}..${b.x1.toFixed(0)}, down to ${b.y1.toFixed(0)})`);   // a row of the picture at most
    if (i + 1 < n) {
      const next = facePx(handPose(table.cam, i + 1, n), 0, 10)[0], own = facePx(p, 0, 10)[0], unit = (facePx(p, 15, 10)[0] - own) / 15;
      ok((next - own) / unit >= 9, `hand of ${n}: only ${((next - own) / unit).toFixed(1)} of 15 columns of card ${i} show`);
    }
    if (n === 5) { const c = cardBox(p); handTop = Math.min(handTop, c.y0); handBox = handBox ? box([[handBox.x0, handBox.y0], [handBox.x1, handBox.y1], [c.x0, c.y0], [c.x1, c.y1]]) : c; }
  }
  const one = cardBox(handPose(table.cam, 2, 5)), lifted = cardBox(handPose(table.cam, 2, 5, true));
  ok(one.x1 - one.x0 >= 40, `a card in the hand is only ${(one.x1 - one.x0).toFixed(0)} px wide`);
  ok(one.y0 - lifted.y0 >= 8, 'the card under the pointer hardly rises');
  ok(facePx(handPose(table.cam, 2, 5, true), 14, 18.25)[1] <= 240 - 14, 'the hint line covers the picture of the card it is about');
  console.log(`hand of 5: ${handBox.x0.toFixed(0)}..${handBox.x1.toFixed(0)} px, top at ${handTop.toFixed(0)} px, a card ${(one.x1 - one.x0).toFixed(0)} px wide, lifts ${(one.y0 - lifted.y0).toFixed(0)} px`);

  // places for your cards: on screen, clear of each other and of the hand
  const slotPose = [0, 1, 2, 3].map(k => ({ ...pose(`play_slot_${k}`), s: [PLAY, PLAY, PLAY] })), slots = slotPose.map(cardBox);
  slots.forEach((b, k) => {
    ok(inFrame(b), `place ${k + 1} is off screen`);
    ok(b.y1 <= handTop + 2, `the hand covers place ${k + 1} (${b.y1.toFixed(0)} against ${handTop.toFixed(0)} px)`);
    // a card on the table is a trapezium on screen: compare the near corners and the far corners, not the boxes
    if (k) for (const y of [0, 21]) ok(facePx(slotPose[k - 1], 15, y)[0] + 1 < facePx(slotPose[k], 0, y)[0], `places ${k} and ${k + 1} overlap`);
    ok(facePx(slotPose[k], 15, 0)[0] - facePx(slotPose[k], 0, 0)[0] >= 24, `a card in place ${k + 1} is too small to read`);
  });
  console.log(`places: ${slots.map(b => `${b.x0.toFixed(0)}..${b.x1.toFixed(0)}`).join(', ')} px, ${slots[0].y0.toFixed(0)}..${slots[0].y1.toFixed(0)} px down`);

  // the machine's tray: three cards side by side, on screen, above your places
  const tray = pose('foe_slot'), foe = [0, 1, 2].map(i => cardBox({ t: [tray.t[0] + (i - 1) * FOE_STEP, tray.t[1], tray.t[2]], r: tray.r, s: [FOE, FOE, FOE] }));
  foe.forEach((b, i) => {
    ok(inFrame(b), `the machine's card ${i} is off screen`);
    if (i) ok(foe[i - 1].x1 < b.x0, `the machine's cards ${i - 1} and ${i} overlap`);
    ok(b.y1 < slots[0].y0, `the machine's card ${i} runs into your places`);
  });
  ok(dot(quat.rotate(tray.r, [0, 1, 0]), table.fwd) < -0.6, 'cards on the tray do not face you');
  console.log(`tray: cards ${(foe[1].x1 - foe[1].x0).toFixed(0)} px wide, ${foe[1].y0.toFixed(0)}..${foe[1].y1.toFixed(0)} px down`);

  // the reader stands between the two rows; a card over it stands upright
  const reader = pose('reader_card');
  ok(dot(quat.rotate(reader.r, [0, 0, -1]), [0, 1, 0]) > 0.95, 'a card over the reader does not stand upright');
  // everything you press or read is on screen and the hand is not in the way
  const world = name => { let m = mat4.create(), n = nodes.get(name); const up = new Map(); gltf.nodes.forEach(p => (p.children ?? []).forEach(c => up.set(gltf.nodes[c], p)));
    const chain = []; for (let q = n; q; q = up.get(q)) chain.unshift(q);
    for (const q of chain) m = mat4.multiply(mat4.create(), m, mat4.fromTRS(mat4.create(), q.translation ?? [0, 0, 0], q.rotation ?? [0, 0, 0, 1], q.scale ?? [1, 1, 1]));
    return [m[12], m[13], m[14]]; };
  const things = ['btn_start', 'key_7', 'deck', 'talon_tray', 'tablo_norm_window', 'tablo_out_window', 'tablo_dnorm_window', 'tablo_dout_window',
                  'toggle_nut_0', 'toggle_nut_5', 'clipboard', 'reader_bezel', ...[0, 1, 2, 3, 4, 5, 6, 7].map(k => `route_lamp_${k}`)];
  for (const name of things) {
    const [x, y] = table.px(world(name));
    ok(x >= 4 && x <= 316 && y >= 14 && y <= 236, `${name} is off screen (${x.toFixed(0)}, ${y.toFixed(0)})`);
    ok(!(x > handBox.x0 - 2 && x < handBox.x1 + 2 && y > handBox.y0 - 2), `the hand covers ${name} (${x.toFixed(0)}, ${y.toFixed(0)})`);
  }
  const lamps = [0, 1, 2, 3, 4, 5, 6, 7].map(k => table.px(world(`route_lamp_${k}`)));
  lamps.forEach((p, k) => { if (k) ok(Math.hypot(p[0] - lamps[k - 1][0], p[1] - lamps[k - 1][1]) >= 5, `route lamps ${k - 1} and ${k} merge`); });
  console.log(`route: lamps from ${lamps[0].map(v => v.toFixed(0))} to ${lamps[7].map(v => v.toFixed(0))} px; start ${table.px(world('btn_start')).map(v => v.toFixed(0))}, deck ${table.px(world('deck')).map(v => v.toFixed(0))}`);
  ok(HAND.dist > 0.2, 'the hand is inside the near plane');
}

console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nall checks passed');
process.exit(failed ? 1 : 0);
