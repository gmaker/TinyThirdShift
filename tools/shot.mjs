// Frames of the game without a browser: `node tools/shot.mjs <folder> [name…]` from the game folder.
// The real scenes run against the software WebGL of tools/soft.mjs, a robot plays up to the moment that
// is wanted, and the frame is written out as a PNG, twice its size. With no names every frame is made.
import { readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { softScreen } from './soft.mjs';

globalThis.fetch = async url => {
  const data = readFileSync(url);
  return { ok: true, status: 200, text: async () => data.toString('utf8'), arrayBuffer: async () => data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) };
};
const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };

const { W, H }      = await import('../src/gfx/Renderer.js');
const { Scene3D }   = await import('../src/gfx/Scene3D.js');
const { loadGlb }   = await import('../src/gfx/Gltf.js');
const { RoomScene } = await import('../src/scenes/RoomScene.js');
const { YardScene } = await import('../src/scenes/YardScene.js');
const { mat4 }      = await import('../src/math/m4.js');
const { CARD_W }    = await import('../src/game/CardMesh.js');
const { setLang }   = await import('../src/i18n/I18n.js');

const [out = '.', ...only] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const screen = softScreen(W, H);
await Scene3D.init(screen.gl);
const assets = { room: await loadGlb('art/room.glb'), hall: await loadGlb('art/hall.glb'), yard: await loadGlb('art/yard.glb') };
const KEY = 'tiny-third-shift/save-v1', U = CARD_W / 15;

let s3 = null, corridor = null;
const updateWorld = Scene3D.prototype.updateWorld;
Scene3D.prototype.updateWorld = function () { if (this.has('door_0')) corridor = this; else s3 = this; return updateWorld.call(this); };

