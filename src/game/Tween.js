import { lerp3, quat } from '../math/m4.js';

export const easeInOut = k => k * k * (3 - 2 * k);
export const easeOut   = k => 1 - (1 - k) * (1 - k);
export const linear    = k => k;

/** A flat list of timed callbacks, advanced from Scene.update(). */
export class Tweens {
  #items = [];

  /**
   * @param {number} dur seconds
   * @param {(k: number) => void} fn  called with eased progress 0..1
   * @param {{ delay?: number, ease?: (k: number) => number, done?: () => void }} [opts]
   */
  add(dur, fn, { delay = 0, ease = easeInOut, done } = {}) {
    this.#items.push({ t: -delay, dur, fn, ease, done });
  }

  /** Run a callback after a delay. */
  after(delay, done) {
    this.add(0, null, { delay, done });
  }

  /** Move a node to a pose; the start pose is sampled when the tween actually begins. */
  move(node, t1, r1, dur, opts = {}) {
    let t0 = null, r0 = null;
    this.add(dur, k => {
      if (!t0) { t0 = [...node.t]; r0 = [...node.r]; }
      node.t = lerp3(t0, t1, k);
      node.r = quat.slerp(r0, r1, k);
    }, opts);
  }

  get busy() { return this.#items.length > 0; }

  clear() { this.#items.length = 0; }

  update(dt) {
    const items = this.#items;
    this.#items = [];
    const keep  = [];
    for (const it of items) {
      it.t += dt;
      if (it.t < 0) { keep.push(it); continue; }
      const k = it.dur > 0 ? Math.min(1, it.t / it.dur) : 1;
      it.fn?.(it.ease(k));
      if (k >= 1) it.done?.(); else keep.push(it);
    }
    // callbacks may have queued new tweens while we iterated
    this.#items = keep.concat(this.#items);
  }
}
