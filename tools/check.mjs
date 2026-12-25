// Checks that need no browser: run with `node tools/check.mjs` from the game folder.
//  1. every text key used in the code exists in both dictionaries, and the dictionaries match
//  2. every scene object the code asks for by name exists in art/room.glb
//  3. the supply cabinet: goods stand upright facing the camera; the fanned deck faces you and fits the frame
//  4. the cards: every kind has a face, a colour and a place in the write-off layout; the kinds that work together add up
//  5. the table as the player sees it: the hand is in the frame and every card of it can be told apart,
//     the places for cards, the machine's tray and the instruments are on screen and the hand covers none of them
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { quat, mat4 } from '../src/math/m4.js';
import { ru } from '../src/i18n/ru.js';
import { en } from '../src/i18n/en.js';
import { MODS, PERKS, TYPES, reading, tally, shopOffers, starterDeck } from '../src/game/Rules.js';
import { ICON, cardGeom, handPose, gridLayout, CARD_W, CARD_H, HAND } from '../src/game/CardMesh.js';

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
for (const m of room.matchAll(/\bm(?:aterials)?\.([a-z_]+)\b/g)) if (/^(lamp_|seg_|suit_|chrome|metal|paper|card|ink)/.test(m[1])) ok(mats.has(m[1]), `room.glb has no material "${m[1]}"`);
console.log(`scene: ${asked.size} objects, ${lights.size} lights, ${mats.size} materials looked up`);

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
for (const name of ['hatch_bell', 'hatch_reroll']) {
  const e = shop.onScreen(pose(name).t);
  ok(Math.abs(e.x) < 0.95 && Math.abs(e.y) < 0.95, `${name} is off screen`);
  console.log(`${name}: screen ${(e.x * 160 + 160).toFixed(0)}, ${(120 - e.y * 120).toFixed(0)} px`);
}
const facing = quat.multiply(shop.cam.rot, quat.fromAxisAngle([1, 0, 0], Math.PI / 2));
ok(dot(quat.rotate(facing, [0, 1, 0]), shop.fwd) < -0.99, 'fanned cards do not face you');
ok(dot(quat.rotate(facing, [0, 0, -1]), shop.up) > 0.99, 'fanned cards are not upright');
ok(dot(quat.rotate(facing, [1, 0, 0]), shop.right) > 0.99, 'fanned cards are mirrored');
const DIST = Number(room.match(/PILE_DIST = ([\d.]+)/)[1]), WIDTH = Number(room.match(/PILE_WIDTH = ([\d.]+)/)[1]);
for (const n of [9, 16, 17, 24, 27, 28, 36, 40]) {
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
