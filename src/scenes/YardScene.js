import { Scene }    from './Scene.js';
import { Scene3D }  from '../gfx/Scene3D.js';
import { FontRu }   from '../gfx/FontRu.js';
import { W, H }     from '../gfx/Renderer.js';
import { mat4, quat, lerp3 } from '../math/m4.js';
import { easeInOut } from '../game/Tween.js';
import { Save }     from '../game/Save.js';
import { PERKS, perkPrice, maxHp, startTalons, discardsPerShift, AWARDS, AWARD_SLOTS, awardBonus } from '../game/Rules.js';
import { t, LANGS, getLang, setLang } from '../i18n/I18n.js';
import { Tip, printColor } from '../gfx/Tip.js';

const FLAKES   = 420;
const WALK_SEC = 3.6;
/** Eyes above the ground you stand on. */
const EYE = 1.6;
/** Looking straight at the doors (glTF space: -Z is towards the building). */
const DOOR_ROT = [0, 0, 0, 1];

/** The panel the personnel office and the settings are drawn on: the whole of the upright screen but a rim. */
const PANEL = { x: 4, y: 6, w: W - 8, h: H - 12 };
/** A row of the list of perks is as tall as a finger needs. */
export const ROW_Y = PANEL.y + 21, ROW_H = 24;
/** Under the list of perks lies a slip of paper that says what the one picked gives (see Tip.slip). */
export const PERK_SLIP = { x: PANEL.x + 4, y: ROW_Y + PERKS.length * ROW_H + 6, w: PANEL.w - 8, h: 80 };
/** Under the slip, for a finger: the stub that takes the next level of the perk picked. */
export const PERK_STUB = { x: 36, y: PERK_SLIP.y + PERK_SLIP.h + 8, w: 168, h: 36 };
/**
 * The awards have a page of their own in the personnel office: a line that says how many of them go with
 * you, a row for each — taller, there are few of them — and the same slip and stub under the rows.
 */
export const AWARD_ROW_Y = PANEL.y + 36, AWARD_ROW_H = 30;
export const AWARD_SLIP = { x: PANEL.x + 4, y: AWARD_ROW_Y + AWARDS.length * AWARD_ROW_H + 6, w: PANEL.w - 8, h: 80 };
export const AWARD_STUB = { x: 36, y: AWARD_SLIP.y + AWARD_SLIP.h + 8, w: 168, h: 36 };
/** A button of the menu: big enough for a thumb, and low on the screen, where the thumb is. */
const BUTTON_W = 168, BUTTON_H = 30, BACK_Y = PANEL.y + PANEL.h - BUTTON_H - 8;
/** The two pages of the personnel office have two buttons at the bottom, side by side: the other page, and the way back. */
const HALF_W = 106, HALF_X = [10, W - 10 - HALF_W];

/** The perks that come down to a number: what that number is with the levels in `perks`. */
const PERK_FIGURE = {
  tough: perks => maxHp([], perks),
  blat:  perks => startTalons(perks),
  pack:  perks => discardsPerShift([], perks),
};

/**
 * What a perk's slip says: its name and the level you hold; what it gives — where that is a number, the
 * number as it is now and as the next level would make it; and at the bottom, what the next level takes.
 * @param {object} perk       an entry of PERKS
 * @param {object} perks      the levels you hold, by perk id
 * @param {number} seniority  what you have to spend
 * @param {boolean} [touch]   a finger has a stub under the slip to press: the slip does not say what a press does
 * @returns {import('../gfx/Tip.js').TipData}
 */
export function perkSlip(perk, perks, seniority, touch = false) {
  const level = perks[perk.id] ?? 0, maxed = level >= perk.max, price = perkPrice(perk, perks);
  const figure = PERK_FIGURE[perk.id], at = l => figure({ ...perks, [perk.id]: l });
  const figures = !figure ? '' : '\n' + (maxed ? t('perks.nowMax', at(level)) : t('perks.now', at(level), at(level + 1)));
  return {
    title: t('perk.' + perk.id), num: t('perks.level', level, perk.max), color: printColor(perk.color),
    text: t(`perk.${perk.id}.desc`) + figures,
    foot: maxed ? t('perks.owned') : seniority < price ? t('perks.poor', price, seniority) : touch ? undefined : t('tip.click', t('perks.do', price)),
  };
}

