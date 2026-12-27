/**
 * Sound effects, all synthesised on the spot — filtered noise for paper and impacts, a few oscillators for
 * everything that rings or buzzes. No recordings. Shares the audio context and the on/off switch with Voice.
 *
 * Every effect is a static builder (ctx, dest, startTime, volume) so it can also be rendered offline in tests;
 * the instance methods just play them now.
 */
export class Sfx {
  #voice;
  volume = 0.5;

  /** @param {import('./Voice.js').Voice} voice  owns the audio context and the sound setting */
  constructor(voice) {
    this.#voice = voice;
  }

  /** A card slides onto the felt (or back into the hand). */
  card()    { this.#play(Sfx.card); }
  /** A card is dealt: lighter and quicker than placing one. */
  deal()    { this.#play(Sfx.deal); }
  /** The big button goes down and comes back up. */
  button()  { this.#play(Sfx.button); }
  /** A door in the corridor: the latch, then the hinges. */
  door()    { this.#play(Sfx.door); }
  /** The reader swallows a card. */
  feed()    { this.#play(Sfx.feed); }
  /** You take damage. */
  hurt()    { this.#play(Sfx.hurt); }
  /** The machine takes damage: struck sheet metal. */
  hit()     { this.#play(Sfx.hit); }
  /** Your reserve goes up. */
  heal()    { this.#play(Sfx.heal); }
  /** The machine's reserve goes up: the same idea, but square and sour. */
  foeHeal() { this.#play(Sfx.foeHeal); }
  /** Something bought or installed. */
  buy()     { this.#play(Sfx.buy); }
  /** A rare card turns up: a bright run up the scale. */
  rare()    { this.#play(Sfx.rare); }
  /** A menu button. */
  tick()    { this.#play(Sfx.tick); }
  /** Not allowed: nothing chosen, not enough coupons. */
  deny()    { this.#play(Sfx.deny); }

  #play(build) {
    const v = this.#voice, ctx = v.context;
    if (!v.enabled || !ctx || ctx.state !== 'running') return;
    build(ctx, ctx.destination, ctx.currentTime + 0.005, this.volume);
  }

  static card(ctx, dest, t, vol) {
    const k = 0.85 + Math.random() * 0.3;                              // no two cards sound alike
    hiss(ctx, dest, t, 0.10, 1.10 * vol, 'bandpass', 1700 * k, 4300 * k, 0.8);
    hiss(ctx, dest, t + 0.055, 0.05, 0.45 * vol, 'highpass', 3200, 3200, 0.7);
    tone(ctx, dest, t + 0.07, 0.05, 0.32 * vol, 'sine', 150, 85);      // it lands
  }

  static deal(ctx, dest, t, vol) {
    const k = 0.85 + Math.random() * 0.3;
    hiss(ctx, dest, t, 0.07, 0.75 * vol, 'bandpass', 3000 * k, 1500 * k, 0.9);
  }

  static button(ctx, dest, t, vol) {
    tone(ctx, dest, t, 0.08, 0.38 * vol, 'sine', 170, 65);             // down: a thunk and a click
    hiss(ctx, dest, t, 0.018, 0.45 * vol, 'highpass', 2800, 2800, 0.7);
    tone(ctx, dest, t + 0.14, 0.035, 0.20 * vol, 'sine', 230, 150);    // and back up
    hiss(ctx, dest, t + 0.14, 0.012, 0.28 * vol, 'highpass', 3500, 3500, 0.7);
  }

  static door(ctx, dest, t, vol) {
    hiss(ctx, dest, t, 0.02, 0.42 * vol, 'highpass', 2600, 2600, 0.7);        // the latch
    tone(ctx, dest, t, 0.05, 0.30 * vol, 'sine', 140, 70);
    tone(ctx, dest, t + 0.07, 0.45, 0.07 * vol, 'sawtooth', 180, 300);        // the hinges
    hiss(ctx, dest, t + 0.07, 0.42, 0.14 * vol, 'bandpass', 700, 1500, 3);
  }

  static feed(ctx, dest, t, vol) {
    tone(ctx, dest, t, 0.15, 0.30 * vol, 'sawtooth', 92, 124);         // a little motor
    hiss(ctx, dest, t, 0.15, 0.30 * vol, 'bandpass', 1300, 900, 1.2);
  }

  static hurt(ctx, dest, t, vol) {
    tone(ctx, dest, t, 0.34, 0.70 * vol, 'sine', 78, 38);              // the blow
    tone(ctx, dest, t, 0.30, 0.34 * vol, 'sawtooth', 230, 52);         // and the buzz it leaves
    hiss(ctx, dest, t, 0.24, 0.55 * vol, 'lowpass', 1000, 180, 0.7);
  }

  static hit(ctx, dest, t, vol) {
    hiss(ctx, dest, t, 0.05, 0.42 * vol, 'bandpass', 3000, 2200, 0.9);
    [523, 786, 1183, 1571].forEach((f, i) => tone(ctx, dest, t, 0.30 - i * 0.04, 0.11 * vol, 'square', f, f * 0.985));
    tone(ctx, dest, t, 0.12, 0.35 * vol, 'sine', 120, 70);
  }

  static heal(ctx, dest, t, vol) {
    [523.25, 659.25, 783.99].forEach((f, i) => tone(ctx, dest, t + i * 0.085, 0.24, 0.42 * vol, 'triangle', f, f));
    tone(ctx, dest, t + 0.17, 0.30, 0.10 * vol, 'sine', 1567.98, 1567.98);
  }

  static foeHeal(ctx, dest, t, vol) {
    [196, 246.94, 293.66].forEach((f, i) => tone(ctx, dest, t + i * 0.07, 0.13, 0.24 * vol, 'square', f, f));
  }

  static buy(ctx, dest, t, vol) {
    tone(ctx, dest, t, 0.06, 0.40 * vol, 'sine', 160, 80);
    tone(ctx, dest, t + 0.03, 0.30, 0.18 * vol, 'sine', 880, 880);
    tone(ctx, dest, t + 0.03, 0.22, 0.10 * vol, 'sine', 1320, 1320);
  }

  static rare(ctx, dest, t, vol) {
    [659.25, 880, 1108.73, 1318.51, 1760].forEach((f, i) => tone(ctx, dest, t + i * 0.06, 0.30, 0.26 * vol, 'triangle', f, f));
    tone(ctx, dest, t + 0.30, 0.50, 0.09 * vol, 'sine', 2637.02, 2637.02);
  }

  static tick(ctx, dest, t, vol) {
    hiss(ctx, dest, t, 0.012, 0.25 * vol, 'highpass', 4000, 4000, 0.7);
    tone(ctx, dest, t, 0.025, 0.12 * vol, 'sine', 900, 700);
  }

  static deny(ctx, dest, t, vol) {
    tone(ctx, dest, t, 0.09, 0.30 * vol, 'square', 150, 140);
    tone(ctx, dest, t + 0.12, 0.11, 0.30 * vol, 'square', 118, 110);
  }
}

/** One oscillator sliding from f0 to f1, with a quick attack and an exponential fade. */
function tone(ctx, dest, t, dur, peak, type, f0, f1) {
  const osc = ctx.createOscillator(), gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f0, t);
  osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(peak, t + Math.min(0.008, dur * 0.2));
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain);
  gain.connect(dest);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

/** A burst of white noise through one filter whose frequency slides from f0 to f1. */
function hiss(ctx, dest, t, dur, peak, type, f0, f1, q) {
  const len = Math.ceil((dur + 0.02) * ctx.sampleRate), buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
  src.buffer = buf;
  filter.type = type;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(f0, t);
  filter.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(peak, t + Math.min(0.006, dur * 0.2));
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(dest);
  src.start(t);
  src.stop(t + dur + 0.02);
}
