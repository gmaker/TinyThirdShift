// Checks that need no browser: run with `node tools/check.mjs` from the game folder.
// The screen stands upright, 240 x 426, and is played with a finger as well as with a mouse.
//  1. every text key used in the code exists in both dictionaries, and the dictionaries match; what is said
//     under the status bar takes two lines of the screen at most, a tag's text fits its tag, the order fits its
//     sheet, a word on a stub fits the stub, the status bar holds the biggest numbers
//  2. every scene object the code asks for by name exists in art/room.glb; the corridor (art/hall.glb) has its
//     doors, signs, lamps and cameras; every program has a room of its own look and no two doors are painted alike
//  3. the supply cabinet: goods stand upright facing the camera; the fanned deck faces you and fits the frame
//  4. the cards: every kind has a face, a colour and a place in the write-off layout; the kinds that work together add up;
//     a quarter starts with plain cards only, the other kinds come in shift by shift, rare ones stay rare;
//     only the first shift is a walk, the ones that wear you down come later; between two shifts there are
//     three doors, never a program already met, and a program passed by is stronger when it turns up again
//  5. the table as the player sees it: the hand is in the frame and every card of it can be told apart,
//     the places for cards, the machine's tray and the instruments are on screen and the hand covers none of them;
//     whatever a finger presses is big enough for one; the slips and the stubs lie on the screen clear of each other
//  6. a finger: a quick touch presses, one kept down or drawn aside only reads
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { quat, mat4 } from '../src/math/m4.js';
import { ru } from '../src/i18n/ru.js';
import { en } from '../src/i18n/en.js';
import { t, setLang } from '../src/i18n/I18n.js';
import {
  MODS, PERKS, TYPES, SHIFTS, PRIZES, RARE_LIMIT, OVERLOAD_BACKFIRE, reading, tally, foeTally, jammed, resolve, effective, printed,
  STAMPS, LINK_BONUS, NAMED_BONUS, TABLE, STAMP_PRICE, stampBonus, stampable, mayPlay, stackOf, served, playsPerTurn,
  isGold, goldCount, GOLD_LIMIT, GOLD_PRICE, ACCEPT_AT, ETERNAL_GROWTH, gildable, gilded, stamped, comesBack, accepted, stillPlayed,
  shopOffers, prizeCards, kindsOpen, isRare, rareCount, starterDeck, weakest, makeEnemies, maxHp, doorChoices, programOf, mirrored, DOORS,
  AWARDS, AWARD_SLOTS, EYE_SHOWN, SEAL_CHOICES, STORE_OFF, SHOCK_CARDS, awardBonus, carried, shockOf, prizeShown, sealChoices, rerollPrice, cardPrice, perkPrice,
  guardLeft, overheated,
} from '../src/game/Rules.js';
import { LOOKS, lookOf } from '../src/game/Looks.js';
import { ICON, cardGeom, handPose, heldPose, gridLayout, CARD_W, CARD_H, HAND } from '../src/game/CardMesh.js';
import { CARD_ART } from '../src/game/CardArt.js';
import { Tip, tipOf, wrap, WRAP, slipWrap } from '../src/gfx/Tip.js';
import { perkSlip, PERK_SLIP, PERK_STUB, ROW_Y, ROW_H, awardSlip, awardState, AWARD_SLIP, AWARD_STUB, AWARD_ROW_Y, AWARD_ROW_H } from '../src/scenes/YardScene.js';
import { PRIZE_SLIP, PRIZE_STUB, PRIZE_HELD, ASK_SLIP, ASK_STUB, DECK_STUB, LINE_MAX, stampTip } from '../src/scenes/RoomScene.js';
import { FontRu } from '../src/gfx/FontRu.js';
import { W as SCREEN_W, H as SCREEN_H } from '../src/gfx/Renderer.js';
import { wasLook, LOOK_HOLD, LOOK_MOVE } from '../src/input/Pointer.js';
import { SCRAP_PRICE } from '../src/game/Rules.js';

/** A finger needs this many pixels of a thing to press it. */
const FINGER = 30;
/** What a key's caption takes across: its word in the heavy face and, if a press costs, the ticket with the price (see Tip.stub). */
const onKey = (word, price) => FontRu.measureHeavy(word) + (price === undefined ? 0 : 6 + FontRu.measureHeavy(String(price)) + 9);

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
for (const a of AWARDS) { keys.add('award.' + a.id); keys.add(`award.${a.id}.desc`); }
for (const s of Object.keys(STAMPS)) { keys.add('stamp.' + s); keys.add(`stamp.${s}.text`); }
for (const k of keys) if (!k.endsWith('.')) { ok(k in ru, `ru has no "${k}"`); ok(k in en, `en has no "${k}"`); }
for (const k of Object.keys(ru)) ok(k in en, `en lacks "${k}"`);
for (const k of Object.keys(en)) ok(k in ru, `ru lacks "${k}"`);
// A line drawn across the upright screen holds LINE_MAX characters; what is said under the status bar is
// broken into lines there, and may take two of them — a third would lie on the machine's face. What goes on
// a tag is wrapped there instead: no word of it may be longer than a tag's line, it takes three lines at most,
// and the tag is narrower than the screen.
const ON_TAG = /^(hint|prop|calc|text|foot|do|tip)\.|^mod\.[a-z0-9]+\.desc$/, ORDER_LINE = 34, SAID = 2;
const saidFits = (name, what, line) => {
  const lines = wrap(line, LINE_MAX);
  ok(lines.length <= SAID && lines.every(l => l.length <= LINE_MAX), `${name} ${what}: "${line}" takes ${lines.length} lines of the screen`);
};
const ON_SLIP = /^perk\.[a-z]+\.desc$|^perks\.(about|now|nowMax)$|^award\.[a-z]+\.desc$|^awards\.about$/;   // the slip in the personnel office: tested with the perks and the awards below
const tagFits = (name, k, line) => {
  const tip = tipOf(line.replace(/\{\d\}/g, '12')), lines = wrap(tip.text ?? '');
  ok(lines.every(l => l.length <= WRAP), `${name} "${k}": a word too long for a tag (${lines})`);
  ok(lines.length <= 3, `${name} "${k}" takes ${lines.length} lines of a tag`);
  ok(Tip.measure(tip).w <= SCREEN_W - 6, `${name} "${k}": the tag is wider than the screen`);
};
for (const [name, d] of [['ru', ru], ['en', en]]) for (const k in d) {
  if (k === 'order.text') {
    for (const how of ['order.touch', 'order.mouse']) for (const l of d[k].replace('{0}', SHIFTS).replace('{1}', 4).replace('{2}', d[how]).split('|')) ok(l.length <= ORDER_LINE, `${name} order: "${l}" is ${l.length} chars`);
    continue;
  }
  if (k.startsWith('sign.')) continue;                                       // a door's plate: tested with the corridor below
  if (ON_TAG.test(k) && k !== 'hint.touch') { tagFits(name, k, d[k]); continue; }
  if (ON_SLIP.test(k)) continue;
  saidFits(name, `"${k}"`, d[k]);
}
// the status bar: where you are on the left, your coupons on the right, with the biggest numbers there can be
for (const lang of ['ru', 'en']) {
  setLang(lang);
  const where = [t('status.quarter', 99), t('status.shift', 8, 8), t('status.hall')].join('  '), purse = t('status.talons', 999);
  ok(3 + FontRu.measure(where) + 8 + FontRu.measure(purse) + 3 <= SCREEN_W, `${lang}: the status bar does not hold "${where}" and "${purse}"`);
}
setLang('ru');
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
  for (const n of ['wall_back_lo', 'wall_left_lo', 'wall_right_below', 'desk_baize', 'foe_ledge_felt', 'desk_top', 'glamp_shade', 'hatch_lamp_shade', 'hatch_lamp_glow']) ok(nodes.has(n), `room.glb has no "${n}" to paint`);
  console.log(`corridor: ${DOORS} doors with signs, lamps and cameras; ${programs.length} programs, each with a room and a door of its own`);
}

// 3 ── the supply cabinet
const pose = name => ({ t: nodes.get(name).translation ?? [0, 0, 0], r: nodes.get(name).rotation ?? [0, 0, 0, 1] });
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Half the screen, in pixels: where a camera looks. */
const CX = SCREEN_W / 2, CY = SCREEN_H / 2;
/**
 * A scene read from a glb, as the checks look at it: where its nodes are, and where they land on the screen.
 * @param {object} doc  the JSON of the glb
 */
