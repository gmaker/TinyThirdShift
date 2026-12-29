/** Logical backbuffer dimensions and integer upscale factor. */
/** The picture is upright, for a phone held in the hand: 240 across, 426 down (9:16). */
export const W     = 240;
export const H     = 426;
export const SCALE = 3;

/**
 * Template renderer extended with a 3D pass.
 *
 * Frame layout:
 *   1. (optional) begin3D() … end3D(): a scene draws into a W×H framebuffer on the GPU
 *   2. setPixel()/clear(): CPU pixel buffer, now an *overlay* — alpha 0 lets the 3D pass show through
 *   3. flush(): blit the 3D framebuffer, then the overlay on top, both nearest-neighbour upscaled
 */
export class Renderer {
  #canvas;
  /** @type {WebGL2RenderingContext} */
  #gl;
  #vao;
  #quadBuf;
  #tex;
  /** CPU-side RGBA overlay buffer. */
  #pixels;
  #prog = null;
  #uTex = null;
  #uFlip = null;

  // 3D pass target
  #fbo;
  #fboTex;
  #has3D = false;

  #drawCallsThisFrame = 0;
  #drawCalls = 0;

  /**
   * @param {HTMLCanvasElement} canvas
   * @returns {Promise<Renderer>}
   */
  static async create(canvas) {
    const r = new Renderer(canvas);
    r.#prog = await Renderer.loadProgram(r.#gl, 'src/gfx/shaders/blit.vert.glsl', 'src/gfx/shaders/blit.frag.glsl');
    r.#initBlit();
    return r;
  }

  /**
   * Fetch, compile and link a shader pair.
   * @param {WebGL2RenderingContext} gl
   * @param {string} vertUrl  @param {string} fragUrl
   * @returns {Promise<WebGLProgram>}
   */
  static async loadProgram(gl, vertUrl, fragUrl) {
    const [vSrc, fSrc] = await Promise.all([vertUrl, fragUrl].map(u => fetch(u).then(r => r.text())));
    const compile = (type, src, url) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`${url}: ${gl.getShaderInfoLog(s)}`);
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vSrc, vertUrl));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fSrc, fragUrl));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    return prog;
  }

  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    this.#canvas  = canvas;
    // The canvas fills the window, keeping 9:16; the 240×426 picture is blown up to whatever that gives,
    // nearest-neighbour, so it stays pixelated at any size. A window lower than the picture shrinks it.
    const fit = () => {
      const k = Math.min(window.innerWidth / W, window.innerHeight / H);
      const cssW = Math.max(1, Math.floor(W * k)), cssH = Math.max(1, Math.floor(H * k));
      const dpr = window.devicePixelRatio || 1;
      canvas.style.width  = cssW + 'px';
      canvas.style.height = cssH + 'px';
      canvas.width  = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    };
    fit();
    window.addEventListener('resize', fit);

    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
    if (!gl) throw new Error('WebGL2 not available');
    this.#gl = gl;

    const tex = () => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      return t;
    };

    this.#tex    = tex();
    this.#pixels = new Uint8Array(W * H * 4);

    // 3D target: colour texture + depth, same W×H as the backbuffer
    this.#fboTex = tex();
    const depth  = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, W, H);
    this.#fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.#fboTex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // ── Public read-only state ───────────────────────────────────────────────

  /** @returns {WebGL2RenderingContext} */
  get gl() { return this.#gl; }

  /** GPU draw calls issued in the previous completed frame. */
  get drawCalls() { return this.#drawCalls; }

  /** Let external passes (Scene3D) report their draw calls to the HUD counter. */
  countDraw(n = 1) { this.#drawCallsThisFrame += n; }

  // ── Overlay drawing API ──────────────────────────────────────────────────

  setPixel(x, y, r, g, b, a = 255) {
    if (x < 0 || x >= W || y < 0 || y >= H) return;
    const i = (y * W + x) * 4;
    this.#pixels[i]     = r;
    this.#pixels[i + 1] = g;
    this.#pixels[i + 2] = b;
    this.#pixels[i + 3] = a;
  }

  /** Fill the whole overlay. Alpha 0 = fully transparent (3D pass shows through). */
  clear(r = 0, g = 0, b = 0, a = 255) {
    const p = this.#pixels;
    for (let i = 0; i < p.length; i += 4) {
      p[i] = r; p[i + 1] = g; p[i + 2] = b; p[i + 3] = a;
    }
  }

  fillRect(x, y, w, h, r, g, b, a = 255) {
    const x0 = Math.max(0, x | 0), y0 = Math.max(0, y | 0);
    const x1 = Math.min(W, (x + w) | 0), y1 = Math.min(H, (y + h) | 0);
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) {
        const i = (yy * W + xx) * 4;
        this.#pixels[i] = r; this.#pixels[i + 1] = g; this.#pixels[i + 2] = b; this.#pixels[i + 3] = a;
      }
    }
  }

  // ── 3D pass ──────────────────────────────────────────────────────────────

  /** Bind the W×H framebuffer and clear it. Draw the scene, then call end3D(). */
  begin3D(r = 0, g = 0, b = 0) {
    const gl = this.#gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#fbo);
    gl.viewport(0, 0, W, H);
    gl.clearColor(r, g, b, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    this.#has3D = true;
  }

  end3D() {
    const gl = this.#gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.DEPTH_TEST);
  }

  // ── Present ──────────────────────────────────────────────────────────────

  /**
   * Upload the overlay and blit everything to the canvas.
   * Call exactly once per animation frame, after all scene drawing is done.
   * @param {number} dt - Frame delta time in seconds
   */
  flush(dt) {
    this.#drawCalls          = this.#drawCallsThisFrame;
    this.#drawCallsThisFrame = 0;

    const gl = this.#gl;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.useProgram(this.#prog);
    gl.uniform1i(this.#uTex, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(this.#vao);

    if (this.#has3D) {
      gl.disable(gl.BLEND);
      gl.bindTexture(gl.TEXTURE_2D, this.#fboTex);
      gl.uniform1f(this.#uFlip, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      this.#drawCallsThisFrame++;
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    }

    gl.bindTexture(gl.TEXTURE_2D, this.#tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, this.#pixels);
    gl.uniform1f(this.#uFlip, 1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.#drawCallsThisFrame++;

    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    this.#has3D = false;
  }

  // ── Private ──────────────────────────────────────────────────────────────

  #initBlit() {
    const gl = this.#gl;
    this.#uTex  = gl.getUniformLocation(this.#prog, 'u_tex');
    this.#uFlip = gl.getUniformLocation(this.#prog, 'u_flip');

    this.#vao     = gl.createVertexArray();
    this.#quadBuf = gl.createBuffer();
    const loc = gl.getAttribLocation(this.#prog, 'a_pos');
    gl.bindVertexArray(this.#vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }
}
