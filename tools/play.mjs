// A dry run of the machine room without a browser: `node tools/play.mjs` from the game folder.
// The real RoomScene runs against a WebGL that does nothing; a robot hovers and clicks where a player
// would (the positions come from the scene's own projection and picking) and the script checks where
// the cards end up: the hand held at the camera, the numbered places, the reader, the route lamps,
// the three face-down cards of a won shift, the supply hatch and the write-off grid. It cannot see a
// picture — only that the logic holds; but it reads every line of text the room draws and every paper
// tag it hangs on a thing, and it has a finger as well as a mouse: a touch that looks first and presses second.
// At the end it steps into the personnel office in the yard and reads the slip that says what a perk gives.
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
const { RoomScene } = await import('../src/scenes/RoomScene.js');
const { mat4 }     = await import('../src/math/m4.js');
const { handPose, gridLayout, CARD_W, CARD_H, HAND } = await import('../src/game/CardMesh.js');
const { starterDeck, SHIFTS, PRIZES, TYPES } = await import('../src/game/Rules.js');
const { FontRu }   = await import('../src/gfx/FontRu.js');
const { Tip, tipOf } = await import('../src/gfx/Tip.js');
const { ru }       = await import('../src/i18n/ru.js');
void Renderer;

// every line of text drawn in the last frame, with the row it was drawn on
let lines = [], tips = [], sheets = [], slips = [], onPaper = false;
const drawText = FontRu.drawText;
FontRu.drawText = (renderer, text, x, y, ...rest) => { lines.push({ text, y, onPaper }); return drawText(renderer, text, x, y, ...rest); };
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
const room = await loadGlb('art/room.glb');

let s3 = null;                                   // the scene the room builds for itself
const updateWorld = Scene3D.prototype.updateWorld;
Scene3D.prototype.updateWorld = function () { s3 = this; return updateWorld.call(this); };

let failed = 0, checks = 0;
const ok = (cond, what) => { checks++; if (!cond) { failed++; console.log('FAIL', what); } };
const U = CARD_W / 15;

