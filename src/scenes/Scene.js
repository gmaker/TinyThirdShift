/**
 * Abstract base class for all game scenes.
 * Extend this and override only the lifecycle methods you need.
 * SceneManager calls these in order: init → (update/render loop) → destroy.
 */
export class Scene {
  /** Called once when the scene becomes the active top-of-stack scene. */
  init() {}

  /**
   * Called every fixed simulation tick (dt is always exactly 1/60 s).
   * @param {number} dt
   */
  update(dt) {}

  /**
   * Called every animation frame.
   * Do not call renderer.flush() here — main.js owns that call.
   * @param {import('../gfx/Renderer.js').Renderer} renderer
   * @param {number} alpha - Sub-tick interpolation factor [0, 1)
   * @param {number} dt    - Frame delta in seconds (variable, unlike update's dt)
   */
  render(renderer, alpha, dt) {}

  /**
   * Called when the scene is popped or replaced.
   * Remove event listeners and release any held resources here.
   */
  destroy() {}
}
