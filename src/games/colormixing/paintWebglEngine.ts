import { oklabDeltaE, rgbToHex, rgbToOklab } from './colorSpace';
import { hexToSpectralApprox } from './paintGridFallback';
import type { PaintSimulation, PaintStats } from './paintSimTypes';
import type { SpectralBands } from './pigments';

const VERT_SRC = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

// MRT WebGL2 shaders storing 7 spectral reflectance bands + paint thickness across 2 attachments:
// outA (COLOR_ATTACHMENT0): [440nm, 470nm, 505nm, 540nm]
// outB (COLOR_ATTACHMENT1): [575nm, 605nm, 645nm, thicknessAlpha]
const KM_GLSL = `
vec4 rToKs4(vec4 r) {
  vec4 a = clamp(r, 0.008, 0.992);
  return (1.0 - a) * (1.0 - a) / (2.0 * a);
}
vec3 rToKs3(vec3 r) {
  vec3 a = clamp(r, 0.008, 0.992);
  return (1.0 - a) * (1.0 - a) / (2.0 * a);
}
vec4 ksToR4(vec4 ks) {
  vec4 k = max(ks, vec4(0.0));
  return clamp(1.0 + k - sqrt(k * k + 2.0 * k), 0.0, 1.0);
}
vec3 ksToR3(vec3 ks) {
  vec3 k = max(ks, vec3(0.0));
  return clamp(1.0 + k - sqrt(k * k + 2.0 * k), 0.0, 1.0);
}
vec4 kmMix4(vec4 c1, vec4 c2, float t) {
  return ksToR4(mix(rToKs4(c1), rToKs4(c2), t));
}
vec3 kmMix3(vec3 c1, vec3 c2, float t) {
  return ksToR3(mix(rToKs3(c1), rToKs3(c2), t));
}
// Alpha-weighted bilinear lookup prevents dark or light boundary halos around paint edges
void samplePaint(
  sampler2D texA,
  sampler2D texB,
  vec2 uv,
  ivec2 texSize,
  out vec4 outLo,
  out vec3 outHi,
  out float outAlpha
) {
  vec2 fCoord = clamp(uv, vec2(0.0), vec2(1.0)) * vec2(texSize) - 0.5;
  ivec2 i0 = clamp(ivec2(floor(fCoord)), ivec2(0), texSize - 1);
  ivec2 i1 = min(i0 + 1, texSize - 1);
  vec2 f = clamp(fCoord - vec2(i0), vec2(0.0), vec2(1.0));

  vec4 a00 = texelFetch(texA, i0, 0);
  vec4 a10 = texelFetch(texA, ivec2(i1.x, i0.y), 0);
  vec4 a01 = texelFetch(texA, ivec2(i0.x, i1.y), 0);
  vec4 a11 = texelFetch(texA, i1, 0);

  vec4 b00 = texelFetch(texB, i0, 0);
  vec4 b10 = texelFetch(texB, ivec2(i1.x, i0.y), 0);
  vec4 b01 = texelFetch(texB, ivec2(i0.x, i1.y), 0);
  vec4 b11 = texelFetch(texB, i1, 0);

  float bw00 = (1.0 - f.x) * (1.0 - f.y);
  float bw10 = f.x * (1.0 - f.y);
  float bw01 = (1.0 - f.x) * f.y;
  float bw11 = f.x * f.y;

  outAlpha = b00.a * bw00 + b10.a * bw10 + b01.a * bw01 + b11.a * bw11;

  float w00 = bw00 * (b00.a > 0.004 ? b00.a : 0.0);
  float w10 = bw10 * (b10.a > 0.004 ? b10.a : 0.0);
  float w01 = bw01 * (b01.a > 0.004 ? b01.a : 0.0);
  float w11 = bw11 * (b11.a > 0.004 ? b11.a : 0.0);
  float wSum = w00 + w10 + w01 + w11;

  if (wSum > 1e-5) {
    outLo = (a00 * w00 + a10 * w10 + a01 * w01 + a11 * w11) / wSum;
    outHi = (b00.rgb * w00 + b10.rgb * w10 + b01.rgb * w01 + b11.rgb * w11) / wSum;
  } else {
    outLo = vec4(1.0);
    outHi = vec3(1.0);
  }
}`;

