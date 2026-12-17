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

// MRT WebGL2 shaders storing 7 spectral reflectance bands + paint thickness across 2 RGBA8 attachments:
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
}`;

const SPLAT_FRAG_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_stateA;
uniform sampler2D u_stateB;
uniform vec2 u_center;
uniform float u_radius;
uniform vec4 u_bandsLo;
uniform vec3 u_bandsHi;
in vec2 v_uv;
layout(location = 0) out vec4 outA;
layout(location = 1) out vec4 outB;
${KM_GLSL}
void main() {
  vec4 curA = texture(u_stateA, v_uv);
  vec4 curB = texture(u_stateB, v_uv);
  float dist = distance(v_uv, u_center);
  if (dist > u_radius) {
    outA = curA;
    outB = curB;
    return;
  }
  float falloff = dist >= u_radius ? 0.0 : pow(max(1e-4, 1.0 - dist / u_radius), 0.55);
  if (curB.a < 0.02) {
    outA = u_bandsLo;
    outB = vec4(u_bandsHi, clamp(0.9 * falloff + 0.15, 0.0, 1.0));
  } else {
    float blendT = min(0.9, falloff * 0.85);
    outA = kmMix4(curA, u_bandsLo, blendT);
    outB = vec4(kmMix3(curB.rgb, u_bandsHi, blendT), clamp(max(curB.a, falloff), 0.0, 1.0));
  }
}`;

