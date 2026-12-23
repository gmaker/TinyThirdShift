/**
 * The loudspeaker's voice: generated gibberish, no recordings.
 *
 * Each vowel of the line becomes one syllable of a buzzing "throat" (a sawtooth) shaped by two formant
 * filters, then the whole thing is overdriven and squeezed into a narrow band like a cheap PA horn, with a
 * burst of static when the channel opens. You can't make out words — only that somebody official is talking.
 */

/** First and second formant per vowel, Hz. */
const FORMANT = {
  'А': [720, 1240], 'Я': [720, 1240], 'О': [470, 860], 'Ё': [470, 860], 'У': [320, 720], 'Ю': [320, 720],
  'И': [290, 2100], 'Ы': [360, 1500], 'Э': [520, 1750], 'Е': [520, 1750],
  'A': [720, 1240], 'O': [470, 860], 'U': [320, 720], 'I': [290, 2100], 'Y': [360, 1500], 'E': [520, 1750],
};
const DIGIT_VOWEL = 'ОАИУЭЫЯЕЮО';

/** Who is talking: the machine drones low and even, people at the hatch are higher and quicker. */
const VOICES = {
  evm:   { pitch: 96,  rate: 1.0,  wobble: 0.04, drive: 9 },
  clerk: { pitch: 150, rate: 1.25, wobble: 0.16, drive: 6 },
};

export class Voice {
  /** @type {AudioContext|null} */ #ctx = null;
  #busyUntil = 0;
  volume = 0.3;
  /** Switched from the settings screen. */
  enabled = true;

  /** The shared audio context, or null before the first user gesture. */
  get context() { return this.#ctx; }

  /** Browsers only start audio from a user gesture: call this from the first click or key press. */
  unlock() {
    try {
      this.#ctx ??= new (window.AudioContext ?? window.webkitAudioContext)();
      if (this.#ctx.state === 'suspended') this.#ctx.resume();
    } catch { /* no audio: the game is fully playable without it */ }
  }

  /**
   * Speak a line. A new line cuts in only after the previous one has finished its first half second.
   * @param {string} text
   * @param {'evm'|'clerk'} [who='evm']
   */
  say(text, who = 'evm') {
    const ctx = this.#ctx;
    if (!this.enabled || !ctx || ctx.state !== 'running' || ctx.currentTime < this.#busyUntil) return;
    const t0 = ctx.currentTime + 0.03;
    Voice.render(ctx, ctx.destination, text, who, t0, this.volume);
    this.#busyUntil = t0 + 0.5;
  }

  /**
   * Build the whole utterance into any audio context (also an OfflineAudioContext, for tests).
   * @returns {number} when it ends, in context time
   */
  static render(ctx, dest, text, who, t0, volume = 0.22) {
    const voice = VOICES[who] ?? VOICES.evm;
    const sylls = Voice.#syllables(text);
    if (!sylls.length) return t0;

    // throat → two formants → syllable envelope → overdrive → horn → out
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const f1 = ctx.createBiquadFilter(), f2 = ctx.createBiquadFilter();
    f1.type = f2.type = 'bandpass';
    f1.Q.value = 5;
    f2.Q.value = 7;
    const env = ctx.createGain();
    env.gain.value = 0;
    const drive = ctx.createWaveShaper();
    drive.curve = Voice.#clipCurve(voice.drive);
    const horn = ctx.createBiquadFilter();
    horn.type = 'bandpass';
    horn.frequency.value = 1150;
    horn.Q.value = 0.9;
    const low = ctx.createBiquadFilter();
    low.type = 'highpass';
    low.frequency.value = 380;
    const out = ctx.createGain();
    out.gain.value = volume;
    osc.connect(f1); osc.connect(f2);
    f1.connect(env); f2.connect(env);
    env.connect(drive); drive.connect(horn); horn.connect(low); low.connect(out); out.connect(dest);

    // long lines are hurried so nothing drones on for more than about three seconds
    const total = sylls.reduce((a, s) => a + s.dur, 0), squeeze = Math.min(1, 3.0 / total) / voice.rate;
    let t = t0 + 0.09, seed = text.length * 7919;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
    for (const s of sylls) {
      const dur = s.dur * squeeze;
      if (s.pause) { t += dur; continue; }
      const pitch = voice.pitch * (1 + (rnd() - 0.5) * 2 * voice.wobble) * (s.last ? 0.86 : 1);
      osc.frequency.setValueAtTime(pitch * 1.06, t);
      osc.frequency.linearRampToValueAtTime(pitch, t + dur);
      f1.frequency.setValueAtTime(s.f[0], t);
      f2.frequency.setValueAtTime(s.f[1], t);
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(0.9 + rnd() * 0.5, t + dur * 0.25);
      env.gain.linearRampToValueAtTime(0, t + dur * 0.92);
      t += dur;
    }
    const end = t + 0.06;
    osc.start(t0);
    osc.stop(end);

    // the channel itself: a click of static as it opens, hiss while it is open
    const noise = ctx.createBufferSource(), len = Math.ceil((end - t0 + 0.1) * ctx.sampleRate);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate), data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = rnd() * 2 - 1;
    noise.buffer = buf;
    const hiss = ctx.createBiquadFilter();
    hiss.type = 'bandpass';
    hiss.frequency.value = 2400;
    hiss.Q.value = 0.7;
    const hissGain = ctx.createGain();
    hissGain.gain.setValueAtTime(volume * 0.9, t0);
    hissGain.gain.exponentialRampToValueAtTime(volume * 0.07, t0 + 0.08);
    hissGain.gain.setValueAtTime(volume * 0.07, end - 0.05);
    hissGain.gain.linearRampToValueAtTime(volume * 0.5, end - 0.02);
    hissGain.gain.linearRampToValueAtTime(0, end + 0.04);
    noise.connect(hiss); hiss.connect(hissGain); hissGain.connect(dest);
    noise.start(t0);
    noise.stop(end + 0.05);
    return end + 0.05;
  }

  /** One entry per vowel (a syllable) or per gap between words. */
  static #syllables(text) {
    const out = [];
    for (const ch of text.toUpperCase()) {
      const vowel = /\d/.test(ch) ? DIGIT_VOWEL[Number(ch)] : ch;
      if (FORMANT[vowel])            out.push({ f: FORMANT[vowel], dur: 0.105 + (vowel.charCodeAt(0) % 5) * 0.012 });
      else if (ch === ' ')           out.push({ pause: true, dur: 0.035 });
      else if ('.,:!?-«»'.includes(ch)) out.push({ pause: true, dur: 0.13 });
    }
    while (out.length && out[out.length - 1].pause) out.pop();
    if (out.length) out[out.length - 1].last = true;
    return out;
  }

  static #clipCurve(amount) {
    const n = 1024, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = i / (n - 1) * 2 - 1;
      curve[i] = Math.tanh(x * amount);
    }
    return curve;
  }
}