const SPLAT_FRAG_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_stateA;
uniform sampler2D u_stateB;
uniform vec2 u_center;
uniform float u_radius;
uniform float u_aspect;
uniform vec4 u_bandsLo;
uniform vec3 u_bandsHi;
in vec2 v_uv;
layout(location = 0) out vec4 outA;
layout(location = 1) out vec4 outB;
${KM_GLSL}
void main() {
  vec4 curA = texture(u_stateA, v_uv);
  vec4 curB = texture(u_stateB, v_uv);
  vec2 delta = (v_uv - u_center) * vec2(u_aspect, 1.0);
  float angle = atan(delta.y, delta.x);
  float wobble = 1.0
    + 0.038 * sin(angle * 3.0 + u_center.x * 19.0)
    + 0.022 * cos(angle * 5.0 - u_center.y * 23.0);
  float effRadius = u_radius * wobble;
  float dist = length(delta);

  if (dist >= effRadius) {
    outA = curA;
    outB = curB;
    return;
  }

  float r = clamp(dist / effRadius, 0.0, 1.0);
  // C1-smooth pillow dome: zero slope at center apex (no cone tip) and zero slope at outer edge
  float dome = pow(max(0.0, 1.0 - r * r), 1.15);
  float nextAlpha = clamp(max(curB.a, dome * 0.98), 0.0, 1.0);

  // Smoothly feather the base blend so overlapping drops never produce a hard threshold ring
  float basePresence = smoothstep(0.0, 0.14, curB.a);
  float coverT = clamp(0.28 + 0.64 * dome, 0.0, 0.92);
  float blendT = mix(1.0, coverT, basePresence);

  vec4 safeCurA = mix(u_bandsLo, curA, basePresence);
  vec3 safeCurHi = mix(u_bandsHi, curB.rgb, basePresence);

  outA = kmMix4(safeCurA, u_bandsLo, blendT);
  outB = vec4(kmMix3(safeCurHi, u_bandsHi, blendT), nextAlpha);
}`;

const SMEAR_FRAG_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_stateA;
uniform sampler2D u_stateB;
uniform vec2 u_p0;
uniform vec2 u_p1;
uniform float u_radius;
uniform float u_aspect;
uniform ivec2 u_texSize;
in vec2 v_uv;
layout(location = 0) out vec4 outA;
layout(location = 1) out vec4 outB;
${KM_GLSL}
void main() {
  vec4 curA = texture(u_stateA, v_uv);
  vec4 curB = texture(u_stateB, v_uv);
  vec2 scale = vec2(u_aspect, 1.0);
  vec2 seg = (u_p1 - u_p0) * scale;
  float segLenSq = dot(seg, seg);
  if (segLenSq <= 1e-8) {
    outA = curA;
    outB = curB;
    return;
  }

  vec2 rel = (v_uv - u_p0) * scale;
  float tProj = clamp(dot(rel, seg) / segLenSq, 0.0, 1.0);
  vec2 nearest = u_p0 * scale + seg * tProj;
  float dist = distance(v_uv * scale, nearest);
  if (dist > u_radius) {
    outA = curA;
    outB = curB;
    return;
  }

  float r = clamp(dist / u_radius, 0.0, 1.0);
  float brush = pow(max(0.0, 1.0 - r * r), 0.72);
  float segLen = sqrt(segLenSq);
  vec2 dirWorld = seg / segLen;
  vec2 perpWorld = vec2(-dirWorld.y, dirWorld.x);
  vec2 invScale = vec2(1.0 / u_aspect, 1.0);

  // Pull upstream paint along the knife motion while folding laterally across the blade width
  float pull1 = min(u_radius * 1.35, max(0.026, segLen * 0.92)) * brush;
  float pull2 = min(u_radius * 2.35, max(0.052, segLen * 1.65)) * brush;
  vec2 uv1 = clamp(v_uv - (dirWorld * pull1) * invScale, vec2(0.002), vec2(0.998));
  vec2 uv2 = clamp(v_uv - (dirWorld * pull2) * invScale, vec2(0.002), vec2(0.998));
  vec2 latStep = perpWorld * (u_radius * 0.34) * invScale;
  vec2 trStep = dirWorld * (u_radius * 0.28) * invScale;

  // Compact 11-tap alpha-weighted K/S accumulation (3.4x fewer texture fetches than legacy 37-tap)
  vec4 offsets[11];
  offsets[0] = vec4(uv1, 1.75, 1.0);
  offsets[1] = vec4(clamp(uv1 + latStep, vec2(0.002), vec2(0.998)), 1.05, 1.0);
  offsets[2] = vec4(clamp(uv1 - latStep, vec2(0.002), vec2(0.998)), 1.05, 1.0);
  offsets[3] = vec4(clamp(uv1 + trStep, vec2(0.002), vec2(0.998)), 0.95, 1.0);
  offsets[4] = vec4(clamp(uv1 - trStep, vec2(0.002), vec2(0.998)), 0.95, 1.0);
  offsets[5] = vec4(uv2, 1.35, 1.0);
  offsets[6] = vec4(clamp(uv2 + latStep * 0.85, vec2(0.002), vec2(0.998)), 0.8, 1.0);
  offsets[7] = vec4(clamp(uv2 - latStep * 0.85, vec2(0.002), vec2(0.998)), 0.8, 1.0);
  offsets[8] = vec4(clamp(v_uv + latStep * 0.9, vec2(0.002), vec2(0.998)), 0.9, 1.0);
  offsets[9] = vec4(clamp(v_uv - latStep * 0.9, vec2(0.002), vec2(0.998)), 0.9, 1.0);
  offsets[10] = vec4(v_uv, 1.15, 0.0);

  vec4 sumKsLo = vec4(0.0);
  vec3 sumKsHi = vec3(0.0);
  float sumW = 0.0;
  float maxA = 0.0;
  float sumA = 0.0;
  float hitCount = 0.0;

  for (int i = 0; i < 11; i++) {
    vec4 sa;
    vec3 shi;
    float sAlpha;
    samplePaint(u_stateA, u_stateB, offsets[i].xy, u_texSize, sa, shi, sAlpha);
    if (sAlpha > 0.01) {
      float w = sAlpha * offsets[i].z;
      sumKsLo += rToKs4(sa) * w;
      sumKsHi += rToKs3(shi) * w;
      sumW += w;
      sumA += sAlpha;
      maxA = max(maxA, sAlpha);
      hitCount += 1.0;
    }
  }

  if (sumW <= 0.001 && curB.a <= 0.01) {
    outA = curA;
    outB = curB;
    return;
  }

  float meanA = hitCount > 0.0 ? sumA / hitCount : curB.a;
  float targetA = mix(maxA, meanA, 0.28);
  float nextA = clamp(curB.a * (1.0 - 0.28 * brush) + targetA * 0.34 * brush, 0.0, 1.0);

  // Subtle organic ridge modulation from knife motion so paint stays painterly while blending
  float mixRate = clamp(0.46 + 0.44 * brush, 0.0, 0.92);
  float presence = smoothstep(0.0, 0.06, curB.a);

  if (sumW > 0.001) {
    vec4 avgKsLo = sumKsLo / sumW;
    vec3 avgKsHi = sumKsHi / sumW;
    vec4 nextKsLo = mix(avgKsLo, mix(rToKs4(curA), avgKsLo, mixRate), presence);
    vec3 nextKsHi = mix(avgKsHi, mix(rToKs3(curB.rgb), avgKsHi, mixRate), presence);
    outA = ksToR4(nextKsLo);
    outB = vec4(ksToR3(nextKsHi), max(curB.a <= 0.01 ? 0.06 : 0.0, nextA));
  } else {
    outA = curA;
    outB = curB;
  }
}`;

