// A dry run of the machine room without a browser: `node tools/play.mjs` from the game folder.
// The real RoomScene runs against a WebGL that does nothing; a robot hovers and clicks where a player
// would (the positions come from the scene's own projection and picking) and the script checks where
// the cards end up: the hand held at the camera, the numbered places, the reader, the route lamps,
// the three face-down cards of a won shift, the supply hatch and the write-off grid. It cannot see a
// picture — only that the logic holds; but it reads every line of text the room draws and every paper
// tag it hangs on a thing, and it has a finger as well as a mouse: a touch that looks first and presses second.
// Between two shifts it stands in the corridor, reads the three doors and walks into one — and checks that
// the room behind it is done up for the program on the sign.
// It steps into the personnel office in the yard and reads the slip that says what a perk gives, and at the
// end it watches a turn being counted card by card and pays at the hatch with the coupons on the counter.
import { readFileSync } from 'node:fs';

globalThis.fetch = async url => {
  const data = readFileSync(url);
  return { ok: true, status: 200, text: async () => data.toString('utf8'), arrayBuffer: async () => data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) };
};
const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };

const { W, H, Renderer } = await import('../src/gfx/Renderer.js');
const { Scene3D }  = await import('../src/gfx/Scene3D.js');
const { loadGlb }  = await import('../src/gfx/Gltf.js');
const { RoomScene, PRIZE_SLIP } = await import('../src/scenes/RoomScene.js');
const { mat4 }     = await import('../src/math/m4.js');
const { handPose, gridLayout, CARD_W, CARD_H, HAND } = await import('../src/game/CardMesh.js');
const { starterDeck, SHIFTS, PRIZES, DOORS, TYPES } = await import('../src/game/Rules.js');
const { LOOKS }    = await import('../src/game/Looks.js');
const { FontRu }   = await import('../src/gfx/FontRu.js');
const { Tip, tipOf } = await import('../src/gfx/Tip.js');
const { ru }       = await import('../src/i18n/ru.js');
const { en }       = await import('../src/i18n/en.js');
void Renderer;

// every line of text drawn in the last frame, with the row it was drawn on
let lines = [], tips = [], sheets = [], slips = [], onPaper = false;
const drawText = FontRu.drawText;
FontRu.drawText = (renderer, text, x, y, ...rest) => { lines.push({ text, x, y, onPaper }); return drawText(renderer, text, x, y, ...rest); };
// …and every tag and every sheet of paper, with the thing the tag hangs on
const drawTip = Tip.draw, drawSheet = Tip.sheet, drawSlip = Tip.slip;
Tip.slip = (renderer, tip, box) => { slips.push({ tip, box }); onPaper = true; drawSlip.call(Tip, renderer, tip, box); onPaper = false; };
Tip.draw = (renderer, tip, anchor, k) => { tips.push({ tip, anchor, at: Tip.place(tip, anchor) }); onPaper = true; drawTip.call(Tip, renderer, tip, anchor, k); onPaper = false; };
Tip.sheet = (renderer, sheet, k) => { sheets.push(sheet); onPaper = true; drawSheet.call(Tip, renderer, sheet, k); onPaper = false; };
const RARE_NAMES = Object.keys(TYPES).filter(k => TYPES[k].rare).map(k => ru['type.' + k]);

// a WebGL where every call succeeds and draws nothing
const gl = new Proxy({}, {
  get: (_, k) => (k === 'getShaderParameter' || k === 'getProgramParameter' ? () => true
                : typeof k === 'string' && /^[A-Z][A-Z_0-9]*$/.test(k) ? 0 : () => ({})),
});
/** The overlay half of the renderer is real, so the texts and particles are really drawn. */
const screen = {
  gl, pixels: new Uint8Array(W * H * 4),
  countDraw() {}, begin3D() {}, end3D() {},
  clear(r = 0, g = 0, b = 0, a = 255) { for (let i = 0; i < W * H; i++) this.pixels.set([r, g, b, a], i * 4); },
  setPixel(x, y, r, g, b, a = 255) { if (x >= 0 && x < W && y >= 0 && y < H) this.pixels.set([r, g, b, a], (y * W + x) * 4); },
  fillRect(x, y, w, h, r, g, b, a = 255) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.setPixel(i, j, r, g, b, a); },
};
await Scene3D.init(gl);
const room = await loadGlb('art/room.glb'), hall = await loadGlb('art/hall.glb');

let s3 = null, corridor = null;                  // the scenes the room builds for itself: the room and the corridor outside it
const updateWorld = Scene3D.prototype.updateWorld;
Scene3D.prototype.updateWorld = function () { if (this.has('door_0')) corridor = this; else s3 = this; return updateWorld.call(this); };
const PROGRAMS = Object.keys(LOOKS), nameOf = id => ru['prog.' + id];

let failed = 0, checks = 0;
const ok = (cond, what) => { checks++; if (!cond) { failed++; console.log('FAIL', what); } };
const U = CARD_W / 15;