/** One game in the room, with the robot's hands on it. */
function open(debug = {}, { order = false, runs = 0 } = {}) {
  store.clear();
  if (runs) store.set('tiny-third-shift/save-v1', JSON.stringify({ runs }));
  let clicks = [];
  const pointer = { inside: false, x: 0, y: 0, touch: false, down: false, consumeClick() {}, takeClicks() { const c = clicks; clicks = []; return c; } };
  const left = [];
  const ctx = { renderer: screen, pointer, assets: { room }, debug: { foeHp: 0, hp: 0, shift: 0, seniority: 0, trait: '', deck: '', shop: false, ...debug },
                sfx: new Proxy({}, { get: () => () => {} }), voice: { say() {} }, goto: (...a) => left.push(a) };
  lines = [];
  const scene = new RoomScene(ctx);
  scene.init();
  const tray = s3.pose('foe_slot').t, onTray = n => Math.hypot(n.t[1] - tray[1], n.t[2] - tray[2]) < 0.05;   // a card off the tray is one held up
  const g = {
    scene, left, s3,
    step(sec) { for (let i = 0; i < Math.round(sec * 60); i++) { scene.update(1 / 60); if (i % 5 === 0) scene.render(screen); } lines = []; tips = []; sheets = []; scene.render(screen); },
    /** What the room says: the tag of the thing pointed at, the line at the top, the status bar, and everything else. */
    tip() { return tips[0]?.tip ?? null; },
    tagAt() { return tips[0]?.at ?? null; },
    /** The tag read as one line: «РАЗРЯД 4: НАНОСИТ 4 УРОНА». */
    hint() { const p = g.tip(); return !p ? '' : (p.title ? p.title + (p.num === '' || p.num === undefined ? '' : ' ' + p.num) + ': ' : '') + (p.text ?? ''); },
    sheet() { return sheets[0] ?? null; },
    said() { return lines.find(l => l.y === 14 && !l.onPaper)?.text ?? ''; },
    status() { return lines.find(l => l.y === 2 && !l.onPaper)?.text ?? ''; },
    texts() { return lines.filter(l => !l.onPaper).map(l => l.text); },
    /** The cards a beaten program has dropped, left to right. */
    prizes() { return g.s3.nodesWith('prize_').filter(n => n.visible).sort((a, b) => a.t[0] - b.t[0]); },
    /** The prize cards still face down on the tray, left to right, and the one held up to your eyes (its face shines by itself). */
    facedown() { return g.prizes().filter(onTray); },
    offered() { return g.prizes().find(n => !onTray(n)) ?? null; },
    /** Turn a face-down prize over and wait for it to come up; then answer with one of the two stubs. */
    turn(n) { g.click(g.onCard(n, 7.5, 10.5), 0.2); g.away(); g.step(1.0); return g.offered(); },
    answer(take) { g.click(take ? TAKE : LEAVE, 0.2); g.away(); g.step(0.8); },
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
    cards() { return g.s3.nodesWith('card_').filter(n => n.visible); },
    held() { return g.cards().filter(n => n.tint[3] > 0.5).sort((a, b) => a.t[0] - b.t[0]); },
    placed() { return g.cards().filter(n => n.tint[3] <= 0.5).sort((a, b) => a.t[0] - b.t[0]); },
  };
  g.s3 = s3;
  // a first night opens with the order held up to your eyes; unless that is what is being looked at, put it down
  g.step(0.4);
  if (!order && g.sheet()) g.click([160, 120], 0.1);
  return g;
}
/** The two stubs beside a prize card that is held up: leave it on the left, take it on the right. */
const LEAVE = [82, H - 54], TAKE = [238, H - 54];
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
      ok(g.tip().foot === ru['tip.click'].replace('{0}', ru['do.open']), `the tag of a face-down prize ends with "${g.tip().foot}"`);
      ok(Math.hypot(n.t[0] - rest[0], n.t[1] - rest[1], n.t[2] - rest[2]) > 0.02, 'the prize under the pointer does not come up');
      ok(g.prizes().filter(o => o !== n).every(o => near(o.t, [o.t[0], tray.t[1], tray.t[2]])), 'a prize rose without the pointer on it');
    }
    // all three are yours, in any order. The right one first: it comes up to your eyes and waits, the other two lie face down
    const up = g.turn(prizes[2]), down = g.facedown();
    ok(up && down.length === PRIZES - 1, `after turning one over: ${up ? 1 : 0} held up, ${down.length} face down`);
    ok(up && near(up.t, handPose(cam, 0, 1, true).t, 0.004), 'the card you turned over is not held up to your eyes');
    ok(down.every(n => near(n.t, [n.t[0], tray.t[1], tray.t[2]]) && near(n.r, tray.r, 0.01)), 'the cards still face down do not lie flat on the tray');
    const what = g.hint(), names = new Set([g.tip()?.title]);
    ok(/^[А-Я]+( \d+)?: \S/.test(what), `nothing is said about the card you turned over: "${what}"`);
    ok(g.tip()?.foot === ru['foot.new'] || g.tip()?.foot?.startsWith(ru['foot.have'].split('{')[0]), `the tag of the card held up ends with "${g.tip()?.foot}"`);
    ok(g.said() === ru['say.prizeOpen'].replace('{0}', what.split(':')[0]), `over the card held up the room says "${g.said()}"`);
    ok(g.texts().includes(ru['prize.take']) && g.texts().includes(ru['prize.refuse']), 'no stubs to take the card or to leave it');
    g.click([300, 60], 0.3);                                                    // a press past the stubs is no answer
    ok(g.offered() === up && g.facedown().length === PRIZES - 1, 'a press past the stubs settled the card');
    g.hover(LEAVE);
    g.step(0.1);
    ok(g.tip()?.title === names.values().next().value, 'the tag of the card went away with the pointer on a stub');
    // leave this one: it goes back into the slot, and the tray says what is left
    g.answer(false);
    ok(!g.offered() && g.prizes().length === PRIZES - 1, 'the card you left is still there');
    ok(g.said() === `${ru['say.prizeRefused'].replace('{0}', what.split(':')[0])} ${ru['say.prizeLeft'].replace('{0}', PRIZES - 1)}`, `after leaving a card the room says "${g.said()}"`);
    ok(!g.s3.nodesWith('offer_').some(n => n.visible), 'the hatch opened with cards still face down');
    // take the other two: the middle one, then the left one
    for (let k = PRIZES - 2; k >= 0; k--) {
      ok(g.turn(g.facedown()[k]), 'the next card cannot be turned over');
      names.add(g.tip()?.title);
      const name = g.hint().split(':')[0];
      g.answer(true);
      ok(g.said().startsWith(ru['say.prizeTaken'].replace('{0}', name)), `after taking ${name} the room says "${g.said()}"`);
    }
    ok(names.size === PRIZES, `the three prizes are not three different kinds: ${[...names]}`);
    g.step(4);
    ok(g.prizes().length === 0, 'the prize cards are still there after the hatch opened');

    const offers = g.s3.nodesWith('offer_').filter(n => n.visible);
    ok(offers.length === 4, `${offers.length} goods behind the shutter, not 4`);
    ok(g.cards().length === 0, 'cards are still held while the hatch is open');
    g.click(g.at('hatch_bell'), 0.2);
    g.step(5);
    ok(g.held().length >= 4, 'no hand after the hatch closed');                 // four with a program that cuts the hand
    ok(lamp(0) === m.lamp_green && blinks(1), 'the route did not move on to the second shift');
    g.hover(g.at('deck'));
    g.step(0.2);
    ok(g.tip()?.num === 8 && g.tip().title === tipOf(ru['hint.deck']).title, `six cards and two prizes make eight, but the deck says "${g.hint()}"`);
    console.log(`shift won: route lamp green, prizes turned over one by one (${[...names].join(', ')}; ${what.split(':')[0]} left behind), hatch opened and closed, second shift dealt`);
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
    ok(g.held().length >= 4, 'no hand in the shift after a lost one');
    console.log('shift lost: reprimand on the clipboard, route lamp red, next shift dealt');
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
    let hatches = 0, turns = 0, prizes = 0;
    const kinds = new Set();
    while (!g.left.length && turns++ < 120) {
      if (g.prizes().length) {                                                   // a prize: turn all three over, take two, leave the last
        prizes++;
        for (let k = 0; k < PRIZES && g.facedown().length; k++) {
          if (!g.turn(g.facedown()[0])) break;
          kinds.add(g.tip()?.title);
          g.answer(k < 2);
        }
        ok(!g.prizes().length, 'a prize is still on the tray after all three were answered');
        g.step(4);
        continue;
      }
      if (hatchOpen()) { hatches++; g.click(g.at('hatch_bell'), 0.2); g.step(5); continue; }
      if (!g.held().length) { g.click([160, 120], 0.3); g.step(1); continue; }     // between shifts, or the quarter is over
      for (let k = 0; k < 2 && g.held().length; k++) g.click(g.onCard(g.held()[0]));
      g.click(g.at('btn_start'), 0.2);
      g.step(10);
    }
    ok(g.left.length === 1, `the quarter never ended (${hatches} hatches, ${turns} turns)`);
    ok(hatches === SHIFTS - 1, `the hatch opened ${hatches} times in a quarter of ${SHIFTS} shifts`);
    ok(prizes === SHIFTS - 1, `${prizes} prizes in a quarter of ${SHIFTS} shifts`);
    const lit = [...Array(SHIFTS).keys()].filter(k => g.s3.node(`route_lamp_${k}`).override === g.s3.materials.lamp_green).length;
    ok(lit === SHIFTS, `${lit} of ${SHIFTS} route lamps are green after a quarter won`);
    console.log(`quarter: ${SHIFTS} shifts in ${turns} turns, ${prizes} prizes (${[...kinds].join(', ')}), ${hatches} visits to the hatch, back to the personnel office`);
  }

  // ── 6. the prize late in the quarter, with a rare card in it ────────────
  {
    const random = Math.random;
    Math.random = () => 0.01;                        // the dice fall so that one of the three is rare
    const g = open({ prize: true, shift: 6 });
    g.step(1.5);
    Math.random = random;
    const prizes = g.prizes();
    ok(prizes.length === PRIZES, `the shortcut dealt ${prizes.length} prizes`);
    g.hover(g.onCard(prizes[0], 7.5, 10.5));
    g.step(0.3);
    ok(g.hint() === ru['hint.prize'], 'a rare card can be told from its back');
    const seen = [], kept = [];
    for (let k = PRIZES - 1; k >= 0; k--) {                                      // right to left; the rare one is taken, the plain ones are left
      ok(g.turn(g.facedown()[k]), 'a prize cannot be turned over');
      const name = g.tip()?.title, rare = RARE_NAMES.includes(name);
      seen.push(name);
      ok(g.said().startsWith(ru['say.prizeRare'].split('{')[0]) === rare, `"${g.said()}" for a card that is ${rare ? '' : 'not '}rare`);
      ok(!!g.tip()?.rare === rare, `the tag of ${name} is ${g.tip()?.rare ? '' : 'not '}on black stock`);
      if (rare) kept.push(name);
      g.answer(rare);
    }
    const rare = seen.filter(n => RARE_NAMES.includes(n)), mine = kept.join(', ') || 'nothing';
    ok(rare.length === 1, `${rare.length} rare cards among ${seen.join(', ')}`);
    g.step(4);
    ok(g.s3.nodesWith('offer_').filter(n => n.visible).length === 4 && g.prizes().length === 0, 'the hatch did not open after the prize');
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
    const at = g.onCard(g.prizes()[1], 7.5, 10.5), finger = n => { const spot = g.onCard(n, 7.5, 10.5); g.tap(spot, 0.4); g.tap(spot, 0.2); g.step(1.0); };
    g.tap(at, 0.5);
    ok(g.facedown().length === PRIZES && !g.offered() && g.said() === ru['say.prize'], 'the first touch of a prize turned it over');
    ok(g.tip()?.foot === ru['tip.tap'].replace('{0}', ru['do.open']), `a touched prize ends its tag with "${g.tip()?.foot}"`);
    g.tap(at, 0.2);
    g.step(1.0);
    ok(g.offered() && g.tip()?.title && g.tip().text, `after the second touch the card held up says "${g.hint()}"`);
    const taken = g.tip()?.title;
    g.tap([300, 60], 0.3);
    ok(g.offered(), 'a touch past the stubs settled the card');
    g.tap(TAKE, 0.2);                                                           // a stub says what it does: one touch is enough
    g.step(0.8);
    ok(!g.offered() && g.facedown().length === PRIZES - 1, 'one touch of a stub did not take the card');
    ok(g.said().startsWith(ru['say.prizeTaken'].split('{')[0]), `after a touch of the stub the room says "${g.said()}"`);
    finger(g.facedown()[0]);
    ok(g.offered(), 'a second card cannot be turned over with a finger');
    g.tap(LEAVE, 0.2);
    g.step(0.8);
    ok(!g.offered() && g.facedown().length === 1, 'one touch of the other stub did not leave the card');
    finger(g.facedown()[0]);
    g.tap(TAKE, 0.2);
    g.step(5);
    ok(g.prizes().length === 0 && g.s3.nodesWith('offer_').filter(n => n.visible).length === 4, 'the hatch did not open after the last card');
    // …and at the hatch: a touch of the bell reads it, the next rings it
    g.tap(g.at('hatch_bell'), 0.4);
    ok(g.s3.nodesWith('offer_').filter(n => n.visible).length === 4 && g.tip()?.title === tipOf(ru['hint.bell']).title, 'the first touch of the bell closed the hatch');
    g.tap(g.at('hatch_bell'), 0.2);
    g.step(5);
    ok(g.held().length >= 4, 'the second touch of the bell did not close the hatch');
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
} catch (e) {
  failed++;
  console.log('FAIL the room threw:', e.stack);
}

console.log(failed ? `\n${failed} of ${checks} CHECK(S) FAILED` : `\nall ${checks} checks passed`);
process.exit(failed ? 1 : 0);