const TOSS_FRAG_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_stateA;
uniform sampler2D u_stateB;
in vec2 v_uv;
layout(location = 0) out vec4 outA;
layout(location = 1) out vec4 outB;
void main() {
  vec4 curA = texture(u_stateA, v_uv);
  vec4 curB = texture(u_stateB, v_uv);
  float a = curB.a * 0.5;
  if (a < 0.035) {
    outA = vec4(1.0);
    outB = vec4(1.0, 1.0, 1.0, 0.0);
  } else {
    outA = curA;
    outB = vec4(curB.rgb, a);
  }
}`;

const DISPLAY_FRAG_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_stateA;
uniform sampler2D u_stateB;
uniform vec2 u_texel;
uniform ivec2 u_texSize;
in vec2 v_uv;
out vec4 fragColor;
${KM_GLSL}

vec3 bandsToLinearRgb(vec4 a, vec3 b) {
  float r = a.x * 0.04 + a.y * 0.01 + a.z * 0.00 + a.w * 0.04 + b.x * 0.24 + b.y * 0.34 + b.z * 0.33;
  float g = a.x * 0.01 + a.y * 0.04 + a.z * 0.22 + a.w * 0.44 + b.x * 0.24 + b.y * 0.04 + b.z * 0.01;
  float bl = a.x * 0.46 + a.y * 0.38 + a.z * 0.14 + a.w * 0.02;
  return clamp(vec3(r, g, bl), 0.0, 1.0);
}

vec3 linearToSrgb(vec3 c) {
  vec3 cl = clamp(c, 0.0, 1.0);
  vec3 low = cl * 12.92;
  vec3 high = 1.055 * pow(max(cl, vec3(0.0031308)), vec3(1.0 / 2.4)) - 0.055;
  return mix(low, high, step(vec3(0.0031308), cl));
}

float heightAt(vec2 uv) {
  vec2 fCoord = clamp(uv, vec2(0.0), vec2(1.0)) * vec2(u_texSize) - 0.5;
  ivec2 i0 = clamp(ivec2(floor(fCoord)), ivec2(0), u_texSize - 1);
  ivec2 i1 = min(i0 + 1, u_texSize - 1);
  vec2 f = clamp(fCoord - vec2(i0), vec2(0.0), vec2(1.0));
  float a00 = texelFetch(u_stateB, i0, 0).a;
  float a10 = texelFetch(u_stateB, ivec2(i1.x, i0.y), 0).a;
  float a01 = texelFetch(u_stateB, ivec2(i0.x, i1.y), 0).a;
  float a11 = texelFetch(u_stateB, i1, 0).a;
  return mix(mix(a00, a10, f.x), mix(a01, a11, f.x), f.y);
}

void main() {
  float dCenter = distance(v_uv, vec2(0.46, 0.42));
  vec3 ceramic = mix(vec3(0.992, 0.984, 0.965), vec3(0.925, 0.898, 0.848), smoothstep(0.0, 0.9, dCenter));

  // Subtle ambient contact shadow cast onto ceramic around raised paint dollops
  float shadowSample = heightAt(v_uv + vec2(-u_texel.x * 4.5, u_texel.y * 5.5));
  float dropShadow = smoothstep(0.06, 0.65, shadowSample) * 0.085;
  vec3 litCeramic = ceramic * (1.0 - dropShadow);

  vec4 bandsLo;
  vec3 bandsHi;
  float alpha;
  samplePaint(u_stateA, u_stateB, v_uv, u_texSize, bandsLo, bandsHi, alpha);

  if (alpha <= 0.004) {
    fragColor = vec4(litCeramic, 1.0);
    return;
  }

  vec3 linearCol = bandsToLinearRgb(bandsLo, bandsHi);

  // Smooth Sobel 3x3 height normal for silky satin paint relief without faceted edges
  vec2 dx = vec2(u_texel.x * 2.2, 0.0);
  vec2 dy = vec2(0.0, u_texel.y * 2.2);
  float hUL = heightAt(v_uv - dx + dy);
  float hU  = heightAt(v_uv + dy);
  float hUR = heightAt(v_uv + dx + dy);
  float hL  = heightAt(v_uv - dx);
  float hR  = heightAt(v_uv + dx);
  float hDL = heightAt(v_uv - dx - dy);
  float hD  = heightAt(v_uv - dy);
  float hDR = heightAt(v_uv + dx - dy);

  float gx = (hUR + 2.0 * hR + hDR) - (hUL + 2.0 * hL + hDL);
  float gy = (hUL + 2.0 * hU + hUR) - (hDL + 2.0 * hD + hDR);
  vec3 normal = normalize(vec3(-gx * 0.85, -gy * 0.85, 0.65));

  vec3 lightDir = normalize(vec3(-0.4, 0.62, 0.88));
  vec3 halfVec = normalize(lightDir + vec3(0.0, 0.0, 1.0));

  float diff = clamp(dot(normal, lightDir), 0.2, 1.0);
  // Shade in linear RGB space so hue and saturation remain velvety and natural
  float lightMul = 0.88 + 0.16 * diff;
  float spec = pow(max(dot(normal, halfVec), 0.0), 42.0) * 0.11 * smoothstep(0.08, 0.55, alpha);

  vec3 shadedLinear = linearCol * lightMul + vec3(spec);
  vec3 paintSrgb = linearToSrgb(clamp(shadedLinear, 0.0, 1.0));

  float blend = smoothstep(0.004, 0.09, alpha);
  fragColor = vec4(mix(litCeramic, paintSrgb, blend), 1.0);
}`;

