// A dry run of the machine room without a browser: `node tools/play.mjs` from the game folder.
// The real RoomScene runs against a WebGL that does nothing; a robot hovers and clicks where a player
// would (the positions come from the scene's own projection and picking) and the script checks where
// the cards end up: the hand held at the camera, the numbered places, the reader, the route lamps,
// the three face-down cards of a won shift, the supply hatch and the write-off grid. It cannot see a
// picture — only that the logic holds; but it reads every line of text the room draws and every paper
// tag it hangs on a thing, and it has a finger as well as a mouse: a quick touch presses, a finger kept down
// only reads, and what cannot be taken back (a purchase, a door) is pointed at first and pressed with a stub.
// The screen stands upright, 240 x 426.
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
const { RoomScene, PRIZE_SLIP, PRIZE_STUB, PRIZE_HELD, ASK_SLIP, ASK_STUB, DECK_STUB } = await import('../src/scenes/RoomScene.js');
const { mat4 }     = await import('../src/math/m4.js');
const { handPose, heldPose, gridLayout, CARD_W, CARD_H, HAND } = await import('../src/game/CardMesh.js');
const { LOOK_HOLD } = await import('../src/input/Pointer.js');
const { starterDeck, SHIFTS, PRIZES, DOORS, TYPES, STAMPS, LINK_BONUS, NAMED_BONUS, TABLE, ACCEPT_AT, ETERNAL_GROWTH, GOLD_PRICE } = await import('../src/game/Rules.js');
const { LOOKS }    = await import('../src/game/Looks.js');
const { FontRu }   = await import('../src/gfx/FontRu.js');
const { Tip, tipOf } = await import('../src/gfx/Tip.js');
const { ru }       = await import('../src/i18n/ru.js');
const { en }       = await import('../src/i18n/en.js');
void Renderer;

