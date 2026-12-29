import { Font }  from './Font.js';
import { W }     from './Renderer.js';

/**
 * Draw the debug HUD into the top-left of the backbuffer.
 *
 * Lines:
 *   FPS — simulation ticks per second (colour-coded green/yellow/red)
 *   DC  — GPU draw calls in the previous completed frame
 *   Sx  — integer upscale factor
 *
 * Call after scene renders and before renderer.flush().
 * @param {import('./Renderer.js').Renderer} renderer
 * @param {import('../GameLoop.js').GameLoop} loop
 */
export function drawHud(renderer, loop) {
  const { fps } = loop;

  const fpsR = fps >= 58 ? 0   : fps >= 45 ? 255 : 255;
  const fpsG = fps >= 58 ? 255 : fps >= 45 ? 200 : 68;
  const fpsB = fps >= 58 ? 136 : fps >= 45 ? 0   : 68;

  Font.drawText(renderer, 'FPS:' + fps,                2, 2,  fpsR, fpsG, fpsB);
  Font.drawText(renderer, 'DC:'  + renderer.drawCalls, 2, 9,  136, 221, 255);
  Font.drawText(renderer, 'Sx'   + (renderer.gl.drawingBufferWidth / W).toFixed(2), 2, 16, 255, 221, 136);
}