const READBACK_FRAG_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_stateA;
uniform sampler2D u_stateB;
uniform ivec2 u_texSize;
in vec2 v_uv;
out vec4 fragColor;
${KM_GLSL}

vec3 bandsToLinearRgb(vec4 a, vec3 b) {
  float r = a.x * 0.04 + a.y * 0.01 + a.z * 0.00 + a.w * 0.04 + b.x * 0.24 + b.y * 0.34 + b.z * 0.33;
  float g = a.x * 0.01 + a.y * 0.04 + a.z * 0.22 + a.w * 0.44 + b.x * 0.24 + b.y * 0.04 + b.z * 0.01;
  float bl = a.x * 0.46 + a.y * 0.38 + a.z * 0.14 + a.w * 0.02;
  return clamp(vec3(r, g, bl), 0.0, 1.0);
}

void main() {
  vec4 bandsLo;
  vec3 bandsHi;
  float alpha;
  samplePaint(u_stateA, u_stateB, v_uv, u_texSize, bandsLo, bandsHi, alpha);
  if (alpha <= 0.02) {
    fragColor = vec4(0.0);
    return;
  }
  fragColor = vec4(bandsToLinearRgb(bandsLo, bandsHi), alpha);
}`;

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createProgram(gl: WebGL2RenderingContext, fragSource: string): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSource);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const prog = gl.createProgram();
  if (!prog) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

function createStateTex(
  gl: WebGL2RenderingContext,
  w: number,
  h: number,
  useHalfFloat: boolean,
): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  if (useHalfFloat) {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
  } else {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  }
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

interface MrtTarget {
  texA: WebGLTexture;
  texB: WebGLTexture;
  fbo: WebGLFramebuffer;
}

function clearMrtToPaper(gl: WebGL2RenderingContext, target: MrtTarget) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  // Initialize empty cells with neutral white bands (1.0) and zero height so K/S never sees zero-black
  gl.clearBufferfv(gl.COLOR, 0, [1, 1, 1, 1]);
  gl.clearBufferfv(gl.COLOR, 1, [1, 1, 1, 0]);
}

function createMrtTarget(
  gl: WebGL2RenderingContext,
  w: number,
  h: number,
  useHalfFloat: boolean,
): MrtTarget | null {
  const texA = createStateTex(gl, w, h, useHalfFloat);
  const texB = createStateTex(gl, w, h, useHalfFloat);
  const fbo = gl.createFramebuffer();
  if (!texA || !texB || !fbo) {
    if (texA) gl.deleteTexture(texA);
    if (texB) gl.deleteTexture(texB);
    if (fbo) gl.deleteFramebuffer(fbo);
    return null;
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texA, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, texB, 0);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteTexture(texA);
    gl.deleteTexture(texB);
    gl.deleteFramebuffer(fbo);
    return null;
  }
  const target = { texA, texB, fbo };
  clearMrtToPaper(gl, target);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return target;
}

interface SingleTarget {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
}

function createSingleTarget(gl: WebGL2RenderingContext, w: number, h: number): SingleTarget | null {
  const tex = createStateTex(gl, w, h, false);
  const fbo = gl.createFramebuffer();
  if (!tex || !fbo) {
    if (tex) gl.deleteTexture(tex);
    if (fbo) gl.deleteFramebuffer(fbo);
    return null;
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteTexture(tex);
    gl.deleteFramebuffer(fbo);
    return null;
  }
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { tex, fbo };
}

function linearToSrgbByte(c: number): number {
  const cl = Math.max(0, Math.min(1, c));
  const s = cl <= 0.0031308 ? 12.92 * cl : 1.055 * Math.pow(cl, 1 / 2.4) - 0.055;
  return Math.round(Math.max(0, Math.min(1, s)) * 255);
}

export function createWebgl2PaintSimulation(canvas: HTMLCanvasElement): PaintSimulation | null {
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: true });
  } catch {
    gl = null;
  }
  if (!gl) return null;

  const simW = 512;
  const simH = 384;
  const aspect = simW / simH;
  const sampleW = 48;
  const sampleH = 36;

  const canUseFloat = Boolean(
    gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'),
  );

  const splatProg = createProgram(gl, SPLAT_FRAG_SRC);
  const smearProg = createProgram(gl, SMEAR_FRAG_SRC);
  const tossProg = createProgram(gl, TOSS_FRAG_SRC);
  const displayProg = createProgram(gl, DISPLAY_FRAG_SRC);
  const readbackProg = createProgram(gl, READBACK_FRAG_SRC);
  if (!splatProg || !smearProg || !tossProg || !displayProg || !readbackProg) {
    if (splatProg) gl.deleteProgram(splatProg);
    if (smearProg) gl.deleteProgram(smearProg);
    if (tossProg) gl.deleteProgram(tossProg);
    if (displayProg) gl.deleteProgram(displayProg);
    if (readbackProg) gl.deleteProgram(readbackProg);
    return null;
  }

  let ping = createMrtTarget(gl, simW, simH, canUseFloat);
  let pong = ping ? createMrtTarget(gl, simW, simH, canUseFloat) : null;
  if ((!ping || !pong) && canUseFloat) {
    if (ping) {
      gl.deleteTexture(ping.texA);
      gl.deleteTexture(ping.texB);
      gl.deleteFramebuffer(ping.fbo);
    }
    if (pong) {
      gl.deleteTexture(pong.texA);
      gl.deleteTexture(pong.texB);
      gl.deleteFramebuffer(pong.fbo);
    }
    ping = createMrtTarget(gl, simW, simH, false);
    pong = ping ? createMrtTarget(gl, simW, simH, false) : null;
  }

  const sampleTarget = createSingleTarget(gl, sampleW, sampleH);
  if (!ping || !pong || !sampleTarget) {
    for (const t of [ping, pong]) {
      if (t) {
        gl.deleteTexture(t.texA);
        gl.deleteTexture(t.texB);
        gl.deleteFramebuffer(t.fbo);
      }
    }
    if (sampleTarget) {
      gl.deleteTexture(sampleTarget.tex);
      gl.deleteFramebuffer(sampleTarget.fbo);
    }
    gl.deleteProgram(splatProg);
    gl.deleteProgram(smearProg);
    gl.deleteProgram(tossProg);
    gl.deleteProgram(displayProg);
    gl.deleteProgram(readbackProg);
    return null;
  }

  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  if (!vao || !vbo) {
    if (vao) gl.deleteVertexArray(vao);
    if (vbo) gl.deleteBuffer(vbo);
    for (const t of [ping, pong]) {
      gl.deleteTexture(t.texA);
      gl.deleteTexture(t.texB);
      gl.deleteFramebuffer(t.fbo);
    }
    gl.deleteTexture(sampleTarget.tex);
    gl.deleteFramebuffer(sampleTarget.fbo);
    gl.deleteProgram(splatProg);
    gl.deleteProgram(smearProg);
    gl.deleteProgram(tossProg);
    gl.deleteProgram(displayProg);
    gl.deleteProgram(readbackProg);
    return null;
  }

  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

  for (const p of [splatProg, smearProg, tossProg, displayProg, readbackProg]) {
    const loc = gl.getAttribLocation(p, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  }

  // Cache uniform locations once at init to avoid per-frame GL driver string lookups
  const splatLoc = {
    stateA: gl.getUniformLocation(splatProg, 'u_stateA'),
    stateB: gl.getUniformLocation(splatProg, 'u_stateB'),
    center: gl.getUniformLocation(splatProg, 'u_center'),
    radius: gl.getUniformLocation(splatProg, 'u_radius'),
    aspect: gl.getUniformLocation(splatProg, 'u_aspect'),
    bandsLo: gl.getUniformLocation(splatProg, 'u_bandsLo'),
    bandsHi: gl.getUniformLocation(splatProg, 'u_bandsHi'),
  };
  const smearLoc = {
    stateA: gl.getUniformLocation(smearProg, 'u_stateA'),
    stateB: gl.getUniformLocation(smearProg, 'u_stateB'),
    p0: gl.getUniformLocation(smearProg, 'u_p0'),
    p1: gl.getUniformLocation(smearProg, 'u_p1'),
    radius: gl.getUniformLocation(smearProg, 'u_radius'),
    aspect: gl.getUniformLocation(smearProg, 'u_aspect'),
    texSize: gl.getUniformLocation(smearProg, 'u_texSize'),
  };
  const tossLoc = {
    stateA: gl.getUniformLocation(tossProg, 'u_stateA'),
    stateB: gl.getUniformLocation(tossProg, 'u_stateB'),
  };
  const displayLoc = {
    stateA: gl.getUniformLocation(displayProg, 'u_stateA'),
    stateB: gl.getUniformLocation(displayProg, 'u_stateB'),
    texel: gl.getUniformLocation(displayProg, 'u_texel'),
    texSize: gl.getUniformLocation(displayProg, 'u_texSize'),
  };
  const readbackLoc = {
    stateA: gl.getUniformLocation(readbackProg, 'u_stateA'),
    stateB: gl.getUniformLocation(readbackProg, 'u_stateB'),
    texSize: gl.getUniformLocation(readbackProg, 'u_texSize'),
  };

  let readTarget = ping;
  let writeTarget = pong;
  const swap = () => {
    const t = readTarget;
    readTarget = writeTarget;
    writeTarget = t;
  };

  const pixelBuf = new Uint8Array(sampleW * sampleH * 4);

  const bindReadPair = (locA: WebGLUniformLocation | null, locB: WebGLUniformLocation | null) => {
    if (!gl) return;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, readTarget.texA);
    gl.uniform1i(locA, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, readTarget.texB);
    gl.uniform1i(locB, 1);
  };

  const splatDab = (
    nx: number,
    ny: number,
    hex: string,
    radius = 0.125,
    spectral?: SpectralBands,
  ) => {
    if (!gl) return;
    const bands = spectral ?? hexToSpectralApprox(hex);
    gl.bindFramebuffer(gl.FRAMEBUFFER, writeTarget.fbo);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.viewport(0, 0, simW, simH);
    gl.useProgram(splatProg);
    bindReadPair(splatLoc.stateA, splatLoc.stateB);
    gl.uniform2f(splatLoc.center, nx, 1 - ny);
    gl.uniform1f(splatLoc.radius, radius);
    gl.uniform1f(splatLoc.aspect, aspect);
    gl.uniform4f(splatLoc.bandsLo, bands[0], bands[1], bands[2], bands[3]);
    gl.uniform3f(splatLoc.bandsHi, bands[4], bands[5], bands[6]);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    swap();
  };

  const smearStroke = (x0: number, y0: number, x1: number, y1: number, radius = 0.145) => {
    if (!gl) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, writeTarget.fbo);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.viewport(0, 0, simW, simH);
    gl.useProgram(smearProg);
    bindReadPair(smearLoc.stateA, smearLoc.stateB);
    gl.uniform2f(smearLoc.p0, x0, 1 - y0);
    gl.uniform2f(smearLoc.p1, x1, 1 - y1);
    gl.uniform1f(smearLoc.radius, radius);
    gl.uniform1f(smearLoc.aspect, aspect);
    gl.uniform2i(smearLoc.texSize, simW, simH);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    swap();
  };

  const tossHalf = () => {
    if (!gl) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, writeTarget.fbo);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.viewport(0, 0, simW, simH);
    gl.useProgram(tossProg);
    bindReadPair(tossLoc.stateA, tossLoc.stateB);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    swap();
  };

  const clear = () => {
    if (!gl) return;
    clearMrtToPaper(gl, ping);
    clearMrtToPaper(gl, pong);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };

  const render = (targetCanvas: HTMLCanvasElement) => {
    if (!gl) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, targetCanvas.width, targetCanvas.height);
    gl.useProgram(displayProg);
    bindReadPair(displayLoc.stateA, displayLoc.stateB);
    gl.uniform2f(displayLoc.texel, 1 / simW, 1 / simH);
    gl.uniform2i(displayLoc.texSize, simW, simH);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  const sampleStats = (): PaintStats => {
    if (!gl) {
      return { hasPaint: false, coverage: 0, totalMass: 0, uniformity: 0, averageHex: null };
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, sampleTarget.fbo);
    gl.viewport(0, 0, sampleW, sampleH);
    gl.useProgram(readbackProg);
    bindReadPair(readbackLoc.stateA, readbackLoc.stateB);
    gl.uniform2i(readbackLoc.texSize, simW, simH);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.readPixels(0, 0, sampleW, sampleH, gl.RGBA, gl.UNSIGNED_BYTE, pixelBuf);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    const total = sampleW * sampleH;
    let activeCount = 0;
    let totalMass = 0;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;

    for (let i = 0; i < total; i++) {
      const idx = i * 4;
      const a = pixelBuf[idx + 3] / 255;
      if (a <= 0.06) continue;
      activeCount++;
      totalMass += a;
      sumR += (pixelBuf[idx] / 255) * a;
      sumG += (pixelBuf[idx + 1] / 255) * a;
      sumB += (pixelBuf[idx + 2] / 255) * a;
    }

    if (activeCount === 0 || totalMass <= 0.01) {
      return { hasPaint: false, coverage: 0, totalMass: 0, uniformity: 0, averageHex: null };
    }

    const avgRgb: [number, number, number] = [
      linearToSrgbByte(sumR / totalMass),
      linearToSrgbByte(sumG / totalMass),
      linearToSrgbByte(sumB / totalMass),
    ];
    const averageHex = rgbToHex(avgRgb);
    const avgLab = rgbToOklab(avgRgb);

    let weightedDelta = 0;
    for (let i = 0; i < total; i++) {
      const idx = i * 4;
      const a = pixelBuf[idx + 3] / 255;
      if (a <= 0.06) continue;
      const lab = rgbToOklab([
        linearToSrgbByte(pixelBuf[idx] / 255),
        linearToSrgbByte(pixelBuf[idx + 1] / 255),
        linearToSrgbByte(pixelBuf[idx + 2] / 255),
      ]);
      weightedDelta += oklabDeltaE(lab, avgLab) * a;
    }

    const meanDelta = weightedDelta / totalMass;
    const uniformity = Math.max(0, Math.min(100, Math.round((1 - meanDelta / 0.22) * 100)));

    return {
      hasPaint: true,
      coverage: activeCount / total,
      totalMass,
      uniformity,
      averageHex,
    };
  };

  const dispose = () => {
    if (!gl) return;
    for (const t of [ping, pong]) {
      gl.deleteTexture(t.texA);
      gl.deleteTexture(t.texB);
      gl.deleteFramebuffer(t.fbo);
    }
    gl.deleteTexture(sampleTarget.tex);
    gl.deleteFramebuffer(sampleTarget.fbo);
    gl.deleteBuffer(vbo);
    gl.deleteVertexArray(vao);
    gl.deleteProgram(splatProg);
    gl.deleteProgram(smearProg);
    gl.deleteProgram(tossProg);
    gl.deleteProgram(displayProg);
    gl.deleteProgram(readbackProg);
  };

  return {
    backend: 'webgl2',
    splatDab,
    smearStroke,
    tossHalf,
    clear,
    render,
    sampleStats,
    dispose,
  };
}