/**
 * Where an award stands and what a press of it would do: get it (`buy`, for `price` of seniority), take it
 * along (`take`) or leave it on file (`leave`). `can` is false when a press does nothing: too little
 * seniority, or AWARD_SLOTS of them go with you already.
 * @param {object} award     an entry of AWARDS
 * @param {string[]} held    the awards you have
 * @param {string[]} worn    the ones that go with you
 * @param {number} seniority
 */
export function awardState(award, held, worn, seniority) {
  const have = held.includes(award.id), on = have && worn.includes(award.id);
  if (!have) return { have, on, verb: 'buy', price: award.price, can: seniority >= award.price };
  if (on) return { have, on, verb: 'leave', can: true };
  return { have, on, verb: 'take', can: worn.filter(id => held.includes(id)).length < AWARD_SLOTS };
}

/**
 * What an award's slip says: its name and where it is — with you or on file; what it gives; and at the
 * bottom what a press does, or why it does nothing.
 * @param {boolean} [touch]  a finger has a stub under the slip to press: the slip does not say what a press does
 * @returns {import('../gfx/Tip.js').TipData}
 */
export function awardSlip(award, held, worn, seniority, touch = false) {
  const st = awardState(award, held, worn, seniority);
  const press = { buy: t('perks.do', award.price), take: t('awards.take'), leave: t('awards.leave') }[st.verb];
  return {
    title: t('award.' + award.id), num: st.on ? t('awards.worn') : st.have ? t('awards.kept') : '', color: printColor(award.color),
    text: t(`award.${award.id}.desc`, awardBonus(award.id)),
    foot: !st.can ? (st.verb === 'buy' ? t('perks.poor', award.price, seniority) : t('awards.full', AWARD_SLOTS)) : touch ? undefined : t('tip.click', press),
  };
}

const KEY_YES = [70, 128, 76], KEY_NO = [150, 64, 52], KEY_PLAIN = [66, 72, 86];
const TITLE = [255, 214, 150], AMBER = [255, 190, 90], LIGHT = [225, 228, 240], DIM = [120, 124, 136];
const GREEN = [150, 240, 170], RED = [255, 120, 100];

/**
 * The main menu, set on a winter night in front of the institute: Play walks you to the door; Perks is the personnel office, where
 * seniority buys what stays between runs — the perks on one page, the awards on the other, where you also
 * say which of them go with you; Settings holds the language and the sound.
 * A finished run comes back here straight into the personnel office.
 *
 * The screen stands upright, as a phone is held. The buttons are in its lower half, under the thumb. In the
 * personnel office a mouse reads a row by pointing at it and takes the perk with a click; a finger cannot
 * point, so its touch picks the row — the slip under the list says what the perk gives — and a stub under
 * the slip takes it.
 */
export class YardScene extends Scene {
  #ctx;
  /** @type {Scene3D} */ #s3;
  #cam; #cam0;
  #foot; #top; #door;   // the way in: foot of the steps, their top, the spot in front of the doors
  #time = 0;
  #walk = -1;          // seconds into the walk, -1 = still standing
  #flakes = [];

  /** @type {'main'|'perks'|'awards'|'settings'} */ #screen;
  /** @type {import('../game/Save.js').SaveData} */ #save;
  #note = ''; #noteT = 0;
  #resetArmed = false;
  #looked = null;      // the perk or the award a finger picked: its slip lies under the list, and the stub under the slip takes it

  /** @param {'main'|'perks'|'awards'|'settings'} [screen]  which menu screen to open on */
  constructor(ctx, screen = 'main') {
    super();
    this.#ctx = ctx;
    this.#screen = screen;
  }

