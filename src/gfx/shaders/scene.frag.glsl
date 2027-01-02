#version 300 es
precision highp float;

// Flat-colour lit pass for the 320x240 target: a handful of point / spot / sun lights,
// no shadows, exponential fog, then 15-bit colour with ordered dithering.
#define MAXL 8

uniform vec4  u_lpos[MAXL];  // xyz position, w: 0 point, 1 spot, 2 sun
uniform vec3  u_lcol[MAXL];  // colour premultiplied by intensity
uniform vec4  u_ldir[MAXL];  // xyz direction the light travels, w = cos(outer cone)
uniform float u_lcin[MAXL];  // cos(inner cone)
uniform int   u_lcount;

uniform vec3 u_ambient;
uniform vec3 u_eye;
uniform vec4 u_fog;          // rgb colour, a density (0 = off)

uniform vec4  u_tint;        // rgb multiplies albedo, a multiplies emission
uniform vec3  u_glow;        // additive (hover highlight)
uniform float u_useOvr;      // 1 = replace vertex colour/emission with the two below
uniform vec3  u_ovrCol;
uniform vec3  u_ovrEmit;
uniform float u_sheenGain;   // how much brighter a gleam makes what it runs over (0 = the node has none)

in vec3 v_wpos;
in vec3 v_nrm;
in vec3 v_col;
in vec3 v_emit;
in float v_sheen;
out vec4 fragColor;

const float BAYER[16] = float[16](
   0.0,  8.0,  2.0, 10.0,
  12.0,  4.0, 14.0,  6.0,
   3.0, 11.0,  1.0,  9.0,
  15.0,  7.0, 13.0,  5.0);

void main() {
  vec3 n      = normalize(v_nrm);
  vec3 albedo = mix(v_col, u_ovrCol, u_useOvr) * u_tint.rgb;
  vec3 emit   = mix(v_emit, u_ovrEmit, u_useOvr) * u_tint.a;

  vec3 lit = u_ambient;
  for (int i = 0; i < MAXL; i++) {
    if (i >= u_lcount) break;
    vec3  L;
    float att = 1.0;
    if (u_lpos[i].w > 1.5) {
      L = -u_ldir[i].xyz;
    } else {
      vec3  d  = u_lpos[i].xyz - v_wpos;
      float d2 = dot(d, d);
      L   = d * inversesqrt(d2);
      att = 1.0 / max(d2, 0.02);
      if (u_lpos[i].w > 0.5) att *= smoothstep(u_ldir[i].w, u_lcin[i], dot(-L, u_ldir[i].xyz));
    }
    lit += u_lcol[i] * att * max(dot(n, L), 0.0);
  }

  vec3 c = albedo * lit + emit;
  // gold foil catching the light: a broad band with a thin one after it, both hard-edged. It multiplies,
  // so ink stays ink and only what has a colour flares
  c *= 1.0 + u_sheenGain * (step(abs(v_sheen), 1.0) + 0.6 * step(abs(v_sheen + 2.4), 0.45));
  c += u_glow;

  if (u_fog.a > 0.0) {
    float d = length(u_eye - v_wpos) * u_fog.a;
    c = mix(c, u_fog.rgb, 1.0 - exp(-d * d));
  }

  c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));

  // 5 bits per channel with a 4x4 ordered dither
  ivec2 p = ivec2(gl_FragCoord.xy) & 3;
  float b = (BAYER[p.y * 4 + p.x] + 0.5) / 16.0;
  c = floor(c * 31.0 + b) / 31.0;

  fragColor = vec4(c, 1.0);
}