const stage = doc => {
  const by = new Map(doc.nodes.map(n => [n.name, n])), above = new Map();
  doc.nodes.forEach(p => (p.children ?? []).forEach(c => above.set(doc.nodes[c], p)));
  /** The world matrix of a node: its own pose under those of everything it hangs on. */
  const worldOf = name => {
    let m = mat4.create();
    const chain = [];
    for (let q = by.get(name); q; q = above.get(q)) chain.unshift(q);
    for (const q of chain) m = mat4.multiply(mat4.create(), m, mat4.fromTRS(mat4.create(), q.translation ?? [0, 0, 0], q.rotation ?? [0, 0, 0, 1], q.scale ?? [1, 1, 1]));
    return m;
  };
  /** A camera of the scene: its pose and how a world point lands on the upright screen. */
  const view = name => {
    const n = by.get(name), cam = { t: n.translation ?? [0, 0, 0], r: n.rotation ?? [0, 0, 0, 1] };
    const tanV = Math.tan(doc.cameras[n.camera].perspective.yfov / 2), tanH = tanV * SCREEN_W / SCREEN_H;
    const fwd = quat.rotate(cam.r, [0, 0, -1]), right = quat.rotate(cam.r, [1, 0, 0]), up = quat.rotate(cam.r, [0, 1, 0]);
    const onScreen = p => {
      const d = p.map((v, a) => v - cam.t[a]), z = dot(d, fwd);
      return { x: dot(d, right) / (z * tanH), y: dot(d, up) / (z * tanV), z };
    };
    return { cam: { pos: cam.t, rot: cam.r }, fwd, right, up, tanV, tanH, onScreen, px: p => { const e = onScreen(p); return [e.x * CX + CX, CY - e.y * CY]; } };
  };
  /** What a node takes up on the screen of camera `v`: the box round the corners of its mesh. */
  const screenBox = (v, name) => {
    const m = worldOf(name), at = doc.accessors[doc.meshes[by.get(name).mesh].primitives[0].attributes.POSITION], pts = [];
    for (const x of [at.min[0], at.max[0]]) for (const y of [at.min[1], at.max[1]]) for (const z of [at.min[2], at.max[2]]) pts.push(v.px(mat4.transformPoint(m, [x, y, z])));
    return { x0: Math.min(...pts.map(p => p[0])), x1: Math.max(...pts.map(p => p[0])), y0: Math.min(...pts.map(p => p[1])), y1: Math.max(...pts.map(p => p[1])) };
  };
  return { by, worldOf, view, screenBox };
};
const { worldOf, view, screenBox } = stage(gltf);
const shop = view('Cam_shop');
for (let k = 0; k < 4; k++) {
  const s = pose(`shelf_slot_${k}`), e = shop.onScreen(s.t);
  ok(dot(quat.rotate(s.r, [0, 0, -1]), [0, 1, 0]) > 0.95, `cell ${k}: goods do not stand upright`);
  ok(dot(quat.rotate(s.r, [0, 1, 0]), shop.fwd) < -0.9, `cell ${k}: goods do not face the camera`);
  ok(dot(quat.rotate(s.r, [1, 0, 0]), shop.right) > 0.95, `cell ${k}: goods are mirrored`);
  ok(Math.abs(e.x) < 0.85 && Math.abs(e.y) < 0.85, `cell ${k} is off screen (${e.x.toFixed(2)}, ${e.y.toFixed(2)})`);
  ok(shop.px(s.t)[1] < ASK_SLIP.y - 30, `cell ${k} is where the slip of the thing picked lies`);
  console.log(`cell ${k}: screen ${shop.px(s.t).map(v => v.toFixed(0)).join(', ')} px`);
}
// the two keys under the counter: a picture on each, big enough for a finger, one clear of the other, and both
// above the slip that says what the thing picked is
const wallKeys = ['hatch_reroll', 'hatch_bell'].map(name => {
  const b = screenBox(shop, name), wide = b.x1 - b.x0, tall = b.y1 - b.y0;
  ok(b.x0 >= 2 && b.x1 <= SCREEN_W - 2 && b.y0 >= 14, `${name} is off screen`);
  ok(wide >= FINGER && tall >= FINGER, `${name} is ${wide.toFixed(0)}x${tall.toFixed(0)} px: too small for a finger`);
  ok(b.y1 <= ASK_SLIP.y - 2, `${name} is under the slip of the thing picked (down to ${b.y1.toFixed(0)} px)`);
  ok(gltf.nodes.filter(n => n.name.startsWith(name + '_icon_')).length >= 5, `${name} has no picture on it`);
  console.log(`${name}: screen ${b.x0.toFixed(0)}..${b.x1.toFixed(0)}, ${b.y0.toFixed(0)}..${b.y1.toFixed(0)} px`);
  return b;
});
ok(wallKeys[0].x1 + 8 <= wallKeys[1].x0, 'the two keys under the counter touch');
{ // the price of a swap hangs on the corner of its key (see RoomScene: the label of hatch_reroll)
  const at = shop.px(pose('hatch_reroll').t);
  ok(at[0] + 21 + 12 <= SCREEN_W && at[1] - 27 >= 14, 'the price of a swap does not fit on its key');
}
const facing = quat.multiply(shop.cam.rot, quat.fromAxisAngle([1, 0, 0], Math.PI / 2));
ok(dot(quat.rotate(facing, [0, 1, 0]), shop.fwd) < -0.99, 'fanned cards do not face you');
ok(dot(quat.rotate(facing, [0, 0, -1]), shop.up) > 0.99, 'fanned cards are not upright');
ok(dot(quat.rotate(facing, [1, 0, 0]), shop.right) > 0.99, 'fanned cards are mirrored');
const DIST = Number(room.match(/PILE_DIST = ([\d.]+)/)[1]), WIDTH = Number(room.match(/PILE_WIDTH = ([\d.]+)/)[1]), RISE = Number(room.match(/PILE_RISE = ([\d.]+)/)[1]);
// the deck fanned out in front of you: under the line that says what to do, over the stubs, and every card of it
// big enough to be picked with a finger
const SCRAP_STUBS = SCREEN_H - 44;                 // see RoomScene: #scrapButtons
ok(DECK_STUB.y >= SCRAP_STUBS, 'the stub that puts the deck away is higher than the ones under a write-off: the grid is checked against those');
for (const n of [9, 16, 17, 20, 21, 24, 27, 28, 30, 31, 36, 40, 41, 42, 43, 48, 56]) {
  const { cols, rows, stepX, stepY, scale } = gridLayout(n, WIDTH);
  const half = CARD_H / 2 * scale, top = (rows - 1) / 2 * stepY + RISE + half, bottom = -(rows - 1) / 2 * stepY + RISE - half;
  const px = v => v / (DIST * shop.tanV) * CY, wide = CARD_W * scale / (DIST * shop.tanH) * CX;
  ok(stepX >= CARD_W * scale * 1.05, `grid of ${n}: cards touch`);
  ok(WIDTH / 2 / (DIST * shop.tanH) < 0.98, `grid of ${n} is wider than the frame`);
  ok(CY - px(top) >= 26 && CY - px(bottom) <= SCRAP_STUBS - 4, `grid of ${n} runs into the title or the buttons (from ${(CY - px(top)).toFixed(0)} to ${(CY - px(bottom)).toFixed(0)} px)`);
  ok(wide >= 22 && stepX / (DIST * shop.tanH) * CX >= 26, `grid of ${n}: a card ${wide.toFixed(0)} px wide is too small for a finger`);
  console.log(`grid of ${n}: ${cols}x${rows}, card ${wide.toFixed(0)} px wide, from ${(CY - px(top)).toFixed(0)} to ${(CY - px(bottom)).toFixed(0)} px`);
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
  // stamps: each has a mark of its own, goes on some kinds and on no rare card or carbon paper, and a
  // stamped card is the plain one with more printed on it
  const stamps = Object.keys(STAMPS);
  ok(stamps.length >= 5, 'stamps are missing');
  for (const s of stamps) {
    const mark = CARD_ART.stamps[s];
    ok(mark?.length === 5 && mark.every(row => /^[#.]{5}$/.test(row)) && mark.join('').replace(/\./g, '').length >= 6, `stamp "${s}" has no 5x5 mark`);
    ok(kinds.some(k => stampable(k, s)), `stamp "${s}" goes on no card`);
    ok(kinds.every(k => !stampable(k, s) || (!TYPES[k].rare && !TYPES[k].blank)), `stamp "${s}" goes on a rare card or on carbon paper`);
    ok(Math.max(...STAMPS[s].color) >= 0.8, `the mark of "${s}" is too dark for the black corner it is printed on`);
    for (const k of kinds.filter(k => stampable(k, s))) for (const v of [7, 12]) {
      try { ok(cardGeom({ t: k, v, s }, mats).pos.length > cardGeom({ t: k, v }, mats).pos.length, `a "${k}" stamped "${s}" looks like a plain one`); }
      catch (e) { ok(false, `a "${k}" stamped "${s}" cannot be drawn: ${e.message}`); }
    }
  }
  for (const a of stamps) for (const b of stamps) if (a < b) ok(CARD_ART.stamps[a].join() !== CARD_ART.stamps[b].join(), `stamps "${a}" and "${b}" share a mark`);
  // gold cards: there are some, each is printed on foil — its colours are not the plain card's — and it is
  // the only kind of card a gleam runs across; face down it is a card like any other
  const golds = stamps.filter(s => STAMPS[s].gold);
  ok(golds.length >= 4 && golds.length < stamps.length, 'gold cards are missing');
  for (const s of stamps) for (const k of kinds.filter(k => stampable(k, s))) {
    const card = { t: k, v: 7, s }, geom = cardGeom(card, mats);
    ok(!!geom.sheen === !!STAMPS[s].gold, `a "${k}" marked "${s}": ${geom.sheen ? 'a gleam on a card that is not gold' : 'a gold card with no gleam'}`);
    ok(!cardGeom({ ...card, hidden: true }, mats).sheen, `a "${k}" marked "${s}" gleams face down`);
    ok(isGold(card) === !!STAMPS[s].gold, `isGold is wrong about "${s}"`);
    if (STAMPS[s].gold) {
      const plain = cardGeom({ t: k, v: 7, s: 'rush' }, mats), diff = (a, b) => a.some((v, i) => Math.abs(v - b[i]) > 0.05);
      ok(geom.col.length !== plain.col.length || diff(geom.col, plain.col), `a gold "${k}" is printed in the colours of a stamped one`);
    }
  }
  for (const k of kinds) {
    ok(gildable({ t: k }) === (!TYPES[k].rare && !TYPES[k].blank), `"${k}": ${gildable({ t: k }) ? 'can' : 'cannot'} be a gold card`);
    for (let n = 0; n < 40; n++) {
      const g = gilded({ t: k, v: 5, s: 'rush' }), st = stamped({ t: k, v: 5 }, 1);
      ok(gildable({ t: k }) ? isGold(g) && stampable(k, g.s) && g.v === 5 && g.t === k : g.s === 'rush', `gilding a "${k}" gave ${g.t} ${g.v} ${g.s}`);
      ok(!isGold(st), `a "${k}" was stamped with gold (${st.s})`);
    }
  }
  {
    const sh = cardGeom({ t: 'atk', v: 5, s: golds[0] }, mats).sheen, far = Math.abs(sh.axis[0]) * CARD_W / 2 + Math.abs(sh.axis[2]) * CARD_H / 2;
    ok(sh.from < -far && sh.to > far, `the gleam does not cross the whole card: it goes ${sh.from}..${sh.to}, the corners are at ±${far.toFixed(1)}`);
    ok(sh.sweep > 0.3 && sh.sweep < sh.period / 2 && sh.gain > 0.4, 'the gleam is too quick to be seen, or never stops');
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

  // the two kinds that leave something behind them: armour stands until it is eaten, overheating goes on by itself
  {
    const strike = n => tally([c('atk', n)]), kept = (n, cards = [], mods = []) => tally(cards, mods, 0, 0, n);
    same([tally([c('guard', 4)]).def, tally([c('guard', 4)]).guard], [4, 4], 'armour is a shield');
    same(tally([c('gear', 2), c('guard', 4)]).guard, 6, 'a boost makes armour thicker, as it does a shield');
    same(guardLeft(tally([c('guard', 5)]), strike(3)), 2, 'a strike of 3 leaves 2 of an armour of 5');
    same(guardLeft(tally([c('guard', 5)]), strike(9)), 0, 'a strike that goes through leaves no armour');
    same(guardLeft(tally([c('guard', 5), c('def', 4)]), strike(6)), 3, 'the plain shield is eaten first, the armour after it');
    same(guardLeft(tally([c('guard', 5), c('def', 4)]), strike(3)), 5, 'no more armour is left than there was');
    same(guardLeft(tally([c('def', 6)]), strike(2)), 0, 'a plain shield leaves nothing behind');
    same(guardLeft(tally([c('guard', 5)]), tally([c('pierce', 7)])), 5, 'a strike past the shield leaves the armour whole');
    same(guardLeft(tally([c('guard', 5), c('smoke', 3)]), strike(9)), 5, 'a strike that misses leaves the armour whole');
    same(guardLeft(kept(4, [], ['ground']), strike(3)), 2, 'armour kept from the turn before is eaten like any other, after the ground wire');
    same(kept(4, [c('atk', 3)]).def, 4, 'armour kept from the turn before is a shield this turn');
    same(resolve(kept(4), strike(6)).dmgYou, 2, 'armour kept from the turn before stops a strike');
    same(kept(4, [c('ram', 2)]).atk, 6, 'a ram strikes with the armour that stands');
    same(kept(4, [c('guard', 3), c('ram', 2)]).atk, 9, 'a ram strikes with the armour kept and the armour put up');
    same(effective([c('ram', 2)], [], 0, 0, 4), [6], 'a ram in the hand is worth the armour that stands');
    same(mirrored(kept(6, [], ['mirror']), strike(4)), 2, 'the mirror sends back half of what armour has stopped');
    same([tally([c('heat', 2)]).heat, tally([c('heat', 2)]).atk, tally([c('heat', 2)]).pierce], [2, 0, 0], 'an overheating card does no damage in its own turn');
    same(tally([c('gear', 3), c('heat', 2), c('atk', 3)]), { ...tally([]), atk: 6, heat: 2 }, 'a boost goes past an overheating card to the strike after it, and makes it no hotter');
    same(tally([c('heat', 1), c('copy', 0)]).heat, 2, 'carbon paper after an overheating card heats as much again');
    same(tally([c('heat', 2), c('atk', 3)], [], 0, 1).heat, 4, 'an overheating card first in the shift, with the shock worker');
    same(tally([c('amp', 2), c('heat', 2)], ['boost', 'first']).heat, 2, 'neither the overclock nor a module makes it hotter');
    same([overheated(5, 2), overheated(2, 2), overheated(1, 3)], [3, 0, 0], 'a machine that overheats loses that much, and no more than it has');
    ok(['named', 'tenure', 'link', 'twice', 'eternal'].every(s => !stampable('heat', s)) && stampable('heat', 'rush') && stampable('heat', 'piece'),
       'an overheating card takes a stamp that would make it hotter for nothing');
    ok(['named', 'tenure', 'link', 'twice', 'rush'].every(s => stampable('guard', s)) && !stampable('guard', 'eternal'), 'armour takes the stamps a shield takes, and no others');
    ok(weakest([c('heat', 1), c('atk', 4), c('guard', 3)]).t === 'guard', 'a bot would write off an overheating card for its small number');
    ok(cardPrice(c('guard', 5)) > cardPrice(c('def', 5)) && cardPrice(c('heat', 2)) === cardPrice(c('amp', 2)), 'armour costs no more than a shield, or an overheating card is not priced as an overclock one');
    ok(TYPES.guard.from < TYPES.ram.from && TYPES.heat.from > TYPES.guard.from, 'armour should be there before the ram that strikes with it, and overheating after it');
  }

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
    // what a door says of itself fits the slip at the bottom of the corridor, for every program and every trait;
    // the name of the program fits the plate over the door, in two lines if it is a long one
    {
      const file = readFileSync('art/hall.glb'), hall = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString('utf8'));
      const corridor = stage(hall), eye = corridor.view('Cam_hall');
      const plates = [], leaves = [];
      for (let k = 0; k < DOORS; k++) {
        const plate = corridor.screenBox(eye, `door_sign_${k}`), leaf = corridor.screenBox(eye, `door_${k}_leaf`);
        plates.push(plate); leaves.push(leaf);
        ok(plate.x0 >= 1 && plate.x1 <= SCREEN_W - 1 && plate.y0 >= 38, `the plate of door ${k} is off screen or under what is said (${plate.x0.toFixed(0)}..${plate.x1.toFixed(0)} px, from ${plate.y0.toFixed(0)} down)`);
        if (k) ok(plates[k - 1].x1 + 2 <= plate.x0, `the plates of doors ${k - 1} and ${k} touch`);
        ok(leaf.x0 >= -1 && leaf.x1 <= SCREEN_W + 1, `door ${k} is cut by the frame (${leaf.x0.toFixed(0)}..${leaf.x1.toFixed(0)} px)`);
        ok(leaf.x1 - leaf.x0 >= 2 * FINGER, `door ${k} is ${(leaf.x1 - leaf.x0).toFixed(0)} px wide: hard to hit with a finger`);
        ok(leaf.y1 <= ASK_SLIP.y + 4, `door ${k} goes under the slip that says what is behind it (down to ${leaf.y1.toFixed(0)} px)`);
      }
      const plateW = Math.min(...plates.map(p => p.x1 - p.x0)), plateH = Math.min(...plates.map(p => p.y1 - p.y0));
      for (const lang of ['ru', 'en']) {
        setLang(lang);
        const body = Math.floor((ASK_SLIP.h - 2 - 11 - 4 - 12) / 9), wide = slipWrap(ASK_SLIP.w);
        for (const id of Object.keys(LOOKS)) {
          const p = programOf(id, SHIFTS - 1, 3), tip = { title: `«${t('prog.' + id)}»`, text: t('trait.' + (p.trait ?? 'plain')) + '\n' + t('door.stats', p.hp, p.lo, p.hi), foot: t('tip.click', t('do.enter')) };
          const size = Tip.measure(tip, wide);
          ok(size.lines.length <= body && size.lines.every(l => l.length <= wide), `${lang}: the slip of the door of "${id}" takes ${size.lines.length} lines of ${body}`);
          ok(FontRu.measure(tip.title) <= ASK_SLIP.w - 12 && FontRu.measure(tip.foot) <= ASK_SLIP.w - 12, `${lang}: the slip of the door of "${id}" does not hold its name or its foot`);
          const key = 'sign.' + id, lines = (t(key) === key ? t('prog.' + id) : t(key)).split('|');
          ok(lines.length <= 2 && lines.length * 9 <= plateH - 2, `${lang}: the name of "${id}" takes ${lines.length} lines of a plate ${plateH.toFixed(0)} px tall`);
          ok(lines.every(l => FontRu.measure(l) <= plateW - 6), `${lang}: "${lines.join(' / ')}" is wider than the plate over a door (${plateW.toFixed(0)} px)`);
        }
        ok(onKey(t('do.enter')) <= ASK_STUB.w - 8, `${lang}: "${t('do.enter')}" does not fit its key in the heavy face`);
      }
      setLang('ru');
      console.log(`doors: ${leaves.map(l => `${l.x0.toFixed(0)}..${l.x1.toFixed(0)}`).join(', ')} px, down to ${leaves[0].y1.toFixed(0)} px; plates ${plateW.toFixed(0)}x${plateH.toFixed(0)} px`);
    }
    console.log(`quarter: best turn of the starting deck ${hit}; reserves ${makeEnemies(1).map(f => f.hp).join(' ')}`);
  }
  const range = k => (TYPES[k].blank ? [0, 0] : ({ gear: [2, 5], pierce: [3, 6], counter: [6, 9], ram: [2, 4], amp: [1, 2], guard: [3, 6], heat: [1, 2], crowbar: [3, 5],
                        smoke: [3, 5], overload: [9, 12], echo: [3, 5], jam: [2, 3], moonlight: [2, 3] })[k] ?? [5, 8]);
  const seen = new Set(start.map(x => x.t)), first = {}, rareAt = {}, stampAt = {}, stampSeen = new Set(), goldAt = {}, goldShop = {};
  const gilt = [...start, { t: 'atk', v: 5, s: 'twice' }];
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
      ok(three.every(x => !x.s || stampable(x.t, x.s)), `stage ${stage}: a prize with a stamp that does not go on it (${three.map(x => x.t + ' ' + x.s)})`);
      for (const x of three) if (x.s) { if (!isGold(x)) stampAt[stage] = (stampAt[stage] ?? 0) + 1; stampSeen.add(x.s); }
      ok(three.filter(isGold).length <= GOLD_LIMIT, `stage ${stage}: ${three.filter(isGold).length} gold cards in one prize`);
      if (three.some(isGold)) goldAt[stage] = (goldAt[stage] ?? 0) + 1;
      for (const x of three) { seen.add(x.t); first[x.t] ??= stage; }
      const shelf = shopOffers([], all, stage, start);
      ok(shelf.filter(o => o.kind === 'card' && isGold(o.card)).length <= GOLD_LIMIT, `stage ${stage}: more than one gold card on the shelf`);
      for (const o of shelf) {
        if (o.kind !== 'card') continue;
        ok(isRare(o.card) ? stage >= 3 : open.has(o.card.t), `stage ${stage}: the shelf has a kind that is not open yet (${o.card.t})`);
        const above = isGold(o.card) ? GOLD_PRICE : 0;         // a gold card is something to save up for
        ok(o.price >= 2 + above && o.price <= 8 + above, `a ${o.card.t} ${o.card.v} ${o.card.s ?? ''} costs ${o.price}`);
        if (isGold(o.card)) { goldShop[stage] = (goldShop[stage] ?? 0) + 1; ok(stage >= 3 && o.price >= 10, `stage ${stage}: a gold card on the shelf for ${o.price}`); }
        ok(!o.card.s || (stage >= 2 && stampable(o.card.t, o.card.s)), `stage ${stage}: the shelf has a ${o.card.t} stamped ${o.card.s}`);
        if (o.card.s) stampSeen.add(o.card.s);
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
    // and a deck that has its gold card is offered no other
    ok(goldCount(gilt) === GOLD_LIMIT, 'the test deck has no gold card');
    for (let k = 0; k < 300; k++) {
      ok(!prizeCards(stage, gilt, all).some(isGold), `stage ${stage}: a gold prize for a deck that has its gold card`);
      ok(!shopOffers([], all, stage, gilt).some(o => o.kind === 'card' && isGold(o.card)), `stage ${stage}: a gold card on the shelf for a deck that has one`);
    }
    // a rare prize is one the deck does not hold yet, while there is such a kind
    const one = [...start, c(rares[0], 3)];
    for (let k = 0; k < 300; k++) ok(!prizeCards(stage, one, all).some(x => x.t === rares[0]), `stage ${stage}: a second ${rares[0]} while other rare kinds are left`);
  }
  for (const k of kinds) ok(seen.has(k), `card "${k}" never turns up in a deck, in a prize or on the shelf`);
  ok(!rareAt[1], 'a rare card after the very first shift');
  ok(!stampAt[1], 'a stamped card after the very first shift');
  ok(!goldAt[1] && !goldShop[1] && !goldShop[2], 'a gold card too early in the quarter');
  for (let stage = 2; stage < SHIFTS; stage++) {
    ok(goldAt[stage] > 0 && goldAt[stage] < (stampAt[stage] ?? 0) / 2, `stage ${stage}: ${goldAt[stage] ?? 0} gold prizes in 600 against ${stampAt[stage] ?? 0} stamped cards: gold is not the rarer find`);
    if (stage >= 3) ok(goldShop[stage] > 0, `stage ${stage}: never a gold card on the shelf`);
  }
  for (let stage = 3; stage < SHIFTS; stage++) ok((stampAt[stage] ?? 0) > (stampAt[stage - 1] ?? 0) * 0.8, `stamped prizes do not get likelier towards stage ${stage}`);
  for (const s of Object.keys(STAMPS)) ok(stampSeen.has(s), `the stamp "${s}" never turns up in a prize or on the shelf`);
  {
    // what the stamps do
    const sc = (t, v, s) => ({ t, v, s });
    same(effective([sc('atk', 5, 'link'), c('atk', 4)]), [5, 4 + LINK_BONUS], 'a link hands its bonus on');
    same(effective([c('gear', 3), sc('def', 5, 'link'), c('heal', 4), c('atk', 2)]), [3, 8, 4 + LINK_BONUS, 2], 'a link takes a boost and hands on its own');
    same(effective([sc('atk', 5, 'link'), c('amp', 2), c('atk', 4)]), [5, 2, 4 + LINK_BONUS + 2], 'the bonus of a link goes past an overclock to the card after it');
    same(effective([sc('atk', 5, 'link'), c('copy', 0)]), [5, 5 + LINK_BONUS], 'carbon paper after a link repeats the card and takes the bonus');
    ok(tally([sc('atk', 5, 'piece'), sc('def', 4, 'piece'), c('atk', 3)]).talons === 2, 'two piecework cards do not pay two coupons');
    ok(tally([sc('atk', 5, 'piece')]).atk === 5 && tally([sc('atk', 5, 'rush'), sc('atk', 5, 'link'), sc('atk', 5, 'tenure')]).atk === 15 + LINK_BONUS, 'a stamp other than the named one changes what the card itself is worth');
    same(effective([sc('def', 4, 'named'), sc('gear', 2, 'named'), c('atk', 5)]), [4 + NAMED_BONUS, 2 + NAMED_BONUS, 5 + 2 + NAMED_BONUS], 'a named card is worth more wherever it stands');
    same(effective([sc('atk', 5, 'named'), c('copy', 0)]), [5 + NAMED_BONUS, 5], 'carbon paper repeats the number printed on a named card');
    const plays = playsPerTurn([]), plain = Array(plays).fill(c('atk', 3));
    ok(!mayPlay(c('def', 3), plain, []) && mayPlay(sc('def', 3, 'rush'), plain, []), 'a rush card does not go down on top of a full turn');
    ok(mayPlay(c('def', 3), [sc('atk', 3, 'rush'), c('atk', 3)], []), 'a rush card on the table takes the place of a plain one');
    ok(!mayPlay(sc('def', 3, 'rush'), Array(TABLE).fill(sc('atk', 3, 'rush')), []), `more than ${TABLE} cards go down on a table of ${TABLE} places`);
    ok(mayPlay(c('atk', 3), Array(3).fill(c('atk', 3)), ['hand3', 'hand4']) && !mayPlay(sc('atk', 3, 'rush'), Array(4).fill(c('atk', 3)), ['hand3', 'hand4']), 'four hands and the table do not agree');
    const deck = [...starterDeck({}), sc('heal', 5, 'named'), sc('atk', 5, 'named'), sc('atk', 5, 'tenure')];
    for (let k = 0; k < 50; k++) {
      const pile = stackOf(deck);
      ok(pile.length === deck.length && pile.slice(-2).every(x => x.s === 'named') && pile.slice(0, -2).every(x => x.s !== 'named'), 'named cards are not on top of the stack');
      ok(pile.every(x => deck.includes(x.of) && x !== x.of), 'a card of the stack does not know its card of the deck');
    }
    const pile = stackOf(deck), old = pile.find(x => x.s === 'tenure'), other = pile.find(x => !x.s);
    same(served([old, other]).map(x => x.s), ['tenure'], 'tenure');
    ok(old.v === 6 && deck[deck.length - 1].v === 6 && other.v === other.of.v, 'a card that has served did not grow for good');
    // what the gold cards do
    same(effective([sc('atk', 5, 'twice')]), [10], 'a card in duplicate works twice');
    same(effective([c('gear', 3), sc('atk', 5, 'twice'), c('atk', 4)]), [3, 16, 4], 'a card in duplicate doubles the boost it took');
    same(effective([sc('gear', 3, 'twice'), c('atk', 5)]), [6, 11], 'a boost in duplicate hands on twice as much');
    same(effective([c('def', 4), sc('ram', 3, 'twice')]), [4, 14], 'a ram in duplicate rams twice');
    same(effective([sc('def', 4, 'twice'), c('ram', 3)]), [8, 11], 'a shield in duplicate is twice the shield for a ram');
    same(effective([sc('atk', 5, 'twice'), c('copy', 0)]), [10, 5], 'carbon paper repeats the number printed on a card in duplicate');
    ok(tally([sc('def', 5, 'twice')]).def === 10 && tally([sc('heal', 4, 'twice')], ['thermos']).heal === 12 && tally([sc('pierce', 3, 'twice')]).pierce === 6, 'a card in duplicate does not count twice in the sum of a turn');
    for (const s of ['eternal', 'plan', 'accept']) same(effective([sc('atk', 5, s), c('atk', 4)]), [5, 4], `the gold "${s}" changes what cards are worth`);
    ok(!stampable('amp', 'twice') && !stampable('amp', 'eternal'), 'an overclock that works twice, or every turn, runs away with the shift');
    const plan = sc('heal', 5, 'plan');
    ok(mayPlay(plan, plain, []) && mayPlay(c('def', 3), [...plain, plan], []) && mayPlay(c('def', 3), [plan, ...plain], []), 'the five-year plan does not let a turn take a card for every place');
    ok(!mayPlay(c('def', 3), [plan, ...Array(TABLE - 1).fill(c('atk', 3))], []) && !mayPlay(plan, Array(TABLE).fill(c('atk', 3)), ['hand3', 'hand4']), `the five-year plan puts more than ${TABLE} cards on the table`);
    same(stillPlayed([plan, ...Array(TABLE - 1).fill(c('atk', 3))], []).length, TABLE, 'a turn with the plan in it');
    same(stillPlayed(Array(TABLE - 1).fill(c('atk', 3)), []).length, plays, 'the same turn once the plan is taken back');
    same(stillPlayed([sc('atk', 3, 'rush'), ...plain, c('def', 2)], []).length, plays + 1, 'a turn with a rush card in it');
    ok(comesBack(sc('atk', 5, 'eternal')) && comesBack(c('echo', 3)) && !comesBack(c('atk', 5)) && !comesBack(sc('atk', 5, 'twice')), 'the wrong cards go back on the stack');
    const act = [c('atk', 3), sc('def', 5, 'accept')];
    ok(accepted(act, ACCEPT_AT) && accepted(act, 1) && !accepted(act, ACCEPT_AT + 1) && !accepted(act, 0) && !accepted([c('atk', 3)], 1), 'the act of acceptance is signed at the wrong time');
    // a gold card is in no deck before the third shift: there the act must still leave half the work to be done
    ok(ACCEPT_AT <= makeEnemies(1)[2].hp / 2, 'the act of acceptance ends a shift before it has begun');
    const gilt = [...starterDeck({}), sc('atk', 5, 'eternal')], heap = stackOf(gilt), ever = heap.find(x => x.s === 'eternal');
    same(served([ever]).length, 1, 'cards that grew when the everlasting one was played');
    ok(ever.v === 5 + ETERNAL_GROWTH && ever.of.v === 5 && stackOf(gilt).find(x => x.s === 'eternal').v === 5, 'the everlasting card did not grow for the shift and the shift alone');
    // it is a strike, of one kind or another: a shield or a rest that comes back every turn and grows would end the game
    for (const k of kinds.filter(k => stampable(k, 'eternal'))) {
      const sum = tally([c('def', 4), c(k, 5)]);
      ok(sum.atk + sum.pierce + sum.counter > 0, `the everlasting card may be a "${k}", which is no strike`);
    }
    ok(stampable('atk', 'eternal') && !stampable('def', 'eternal') && !stampable('heal', 'eternal'), 'the everlasting card is printed on the wrong kinds');
    ok(!isGold(weakest([sc('atk', 1, 'twice'), c('atk', 3), c('def', 4)])), 'a bot writes off its gold card');

    // ── the awards: what goes with you, and what each of them does ──
    const ids = AWARDS.map(a => a.id);
    ok(AWARDS.length >= 4 && AWARD_SLOTS < AWARDS.length && new Set(ids).size === ids.length, 'the awards are too few to choose among, or two of them are one');
    ok(!ids.some(id => PERKS.some(p => p.id === id)), 'an award goes by the name of a perk: the rules read both from one record');
    // dear: the cheapest costs no less than the first level of the dearest perk
    ok(AWARDS.every(a => a.price >= Math.max(...PERKS.map(p => perkPrice(p, {})))), 'an award costs less than a perk');
    same(carried({ tough: 2 }, ['eye', 'shock', 'seal'], ['seal', 'eye', 'shock']), { tough: 2, seal: 1, eye: 1 }, 'three awards named, two places');
    same(carried({ tough: 2 }, ['eye'], ['shock', 'eye', 'medal']), { tough: 2, eye: 1 }, 'an award you do not hold, and one there is not');
    same(carried({}, [], []), {}, 'nothing held');
    // «ударник»: the first card of the shift once more — whatever it is, with all it took, and only while the shift is fresh
    const shock = { shock: 1 };
    ok(shockOf(shock, true) === SHOCK_CARDS && SHOCK_CARDS === 1 && shockOf(shock, false) === 0 && shockOf({}, true) === 0, 'the shock worker works at the wrong time');
    same(effective([c('atk', 6), c('atk', 5)], [], 0, 1), [12, 5], 'a strike first in the shift');
    same(effective([c('gear', 3), c('atk', 5)], [], 0, 1), [6, 11], 'a boost first in the shift');
    same(effective([sc('atk', 6, 'twice'), c('def', 4)], [], 0, 1), [18, 4], 'a gold strike in duplicate first in the shift');
    same(effective([sc('atk', 4, 'named'), c('atk', 5)], ['first', 'boost'], 2, 1), [2 * (4 + 2 + NAMED_BONUS + 2 + 1), 5 + 2 + 1], 'a named strike first, with modules and overclock');
    same([tally([c('amp', 2), c('atk', 5)], [], 0, 1).power, tally([c('amp', 2), c('atk', 5)], [], 0, 1).atk], [4, 9], 'an overclock card first in the shift');
    same(effective([c('def', 3), c('ram', 2)], [], 0, 1), [6, 8], 'a ram after the shield that was played first');
    same(effective([c('ram', 2), c('def', 3)], [], 0, 1), [10, 3], 'a ram played first');
    same(effective([c('copy', 0), c('atk', 5)], [], 0, 1), [0, 5], 'carbon paper first: twice nothing');
    same(effective([c('atk', 6), c('atk', 5)], [], 0, 0), [6, 5], 'no shock worker');
    // «свой человек»: cheaper, a stamped card always, the first swap for nothing
    same([0, 1, 2].map(n => rerollPrice(n, { store: 1 })), [0, 1, 2], 'swaps with a friend in supply');
    same([0, 1, 2].map(n => rerollPrice(n, {})), [1, 2, 3], 'swaps without');
    for (let stage = 1; stage < SHIFTS; stage++) for (let k = 0; k < 150; k++) {
      const deck = starterDeck({}), shelf = shopOffers([], { store: 1 }, stage, deck), cards = shelf.filter(o => o.kind === 'card');
      ok(cards.some(o => o.card.s && !isGold(o.card)), `stage ${stage}: a friend in supply, and no stamped card on the shelf: ${cards.map(o => o.card.t + (o.card.s ?? '')).join(' ')}`);
      for (const o of cards) ok(o.price === Math.max(1, cardPrice(o.card) - STORE_OFF), `stage ${stage}: a friend's ${o.card.t} ${o.card.v} ${o.card.s ?? ''} costs ${o.price}`);
      for (const o of shelf.filter(o => o.kind === 'mod')) ok(o.price === Math.max(1, o.mod.price - STORE_OFF), `a friend's module "${o.mod.id}" costs ${o.price}`);
      ok(shelf.every(o => o.price >= 1), 'a friend gives something away');
      ok(shopOffers([], {}, 1, deck).every(o => o.kind !== 'card' || !o.card.s), 'a stamped card after the first shift, and no friend in supply');
    }
    // «глаз-алмаз»: some of the prize face up, never all of it
    ok(EYE_SHOWN >= 1 && EYE_SHOWN < PRIZES, `${EYE_SHOWN} of ${PRIZES} prize cards lie face up: none, or nothing is left to chance`);
    const seenAt = new Set();
    for (let k = 0; k < 200; k++) {
      const prize = prizeCards(4, starterDeck({})), open = prizeShown(prize, { eye: 1 });
      ok(open.length === EYE_SHOWN && new Set(open).size === EYE_SHOWN && open.every(i => i >= 0 && i < prize.length), `the sharp eye sees the cards ${open}`);
      open.forEach(i => seenAt.add(i));
      ok(prizeShown(prize, {}).length === 0, 'a card lies face up, and no sharp eye');
    }
    ok(seenAt.size === PRIZES, 'a place on the tray where a card never lies face up');
    // «личный штамп»: three cards of the deck, three stamps, three kinds — each the strongest of its kind
    for (let k = 0; k < 300; k++) {
      const deck = starterDeck(k % 2 ? { skill: 2 } : {}), ch = sealChoices(deck);
      ok(ch.length === SEAL_CHOICES, `${ch.length} cards to stamp`);
      ok(ch.every(o => deck.includes(o.card) && !o.card.s && !STAMPS[o.stamp].gold && stampable(o.card.t, o.stamp)), `a card to stamp is not of the deck, or cannot carry "${ch.map(o => o.stamp)}"`);
      ok(new Set(ch.map(o => o.stamp)).size === ch.length && new Set(ch.map(o => o.card.t)).size === ch.length, `two of a stamp or of a kind: ${ch.map(o => o.card.t + '.' + o.stamp)}`);
      ok(ch.every(o => o.card.v === Math.max(...deck.filter(x => x.t === o.card.t).map(x => x.v))), `not the strongest of its kind: ${ch.map(o => o.card.t + o.card.v)}`);
    }
    same(sealChoices([sc('atk', 5, 'rush'), c('copy', 0)]).length, 0, 'cards to stamp in a deck that has none to take a stamp');
    ok(sealChoices([c('atk', 5), c('atk', 4)]).length === 2, 'a deck of one kind: two cards of it are offered, not one');
  }
  console.log(`stamped prizes per 100 cards, by shift: ${[...Array(SHIFTS - 1).keys()].map(i => Math.round((stampAt[i + 1] ?? 0) / 18)).join(' ')}`);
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
        saidFits(lang, 'a line about a card', line);
      }
    }
    for (const verb of Object.keys(ru).filter(k => k.startsWith('do.'))) for (const how of ['tip.tap', 'tip.click']) {
      const foot = t(how, t(verb, 8));
      ok(foot.length <= WRAP, `${lang}: "${foot}" is too long for the bottom of a tag`);
    }
    // a stamp: what it does fits a tag, and a line that names a stamped card fits the screen
    for (const s of Object.keys(STAMPS)) {
      const text = t(`stamp.${s}.text`, stampBonus(s)), lines = wrap(text);
      ok(!/\{\d\}/.test(text) && lines.length <= 2 && lines.every(l => l.length <= WRAP), `${lang}: the tag does not hold what the stamp "${s}" does (${lines.join(' / ')})`);
      ok(t('stamp.' + s).length + 2 <= WRAP, `${lang}: the name of the stamp "${s}" is too long`);
      for (const k of kinds.filter(k => stampable(k, s))) {
        const name = `${t('type.' + k)} 12 «${t('stamp.' + s)}»`;
        for (const line of [t('say.prizeOpen', name), t('say.prizeStamp', name), t('say.prizeGold', name), t('say.prizeTaken', name), t('shop.toDeck', name), t('shop.scrapped', name, 30)]) {
          saidFits(lang, 'a line about a stamped card', line);
        }
        // the slips a stamped card is read from: beside a prize, and at the bottom of the hatch
        const tip = foot => ({ title: t('type.' + k), num: 12, text: t('text.' + k, 12, OVERLOAD_BACKFIRE), foot, stamp: stampTip(s) });
        for (const [slip, feet, what] of [[PRIZE_SLIP, [t('foot.have', 12), t('foot.new')], 'prize'], [ASK_SLIP, [t('tip.click', t('do.buy', 99)), t('shop.poor', 99, 99)], 'hatch']]) {
          for (const foot of feet) {
            const m = Tip.measure(tip(foot), slipWrap(slip.w));
            ok(m.h <= slip.h && m.w <= slip.w, `${lang}: the ${what} slip of a "${k}" stamped "${s}" is ${m.w}x${m.h}, the place for it ${slip.w}x${slip.h}`);
          }
        }
        const hung = Tip.measure(tip(t('tip.tap', t('do.play'))));
        ok(hung.w <= SCREEN_W - 6 && hung.h <= 96, `${lang}: the tag of a "${k}" stamped "${s}" is ${hung.w}x${hung.h}`);
      }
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
      ok(PRIZE_SLIP.x + PRIZE_SLIP.w <= SCREEN_W && PRIZE_SLIP.y + PRIZE_SLIP.h <= SCREEN_H, 'the prize slip hangs off the screen');
    }
    // the slip at the bottom of the hatch holds whatever stands on the shelf, and the stub under it — what a press does
    {
      const wide = slipWrap(ASK_SLIP.w), inner = ASK_SLIP.w - 12, body = Math.floor((ASK_SLIP.h - 2 - 11 - 4 - 12) / 9);
      const holds = (tip, what) => {
        const { lines, num } = Tip.measure(tip, wide);
        ok(lines.length <= body && lines.every(l => l.length <= wide), `${lang}: the slip of ${what} takes ${lines.length} lines of ${body} (${lines.join(' / ')})`);
        ok(FontRu.measure(tip.title ?? '') + 8 + FontRu.measure(num) <= inner && FontRu.measure(tip.foot) <= inner, `${lang}: the slip of ${what} does not hold "${tip.title} ${num}" or "${tip.foot}"`);
      };
      const feet = verb => [t('tip.click', verb), t('shop.poor', 99, 99)];
      for (const k of kinds) for (const foot of feet(t('do.buy', 99))) holds({ title: t('type.' + k), num: TYPES[k].blank ? '' : 12, text: t('text.' + k, 12, OVERLOAD_BACKFIRE), foot }, `the card "${k}"`);
      for (const m of MODS) for (const foot of feet(t('do.buy', 99))) holds({ title: t('mod.' + m.id), text: t(`mod.${m.id}.desc`), foot }, `the module "${m.id}"`);
      for (const [hint, verb] of [['hint.scrapBin', t('do.scrap', 99)], ['hint.reroll', t('do.reroll', 99)], ['hint.bell', t('do.close')]]) {
        for (const foot of feet(verb)) holds({ ...tipOf(t(hint)), foot }, `"${hint}"`);
      }
      // the key under the slip: a word in the heavy face and, where a press costs, the price on a ticket beside it
      for (const [word, price] of [[t('key.pick'), 99], [t('key.swap'), 99], [t('key.buy'), 99], [t('do.close')]]) {
        ok(onKey(word, price) <= ASK_STUB.w - 8, `${lang}: "${word}" with its price does not fit the key under the slip`);
      }
      // the other stubs: the prize, the deck, the two under a write-off (see RoomScene: #scrapButtons), the office
      for (const [word, w, price] of [[t('prize.take'), PRIZE_STUB.w], [t('deck.close'), DECK_STUB.w], [t('key.scrap'), 142, SCRAP_PRICE], [t('scrap.cancel'), 80], [t('key.perk'), PERK_STUB.w, 999],
                                        [t('key.perk'), AWARD_STUB.w, 99], [t('key.take'), AWARD_STUB.w], [t('key.leave'), AWARD_STUB.w]]) {
        ok(onKey(word, price) <= w - 8, `${lang}: "${word}" does not fit a key ${w} px wide in the heavy face`);
      }
      for (const [text, w] of [[t('menu.play'), 168], [t('menu.perks'), 168], [t('menu.settings'), 168], [t('menu.back'), 168],
                               [t('menu.perks'), 106], [t('menu.awards'), 106], [t('menu.back'), 106],      // the two pages of the personnel office: two keys side by side
                               [t('settings.lang', 'РУССКИЙ'), 212], [t('settings.lang', 'ENGLISH'), 212], [t('settings.sound', t('settings.off')), 212],
                               [t('settings.reset'), 212], [t('settings.resetSure'), 212]]) {
        ok(onKey(text) <= w - 8, `${lang}: "${text}" does not fit a key of the menu ${w} px wide in the heavy face`);
      }
    }
    // the slip in the personnel office holds whatever a perk has to say: at every level, rich or poor, mouse or finger
    const room = slipWrap(PERK_SLIP.w), inner = PERK_SLIP.w - 12, body = Math.floor((PERK_SLIP.h - 2 - 11 - 4 - 12) / 9);
    const slipFits = (tip, what) => {
      const { lines, num } = Tip.measure(tip, room);
      ok(lines.length <= body && lines.every(l => l.length <= room), `${lang}: the slip of ${what} takes ${lines.length} lines of ${body} (${lines.join(' / ')})`);
      ok(FontRu.measure(tip.title) + 8 + FontRu.measure(num) <= inner, `${lang}: the strip of ${what} does not hold "${tip.title}" and "${num}"`);
      ok(!tip.foot || FontRu.measure(tip.foot) <= inner, `${lang}: "${tip.foot}" is too long for the bottom of a slip`);
      ok(!/\{\d\}|undefined|NaN/.test([tip.title, num, tip.text, tip.foot ?? ''].join(' ')), `${lang}: the slip of ${what} has a hole in it: ${tip.text} / ${tip.foot}`);
    };
    for (const p of PERKS) for (let level = 0; level <= p.max; level++) for (const purse of [0, 99]) for (const touch of [false, true]) {
      slipFits(perkSlip(p, { [p.id]: level }, purse, touch), `${p.id} at level ${level}`);
    }
    for (const how of ['perks.hover', 'perks.touch']) slipFits({ title: t('perks.aboutTitle'), text: t('perks.about'), foot: t(how) }, 'the office itself');
    const tough = perkSlip(PERKS.find(p => p.id === 'tough'), { tough: 1 }, 99).text;
    ok(tough.includes(String(maxHp([], { tough: 1 }))) && tough.includes(String(maxHp([], { tough: 2 }))), `${lang}: the slip does not say what the reserve is and what it would be: ${tough}`);
    // a finger has a stub to press, so its slip says nothing of a press — unless there is nothing to be had
    ok(perkSlip(PERKS[0], {}, 99, true).foot === undefined && perkSlip(PERKS[0], {}, 0, true).foot && perkSlip(PERKS[0], {}, 99, false).foot, `${lang}: the foot of a perk's slip is not what the pointer needs`);
    // the awards have the same slip on a page of their own: not held, on file, taken along, with the places full; rich or poor, mouse or finger
    ok(AWARD_SLIP.w === PERK_SLIP.w && AWARD_SLIP.h === PERK_SLIP.h, 'the slip of the awards is not the slip of the perks: it is measured as one');
    for (const a of AWARDS) {
      const others = AWARDS.filter(x => x !== a).map(x => x.id);
      for (const [held, worn] of [[[], []], [[a.id], []], [[a.id], [a.id]], [[a.id, ...others], others.slice(0, AWARD_SLOTS)]]) for (const purse of [0, 99]) for (const touch of [false, true]) {
        const slip = awardSlip(a, held, worn, purse, touch), st = awardState(a, held, worn, purse);
        slipFits(slip, `the award "${a.id}" (${st.verb}${st.can ? '' : ', to no avail'})`);
        ok(st.can && touch ? slip.foot === undefined : !!slip.foot, `${lang}: the foot of the award "${a.id}" (${st.verb}) is not what the pointer needs: ${slip.foot}`);
      }
      const n = awardBonus(a.id);
      ok(n === undefined || awardSlip(a, [], [], 99).text.includes(String(n)), `${lang}: the slip of the award "${a.id}" does not name its number, ${n}`);
      ok((a.id in { eye: 1, seal: 1, store: 1 }) === (n !== undefined), `the award "${a.id}" has a number it does not say, or says one it has not`);
    }
    for (const how of ['perks.hover', 'perks.touch']) slipFits({ title: t('awards.aboutTitle'), text: t('awards.about', AWARD_SLOTS), foot: t(how) }, 'the page of the awards');
    ok(FontRu.measure(t('awards.title')) + 8 + FontRu.measure(t('perks.seniority', 999)) <= SCREEN_W - 8 - 16, `${lang}: "${t('awards.title')}" runs into the seniority beside it`);
    ok(FontRu.measure(t('awards.slots', AWARD_SLOTS, AWARD_SLOTS)) + 8 + AWARD_SLOTS * 11 <= SCREEN_W - 8 - 16, `${lang}: "${t('awards.slots', 2, 2)}" runs into its lamps`);
    for (const a of AWARDS) for (const state of [t('awards.worn'), t('awards.kept'), '99']) {
      ok(9 + FontRu.measure(t('award.' + a.id)) + 8 + FontRu.measure(state) + 6 <= AWARD_SLIP.w, `${lang}: the row of the award "${a.id}" does not hold its name and "${state}"`);
    }
    saidFits(lang, 'the prize with the sharp eye', t('say.prizeEye', EYE_SHOWN));
    // the slip beside the card held up is narrow: what stands under its perforation is one short line
    for (const foot of [t('foot.have', 99), t('foot.new'), t('foot.seal')]) ok(FontRu.measure(foot) <= PRIZE_SLIP.w - 12, `${lang}: "${foot}" is too long for the bottom of the slip beside a card`);
    for (const s of Object.keys(STAMPS).filter(s => !STAMPS[s].gold)) saidFits(lang, `a card stamped "${s}" by hand`, t('say.sealOpen', `${t('type.heal')} 12 «${t('stamp.' + s)}»`));
    for (const key of Object.keys(ru).filter(k => k.startsWith('prog.'))) for (const tr of Object.keys(ru).filter(k => k.startsWith('trait.'))) {
      saidFits(lang, `«${t(key)}» with its trait`, t('status.trait', t(key), t(tr)));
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
  const inFrame = b => b.x0 >= 0 && b.x1 <= SCREEN_W && b.y0 >= 12 && b.y1 <= SCREEN_H;
  const apart = (a, b) => a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0;

  // the hand: the number and the whole picture of every card are on screen; of a card lying under its
  // neighbour the strip, the number and a third of the picture still show
  let handTop = SCREEN_H, handBox = null;
  for (let n = 1; n <= 5; n++) for (let i = 0; i < n; i++) {
    const p = handPose(table.cam, i, n), b = box([[0.5, 0.5], [14.5, 0.5], [2, 18.25], [14, 18.25]].map(([x, y]) => facePx(p, x, y)));
    ok(b.x0 >= 0 && b.x1 <= SCREEN_W && b.y1 <= SCREEN_H + 3.5, `hand of ${n}: card ${i} is cut by the frame (${b.x0.toFixed(0)}..${b.x1.toFixed(0)}, down to ${b.y1.toFixed(0)})`);   // a row of the picture at most
    if (i + 1 < n) {
      const next = facePx(handPose(table.cam, i + 1, n), 0, 10)[0], own = facePx(p, 0, 10)[0], unit = (facePx(p, 15, 10)[0] - own) / 15;
      ok((next - own) / unit >= 9, `hand of ${n}: only ${((next - own) / unit).toFixed(1)} of 15 columns of card ${i} show`);
      ok(next - own >= FINGER, `hand of ${n}: ${(next - own).toFixed(0)} px of card ${i} show: too little for a finger`);
    }
    if (n === 5) { const c = cardBox(p); handTop = Math.min(handTop, c.y0); handBox = handBox ? box([[handBox.x0, handBox.y0], [handBox.x1, handBox.y1], [c.x0, c.y0], [c.x1, c.y1]]) : c; }
  }
  const one = cardBox(handPose(table.cam, 2, 5)), lifted = cardBox(handPose(table.cam, 2, 5, true));
  ok(one.x1 - one.x0 >= 40, `a card in the hand is only ${(one.x1 - one.x0).toFixed(0)} px wide`);
  ok(one.y0 - lifted.y0 >= 8, 'the card under the pointer hardly rises');
  console.log(`hand of 5: ${handBox.x0.toFixed(0)}..${handBox.x1.toFixed(0)} px, top at ${handTop.toFixed(0)} px, a card ${(one.x1 - one.x0).toFixed(0)} px wide, lifts ${(one.y0 - lifted.y0).toFixed(0)} px`);

  // places for your cards: on screen, clear of each other and of the hand
  const slotPose = [0, 1, 2, 3].map(k => ({ ...pose(`play_slot_${k}`), s: [PLAY, PLAY, PLAY] })), slots = slotPose.map(cardBox);
  slots.forEach((b, k) => {
    ok(inFrame(b), `place ${k + 1} is off screen`);
    ok(b.y1 <= handTop + 2, `the hand covers place ${k + 1} (${b.y1.toFixed(0)} against ${handTop.toFixed(0)} px)`);
    // a card on the table is a trapezium on screen: compare the near corners and the far corners, not the boxes
    if (k) for (const y of [0, 21]) ok(facePx(slotPose[k - 1], 15, y)[0] + 1 < facePx(slotPose[k], 0, y)[0], `places ${k} and ${k + 1} overlap`);
    ok(facePx(slotPose[k], 15, 0)[0] - facePx(slotPose[k], 0, 0)[0] >= FINGER, `a card in place ${k + 1} is too small for a finger`);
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
  const world = name => { const m = worldOf(name); return [m[12], m[13], m[14]]; };
  const things = ['btn_start', 'key_7', 'deck', 'tablo_norm_window', 'tablo_out_window', 'tablo_dnorm_window', 'tablo_dout_window',
                  'toggle_nut_0', 'toggle_nut_5', 'clipboard', 'reader_bezel', ...[0, 1, 2, 3, 4, 5, 6, 7].map(k => `route_lamp_${k}`)];
  for (const name of things) {
    const [x, y] = table.px(world(name));
    ok(x >= 4 && x <= SCREEN_W - 4 && y >= 14 && y <= SCREEN_H - 4, `${name} is off screen (${x.toFixed(0)}, ${y.toFixed(0)})`);
    ok(!(x > handBox.x0 - 2 && x < handBox.x1 + 2 && y > handBox.y0 - 2), `the hand covers ${name} (${x.toFixed(0)}, ${y.toFixed(0)})`);
  }
  const lamps = [0, 1, 2, 3, 4, 5, 6, 7].map(k => table.px(world(`route_lamp_${k}`)));
  lamps.forEach((p, k) => { if (k) ok(Math.hypot(p[0] - lamps[k - 1][0], p[1] - lamps[k - 1][1]) >= 5, `route lamps ${k - 1} and ${k} merge`); });
  console.log(`route: lamps from ${lamps[0].map(v => v.toFixed(0))} to ${lamps[7].map(v => v.toFixed(0))} px; start ${table.px(world('btn_start')).map(v => v.toFixed(0))}, deck ${table.px(world('deck')).map(v => v.toFixed(0))}`);
  ok(HAND.dist > 0.2, 'the hand is inside the near plane');

  // what a finger presses at the table is big enough for one, on screen, and the hand is not over it
  for (const name of ['btn_start', 'key_7', 'deck', 'clipboard']) {
    const b = screenBox(table, name), wide = b.x1 - b.x0, tall = b.y1 - b.y0;
    ok(wide >= FINGER && tall >= FINGER, `${name} is ${wide.toFixed(0)}x${tall.toFixed(0)} px: too small for a finger`);
    // the frame may shave a sliver off a thing as big as that, but its middle is a finger's half away from the edge
    ok(b.x0 >= -3 && b.x1 <= SCREEN_W + 3 && b.y0 >= 14 && (b.x0 + b.x1) / 2 >= FINGER / 2 + 4 && (b.x0 + b.x1) / 2 <= SCREEN_W - FINGER / 2 - 4, `${name} is cut by the frame (${b.x0.toFixed(0)}..${b.x1.toFixed(0)} px)`);
    ok(b.y1 <= handTop + 6, `the hand covers ${name} (down to ${b.y1.toFixed(0)} px, the hand from ${handTop.toFixed(0)})`);
    console.log(`${name}: ${b.x0.toFixed(0)}..${b.x1.toFixed(0)}, ${b.y0.toFixed(0)}..${b.y1.toFixed(0)} px`);
  }
  // the words the game writes on the button and on the key fit them
  for (const lang of ['ru', 'en']) {
    setLang(lang);
    const key = screenBox(table, 'key_7'), btn = screenBox(table, 'btn_start');
    ok(FontRu.measure(t('cap.discard')) <= key.x1 - key.x0 - 4, `${lang}: "${t('cap.discard')}" is wider than its key`);
    ok(FontRu.measureHeavy(t('cap.start'), 1) <= btn.x1 - btn.x0 - 12, `${lang}: "${t('cap.start')}" in the heavy face is wider than its button`);
  }
  setLang('ru');
  // the two stands read out whole under a finger: each is wide enough to hit
  for (const name of ['route_plate', 'toggle_plate']) {
    const b = screenBox(table, name);
    ok(b.x1 - b.x0 >= FINGER - 4 && b.y1 - b.y0 >= FINGER, `${name} is ${(b.x1 - b.x0).toFixed(0)}x${(b.y1 - b.y0).toFixed(0)} px: too small for a finger`);
    ok(b.x0 >= 0 && b.x1 <= SCREEN_W, `${name} is cut by the frame`);
  }

  // paper over the picture: every slip and stub is on the screen, a stub is tall enough to press, and a slip
  // and the stub under it do not overlap
  const papers = { PRIZE_SLIP, PRIZE_STUB, ASK_SLIP, ASK_STUB, DECK_STUB, PERK_SLIP, PERK_STUB, AWARD_SLIP, AWARD_STUB };
  for (const [name, b] of Object.entries(papers)) {
    ok(b.x >= 0 && b.x + b.w + 2 <= SCREEN_W && b.y >= 12 && b.y + b.h + 2 <= SCREEN_H, `${name} hangs off the screen`);
    if (name.endsWith('STUB')) ok(b.h >= FINGER && b.w >= 2 * FINGER, `${name} is ${b.w}x${b.h} px: too small for a finger`);
  }
  for (const [slip, stub] of [[PRIZE_SLIP, PRIZE_STUB], [ASK_SLIP, ASK_STUB], [PERK_SLIP, PERK_STUB], [AWARD_SLIP, AWARD_STUB]]) ok(slip.y + slip.h + 2 <= stub.y, 'a stub lies on the slip it belongs to');
  ok(AWARD_ROW_H >= FINGER && AWARD_ROW_Y >= 6 + 16 + 12 + 2 && AWARD_ROW_Y + AWARDS.length * AWARD_ROW_H <= AWARD_SLIP.y, `the rows of the awards are ${AWARD_ROW_H} px tall, or run into the line over them or the slip under them`);
  ok(AWARD_STUB.y + AWARD_STUB.h + 6 <= SCREEN_H - 6 - 30 - 8, 'the stub of the awards lies on the way back');
  ok(ROW_H >= 22 && ROW_Y + PERKS.length * ROW_H <= PERK_SLIP.y, `the rows of the personnel office are ${ROW_H} px tall, or run into the slip`);
  ok(PERK_STUB.y + PERK_STUB.h + 6 <= SCREEN_H - 6 - 30 - 8, 'the stub of the personnel office lies on the way back');
  // the card you won is held up beside its slip, not under it
  {
    const b = cardBox(heldPose(table.cam, PRIZE_HELD));
    ok(b.x0 >= 0 && b.x1 <= PRIZE_SLIP.x - 2 && b.y1 <= SCREEN_H, `the card you won is at ${b.x0.toFixed(0)}..${b.x1.toFixed(0)} px, down to ${b.y1.toFixed(0)}: off screen or under its slip`);
    ok(b.x1 - b.x0 >= 60, `the card you won is ${(b.x1 - b.x0).toFixed(0)} px wide: no bigger than one in the hand`);
  }
}

// 6 ── a finger
{
  const tap = (held, moved) => wasLook({ x: 0, y: 0, touch: true, held, moved });
  ok(!tap(0.08, 2) && !tap(LOOK_HOLD - 0.05, LOOK_MOVE - 2), 'a quick touch is taken for reading');
  ok(tap(LOOK_HOLD + 0.01, 0) && tap(0.05, LOOK_MOVE + 1), 'a finger kept down, or drawn aside, is taken for a press');
  ok(!wasLook({ x: 0, y: 0, touch: false }), 'a click of the mouse is taken for reading');
  ok(LOOK_HOLD >= 0.25 && LOOK_HOLD <= 0.45, `a finger has to stay ${LOOK_HOLD} s to read: a tap is that long, or nobody waits that long`);
  const scene = code[join('src', 'scenes', 'RoomScene.js')];
  ok(/if \(hit\.ask && !again\) return;/.test(scene) && /if \(!hit\?\.act \|\| look\) return;/.test(scene), 'the order of a touch has changed: read RoomScene #click and this check again');
  console.log(`finger: reads after ${LOOK_HOLD} s or ${LOOK_MOVE} px; presses ${FINGER} px and up`);
}

console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nall checks passed');
process.exit(failed ? 1 : 0);