/** One game in the room, with the robot's hands on it. */
function open(debug = {}, { order = false, runs = 0, save = null } = {}) {
  store.clear();
  if (runs || save) store.set('tiny-third-shift/save-v1', JSON.stringify({ runs, ...save }));
  let clicks = [];
  const pointer = { inside: false, x: 0, y: 0, touch: false, down: false, consumeClick() {}, takeClicks() { const c = clicks; clicks = []; return c; } };
  const left = [];
  const ctx = { renderer: screen, pointer, assets: { room, hall }, debug: { foeHp: 0, hp: 0, shift: 0, seniority: 0, trait: '', deck: '', shop: false, prog: '', ...debug },
                sfx: new Proxy({}, { get: () => () => {} }), voice: { say() {} }, goto: (...a) => left.push(a) };
  lines = [];
  const scene = new RoomScene(ctx);
  scene.init();
  const tray = s3.pose('foe_slot').t, onTray = n => Math.hypot(n.t[1] - tray[1], n.t[2] - tray[2]) < 0.05;   // a card off the tray is one held up
  const g = {
    scene, left, s3,
    step(sec) { for (let i = 0; i < Math.round(sec * 60); i++) { scene.update(1 / 60); if (i % 5 === 0) scene.render(screen); } lines = []; tips = []; sheets = []; slips = []; scene.render(screen); },
    /** What the room says: the tag of the thing pointed at, the line at the top, the status bar, and everything else. */
    tip() { return tips[0]?.tip ?? slips[0]?.tip ?? null; },         // a tag hung on a thing — or, with none out, the slip that lies by the prize card
    tagAt() { return tips[0]?.at ?? null; },
    /** The tag read as one line: «РАЗРЯД 4: НАНОСИТ 4 УРОНА». */
    hint() { const p = g.tip(); return !p ? '' : (p.title ? p.title + (p.num === '' || p.num === undefined ? '' : ' ' + p.num) + ': ' : '') + (p.text ?? ''); },
    sheet() { return sheets[0] ?? null; },
    said() { return lines.find(l => l.y === 14 && !l.onPaper)?.text ?? ''; },
    status() { return lines.find(l => l.y === 2 && !l.onPaper)?.text ?? ''; },
    texts() { return lines.filter(l => !l.onPaper).map(l => l.text); },
    /** The cards a beaten program has dropped, left to right. */
    prizes() { return g.s3.nodesWith('prize_').filter(n => n.visible).sort((a, b) => a.t[0] - b.t[0]); },
    /** The prize cards that lie on the tray, left to right, and the one held up to your eyes: the one you picked. */
    lying() { return g.prizes().filter(onTray); },
    mine() { return g.prizes().find(n => !onTray(n)) ?? null; },
    /** Pick a face-down prize and wait for it to come up and for the other two to turn over; then put it into the deck. */
    pick(n) { g.click(g.onCard(n, 7.5, 10.5), 0.2); g.away(); g.step(1.4); return g.mine(); },
    keep() { g.click(TAKE, 0.2); g.away(); g.step(0.8); },
    /** The names of the held cards, left to right, read off the hint line. */
    names() { const out = g.held().map(c => { g.hover(g.onCard(c)); g.step(0.1); return g.tip()?.title ?? ''; }); g.away(); g.step(0.5); return out; },
    px(p) { const m = g.s3.viewProj, w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
            return [Math.round(((m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w * 0.5 + 0.5) * W), Math.round((0.5 - (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w * 0.5) * H)]; },
    /** The pixel of a point of a card's face: x from its left edge, y down from its top, in card "pixels". */
    onCard(node, x = 3.5, y = 4) { return g.px(mat4.transformPoint(node.world, [(x - 7.5) * U, 0, (y - 10.5) * U])); },
    at(name) { const w = g.s3.node(name).world; return g.px([w[12], w[13], w[14]]); },
    hover([x, y]) { pointer.touch = false; pointer.inside = true; pointer.x = x; pointer.y = y; },
    away() { pointer.touch = false; pointer.inside = false; },
    click([x, y], wait = 0.5) { pointer.touch = false; clicks.push({ x, y, touch: false }); g.step(wait); },
    /** A finger: it lands, lifts, and stays where it was. */
    tap([x, y], wait = 0.5) { pointer.touch = true; pointer.inside = true; pointer.x = x; pointer.y = y; clicks.push({ x, y, touch: true }); g.step(wait); },
    /** The corridor: is it on the screen, which doors are open (their lamps burn), where a door is, and a walk through one. */
    inHall() { return g.status().includes(ru['status.hall']); },
    doors() { return [...Array(DOORS).keys()].filter(k => g.hall.node(`door_lamp_${k}`).override === g.hall.materials.bulb); },
    hpx(p) { const m = g.hall.viewProj, w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
             return [Math.round(((m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w * 0.5 + 0.5) * W), Math.round((0.5 - (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w * 0.5) * H)]; },
    onDoor(k) { const a = g.hall.node(`door_${k}_leaf`).aabb, mid = [0, 1, 2].map(i => (a.min[i] + a.max[i]) / 2); return g.hpx(mat4.transformPoint(g.hall.node(`door_${k}_leaf`).world, mid)); },
    onSign(k) { const w = g.hall.node(`door_sign_${k}`).world; return g.hpx([w[12], w[13], w[14]]); },
    /** The program on the sign of door k, by its id; '' if nothing is written there. */
    signOf(k) { const [x, y] = g.onSign(k), l = lines.find(q => !q.onPaper && Math.abs(q.y - (y - 3)) <= 1 && Math.abs(q.x + FontRu.measure(q.text) / 2 - x) <= 2); return PROGRAMS.find(id => nameOf(id) === l?.text) ?? ''; },
    enter(k) { g.click(g.onDoor(k), 0.2); g.away(); g.step(4.5); },
    cards() { return g.s3.nodesWith('card_').filter(n => n.visible); },
    held() { return g.cards().filter(n => n.tint[3] > 0.5).sort((a, b) => a.t[0] - b.t[0]); },
    placed() { return g.cards().filter(n => n.tint[3] <= 0.5).sort((a, b) => a.t[0] - b.t[0]); },
  };
  g.s3 = s3;
  g.hall = corridor;
  // a first night opens with the order held up to your eyes; unless that is what is being looked at, put it down
  g.step(0.4);
  if (!order && g.sheet()) g.click([160, 120], 0.1);
  return g;
}
/** Beside a prize card that is held up: the stub that files it on the left, the slip that says what it is on the right. */
const TAKE = [80, H - 55], ON_SLIP = [250, 190];
const near = (a, b, eps = 0.002) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < eps;

try {
  // ── 1. a turn at the table ──────────────────────────────────────────────
  {
    const g = open(), cam = g.s3.camera('Cam_console');
    const inHand = (n, what) => {
      const held = g.held();
      ok(held.length === n, `${what}: ${held.length} cards in the hand, not ${n}`);
      held.forEach((c, i) => {
        const to = handPose(cam, i, held.length);
        ok(near(c.t, to.t), `${what}: card ${i} of the hand is not in its place`);
        ok(Math.abs(c.s[0] - HAND.scale) < 0.01 && c.tint[3] > 0.99, `${what}: card ${i} of the hand is not full size and lit`);
        const [x, y] = g.onCard(c);
        ok(x > 0 && x < W && y > 0 && y < H, `${what}: the number of card ${i} is off screen`);
      });
    };
    const onTable = (n, what) => {
      const placed = g.placed();
      ok(placed.length === n, `${what}: ${placed.length} cards on the table, not ${n}`);
      placed.forEach((c, i) => {
        const slot = g.s3.pose(`play_slot_${i}`);
        ok(near(c.t, slot.t), `${what}: card ${i} is not in place ${i + 1}`);
        ok(Math.abs(c.s[0] - 1.6) < 0.01 && c.tint[3] < 0.01, `${what}: card ${i} on the table still shines or has the wrong size`);
      });
    };

    g.step(3);
    inHand(5, 'dealt');
    onTable(0, 'dealt');
    ok(g.s3.nodesWith('foe_').some(n => n.visible), 'the machine has laid out nothing');
    ok(g.s3.nodesWith('rack_reel_').length >= 4 && g.s3.nodesWith('rack_lamp_').length >= 10, 'the racks are missing');

    // the card under the pointer rises out of the hand, and the hint line says what it is
    const third = g.held()[2];
    g.hover(g.onCard(third));
    g.step(0.6);
    ok(near(third.t, handPose(cam, 2, 5, true).t), 'the card under the pointer did not rise');
    ok(g.tip()?.title === ru['type.' + 'atk'] || Object.keys(TYPES).some(k => ru['type.' + k] === g.tip()?.title), 'no tag for the card under the pointer');
    ok(/^\S+ - \S/.test(g.tip()?.foot ?? '') && g.tip().foot === ru['tip.click'].replace('{0}', ru['do.play']), `the tag of a card in the hand ends with "${g.tip()?.foot}"`);
    const tag = g.tagAt();
    ok(tag && tag.above && tag.y + tag.h <= g.onCard(third, 7.5, 0)[1] && tag.y >= 12, 'the tag covers the card it is about, or the status bar');
    ok(tag && tag.x >= 0 && tag.x + tag.w <= W, 'the tag of a card runs off the screen');
    g.away();
    g.step(0.6);
    inHand(5, 'pointer away');

    // every card of the hand answers to a click on its number, even under its neighbour
    // …going right, going left, and straight after its neighbour has risen over it
    const numbers = g.held().map(c => g.onCard(c));
    for (const i of [0, 1, 2, 3, 4, 3, 2, 1, 0]) {
      g.hover(numbers[i]);
      g.step(0.5);
      const up = g.held().filter(c => c.t[1] > handPose(cam, 0, 1).t[1] + 0.02);
      ok(up.length === 1 && near(up[0].t, handPose(cam, i, 5, true).t, 0.004), `card ${i} of the hand cannot be pointed at`);
    }
    // the part of the risen card that sticks out above the hand still belongs to it
    g.hover(g.onCard(g.held()[0], 7.5, 1.5));
    g.step(0.5);
    ok(near(g.held()[0].t, handPose(cam, 0, 5, true).t, 0.004), 'the risen card drops when the pointer goes up it');
    g.away();
    g.step(0.5);

    g.click(g.onCard(g.held()[0]));
    inHand(4, 'one played'); onTable(1, 'one played');
    g.click(g.onCard(g.held()[3]));
    inHand(3, 'two played'); onTable(2, 'two played');
    g.click(g.onCard(g.held()[1]));
    inHand(3, 'a third refused'); onTable(2, 'a third refused');          // two cards a turn until a module is bought

    const second = g.placed()[1];
    g.click(g.onCard(g.placed()[0], 7.5, 10.5));                           // take the first one back
    g.away();
    g.step(0.3);
    inHand(4, 'one taken back'); onTable(1, 'one taken back');
    ok(g.placed()[0] === second, 'the second card did not move up to place 1');

    g.click(g.onCard(g.held()[0]));
    onTable(2, 'two again');
    const before = g.cards().length;
    g.click(g.at('btn_start'), 0.2);
    g.step(9);
    inHand(5, 'next turn'); onTable(0, 'next turn');
    ok(before === 5 && g.cards().length === 5, 'played cards were left lying about');

    g.click(g.onCard(g.held()[4]));
    onTable(1, 'before a discard');
    g.click(g.at('key_7'), 0.2);
    g.step(2.5);
    inHand(5, 'after a discard'); onTable(0, 'after a discard');

    // the hint line answers for the things around the table too
    for (const name of ['route_lamp_0', 'route_lamp_7', 'play_mark_3', 'phone_body', 'glamp_shade', 'pennant', 'foe_ledge', 'deck', 'tablo_out_window']) {
      g.hover(g.at(name));
      g.step(0.1);
      const p = g.tip(), at = g.tagAt();
      ok(p && (p.text || p.title), `nothing is said about ${name}`);
      ok(at && at.x >= 0 && at.x + at.w <= W && at.y >= 12 && at.y + at.h <= H, `the tag of ${name} runs off the screen`);
    }
    g.away();
    // dust in the lamp light is drawn
    let dust = 0;
    for (let i = 0; i < W * H; i++) if (screen.pixels[i * 4] === 255 && screen.pixels[i * 4 + 1] === 214 && screen.pixels[i * 4 + 2] === 150) dust++;
    ok(dust >= 5, `only ${dust} specks of dust in the light`);
    console.log(`turn: dealt, pointed, played, taken back, launched, discarded - ${dust} specks of dust in the light`);
  }

  // ── 2. a shift won: the route, the hatch, the next shift ────────────────
  {
    const g = open({ foeHp: 1, deck: 'atk9,atk8,atk7' }), m = g.s3.materials;
    g.step(3);
    ok(g.s3.node('play_mark_2').tint[0] < 0.5 && g.s3.node('play_mark_1').tint[0] === 1, 'places 3 and 4 are not dimmed');
    const lamp = k => g.s3.node(`route_lamp_${k}`).override;
    const blinks = k => { const seen = new Set(); for (let i = 0; i < 8; i++) { g.step(0.15); seen.add(lamp(k)); } return seen.has(m.lamp_amber) && seen.has(m.lamp_off); };
    ok(blinks(0), 'the lamp of the first shift does not blink');
    ok(lamp(1) === m.lamp_off, 'a shift ahead is already lit');
    g.click(g.onCard(g.held()[0]));
    g.click(g.at('btn_start'), 0.2);
    g.step(7);
    ok(lamp(0) === m.lamp_green, 'a shift won is not green on the route');
    ok(g.cards().length === 0, 'cards are still held after the shift was won');

    // the beaten program drops three cards face down on its tray
    const tray = g.s3.pose('foe_slot'), cam = g.s3.camera('Cam_console');
    let prizes = g.prizes();
    ok(prizes.length === PRIZES, `${prizes.length} cards dropped by the beaten program, not ${PRIZES}`);
    prizes.forEach((n, i) => ok(near(n.t, [tray.t[0] + (i - 1) * 0.24, tray.t[1], tray.t[2]]), `prize ${i} does not lie on the tray`));
    ok(g.said() === ru['say.prize'], `the prize is announced as "${g.said()}"`);
    ok(!g.s3.nodesWith('offer_').some(n => n.visible), 'the hatch opened before a prize was taken');
    for (const n of prizes) {
      const rest = [...n.t];
      g.hover(g.onCard(n, 7.5, 10.5));
      g.step(0.5);
      ok(g.hint() === ru['hint.prize'] && g.tip().title === tipOf(ru['hint.prize']).title, `a face-down prize says "${g.hint()}"`);
      ok(g.tip().foot === ru['tip.click'].replace('{0}', ru['do.pick']), `the tag of a face-down prize ends with "${g.tip().foot}"`);
      ok(Math.hypot(n.t[0] - rest[0], n.t[1] - rest[1], n.t[2] - rest[2]) > 0.02, 'the prize under the pointer does not come up');
      ok(g.prizes().filter(o => o !== n).every(o => near(o.t, [o.t[0], tray.t[1], tray.t[2]])), 'a prize rose without the pointer on it');
    }
    // one of the three is yours, picked blind. The right one: it comes up to your eyes, the other two turn over where they lie
    const up = g.pick(prizes[2]), shown = g.lying();
    ok(up && shown.length === PRIZES - 1, `after picking one: ${up ? 1 : 0} held up, ${shown.length} on the tray`);
    ok(up && near(up.t, handPose(cam, 0, 1, true).t, 0.004), 'the card you picked is not held up to your eyes');
    ok(shown.every(n => near(n.t, [n.t[0], tray.t[1], tray.t[2]]) && near(n.r, tray.r, 0.01)), 'the two you did not pick do not lie flat on the tray');
    ok(shown.every(n => n.tint[0] < 0.8) && up.tint[0] === 1, 'the two you did not pick are as bright as yours');
    const what = g.hint(), names = new Set([g.tip()?.title]);
    ok(/^[А-Я]+( \d+)?: \S/.test(what), `nothing is said about the card you picked: "${what}"`);
    ok(g.tip()?.foot === ru['foot.new'] || g.tip()?.foot?.startsWith(ru['foot.have'].split('{')[0]), `the tag of the card held up ends with "${g.tip()?.foot}"`);
    ok(g.said() === ru['say.prizeOpen'].replace('{0}', what.split(':')[0]), `over the card held up the room says "${g.said()}"`);
    ok(g.texts().filter(x => x === ru['prize.take']).length === 1, 'not exactly one stub beside the card');
    // what the card is lies on a slip beside it, and neither the slip nor the stub covers the two cards on the tray
    const corners = n => [[0, 0], [15, 0], [0, 21], [15, 21]].map(([u, v]) => g.onCard(n, u, v));
    const low = Math.max(...shown.flatMap(n => corners(n).map(p => p[1]))), cardBox = corners(up);
    ok(slips.length === 1 && slips[0].box === PRIZE_SLIP && tips.length === 0, `${slips.length} slips and ${tips.length} tags out with the pointer on nothing`);
    ok(PRIZE_SLIP.y > low && H - 70 > low, `the slip or the stub lies over the cards on the tray (they reach ${low} px down)`);
    ok(PRIZE_SLIP.x > Math.max(...cardBox.map(p => p[0])), 'the slip lies over the card it is about');
    // the other two say what they were and whose they are; a press on them takes nothing
    for (const n of shown) {
      g.hover(g.onCard(n, 7.5, 10.5));
      g.step(0.2);
      names.add(g.tip()?.title);
      ok(g.tip()?.foot === ru['foot.missed'], `the tag of a card you did not pick ends with "${g.tip()?.foot}"`);
      g.click(g.onCard(n, 7.5, 10.5), 0.3);
      ok(g.mine() === up && g.lying().length === PRIZES - 1, 'a card you did not pick could be taken');
    }
    ok(names.size === PRIZES, `the three prizes are not three different kinds: ${[...names]}`);
    g.click([300, 60], 0.3);                                                    // a press past the stub is no answer
    g.click(ON_SLIP, 0.3);                                                      // and there is nothing to refuse it with
    ok(g.mine() === up && g.lying().length === PRIZES - 1, 'a press past the stub settled the card');
    g.hover(TAKE);
    g.step(0.1);
    ok(g.tip()?.title === names.values().next().value, 'the tag of the card went away with the pointer on the stub');
    g.keep();
    ok(g.said() === ru['say.prizeTaken'].replace('{0}', what.split(':')[0]), `after the stub the room says "${g.said()}"`);
    ok(!g.s3.nodesWith('offer_').some(n => n.visible), 'the hatch opened before the cards were gone');
    g.step(4);
    ok(g.prizes().length === 0, 'the prize cards are still there after the hatch opened');

    const offers = g.s3.nodesWith('offer_').filter(n => n.visible);
    ok(offers.length === 4, `${offers.length} goods behind the shutter, not 4`);
    ok(g.cards().length === 0, 'cards are still held while the hatch is open');
    g.click(g.at('hatch_bell'), 0.2);
    g.step(3);
    // the hatch closed: you are out in the corridor, and behind each of the three doors is a program of its own
    ok(g.inHall() && g.said() === ru['say.hall'], `after the hatch: "${g.status()}" / "${g.said()}"`);
    ok(g.status().includes(ru['status.shift'].replace('{0}', 2).replace('{1}', SHIFTS)), `the corridor does not say which shift is next: "${g.status()}"`);
    ok(g.held().length === 0 && !g.texts().some(x => /^[+-]\d/.test(x)), 'the table shows through into the corridor');
    const open3 = g.doors(), signs = open3.map(k => g.signOf(k));
    ok(open3.length === DOORS && new Set(signs).size === DOORS && signs.every(Boolean), `${open3.length} doors open, their signs: ${signs.join(', ')}`);
    ok(signs.every(id => ['inspection', 'layoffs', 'crunch'].includes(id)), `a program that wears you down is behind a door of the second shift: ${signs}`);
    for (const k of open3) {
      const leaf = g.hall.node(`door_${k}_leaf`), [sx] = g.onSign(k), [dx, dy] = g.onDoor(k);
      ok(Math.abs(sx - dx) < 9 && dy > g.onSign(k)[1] + 30, `the sign of door ${k} is not over it (${sx} and ${dx})`);
      ok(near(leaf.override.color, LOOKS[signs[k]].door), `door ${k} is not painted the colour of the room behind it`);
      for (const at of [g.onDoor(k), g.onSign(k)]) {
        g.hover(at);
        g.step(0.3);
        const tip = g.tip();
        ok(tip?.title === `«${nameOf(signs[k])}»` && /\d+-\d+/.test(tip.text) && tip.text.split('\n').length === 2, `door ${k} says "${g.hint()}"`);
        ok(tip?.foot === ru['tip.click'].replace('{0}', ru['do.enter']), `the tag of door ${k} ends with "${tip?.foot}"`);
        ok(g.tagAt().y >= 23 && g.tagAt().y + g.tagAt().h <= H, `the tag of door ${k} hangs off the screen or over the top line: ${JSON.stringify(g.tagAt())}`);
      }
    }
    // every program's name, in either language, fits the plate it is written on
    {
      const n = g.hall.node('door_sign_1'), a = n.aabb, xs = [a.min, a.max].map(c => g.hpx(mat4.transformPoint(n.world, c))[0]), plate = Math.abs(xs[1] - xs[0]);
      for (const id of PROGRAMS) for (const d of [ru, en]) ok(FontRu.measure(d['prog.' + id]) <= plate - 4, `"${d['prog.' + id]}" is wider than the sign it is written on (${plate} px)`);
      ok(new Set(open3.map(k => g.onSign(k)[1])).size === 1 && g.onSign(1)[1] > 30, `the signs do not hang in one row under the top line: ${open3.map(k => g.onSign(k))}`);
    }
    g.click([g.onDoor(0)[0] + 50, g.onDoor(0)[1]], 0.4);                         // the wall between two doors is no door
    ok(g.inHall() && g.doors().length === DOORS, 'a press on the wall led somewhere');
    const picked = signs[2], look = LOOKS[picked];
    g.click(g.onDoor(2), 0.3);
    g.step(0.5);
    ok(Math.abs(g.hall.node('door_2').r[1]) > 0.5 && Math.abs(g.hall.node('door_1').r[1]) < 0.01, 'the door you pressed did not swing in, or another did');
    g.away();
    g.step(4);
    ok(!g.inHall() && g.status().includes(`«${nameOf(picked)}»`), `behind the door of "${picked}" the status reads "${g.status()}"`);
    ok(g.held().length >= 4, 'no hand in the room behind the door');             // four with a program that cuts the hand
    ok(lamp(0) === m.lamp_green && blinks(1), 'the route did not move on to the second shift');
    // the room is done up for the program: cloth, paint, wood, the lamp in the corner — and the machine itself
    const worn = key => g.s3.nodesWith('acc_' + key).every(n => n.visible === look.extra.includes(key)) && g.s3.nodesWith('acc_' + key).length > 0;
    ok(near(g.s3.node('desk_baize').override.color, look.baize) && near(g.s3.node('foe_ledge_felt').override.color, look.baize), 'the cloth is not the colour of this room');
    ok(near(g.s3.node('wall_back_lo').override.color, look.wall) && near(g.s3.node('desk_top').override.color, look.wood), 'the walls or the table are not this room\'s');
    ok(Math.abs(g.s3.node('machine').s[0] - look.wide) < 1e-6 && g.s3.nodesWith('mouth_lamp_').filter(n => n.visible).length === look.mouth, 'the machine is not built the way of this program');
    ok(['visor', 'third', 'horns'].every(worn), `the machine of "${picked}" wears the wrong parts`);
    g.hover(g.at('route_lamp_1'));
    g.step(0.2);
    ok(g.tip()?.title === `«${nameOf(picked)}»`, `the route says the second shift is "${g.hint()}"`);
    g.hover(g.at('route_lamp_3'));
    g.step(0.2);
    ok(g.tip()?.title === ru['route.unknown'] && g.tip().num === `4/${SHIFTS}`, `a shift whose door is not picked yet says "${g.hint()}"`);
    g.hover(g.at(`route_lamp_${SHIFTS - 1}`));
    g.step(0.2);
    ok(g.tip()?.title === `«${ru['prog.committee']}»`, `the last lamp of the route says "${g.hint()}"`);
    g.away();
    g.hover(g.at('deck'));
    g.step(0.2);
    ok(g.tip()?.num === 7 && g.tip().title === tipOf(ru['hint.deck']).title, `six cards and the prize make seven, but the deck says "${g.hint()}"`);
    console.log(`shift won: route lamp green, one prize of three picked blind (${what.split(':')[0]}; shown: ${[...names].slice(1).join(', ')}), hatch opened and closed`);
    console.log(`corridor: doors ${signs.map(nameOf).join(', ')}; walked into "${nameOf(picked)}", its room and machine are its own; second shift dealt`);
  }

  // ── 3. a shift lost ─────────────────────────────────────────────────────
  {
    const g = open({ hp: 1, foeHp: 99, deck: 'heal1,heal2,heal1' }), m = g.s3.materials;
    g.step(3);
    for (let turn = 0; turn < 12 && !g.s3.node('reprimand_0').visible; turn++) {
      if (g.held().length) g.click(g.onCard(g.held()[0]));
      g.click(g.at('btn_start'), 0.2);
      g.step(9);
    }
    ok(g.s3.node('reprimand_0').visible, 'no reprimand after a lost shift');
    ok(g.s3.node('route_lamp_0').override === m.lamp_red, 'a shift lost is not red on the route');
    g.step(4);
    ok(g.inHall() && g.doors().length === DOORS && !g.s3.nodesWith('offer_').some(n => n.visible), 'a lost shift does not lead out into the corridor past the hatch');
    g.enter(1);
    ok(!g.inHall() && g.held().length >= 4, 'no hand in the shift after a lost one');
    console.log('shift lost: reprimand on the clipboard, route lamp red, out into the corridor, next shift dealt');
  }

  // ── 4. the hatch: writing a card off ────────────────────────────────────
  {
    const g = open({ shop: true }), deck = starterDeck({}).length;
    g.step(3);
    const offers = g.s3.nodesWith('offer_').filter(n => n.visible);
    ok(offers.length === 4, `${offers.length} goods behind the shutter, not 4`);
    g.click(g.at(offers[3].name), 0.4);
    const pile = g.s3.nodesWith('pile_');
    ok(pile.length === deck, `${pile.length} cards laid out for a write-off, the deck has ${deck}`);
    const { scale } = gridLayout(deck, 0.96);
    ok(pile.every(n => Math.abs(n.s[0] - scale) < 1e-6), 'the cards of the grid have the wrong size');
    const boxes = pile.map(n => [g.onCard(n, 0, 0), g.onCard(n, 15, 21)]);
    ok(boxes.every(([a, b]) => a[0] >= 0 && b[0] <= W && a[1] >= 22 && b[1] <= H - 36), 'the grid does not fit between the title and the buttons');
    ok(boxes.every(([a, b]) => b[0] - a[0] >= 24), 'the cards of the grid are too small to read');
    const home = [...pile[5].t];
    g.click(g.onCard(pile[5], 7.5, 10.5), 0.2);
    ok(!near(pile[5].t, home, 0.01), 'a card of the grid cannot be pulled out');
    g.click([233, H - 27], 0.3);
    ok(g.s3.nodesWith('pile_').length === 0, 'the grid stays after cancelling');
    console.log(`hatch: 4 goods, write-off grid of ${deck} cards ${boxes[0][1][0] - boxes[0][0][0]} px wide, pulled out, cancelled`);
  }

  // ── 5. a whole quarter on fast forward: nothing throws from the first shift to the commission ──
  {
    const g = open({ foeHp: 1, deck: 'atk9,atk8,atk7' });
    g.step(3);
    const hatchOpen = () => g.s3.nodesWith('offer_').some(n => n.visible);
    let hatches = 0, turns = 0, prizes = 0, halls = 0;
    const kinds = new Set(), met = [], status = () => g.status().match(/«(.+)»/)?.[1];
    while (!g.left.length && turns++ < 160) {
      if (g.inHall()) {                                                          // the corridor: read the signs, walk into one of the rooms
        const open = g.doors(), signs = open.map(k => g.signOf(k)), last = halls === SHIFTS - 2;
        ok(open.length === (last ? 1 : DOORS) && signs.every(Boolean) && new Set(signs).size === open.length, `corridor ${halls + 1}: doors ${open} with signs ${signs}`);
        ok(!signs.some(id => met.includes(id)), `corridor ${halls + 1}: a program already met is behind a door again (${signs}; met ${met})`);
        if (last) {
          ok(signs[0] === 'committee' && open[0] === 1 && g.said() === ru['say.hallLast'], `the last corridor: door ${open[0]} with "${signs[0]}", "${g.said()}"`);
          g.hover(g.onDoor(0));
          g.step(0.3);
          ok(g.tip()?.title === tipOf(ru['hint.doorShut']).title && !g.tip().foot, `a shut door says "${g.hint()}" / "${g.tip()?.foot}"`);
          g.click(g.onDoor(0), 0.5);
          ok(g.inHall(), 'a shut door let you in');
          ok(g.signOf(0) === '' && g.signOf(2) === '', 'a shut door has a program on its sign');
        }
        const k = open[halls % open.length], id = signs[halls % open.length];
        g.enter(k);
        ok(!g.inHall() && status() === nameOf(id), `walked into "${id}", but the status reads "${g.status()}"`);
        ok(near(g.s3.node('desk_baize').override?.color ?? LOOKS.ledger.baize, LOOKS[id].baize), `the room of "${id}" is not done up for it`);
        met.push(id);
        halls++;
        continue;
      }
      if (g.prizes().length) {                                                   // a prize: pick one of the three, it goes into the deck
        prizes++;
        ok(g.pick(g.prizes()[prizes % PRIZES]), 'a prize cannot be picked');
        kinds.add(g.tip()?.title);
        g.keep();
        ok(!g.prizes().length, 'a prize is still on the tray after yours went into the deck');
        g.step(4);
        continue;
      }
      if (hatchOpen()) { hatches++; g.click(g.at('hatch_bell'), 0.2); g.step(3); continue; }
      if (!g.held().length) { g.click([160, 8], 0.3); g.step(1); continue; }       // between shifts, or the quarter is over
      for (let k = 0; k < 2 && g.held().length; k++) g.click(g.onCard(g.held()[0]));
      g.click(g.at('btn_start'), 0.2);
      g.step(10);
    }
    ok(g.left.length === 1, `the quarter never ended (${hatches} hatches, ${turns} turns)`);
    ok(hatches === SHIFTS - 1, `the hatch opened ${hatches} times in a quarter of ${SHIFTS} shifts`);
    ok(prizes === SHIFTS - 1, `${prizes} prizes in a quarter of ${SHIFTS} shifts`);
    ok(halls === SHIFTS - 1 && new Set(met).size === SHIFTS - 1, `${halls} corridors in a quarter of ${SHIFTS} shifts; met ${met}`);
    const lit = [...Array(SHIFTS).keys()].filter(k => g.s3.node(`route_lamp_${k}`).override === g.s3.materials.lamp_green).length;
    ok(lit === SHIFTS, `${lit} of ${SHIFTS} route lamps are green after a quarter won`);
    console.log(`quarter: ${SHIFTS} shifts in ${turns} turns, ${prizes} prizes (${[...kinds].join(', ')}), ${hatches} visits to the hatch, back to the personnel office`);
    console.log(`  rooms walked into: ledger, ${met.join(', ')}`);
  }

  // ── 6. the prize late in the quarter, with a rare card in it ────────────
  {
    const random = Math.random;
    // the dice fall so that one of the three is rare. Whichever you pick, that one is yours and the other two are shown
    const picked = [];
    for (let k = 0; k < PRIZES; k++) {
      Math.random = () => 0.01;
      const g = open({ prize: true, shift: 6 });
      g.step(1.5);
      Math.random = random;
      const prizes = g.prizes();
      ok(prizes.length === PRIZES, `the shortcut dealt ${prizes.length} prizes`);
      g.hover(g.onCard(prizes[0], 7.5, 10.5));
      g.step(0.3);
      ok(g.hint() === ru['hint.prize'], 'a rare card can be told from its back');
      ok(g.pick(prizes[k]), 'a prize cannot be picked');
      const name = g.tip()?.title, rare = RARE_NAMES.includes(name), seen = [name];
      ok(g.said().startsWith(ru['say.prizeRare'].split('{')[0]) === rare, `"${g.said()}" for a card that is ${rare ? '' : 'not '}rare`);
      ok(!!g.tip()?.rare === rare, `the tag of ${name} is ${g.tip()?.rare ? '' : 'not '}on black stock`);
      for (const n of g.lying()) {
        g.hover(g.onCard(n, 7.5, 10.5));
        g.step(0.2);
        seen.push(g.tip()?.title);
        ok(!!g.tip()?.rare === RARE_NAMES.includes(g.tip()?.title), `the tag of ${g.tip()?.title}, left on the tray, is on the wrong stock`);
      }
      ok(seen.filter(n => RARE_NAMES.includes(n)).length === 1, `${seen.filter(n => RARE_NAMES.includes(n)).length} rare cards among ${seen.join(', ')}`);
      g.keep();
      g.step(4);
      ok(g.s3.nodesWith('offer_').filter(n => n.visible).length === 4 && g.prizes().length === 0, 'the hatch did not open after the prize');
      picked.push(`${name}${rare ? ' (rare)' : ''}`);
    }
    ok(picked.filter(n => n.endsWith('(rare)')).length === 1, `picking each of the three in turn got ${picked.join(', ')}`);
    const seen = picked, mine = 'each in its turn';
    console.log(`prize with a rare card: ${seen.join(', ')} - took ${mine}`);
  }

  // ── 7. rare cards at the table ──────────────────────────────────────────
  {
    // a side job pays coupons on the spot
    let g = open({ foeHp: 99, hp: 99, deck: 'moonlight3,atk5' });
    g.step(3);
    const coupons = () => Number(g.status().match(new RegExp(ru['status.talons'].replace('{0}', '(\\d+)')))?.[1] ?? NaN);
    ok(coupons() === 0, `the quarter starts with ${coupons()} coupons`);
    let names = g.names();
    g.click(g.onCard(g.held()[names.indexOf(ru['type.moonlight'])]));
    ok(g.texts().includes(ru['note.talons'].replace('{0}', 3)), 'the side job on the table does not say what it pays');
    g.click(g.at('btn_start'), 0.2);
    g.step(9);
    ok(coupons() === 3, `a side job of 3 left ${coupons()} coupons`);

    // static: the loss shows beside every card of the machine, and comes off the forecast
    g = open({ foeHp: 99, hp: 99, deck: 'jam2,def1' });
    g.step(3);
    const minus = () => g.texts().filter(x => x === '-2').length;
    ok(minus() === 0, 'the machine\'s cards are weaker before any static is played');
    names = g.names();
    g.click(g.onCard(g.held()[names.indexOf(ru['type.jam'])]));
    ok(minus() === 2, `static of 2 on the table marks ${minus()} of the machine's 2 cards`);
    g.click(g.onCard(g.placed()[0], 7.5, 10.5));
    g.away();
    g.step(0.3);
    ok(minus() === 0, 'the marks stay after the static went back to the hand');

    // an echo is in the hand again the turn after it was played
    g = open({ foeHp: 99, hp: 99, deck: 'echo4,atk5,atk6,atk7' });
    g.step(3);
    const echo = ru['type.echo'];
    let kept = 0;
    for (let turn = 0; turn < 8 && kept < 3; turn++) {
      names = g.names();
      const had = names.filter(n => n === echo).length, pick = had ? names.indexOf(echo) : 0;
      g.click(g.onCard(g.held()[pick]));
      g.click(g.at('btn_start'), 0.2);
      g.step(9);
      if (!had) continue;
      const has = g.names().filter(n => n === echo).length;
      ok(has === had, `an echo was played out of ${had} and ${has} are in the hand next turn`);
      kept++;
    }
    ok(kept === 3, `an echo came to the hand only ${kept} times`);
    console.log('rare cards: a side job paid 3 coupons, static marked both cards of the machine, an echo came back three turns running');
  }

  // ── 8. the order, a finger, and what the tags explain ───────────────────
  {
    // a first night opens with the order, and nothing moves on until it is put down
    let g = open({}, { order: true });
    const cam = g.s3.camera('Cam_console');
    g.step(3);
    ok(g.sheet()?.title === ru['order.title'] && g.sheet().lines.length >= 10, 'a first night does not begin with the order');
    ok(g.sheet()?.lines.every(l => !/\{\d\}/.test(l)), 'the order has a hole in it');
    ok(g.cards().length === 0, 'the shift went on while the order was being read');
    g.tap([160, 120], 0.2);
    ok(!g.sheet(), 'a touch does not put the order down');
    g.step(3);
    ok(g.held().length === 5, 'no hand after the order was read');
    ok(!open({}, { order: true, runs: 2 }).sheet(), 'the order is pushed at someone who has a quarter behind them');

    // a finger looks first: the tag comes out and the card stays; the second touch plays it
    const first = g.held()[1], spot = g.onCard(first);
    g.tap(spot, 0.6);
    ok(g.held().length === 5 && g.placed().length === 0, 'the first touch of a card played it');
    ok(near(first.t, handPose(cam, 1, 5, true).t, 0.004), 'the touched card did not rise out of the hand');
    ok(g.tip()?.foot === ru['tip.tap'].replace('{0}', ru['do.play']), `a touched card's tag ends with "${g.tip()?.foot}"`);
    g.tap(spot, 0.5);
    ok(g.held().length === 4 && g.placed().length === 1, 'the second touch of a card did not play it');
    ok(!g.tip(), 'the tag stays out after the card was played');
    g.tap(g.onCard(g.held()[0]), 0.3);
    g.tap(g.onCard(g.held()[3]), 0.3);
    ok(g.held().length === 4 && g.placed().length === 1, 'two cards touched once each, and one of them was played');
    // the button too: one touch reads it, the next presses it
    const foes = () => g.s3.nodesWith('foe_').filter(n => /^foe_\d+$/.test(n.name)).map(n => n.name).join();
    let before = foes();
    g.tap(g.at('btn_start'), 0.4);
    ok(g.placed().length === 1 && g.tip()?.title === tipOf(ru['hint.start']).title, `the first touch of the button launched the turn ("${g.hint()}")`);
    ok(g.tip()?.foot === ru['tip.tap'].replace('{0}', ru['do.launch']), `the button's tag ends with "${g.tip()?.foot}"`);
    g.tap(g.at('btn_start'), 0.2);
    g.step(9);
    ok(g.held().length === 5 && g.placed().length === 0 && foes() !== before, 'the second touch of the button did not launch the turn');

    // a turn with no cards: asked once, played on the second press
    g.away();
    g.step(0.3);
    before = foes();
    g.click(g.at('btn_start'), 0.3);
    ok(g.said() === ru['say.passSure'] && foes() === before, `an empty launch says "${g.said()}"`);
    g.click(g.at('btn_start'), 0.2);
    g.step(9);
    ok(foes() !== before && g.held().length === 5, 'a turn cannot be played without cards');

    // the stack on the table: the whole deck spread out, the played card dark, the hand out of the way
    const size = starterDeck({}).length;
    g.click(g.at('deck'), 0.5);
    let pile = g.s3.nodesWith('pile_');
    ok(pile.length === size, `${pile.length} cards spread out, the deck has ${size}`);
    ok(g.held().length === 0, 'the hand is in the way of the spread deck');
    ok(g.said() === ru['say.deck'].replace('{0}', size), `over the spread deck: "${g.said()}"`);
    ok(pile.filter(n => n.tint[0] < 0.5).length === 1, `${pile.filter(n => n.tint[0] < 0.5).length} cards lie dark, one was played`);
    const boxes = pile.map(n => [g.onCard(n, 0, 0), g.onCard(n, 15, 21)]);
    ok(boxes.every(([a, b]) => a[0] >= 0 && b[0] <= W && a[1] >= 22 && b[1] <= H), 'the spread deck does not fit the screen');
    g.hover(g.onCard(pile[0], 7.5, 10.5));
    g.step(0.2);
    ok(g.tip()?.title && g.tip().text, 'a card of the spread deck has no tag');
    g.click(g.onCard(pile[0], 7.5, 10.5), 0.3);
    ok(g.s3.nodesWith('pile_').length === size, 'a click on a card put the deck away');
    g.click([160, H - 6], 0.4);
    ok(g.s3.nodesWith('pile_').length === 0 && g.held().length === 5, 'the deck was not put away, or the hand did not come back');

    // the clipboard holds the order for whoever wants to read it again
    g.click(g.at('clipboard'), 0.5);
    ok(g.sheet()?.title === ru['order.title'], 'the clipboard does not show the order');
    g.click([160, 120], 0.3);
    ok(!g.sheet() && g.held().length === 5, 'the order cannot be put down again');

    // carbon paper has no number and says what it has turned into; the forecast display takes its number apart
    g = open({ foeHp: 99, hp: 99, deck: 'atk5,copy1' });
    g.step(3);
    let names = g.names();
    g.hover(g.onCard(g.held()[names.indexOf(ru['type.copy'])]));
    g.step(0.2);
    ok(g.tip()?.num === '' && g.tip().text === ru['text.copy'], `carbon paper in the hand says "${g.hint()}"`);
    g.click(g.onCard(g.held()[names.indexOf(ru['type.atk'])]));
    names = g.names();
    g.click(g.onCard(g.held()[names.indexOf(ru['type.copy'])]));
    g.hover(g.onCard(g.placed()[1], 7.5, 10.5));
    g.step(0.2);
    ok(g.tip()?.text.includes(ru['text.copyNow'].replace('{0}', `${ru['type.atk']} 5`)), `carbon paper after a strike of 5 says "${g.hint()}"`);
    ok(g.tip()?.foot === ru['tip.click'].replace('{0}', ru['do.back']), `a card on the table ends its tag with "${g.tip()?.foot}"`);
    ok(g.texts().includes('=5'), 'no number beside the carbon paper on the table');
    g.hover(g.at('tablo_dnorm_window'));
    g.step(0.2);
    ok(g.tip()?.title === ru['calc.foe'] && g.tip().text.includes(ru['calc.hit'].split('{')[0] + '10'), `the forecast for the machine says "${g.hint()}"`);
    const formula = g.hint();
    g.hover(g.at('tablo_dout_window'));
    g.step(0.2);
    ok(g.tip()?.title === ru['calc.you'] && /^[-+]?\d+$/.test(String(g.tip().num)), `the forecast for you says "${g.hint()}"`);

    // what the program does stays written at the top while nothing else is being said
    g = open({ trait: 'armor' });
    g.step(9);
    const line = ru['status.trait'].replace('{0}', ru['prog.ledger']).replace('{1}', ru['trait.armor']);
    ok(g.said() === line, `with a program that has a trait the top line reads "${g.said()}"`);
    g = open();
    g.step(9);
    ok(g.said() === '', `with a plain program the top line reads "${g.said()}"`);

    // a finger at the prize: a touch lifts a card and says what a second touch will do
    g = open({ prize: true });
    g.step(1.5);
    const at = g.onCard(g.prizes()[1], 7.5, 10.5);
    g.tap(at, 0.5);
    ok(g.lying().length === PRIZES && !g.mine() && g.said() === ru['say.prize'], 'the first touch of a prize picked it');
    ok(g.tip()?.foot === ru['tip.tap'].replace('{0}', ru['do.pick']), `a touched prize ends its tag with "${g.tip()?.foot}"`);
    g.tap(at, 0.2);
    g.step(1.4);
    ok(g.mine() && g.tip()?.title && g.tip().text, `after the second touch the card held up says "${g.hint()}"`);
    const taken = g.tip()?.title;
    // a touch of a card you did not get reads it; another touch of it takes nothing
    const other = g.onCard(g.lying()[0], 7.5, 10.5);
    g.tap(other, 0.4);
    ok(g.mine() && g.tip()?.foot === ru['foot.missed'], `a touched card you did not pick ends its tag with "${g.tip()?.foot}"`);
    g.tap(other, 0.3);
    g.tap([300, 60], 0.3);
    ok(g.mine() && g.lying().length === PRIZES - 1, 'a touch past the stub settled the card');
    g.tap(TAKE, 0.2);                                                           // the stub says what it does: one touch is enough
    g.step(0.8);
    ok(!g.mine() && g.said().startsWith(ru['say.prizeTaken'].split('{')[0]), `after a touch of the stub the room says "${g.said()}"`);
    g.step(5);
    ok(g.prizes().length === 0 && g.s3.nodesWith('offer_').filter(n => n.visible).length === 4, 'the hatch did not open after the card went into the deck');
    // …and at the hatch: a touch of the bell reads it, the next rings it
    g.tap(g.at('hatch_bell'), 0.4);
    ok(g.s3.nodesWith('offer_').filter(n => n.visible).length === 4 && g.tip()?.title === tipOf(ru['hint.bell']).title, 'the first touch of the bell closed the hatch');
    g.tap(g.at('hatch_bell'), 0.2);
    g.step(3);
    ok(g.inHall(), 'the second touch of the bell did not close the hatch');
    // …and in the corridor: a touch of a door reads it, the next one walks in
    g.tap(g.onDoor(1), 0.4);
    ok(g.inHall() && g.tip()?.foot === ru['tip.tap'].replace('{0}', ru['do.enter']) && Math.abs(g.hall.node('door_1').r[1]) < 0.01, `the first touch of a door: "${g.tip()?.foot}"`);
    g.tap(g.onDoor(1), 0.2);
    g.step(4.5);
    ok(!g.inHall() && g.held().length >= 4, 'the second touch of a door did not lead into the room');
    console.log(`order read and put down; a finger looks first and presses second (cards, button, prize ${taken}, bell); empty turn played; deck of ${size} spread; "${formula}"`);
  }

  // ── 9. the personnel office: a slip of paper under the list says what a perk gives ──
  {
    const { YardScene, PERK_SLIP } = await import('../src/scenes/YardScene.js');
    const { PERKS, perkPrice, maxHp } = await import('../src/game/Rules.js');
    const yard = await loadGlb('art/yard.glb'), KEY = 'tiny-third-shift/save-v1';
    const office = save => {
      store.clear();
      store.set(KEY, JSON.stringify(save));
      let clicks = [];
      const pointer = { inside: false, x: 0, y: 0, touch: false, down: false, consumeClick() {}, consumeKey() { return null; }, takeClicks() { const c = clicks; clicks = []; return c; } };
      const scene = new YardScene({ renderer: screen, pointer, assets: { yard }, debug: {}, sfx: new Proxy({}, { get: () => () => {} }), voice: { say() {} }, goto() {} }, 'perks');
      scene.init();
      const o = {
        frame() { slips = []; lines = []; scene.update(1 / 60); scene.render(screen); },
        slip: () => slips[0]?.tip ?? null,
        /** The middle of a perk's row: found by where its name is typed. */
        row(id) { o.frame(); return [100, lines.find(l => l.text === ru['perk.' + id] && !l.onPaper).y + 3]; },
        point([x, y]) { Object.assign(pointer, { inside: true, x, y, touch: false }); o.frame(); },
        press([x, y], touch = false) { Object.assign(pointer, { inside: true, x, y, touch }); clicks.push({ x, y, touch }); o.frame(); o.frame(); },
        saved: () => JSON.parse(store.get(KEY)),
      };
      o.frame();
      return o;
    };
    const tough = PERKS.find(p => p.id === 'tough'), price = perkPrice(tough, {}), hp = l => String(maxHp([], { tough: l }));

    let o = office({ seniority: price + 1, perks: {} });
    ok(o.slip()?.title === ru['perks.aboutTitle'] && o.slip().foot === ru['perks.hover'], `with nothing pointed at the slip says "${o.slip()?.title}"`);
    const back = lines.find(l => l.text === ru['menu.back']), box = slips[0].box;
    ok(box === PERK_SLIP && box.y + box.h + 2 <= back.y - 4, 'the slip lies on the button under it');
    ok(PERKS.every(p => lines.some(l => l.text === ru['perk.' + p.id] && !l.onPaper && l.y + 9 <= box.y)), 'a row of the list is under the slip, or missing');
    o.point(o.row('tough'));
    let slip = o.slip();
    ok(slip?.title === ru['perk.tough'] && slip.num === ru['perks.level'].replace('{0}', 0).replace('{1}', tough.max), `the slip of a perk is headed "${slip?.title}" / "${slip?.num}"`);
    ok(slip.text.includes(hp(0)) && slip.text.includes(hp(1)), `the slip does not say what the reserve is and what it would be: ${slip.text}`);
    ok(slip.foot === ru['tip.click'].replace('{0}', ru['perks.do'].replace('{0}', price)), `a perk you can afford ends its slip with "${slip.foot}"`);
    o.press(o.row('tough'));
    ok(o.saved().perks.tough === 1 && o.saved().seniority === 1, `a click did not buy the perk: ${JSON.stringify(o.saved().perks)}, seniority ${o.saved().seniority}`);
    slip = o.slip();
    ok(slip.num === ru['perks.level'].replace('{0}', 1).replace('{1}', tough.max) && slip.text.includes(hp(1)) && slip.text.includes(hp(2)), `after buying the slip says "${slip.num}": ${slip.text}`);
    ok(slip.foot === ru['perks.poor'].replace('{0}', perkPrice(tough, { tough: 1 })).replace('{1}', 1), `a perk you cannot afford ends its slip with "${slip.foot}"`);
    o.press(o.row('tough'));
    ok(o.saved().perks.tough === 1, 'a perk was bought on credit');

    // a finger: the first touch of a row brings up its slip, the second buys
    o = office({ seniority: 9, perks: { union: 1 } });
    o.press(o.row('pack'), true);
    ok(!o.saved().perks.pack && o.slip()?.title === ru['perk.pack'], 'the first touch of a row bought the perk');
    ok(o.slip().foot === ru['tip.tap'].replace('{0}', ru['perks.do'].replace('{0}', perkPrice(PERKS.find(p => p.id === 'pack'), {}))), `a touched perk ends its slip with "${o.slip().foot}"`);
    o.press(o.row('blat'), true);
    ok(!o.saved().perks.blat && !o.saved().perks.pack && o.slip()?.title === ru['perk.blat'], 'a touch of another row bought something');
    o.press(o.row('blat'), true);
    ok(o.saved().perks.blat === 1, 'the second touch of a row did not buy the perk');
    o.press(o.row('union'), true);
    ok(o.slip()?.foot === ru['perks.owned'], `a perk held in full ends its slip with "${o.slip()?.foot}"`);
    console.log(`personnel office: slip under the list, «${ru['perk.tough']}» read (${hp(0)} → ${hp(1)}) and bought, a finger reads first and buys second`);
  }

  // ── 10. a turn counted on the table, card by card; coupons on the counter ──
  {
    // every word a card can say once it has had its say, as a pattern
    const FIRE = Object.keys(ru).filter(k => k.startsWith('fire.')).map(k => new RegExp('^' + ru[k].replace(/[+]/g, '\\+').replace('{0}', '\\d+') + '$'));
    const words = () => lines.filter(l => !l.onPaper && FIRE.some(re => re.test(l.text)));
    const fire = (key, n) => ru['fire.' + key].replace('{0}', n);

    let g = open({ foeHp: 99, hp: 99, deck: 'gear3,atk5' });
    g.step(3);
    const pick = type => g.click(g.onCard(g.held()[g.names().indexOf(ru['type.' + type])]));
    // a boost with nothing after it is wasted, and says so: on its tag and in the number over it
    pick('gear');
    g.hover(g.onCard(g.placed()[0], 7.5, 10.5));
    g.step(0.2);
    ok(g.tip()?.text.includes(ru['text.gearNone']) && g.texts().includes('=0'), `a boost alone on the table says "${g.hint()}"`);
    g.away();
    pick('atk');
    g.hover(g.onCard(g.placed()[0], 7.5, 10.5));
    g.step(0.2);
    ok(!g.tip()?.text.includes(ru['text.gearNone']) && !g.texts().includes('=0') && g.texts().includes('+3'), `a boost before a strike says "${g.hint()}"`);
    g.away();
    g.step(0.2);

    const slots = [0, 1].map(i => g.s3.pose(`play_slot_${i}`).t), foes = g.s3.nodesWith('foe_').filter(n => /^foe_\d+$/.test(n.name) && n.visible).length;
    const hp = () => ['tablo_norm', 'tablo_out'].map(name => g.s3.nodesWith(name + '_').map(n => (n.override === g.s3.materials.seg_off ? '.' : '#')).join('')).join('/');
    const hp0 = hp(), log = [], said = [];
    g.click(g.at('btn_start'), 0);
    for (let i = 0; i < 80; i++) {
      g.step(0.05);
      const mine = g.placed(), now = words();
      // a word is over its card only while the card speaks; the number it leaves behind stays
      for (const w of now) if (!said.some(o => o.x === w.x && o.y === w.y)) said.push({ ...w, step: i });
      const left = said.filter(o => lines.some(l => !l.onPaper && l.y === o.y + 13 && l.text === (o.text.replace(/^[^\d+-]*/, '') || '0'))).length;
      log.push({ words: now.length, left, mine: mine.length, home: mine.length === 2 && mine.every((c, k) => near(c.t, slots[k], 0.03)), hp: hp() });
    }
    const total = 2 + foes;
    ok(said[0]?.text === fire('gear', 3) && said[1]?.text === fire('hit', 8), `your cards said "${said[0]?.text}" and "${said[1]?.text}", not "${fire('gear', 3)}" and "${fire('hit', 8)}"`);
    ok(said.length === total, `${said.length} cards had their say, ${total} were played`);
    ok(said.every((w, i) => !i || w.step > said[i - 1].step) && log.every(f => f.words <= 1), 'two cards spoke at once');
    ok(said[0]?.y > said.at(-1)?.y && said[0]?.x < said[1]?.x, 'your cards did not speak first, left to right');
    const counted = said.at(-1)?.step ?? -1, moved = log.findIndex(f => f.hp !== hp0), gone = log.findIndex(f => !f.home);
    ok(log[counted]?.left === total, `${log[counted]?.left} numbers left on the table when the last card spoke, ${total} cards were played`);
    ok(counted >= 0 && gone > counted, `your cards left the table at step ${gone}, the last card spoke at step ${counted}`);
    ok(moved < 0 || moved >= counted, `the reserves moved at step ${moved}, before the last card spoke (${counted})`);
    ok(log.at(-1).words === 0 && log.at(-1).left === 0 && log.at(-1).mine === 0, 'the words or the cards of a counted turn were left on the table');
    console.log(`turn counted on the table: ${said.map(w => w.text).join(', ')} - cards left ${((gone - counted) * 0.05).toFixed(2)} s after the last word`);

    // the hatch: the coupons lie on the counter, a thing bought comes off the shelf, a price beyond them is said to be so
    const purse = n => ru['shop.purse'].replace('{0}', n);
    const goods = () => g.s3.nodesWith('offer_').filter(n => n.visible);
    g = open({ shop: true });
    g.step(3);
    const have = Number(g.status().match(/(\d+)$/)?.[1]);
    ok(have > 0 && g.texts().includes(purse(have)), `no coupons on the counter: ${g.texts().join(' | ')}`);
    const row = lines.find(l => l.text === purse(have));
    const tags = lines.filter(l => !l.onPaper && l !== row && l.y > 12 && (/^\d+$/.test(l.text) || [ru['shop.tagMod'], ru['shop.tagScrap']].some(k => l.text.startsWith(k.split('{')[0]))));
    ok(tags.length === 5 && tags.every(l => l.y < row?.y), `${tags.length} price tags over the counter (4 goods and the swap), the purse at ${row?.y}`);
    g.hover(g.at(goods()[0].name));
    g.step(0.2);
    const paid = Number(g.tip()?.foot?.match(/(\d+)$/)?.[1]);
    ok(g.tip()?.foot === ru['tip.click'].replace('{0}', ru['do.buy'].replace('{0}', paid)), `a card you can pay for ends its tag with "${g.tip()?.foot}"`);
    const bought = goods()[0], shelf = [...bought.t];
    g.click(g.at(bought.name), 0.15);
    ok(g.texts().includes(purse(have - paid)) && g.texts().includes('-' + paid), `after paying ${paid} the counter shows: ${g.texts().join(' | ')}`);
    ok(goods().includes(bought) && !near(bought.t, shelf, 0.02), 'the card bought vanished from the shelf instead of coming off it');
    g.step(0.6);
    ok(goods().length === 3, `${goods().length} goods left after one was bought`);
    // swap the goods until the purse will not stretch to another swap: the key's tag says what is missing
    let left = have - paid, swaps = 0;
    while (left >= swaps + 1) { g.click(g.at('hatch_reroll'), 0.5); left -= ++swaps; }
    g.away();
    g.step(1.4);
    ok(g.texts().includes(purse(left)), `after ${swaps} swaps the counter shows: ${g.texts().join(' | ')}`);
    g.hover(g.at('hatch_reroll'));
    g.step(0.2);
    const poor = ru['shop.poor'].replace('{0}', swaps + 1).replace('{1}', left);
    ok(g.tip()?.foot === poor, `a swap you cannot pay for ends its tag with "${g.tip()?.foot}", not "${poor}"`);
    g.click(g.at('hatch_reroll'), 0.3);
    ok(g.said() === ru['shop.noTalons'].replace('{0}', swaps + 1) && g.texts().includes(purse(left)), `a swap was made for nothing ("${g.said()}")`);
    console.log(`hatch: "${purse(have)}" on the counter, tags ${tags.map(l => l.text).join(', ')}; paid ${paid}, swapped ${swaps} times, then "${poor}"`);
  }

  // ── 11. the forecourt: from under the lamp along the path, up the steps and to the doors ──
  {
    const { YardScene } = await import('../src/scenes/YardScene.js');
    const yard = await loadGlb('art/yard.glb');
    store.clear();
    let clicks = [], went = null, eye = null;
    const draw = Scene3D.prototype.draw;
    Scene3D.prototype.draw = function (cam) { eye = [...cam.pos]; return draw.call(this, cam); };
    const pointer = { inside: false, x: 0, y: 0, touch: false, down: false, consumeClick() {}, consumeKey() { return null; }, takeClicks() { const c = clicks; clicks = []; return c; } };
    const scene = new YardScene({ renderer: screen, pointer, assets: { yard }, debug: {}, sfx: new Proxy({}, { get: () => () => {} }), voice: { say() {} }, goto(to) { went = to; } }, 'main');
    scene.init();
    const frame = () => { lines = []; scene.update(1 / 60); scene.render(screen); };
    frame();
    const y3 = s3, foot = y3.pose('walk_foot').t, top = y3.pose('walk_top').t, door = y3.pose('walk_door').t;
    /** A box of the scene in the world. */
    const box = n => {
      const m = n.world, min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (let c = 0; c < 8; c++) {
        const p = [0, 1, 2].map(a => (c >> a & 1 ? n.aabb.max : n.aabb.min)[a]);
        for (let a = 0; a < 3; a++) {
          const v = m[a] * p[0] + m[4 + a] * p[1] + m[8 + a] * p[2] + m[12 + a];
          min[a] = Math.min(min[a], v); max[a] = Math.max(max[a], v);
        }
      }
      return { min, max };
    };
    const treads = [y3.node('porch'), ...y3.nodesWith('step_').filter(n => /^step_\d+$/.test(n.name))].map(box);
    ok(treads.length >= 5, `the porch has ${treads.length - 1} steps under it`);
    /** How high the stone is under your feet, on the path. */
    const ground = z => Math.max(0, ...treads.filter(b => z >= b.min[2] && z <= b.max[2] && b.min[0] < 0 && b.max[0] > 0).map(b => b.max[1]));
    ok(Math.abs(ground(door[2]) - door[1]) < 0.01 && ground(foot[2] + 0.3) === 0, `the markers of the way in do not lie on the stone: the porch is ${ground(door[2])} m up, the marker ${door[1]}`);
    const fir = box(y3.node('fir')), lamp = box(y3.node('lamp_pole'));

    const start = [...eye], play = lines.find(l => l.text === ru['menu.play']);
    ok(play, 'the main menu has no button to play');
    Object.assign(pointer, { inside: true, x: play.x + 4, y: play.y + 3 });
    clicks.push({ x: play.x + 4, y: play.y + 3, touch: false });
    let frames = 0, low = Infinity, high = -Infinity, sunk = null, strayed = null, bumped = null, last = null;
    while (!went && frames < 60 * 8) {
      frame(); frames++;
      const over = eye[1] - ground(eye[2]);
      low = Math.min(low, over); high = Math.max(high, over);
      if (over < 1.35 && !sunk) sunk = `${over.toFixed(2)} m over the stone at ${(-eye[2]).toFixed(1)} m`;
      if (-eye[2] > 4 && Math.abs(eye[0]) > 0.45 && !strayed) strayed = `${eye[0].toFixed(2)} m off the path at ${(-eye[2]).toFixed(1)} m`;
      for (const b of [fir, lamp]) if (b && eye[0] > b.min[0] && eye[0] < b.max[0] && eye[2] > b.min[2] && eye[2] < b.max[2] && !bumped) bumped = `${(-eye[2]).toFixed(1)} m in`;
      last = [...eye];
    }
    ok(went === 'room' && Math.abs(frames / 60 - 3.6) < 0.15, `the walk ended in "${went}" after ${(frames / 60).toFixed(2)} s`);
    ok(!sunk, `the walk sinks into the steps: ${sunk}`);
    ok(high < 1.85, `the walk floats ${high.toFixed(2)} m over the ground`);
    ok(!strayed, `the walk leaves the path: ${strayed}`);
    ok(!bumped, `the walk goes through the fir or the lamp ${bumped}`);
    ok(last && Math.abs(last[0]) < 0.01 && Math.abs(last[2] - door[2]) < 0.05 && Math.abs(last[1] - door[1] - 1.6) < 0.02,
      `the walk ends at ${last?.map(v => v.toFixed(2))}, not in front of the doors at ${door.map(v => v.toFixed(2))}`);
    ok(Math.abs(start[1] - 1.6) < 0.01, `the menu looks from ${start[1]} m`);
    Scene3D.prototype.draw = draw;
    console.log(`forecourt: ${treads.length - 1} steps and the porch ${top[1].toFixed(2)} m up; walked ${(frames / 60).toFixed(2)} s, eyes ${low.toFixed(2)}..${high.toFixed(2)} m over the stone`);
  }

  // ── 12. the test links: straight into the corridor, straight into a program's room ──
  {
    let g = open({ hall: true });
    g.step(2);
    ok(g.inHall() && g.doors().length === DOORS && g.held().length === 0, `?hall: "${g.status()}", ${g.doors().length} doors`);
    g = open({ hall: true, shift: SHIFTS - 1 });
    g.step(2);
    ok(g.inHall() && g.doors().length === 1 && g.signOf(1) === 'committee', `?hall&shift=${SHIFTS - 1}: doors ${g.doors()}, the sign "${g.signOf(1)}"`);
    g.enter(1);
    ok(!g.inHall() && g.status().includes(`«${ru['prog.committee']}»`) && g.status().includes(ru['status.shift'].replace('{0}', SHIFTS).replace('{1}', SHIFTS)), `behind the last door: "${g.status()}"`);
    ok(g.s3.nodesWith('acc_third').every(n => n.visible) && near(g.s3.node('desk_baize').override.color, LOOKS.committee.baize), 'the commission sits in a room like any other');
    for (const id of PROGRAMS) {
      g = open({ prog: id, shift: 5 });
      g.step(3);
      const look = LOOKS[id], cloth = g.s3.node('desk_baize').override;
      ok(g.status().includes(`«${nameOf(id)}»`) && g.held().length >= 4, `?prog=${id}: "${g.status()}", ${g.held().length} cards`);
      ok(id === 'ledger' ? cloth === null : near(cloth.color, look.baize), `?prog=${id}: the cloth is not this room's`);
      ok(g.s3.nodesWith('mouth_lamp_').filter(n => n.visible).length === look.mouth && ['visor', 'third', 'horns'].every(key => g.s3.nodesWith('acc_' + key).every(n => n.visible === look.extra.includes(key))), `?prog=${id}: the machine is not built its way`);
    }
    console.log(`test links: ?hall, ?hall&shift=${SHIFTS - 1} (the commission's door), ?prog=… for all ${PROGRAMS.length} rooms`);
  }
} catch (e) {
  failed++;
  console.log('FAIL the room threw:', e.stack);
}

console.log(failed ? `\n${failed} of ${checks} CHECK(S) FAILED` : `\nall ${checks} checks passed`);
process.exit(failed ? 1 : 0);
