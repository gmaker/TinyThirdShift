/** Fixed-timestep rate and derived ms-per-tick. */
const TICK_RATE   = 60;
const MS_PER_TICK = 1000 / TICK_RATE;

/**
 * Max ms to catch up after a stall (tab hidden, debugger pause, etc.).
 * Without this cap the loop would try to simulate hundreds of ticks on resume.
 */
const MAX_CATCHUP = 200;

/** @typedef {(dt: number) => void} UpdateCallback */
/** @typedef {(alpha: number, dt: number) => void} RenderCallback */

export class GameLoop {
  /** @type {UpdateCallback} */ #update;
  /** @type {RenderCallback} */ #render;

  #running   = false;
  #tickCount = 0;

  // FPS tracking — counts animation frames (not simulation ticks)
  #fps       = 0;
  #frames    = 0;
  #fpsTimer  = 0;

  /** @type {DOMHighResTimeStamp|null} */
  #lastTs = null;

  /** Leftover ms not yet consumed by a full tick. */
  #accum = 0;

  /** @type {number|null} rAF handle, null when stopped */
  #rafId = null;

  /**
   * @param {{ update: UpdateCallback, render: RenderCallback }} callbacks
   */
  constructor({ update, render }) {
    this.#update = update;
    this.#render = render;
  }

  // ── Public read-only state ──────────────────────────────────────────────

  get running()   { return this.#running; }
  get tickCount() { return this.#tickCount; }
  /** Frames per second measured over the last full second of wall time. */
  get fps()       { return this.#fps; }

  // ── Lifecycle ───────────────────────────────────────────────────────────

  start() {
    if (this.#running) return;
    this.#running = true;
    this.#rafId   = requestAnimationFrame(ts => this.#tick(ts));
  }

  stop() {
    this.#running = false;
    if (this.#rafId !== null) cancelAnimationFrame(this.#rafId);
    this.#rafId = null;
  }

  // ── Private ─────────────────────────────────────────────────────────────

  /** @param {DOMHighResTimeStamp} ts */
  #tick(ts) {
    if (!this.#running) return;

    const delta  = this.#lastTs !== null ? ts - this.#lastTs : 0;
    this.#lastTs = ts;

    // FPS counter
    this.#frames++;
    this.#fpsTimer += delta;
    if (this.#fpsTimer >= 1000) {
      this.#fps      = this.#frames;
      this.#frames   = 0;
      this.#fpsTimer -= 1000;
    }

    // Accumulate elapsed ms; cap prevents spiral-of-death on resume
    this.#accum += Math.min(delta, MAX_CATCHUP);
    while (this.#accum >= MS_PER_TICK) {
      this.#update(MS_PER_TICK / 1000); // dt is always exactly 1/60 s
      this.#tickCount++;
      this.#accum -= MS_PER_TICK;
    }

    const alpha = this.#accum / MS_PER_TICK; // [0, 1)
    this.#render(alpha, delta / 1000);

    this.#rafId = requestAnimationFrame(ts => this.#tick(ts));
  }
}