/** A scene with a robot's pointer on it. */
function open(Scene, debug = {}, { save = { runs: 1 }, arg } = {}) {
  store.clear();
  if (save) store.set(KEY, JSON.stringify(save));
  let clicks = [], keys = 0;
  const pointer = { inside: false, x: 0, y: 0, touch: false, down: false, looking: false, consumeClick() { clicks = []; }, consumeKey() { return keys-- > 0; },
                    takeClicks() { const c = clicks; clicks = []; return c; } };
  const ctx = { renderer: screen, pointer, assets, debug: { foeHp: 0, hp: 0, shift: 0, seniority: 0, trait: '', deck: '', shop: false, prog: '', ...debug },
                sfx: new Proxy({}, { get: () => () => {} }), voice: { say() {} }, goto() {} };
  const scene = new Scene(ctx, arg);
  scene.init();
  const g = {
    scene, pointer,
    /** Time goes by; then a frame is gone through without drawing it, so that the cameras are where the scene has them. */
    step(sec) { for (let i = 0; i < Math.round(sec * 60); i++) scene.update(1 / 60); screen.dry = true; scene.render(screen); screen.dry = false; },
    get s3() { return s3; }, get hall() { return corridor; },
    px(p, of = s3) { const m = of.viewProj, w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
                     return [Math.round(((m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w * 0.5 + 0.5) * W), Math.round((0.5 - (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w * 0.5) * H)]; },
    onCard(node, x = 7.5, y = 10.5) { return g.px(mat4.transformPoint(node.world, [(x - 7.5) * U, 0, (y - 10.5) * U])); },
    at(name, of = s3) { const n = of.node(name), a = n.aabb, mid = a ? [0, 1, 2].map(i => (a.min[i] + a.max[i]) / 2) : [0, 0, 0]; return g.px(mat4.transformPoint(n.world, mid), of); },
    hover([x, y]) { Object.assign(pointer, { touch: false, down: false, looking: false, inside: true, x, y }); },
    away() { Object.assign(pointer, { touch: false, down: false, looking: false, inside: false }); },
    click([x, y], wait = 0.5) { pointer.touch = false; clicks.push({ x, y, touch: false }); g.step(wait); },
    /** A finger: down, then up `held` seconds later; it stays where it was. A long one is a look, not a press. */
    tap([x, y], wait = 0.5, held = 0.1) { Object.assign(pointer, { touch: true, inside: true, down: false, looking: false, x, y }); clicks.push({ x, y, touch: true, held, moved: 0 }); g.step(wait); },
    /** A finger put down and kept there: it is reading. */
    press([x, y], wait = 0.5) { Object.assign(pointer, { touch: true, inside: true, down: true, looking: true, x, y }); g.step(wait); },
    cards() { return s3.nodesWith('card_').filter(n => n.visible); },
    held() { return g.cards().filter(n => n.tint[3] > 0.5).sort((a, b) => a.t[0] - b.t[0]); },
    placed() { return g.cards().filter(n => n.tint[3] <= 0.5).sort((a, b) => a.t[0] - b.t[0]); },
    prizes() { return s3.nodesWith('prize_').filter(n => n.visible).sort((a, b) => a.t[0] - b.t[0]); },
    shot(name) { scene.update(1 / 60); scene.render(screen); screen.png(join(out, name + '.png'), 2); console.log('wrote', name); },
  };
  return g;
}

const FRAMES = {
  /** The kinds of cards that come later, in the hand and spread out: `DECK=ram4,pierce5` in the environment names the deck. */
  kinds() {
    const g = open(RoomScene, { deck: process.env.DECK || 'pierce5,ram4,counter4,drain3,copy1,amp2,gear3,atk5' });
    g.step(3.5);
    g.shot('kinds');
    g.tap(g.at('deck'), 1.2);
    g.shot('kinds_deck');
  },
  /**
   * Stamped cards: the first hand of a shift (the named ones are in it), a finger kept on one of them, three
   * cards down where two may be played — one is stamped «срочно» — and the deck spread out.
   */
  stamps() {
    const g = open(RoomScene, { deck: process.env.DECK || 'atk5.rush,def4.named,heal5.tenure,atk6.piece,pierce4.link,atk4,def3' });
    g.step(3.5);
    g.shot('stamps');
    g.press(g.onCard(g.held()[0], 7.5, 4));
    g.shot('stamps_tag');
    g.away();
    g.step(0.3);
    for (const k of [0, 0, 1, 0]) g.tap(g.onCard(g.held()[k], 7.5, 4));      // two named shields, the urgent strike — and a third plain card is turned away
    g.shot('stamps_played');
    g.away();
    g.tap(g.at('deck'), 1.2);
    g.shot('stamps_deck');
    // a stamped prize held up with its slip, and stamped cards on the supply manager's shelf
    const p = open(RoomScene, { prize: true, shift: 5, stamps: true });
    p.step(2.5);
    p.tap(p.onCard(p.prizes()[1]), 2.2);
    p.shot('stamps_prize');
    const h = open(RoomScene, { shop: true, shift: 5, stamps: true });
    h.step(3);
    h.shot('stamps_shop');
    h.tap(h.px(h.s3.nodesWith('offer_').filter(n => n.visible)[0].t), 0.6);
    h.shot('stamps_shop_ask');
  },
  /**
   * Gold cards: a hand of them with the gleam half way across, a finger kept on one, four cards down by the
   * «пятилетка», the deck spread out; a gold prize held up with its slip, a gold card on the supply manager's
   * shelf and its slip. `SHEEN` in the environment is the moment of the gleam, in seconds (0.7 and over: none).
   */
  gold() {
    const still = g => Object.defineProperty(g.s3, 'time', { get: () => Number(process.env.SHEEN ?? 0.35), set() {} });
    // six cards, five in the hand: the «пятилетка» is always among them
    const g = open(RoomScene, { deck: process.env.DECK || 'heal5.plan,atk6.twice,pierce4.eternal' });
    g.step(3.5);
    still(g);
    g.shot('gold');
    g.press(g.onCard(g.held()[0], 7.5, 4));
    g.shot('gold_tag');
    g.away();
    g.step(0.3);
    // every card of the hand is tapped, twice over: the ones turned away before the plan was down go down after it
    for (let pass = 0; pass < 2; pass++) for (const n of g.held()) if (g.placed().length < 4 && g.held().includes(n)) g.tap(g.onCard(n, 7.5, 4));
    g.shot('gold_played');
    g.away();
    g.tap(g.at('deck'), 1.2);
    g.shot('gold_deck');
    const p = open(RoomScene, { prize: true, shift: 5, gold: true });
    p.step(2.5);
    still(p);
    p.tap(p.onCard(p.prizes()[1]), 2.2);
    p.shot('gold_prize');
    const h = open(RoomScene, { shop: true, shift: 5, gold: true });
    h.step(3);
    still(h);
    h.shot('gold_shop');
    h.tap(h.px(h.s3.nodesWith('offer_').filter(n => n.visible)[0].t), 0.6);
    h.shot('gold_shop_ask');
  },
  /**
   * The awards: their page in the personnel office (nothing picked, one taken along under a finger, one
   * beyond your means, the places full), and each of them at work in the room — the three cards to stamp
   * and the one picked, the shock worker's first card, two prize cards face up, the free swap at the hatch.
   */
  awards() {
    const office = save => { const o = open(YardScene, {}, { save: { runs: 2, ...save }, arg: 'awards' }); o.step(1); return o; };
    const row = k => [120, 42 + 30 * k + 14];
    let o = office({ seniority: 19, awards: ['seal'], worn: ['seal'] });
    o.shot('awards');
    o.tap(row(1));
    o.shot('awards_worn');
    o.tap(row(3));
    o.shot('awards_buy');
    o = office({ seniority: 3, awards: ['eye', 'seal', 'store'], worn: ['eye', 'seal'] });
    o.tap(row(2));
    o.shot('awards_full');
    o.tap(row(3));
    o.shot('awards_poor');
    const p = open(YardScene, {}, { save: { runs: 2, seniority: 19 }, arg: 'perks' });
    p.step(1);
    p.shot('awards_perks');

    const s = open(RoomScene, { awards: 'seal' });
    s.step(2);
    s.shot('seal');
    s.tap(s.onCard(s.prizes()[1]), 0.6);
    s.shot('seal_ask');
    s.tap([120, 402], 2.2);
    s.shot('seal_taken');
    const k = open(RoomScene, { awards: 'shock', deck: 'atk6,gear3,def4' });
    k.step(3.5);
    k.shot('shock');
    k.tap(k.onCard(k.held()[0], 7.5, 4));
    k.tap(k.onCard(k.held()[0], 7.5, 4));
    k.away();
    k.step(0.3);
    k.shot('shock_played');
    const e = open(RoomScene, { prize: true, shift: 5, awards: 'eye' });
    e.step(1.5);
    e.shot('eye');
    const h = open(RoomScene, { shop: true, shift: 2, awards: 'store' });
    h.step(3);
    h.shot('store');
  },
  /**
   * The two kinds that leave something behind. Among the others, in the hand and spread out, plain and with
   * marks on them; an overheating card read, down (the mark under the machine), taking its toll as the next
   * turn begins, and still marked in that turn; an armour card read, down, and what is left of it a turn later.
   */
  newkinds() {
    let g = open(RoomScene, { deck: 'heat2,guard5,def5,ram3,atk5,amp2,heal5' });
    g.step(3.5);
    g.shot('newkinds');
    g.tap(g.at('deck'), 1.2);
    g.shot('newkinds_deck');
    g = open(RoomScene, { deck: 'guard5.tenure,heat2.rush,guard6.twice,heat1.accept,guard4.named,heat2.plan' });
    g.step(3.5);
    g.tap(g.at('deck'), 1.2);
    g.shot('newkinds_marks');

    const h = open(RoomScene, { deck: 'heat2,heat2,heat2', foeHp: 30 });
    h.step(3.5);
    h.press(h.onCard(h.held()[2], 7.5, 4), 0.6);
    h.shot('heat_tip');
    h.away(); h.step(0.4);
    h.tap(h.onCard(h.held()[0], 7.5, 4)); h.tap(h.onCard(h.held()[0], 7.5, 4));
    h.away(); h.step(0.3);
    h.shot('heat');
    h.tap(h.at('btn_start'), 0.2);
    h.away();
    h.step(3.75);
    h.shot('heat_tick');
    h.step(2.5);
    h.shot('heat_next');
    h.press(h.at('tablo_dnorm_window'), 0.6);
    h.shot('heat_calc');

    const a = open(RoomScene, { deck: 'guard6,guard6,guard6', hp: 30 });
    a.step(3.5);
    a.press(a.onCard(a.held()[2], 7.5, 4), 0.6);
    a.shot('guard_tip');
    a.away(); a.step(0.4);
    a.tap(a.onCard(a.held()[0], 7.5, 4)); a.tap(a.onCard(a.held()[0], 7.5, 4));
    a.tap(a.onCard(a.held()[0], 7.5, 4)); a.tap(a.onCard(a.held()[0], 7.5, 4));
    a.away(); a.step(0.3);
    a.shot('guard');
    a.tap(a.at('btn_start'), 0.2);
    a.away();
    a.step(6);
    a.shot('guard_next');
    a.press(a.at('tablo_dout_window'), 0.6);
    a.shot('guard_calc');
  },
  /** The table as a turn begins. */
  table() {
    const g = open(RoomScene);
    g.step(3.5);
    g.shot('table');
  },
  /** Two cards tapped onto the table, then a finger kept on a third: its tag is out. */
  played() {
    const g = open(RoomScene);
    g.step(3.5);
    g.tap(g.onCard(g.held()[0], 7.5, 4));
    g.tap(g.onCard(g.held()[0], 7.5, 4));
    g.shot('played');
    g.press(g.onCard(g.held()[1], 7.5, 4));
    g.shot('peek');
  },
  /** The two stands read out whole under a finger; the key and the displays have tags too. */
  stands() {
    const g = open(RoomScene, {}, { save: { runs: 1, perks: { legacy: 1 } } });
    g.step(3.5);
    g.tap(g.at('route_plate'));
    g.shot('route');
    g.tap(g.at('toggle_plate'));
    g.shot('mods');
    g.press(g.at('key_7'));
    g.shot('key');
    g.tap(g.at('tablo_dout_window'));
    g.shot('forecast');
  },
  /** A first night: the order comes up before anything else. */
  order() {
    const g = open(RoomScene, {}, { save: null });
    g.pointer.touch = true;
    g.step(1.5);
    g.shot('order');
  },
  /** The stack tapped: the whole deck to look through. */
  deck() {
    const g = open(RoomScene);
    g.step(3.5);
    g.tap(g.at('deck'));
    g.step(0.5);
    g.shot('deck');
  },
  /** The hatch: as it opens, a card pointed at (its slip and stub), the deck fanned out for a write-off. */
  shop() {
    const g = open(RoomScene, { shop: true });
    g.step(3);
    g.shot('shop');
    const offers = g.s3.nodesWith('offer_').filter(n => n.visible);
    g.tap(g.px(offers[0].t));
    g.shot('shop_ask');
    g.tap(g.px(offers[3].t));
    g.tap(g.px(offers[3].t));
    g.step(0.6);
    g.shot('scrap');
    const pile = g.s3.nodesWith('pile_');
    g.tap(g.px(pile[3].t));
    g.shot('scrap_marked');
  },
  /** The prize: three cards face down, then the one picked held up beside its slip. */
  prize() {
    const g = open(RoomScene, { prize: true });
    g.step(1.5);
    g.shot('prize');
    g.tap(g.onCard(g.prizes()[1]));
    g.step(1.5);
    g.shot('taken');
  },
  /** The corridor: three doors, one pointed at. */
  hall() {
    const g = open(RoomScene, { hall: true });
    g.step(1.5);
    g.shot('hall');
    g.tap(g.at('door_1_leaf', g.hall));
    g.shot('hall_ask');
  },
  /** The yard: the menu, and the personnel office. */
  menu() {
    const g = open(YardScene, {}, { save: { runs: 2, seniority: 40 } });
    g.step(1);
    g.shot('menu');
    const p = open(YardScene, {}, { save: { runs: 2, seniority: 40 }, arg: 'perks' });
    p.step(1);
    p.shot('perks');
    p.tap([120, 26 + 24 * 2 + 10]);          // a finger on the third row picks it: its slip, and the stub that takes it
    p.shot('perk_picked');
    p.tap([120, 26 + 24 * 6 + 10]);          // one beyond your means
    p.shot('perk_poor');
    const st = open(YardScene, {}, { save: { runs: 2, seniority: 40 }, arg: 'settings' });
    st.step(1);
    st.shot('settings');
  },
};

for (const [name, make] of Object.entries(FRAMES)) {
  if (only.length && !only.includes(name)) continue;
  setLang('ru');
  try { make(); } catch (e) { console.log('FAIL', name, e.stack); process.exitCode = 1; }
}
