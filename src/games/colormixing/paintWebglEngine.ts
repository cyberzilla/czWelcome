import { hexToRgb, oklabDeltaE, rgbToHex, rgbToOklab } from './colorSpace';
import type { PaintSimulation, PaintStats } from './paintSimTypes';

const VERT_SRC = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const SPLAT_FRAG_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_state;
uniform vec2 u_center;
uniform float u_radius;
uniform vec3 u_color;
in vec2 v_uv;
out vec4 outColor;

vec3 kmMix(vec3 c1, vec3 c2, float t) {
  vec3 a = clamp(c1, 0.015, 0.985);
  vec3 b = clamp(c2, 0.015, 0.985);
  vec3 ksA = (1.0 - a) * (1.0 - a) / (2.0 * a);
  vec3 ksB = (1.0 - b) * (1.0 - b) / (2.0 * b);
  vec3 ks = mix(ksA, ksB, t);
  vec3 res = clamp(1.0 + ks - sqrt(ks * ks + 2.0 * ks), 0.0, 1.0);
  float crossYB = min(a.r, b.b) + min(a.b, b.r);
  if (crossYB > 0.15) {
    res.g = min(1.0, res.g + crossYB * 0.18 * (1.0 - abs(t - 0.5)));
    res.r *= (1.0 - min(0.35, crossYB * 0.25));
  }
  return res;
}

void main() {
  vec4 cur = texture(u_state, v_uv);
  float dist = distance(v_uv, u_center);
  if (dist > u_radius) {
    outColor = cur;
    return;
  }
  float falloff = pow(1.0 - dist / u_radius, 0.55);
  if (cur.a < 0.02) {
    outColor = vec4(u_color, clamp(0.9 * falloff + 0.15, 0.0, 1.0));
  } else {
    float blendT = min(0.9, falloff * 0.85);
    outColor = vec4(kmMix(cur.rgb, u_color, blendT), clamp(max(cur.a, falloff), 0.0, 1.0));
  }
}`;

const SMEAR_FRAG_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_state;
uniform vec2 u_p0;
uniform vec2 u_p1;
uniform float u_radius;
uniform vec2 u_texel;
in vec2 v_uv;
out vec4 outColor;

vec3 kmMix(vec3 c1, vec3 c2, float t) {
  vec3 a = clamp(c1, 0.015, 0.985);
  vec3 b = clamp(c2, 0.015, 0.985);
  vec3 ksA = (1.0 - a) * (1.0 - a) / (2.0 * a);
  vec3 ksB = (1.0 - b) * (1.0 - b) / (2.0 * b);
  vec3 ks = mix(ksA, ksB, t);
  vec3 res = clamp(1.0 + ks - sqrt(ks * ks + 2.0 * ks), 0.0, 1.0);
  float crossYB = min(a.r, b.b) + min(a.b, b.r);
  if (crossYB > 0.15) {
    res.g = min(1.0, res.g + crossYB * 0.18 * (1.0 - abs(t - 0.5)));
    res.r *= (1.0 - min(0.35, crossYB * 0.25));
  }
  return res;
}

void main() {
  vec4 cur = texture(u_state, v_uv);
  vec2 seg = u_p1 - u_p0;
  float segLenSq = max(1e-6, dot(seg, seg));
  float tProj = clamp(dot(v_uv - u_p0, seg) / segLenSq, 0.0, 1.0);
  vec2 nearest = u_p0 + seg * tProj;
  float dist = distance(v_uv, nearest);
  if (dist > u_radius) {
    outColor = cur;
    return;
  }

  float edgeT = clamp(dist / u_radius, 0.0, 1.0);
  float brush = edgeT < 0.45 ? 1.0 : pow(1.0 - (edgeT - 0.45) / 0.55, 0.75);
  vec2 dir = normalize(seg);
  float segLen = sqrt(segLenSq);
  float pull1 = min(u_radius * 1.45, max(0.028, segLen * 0.95));
  float pull2 = min(u_radius * 2.5, max(0.05, segLen * 1.65));
  vec2 srcUv = clamp(v_uv - dir * pull1 * brush, vec2(0.002), vec2(0.998));
  vec2 farUv = clamp(v_uv - dir * pull2 * brush, vec2(0.002), vec2(0.998));
  vec4 src = texture(u_state, srcUv);
  vec4 farSample = texture(u_state, farUv);

  vec3 sumC = vec3(0.0);
  float sumW = 0.0;
  float maxA = max(src.a, farSample.a * 0.9);
  for (int oy = -2; oy <= 2; oy++) {
    for (int ox = -2; ox <= 2; ox++) {
      if (abs(ox) == 2 && abs(oy) == 2) continue;
      vec4 s = texture(u_state, clamp(srcUv + vec2(float(ox), float(oy)) * u_texel * 3.0, vec2(0.002), vec2(0.998)));
      if (s.a > 0.01) {
        float cBoost = (ox == 0 && oy == 0) ? 1.5 : (abs(ox) <= 1 && abs(oy) <= 1 ? 1.05 : 0.65);
        float w = s.a * cBoost;
        sumC += s.rgb * w;
        sumW += w;
        maxA = max(maxA, s.a);
      }
    }
  }

  for (int oy = -1; oy <= 1; oy++) {
    for (int ox = -1; ox <= 1; ox++) {
      vec4 s = texture(u_state, clamp(v_uv + vec2(float(ox), float(oy)) * u_texel * 5.0, vec2(0.002), vec2(0.998)));
      if (s.a > 0.01) {
        float w = s.a * 0.75;
        sumC += s.rgb * w;
        sumW += w;
        maxA = max(maxA, s.a);
      }
    }
  }

  if (farSample.a > 0.01) {
    float fw = farSample.a * 1.6;
    sumC += farSample.rgb * fw;
    sumW += fw;
  }

  if (sumW <= 0.001 && cur.a <= 0.01) {
    outColor = cur;
    return;
  }

  float nextA = clamp(cur.a * (1.0 - 0.25 * brush) + maxA * 0.35 * brush, 0.0, 1.0);
  if (cur.a <= 0.01 && sumW > 0.001) {
    outColor = vec4(sumC / sumW, max(0.08, nextA));
  } else if (sumW > 0.001) {
    vec3 avgCol = sumC / sumW;
    vec3 mixed = kmMix(cur.rgb, avgCol, clamp(0.5 + 0.45 * brush, 0.0, 0.95));
    outColor = vec4(mixed, nextA);
  } else {
    outColor = cur;
  }
}`;

