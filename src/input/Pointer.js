import { W, H } from '../gfx/Renderer.js';

/**
 * Where the player points, in backbuffer pixels, plus a queue of presses, each with the spot it landed on.
 *
 * A mouse hovers and clicks: the click comes when the button goes down. A finger cannot hover, so it is
 * treated differently: while it is on the glass the pointer follows it (`down`), and the press comes when
 * it is lifted, marked `touch`. It also says how long the finger stayed (`held`, seconds) and how far it
 * wandered (`moved`, pixels): a quick tap presses, a finger that was kept on the glass or drawn across it
 * was only looking (see `LOOK_HOLD`, `LOOK_MOVE`). After the finger is gone the pointer stays where it left off.
 */
/** A finger kept down this long, or drawn this far, was reading what is under it, not pressing it. */
export const LOOK_HOLD = 0.32, LOOK_MOVE = 14;
/** Was this press of a finger only a look? */
export const wasLook = c => !!c.touch && (c.held >= LOOK_HOLD || c.moved >= LOOK_MOVE);

export class Pointer {
  x = -1;
  y = -1;
  inside = false;
  /** The pointer was last moved by a finger, not by a mouse. */
  touch = false;
  /** A finger is on the glass right now. */
  down = false;
  /** The finger on the glass has stayed long enough, or gone far enough, to be reading and not pressing. */
  get looking() { return this.down && ((performance.now() - this.#t0) / 1000 >= LOOK_HOLD || this.#far >= LOOK_MOVE); }
  /** @type {{x: number, y: number, touch: boolean, held?: number, moved?: number}[]} */
  #clicks = [];
  #t0 = 0; #from = [0, 0]; #far = 0;
  #anyKey = false;

  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    const move = e => {
      const r = canvas.getBoundingClientRect();
      this.x = Math.floor((e.clientX - r.left) / r.width * W);
      this.y = Math.floor((e.clientY - r.top) / r.height * H);
      this.inside = this.x >= 0 && this.x < W && this.y >= 0 && this.y < H;
    };
    canvas.addEventListener('mousemove', e => { this.touch = false; move(e); });
    canvas.addEventListener('mousedown', e => {
      this.touch = false;
      move(e);
      if (e.button === 0) this.#clicks.push({ x: this.x, y: this.y, touch: false });
    });
    canvas.addEventListener('mouseleave', () => { if (!this.touch) this.inside = false; });

    // A finger. preventDefault keeps the browser from scrolling, zooming and from sending the same
    // touch a second time dressed up as a mouse.
    const finger = (e, then) => {
      e.preventDefault();
      const f = e.changedTouches[0];
      if (!f) return;
      this.touch = true;
      move(f);
      then?.();
    };
    const opts = { passive: false };
    const far = () => { this.#far = Math.max(this.#far, Math.hypot(this.x - this.#from[0], this.y - this.#from[1])); };
    canvas.addEventListener('touchstart', e => finger(e, () => {
      this.down = true;
      this.#t0 = performance.now(); this.#from = [this.x, this.y]; this.#far = 0;
    }), opts);
    canvas.addEventListener('touchmove', e => finger(e, far), opts);
    canvas.addEventListener('touchend', e => finger(e, () => {
      far();
      this.down = false;
      if (this.inside) this.#clicks.push({ x: this.x, y: this.y, touch: true, held: (performance.now() - this.#t0) / 1000, moved: this.#far });
    }), opts);
    canvas.addEventListener('touchcancel', () => { this.down = false; });
    canvas.addEventListener('contextmenu', e => { if (this.touch) e.preventDefault(); });   // a long press is a look, not a menu

    window.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') this.#anyKey = true; });
  }

  /**
   * Presses since the last call, oldest first. Each keeps its own position, so a press acts on
   * what was under the pointer when it happened — even if frames were skipped since.
   */
  takeClicks() {
    return this.#clicks.splice(0);
  }

  /** True once if anything was pressed since the last call. */
  consumeClick() {
    return this.#clicks.splice(0).length > 0;
  }

  /** True once per Enter/Space press. */
  consumeKey() {
    const k = this.#anyKey;
    this.#anyKey = false;
    return k;
  }
}