const SMEAR_FRAG_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_stateA;
uniform sampler2D u_stateB;
uniform vec2 u_p0;
uniform vec2 u_p1;
uniform float u_radius;
uniform vec2 u_texel;
in vec2 v_uv;
layout(location = 0) out vec4 outA;
layout(location = 1) out vec4 outB;
${KM_GLSL}
void main() {
  vec4 curA = texture(u_stateA, v_uv);
  vec4 curB = texture(u_stateB, v_uv);
  vec2 seg = u_p1 - u_p0;
  float segLenSq = dot(seg, seg);
  if (segLenSq <= 1e-8) {
    outA = curA;
    outB = curB;
    return;
  }
  float tProj = clamp(dot(v_uv - u_p0, seg) / segLenSq, 0.0, 1.0);
  vec2 nearest = u_p0 + seg * tProj;
  float dist = distance(v_uv, nearest);
  if (dist > u_radius) {
    outA = curA;
    outB = curB;
    return;
  }

  float edgeT = clamp(dist / u_radius, 0.0, 1.0);
  float brush = edgeT < 0.5 ? 1.0 : pow(max(1e-4, 1.0 - (edgeT - 0.5) / 0.5), 0.72);
  float segLen = sqrt(segLenSq);
  vec2 dir = seg / segLen;
  float pull1 = min(u_radius * 1.65, max(0.034, segLen * 1.05));
  float pull2 = min(u_radius * 2.8, max(0.06, segLen * 1.85));
  vec2 srcUv = clamp(v_uv - dir * pull1 * brush, vec2(0.002), vec2(0.998));
  vec2 farUv = clamp(v_uv - dir * pull2 * brush, vec2(0.002), vec2(0.998));

  float srcAlpha = texture(u_stateB, srcUv).a;
  vec4 farA = texture(u_stateA, farUv);
  vec4 farB = texture(u_stateB, farUv);

  vec4 sumKsLo = vec4(0.0);
  vec3 sumKsHi = vec3(0.0);
  float sumW = 0.0;
  float maxA = max(srcAlpha, farB.a * 0.9);

  for (int oy = -2; oy <= 2; oy++) {
    for (int ox = -2; ox <= 2; ox++) {
      if (abs(ox) == 2 && abs(oy) == 2) continue;
      vec2 suv = clamp(srcUv + vec2(float(ox), float(oy)) * u_texel * 6.0, vec2(0.002), vec2(0.998));
      vec4 sb = texture(u_stateB, suv);
      if (sb.a > 0.01) {
        vec4 sa = texture(u_stateA, suv);
        float cBoost = (ox == 0 && oy == 0) ? 1.5 : (abs(ox) <= 1 && abs(oy) <= 1 ? 1.05 : 0.7);
        float w = sb.a * cBoost;
        sumKsLo += rToKs4(sa) * w;
        sumKsHi += rToKs3(sb.rgb) * w;
        sumW += w;
        maxA = max(maxA, sb.a);
      }
    }
  }

  for (int oy = -1; oy <= 1; oy++) {
    for (int ox = -1; ox <= 1; ox++) {
      vec2 luv = clamp(v_uv + vec2(float(ox), float(oy)) * u_texel * 9.0, vec2(0.002), vec2(0.998));
      vec4 sb = texture(u_stateB, luv);
      if (sb.a > 0.01) {
        vec4 sa = texture(u_stateA, luv);
        float w = sb.a * 0.85;
        sumKsLo += rToKs4(sa) * w;
        sumKsHi += rToKs3(sb.rgb) * w;
        sumW += w;
        maxA = max(maxA, sb.a);
      }
    }
  }

  if (farB.a > 0.01) {
    float fw = farB.a * 1.6;
    sumKsLo += rToKs4(farA) * fw;
    sumKsHi += rToKs3(farB.rgb) * fw;
    sumW += fw;
  }

  if (sumW <= 0.001 && curB.a <= 0.01) {
    outA = curA;
    outB = curB;
    return;
  }

  float nextA = clamp(curB.a * (1.0 - 0.25 * brush) + maxA * 0.35 * brush, 0.0, 1.0);
  if (curB.a <= 0.01 && sumW > 0.001) {
    outA = ksToR4(sumKsLo / sumW);
    outB = vec4(ksToR3(sumKsHi / sumW), max(0.08, nextA));
  } else if (sumW > 0.001) {
    vec4 avgKsLo = sumKsLo / sumW;
    vec3 avgKsHi = sumKsHi / sumW;
    float blendT = clamp(0.5 + 0.45 * brush, 0.0, 0.95);
    outA = ksToR4(mix(rToKs4(curA), avgKsLo, blendT));
    outB = vec4(ksToR3(mix(rToKs3(curB.rgb), avgKsHi, blendT)), nextA);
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
  if (a < 0.04) {
    outA = vec4(0.0);
    outB = vec4(0.0);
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
in vec2 v_uv;
out vec4 fragColor;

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

void main() {
  float dCenter = distance(v_uv, vec2(0.46, 0.42));
  vec3 ceramic = mix(vec3(0.99, 0.98, 0.96), vec3(0.91, 0.88, 0.82), smoothstep(0.0, 0.85, dCenter));

  vec4 curB = texture(u_stateB, v_uv);
  if (curB.a <= 0.02) {
    fragColor = vec4(ceramic, 1.0);
    return;
  }
  vec4 curA = texture(u_stateA, v_uv);
  vec3 linearCol = bandsToLinearRgb(curA, curB.rgb);

  float hL = texture(u_stateB, v_uv - vec2(u_texel.x * 2.0, 0.0)).a;
  float hR = texture(u_stateB, v_uv + vec2(u_texel.x * 2.0, 0.0)).a;
  float hD = texture(u_stateB, v_uv - vec2(0.0, u_texel.y * 2.0)).a;
  float hU = texture(u_stateB, v_uv + vec2(0.0, u_texel.y * 2.0)).a;

  vec3 normal = normalize(vec3((hL - hR) * 3.8, (hD - hU) * 3.8, 0.45));
  vec3 lightDir = normalize(vec3(-0.45, 0.65, 0.85));
  vec3 viewDir = vec3(0.0, 0.0, 1.0);
  vec3 halfVec = normalize(lightDir + viewDir);

  float diff = clamp(dot(normal, lightDir), 0.35, 1.15);
  float spec = pow(max(dot(normal, halfVec), 1e-4), 28.0) * 0.24 * curB.a;

  vec3 paintSrgb = linearToSrgb(linearCol) * (0.76 + 0.3 * diff) + vec3(spec);
  float blend = smoothstep(0.02, 0.14, curB.a);
  fragColor = vec4(mix(ceramic, clamp(paintSrgb, 0.0, 1.0), blend), 1.0);
}`;

const READBACK_FRAG_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_stateA;
uniform sampler2D u_stateB;
in vec2 v_uv;
out vec4 fragColor;

vec3 bandsToLinearRgb(vec4 a, vec3 b) {
  float r = a.x * 0.04 + a.y * 0.01 + a.z * 0.00 + a.w * 0.04 + b.x * 0.24 + b.y * 0.34 + b.z * 0.33;
  float g = a.x * 0.01 + a.y * 0.04 + a.z * 0.22 + a.w * 0.44 + b.x * 0.24 + b.y * 0.04 + b.z * 0.01;
  float bl = a.x * 0.46 + a.y * 0.38 + a.z * 0.14 + a.w * 0.02;
  return clamp(vec3(r, g, bl), 0.0, 1.0);
}

void main() {
  vec4 curB = texture(u_stateB, v_uv);
  if (curB.a <= 0.02) {
    fragColor = vec4(0.0);
    return;
  }
  vec4 curA = texture(u_stateA, v_uv);
  fragColor = vec4(bandsToLinearRgb(curA, curB.rgb), curB.a);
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

function createRgbaTex(gl: WebGL2RenderingContext, w: number, h: number): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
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

function createMrtTarget(gl: WebGL2RenderingContext, w: number, h: number): MrtTarget | null {
  const texA = createRgbaTex(gl, w, h);
  const texB = createRgbaTex(gl, w, h);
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
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { texA, texB, fbo };
}

interface SingleTarget {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
}

function createSingleTarget(gl: WebGL2RenderingContext, w: number, h: number): SingleTarget | null {
  const tex = createRgbaTex(gl, w, h);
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

  const simW = 320;
  const simH = 240;
  const sampleW = 48;
  const sampleH = 36;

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

  const ping = createMrtTarget(gl, simW, simH);
  const pong = createMrtTarget(gl, simW, simH);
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

  let readTarget = ping;
  let writeTarget = pong;
  const swap = () => {
    const t = readTarget;
    readTarget = writeTarget;
    writeTarget = t;
  };

  const pixelBuf = new Uint8Array(sampleW * sampleH * 4);

  const bindReadPair = (prog: WebGLProgram) => {
    if (!gl) return;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, readTarget.texA);
    gl.uniform1i(gl.getUniformLocation(prog, 'u_stateA'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, readTarget.texB);
    gl.uniform1i(gl.getUniformLocation(prog, 'u_stateB'), 1);
  };

  const splatDab = (
    nx: number,
    ny: number,
    hex: string,
    radius = 0.11,
    spectral?: SpectralBands,
  ) => {
    if (!gl) return;
    const bands = spectral ?? hexToSpectralApprox(hex);
    gl.bindFramebuffer(gl.FRAMEBUFFER, writeTarget.fbo);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.viewport(0, 0, simW, simH);
    gl.useProgram(splatProg);
    bindReadPair(splatProg);
    gl.uniform2f(gl.getUniformLocation(splatProg, 'u_center'), nx, 1 - ny);
    gl.uniform1f(gl.getUniformLocation(splatProg, 'u_radius'), radius);
    gl.uniform4f(gl.getUniformLocation(splatProg, 'u_bandsLo'), bands[0], bands[1], bands[2], bands[3]);
    gl.uniform3f(gl.getUniformLocation(splatProg, 'u_bandsHi'), bands[4], bands[5], bands[6]);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    swap();
  };

  const smearStroke = (x0: number, y0: number, x1: number, y1: number, radius = 0.1) => {
    if (!gl) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, writeTarget.fbo);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.viewport(0, 0, simW, simH);
    gl.useProgram(smearProg);
    bindReadPair(smearProg);
    gl.uniform2f(gl.getUniformLocation(smearProg, 'u_p0'), x0, 1 - y0);
    gl.uniform2f(gl.getUniformLocation(smearProg, 'u_p1'), x1, 1 - y1);
    gl.uniform1f(gl.getUniformLocation(smearProg, 'u_radius'), radius);
    gl.uniform2f(gl.getUniformLocation(smearProg, 'u_texel'), 1 / simW, 1 / simH);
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
    bindReadPair(tossProg);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    swap();
  };

  const clear = () => {
    if (!gl) return;
    for (const target of [ping, pong]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };

  const render = (targetCanvas: HTMLCanvasElement) => {
    if (!gl) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, targetCanvas.width, targetCanvas.height);
    gl.useProgram(displayProg);
    bindReadPair(displayProg);
    gl.uniform2f(gl.getUniformLocation(displayProg, 'u_texel'), 1 / simW, 1 / simH);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  const sampleStats = (): PaintStats => {
    if (!gl) {
      return { hasPaint: false, coverage: 0, totalMass: 0, uniformity: 0, averageHex: null };
    }

    // Portable single-attachment shader downsample + readback (avoids MRT blitFramebuffer quirks)
    gl.bindFramebuffer(gl.FRAMEBUFFER, sampleTarget.fbo);
    gl.viewport(0, 0, sampleW, sampleH);
    gl.useProgram(readbackProg);
    bindReadPair(readbackProg);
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