const TOSS_FRAG_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_state;
in vec2 v_uv;
out vec4 outColor;
void main() {
  vec4 cur = texture(u_state, v_uv);
  float a = cur.a * 0.5;
  outColor = a < 0.04 ? vec4(0.0) : vec4(cur.rgb, a);
}`;

const DISPLAY_FRAG_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_state;
uniform vec2 u_texel;
in vec2 v_uv;
out vec4 fragColor;

vec3 linearToSrgb(vec3 c) {
  vec3 cl = clamp(c, 0.0, 1.0);
  vec3 low = cl * 12.92;
  vec3 high = 1.055 * pow(cl, vec3(1.0 / 2.4)) - 0.055;
  return mix(low, high, step(vec3(0.0031308), cl));
}

void main() {
  // Warm ceramic slab surface with faint radial shading
  float dCenter = distance(v_uv, vec2(0.46, 0.42));
  vec3 ceramic = mix(vec3(0.99, 0.98, 0.96), vec3(0.91, 0.88, 0.82), smoothstep(0.0, 0.85, dCenter));

  vec4 cur = texture(u_state, v_uv);
  if (cur.a <= 0.02) {
    fragColor = vec4(ceramic, 1.0);
    return;
  }

  // Impasto height normal from neighboring thickness
  float hL = texture(u_state, v_uv - vec2(u_texel.x * 2.0, 0.0)).a;
  float hR = texture(u_state, v_uv + vec2(u_texel.x * 2.0, 0.0)).a;
  float hD = texture(u_state, v_uv - vec2(0.0, u_texel.y * 2.0)).a;
  float hU = texture(u_state, v_uv + vec2(0.0, u_texel.y * 2.0)).a;

  vec3 normal = normalize(vec3((hL - hR) * 3.8, (hD - hU) * 3.8, 0.45));
  vec3 lightDir = normalize(vec3(-0.45, 0.65, 0.85));
  vec3 viewDir = vec3(0.0, 0.0, 1.0);
  vec3 halfVec = normalize(lightDir + viewDir);

  float diff = clamp(dot(normal, lightDir), 0.35, 1.15);
  float spec = pow(max(dot(normal, halfVec), 0.0), 28.0) * 0.24 * cur.a;

  vec3 paintSrgb = linearToSrgb(cur.rgb) * (0.76 + 0.3 * diff) + vec3(spec);
  float blend = smoothstep(0.02, 0.14, cur.a);
  fragColor = vec4(mix(ceramic, clamp(paintSrgb, 0.0, 1.0), blend), 1.0);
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
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  if (!prog) return null;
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

function createTarget(gl: WebGL2RenderingContext, w: number, h: number): { tex: WebGLTexture; fbo: WebGLFramebuffer } | null {
  const tex = gl.createTexture();
  const fbo = gl.createFramebuffer();
  if (!tex || !fbo) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { tex, fbo };
}

function srgbToLinear(c: number): number {
  const n = Math.max(0, Math.min(1, c / 255));
  return n <= 0.04045 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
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
  if (!splatProg || !smearProg || !tossProg || !displayProg) return null;

  const ping = createTarget(gl, simW, simH);
  const pong = createTarget(gl, simW, simH);
  const sampleTarget = createTarget(gl, sampleW, sampleH);
  if (!ping || !pong || !sampleTarget) return null;

  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

  for (const p of [splatProg, smearProg, tossProg, displayProg]) {
    const loc = gl.getAttribLocation(p, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  }

  let readTex = ping;
  let writeTex = pong;
  const swap = () => {
    const t = readTex;
    readTex = writeTex;
    writeTex = t;
  };

  const pixelBuffer = new Uint8Array(sampleW * sampleH * 4);

  const splatDab = (nx: number, ny: number, hex: string, radius = 0.11) => {
    if (!gl) return;
    const [r, g, b] = hexToRgb(hex);
    gl.bindFramebuffer(gl.FRAMEBUFFER, writeTex.fbo);
    gl.viewport(0, 0, simW, simH);
    gl.useProgram(splatProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, readTex.tex);
    gl.uniform1i(gl.getUniformLocation(splatProg, 'u_state'), 0);
    gl.uniform2f(gl.getUniformLocation(splatProg, 'u_center'), nx, 1 - ny);
    gl.uniform1f(gl.getUniformLocation(splatProg, 'u_radius'), radius);
    gl.uniform3f(gl.getUniformLocation(splatProg, 'u_color'), srgbToLinear(r), srgbToLinear(g), srgbToLinear(b));
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    swap();
  };

  const smearStroke = (x0: number, y0: number, x1: number, y1: number, radius = 0.1) => {
    if (!gl) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, writeTex.fbo);
    gl.viewport(0, 0, simW, simH);
    gl.useProgram(smearProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, readTex.tex);
    gl.uniform1i(gl.getUniformLocation(smearProg, 'u_state'), 0);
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
    gl.bindFramebuffer(gl.FRAMEBUFFER, writeTex.fbo);
    gl.viewport(0, 0, simW, simH);
    gl.useProgram(tossProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, readTex.tex);
    gl.uniform1i(gl.getUniformLocation(tossProg, 'u_state'), 0);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    swap();
  };

  const clear = () => {
    if (!gl) return;
    for (const target of [ping, pong]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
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
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, readTex.tex);
    gl.uniform1i(gl.getUniformLocation(displayProg, 'u_state'), 0);
    gl.uniform2f(gl.getUniformLocation(displayProg, 'u_texel'), 1 / simW, 1 / simH);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  const sampleStats = (): PaintStats => {
    if (!gl) {
      return { hasPaint: false, coverage: 0, totalMass: 0, uniformity: 0, averageHex: null };
    }
    // Downsample state onto sampleTarget via bilinear blit so readPixels stays sub-millisecond
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, readTex.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, sampleTarget.fbo);
    gl.blitFramebuffer(0, 0, simW, simH, 0, 0, sampleW, sampleH, gl.COLOR_BUFFER_BIT, gl.LINEAR);

    gl.bindFramebuffer(gl.FRAMEBUFFER, sampleTarget.fbo);
    gl.readPixels(0, 0, sampleW, sampleH, gl.RGBA, gl.UNSIGNED_BYTE, pixelBuffer);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    const total = sampleW * sampleH;
    let activeCount = 0;
    let totalMass = 0;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;

    for (let i = 0; i < total; i++) {
      const idx = i * 4;
      const a = pixelBuffer[idx + 3] / 255;
      if (a <= 0.06) continue;
      activeCount++;
      totalMass += a;
      sumR += (pixelBuffer[idx] / 255) * a;
      sumG += (pixelBuffer[idx + 1] / 255) * a;
      sumB += (pixelBuffer[idx + 2] / 255) * a;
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
      const a = pixelBuffer[idx + 3] / 255;
      if (a <= 0.06) continue;
      const lab = rgbToOklab([
        linearToSrgbByte(pixelBuffer[idx] / 255),
        linearToSrgbByte(pixelBuffer[idx + 1] / 255),
        linearToSrgbByte(pixelBuffer[idx + 2] / 255),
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
    gl.deleteTexture(ping.tex);
    gl.deleteFramebuffer(ping.fbo);
    gl.deleteTexture(pong.tex);
    gl.deleteFramebuffer(pong.fbo);
    gl.deleteTexture(sampleTarget.tex);
    gl.deleteFramebuffer(sampleTarget.fbo);
    gl.deleteBuffer(vbo);
    gl.deleteVertexArray(vao);
    gl.deleteProgram(splatProg);
    gl.deleteProgram(smearProg);
    gl.deleteProgram(tossProg);
    gl.deleteProgram(displayProg);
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
