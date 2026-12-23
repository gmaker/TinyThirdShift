import { W, H } from '../gfx/Renderer.js';

/** Mouse position in backbuffer pixels plus a queue of clicks, each with the spot it was pressed at. */
export class Pointer {
  x = -1;
  y = -1;
  inside = false;
  /** @type {{x: number, y: number}[]} */
  #clicks = [];
  #anyKey = false;

  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    const move = e => {
      const r = canvas.getBoundingClientRect();
      this.x = Math.floor((e.clientX - r.left) / r.width * W);
      this.y = Math.floor((e.clientY - r.top) / r.height * H);
      this.inside = this.x >= 0 && this.x < W && this.y >= 0 && this.y < H;
    };
    canvas.addEventListener('mousemove', move);
    canvas.addEventListener('mousedown', e => { move(e); if (e.button === 0) this.#clicks.push({ x: this.x, y: this.y }); });
    canvas.addEventListener('mouseleave', () => { this.inside = false; });
    window.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') this.#anyKey = true; });
  }

  /**
   * Clicks since the last call, oldest first. Each keeps its own position, so a click acts on
   * what was under the cursor when the button went down — even if frames were skipped since.
   */
  takeClicks() {
    return this.#clicks.splice(0);
  }

  /** True once if anything was clicked since the last call. */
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
