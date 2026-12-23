#version 300 es
precision mediump float;
uniform sampler2D u_tex;
uniform float u_flip; // 1 = CPU overlay (top-left origin), 0 = framebuffer texture
in vec2 v_uv;
out vec4 fragColor;
void main() {
  fragColor = texture(u_tex, vec2(v_uv.x, mix(v_uv.y, 1.0 - v_uv.y, u_flip)));
}
