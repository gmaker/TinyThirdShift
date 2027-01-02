#version 300 es
layout(location = 0) in vec3 a_pos;
layout(location = 1) in vec3 a_nrm;
layout(location = 2) in vec3 a_col;
layout(location = 3) in vec3 a_emit;

uniform mat4 u_viewProj;
uniform mat4 u_model;
uniform mat3 u_nrmMat;
uniform vec4 u_sheen;        // a gleam's plane in the node's own space: xyz its axis, w where the gleam is now

out vec3 v_wpos;
out vec3 v_nrm;
out vec3 v_col;
out vec3 v_emit;
out float v_sheen;           // how far this point is from the middle of the gleam

void main() {
  vec4 w = u_model * vec4(a_pos, 1.0);
  v_wpos = w.xyz;
  v_nrm  = u_nrmMat * a_nrm;
  v_col  = a_col;
  v_emit = a_emit;
  v_sheen = dot(a_pos, u_sheen.xyz) - u_sheen.w;
  gl_Position = u_viewProj * w;
}
