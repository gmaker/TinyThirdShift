// A dry run of the machine room without a browser: `node tools/play.mjs` from the game folder.
// The real RoomScene runs against a WebGL that does nothing; a robot hovers and clicks where a player
// would (the positions come from the scene's own projection and picking) and the script checks where
// the cards end up: the hand held at the camera, the numbered places, the reader, the route lamps,
// the supply hatch and the write-off grid. It cannot see a picture — only that the logic holds.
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
const { starterDeck, SHIFTS } = await import('../src/game/Rules.js');
void Renderer;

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
function open(debug = {}) {
  store.clear();
  let clicks = [];
  const pointer = { inside: false, x: 0, y: 0, consumeClick() {}, takeClicks() { const c = clicks; clicks = []; return c; } };
  const left = [];
  const ctx = { renderer: screen, pointer, assets: { room }, debug: { foeHp: 0, hp: 0, shift: 0, seniority: 0, trait: '', deck: '', shop: false, ...debug },
                sfx: new Proxy({}, { get: () => () => {} }), voice: { say() {} }, goto: (...a) => left.push(a) };
  const scene = new RoomScene(ctx);
  scene.init();
  const g = {
    scene, left, s3,
    step(sec) { for (let i = 0; i < Math.round(sec * 60); i++) { scene.update(1 / 60); if (i % 5 === 0) scene.render(screen); } scene.render(screen); },
    px(p) { const m = g.s3.viewProj, w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
            return [Math.round(((m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w * 0.5 + 0.5) * W), Math.round((0.5 - (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w * 0.5) * H)]; },
    /** The pixel of a point of a card's face: x from its left edge, y down from its top, in card "pixels". */
    onCard(node, x = 3.5, y = 4) { return g.px(mat4.transformPoint(node.world, [(x - 7.5) * U, 0, (y - 10.5) * U])); },
    at(name) { const w = g.s3.node(name).world; return g.px([w[12], w[13], w[14]]); },
    hover([x, y]) { pointer.inside = true; pointer.x = x; pointer.y = y; },
    away() { pointer.inside = false; },
    click([x, y], wait = 0.5) { clicks.push({ x, y }); g.step(wait); },
    cards() { return g.s3.nodesWith('card_').filter(n => n.visible); },
    held() { return g.cards().filter(n => n.tint[3] > 0.5).sort((a, b) => a.t[0] - b.t[0]); },
    placed() { return g.cards().filter(n => n.tint[3] <= 0.5).sort((a, b) => a.t[0] - b.t[0]); },
    hintShown() { let n = 0; for (let y = H - 12; y < H - 2; y++) for (let x = 0; x < W; x++) if (screen.pixels[(y * W + x) * 4 + 3]) n++; return n > 60; },
  };
  g.s3 = s3;
  return g;
}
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
    ok(g.hintShown(), 'no hint for the card under the pointer');
    ok(g.onCard(third, 14, 18.25)[1] < H - 13, 'the hint line covers the picture of the card it is about');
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
      ok(g.hintShown(), `nothing is said about ${name}`);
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
    g.step(11);
    ok(lamp(0) === m.lamp_green, 'a shift won is not green on the route');
    const offers = g.s3.nodesWith('offer_').filter(n => n.visible);
    ok(offers.length === 4, `${offers.length} goods behind the shutter, not 4`);
    ok(g.cards().length === 0, 'cards are still held while the hatch is open');
    g.click(g.at('hatch_bell'), 0.2);
    g.step(5);
    ok(g.held().length >= 4, 'no hand after the hatch closed');                 // four with a program that cuts the hand
    ok(lamp(0) === m.lamp_green && blinks(1), 'the route did not move on to the second shift');
    console.log('shift won: route lamp green, hatch opened and closed, second shift dealt');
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
    let hatches = 0, turns = 0;
    while (!g.left.length && turns++ < 120) {
      if (hatchOpen()) { hatches++; g.click(g.at('hatch_bell'), 0.2); g.step(5); continue; }
      if (!g.held().length) { g.click([160, 120], 0.3); g.step(1); continue; }     // between shifts, or the quarter is over
      for (let k = 0; k < 2 && g.held().length; k++) g.click(g.onCard(g.held()[0]));
      g.click(g.at('btn_start'), 0.2);
      g.step(10);
    }
    ok(g.left.length === 1, `the quarter never ended (${hatches} hatches, ${turns} turns)`);
    ok(hatches === SHIFTS - 1, `the hatch opened ${hatches} times in a quarter of ${SHIFTS} shifts`);
    const lit = [...Array(SHIFTS).keys()].filter(k => g.s3.node(`route_lamp_${k}`).override === g.s3.materials.lamp_green).length;
    ok(lit === SHIFTS, `${lit} of ${SHIFTS} route lamps are green after a quarter won`);
    console.log(`quarter: ${SHIFTS} shifts in ${turns} turns, ${hatches} visits to the hatch, back to the personnel office`);
  }
} catch (e) {
  failed++;
  console.log('FAIL the room threw:', e.stack);
}

console.log(failed ? `\n${failed} of ${checks} CHECK(S) FAILED` : `\nall ${checks} checks passed`);
process.exit(failed ? 1 : 0);
