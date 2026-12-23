/** @typedef {'change'|'push'|'pop'} TransitionKind */

export class SceneManager {
  /** @type {import('./Scene.js').Scene[]} */
  #stack = [];

  /** @type {import('./Scene.js').Scene|null} */
  #pending = null;

  /** @type {TransitionKind|null} */
  #pendingKind = null;

  // ── Transition requests (applied at start of next update) ────────────────

  /**
   * Hard cut: destroy all scenes on the stack and push the new one.
   * @param {import('./Scene.js').Scene} scene
   */
  change(scene) {
    this.#pending     = scene;
    this.#pendingKind = 'change';
  }

  /**
   * Push a scene on top without destroying the one below (use for overlays / pause menus).
   * @param {import('./Scene.js').Scene} scene
   */
  push(scene) {
    this.#pending     = scene;
    this.#pendingKind = 'push';
  }

  /** Remove the top scene and resume the one below. */
  pop() {
    this.#pending     = null;
    this.#pendingKind = 'pop';
  }

  // ── Read-only state ──────────────────────────────────────────────────────

  /** @returns {import('./Scene.js').Scene|null} */
  get current() { return this.#stack.at(-1) ?? null; }

  // ── Loop integration ─────────────────────────────────────────────────────

  /** @param {number} dt */
  update(dt) {
    this.#applyTransition();
    this.current?.update(dt);
  }

  /**
   * @param {import('../gfx/Renderer.js').Renderer} renderer
   * @param {number} alpha
   * @param {number} dt
   */
  render(renderer, alpha, dt) {
    this.current?.render(renderer, alpha, dt);
  }

  // ── Private ──────────────────────────────────────────────────────────────

  #applyTransition() {
    if (!this.#pendingKind) return;

    switch (this.#pendingKind) {
      case 'change':
        // Destroy bottom-to-top so scenes can safely ref their children during cleanup
        while (this.#stack.length) this.#stack.pop().destroy();
        this.#stack.push(this.#pending);
        this.#pending.init();
        break;

      case 'push':
        this.#stack.push(this.#pending);
        this.#pending.init();
        break;

      case 'pop':
        this.#stack.pop()?.destroy();
        break;
    }

    this.#pending     = null;
    this.#pendingKind = null;
  }
}