// every line of text drawn in the last frame, with the row it was drawn on
let lines = [], tips = [], sheets = [], slips = [], stubs = [], onPaper = false;
const drawText = FontRu.drawText, drawHeavy = FontRu.drawHeavy;
FontRu.drawHeavy = (renderer, text, x, y, ...rest) => { lines.push({ text: String(text), x, y, onPaper, heavy: true }); return drawHeavy(renderer, text, x, y, ...rest); };
FontRu.drawText = (renderer, text, x, y, ...rest) => { lines.push({ text, x, y, onPaper }); return drawText(renderer, text, x, y, ...rest); };
// …and every tag and every sheet of paper, with the thing the tag hangs on
const drawTip = Tip.draw, drawSheet = Tip.sheet, drawSlip = Tip.slip, drawStub = Tip.stub;
Tip.stub = (renderer, text, box, look) => { stubs.push({ text, box, look }); onPaper = true; drawStub.call(Tip, renderer, text, box, look); onPaper = false; };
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
  const pointer = { inside: false, x: 0, y: 0, touch: false, down: false, looking: false, consumeClick() {}, takeClicks() { const c = clicks; clicks = []; return c; } };
  const left = [];
  const ctx = { renderer: screen, pointer, assets: { room, hall }, debug: { foeHp: 0, hp: 0, shift: 0, seniority: 0, trait: '', deck: '', shop: false, prog: '', ...debug },
                sfx: new Proxy({}, { get: () => () => {} }), voice: { say() {} }, goto: (...a) => left.push(a) };
  lines = [];
  const scene = new RoomScene(ctx);
  scene.init();
  const tray = s3.pose('foe_slot').t, onTray = n => Math.hypot(n.t[1] - tray[1], n.t[2] - tray[2]) < 0.05;   // a card off the tray is one held up
  const g = {
    scene, left, s3,
    step(sec) { for (let i = 0; i < Math.round(sec * 60); i++) { scene.update(1 / 60); if (i % 5 === 0) scene.render(screen); } lines = []; tips = []; sheets = []; slips = []; stubs = []; scene.render(screen); },
    /** What the room says: the tag of the thing pointed at, the line at the top, the status bar, and everything else. */
    tip() { return tips[0]?.tip ?? slips[0]?.tip ?? null; },         // a tag hung on a thing — or, with none out, the slip that lies at the bottom
    /** The slip that lies at the bottom of the screen, and the stubs that are out: what each says, where it is, whether it answers. */
    slip() { return slips[0] ?? null; },
    stub(text) { return stubs.find(b => text === undefined || b.text === text) ?? null; },
    onStub(text) { const b = g.stub(text).box; return [b.x + (b.w >> 1), b.y + (b.h >> 1)]; },
    tagAt() { return tips[0]?.at ?? null; },
    /** The tag read as one line: «РАЗРЯД 4: НАНОСИТ 4 УРОНА». */
    hint() { const p = g.tip(); return !p ? '' : (p.title ? p.title + (p.num === '' || p.num === undefined ? '' : ' ' + p.num) + ': ' : '') + (p.text ?? ''); },
    sheet() { return sheets[0] ?? null; },
    /** What is said under the status bar: it takes a line or two of the upright screen, read here as one. */
    said() { return lines.filter(l => (l.y === 15 || l.y === 26) && !l.onPaper).sort((a, b) => a.y - b.y).map(l => l.text).join(' '); },
    /** The status bar: where you are on the left, your coupons on the right. */
    status() { return lines.filter(l => l.y === 2 && !l.onPaper).sort((a, b) => a.x - b.x).map(l => l.text).join('  '); },
    /** The program you are up against, as the line under the status bar names it once nothing else is being said. */
    foe() { return g.said().match(/«(.+?)»/)?.[1] ?? ''; },
    texts() { return lines.filter(l => !l.onPaper).map(l => l.text); },
    /** The cards a beaten program has dropped, left to right. */
    prizes() { return g.s3.nodesWith('prize_').filter(n => n.visible).sort((a, b) => a.t[0] - b.t[0]); },
    /** The prize cards that lie on the tray, left to right, and the one held up to your eyes: the one you picked. */
    lying() { return g.prizes().filter(onTray); },
    mine() { return g.prizes().find(n => !onTray(n)) ?? null; },
    /** Pick a face-down prize and wait for it to come up and for the other two to turn over; then put it into the deck. */
    pick(n) { g.click(g.onCard(n, 7.5, 10.5), 0.2); g.away(); g.step(1.4); return g.mine(); },
    keep() { g.click(TAKE, 0.2); g.away(); g.step(0.8); },
    /** Wait, `sec` at most, until `seen()` holds; says whether it came to hold. */
    until(seen, sec = 8) { for (let i = 0; i < sec * 4 && !seen(); i++) g.step(0.25); return !!seen(); },
    /** Wait for whatever is being said to be over. */
    hush() { for (let i = 0; i < 12 && g.said() && !/^«[^»]+»(:|$)/.test(g.said()); i++) g.step(0.5); },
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
    /** A finger: it lands, lifts at once, and stays where it was. */
    tap([x, y], wait = 0.5) { pointer.touch = true; pointer.inside = true; pointer.x = x; pointer.y = y; clicks.push({ x, y, touch: true, held: 0.08, moved: 0 }); g.step(wait); },
    /** A finger put down and kept there: it reads. `lift` takes it off after that long a stay. */
    hold([x, y], wait = 0.5) { Object.assign(pointer, { touch: true, inside: true, x, y, down: true, looking: true }); g.step(wait); },
    lift(wait = 0.3) { Object.assign(pointer, { down: false, looking: false }); clicks.push({ x: pointer.x, y: pointer.y, touch: true, held: LOOK_HOLD + 0.4, moved: 0 }); g.step(wait); },
    /** The corridor: is it on the screen, which doors are open (their lamps burn), where a door is, and a walk through one. */
    inHall() { return g.status().includes(ru['status.hall']); },
    doors() { return [...Array(DOORS).keys()].filter(k => g.hall.node(`door_lamp_${k}`).override === g.hall.materials.bulb); },
    hpx(p) { const m = g.hall.viewProj, w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
             return [Math.round(((m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w * 0.5 + 0.5) * W), Math.round((0.5 - (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w * 0.5) * H)]; },
    onDoor(k) { const a = g.hall.node(`door_${k}_leaf`).aabb, mid = [0, 1, 2].map(i => (a.min[i] + a.max[i]) / 2); return g.hpx(mat4.transformPoint(g.hall.node(`door_${k}_leaf`).world, mid)); },
    onSign(k) { const w = g.hall.node(`door_sign_${k}`).world; return g.hpx([w[12], w[13], w[14]]); },
    /** What is written on the sign of door k, top line first. */
    signLines(k) { const [x, y] = g.onSign(k); return lines.filter(q => !q.onPaper && Math.abs(q.y + 3 - y) <= 10 && Math.abs(q.x + FontRu.measure(q.text) / 2 - x) <= 2).sort((a, b) => a.y - b.y).map(q => q.text); },
    /** The program on the sign of door k, by its id; '' if nothing is written there. A long name is written in two lines. */
    signOf(k) { const text = g.signLines(k).join('|'); return PROGRAMS.find(id => (ru['sign.' + id] ?? nameOf(id)) === text) ?? ''; },
    enter(k) { g.click(g.onDoor(k), 0.2); g.away(); g.step(4.5); },
    cards() { return g.s3.nodesWith('card_').filter(n => n.visible); },
    held() { return g.cards().filter(n => n.tint[3] > 0.5).sort((a, b) => a.t[0] - b.t[0]); },
    placed() { return g.cards().filter(n => n.tint[3] <= 0.5).sort((a, b) => a.t[0] - b.t[0]); },
  };
  g.s3 = s3;
  g.hall = corridor;
  // a first night opens with the order held up to your eyes; unless that is what is being looked at, put it down
  g.step(0.4);
  if (!order && g.sheet()) g.click(MIDDLE, 0.1);
  return g;
}
const mid = b => [b.x + (b.w >> 1), b.y + (b.h >> 1)], MIDDLE = [W >> 1, H >> 1];
/** Beside a prize card that is held up: the slip that says what it is, and under the slip the stub that files it. */
const TAKE = mid(PRIZE_STUB), ON_SLIP = mid(PRIZE_SLIP);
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
    for (const name of ['route_lamp_0', 'route_lamp_7', 'play_mark_3', 'tea_holder', 'glamp_shade', 'ashtray', 'foe_ledge', 'deck', 'tablo_out_window', 'toggle_nut_0']) {
      // the tray is a long thing with the machine's cards in the middle of it: point at its end
      const ledge = g.s3.pose('foe_slot').t;
      g.hover(name === 'foe_ledge' ? g.px([ledge[0] - 0.34, ledge[1], ledge[2]]) : g.at(name));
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
    ok(up && near(up.t, heldPose(cam, PRIZE_HELD).t, 0.004), 'the card you picked is not held up to your eyes');
    ok(shown.every(n => near(n.t, [n.t[0], tray.t[1], tray.t[2]]) && near(n.r, tray.r, 0.01)), 'the two you did not pick do not lie flat on the tray');
    ok(shown.every(n => n.tint[0] < 0.8) && up.tint[0] === 1, 'the two you did not pick are as bright as yours');
    const what = g.hint(), names = new Set([g.tip()?.title]);
    ok(/^[А-Я]+( \d+)?: \S/.test(what), `nothing is said about the card you picked: "${what}"`);
    ok(g.tip()?.foot === ru['foot.new'] || g.tip()?.foot?.startsWith(ru['foot.have'].split('{')[0]), `the tag of the card held up ends with "${g.tip()?.foot}"`);
    ok(g.said() === ru['say.prizeOpen'].replace('{0}', what.split(':')[0]), `over the card held up the room says "${g.said()}"`);
    ok(stubs.length === 1 && stubs[0].text === ru['prize.take'], `beside the card there is not one stub that files it, but ${stubs.map(b => b.text)}`);
    // what the card is lies on a slip beside it, and neither the slip nor the stub covers the two cards on the tray
    const corners = n => [[0, 0], [15, 0], [0, 21], [15, 21]].map(([u, v]) => g.onCard(n, u, v));
    const low = Math.max(...shown.flatMap(n => corners(n).map(p => p[1]))), cardBox = corners(up);
    ok(slips.length === 1 && slips[0].box === PRIZE_SLIP && tips.length === 0, `${slips.length} slips and ${tips.length} tags out with the pointer on nothing`);
    ok(PRIZE_SLIP.y > low && PRIZE_STUB.y > low, `the slip or the stub lies over the cards on the tray (they reach ${low} px down)`);
    ok(g.stub(ru['prize.take'])?.box.y === PRIZE_STUB.y && PRIZE_STUB.y >= PRIZE_SLIP.y + PRIZE_SLIP.h, 'the stub that files the card is not under its slip');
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
    g.click([W - 20, 60], 0.3);                                                 // a press past the stub is no answer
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
        ok(tip?.foot === ru['tip.click'].replace('{0}', ru['do.enter']), `the slip of door ${k} ends with "${tip?.foot}"`);
        // what is behind a door is read off the slip at the bottom of the corridor: no tag hangs over the doors
        ok(tips.length === 0 && g.slip()?.box === ASK_SLIP && !g.stub(), `door ${k} under a mouse: ${tips.length} tags, ${slips.length} slips, ${stubs.length} stubs`);
        ok(ASK_SLIP.y > dy + 40, `the slip lies over door ${k}`);
      }
    }
    // every program's name, in either language, fits the plate it is written on — in two lines, if it is a long one
    {
      const n = g.hall.node('door_sign_1'), a = n.aabb, ends = [a.min, a.max].map(c => g.hpx(mat4.transformPoint(n.world, c)));
      const plate = Math.abs(ends[1][0] - ends[0][0]), tall = Math.abs(ends[1][1] - ends[0][1]);
      for (const id of PROGRAMS) for (const d of [ru, en]) {
        const rows = (d['sign.' + id] ?? d['prog.' + id]).split('|');
        ok(rows.every(r => FontRu.measure(r) <= plate - 4) && rows.length * 9 <= tall, `"${rows.join(' / ')}" does not fit the sign it is written on (${plate}x${tall} px)`);
      }
      ok(new Set(open3.map(k => g.onSign(k)[1])).size === 1 && g.onSign(1)[1] > 40, `the signs do not hang in one row under what is said: ${open3.map(k => g.onSign(k))}`);
      ok(open3.every(k => g.signLines(k).length && g.signLines(k).length <= 2), 'a sign is blank, or has more than two lines on it');
    }
    g.click([(g.onDoor(0)[0] + g.onDoor(1)[0]) >> 1, g.onDoor(0)[1]], 0.4);      // the wall between two doors is no door
    ok(g.inHall() && g.doors().length === DOORS, 'a press on the wall led somewhere');
    const picked = signs[2], look = LOOKS[picked];
    g.click(g.onDoor(2), 0.3);
    g.step(0.5);
    ok(Math.abs(g.hall.node('door_2').r[1]) > 0.5 && Math.abs(g.hall.node('door_1').r[1]) < 0.01, 'the door you pressed did not swing in, or another did');
    g.away();
    g.step(4);
    g.hush();
    ok(!g.inHall() && g.foe() === nameOf(picked), `behind the door of "${picked}" the room says "${g.said()}"`);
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
    const { scale } = gridLayout(deck, 0.55);
    ok(pile.every(n => Math.abs(n.s[0] - scale) < 1e-6), 'the cards of the grid have the wrong size');
    const boxes = pile.map(n => [g.onCard(n, 0, 0), g.onCard(n, 15, 21)]);
    const under = [ru['key.scrap'], ru['scrap.cancel']].map(text => g.stub(text));
    ok(under.every(Boolean) && under[0].look.faded && !under[1].look.faded, 'under the grid there are not two stubs: one that waits for a card and one that calls it off');
    ok(boxes.every(([a, b]) => a[0] >= 0 && b[0] <= W && a[1] >= 26 && b[1] <= under[0].box.y - 2), 'the grid does not fit between the title and the buttons');
    ok(boxes.every(([a, b]) => b[0] - a[0] >= 24), 'the cards of the grid are too small to read');
    const home = [...pile[5].t];
    g.click(g.onCard(pile[5], 7.5, 10.5), 0.2);
    ok(!near(pile[5].t, home, 0.01), 'a card of the grid cannot be pulled out');
    ok(g.stub(ru['key.scrap'])?.look.price === 2 && g.stub(ru['key.scrap']).look.faded === false, 'the stub that writes the card off does not wake up once a card is pulled out');
    g.click(g.onStub(ru['scrap.cancel']), 0.3);
    ok(g.s3.nodesWith('pile_').length === 0, 'the grid stays after cancelling');
    console.log(`hatch: 4 goods, write-off grid of ${deck} cards ${boxes[0][1][0] - boxes[0][0][0]} px wide, pulled out, cancelled`);
  }

  // ── 5. a whole quarter on fast forward: nothing throws from the first shift to the commission ──
  {
    // a reserve that lasts: the prizes go into the deck, and a hand of boosts and carbon paper must not cost the robot a shift
    const g = open({ foeHp: 1, hp: 99, deck: 'atk9,atk8,atk7' });
    g.step(3);
    const hatchOpen = () => g.s3.nodesWith('offer_').some(n => n.visible);
    let hatches = 0, turns = 0, prizes = 0, halls = 0;
    const kinds = new Set(), met = [], status = () => { g.hush(); return g.foe(); };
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
      if (!g.held().length) { g.click([W >> 1, 8], 0.3); g.step(1); continue; }    // between shifts, or the quarter is over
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

  // ── 7a. stamped cards at the table ──────────────────────────────────────
  {
    const coupons = g => Number(g.status().match(new RegExp(ru['status.talons'].replace('{0}', '(\\d+)')))?.[1] ?? NaN);
    /** The hand read off the tags, left to right: the card's name, its number and the stamp on it. */
    const hand = g => {
      const out = g.held().map(node => { g.hover(g.onCard(node)); g.step(0.1); const p = g.tip(); return { node, title: p?.title ?? '', num: p?.num, stamp: p?.stamp?.name ?? '', tip: p }; });
      g.away(); g.step(0.5);
      return out;
    };
    const lit = g => [0, 1, 2, 3].filter(k => g.s3.node(`play_mark_${k}`).tint[0] > 0.9).length;
    const STAMP = Object.fromEntries(Object.keys(STAMPS).map(k => [k, ru['stamp.' + k]]));

    // a named card is in the hand a shift starts with, whatever the shuffle; its tag shows the stamp and says what it does
    for (let k = 0; k < 4; k++) {
      const g = open({ foeHp: 99, hp: 99, deck: 'def4.named,atk5,atk6,atk4,heal5,def3,atk3' });
      g.step(3);
      const cards = hand(g), named = cards.filter(c => c.stamp === STAMP.named);
      ok(named.length === 2, `try ${k}: ${named.length} of the 2 named cards are in the first hand (${cards.map(c => c.title + ' ' + c.stamp)})`);
      ok(named.every(c => c.title === ru['type.def'] && c.num === 4), 'a named card is not the shield it was stamped on');
      const st = named[0]?.tip.stamp;
      ok(st && st.text === ru['stamp.named.text'].replace('{0}', NAMED_BONUS) && st.mark.length === 5, `the tag of a named card does not say what the stamp does (${JSON.stringify(st)})`);
      // …and the card shows what the stamp adds, in the hand already
      ok(g.texts().filter(x => x === '+' + NAMED_BONUS).length === 2, `${g.texts().filter(x => x === '+' + NAMED_BONUS).length} marks of +${NAMED_BONUS} over the 2 named cards in the hand`);
      ok(cards.filter(c => !c.stamp).every(c => !c.tip.stamp), 'a plain card has a stamp on its tag');
    }

    // a rush card goes down on top of the two a turn takes; a third plain one does not
    {
      const g = open({ foeHp: 99, hp: 99, deck: 'atk5.rush,atk4,def3' });      // six cards, five in the hand: a rush card is always among them
      g.step(3);
      let cards = hand(g);
      const rush = cards.filter(c => c.stamp === STAMP.rush).length;
      ok(lit(g) === Math.min(4, 2 + rush), `${lit(g)} places are lit with ${rush} rush cards in the hand`);
      if (rush) {
        const plain = () => hand(g).filter(c => !c.stamp);
        g.click(g.onCard(plain()[0].node)); g.click(g.onCard(plain()[0].node));
        ok(g.placed().length === 2, `${g.placed().length} plain cards went down, not 2`);
        g.click(g.onCard(plain()[0].node), 0.2);
        ok(g.placed().length === 2 && g.said() === ru['say.maxCards'].replace('{0}', 2), `a third plain card: ${g.placed().length} on the table, said "${g.said()}"`);
        g.step(0.5);
        g.click(g.onCard(hand(g).find(c => c.stamp === STAMP.rush).node));
        ok(g.placed().length === 3, `a rush card on top of two: ${g.placed().length} on the table`);
        if (plain().length) {
          g.click(g.onCard(plain()[0].node), 0.2);
          ok(g.placed().length === 3 && g.said() === ru['say.maxPlain'].replace('{0}', 2), `a plain card after the rush one: ${g.placed().length} on the table, said "${g.said()}"`);
          g.step(0.5);
        }
        g.click(g.at('btn_start'), 0.2);
        g.step(9);
        ok(g.held().length === 5 && !g.placed().length, `after a turn of three cards: ${g.held().length} in the hand, ${g.placed().length} on the table`);
      }
      ok(rush > 0, 'no rush card in a hand of 5 out of a stack of 6 with 2 of them');
    }

    // a card that has served is worth one more from then on: the next time it is dealt its number says so
    {
      const g = open({ foeHp: 99, hp: 99, deck: 'heal5.tenure,atk4' });
      g.step(3);
      let cards = hand(g);
      const old = cards.filter(c => c.stamp === STAMP.tenure);
      ok(cards.length === 4 && old.length === 2 && old.every(c => c.num === 5), `the deck of four is not all in the hand (${cards.map(c => c.title + ' ' + c.num + ' ' + c.stamp)})`);
      g.click(g.onCard(old[0].node));
      g.click(g.at('btn_start'), 0.2);
      let popped = false;
      for (let k = 0; k < 40 && g.held().length + g.placed().length < 4 || k < 12; k++) { g.step(0.25); popped ||= g.texts().includes(ru['note.tenure']); }
      ok(popped, 'a card that has served does not say so');
      g.step(3);
      cards = hand(g);
      const now = cards.filter(c => c.stamp === STAMP.tenure).map(c => c.num).sort();
      ok(now.join() === '5,6', `after one of two «${STAMP.tenure}» rests of 5 was played they are worth ${now}`);
    }

    // piecework pays a coupon, and says so before the turn is played
    {
      const g = open({ foeHp: 99, hp: 99, deck: 'atk6.piece,atk5,def3' });
      g.step(3);
      const card = hand(g).find(c => c.stamp === STAMP.piece);
      if (card) {
        g.click(g.onCard(card.node));
        ok(g.texts().includes(ru['note.talons'].replace('{0}', 1)), 'a piecework card on the table does not say what it pays');
        g.click(g.at('btn_start'), 0.2);
        g.step(9);
        ok(coupons(g) === 1, `a piecework card left ${coupons(g)} coupons`);
      }
      ok(!!card, 'no piecework card in a hand of 5 out of a stack of 6 with 2 of them');
    }

    // a link makes the card after it stronger, and the card shows by how much
    {
      const g = open({ foeHp: 99, hp: 99, deck: 'pierce4.link,atk4,def3' });
      g.step(3);
      const cards = hand(g), link = cards.find(c => c.stamp === STAMP.link), next = cards.find(c => !c.stamp);
      if (link) {
        const plus = () => g.texts().filter(x => x === '+' + LINK_BONUS).length;
        g.click(g.onCard(next.node));
        ok(plus() === 0, 'a plain card alone on the table has a bonus');
        g.click(g.onCard(g.placed()[0], 7.5, 10.5)); g.away(); g.step(0.3);
        g.click(g.onCard(hand(g).find(c => c.stamp === STAMP.link).node));
        g.click(g.onCard(hand(g).find(c => !c.stamp).node));
        ok(g.placed().length === 2 && plus() === 1, `a card after a link: ${plus()} marks of +${LINK_BONUS} on the table`);
      }
      ok(!!link, 'no link card in a hand of 5 out of a stack of 6 with 2 of them');
    }
    console.log('stamped cards: the named ones came first, a rush card went down third, a rest that served grew to 6, piecework paid, a link passed +2 on');
  }

  // ── 7b. gold cards: at the table, in a prize, under the counter ──────────
  {
    const coupons = g => Number(g.status().match(new RegExp(ru['status.talons'].replace('{0}', '(\\d+)')))?.[1] ?? NaN);
    const hand = g => {
      const out = g.held().map(node => { g.hover(g.onCard(node)); g.step(0.1); const p = g.tip(); return { node, title: p?.title ?? '', num: p?.num, stamp: p?.stamp?.name ?? '', tip: p }; });
      g.away(); g.step(0.5);
      return out;
    };
    const lit = g => [0, 1, 2, 3].filter(k => g.s3.node(`play_mark_${k}`).tint[0] > 0.9).length;
    const GOLD = Object.fromEntries(Object.keys(STAMPS).filter(k => STAMPS[k].gold).map(k => [k, ru['stamp.' + k]]));
    const sig = cards => cards.map(c => `${c.title} ${c.num} ${c.stamp}`).sort().join(', ');
    /** What the tag of the stack says: the cards left on it, and the cards played and gone. */
    const stack = g => { g.hover(g.at('deck')); g.step(0.2); const m = (g.tip()?.text ?? '').match(/(\d+)\D+(\d+)/); g.away(); g.step(0.3); return m ? [Number(m[1]), Number(m[2])] : []; };

    // a card in duplicate: gold to look at — its tag too — and worth twice its number when it is played
    {
      const g = open({ foeHp: 99, hp: 99, deck: 'atk6.twice,def3' });
      g.step(3);
      const cards = hand(g), gold = cards.filter(c => c.stamp === GOLD.twice), plain = cards.filter(c => !c.stamp);
      ok(cards.length === 4 && gold.length === 2 && gold.every(c => c.title === ru['type.atk'] && c.num === 6), `the deck of four is not all in the hand (${sig(cards)})`);
      ok(gold.every(c => c.tip.gold && c.node.sheen) && plain.every(c => !c.tip.gold && !c.node.sheen), 'gold cards and plain ones are not told apart: the tag and the gleam');
      ok(gold[0]?.tip.stamp.text === ru['stamp.twice.text'] && gold[0].tip.stamp.mark.length === 5, `the tag of a gold card does not say what it does (${JSON.stringify(gold[0]?.tip.stamp)})`);
      g.click(g.onCard(gold[0].node));
      ok(g.texts().includes('+6'), `a strike of 6 in duplicate on the table does not show its +6 (${g.texts().filter(x => /^[+=]/.test(x))})`);
      g.click(g.at('btn_start'), 0.2);
      let word = false;
      for (let k = 0; k < 16; k++) { g.step(0.25); word ||= g.texts().includes(ru['fire.hit'].replace('{0}', 12)); }
      ok(word, 'a strike of 6 in duplicate did not strike for 12');
    }

    // the everlasting card is back in the hand the turn after it is played: it never leaves the stack
    {
      let g, cards;
      for (let k = 0; k < 8; k++) {
        g = open({ foeHp: 99, hp: 99, deck: 'atk5.eternal,def4,def3,heal4' });
        g.step(3);
        cards = hand(g);
        if (cards.some(c => c.stamp === GOLD.eternal)) break;
      }
      ok(cards.some(c => c.stamp === GOLD.eternal), 'eight shuffles, and never an everlasting card in the first hand');
      const ever = list => list.filter(c => c.stamp === GOLD.eternal), rest = list => sig(list.filter(c => c.stamp !== GOLD.eternal));
      const sum = list => ever(list).reduce((a, c) => a + c.num, 0);
      const first = rest(cards), had = ever(cards).length, [left] = stack(g);
      ok(ever(cards).every(c => c.num === 5 && c.title === ru['type.atk']), `an everlasting strike of 5 begins the shift as ${ever(cards).map(c => c.title + ' ' + c.num)}`);
      for (let turn = 1; turn <= 3; turn++) {
        g.click(g.onCard(ever(hand(g))[0].node));
        g.click(g.at('btn_start'), 0.2);
        let note = false;
        for (let k = 0; k < 36; k++) { g.step(0.25); note ||= g.texts().includes(ru['note.eternal'].replace('{0}', ETERNAL_GROWTH)); }
        const now = hand(g), [pile, gone] = stack(g);
        ok(rest(now) === first && ever(now).length === had, `turn ${turn}: the everlasting strike was played and the hand is ${sig(now)}; the rest of it was ${first}`);
        ok(sum(now) === 5 * had + ETERNAL_GROWTH * turn && note, `turn ${turn}: the everlasting strikes in the hand come to ${sum(now)}, not ${5 * had + ETERNAL_GROWTH * turn}${note ? '' : '; and nothing said so'}`);
        ok(pile === left && gone === 0, `turn ${turn}: the stack holds ${pile} and ${gone} are gone; it held ${left}`);
      }
      // a plain card does leave
      g.click(g.onCard(hand(g).find(c => !c.stamp).node));
      g.click(g.at('btn_start'), 0.2);
      g.step(9);
      const [pile, gone] = stack(g);
      ok(pile === left - 1 && gone === 1, `a plain card played: the stack holds ${pile} of ${left}, ${gone} gone`);
    }

    // the five-year plan: every place on the table is lit, the plan goes down on top of a full turn, a card
    // more goes down after it — and taking the plan back takes back what it let in
    {
      const g = open({ foeHp: 99, hp: 99, deck: 'heal5.plan,atk4,def3' });     // six cards, five in the hand: a plan is always among them
      g.step(3);
      const plain = () => hand(g).filter(c => !c.stamp), plan = () => hand(g).find(c => c.stamp === GOLD.plan);
      ok(!!plan() && lit(g) === TABLE, `${lit(g)} places are lit with the plan in the hand`);
      g.click(g.onCard(plain()[0].node)); g.click(g.onCard(plain()[0].node));
      g.click(g.onCard(plain()[0].node), 0.2);
      ok(g.placed().length === 2 && g.said() === ru['say.maxCards'].replace('{0}', 2), `a third plain card before the plan: ${g.placed().length} on the table, said "${g.said()}"`);
      g.step(0.5);
      g.click(g.onCard(plan().node));
      ok(g.placed().length === 3, `the plan on top of two cards: ${g.placed().length} on the table`);
      g.click(g.onCard(plain()[0].node));
      ok(g.placed().length === TABLE, `a card after the plan: ${g.placed().length} on the table`);
      if (g.held().length) {
        g.click(g.onCard(g.held()[0]), 0.2);
        ok(g.placed().length === TABLE && g.said() === ru['say.tableFull'].replace('{0}', TABLE), `a fifth card: ${g.placed().length} on the table, said "${g.said()}"`);
        g.step(0.5);
      }
      g.click(g.onCard(g.placed()[2], 7.5, 10.5)); g.away(); g.step(0.5);          // the plan was the third to go down
      ok(g.placed().length === 2 && g.held().length === 3, `the plan taken back: ${g.placed().length} on the table, ${g.held().length} in the hand`);
      g.click(g.onCard(plan().node)); g.click(g.onCard(plain()[0].node));
      g.click(g.at('btn_start'), 0.2);
      g.step(9);
      ok(g.held().length === 5 && !g.placed().length, `after a turn of four cards: ${g.held().length} in the hand, ${g.placed().length} on the table`);
    }

    // the act of acceptance: a machine left with next to nothing is written off — and one with a little more is not
    for (const [foeHp, won] of [[ACCEPT_AT, true], [ACCEPT_AT + 1, false]]) {
      const g = open({ foeHp, hp: 99, deck: 'def4.accept,heal4' });              // nothing in this deck can hurt the machine
      g.step(3);
      g.click(g.onCard(hand(g).find(c => c.stamp === GOLD.accept).node));
      g.click(g.at('btn_start'), 0.2);
      let note = false;
      for (let k = 0; k < 40; k++) { g.step(0.25); note ||= g.texts().includes(ru['note.accept']); }
      ok(note === won && (g.prizes().length === PRIZES) === won, `a machine on ${foeHp}: the act ${note ? 'was' : 'was not'} signed, ${g.prizes().length} prizes on the tray`);
      if (!won) ok(g.held().length === 4, `the shift goes on with ${g.held().length} cards in the hand`);
    }

    // a gold prize cannot be told from its back; picked, it is named for what it is, on gold paper
    {
      const g = open({ prize: true, shift: 5, gold: true });
      g.step(1.5);
      const prizes = g.prizes();
      g.hover(g.onCard(prizes[0], 7.5, 10.5));
      g.step(0.3);
      ok(g.hint() === ru['hint.prize'] && prizes.every(n => !n.sheen), 'a gold card can be told from its back');
      const mine = g.pick(prizes[1]), tip = g.tip();
      if (tip?.gold) {
        ok(g.said().startsWith(ru['say.prizeGold'].split('{')[0]) && g.said().includes(tip.stamp.name), `"${g.said()}" for a gold ${tip.title} «${tip.stamp.name}»`);
        ok(!!mine?.sheen && Object.values(GOLD).includes(tip.stamp.name), 'the gold card held up has no gleam, or no name');
      } else ok(tip?.rare || tip?.title === ru['type.copy'], `with ?gold a prize that can be gold is not: ${tip?.title}`);      // a rare card and carbon paper are never gold
      g.keep();
      g.step(4);
      ok(g.s3.nodesWith('offer_').filter(n => n.visible).length === 4, 'the hatch did not open after a gold prize');
    }

    // under the counter: the supply manager says so, the card costs what a gold card costs, and it can be bought
    {
      const g = open({ shop: true, shift: 5, gold: true });
      g.step(3);
      ok(g.said() === ru['shop.gold'], `with a gold card on the shelf the supply manager says "${g.said()}"`);
      const shelf = g.s3.nodesWith('offer_').filter(n => n.visible), found = [];
      for (const n of shelf) { g.hover(g.at(n.name)); g.step(0.2); if (g.tip()?.gold) found.push({ n, tip: g.tip() }); }
      ok(found.length === 1 && !!found[0].n.sheen, `${found.length} gold cards on the shelf`);
      const had = coupons(g);
      g.hover(g.at(found[0].n.name)); g.step(0.2);
      g.click(g.at(found[0].n.name), 0.4);
      const paid = had - coupons(g);
      ok(paid >= 2 + GOLD_PRICE && paid <= had && g.said().includes(found[0].tip.stamp.name), `a gold card bought for ${paid} of ${had} coupons; said "${g.said()}"`);
    }
    console.log(`gold cards: a strike in duplicate struck for 12, the everlasting strike came back three turns running, stronger each time, the plan took four cards, the act was signed at ${ACCEPT_AT} and not at ${ACCEPT_AT + 1}; one was picked as a prize and one bought`);
  }

  // ── 7c. the awards taken along: each of them at work in the room ────────
  {
    const { AWARDS, EYE_SHOWN, SEAL_CHOICES, STORE_OFF, rerollPrice } = await import('../src/game/Rules.js');
    const coupons = g => Number(g.status().match(new RegExp(ru['status.talons'].replace('{0}', '(\\d+)')))?.[1] ?? NaN);
    const hand = g => {
      const out = g.held().map(node => { g.hover(g.onCard(node)); g.step(0.1); const p = g.tip(); return { node, title: p?.title ?? '', num: p?.num, stamp: p?.stamp?.name ?? '' }; });
      g.away(); g.step(0.5);
      return out;
    };
    /** The tags of the cards that lie there to be picked, left to right; a face-down one has the hint of all face-down ones. */
    const read = (g, nodes) => nodes.map(n => { g.hover(g.onCard(n, 7.5, 10.5)); g.step(0.3); const p = g.tip(), shut = g.hint() === ru['hint.prize']; g.away(); g.step(0.2); return { n, shut, tip: p }; });
    const plain = ru['stamp.rush'] && Object.keys(STAMPS).filter(k => !STAMPS[k].gold).map(k => ru['stamp.' + k]);

    // «ударник»: the first card played in a shift works twice — it is said beforehand, shown on the card, and over after that card
    {
      const g = open({ awards: 'shock', foeHp: 99, hp: 99, deck: 'atk6,def4' });
      g.step(3);
      const note = ru['note.shock'], strike = () => hand(g).find(c => c.title === ru['type.atk']).node;
      ok(g.texts().includes(note), `a shift begins with the shock worker, and nothing says so (${g.texts().filter(x => /[А-Я]/.test(x)).slice(0, 6)})`);
      g.click(g.onCard(strike()));
      ok(g.texts().includes('+6') && g.texts().includes(note), `the first strike of the shift, a 6, does not show its +6 (${g.texts().filter(x => /^[+=]/.test(x))})`);
      g.click(g.at('btn_start'), 0.2);
      let word = false;
      for (let k = 0; k < 16; k++) { g.step(0.25); word ||= g.texts().includes(ru['fire.hit'].replace('{0}', 12)); }
      ok(word, 'the first strike of the shift did not strike twice');
      g.step(6);
      ok(!g.texts().includes(note), 'the shock worker is still announced on the second turn');
      g.click(g.onCard(strike()));
      ok(!g.texts().includes('+6'), 'the second turn has a card that works twice as well');
      const p = open({ foeHp: 99, hp: 99, deck: 'atk6,def4' });
      p.step(3);
      p.click(p.onCard(hand(p).find(c => c.title === ru['type.atk']).node));
      ok(!p.texts().includes(note) && !p.texts().includes('+6'), 'a shock worker without the award');
    }

    // «глаз-алмаз»: some of the prize lies face up. Such a card says what it is; a finger is asked before it takes it
    {
      const g = open({ prize: true, shift: 5, awards: 'eye' });
      g.step(1.5);
      ok(g.said() === ru['say.prizeEye'].replace('{0}', EYE_SHOWN), `the prize with the sharp eye: "${g.said()}"`);
      const cards = read(g, g.prizes()), up = cards.filter(c => !c.shut);
      ok(cards.length === PRIZES && up.length === EYE_SHOWN && up.every(c => c.tip?.title && c.tip.text), `${up.length} of ${cards.length} prize cards lie face up, ${EYE_SHOWN} should`);
      g.tap(g.onCard(up[0].n, 7.5, 10.5), 0.5);
      ok(!g.mine() && g.prizes().length === PRIZES && g.slip()?.tip.title === up[0].tip.title && !!g.stub(ru['key.pick']), `a touch of a face-up prize: ${g.mine() ? 'taken at once' : 'lies there'}, the slip says "${g.slip()?.tip.title}", the stub ${g.stub()?.text}`);
      g.tap(g.onStub(ru['key.pick']), 0.2);
      g.away(); g.step(1.6);
      ok(g.mine() === up[0].n && g.tip()?.title === up[0].tip.title && g.tip().num === up[0].tip.num, `the face-up card picked is not the one held up: ${g.tip()?.title} ${g.tip()?.num}`);
      g.keep();
      g.step(4);
      ok(g.s3.nodesWith('offer_').filter(n => n.visible).length === 4, 'the hatch did not open after a prize picked with open eyes');
      // a face-down one next to it is still taken blind, and at once; a mouse takes a face-up one with a click
      const b = open({ prize: true, shift: 5, awards: 'eye' });
      b.step(1.5);
      const shut = read(b, b.prizes()).find(c => c.shut);
      b.tap(b.onCard(shut.n, 7.5, 10.5), 0.2); b.away(); b.step(1.6);
      ok(!!b.mine(), 'a touch of a face-down prize did not take it');
      const m = open({ prize: true, shift: 5, awards: 'eye' });
      m.step(1.5);
      const seen = read(m, m.prizes()).find(c => !c.shut);
      ok(m.pick(seen.n) === seen.n, 'a click on a face-up prize did not take it');
      const none = open({ prize: true, shift: 5 });
      none.step(1.5);
      ok(read(none, none.prizes()).every(c => c.shut) && none.said() === ru['say.prize'], 'a prize card lies face up, and no sharp eye');
    }

    // «личный штамп»: before the first hand three cards of the deck lie on the table, each with a stamp; one keeps it
    {
      const g = open({ awards: 'seal', foeHp: 99, hp: 99 });
      g.step(2);
      const three = g.prizes(), size = starterDeck({}).length;
      ok(three.length === SEAL_CHOICES && g.said() === ru['say.seal'] && !g.held().length, `${three.length} cards to stamp, ${g.held().length} in the hand, said "${g.said()}"`);
      const cards = read(g, three);
      ok(cards.every(c => !c.shut && plain.includes(c.tip?.stamp?.name)), `a card to stamp has no stamp on it: ${cards.map(c => c.tip?.stamp?.name)}`);
      ok(new Set(cards.map(c => c.tip.stamp.name)).size === three.length && new Set(cards.map(c => c.tip.title)).size === three.length, `two of a stamp or of a kind: ${cards.map(c => c.tip.title + ' ' + c.tip.stamp.name)}`);
      const boxes = three.map(n => [g.onCard(n, 0, 0), g.onCard(n, 15, 21)]);
      ok(boxes.every(([a, b]) => a[0] >= 0 && b[0] <= W && b[0] - a[0] >= 30 && b[1] <= ASK_SLIP.y), `the cards to stamp are too small for a finger, or lie under the slip: ${JSON.stringify(boxes)}`);
      // a finger: the first touch reads the card, the stub stamps it
      g.tap(g.onCard(three[1], 7.5, 10.5), 0.5);
      ok(g.prizes().length === SEAL_CHOICES && g.slip()?.tip.stamp?.name === cards[1].tip.stamp.name && !!g.stub(ru['key.pick']), 'a touch of a card to stamp: no slip that says what the stamp does, or no stub');
      g.tap(g.onStub(ru['key.pick']), 0.2);
      g.away(); g.step(1.6);
      const want = cards[1].tip, name = `${want.title} ${want.num} «${want.stamp.name}»`;
      ok(g.said() === ru['say.sealOpen'].replace('{0}', name) && g.slip()?.tip.foot === ru['foot.seal'], `the card stamped: said "${g.said()}", the slip ends with "${g.slip()?.tip.foot}"`);
      g.keep();
      g.step(5);
      ok(!g.prizes().length && g.held().length === 5, `after the stamp: ${g.prizes().length} cards left lying, ${g.held().length} in the hand`);
      g.click(g.at('deck'), 0.5);
      const pile = g.s3.nodesWith('pile_'), stamps = [];
      for (const n of pile) { g.hover(g.onCard(n, 7.5, 10.5)); g.step(0.1); const p = g.tip(); if (p?.stamp) stamps.push(`${p.title} ${p.num} «${p.stamp.name}»`); }
      ok(pile.length === size && stamps.length === 1 && stamps[0] === name, `the deck of ${pile.length} (it had ${size}) holds the stamped cards [${stamps}], and should hold ${name} alone`);
      const none = open({ foeHp: 99, hp: 99 });
      none.step(2);
      ok(!none.prizes().length, 'cards to stamp, and no personal stamp');
    }

    // «свой человек»: the first swap is free, there is a stamped card on the shelf after the very first shift, and it all costs less
    {
      const g = open({ shop: true, shift: 1, awards: 'store' });
      g.step(3);
      const shelf = () => g.s3.nodesWith('offer_').filter(n => n.visible).map(n => { g.hover(g.at(n.name)); g.step(0.2); return { n, tip: g.tip() }; });
      ok(shelf().some(o => plain.includes(o.tip?.stamp?.name)), 'a friend in supply, and no stamped card on the shelf after the first shift');
      ok(g.texts().includes('0'), 'the key that swaps the goods does not say the swap is free');
      const had = coupons(g);
      g.hover(g.at('hatch_reroll')); g.step(0.2);
      g.click(g.at('hatch_reroll'), 0.6);
      ok(coupons(g) === had, `a free swap cost ${had - coupons(g)} coupons`);
      ok(shelf().some(o => plain.includes(o.tip?.stamp?.name)), 'the swapped shelf has no stamped card');
      g.hover(g.at('hatch_reroll')); g.step(0.2);
      g.click(g.at('hatch_reroll'), 0.6);
      ok(had - coupons(g) === rerollPrice(1, { store: 1 }) && rerollPrice(1, { store: 1 }) === 1, `the second swap cost ${had - coupons(g)}`);
      const p = open({ shop: true, shift: 1 });
      p.step(3);
      const was = coupons(p);
      p.hover(p.at('hatch_reroll')); p.step(0.2);
      p.click(p.at('hatch_reroll'), 0.6);
      ok(was - coupons(p) === 1, `without a friend the first swap cost ${was - coupons(p)}`);
    }
    console.log(`awards: the shock worker's first strike struck for 12 and the second for 6; ${EYE_SHOWN} of ${PRIZES} prize cards lay face up and a finger was asked before it took one; a card of the deck was stamped before the first hand; the first swap at the hatch was free (${AWARDS.length} awards, ${STORE_OFF} off)`);
  }

  // ── 7d. the two kinds that leave something behind: overheating and armour ──
  {
    const SEG = { abcdef: 0, bc: 1, abdeg: 2, abcdg: 3, bcfg: 4, acdfg: 5, acdefg: 6, abc: 7, abcdefg: 8, abcdfg: 9 };
    /** The number a display shows, read off its segments. */
    const shown = (g, name) => Number([0, 1, 2].map(i => SEG[[...'abcdefg'].filter(seg => g.s3.node(`${name}_${i}_${seg}`).override !== g.s3.materials.seg_off).join('')] ?? '').join(''));
    const card = (g, kind) => { for (const node of g.held()) { g.hover(g.onCard(node)); g.step(0.1); if (g.tip()?.title === ru['type.' + kind]) { g.away(); g.step(0.2); return node; } } g.away(); g.step(0.2); return null; };
    const num = (key, text) => { const m = text?.match(new RegExp(ru[key].replace(/[.*+?()]/g, '\\$&').replace(/\{\d\}/g, '(\\d+)'))); return m ? m.slice(1).map(Number) : null; };
    /** Play what is on the table and wait for the next turn to begin (or for the shift to be over). */
    const run = g => { g.click(g.at('btn_start'), 0.2); const words = new Set(); for (let k = 0; k < 36; k++) { g.step(0.25); for (const x of g.texts()) words.add(x); } return words; };

    // «перегрев»: said on the card, shown under the machine as soon as the card is down, and it costs the machine that
    // much as every next turn begins — whatever else happens
    {
      const g = open({ foeHp: 30, hp: 99, deck: 'heat2,def4' });
      g.step(3);
      const heat = card(g, 'heat');
      g.hover(g.onCard(heat)); g.step(0.2);
      ok(g.tip()?.text === ru['text.heat'].replace('{0}', 2) && g.tip().num === 2, `the tag of an overheating card: "${g.hint()}"`);
      g.away(); g.step(0.2);
      ok(!g.texts().some(x => num('note.heat', x)), 'a cold machine is marked as an overheating one');
      g.click(g.onCard(heat));
      ok(g.texts().includes(ru['note.heat'].replace('{0}', 2)), `an overheating card is down, and nothing under the machine says so (${g.texts().filter(x => /[А-Я]/.test(x)).slice(0, 8)})`);
      g.hover(g.at('tablo_dnorm_window')); g.step(0.2);
      ok(g.tip()?.text.includes(ru['calc.heat'].replace('{0}', 2)) && Number(g.tip().num) === 0, `the forecast for the machine with an overheating card down: "${g.hint()}"`);
      g.away();
      const words = run(g);
      ok(words.has(ru['fire.heat'].replace('{0}', 2)), 'an overheating card had its say without a word');
      ok(words.has(ru['note.heatTick'].replace('{0}', 2)), 'the machine lost its reserve to the heat without a word');
      ok(shown(g, 'tablo_norm') === 28, `a machine of 30, overheated by 2, begins the next turn with ${shown(g, 'tablo_norm')}`);
      ok(g.texts().includes(ru['note.heat'].replace('{0}', 2)), 'the overheating is not marked on the turn after the card');
      const second = card(g, 'heat');                     // one more of them: they add up
      g.click(g.onCard(second));
      ok(g.texts().includes(ru['note.heat'].replace('{0}', 4)), 'a second overheating card on the table does not add to the first');
      run(g);
      ok(shown(g, 'tablo_norm') === 24, `overheated by 2 and by 2 more, a machine of 28 begins the next turn with ${shown(g, 'tablo_norm')}`);
      // the last of its reserve: the shift is won before it moves
      const k = open({ foeHp: 2, hp: 99, deck: 'heat2,def4' });
      k.step(3);
      k.click(k.onCard(card(k, 'heat')));
      k.click(k.at('btn_start'), 0.2);
      ok(k.until(() => k.prizes().length === PRIZES, 14), 'a machine that overheated to nothing did not lose the shift');
      ok(!k.s3.nodesWith('foe_').some(n => /^foe_\d+$/.test(n.name) && n.visible), 'a machine that overheated to nothing laid out one more move');
    }

    // «бронь»: a shield, and what the machine has not eaten of it stands in the next turn: it is marked over the reader,
    // it stops a strike with no shield played, and a ram strikes with it
    {
      const g = open({ foeHp: 99, hp: 99, deck: 'guard9,ram2' });
      g.step(3);
      const guard = card(g, 'guard');
      g.hover(g.onCard(guard)); g.step(0.2);
      ok(g.tip()?.text === ru['text.guard'].replace('{0}', 9) && g.tip().num === 9, `the tag of an armour card: "${g.hint()}"`);
      g.away(); g.step(0.2);
      g.click(g.onCard(guard));
      g.hover(g.at('tablo_dout_window')); g.step(0.2);
      const left = num('calc.guard', g.tip()?.text)?.[0], hit = num('calc.foeHit', g.tip()?.text);
      ok(left >= 1 && left <= 9 && left === 9 - (hit?.[0] ?? 0) && (!hit || hit[1] === 9), `armour of 9 down: the forecast says "${g.hint()}"`);
      g.away(); g.step(0.2);
      const mark = g.texts().map(x => num('note.guardLeft', x) ?? num('note.guard', x)).find(Boolean);
      ok(mark?.[0] === 9 && (mark[1] ?? 9) === left, `armour of 9 down, ${left} of it to stay: the mark over the reader says ${mark}`);
      const words = run(g);
      ok(words.has(ru['fire.guard'].replace('{0}', 9)), 'an armour card had its say without a word');
      const kept = g.texts().map(x => num('note.guardLeft', x) ?? num('note.guard', x)).find(Boolean);
      ok(kept?.[0] === left, `${left} of the armour should stand in the next turn, the mark says ${kept}`);
      g.hover(g.at('tablo_dout_window')); g.step(0.2);
      const next = num('calc.foeHit', g.tip()?.text);
      ok(!next || next[1] === left, `the armour that stands is not the shield the machine's strike meets: "${g.hint()}"`);
      g.away(); g.step(0.2);
      const ram = card(g, 'ram');
      g.click(g.onCard(ram));
      ok(g.texts().includes('+' + left), `a ram of 2 with ${left} of armour standing does not show its +${left} (${g.texts().filter(x => /^[+=]/.test(x))})`);
      g.hover(g.at('tablo_dnorm_window')); g.step(0.2);
      ok(num('calc.hit', g.tip()?.text)?.[0] === 2 + left || g.tip()?.text.includes(ru['calc.breach'].split('{')[0]), `a ram of 2 with ${left} of armour: "${g.hint()}"`);
      g.away();
      console.log(`new kinds: a machine of 30 overheated by 2 began its turns with 28 and, a card later, 24 — and one of 2 never made its move; ${left} of an armour of 9 stood in the next turn and a ram struck with it`);
    }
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
    ok(g.sheet().lines.includes(ru['order.mouse']) && !g.sheet().lines.includes(ru['order.touch']), 'the order does not tell a mouse how to read a card');
    g.tap(MIDDLE, 0.2);
    ok(!g.sheet(), 'a touch does not put the order down');
    g.step(3);
    ok(g.held().length === 5, 'no hand after the order was read');
    ok(!open({}, { order: true, runs: 2 }).sheet(), 'the order is pushed at someone who has a quarter behind them');

    // on a first night a finger is told, where the program's name would stand, how to read a card
    ok(g.until(() => g.said() === ru['hint.touch']), `a finger on its first night is told "${g.said()}"`);
    ok(g.texts().includes(ru['cap.start']) && g.texts().includes(ru['cap.discard']), 'the button and the key have no words on them');

    // a finger kept down reads: the card rises, its tag comes out, and letting go plays nothing
    const first = g.held()[1], spot = g.onCard(first);
    g.hold(spot, 0.6);
    ok(near(first.t, handPose(cam, 1, 5, true).t, 0.004), 'the card under a finger did not rise out of the hand');
    ok(g.tip()?.foot === ru['tip.tap'].replace('{0}', ru['do.play']), `the tag of a card under a finger ends with "${g.tip()?.foot}"`);
    const hung = g.tagAt();
    ok(hung && hung.above && hung.x >= 0 && hung.x + hung.w <= W && hung.y >= 12, `the tag of a card under a finger is at ${JSON.stringify(hung)}`);
    g.lift(0.5);
    ok(g.held().length === 5 && g.placed().length === 0, 'a finger that was only reading played the card');
    // a quick touch plays it at once: no second touch is asked for
    g.tap(g.onCard(g.held()[1]), 0.5);
    ok(g.held().length === 4 && g.placed().length === 1, 'a quick touch of a card did not play it');
    ok(tips.length === 0, 'a tag is out after the card was played with a quick touch');
    g.tap(g.onCard(g.placed()[0], 7.5, 10.5), 0.5);
    ok(g.held().length === 5 && g.placed().length === 0, 'a quick touch of a card on the table did not take it back');
    g.tap(g.onCard(g.held()[0]), 0.4);
    g.tap(g.onCard(g.held()[0]), 0.4);
    ok(g.held().length === 3 && g.placed().length === 2, 'two cards touched once each, and not both of them were played');
    // under a finger the two stands read out whole: the route of the quarter, and the modules
    g.hold(g.at('route_lamp_3'), 0.5);
    ok(g.tip()?.title === ru['route.title'] && g.tip().text.split('\n').length === SHIFTS && g.tip().text.includes(ru['prog.committee']), `the route under a finger says "${g.hint()}"`);
    ok(g.tagAt() && g.tagAt().x >= 0 && g.tagAt().x + g.tagAt().w <= W && g.tagAt().y + g.tagAt().h <= H, 'the route read out whole does not fit the screen');
    g.lift();
    g.hold(g.at('toggle_nut_2'), 0.5);
    ok(g.tip()?.title === ru['mods.title'] && g.tagAt().x + g.tagAt().w <= W, `the modules under a finger say "${g.hint()}"`);
    g.lift();
    ok(g.held().length === 3 && g.placed().length === 2, 'reading the stands moved a card');
    // the button: a finger kept on it reads it, a quick touch presses it
    const foes = () => g.s3.nodesWith('foe_').filter(n => /^foe_\d+$/.test(n.name)).map(n => n.name).join();
    let before = foes();
    g.hold(g.at('btn_start'), 0.5);
    ok(g.tip()?.title === tipOf(ru['hint.start']).title && g.tip().foot === ru['tip.tap'].replace('{0}', ru['do.launch']), `the button under a finger says "${g.hint()}" / "${g.tip()?.foot}"`);
    g.lift(0.4);
    ok(g.placed().length === 2 && foes() === before, 'a finger that was reading the button launched the turn');
    g.tap(g.at('btn_start'), 0.2);
    g.step(9);
    ok(g.held().length === 5 && g.placed().length === 0 && foes() !== before, 'a quick touch of the button did not launch the turn');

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
    ok(pile.filter(n => n.tint[0] < 0.5).length === 2, `${pile.filter(n => n.tint[0] < 0.5).length} cards lie dark, two were played`);
    const boxes = pile.map(n => [g.onCard(n, 0, 0), g.onCard(n, 15, 21)]);
    ok(boxes.every(([a, b]) => a[0] >= 0 && b[0] <= W && a[1] >= 22 && b[1] <= H), 'the spread deck does not fit the screen');
    g.hover(g.onCard(pile[0], 7.5, 10.5));
    g.step(0.2);
    ok(g.tip()?.title && g.tip().text, 'a card of the spread deck has no tag');
    g.click(g.onCard(pile[0], 7.5, 10.5), 0.3);
    ok(g.s3.nodesWith('pile_').length === size, 'a click on a card put the deck away');
    ok(g.stub(ru['deck.close'])?.box === undefined || g.stub(ru['deck.close']).box.y === DECK_STUB.y, 'the stub that puts the deck away is not where it is kept');
    ok(boxes.every(([, b]) => b[1] <= DECK_STUB.y - 2), 'the spread deck lies on the stub that puts it away');
    g.click([W >> 1, H - 4], 0.4);
    ok(g.s3.nodesWith('pile_').length === 0 && g.held().length === 5, 'the deck was not put away, or the hand did not come back');
    // a finger: a touch of the stack spreads it, a finger kept on a card reads it, the stub puts it all away
    g.tap(g.at('deck'), 0.5);
    pile = g.s3.nodesWith('pile_');
    ok(pile.length === size, 'a touch of the stack did not spread the deck');
    g.hold(g.onCard(pile[3], 7.5, 10.5), 0.5);
    ok(g.tip()?.title && g.tip().text, 'a card of the spread deck says nothing under a finger');
    g.lift();
    g.tap(g.onCard(pile[3], 7.5, 10.5), 0.3);
    ok(g.s3.nodesWith('pile_').length === size, 'a touch of a card put the deck away');
    g.tap(g.onStub(ru['deck.close']), 0.4);
    ok(g.s3.nodesWith('pile_').length === 0 && g.held().length === 5, 'the stub did not put the deck away');
    g.away();

    // the clipboard holds the order for whoever wants to read it again
    g.click(g.at('clipboard'), 0.5);
    ok(g.sheet()?.title === ru['order.title'], 'the clipboard does not show the order');
    g.click(MIDDLE, 0.3);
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
    ok(g.said() === `«${ru['prog.ledger']}»`, `with a plain program the top line reads "${g.said()}"`);

    // a finger at the prize: kept on a card it reads what a touch will do; a quick touch picks the card
    g = open({ prize: true });
    g.step(1.5);
    const at = g.onCard(g.prizes()[1], 7.5, 10.5);
    g.hold(at, 0.5);
    ok(g.tip()?.foot === ru['tip.tap'].replace('{0}', ru['do.pick']), `a prize under a finger ends its tag with "${g.tip()?.foot}"`);
    g.lift(0.5);
    ok(g.lying().length === PRIZES && !g.mine() && g.said() === ru['say.prize'], 'a finger that was reading a prize picked it');
    g.tap(at, 0.2);
    g.step(1.4);
    ok(g.mine() && g.slip()?.box === PRIZE_SLIP && g.slip().tip.title && g.slip().tip.text, `after a quick touch the card held up says "${g.hint()}"`);
    const taken = g.slip()?.tip.title;
    // a finger on a card you did not get reads it; a touch of it takes nothing
    const other = g.onCard(g.lying()[0], 7.5, 10.5);
    g.hold(other, 0.4);
    ok(g.mine() && tips[0]?.tip.foot === ru['foot.missed'], `a card you did not pick ends its tag with "${tips[0]?.tip.foot}"`);
    g.lift();
    g.tap(other, 0.3);
    g.tap([W - 20, 60], 0.3);
    ok(g.mine() && g.lying().length === PRIZES - 1, 'a touch past the stub settled the card');
    g.tap(TAKE, 0.2);                                                           // the stub says what it does: one touch is enough
    g.step(0.8);
    ok(!g.mine() && g.said().startsWith(ru['say.prizeTaken'].split('{')[0]), `after a touch of the stub the room says "${g.said()}"`);
    g.step(5);
    const shelf = () => g.s3.nodesWith('offer_').filter(n => n.visible);
    ok(g.prizes().length === 0 && shelf().length === 4, 'the hatch did not open after the card went into the deck');

    // at the hatch nothing can be taken back, so a finger points first: the slip at the bottom says what the
    // thing is, the stub under it — what a press does; the stub, or one more touch of the thing, does it.
    // Here the purse is empty: what you cannot pay for says so on its slip, its stub is faded and sells nothing
    const purse = () => Number(g.status().match(/(\d+)$/)?.[1]);
    {
      const dear = shelf()[0];
      g.tap(g.at(dear.name), 0.4);
      ok(purse() === 0 && tips.length === 0 && g.slip()?.box === ASK_SLIP && /\d+/.test(g.slip().tip.foot ?? ''), `a card beyond your means: ${tips.length} tags, the slip ends with "${g.slip()?.tip.foot}"`);
      ok(g.stub()?.box.y === ASK_STUB.y && g.stub().look.faded, `the stub of a card beyond your means is ${g.stub()?.look.faded ? 'faded' : 'awake'}`);
      g.tap(g.onStub(), 0.5);
      ok(shelf().includes(dear) && shelf().length === 4, 'a faded stub sold the card');
    }
    // the bell: pointed at, then pressed a second time — that closes the hatch as the stub would
    g.tap(g.at('hatch_bell'), 0.4);
    ok(shelf().length === 4 && g.slip()?.tip.title === tipOf(ru['hint.bell']).title && g.stub()?.text === ru['do.close'] && !g.stub().look.faded, 'the first touch of the bell closed the hatch');
    g.tap(g.at('hatch_bell'), 0.2);
    g.step(3);
    ok(g.inHall(), 'the second touch of the bell did not close the hatch');
    // …and in the corridor: a touch of a door says what is behind it, the stub walks in
    g.tap(g.onDoor(1), 0.4);
    ok(g.inHall() && Math.abs(g.hall.node('door_1').r[1]) < 0.01, 'the first touch of a door opened it');
    ok(g.slip()?.box === ASK_SLIP && /\d+-\d+/.test(g.slip().tip.text) && !g.slip().tip.foot && g.stub()?.text === ru['do.enter'], `a door pointed at: "${g.hint()}", the stub "${g.stub()?.text}"`);
    g.tap(g.onDoor(0), 0.4);
    ok(g.inHall() && Math.abs(g.hall.node('door_0').r[1]) < 0.01 && g.slip().tip.title === `«${nameOf(g.signOf(0))}»`, 'a touch of another door walked in, or did not move the slip');
    g.tap(g.onStub(ru['do.enter']), 0.2);
    g.step(0.6);
    ok(Math.abs(g.hall.node('door_0').r[1]) > 0.5, 'the stub did not open the door pointed at');
    g.step(4.5);
    ok(!g.inHall() && g.held().length >= 4, 'the stub of a door did not lead into the room');
    // a finger held on the «СБРОС» key reads it; with no card on the table a touch of it swaps nothing
    g.hold(g.at('key_7'), 0.5);
    ok(g.tip()?.foot === ru['tip.tap'].replace('{0}', ru['do.discard']), `the key under a finger ends its tag with "${g.tip()?.foot}"`);
    g.lift();
    // …and with coupons in the purse: point at a card, at another thing, at nothing — and only then buy it with the stub
    g = open({ shop: true });
    g.step(3);
    const had = purse(), card = shelf()[0];
    g.tap(g.at(card.name), 0.4);
    ok(shelf().length === 4 && purse() === had, 'the first touch of a card on the shelf bought it');
    ok(tips.length === 0 && g.slip()?.box === ASK_SLIP && g.slip().tip.title && !g.slip().tip.foot, `a card pointed at: ${tips.length} tags, the slip ends with "${g.slip()?.tip.foot}"`);
    const cost = Number(g.stub()?.look.price);
    ok(g.stub()?.box.y === ASK_STUB.y && g.stub().text === ru['key.buy'] && cost > 0 && !g.stub().look.faded, `under the slip of a card: "${g.stub()?.text}"`);
    g.tap(g.at('hatch_reroll'), 0.4);                                           // pointing at another thing moves the slip, and buys nothing
    ok(shelf().length === 4 && purse() === had && g.slip()?.tip.title === tipOf(ru['hint.reroll']).title && g.stub()?.text === ru['key.swap'] && g.stub().look.price === 1, `the swap key pointed at: "${g.stub()?.text}"`);
    g.tap([W >> 1, ASK_SLIP.y + 20], 0.3);                                       // a touch of the slip itself lets go of the thing
    ok(!g.stub() && purse() === had, 'a touch past the thing pointed at pressed it, or left its stub out');
    g.tap(g.at(card.name), 0.4);
    g.tap(g.onStub(), 0.2);
    g.step(0.8);
    ok(shelf().length === 3 && purse() === had - cost, `the stub did not buy the card: ${shelf().length} goods, ${purse()} coupons of ${had}`);
    ok(!g.stub(), 'the stub stays out after the card was bought');
    g.tap(g.at(shelf()[0].name), 0.4);                                          // one more touch of the thing pointed at does what the stub would
    const next = Number(g.stub()?.look.price), left = purse();
    g.tap(g.at(shelf()[0].name), 0.2);
    g.step(0.8);
    ok(shelf().length === 2 && purse() === left - next, 'a second touch of the thing pointed at did not buy it');
    // a finger kept on a thing of the shelf reads it and buys nothing, however long it stays
    const third = shelf()[0], purse3 = purse();
    g.hold(g.at(third.name), 0.8);
    ok(g.slip()?.box === ASK_SLIP && !g.stub(), 'a finger kept on a thing: no slip for it, or a stub under the finger');
    g.lift(0.4);
    ok(shelf().includes(third) && purse() === purse3 && g.stub(), 'a finger that was reading bought the thing, or the stub did not come out when it was lifted');
    console.log(`order read and put down; a finger kept down reads, a quick touch presses (cards, stands, button, prize ${taken}); a purchase and a door are pointed at and pressed with a stub; empty turn played; deck of ${size} spread; "${formula}"`);
  }

  // ── 9. the personnel office: a slip of paper under the list says what a perk gives ──
  {
    const { YardScene, PERK_SLIP, PERK_STUB, ROW_H, AWARD_SLIP, AWARD_STUB } = await import('../src/scenes/YardScene.js');
    const { PERKS, perkPrice, maxHp, AWARDS, AWARD_SLOTS, awardBonus } = await import('../src/game/Rules.js');
    const yard = await loadGlb('art/yard.glb'), KEY = 'tiny-third-shift/save-v1';
    const office = (save, page = 'perks') => {
      store.clear();
      store.set(KEY, JSON.stringify(save));
      let clicks = [];
      const pointer = { inside: false, x: 0, y: 0, touch: false, down: false, consumeClick() {}, consumeKey() { return null; }, takeClicks() { const c = clicks; clicks = []; return c; } };
      const scene = new YardScene({ renderer: screen, pointer, assets: { yard }, debug: {}, sfx: new Proxy({}, { get: () => () => {} }), voice: { say() {} }, goto() {} }, page);
      scene.init();
      const o = {
        frame() { slips = []; lines = []; stubs = []; scene.update(1 / 60); scene.render(screen); },
        stub: () => stubs.find(b => b.box.y === (page === 'perks' ? PERK_STUB : AWARD_STUB).y) ?? null,       // the key under the slip; the buttons of the menu are keys too
        /** A button of the menu, by its word; and the middle of a row of the awards, found as a perk's is. */
        key: text => stubs.find(b => b.text === text) ?? null,
        award(id) { o.frame(); return [W >> 1, lines.find(l => l.text === ru['award.' + id] && !l.onPaper).y + 3]; },
        slip: () => slips[0]?.tip ?? null,
        /** The middle of a perk's row: found by where its name is typed. */
        row(id) { o.frame(); return [W >> 1, lines.find(l => l.text === ru['perk.' + id] && !l.onPaper).y + 3]; },
        point([x, y]) { Object.assign(pointer, { inside: true, x, y, touch: false }); o.frame(); },
        press([x, y], touch = false) { Object.assign(pointer, { inside: true, x, y, touch }); clicks.push({ x, y, touch, held: 0.08, moved: 0 }); o.frame(); o.frame(); },
        saved: () => JSON.parse(store.get(KEY)),
      };
      o.frame();
      return o;
    };
    const tough = PERKS.find(p => p.id === 'tough'), price = perkPrice(tough, {}), hp = l => String(maxHp([], { tough: l }));

    let o = office({ seniority: price + 1, perks: {} });
    ok(o.slip()?.title === ru['perks.aboutTitle'] && o.slip().foot === ru['perks.hover'], `with nothing pointed at the slip says "${o.slip()?.title}"`);
    const back = lines.find(l => l.text === ru['menu.back']), box = slips[0].box;
    ok(box === PERK_SLIP && PERK_STUB.y + PERK_STUB.h + 2 <= back.y - 8, 'the slip or its stub lies on the button under it');
    ok(ROW_H >= 22 && !o.stub(), `the rows are ${ROW_H} px tall; a stub is out for a mouse`);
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

    // a finger: a touch of a row picks it — its slip comes up, and under the slip the stub that takes the perk
    o = office({ seniority: 9, perks: { union: 1 } });
    const on = b => [b.x + (b.w >> 1), b.y + (b.h >> 1)], cost = id => perkPrice(PERKS.find(p => p.id === id), o.saved().perks);
    o.press(o.row('pack'), true);
    ok(!o.saved().perks.pack && o.slip()?.title === ru['perk.pack'], 'a touch of a row bought the perk');
    ok(o.slip().foot === undefined && o.stub()?.box.y === PERK_STUB.y && o.stub().text === ru['key.perk'] && o.stub().look.price === cost('pack') && !o.stub().look.faded, `a perk picked: the slip ends with "${o.slip().foot}", the stub says "${o.stub()?.text}"`);
    o.press(o.row('pack'), true);
    ok(!o.saved().perks.pack, 'a second touch of the row bought the perk: that is what the stub is for');
    o.press(o.row('blat'), true);
    ok(!o.saved().perks.blat && !o.saved().perks.pack && o.slip()?.title === ru['perk.blat'], 'a touch of another row bought something');
    const paid = cost('blat');
    o.press(on(PERK_STUB), true);
    ok(o.saved().perks.blat === 1 && o.saved().seniority === 9 - paid, `the stub did not take the perk: ${JSON.stringify(o.saved().perks)}, seniority ${o.saved().seniority}`);
    ok(o.slip()?.title === ru['perk.blat'] && o.slip().num === ru['perks.level'].replace('{0}', 1).replace('{1}', PERKS.find(p => p.id === 'blat').max), 'the perk taken is no longer the one picked');
    o.press(o.row('union'), true);
    ok(o.slip()?.foot === ru['perks.owned'] && !o.stub(), `a perk held in full ends its slip with "${o.slip()?.foot}", and has ${o.stub() ? 'a' : 'no'} stub`);
    // one beyond your means: the slip says what is missing, the stub is faded and takes nothing
    o = office({ seniority: 0, perks: {} });
    o.press(o.row('tough'), true);
    ok(o.slip()?.foot === ru['perks.poor'].replace('{0}', price).replace('{1}', 0) && o.stub()?.look.faded, `a perk beyond your means: "${o.slip()?.foot}", the stub ${o.stub()?.look.faded ? 'faded' : 'awake'}`);
    o.press(on(PERK_STUB), true);
    ok(!o.saved().perks.tough, 'a faded stub gave the perk away');
    console.log(`personnel office: slip under the list, «${ru['perk.tough']}» read (${hp(0)} → ${hp(1)}) and bought; a finger picks a row and takes the perk with the stub`);

    // ── 9b. the other page of the office: the awards — got once, and only some of them go with you ──
    const mid = b => [b.x + (b.w >> 1), b.y + (b.h >> 1)], fee = id => AWARDS.find(a => a.id === id).price;
    const click = verb => ru['tip.click'].replace('{0}', verb), worn = () => o.saved().worn, held = () => o.saved().awards;
    o = office({ seniority: fee('shock') + fee('eye') + 2, perks: {} });
    ok(!!o.key(ru['menu.awards']) && !!o.key(ru['menu.back']) && o.key(ru['menu.awards']).box.y === o.key(ru['menu.back']).box.y, 'the perks page has no key to the awards beside the way back');
    ok(o.key(ru['menu.awards']).box.w >= 60 && o.key(ru['menu.awards']).box.h >= 30 && o.key(ru['menu.awards']).box.x + o.key(ru['menu.awards']).box.w <= o.key(ru['menu.back']).box.x, 'the two keys under the perks are too small for a finger, or lie on each other');
    o.press(mid(o.key(ru['menu.awards']).box));
    ok(lines.some(l => l.text === ru['awards.title']) && AWARDS.every(a => lines.some(l => l.text === ru['award.' + a.id])) && !!o.key(ru['menu.perks']), 'the key to the awards did not open their page');
    ok(o.slip()?.title === ru['awards.aboutTitle'] && slips[0].box === AWARD_SLIP && lines.some(l => l.text === ru['awards.slots'].replace('{0}', 0).replace('{1}', AWARD_SLOTS)), `the page of the awards with nothing pointed at: "${o.slip()?.title}"`);
    o.press(mid(o.key(ru['menu.perks']).box));
    ok(lines.some(l => l.text === ru['perks.title']) && PERKS.every(p => lines.some(l => l.text === ru['perk.' + p.id])), 'the key back to the perks did not open them');

    // a mouse: the slip says what the award gives and what a click does; a click gets it, and it goes with you at once
    o = office({ seniority: fee('shock') + fee('eye') + 2, perks: {} }, 'awards');
    o.point(o.award('shock'));
    slip = o.slip();
    ok(slip?.title === ru['award.shock'] && slip.text === ru['award.shock.desc'] && slip.foot === click(ru['perks.do'].replace('{0}', fee('shock'))), `the slip of an award: "${slip?.title}" / "${slip?.foot}"`);
    o.press(o.award('shock'));
    ok(held().join() === 'shock' && worn().join() === 'shock' && o.saved().seniority === fee('eye') + 2, `a click did not get the award: held ${held()}, with you ${worn()}, seniority ${o.saved().seniority}`);
    ok(o.slip().num === ru['awards.worn'] && o.slip().foot === click(ru['awards.leave']), `an award that goes with you: "${o.slip().num}" / "${o.slip().foot}"`);
    o.press(o.award('shock'));
    ok(held().join() === 'shock' && !worn().length && o.saved().seniority === fee('eye') + 2, `a click on an award that goes with you: held ${held()}, with you ${worn()}`);
    ok(o.slip().num === ru['awards.kept'] && o.slip().foot === click(ru['awards.take']), `an award left on file: "${o.slip().num}" / "${o.slip().foot}"`);
    o.press(o.award('shock'));
    o.press(o.award('eye'));
    ok(held().join() === 'shock,eye' && worn().join() === 'shock,eye' && o.saved().seniority === 2, `two awards got: held ${held()}, with you ${worn()}, seniority ${o.saved().seniority}`);
    ok(o.slip().text.includes(String(awardBonus('eye'))), `the slip of the sharp eye does not say how many cards lie face up: ${o.slip().text}`);
    o.point(o.award('seal'));
    ok(o.slip().foot === ru['perks.poor'].replace('{0}', fee('seal')).replace('{1}', 2), `an award beyond your means ends its slip with "${o.slip().foot}"`);
    o.press(o.award('seal'));
    ok(held().join() === 'shock,eye' && o.saved().seniority === 2, 'an award was got on credit');

    // a finger: a touch picks the row, the stub under the slip does the rest; with the places full a third award stays on file
    o = office({ seniority: fee('shock') + 1, perks: {}, awards: ['eye', 'seal', 'store'], worn: ['eye', 'seal'] }, 'awards');
    o.press(o.award('store'), true);
    ok(worn().join() === 'eye,seal' && o.slip()?.title === ru['award.store'], 'a touch of a row took the award along');
    ok(o.slip().foot === ru['awards.full'].replace('{0}', AWARD_SLOTS) && o.stub()?.text === ru['key.take'] && o.stub().look.faded, `the places are full: "${o.slip().foot}", the stub "${o.stub()?.text}" ${o.stub()?.look.faded ? 'faded' : 'awake'}`);
    o.press(mid(AWARD_STUB), true);
    ok(worn().join() === 'eye,seal', `a faded stub took a third award along: ${worn()}`);
    o.press(o.award('eye'), true);
    ok(o.slip().foot === undefined && o.stub()?.text === ru['key.leave'] && !o.stub().look.faded, `an award that goes with you, under a finger: "${o.slip().foot}", the stub "${o.stub()?.text}"`);
    o.press(mid(AWARD_STUB), true);
    ok(worn().join() === 'seal' && held().length === 3, `the stub did not leave the award on file: with you ${worn()}, held ${held()}`);
    o.press(o.award('store'), true);
    o.press(mid(AWARD_STUB), true);
    ok(worn().join() === 'seal,store', `a place came free, and the award did not take it: ${worn()}`);
    o.press(o.award('shock'), true);
    ok(o.stub()?.text === ru['key.perk'] && o.stub().look.price === fee('shock') && !o.stub().look.faded, `an award you can afford, under a finger: the stub "${o.stub()?.text}" ${o.stub()?.look.price}`);
    o.press(mid(AWARD_STUB), true);
    ok(held().includes('shock') && o.saved().seniority === 1 && worn().join() === 'seal,store', `an award got with the places full: held ${held()}, with you ${worn()}, seniority ${o.saved().seniority}`);

    // and the room takes along what the office says: the award that goes with you is at work, the one on file is not
    for (const [carry, want] of [[['shock'], true], [[], false]]) {
      const g = open({ foeHp: 99, hp: 99, deck: 'atk6,def4' }, { runs: 1, save: { awards: ['shock'], worn: carry } });
      g.step(3);
      ok(g.texts().includes(ru['note.shock']) === want, `the shock worker ${carry.length ? 'goes with you' : 'is on file'}, and the room ${want ? 'does not know it' : 'has him at work'}`);
    }
    console.log(`awards page: «${ru['award.shock']}» got for ${fee('shock')} and taken along, left on file and taken again; with ${AWARD_SLOTS} places full a third stays on file; the room has at work only what goes with you`);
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
    ok(tags.length === 5 && tags.filter(l => l.y < row?.y).length === 4 && tags.filter(l => l.y > row?.y).length === 1,
      `${tags.length} price tags (4 goods over the counter, the swap on its key under it), the purse at ${row?.y}`);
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
    g.hush();
    ok(!g.inHall() && g.foe() === ru['prog.committee'] && g.status().includes(ru['status.shift'].replace('{0}', SHIFTS).replace('{1}', SHIFTS)), `behind the last door: "${g.status()}" / "${g.said()}"`);
    ok(g.s3.nodesWith('acc_third').every(n => n.visible) && near(g.s3.node('desk_baize').override.color, LOOKS.committee.baize), 'the commission sits in a room like any other');
    for (const id of PROGRAMS) {
      g = open({ prog: id, shift: 5 });
      g.step(3);
      const look = LOOKS[id], cloth = g.s3.node('desk_baize').override;
      g.hush();
      ok(g.foe() === nameOf(id) && g.held().length >= 4, `?prog=${id}: "${g.said()}", ${g.held().length} cards`);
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