  init() {
    const s3 = this.#s3 = new Scene3D(this.#ctx.renderer, this.#ctx.assets.yard, {
      dynamic: n => /^(fir_garland|roof_letter_)/.test(n),
    });
    s3.ambient = [0.016, 0.024, 0.055];
    s3.fog     = [0.010, 0.016, 0.040, 0.011];
    this.#cam0 = s3.camera('Camera');
    // the way in, marked in the scene itself: the foot of the steps, their top and the spot in front of the doors
    this.#foot = s3.pose('walk_foot').t;
    this.#top  = s3.pose('walk_top').t;
    this.#door = s3.pose('walk_door').t;
    this.#cam  = { ...this.#cam0 };
    this.#time = 0;
    this.#walk = -1;
    this.#save = Save.load();
    if (this.#ctx.debug.seniority) this.#save.seniority = this.#ctx.debug.seniority;
    this.#flakes = Array.from({ length: FLAKES }, () => ({
      x: -14 + Math.random() * 28, y: Math.random() * 10, z: -14 + Math.random() * 22,
      v: 0.6 + Math.random() * 0.8, ph: Math.random() * 6.28,
    }));
    this.#ctx.pointer.consumeClick();
    this.#ctx.pointer.consumeKey();
  }

  update(dt) {
    this.#time += dt;
    this.#noteT = Math.max(0, this.#noteT - dt);
    const s3 = this.#s3, time = this.#time, ptr = this.#ctx.pointer;

    for (const f of this.#flakes) {
      f.y -= f.v * dt;
      f.x += Math.sin(time * 0.7 + f.ph) * 0.15 * dt;
      if (f.y < 0) { f.y = 10; f.x = this.#cam.pos[0] - 14 + Math.random() * 28; }
    }

    // the garland blinks; the dead letter sometimes catches
    s3.node('fir_garland').tint = [1, 1, 1, 0.55 + 0.45 * Math.sin(time * 2.2)];
    const dead = s3.node('roof_letter_2');
    dead.override = (Math.sin(time * 0.9) > 0.985 || Math.sin(time * 13) * Math.sin(time * 0.31) > 0.93) ? s3.materials.neon : null;

    const clicks = ptr.takeClicks(), key = ptr.consumeKey();
    if (this.#walk < 0) {
      for (const c of clicks) {
        const it = this.#items(c.touch).find(i => inside(i, c.x, c.y));
        // a finger cannot hover over a row to read what the perk does: its touch picks the row, the stub takes the perk
        if (it?.kind === 'row') this.#looked = it.id;
        else if (it?.kind !== 'stub') this.#looked = null;
        if (!it?.act || (c.touch && it.kind === 'row')) continue;
        this.#ctx.sfx?.[it.kind === 'button' || it.quiet ? 'tick' : 'buy']();
        it.act();
      }
      if (key && this.#screen === 'main' && this.#walk < 0) this.#walk = 0;
    } else {
      this.#walk += dt;
      const k = easeInOut(Math.min(1, this.#walk / WALK_SEC));
      const foot = this.#foot, top = this.#top;
      const p = lerp3(this.#cam0.pos, [this.#door[0], 0, this.#door[2]], k);
      p[0] = this.#cam0.pos[0] * (1 - Math.min(1, k * 2.2));       // step onto the path first
      // the ground under your feet: level to the steps, then up them onto the porch
      p[1] = EYE + top[1] * Math.min(1, Math.max(0, (p[2] - foot[2]) / (top[2] - foot[2])));
      p[1] += Math.sin(this.#walk * 9) * 0.035 * (1 - k);          // footsteps
      this.#cam.pos = p;
      this.#cam.rot = quat.slerp(this.#cam0.rot, DOOR_ROT, Math.min(1, k * 1.6));
      if (this.#walk >= WALK_SEC) this.#ctx.goto('room');
    }
  }

  render(renderer) {
    const s3 = this.#s3;
    renderer.begin3D(0.010, 0.016, 0.040);
    s3.draw(this.#cam);
    renderer.end3D();

    renderer.clear(0, 0, 0, 0);
    for (const f of this.#flakes) {
      const p = mat4.transformPoint(s3.viewProj, [f.x, f.y, f.z]);
      if (p[3] <= 0.1 || Math.abs(p[0]) > 1 || Math.abs(p[1]) > 1) continue;
      const x = Math.floor((p[0] * 0.5 + 0.5) * W), y = Math.floor((1 - (p[1] * 0.5 + 0.5)) * H);
      const a = p[3] < 5 ? 255 : p[3] < 12 ? 200 : 130;
      renderer.setPixel(x, y, 235, 240, 255, a);
      if (p[3] < 3.5) { renderer.setPixel(x + 1, y, 235, 240, 255, a); renderer.setPixel(x, y + 1, 235, 240, 255, a); }
    }

    if (this.#walk >= 0) {
      const fade = Math.max(0, (this.#walk - (WALK_SEC - 0.9)) / 0.9);
      if (fade > 0) renderer.fillRect(0, 0, W, H, 0, 0, 0, Math.min(255, Math.round(fade * 255)));
      return;
    }
    this.#drawMenu(renderer);
  }

  // ── Menu ─────────────────────────────────────────────────────────────────

  #open(screen) {
    this.#screen = screen;
    this.#resetArmed = false;
    this.#noteT = 0;
    this.#looked = null;
  }

  /**
   * Everything that can be pressed on the current screen: buttons, in the personnel office a row per perk
   * or per award, and for a finger that has picked a row — the stub that does what a click on it would.
   * @param {boolean} [touch]  the pointer is a finger
   */
  #items(touch = this.#ctx.pointer.touch) {
    const s = this.#save, items = [];
    const button = (text, y, act, w = BUTTON_W, color = KEY_PLAIN, x = Math.round((W - w) / 2)) =>
      items.push({ kind: 'button', x, y, w, h: BUTTON_H, text, act, color });
    // the bottom of either page of the personnel office: the other page, and the way back
    const pages = (other, text) => {
      button(text, BACK_Y, () => this.#open(other), HALF_W, KEY_PLAIN, HALF_X[0]);
      button(t('menu.back'), BACK_Y, () => this.#open('main'), HALF_W, KEY_PLAIN, HALF_X[1]);
    };

    if (this.#screen === 'main') {
      button(t('menu.play'), 286, () => { this.#walk = 0; }, BUTTON_W, KEY_YES);
      button(t('menu.perks'), 324, () => this.#open('perks'));
      button(t('menu.settings'), 362, () => this.#open('settings'));
    } else if (this.#screen === 'perks') {
      PERKS.forEach((perk, i) => {
        const level = s.perks[perk.id] ?? 0, maxed = level >= perk.max, price = perkPrice(perk, s.perks);
        const poor = s.seniority < price, act = maxed || poor ? null : () => this.#buy(perk, price);
        items.push({ kind: 'row', id: perk.id, x: PANEL.x + 4, y: ROW_Y + i * ROW_H, w: PANEL.w - 8, h: ROW_H - 1, perk, level, maxed, price, poor, act });
        if (touch && this.#looked === perk.id && !maxed) items.push({ kind: 'stub', ...PERK_STUB, text: t('key.perk'), price, poor, act });
      });
      pages('awards', t('menu.awards'));
    } else if (this.#screen === 'awards') {
      AWARDS.forEach((award, i) => {
        const st = awardState(award, s.awards, s.worn, s.seniority), quiet = st.verb !== 'buy';
        const act = !st.can ? null : () => this.#award(award, st.verb);
        items.push({ kind: 'row', id: award.id, x: PANEL.x + 4, y: AWARD_ROW_Y + i * AWARD_ROW_H, w: PANEL.w - 8, h: AWARD_ROW_H - 1, award, st, act, quiet });
        if (touch && this.#looked === award.id) {
          items.push({ kind: 'stub', ...AWARD_STUB, text: t({ buy: 'key.perk', take: 'key.take', leave: 'key.leave' }[st.verb]),
                       price: st.price, poor: !st.can, color: st.verb === 'leave' ? KEY_PLAIN : KEY_YES, act, quiet });
        }
      });
      pages('perks', t('menu.perks'));
    } else {
      const lang = LANGS.find(l => l.id === getLang()) ?? LANGS[0];
      button(t('settings.lang', lang.name), ROW_Y + 8, () => this.#nextLang(), 212);
      button(t('settings.sound', t(s.sound ? 'settings.on' : 'settings.off')), ROW_Y + 46, () => this.#toggleSound(), 212);
      button(t(this.#resetArmed ? 'settings.resetSure' : 'settings.reset'), ROW_Y + 122, () => this.#reset(), 212, KEY_NO);
      button(t('menu.back'), BACK_Y, () => this.#open('main'));
    }
    return items;
  }

  #buy(perk, price) {
    const s = this.#save;
    s.seniority -= price;
    s.perks[perk.id] = (s.perks[perk.id] ?? 0) + 1;
    Save.store(s);
    this.#ctx.voice?.say(t('perk.' + perk.id), 'clerk');
  }

  /** Get an award — it goes with you at once if there is room — or say whether one you have goes with you. */
  #award(award, verb) {
    const s = this.#save;
    s.worn = s.worn.filter(id => s.awards.includes(id) && id !== award.id);
    if (verb === 'buy') {
      s.seniority -= award.price;
      s.awards.push(award.id);
      this.#ctx.voice?.say(t('award.' + award.id), 'clerk');
    }
    if (verb !== 'leave' && s.worn.length < AWARD_SLOTS) s.worn.push(award.id);
    Save.store(s);
  }

  #nextLang() {
    const i = LANGS.findIndex(l => l.id === getLang());
    const next = LANGS[(i + 1) % LANGS.length].id;
    setLang(next);
    this.#save.lang = next;
    Save.store(this.#save);
  }

  #toggleSound() {
    const s = this.#save;
    s.sound = !s.sound;
    Save.store(s);
    if (this.#ctx.voice) this.#ctx.voice.enabled = s.sound;
    if (s.sound) this.#ctx.voice?.say(t('settings.sound', t('settings.on')), 'clerk');
  }

  /** Wiping the progress takes two clicks. */
  #reset() {
    if (!this.#resetArmed) { this.#resetArmed = true; return; }
    this.#save = Save.reset();
    this.#resetArmed = false;
    this.#note  = t('settings.resetDone');
    this.#noteT = 2.5;
  }

  #drawMenu(renderer) {
    const s = this.#save, ptr = this.#ctx.pointer, items = this.#items();
    // what lights up: under a mouse — what it points at; under a finger — only what it is on right now
    const hover = ptr.inside && (!ptr.touch || ptr.down) ? items.find(it => inside(it, ptr.x, ptr.y)) : null;
    // the row the slip is about: the one a mouse points at, the one a finger picked
    const row = ptr.touch ? items.find(it => it.kind === 'row' && it.id === this.#looked) : hover?.kind === 'row' ? hover : null;
    const picked = row?.perk ?? null, office = this.#screen === 'perks' || this.#screen === 'awards';
    const centred = (text, y, color, scale = 1) =>
      FontRu.drawText(renderer, text, Math.round((W - FontRu.measure(text, scale)) / 2), y, ...color, scale);

    if (this.#screen === 'main') {
      const title = t('title'), x = Math.round((W - FontRu.measure(title, 2)) / 2);
      FontRu.drawText(renderer, title, x + 1, 23, 0, 0, 0, 2);
      FontRu.drawText(renderer, title, x, 22, ...TITLE, 2);
      FontRu.plate(renderer, t('menu.info', s.quarter, s.seniority), W / 2, 46, ...LIGHT);
    } else {
      renderer.fillRect(PANEL.x, PANEL.y, PANEL.w, PANEL.h, 6, 8, 14, 225);
      renderer.fillRect(PANEL.x, PANEL.y, PANEL.w, 16, 30, 22, 10, 255);
      FontRu.drawText(renderer, t({ perks: 'perks.title', awards: 'awards.title' }[this.#screen] ?? 'settings.title'), PANEL.x + 8, PANEL.y + 5, ...AMBER);
    }

    if (office) {
      const purse = t('perks.seniority', s.seniority);
      FontRu.drawText(renderer, purse, PANEL.x + PANEL.w - 8 - FontRu.measure(purse), PANEL.y + 5, ...TITLE);
    }
    if (this.#screen === 'perks') {
      // the slip under the list: the perk picked, or — with none — what all this is for
      Tip.slip(renderer, picked ? perkSlip(picked, s.perks, s.seniority, ptr.touch)
        : { title: t('perks.aboutTitle'), text: t('perks.about'), foot: t(ptr.touch ? 'perks.touch' : 'perks.hover') }, PERK_SLIP);
    }
    if (this.#screen === 'awards') {
      // over the rows: how many of them go with you, in words and as a lamp for each place
      const on = s.worn.filter(id => s.awards.includes(id)).length, line = t('awards.slots', on, AWARD_SLOTS), ly = PANEL.y + 23;
      FontRu.drawText(renderer, line, PANEL.x + 8, ly, ...LIGHT);
      for (let k = 0; k < AWARD_SLOTS; k++) {
        renderer.fillRect(PANEL.x + PANEL.w - 8 - (AWARD_SLOTS - k) * 11, ly - 1, 9, 9, ...(k < on ? [150, 240, 170, 255] : [50, 54, 64, 255]));
      }
      Tip.slip(renderer, row ? awardSlip(row.award, s.awards, s.worn, s.seniority, ptr.touch)
        : { title: t('awards.aboutTitle'), text: t('awards.about', AWARD_SLOTS), foot: t(ptr.touch ? 'perks.touch' : 'perks.hover') }, AWARD_SLIP);
    }
    if (this.#screen === 'settings' && this.#noteT > 0) centred(this.#note, ROW_Y + 164, GREEN);

    for (const it of items) {
      const hot = it === hover && it.act;
      if (it.kind === 'button') {                         // the same keys as in the room: green starts, red wipes, the rest are plain
        Tip.stub(renderer, it.text, it, { color: it.color, hot: !!hot, down: !!hot && ptr.down });
        continue;
      }
      if (it.kind === 'stub') {
        const lit = it === hover && !it.poor;
        Tip.stub(renderer, it.text, it, { color: it.color ?? KEY_YES, price: it.price, chip: AMBER, hot: lit, down: lit && ptr.down, faded: it.poor });
        continue;
      }
      if (it.award) {
        // an award's row: its colour, its name, and on the right where it is — with you, on file — or what it costs
        const st = it.st, lit = it === hover || it === row, ty = it.y + ((it.h - 7) >> 1);
        if (lit) renderer.fillRect(it.x, it.y, it.w, it.h, ...(it.act ? [70, 50, 20, 235] : [28, 30, 38, 235]));
        renderer.fillRect(it.x, it.y, 3, it.h, ...printColor(it.award.color), 255);
        FontRu.drawText(renderer, t('award.' + it.award.id), it.x + 9, ty, ...(st.on ? GREEN : st.have || st.can ? LIGHT : DIM));
        const state = st.on ? t('awards.worn') : st.have ? t('awards.kept') : String(st.price);
        FontRu.drawText(renderer, state, it.x + it.w - 6 - FontRu.measure(state), ty, ...(st.on ? GREEN : st.have ? LIGHT : st.can ? AMBER : DIM));
        continue;
      }
      // a perk row: its colour (the slip's strip has the same), name, a pip per level, and the price of the next one
      const on = it === hover || it.perk === picked, ty = it.y + ((it.h - 7) >> 1);
      if (on) renderer.fillRect(it.x, it.y, it.w, it.h, ...(it.act ? [70, 50, 20, 235] : [28, 30, 38, 235]));
      renderer.fillRect(it.x, it.y, 3, it.h, ...printColor(it.perk.color), 255);
      const color = it.maxed ? GREEN : it.poor ? DIM : LIGHT;
      FontRu.drawText(renderer, t('perk.' + it.perk.id), it.x + 9, ty, ...color);
      for (let k = 0; k < it.perk.max; k++) {
        const px = it.x + 128 + k * 11, lit = k < it.level;
        renderer.fillRect(px, ty - 1, 9, 9, ...(lit ? [150, 240, 170, 255] : [50, 54, 64, 255]));
      }
      const price = it.maxed ? t('perks.max') : String(it.price);
      FontRu.drawText(renderer, price, it.x + it.w - 6 - FontRu.measure(price), ty, ...(it.maxed ? GREEN : it.poor ? DIM : AMBER));
    }
  }
}

function inside(it, x, y) {
  return x >= it.x && x < it.x + it.w && y >= it.y && y < it.y + it.h;
}
