import type { CursorPetCoat } from '../../core/types';
import type { EffectRenderContext, Rgb } from './cursorSimulators';

const CAT_ELEV_RAD = (22 * Math.PI) / 180;
const CAT_SIN_EL = Math.sin(CAT_ELEV_RAD);
const CAT_COS_EL = Math.cos(CAT_ELEV_RAD);
const TAU = Math.PI * 2;

const RIG_SKULL: readonly [number, number, number] = [26, 20, 21.5];
const RIG_HEAD_PULL = 0.85;
const RIG_THIGH = 11.5;
const RIG_SHIN = 11.0;
const RIG_UPPER = 10.5;
const RIG_FORE = 10.5;
const RIG_TAIL_N = 12;
const RIG_TAIL_LEN = 52;
const RIG_TAIL_R0 = 4.5;
const RIG_TAIL_R1 = 1.7;
const RIG_OUTLINE = 1.85;
const RIG_EYE_AZ = 0.485;
const RIG_EYE_EL = 0.12;
const RIG_EYE_R = 5.6;
const RIG_EYE_W = 1.5;

const EAR_TIP_X = 15.5;
const EAR_TIP_Y = 41;
const EAR_TIP_Z = -2.5;
const EAR_H = 25;
const EAR_MELT = 2.0;

const CIRCLE_N = 48;
const CIRCLE_COS = new Float64Array(CIRCLE_N);
const CIRCLE_SIN = new Float64Array(CIRCLE_N);
for (let i = 0; i < CIRCLE_N; i++) {
  const a = (i / CIRCLE_N) * TAU;
  CIRCLE_COS[i] = Math.cos(a);
  CIRCLE_SIN[i] = Math.sin(a);
}

const MAX_BLOBS = 160;
const PART_BODY = 0;
const PART_LEG_START = 1;
const PART_TAIL = 5;
const PART_SKULL = 6;
const PART_EAR_L = 7;
const PART_EAR_R = 8;

const GRID_MAX_VAL = 30;
const GRID_PAD = 7;
const MAX_CELLS = 16384;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface CatRigPose {
  root: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    roll: number;
    pivotY: number;
    squash: number;
  };
  pelvis: { x: number; y: number; z: number; roll: number };
  chest: { x: number; y: number; z: number; roll: number };
  head: { x: number; y: number; z: number; yaw: number; pitch: number; roll: number };
  earL: { pitch: number; splay: number };
  earR: { pitch: number; splay: number };
  legFL: { x: number; y: number; z: number; curl: number };
  legFR: { x: number; y: number; z: number; curl: number };
  legBL: { x: number; y: number; z: number; curl: number };
  legBR: { x: number; y: number; z: number; curl: number };
  tail: {
    lift: number;
    side: number;
    curlUp: number;
    curlSide: number;
    wave: number;
    phase: number;
    ground: number;
  };
  eyes: {
    open: number;
    lookX: number;
    lookY: number;
    happy: number;
    dizzy: number;
    phase: number;
  };
  mouth: { open: number };
  shadow: { alpha: number; scale: number };
}

export interface CatPalette {
  fur: string;
  furRgb: Rgb;
  rim: string;
  rimLight: string | null;
  eye: string;
  pupil: string | null;
  stripe: string | null;
  earInner: string | null;
  nose: string | null;
  mouth: string;
}

export interface ResolvedCatRigData {
  pelvis: Vec3;
  chest: Vec3;
  mid: Vec3;
  neckCtl: Vec3;
  head: Vec3;
  headAxes: { x: Vec3; y: Vec3; z: Vec3 };
  earL: { base: Vec3; tip: Vec3 };
  earR: { base: Vec3; tip: Vec3 };
  tail: Vec3[];
  tailRadii: number[];
  legs: Array<{
    key: 'legFL' | 'legFR' | 'legBL' | 'legBR';
    isFront: boolean;
    side: 1 | -1;
    hip: Vec3;
    knee: Vec3;
    paw: Vec3;
    foot: Vec3;
    dir: Vec3;
  }>;
  upFactor: number;
  spineLen: number;
  backDir: Vec3;
  xfDir: (v: Vec3) => Vec3;
  xfVec: (v: Vec3) => Vec3;
  headPoint: (x: number, y: number, z: number) => Vec3;
}

export interface CatRenderExtras {
  swatSide: 1 | -1;
  isDoubleSwat: boolean;
  swatImpactAlpha: number;
  swatImpactProgress: number;
  shakeArcAlpha: number;
  meowMix: number;
  dizzyStarAlpha: number;
  dizzyStarPhase: number;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function v3(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}

function add3(a: Vec3, b: Vec3, scale = 1): Vec3 {
  return { x: a.x + b.x * scale, y: a.y + b.y * scale, z: a.z + b.z * scale };
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function len3(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

function norm3(v: Vec3, fallback: Vec3): Vec3 {
  const d = len3(v);
  return d > 1e-6 ? { x: v.x / d, y: v.y / d, z: v.z / d } : fallback;
}

function lerp3(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: mix(a.x, b.x, t),
    y: mix(a.y, b.y, t),
    z: mix(a.z, b.z, t),
  };
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function sampleQuad3(a: Vec3, b: Vec3, c: Vec3, t: number): Vec3 {
  const k = 1 - t;
  return {
    x: a.x * k * k + b.x * 2 * k * t + c.x * t * t,
    y: a.y * k * k + b.y * 2 * k * t + c.y * t * t,
    z: a.z * k * k + b.z * 2 * k * t + c.z * t * t,
  };
}

function rotateAxisAngle(v: Vec3, axis: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const d = dot3(v, axis) * (1 - c);
  const cr = cross3(axis, v);
  return {
    x: v.x * c + cr.x * s + axis.x * d,
    y: v.y * c + cr.y * s + axis.y * d,
    z: v.z * c + cr.z * s + axis.z * d,
  };
}

export function projectIsoPoint(p: Vec3): { x: number; y: number; depth: number } {
  return {
    x: p.x,
    y: p.z * CAT_SIN_EL - p.y * CAT_COS_EL,
    depth: p.z * CAT_COS_EL + p.y * CAT_SIN_EL,
  };
}

function mixRgbLocal(a: Rgb, b: Rgb, t: number): Rgb {
  return [
    Math.round(mix(a[0], b[0], t)),
    Math.round(mix(a[1], b[1], t)),
    Math.round(mix(a[2], b[2], t)),
  ];
}

function rgbaLocal(rgb: Rgb, alpha: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha.toFixed(3)})`;
}

export function resolveFluidCatPalette(coat: CursorPetCoat, rc: EffectRenderContext): CatPalette {
  if (coat === 'tuxedo') {
    return {
      fur: '#14151a',
      furRgb: [20, 21, 26],
      rim: '#434753',
      rimLight: '#c4cad4',
      eye: '#b6cb69',
      pupil: '#111216',
      stripe: null,
      earInner: null,
      nose: '#f2979d',
      mouth: '#a8414e',
    };
  }
  if (coat === 'calico') {
    return {
      fur: '#faf8f4',
      furRgb: [250, 248, 244],
      rim: '#594538',
      rimLight: '#d0c8be',
      eye: '#f09a16',
      pupil: '#18100a',
      stripe: null,
      earInner: '#dfb2a0',
      nose: '#ec8c91',
      mouth: '#9e3a46',
    };
  }
  if (coat === 'orange') {
    return {
      fur: '#ee8e35',
      furRgb: [238, 142, 53],
      rim: '#b4520f',
      rimLight: null,
      eye: '#fff3d6',
      pupil: '#1d0d04',
      stripe: '#c55f14',
      earInner: '#f7b89c',
      nose: null,
      mouth: '#6b1420',
    };
  }
  if (coat === 'accent') {
    const furRgb = mixRgbLocal(rc.rgb, [15, 19, 30], 0.16);
    const rimRgb = mixRgbLocal(furRgb, [10, 12, 20], 0.48);
    const stripeRgb = mixRgbLocal(furRgb, [8, 10, 18], 0.56);
    return {
      fur: rgbaLocal(furRgb, 1),
      furRgb,
      rim: rgbaLocal(rimRgb, 0.7),
      rimLight: null,
      eye: rgbaLocal(rc.hiRgb, 1),
      pupil: null,
      stripe: rgbaLocal(stripeRgb, 0.8),
      earInner: null,
      nose: null,
      mouth: '#7f1d1d',
    };
  }
  return {
    fur: '#050505',
    furRgb: [5, 5, 5],
    rim: '#414141',
    rimLight: null,
    eye: '#eab73c',
    pupil: null,
    stripe: null,
    earInner: null,
    nose: null,
    mouth: '#a32a38',
  };
}

function createRootTransform(root: CatRigPose['root']) {
  const sq = clamp(root.squash, 0.4, 2);
  const invSq = 1 / Math.sqrt(sq);
  const piv = root.pivotY || 0;
  const cy = Math.cos(root.yaw);
  const sy = Math.sin(root.yaw);
  const cp = Math.cos(root.pitch);
  const sp = Math.sin(root.pitch);
  const cr = Math.cos(root.roll);
  const sr = Math.sin(root.roll);

  const rotate = (lx: number, ly: number, lz: number): Vec3 => {
    const rx = lx * cr - ly * sr;
    const ry = lx * sr + ly * cr;
    const py = ry * cp - lz * sp;
    const pz = ry * sp + lz * cp;
    return {
      x: rx * cy + pz * sy,
      y: py,
      z: -rx * sy + pz * cy,
    };
  };

  const tf = {
    lift: 0,
    dir: (v: Vec3) => rotate(v.x, v.y, v.z),
    vec: (v: Vec3) => rotate(v.x * invSq, v.y * sq, v.z * invSq),
    pt: (v: Vec3): Vec3 => {
      const r = rotate(v.x * invSq, v.y * sq - piv, v.z * invSq);
      return {
        x: r.x + root.x,
        y: r.y + piv + root.y + tf.lift,
        z: r.z + root.z,
      };
    },
  };
  return tf;
}

function solveTwoBoneIK(
  hip: Vec3,
  target: Vec3,
  l1: number,
  l2: number,
  poleHint: Vec3,
): { knee: Vec3; paw: Vec3 } {
  let delta = sub3(target, hip);
  let dist = len3(delta);
  const maxReach = (l1 + l2) * 0.985;
  let paw = target;
  if (dist > maxReach) {
    const ratio = Math.min(dist / maxReach, 1.7);
    l1 *= ratio;
    l2 *= ratio;
    if (dist > maxReach * 1.7) {
      paw = add3(hip, delta, (maxReach * 1.7) / dist);
      delta = sub3(paw, hip);
      dist = len3(delta);
    }
  }
  const dir = norm3(delta, v3(0, -1, 0));
  const effDist = Math.max(dist, Math.abs(l1 - l2) + 0.5);
  let bendAxis = add3(poleHint, dir, -dot3(poleHint, dir));
  if (len3(bendAxis) < 0.05) {
    bendAxis = add3(v3(0, 1, 0), dir, -dir.y);
  }
  bendAxis = norm3(bendAxis, v3(0, 1, 0));
  const cosLaw = clamp((l1 * l1 - l2 * l2 + effDist * effDist) / (2 * effDist), -l1, l1);
  const bendH = Math.sqrt(Math.max(0, l1 * l1 - cosLaw * cosLaw));
  return {
    knee: add3(add3(hip, dir, cosLaw), bendAxis, bendH),
    paw,
  };
}

function computeEarSlice(side: 1 | -1, ear: { pitch: number; splay: number }, yOff: number) {
  const f = clamp(yOff / 34, 0, 1);
  const sweepOut = 1 - Math.pow(1 - f, 1.9);
  const sweepIn = 1 - Math.pow(1 - f, 1.6);
  const sweepTh = 1 - Math.pow(1 - f, 1.5);
  const o = 1 + 10.4 * Math.pow(sweepOut, 0.86);
  const inn = 1 + 12.5 * Math.pow(sweepIn, 0.86);
  const th = 1 + 9.5 * Math.pow(sweepTh, 0.86);

  const damp = smoothstep(-34, -10, -yOff);
  const rawX = EAR_TIP_X + (o - inn) * 0.5;
  const rawY = EAR_TIP_Y - yOff;
  const rawZ = EAR_TIP_Z + 0.06 * yOff;
  const px = 15;
  const py = 13;
  const pz = -2;
  const a = -(ear.pitch || 0) * damp;
  const b = -(ear.splay || 0) * damp;

  let dx = rawX - px;
  let dy = rawY - py;
  let dz = rawZ - pz;
  const y1 = dy * Math.cos(a) - dz * Math.sin(a);
  dz = dy * Math.sin(a) + dz * Math.cos(a);
  dy = y1;
  const x1 = dx * Math.cos(b) - dy * Math.sin(b);
  dy = dx * Math.sin(b) + dy * Math.cos(b);
  dx = x1;

  return {
    x: side * (px + dx),
    y: py + dy,
    z: pz + dz,
    hw: (o + inn) * 0.5,
    th,
    a,
    b: side * b,
  };
}

function solveCatRig(pose: CatRigPose): ResolvedCatRigData {
  const xf = createRootTransform(pose.root);
  const pel = v3(pose.pelvis.x, pose.pelvis.y, pose.pelvis.z);
  const ch = v3(pose.chest.x, pose.chest.y, pose.chest.z);
  const spineDelta = sub3(ch, pel);
  const spineDir = norm3(spineDelta, v3(0, 0, 1));
  const spineLen = len3(spineDelta);
  const upFactor = smoothstep(0.05, 0.85, spineDir.y);

  const fwdFlat = norm3(v3(spineDelta.x, 0, Math.max(spineDelta.z, -6) + 9 + 6 * upFactor), v3(0, 0, 1));
  const sideFlat = v3(fwdFlat.z, 0, -fwdFlat.x);

  const makeSocket = (base: Vec3, side: 1 | -1, sx: number, sy: number, sz: number, roll: number): Vec3 => {
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    const lx = side * sx;
    const ly = -sy;
    const fx = lx * cr - ly * sr;
    const fy = lx * sr + ly * cr;
    return add3(add3(v3(base.x, base.y + fy, base.z), sideFlat, fx), fwdFlat, sz);
  };

  let backDir = v3(-fwdFlat.x * upFactor, 1 - upFactor, -fwdFlat.z * upFactor);
  backDir = norm3(add3(backDir, spineDir, -dot3(backDir, spineDir)), v3(0, 1, 0));
  const midLift = clamp(1.5 + (28 - spineLen) * 0.35, -2, 7);
  const midLocal = add3(lerp3(pel, ch, 0.5), backDir, midLift);

  const lowPt = Math.min(xf.pt(pel).y - pose.root.y, xf.pt(ch).y - pose.root.y);
  xf.lift = Math.max(0, 8 - lowPt);

  // Head axes & pulled neck pivot
  const h = pose.head;
  const hyC = Math.cos(h.yaw);
  const hyS = Math.sin(h.yaw);
  const hpC = Math.cos(h.pitch);
  const hpS = Math.sin(h.pitch);
  const hrC = Math.cos(h.roll);
  const hrS = Math.sin(h.roll);
  const headRot = (vx: number, vy: number, vz: number): Vec3 => {
    const rx = vx * hrC - vy * hrS;
    const ry = vx * hrS + vy * hrC;
    const py = ry * hpC - vz * hpS;
    const pz = ry * hpS + vz * hpC;
    return {
      x: rx * hyC + pz * hyS,
      y: py,
      z: -rx * hyS + pz * hyC,
    };
  };

  const headAxX = xf.vec(headRot(0.8, 0, 0));
  const headAxY = xf.vec(headRot(0, 0.8, 0));
  const headAxZ = xf.vec(headRot(0, 0, 0.8));
  const headPos = xf.pt(lerp3(ch, v3(h.x, h.y, h.z), RIG_HEAD_PULL));
  const skullBottomY = Math.hypot(
    headAxX.y * RIG_SKULL[0],
    headAxY.y * RIG_SKULL[1],
    headAxZ.y * RIG_SKULL[2],
  );
  headPos.y += Math.max(0, skullBottomY - (headPos.y - pose.root.y));

  const headPoint = (lx: number, ly: number, lz: number): Vec3 => ({
    x: headPos.x + headAxX.x * lx + headAxY.x * ly + headAxZ.x * lz,
    y: headPos.y + headAxX.y * lx + headAxY.y * ly + headAxZ.y * lz,
    z: headPos.z + headAxX.z * lx + headAxY.z * ly + headAxZ.z * lz,
  });

  const legs: ResolvedCatRigData['legs'] = [];
  const solveLeg = (
    key: 'legFL' | 'legFR' | 'legBL' | 'legBR',
    side: 1 | -1,
    isFront: boolean,
    target: { x: number; y: number; z: number; curl: number },
  ) => {
    const hipLocal = isFront
      ? makeSocket(ch, side, 8.6, 5 + upFactor, 1 + 9.5 * upFactor, pose.chest.roll || 0)
      : makeSocket(pel, side, 9.2 + 2 * upFactor, 5 - 4 * upFactor, 2.5 * upFactor, pose.pelvis.roll || 0);
    const liftFactor = smoothstep(4, 16, target.y);
    const curl = clamp(target.curl || 0, 0, 1);
    const fwdDefault = norm3(add3(v3(0.1 * side, 0, 1), fwdFlat, 0.6), fwdFlat);
    const ankleTarget = v3(target.x, target.y + 4.6, target.z);
    const limbDir = norm3(sub3(ankleTarget, hipLocal), v3(0, -1, 0));
    const kneeCross = cross3(limbDir, sideFlat);
    const bendSign = isFront ? -1 : 1;
    const pole = add3(
      add3(
        v3(kneeCross.x * bendSign, kneeCross.y * bendSign, kneeCross.z * bendSign),
        isFront ? v3(0, 1, 0) : fwdFlat,
        0.7 * bendSign * dot3(limbDir, sideFlat) ** 2,
      ),
      sideFlat,
      0.28 * side,
    );
    const solved = isFront
      ? solveTwoBoneIK(hipLocal, ankleTarget, RIG_UPPER, RIG_FORE, pole)
      : solveTwoBoneIK(hipLocal, ankleTarget, RIG_THIGH, RIG_SHIN, pole);
    const shinForward = norm3(
      add3(norm3(sub3(solved.paw, solved.knee), v3(0, -1, 0)), fwdFlat, isFront ? 0.9 : 0),
      fwdDefault,
    );
    let footDir = norm3(lerp3(fwdDefault, shinForward, liftFactor * 0.85), fwdDefault);
    footDir = norm3(lerp3(footDir, v3(0, -1, -0.25), curl * 0.8), fwdDefault);
    const footPos = add3(solved.paw, footDir, 1.8);
    footPos.y -= 0.2;
    legs.push({
      key,
      isFront,
      side,
      hip: xf.pt(hipLocal),
      knee: xf.pt(solved.knee),
      paw: xf.pt(solved.paw),
      foot: xf.pt(footPos),
      dir: footDir,
    });
  };
  solveLeg('legFL', 1, true, pose.legFL);
  solveLeg('legFR', -1, true, pose.legFR);
  solveLeg('legBL', 1, false, pose.legBL);
  solveLeg('legBR', -1, false, pose.legBR);

  // Articulated kinetic 12-segment tail chain
  const tailPose = pose.tail;
  const segLen = RIG_TAIL_LEN / RIG_TAIL_N;
  const upAxis = v3(0, 1, 0);
  let tDir = v3(
    -fwdFlat.x * Math.cos(tailPose.lift),
    Math.sin(tailPose.lift),
    -fwdFlat.z * Math.cos(tailPose.lift),
  );
  let tNorm = v3(
    fwdFlat.x * Math.sin(tailPose.lift),
    Math.cos(tailPose.lift),
    fwdFlat.z * Math.sin(tailPose.lift),
  );
  tDir = xf.dir(rotateAxisAngle(tDir, upAxis, -tailPose.side));
  tNorm = xf.dir(rotateAxisAngle(tNorm, upAxis, -tailPose.side));
  const tailRootLocal = add3(
    add3(add3(pel, spineDir, -9 - upFactor), fwdFlat, -3 - 7 * upFactor),
    backDir,
    3 * (1 - upFactor),
  );
  const tailPts: Vec3[] = [xf.pt(tailRootLocal)];
  const tailRadii: number[] = [];
  const evalTailR = (idx: number) => mix(RIG_TAIL_R0, RIG_TAIL_R1, Math.pow(idx / RIG_TAIL_N, 0.9));
  const groundClamp = clamp(tailPose.ground, 0, 1);
  if (groundClamp > 0) {
    tailPts[0].y = Math.max(tailPts[0].y, mix(tailPts[0].y, pose.root.y + evalTailR(0), groundClamp));
  }
  tailRadii.push(evalTailR(0));

  let prevWave = 0;
  let lastHoriz = { x: 0, z: 1 };
  {
    const dirHoriz = xf.dir(rotateAxisAngle(v3(-fwdFlat.x, 0, -fwdFlat.z), upAxis, -tailPose.side));
    const dh = Math.hypot(dirHoriz.x, dirHoriz.z);
    if (dh > 0.05) lastHoriz = { x: dirHoriz.x / dh, z: dirHoriz.z / dh };
  }

  for (let i = 1; i <= RIG_TAIL_N; i++) {
    const binorm = cross3(tNorm, tDir);
    const u = i / RIG_TAIL_N;
    const wave = (tailPose.wave || 0) * Math.sin((tailPose.phase || 0) - 3.6 * u) * (0.15 + 0.85 * u);
    const sideBend = (tailPose.curlSide || 0) / RIG_TAIL_N + (wave - prevWave);
    const pitchBend = (tailPose.curlUp || 0) / RIG_TAIL_N;
    prevWave = wave;

    const turned = norm3(add3(tDir, binorm, -Math.tan(clamp(sideBend, -1.2, 1.2))), tDir);
    const nextDir = norm3(add3(turned, tNorm, Math.sin(pitchBend) / Math.max(0.25, Math.cos(pitchBend))), tDir);
    tNorm = norm3(add3(tNorm, turned, -Math.sin(pitchBend) / Math.max(0.2, Math.cos(pitchBend))), tNorm);
    tDir = nextDir;
    tNorm = norm3(add3(tNorm, tDir, -dot3(tNorm, tDir)), tNorm);

    const prevPt = tailPts[i - 1];
    let nextPt = add3(prevPt, tDir, segLen);
    const floorR = pose.root.y + evalTailR(i);
    if (groundClamp > 0 && nextPt.y < floorR) {
      const rawPt = nextPt;
      const rawNorm = tNorm;
      const liftRatio = Math.min(1, (floorR - nextPt.y) / segLen);
      const clampedY = mix(nextPt.y, floorR, groundClamp);
      const dy = clamp(clampedY - prevPt.y, -segLen, segLen);
      const horizLen = Math.sqrt(Math.max(0.05, segLen * segLen - dy * dy));
      const bias = Math.max(0, 0.45 - (tDir.x * lastHoriz.x + tDir.z * lastHoriz.z));
      let hx = tDir.x + lastHoriz.x * bias;
      let hz = tDir.z + lastHoriz.z * bias;
      const hl = Math.hypot(hx, hz) || 1;
      hx /= hl;
      hz /= hl;
      nextPt = v3(prevPt.x + hx * horizLen, clampedY, prevPt.z + hz * horizLen);
      tDir = norm3(sub3(nextPt, prevPt), tDir);
      tNorm = norm3(add3(add3(tNorm, upAxis, 3 * liftRatio * groundClamp), tDir, -dot3(tNorm, tDir)), upAxis);
      if (groundClamp < 1) {
        nextPt = lerp3(rawPt, nextPt, groundClamp);
        tDir = norm3(sub3(nextPt, prevPt), tDir);
        tNorm = norm3(add3(lerp3(rawNorm, tNorm, groundClamp), tDir, -dot3(tNorm, tDir)), rawNorm);
      }
    }
    const hLen = Math.hypot(tDir.x, tDir.z);
    if (hLen > 0.05) {
      const mx = lastHoriz.x * (1 - hLen) + tDir.x;
      const mz = lastHoriz.z * (1 - hLen) + tDir.z;
      const ml = Math.hypot(mx, mz) || 1;
      lastHoriz = { x: mx / ml, z: mz / ml };
    }
    tailPts.push(nextPt);
    tailRadii.push(evalTailR(i));
  }

  const earLBase = computeEarSlice(1, pose.earL, EAR_H);
  const earLTip = computeEarSlice(1, pose.earL, 0);
  const earRBase = computeEarSlice(-1, pose.earR, EAR_H);
  const earRTip = computeEarSlice(-1, pose.earR, 0);
  const neckCtlLocal = add3(ch, spineDir, 6);

  return {
    pelvis: xf.pt(pel),
    chest: xf.pt(ch),
    mid: xf.pt(midLocal),
    neckCtl: xf.pt(neckCtlLocal),
    head: headPos,
    headAxes: { x: headAxX, y: headAxY, z: headAxZ },
    earL: {
      base: headPoint(earLBase.x, earLBase.y, earLBase.z),
      tip: headPoint(earLTip.x, earLTip.y, earLTip.z),
    },
    earR: {
      base: headPoint(earRBase.x, earRBase.y, earRBase.z),
      tip: headPoint(earRTip.x, earRTip.y, earRTip.z),
    },
    tail: tailPts,
    tailRadii,
    legs,
    upFactor,
    spineLen,
    backDir: xf.dir(backDir),
    xfDir: xf.dir,
    xfVec: xf.vec,
    headPoint,
  };
}

interface BlobRange {
  part: number;
  start: number;
  end: number;
  rimKind: number;
}

export class CatSdfWorkspace {
  private blobCount = 0;
  private ranges: BlobRange[] = [];

  private partId = new Uint8Array(MAX_BLOBS);
  private bx = new Float64Array(MAX_BLOBS);
  private by = new Float64Array(MAX_BLOBS);
  private bDepth = new Float64Array(MAX_BLOBS);
  private worldY = new Float64Array(MAX_BLOBS);

  private m00 = new Float64Array(MAX_BLOBS);
  private m01 = new Float64Array(MAX_BLOBS);
  private m11 = new Float64Array(MAX_BLOBS);
  private m02 = new Float64Array(MAX_BLOBS);
  private m12 = new Float64Array(MAX_BLOBS);

  private inv00 = new Float64Array(MAX_BLOBS);
  private inv01 = new Float64Array(MAX_BLOBS);
  private inv11 = new Float64Array(MAX_BLOBS);
  private dzX = new Float64Array(MAX_BLOBS);
  private dzY = new Float64Array(MAX_BLOBS);
  private dzConst = new Float64Array(MAX_BLOBS);
  private boundR2 = new Float64Array(MAX_BLOBS);
  private avgR = new Float64Array(MAX_BLOBS);

  private shX = new Float64Array(MAX_BLOBS);
  private shZ = new Float64Array(MAX_BLOBS);
  private sh00 = new Float64Array(MAX_BLOBS);
  private sh01 = new Float64Array(MAX_BLOBS);
  private sh11 = new Float64Array(MAX_BLOBS);
  private shBound = new Float64Array(MAX_BLOBS);

  private hullX = new Float64Array(MAX_BLOBS * CIRCLE_N);
  private hullY = new Float64Array(MAX_BLOBS * CIRCLE_N);
  private hullSup = new Float64Array(MAX_BLOBS * CIRCLE_N);
  private shSup = new Float64Array(MAX_BLOBS * CIRCLE_N);
  private edgeSup = new Float64Array(CIRCLE_N);

  private gridW = 0;
  private gridH = 0;
  private gridX0 = 0;
  private gridY0 = 0;
  private gridStep = 1.8;

  private partGrids = Array.from({ length: 9 }, () => new Float32Array(MAX_CELLS));
  private mergedGrid = new Float32Array(MAX_CELLS);
  private blurOrig = new Float32Array(MAX_CELLS);
  private blurTmp = new Float32Array(MAX_CELLS);
  private patchGridA = new Float32Array(MAX_CELLS);
  private patchGridB = new Float32Array(MAX_CELLS);
  private edgeTable = new Int32Array(MAX_CELLS * 2);
  private rimWeights = new Float32Array(1024);
  private rimScratch = new Float32Array(1024);
  private rimNx = new Float32Array(1024);
  private rimNy = new Float32Array(1024);

  private chestBlobIdx = 0;

  private pushCovBlob(
    part: number,
    p: Vec3,
    c00: number,
    c01: number,
    c02: number,
    c11: number,
    c12: number,
    c22: number,
    floorY: number | null,
  ): number {
    if (this.blobCount >= MAX_BLOBS) return this.blobCount - 1;
    const idx = this.blobCount++;
    if (floorY !== null) {
      const rY = Math.sqrt(Math.max(1e-4, c11));
      const hAbove = p.y - floorY;
      if (hAbove < rY) {
        const s = Math.max(0.3, hAbove / rY);
        const inv = Math.pow(s, -0.22);
        c01 *= s * inv;
        c12 *= s * inv;
        c11 *= s * s;
        c00 *= inv * inv;
        c02 *= inv * inv;
        c22 *= inv * inv;
      }
    }

    this.partId[idx] = part;
    this.worldY[idx] = p.y;
    this.bx[idx] = p.x;
    this.by[idx] = p.z * CAT_SIN_EL - p.y * CAT_COS_EL;
    this.bDepth[idx] = p.z * CAT_COS_EL + p.y * CAT_SIN_EL;

    const a00 = c00;
    const a01 = c02 * CAT_SIN_EL - c01 * CAT_COS_EL;
    const a11 = c22 * CAT_SIN_EL * CAT_SIN_EL - 2 * c12 * CAT_SIN_EL * CAT_COS_EL + c11 * CAT_COS_EL * CAT_COS_EL;
    const a02 = c02 * CAT_COS_EL + c01 * CAT_SIN_EL;
    const a12 = c22 * CAT_SIN_EL * CAT_COS_EL + c12 * (CAT_COS_EL * CAT_COS_EL - CAT_SIN_EL * CAT_SIN_EL) - c11 * CAT_SIN_EL * CAT_COS_EL;
    const a22 = c22 * CAT_COS_EL * CAT_COS_EL + 2 * c12 * CAT_SIN_EL * CAT_COS_EL + c11 * CAT_SIN_EL * CAT_SIN_EL;

    this.m00[idx] = a00;
    this.m01[idx] = a01;
    this.m11[idx] = a11;
    this.m02[idx] = a02;
    this.m12[idx] = a12;

    const det = Math.max(a00 * a11 - a01 * a01, 1e-4);
    this.inv00[idx] = a11 / det;
    this.inv01[idx] = -a01 / det;
    this.inv11[idx] = a00 / det;
    this.dzX[idx] = this.inv00[idx] * a02 + this.inv01[idx] * a12;
    this.dzY[idx] = this.inv01[idx] * a02 + this.inv11[idx] * a12;
    this.dzConst[idx] = Math.max(0, a22 - (this.dzX[idx] * a02 + this.dzY[idx] * a12));
    this.boundR2[idx] = a00 + a11 + 4.0;
    this.avgR[idx] = Math.sqrt((a00 + a11) * 0.5);

    const shDecay = Math.exp(-Math.max(0, p.y) / 34);
    const sx = 0.34 * shDecay;
    const sz = 0.13 * shDecay;
    const sd = 34 * (1 - shDecay);
    this.shX[idx] = p.x + 0.34 * sd;
    this.shZ[idx] = p.z + 0.13 * sd;
    this.sh00[idx] = c00 + 2 * sx * c01 + sx * sx * c11;
    this.sh01[idx] = c02 + sx * c12 + sz * c01 + sx * sz * c11;
    this.sh11[idx] = c22 + 2 * sz * c12 + sz * sz * c11;
    const shm = (this.sh00[idx] + this.sh11[idx]) * 0.5;
    const shd = Math.hypot((this.sh00[idx] - this.sh11[idx]) * 0.5, this.sh01[idx]);
    this.shBound[idx] = Math.sqrt(Math.max(0, part >= PART_EAR_L ? shm + shd : shm - shd));
    return idx;
  }

  private buildBlobs(rig: ResolvedCatRigData, pose: CatRigPose) {
    this.blobCount = 0;
    this.ranges.length = 0;

    const axX = rig.xfVec(v3(1, 0, 0));
    const axY = rig.xfVec(v3(0, 1, 0));
    const axZ = rig.xfVec(v3(0, 0, 1));
    const covMetric = (c0: keyof Vec3, c1: keyof Vec3) =>
      axX[c0] * axX[c1] + axY[c0] * axY[c1] + axZ[c0] * axZ[c1];
    const mm = [
      covMetric('x', 'x'),
      covMetric('x', 'y'),
      covMetric('x', 'z'),
      covMetric('y', 'y'),
      covMetric('y', 'z'),
      covMetric('z', 'z'),
    ];
    const floorY = pose.root.y;
    const pushSphere = (part: number, center: Vec3, radius: number, groundY: number | null = floorY) => {
      const r2 = radius * radius;
      return this.pushCovBlob(part, center, mm[0] * r2, mm[1] * r2, mm[2] * r2, mm[3] * r2, mm[4] * r2, mm[5] * r2, groundY);
    };
    const pushOriented = (
      part: number,
      center: Vec3,
      u0: Vec3,
      u1: Vec3,
      u2: Vec3,
      r0: number,
      r1: number,
      r2: number,
      groundY: number | null = null,
    ) => {
      const a0 = r0 * r0;
      const a1 = r1 * r1;
      const a2 = r2 * r2;
      return this.pushCovBlob(
        part,
        center,
        u0.x * u0.x * a0 + u1.x * u1.x * a1 + u2.x * u2.x * a2,
        u0.x * u0.y * a0 + u1.x * u1.y * a1 + u2.x * u2.y * a2,
        u0.x * u0.z * a0 + u1.x * u1.z * a1 + u2.x * u2.z * a2,
        u0.y * u0.y * a0 + u1.y * u1.y * a1 + u2.y * u2.y * a2,
        u0.y * u0.z * a0 + u1.y * u1.z * a1 + u2.y * u2.z * a2,
        u0.z * u0.z * a0 + u1.z * u1.z * a1 + u2.z * u2.z * a2,
        groundY,
      );
    };

    const up = rig.upFactor;
    const stretchScale = clamp(Math.pow(28 / Math.max(rig.spineLen, 8), 0.25), 0.93, 1.13);
    const rPelvis = mix(14.8, 19.0, up) * stretchScale;
    const rMid = mix(14.4, 19.0, up) * stretchScale;
    const rChest = mix(14.6, 16.4, up) * stretchScale;
    const rNeck = mix(10.6, 12.6, up);

    // 1. Torso & Neck Spine
    const spineStart = this.blobCount;
    for (let i = 0; i <= 7; i++) {
      const u = i / 7;
      const r = (1 - u) * (1 - u) * rPelvis + 2 * u * (1 - u) * rMid + u * u * rChest;
      pushSphere(PART_BODY, sampleQuad3(rig.pelvis, rig.mid, rig.chest, u), r);
    }
    this.chestBlobIdx = this.blobCount - 1;
    for (let i = 1; i <= 5; i++) {
      const u = i / 5;
      pushSphere(PART_BODY, sampleQuad3(rig.chest, rig.neckCtl, rig.head, u), mix(rChest, rNeck, Math.sqrt(u)));
    }
    this.ranges.push({ part: PART_BODY, start: spineStart, end: this.blobCount - 1, rimKind: 0 });

    // 2. 4 Tapering Legs & Sleek Cat Feet
    for (let li = 0; li < rig.legs.length; li++) {
      const lg = rig.legs[li];
      const legPart = PART_LEG_START + li;
      const hipRoot = lerp3(lg.hip, lg.isFront ? rig.chest : rig.pelvis, 0.22);
      const kneeCtrl = v3(
        lg.knee.x * 1.7 - (lg.hip.x + lg.paw.x) * 0.35,
        lg.knee.y * 1.7 - (lg.hip.y + lg.paw.y) * 0.35,
        lg.knee.z * 1.7 - (lg.hip.z + lg.paw.z) * 0.35,
      );
      const rTop = lg.isFront ? 7.4 : mix(8.6, 12.0, up);
      const rMid = lg.isFront ? 6.4 : mix(7.2, 9.5, up);
      const rPaw = 5.1;
      const start = this.blobCount;
      for (let s = 0; s <= 5; s++) {
        const u = s / 5;
        const rad = (1 - u) * (1 - u) * rTop + 2 * u * (1 - u) * rMid + u * u * rPaw;
        pushSphere(legPart, sampleQuad3(hipRoot, kneeCtrl, lg.paw, u), rad);
      }
      const fForward = rig.xfVec(lg.dir);
      const fSide = rig.xfVec(norm3(cross3(v3(0, 1, 0), lg.dir), v3(1, 0, 0)));
      const f0 = 4.5 * 4.5;
      const f1 = 7.0 * 7.0 - f0;
      const f2 = 5.2 * 5.2 - f0;
      this.pushCovBlob(
        legPart,
        lg.foot,
        mm[0] * f0 + fForward.x * fForward.x * f1 + fSide.x * fSide.x * f2,
        mm[1] * f0 + fForward.x * fForward.y * f1 + fSide.x * fSide.y * f2,
        mm[2] * f0 + fForward.x * fForward.z * f1 + fSide.x * fSide.z * f2,
        mm[3] * f0 + fForward.y * fForward.y * f1 + fSide.y * fSide.y * f2,
        mm[4] * f0 + fForward.y * fForward.z * f1 + fSide.y * fSide.z * f2,
        mm[5] * f0 + fForward.z * fForward.z * f1 + fSide.z * fSide.z * f2,
        floorY,
      );
      this.ranges.push({ part: legPart, start, end: this.blobCount - 1, rimKind: 1 });
    }

    // 3. Articulated Tail
    const tailStart = this.blobCount;
    for (let i = 0; i < rig.tail.length; i++) {
      pushSphere(PART_TAIL, rig.tail[i], rig.tailRadii[i]);
      if (i < rig.tail.length - 1) {
        const p0 = rig.tail[Math.max(0, i - 1)];
        const p1 = rig.tail[i];
        const p2 = rig.tail[i + 1];
        const p3 = rig.tail[Math.min(rig.tail.length - 1, i + 2)];
        const midPt = v3(
          (9 * (p1.x + p2.x) - p0.x - p3.x) / 16,
          (9 * (p1.y + p2.y) - p0.y - p3.y) / 16,
          (9 * (p1.z + p2.z) - p0.z - p3.z) / 16,
        );
        pushSphere(PART_TAIL, midPt, (rig.tailRadii[i] + rig.tailRadii[i + 1]) * 0.5);
      }
    }
    this.ranges.push({ part: PART_TAIL, start: tailStart, end: this.blobCount - 1, rimKind: 1 });

    // 4. Sculpted Head Skull
    const skullStart = this.blobCount;
    pushOriented(
      PART_SKULL,
      rig.head,
      rig.headAxes.x,
      rig.headAxes.y,
      rig.headAxes.z,
      RIG_SKULL[0],
      RIG_SKULL[1],
      RIG_SKULL[2],
    );
    this.ranges.push({ part: PART_SKULL, start: skullStart, end: this.blobCount - 1, rimKind: 2 });

    // 5. Seamless 3D Tapered Ears welded into skull base
    const earConfigs: Array<[number, 1 | -1, { pitch: number; splay: number }]> = [
      [PART_EAR_L, 1, pose.earL],
      [PART_EAR_R, -1, pose.earR],
    ];
    for (const [part, side, ear] of earConfigs) {
      const start = this.blobCount;
      const steps = 8;
      for (let d = 0; d < steps; d++) {
        const t = d / (steps - 1);
        const yOff = EAR_H * (0.4 * t + 0.6 * t * t);
        const sl = computeEarSlice(side, ear, yOff);
        const ca = Math.cos(sl.a);
        const sa = Math.sin(sl.a);
        const cb = Math.cos(sl.b);
        const sb = Math.sin(sl.b);
        const earAx = (lx: number, ly: number, lz: number): Vec3 => {
          const p0 = ly * ca - lz * sa;
          const p1 = ly * sa + lz * ca;
          const q0 = lx * cb - p0 * sb;
          const q1 = lx * sb + p0 * cb;
          return v3(
            rig.headAxes.x.x * q0 + rig.headAxes.y.x * q1 + rig.headAxes.z.x * p1,
            rig.headAxes.x.y * q0 + rig.headAxes.y.y * q1 + rig.headAxes.z.y * p1,
            rig.headAxes.x.z * q0 + rig.headAxes.y.z * q1 + rig.headAxes.z.z * p1,
          );
        };
        pushOriented(
          part,
          rig.headPoint(sl.x, sl.y, sl.z),
          earAx(1, 0, 0),
          earAx(0, 1, 0),
          earAx(0, 0, 1),
          sl.hw,
          1 + 0.03 * yOff,
          sl.th,
        );
      }
      this.ranges.push({ part, start, end: this.blobCount - 1, rimKind: 3 });
      const earBaseIdx = this.blobCount - 1;
      pushOriented(
        PART_SKULL,
        rig.head,
        rig.headAxes.x,
        rig.headAxes.y,
        rig.headAxes.z,
        RIG_SKULL[0] * 0.995,
        RIG_SKULL[1] * 0.995,
        RIG_SKULL[2] * 0.995,
      );
      this.ranges.push({ part, start: earBaseIdx, end: this.blobCount - 1, rimKind: 0 });
    }
  }

  private fillBlobHulls() {
    for (let i = 0; i < this.blobCount; i++) {
      const a00 = this.m00[i];
      const a01 = this.m01[i];
      const a11 = this.m11[i];
      const px = this.bx[i];
      const py = this.by[i];
      const off = i * CIRCLE_N;
      for (let g = 0; g < CIRCLE_N; g += 2) {
        const cx = CIRCLE_COS[g];
        const cy = CIRCLE_SIN[g];
        const gx = a00 * cx + a01 * cy;
        const gy = a01 * cx + a11 * cy;
        const w = Math.sqrt(Math.max(1e-6, gx * cx + gy * cy));
        this.hullX[off + g] = px + gx / w;
        this.hullY[off + g] = py + gy / w;
        this.hullSup[off + g] = px * cx + py * cy + w;
      }
    }
  }

  private depthAt(x: number, y: number, maskBits: number): number {
    let best = -1e9;
    for (let i = 0; i < this.blobCount; i++) {
      if ((maskBits >> this.partId[i]) & 1) continue;
      const dx = x - this.bx[i];
      const dy = y - this.by[i];
      if (dx * dx + dy * dy > this.boundR2[i]) continue;
      const q = 1 - (dx * dx * this.inv00[i] + 2 * dx * dy * this.inv01[i] + dy * dy * this.inv11[i]);
      if (q <= 0) continue;
      const d = this.bDepth[i] + this.dzX[i] * dx + this.dzY[i] * dy + Math.sqrt(q * this.dzConst[i]);
      if (d > best) best = d;
    }
    return best;
  }

  private renderShadow(ctx: CanvasRenderingContext2D, pose: CatRigPose) {
    const shAlpha = clamp(pose.shadow.alpha, 0, 1) * 0.16;
    if (shAlpha <= 0.002) return;
    const sc = pose.shadow.scale ?? 1;
    const rx0 = pose.root.x;
    const rz0 = pose.root.z;
    const layers = 8;

    ctx.save();
    ctx.scale(1, CAT_SIN_EL);
    for (let i = 0; i < this.blobCount; i++) {
      const off = i * CIRCLE_N;
      const px = rx0 + (this.shX[i] - rx0) * sc;
      const pz = rz0 + (this.shZ[i] - rz0) * sc;
      const c00 = this.sh00[i] * sc * sc;
      const c01 = this.sh01[i] * sc * sc;
      const c11 = this.sh11[i] * sc * sc;
      for (let g = 0; g < CIRCLE_N; g += 4) {
        const cx = CIRCLE_COS[g];
        const cy = CIRCLE_SIN[g];
        const tx = c00 * cx + c01 * cy;
        const ty = c01 * cx + c11 * cy;
        const w = Math.sqrt(Math.max(1e-6, tx * cx + ty * cy));
        this.hullX[off + g] = px + tx / w;
        this.hullY[off + g] = pz + ty / w;
        this.hullSup[off + g] = px * cx + pz * cy + w;
        this.shSup[off + g] = w * 0.95;
      }
    }

    const layerAlpha = 1 - Math.pow(1 - shAlpha, 1 / layers);
    ctx.fillStyle = `rgba(0, 0, 0, ${layerAlpha.toFixed(5)})`;
    for (let li = 0; li < layers; li++) {
      const offVal = mix(-4.5, 4.5, li / (layers - 1));
      ctx.beginPath();
      for (const rg of this.ranges) {
        const step = rg.part >= PART_EAR_L && rg.end > rg.start
          ? rg.end - rg.start
          : rg.part === PART_TAIL
            ? 2
            : 1;
        const loopEnd = Math.max(rg.end, rg.start + 1);
        for (let b = rg.start; b < loopEnd; b += step) {
          const nxt = Math.min(b + step, rg.end);
          const offA = b * CIRCLE_N;
          const offB = nxt * CIRCLE_N;
          const va = offVal * (0.55 + Math.max(0, this.worldY[b]) / 38);
          const vb = offVal * (0.55 + Math.max(0, this.worldY[nxt]) / 38);
          if (va < -this.shBound[b] && vb < -this.shBound[nxt]) continue;
          for (let g = 0; g < CIRCLE_N; g += 4) {
            const c = CIRCLE_COS[g];
            const s = CIRCLE_SIN[g];
            const da = Math.max(va, -this.shSup[offA + g]);
            const db = Math.max(vb, -this.shSup[offB + g]);
            const pickA = this.hullSup[offA + g] + da >= this.hullSup[offB + g] + db;
            const slot = (pickA ? offA : offB) + g;
            const pad = pickA ? da : db;
            const px = this.hullX[slot] + c * pad;
            const py = this.hullY[slot] + s * pad;
            if (g === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
        }
      }
      ctx.fill();
    }
    ctx.restore();
  }

  private setupGrid() {
    let minX = 1e9;
    let minY = 1e9;
    let maxX = -1e9;
    let maxY = -1e9;
    for (let i = 0; i < this.blobCount; i++) {
      const rx = Math.sqrt(Math.max(0.5, this.m00[i]));
      const ry = Math.sqrt(Math.max(0.5, this.m11[i]));
      if (this.bx[i] - rx < minX) minX = this.bx[i] - rx;
      if (this.bx[i] + rx > maxX) maxX = this.bx[i] + rx;
      if (this.by[i] - ry < minY) minY = this.by[i] - ry;
      if (this.by[i] + ry > maxY) maxY = this.by[i] + ry;
    }
    const spanW = maxX - minX + GRID_PAD * 2;
    const spanH = maxY - minY + GRID_PAD * 2;
    let step = 1.35;
    while (Math.ceil(spanW / step) * Math.ceil(spanH / step) > MAX_CELLS - 64) {
      step += 0.15;
    }
    this.gridStep = step;
    this.gridX0 = Math.floor((minX - GRID_PAD) / step) * step;
    this.gridY0 = Math.floor((minY - GRID_PAD) / step) * step;
    this.gridW = Math.ceil((maxX + GRID_PAD - this.gridX0) / step) + 1;
    this.gridH = Math.ceil((maxY + GRID_PAD - this.gridY0) / step) + 1;
  }

  private stampCapsule(grid: Float32Array, idxA: number, idxB: number, tipFillet: number, inset = 0) {
    const offA = idxA * CIRCLE_N;
    const offB = idxB * CIRCLE_N;
    const eSup = this.edgeSup;
    for (let g = 0; g < CIRCLE_N; g += 2) {
      eSup[g] = Math.max(this.hullSup[offA + g], this.hullSup[offB + g]) - inset;
    }
    const step = this.gridStep;
    const gx0 = this.gridX0;
    const gy0 = this.gridY0;
    const gw = this.gridW;
    const gh = this.gridH;
    const iMin = Math.max(0, Math.floor((-eSup[CIRCLE_N / 2] - GRID_PAD - gx0) / step));
    const iMax = Math.min(gw - 1, Math.ceil((eSup[0] + GRID_PAD - gx0) / step));
    const jMin = Math.max(0, Math.floor((-eSup[(CIRCLE_N * 3) / 4] - GRID_PAD - gy0) / step));
    const jMax = Math.min(gh - 1, Math.ceil((eSup[CIRCLE_N / 4] + GRID_PAD - gy0) / step));

    const eighth = CIRCLE_N / 8;
    const s0 = eSup[0];
    const s1 = eSup[eighth];
    const s2 = eSup[2 * eighth];
    const s3 = eSup[3 * eighth];
    const s4 = eSup[4 * eighth];
    const s5 = eSup[5 * eighth];
    const s6 = eSup[6 * eighth];
    const s7 = eSup[7 * eighth];

    const cx = (this.bx[idxA] + this.bx[idxB]) * 0.5;
    const cy = (this.by[idxA] + this.by[idxB]) * 0.5;
    const capRad = Math.max(
      Math.sqrt(Math.max(this.m00[idxA], this.m11[idxA]) + Math.abs(this.m01[idxA])),
      Math.sqrt(Math.max(this.m00[idxB], this.m11[idxB]) + Math.abs(this.m01[idxB])),
    ) + Math.hypot(this.bx[idxA] - this.bx[idxB], this.by[idxA] - this.by[idxB]) * 0.5 - inset;

    for (let j = jMin; j <= jMax; j++) {
      const py = gy0 + j * step;
      const dy2 = (py - cy) * (py - cy);
      for (let i = iMin; i <= iMax; i++) {
        const px = gx0 + i * step;
        const cell = j * gw + i;
        const cur = grid[cell];
        if (cur < -7) continue;
        const reach = capRad + (cur + tipFillet < GRID_PAD ? cur + tipFillet : GRID_PAD);
        if (reach < 0 || (px - cx) * (px - cx) + dy2 > reach * reach) continue;

        const d1 = (px + py) * Math.SQRT1_2;
        const d2 = (py - px) * Math.SQRT1_2;
        let bestS = px - s0;
        let bestDir = 0;
        let tS = d1 - s1;
        if (tS > bestS) { bestS = tS; bestDir = eighth; }
        tS = py - s2;
        if (tS > bestS) { bestS = tS; bestDir = 2 * eighth; }
        tS = d2 - s3;
        if (tS > bestS) { bestS = tS; bestDir = 3 * eighth; }
        tS = -px - s4;
        if (tS > bestS) { bestS = tS; bestDir = 4 * eighth; }
        tS = -d1 - s5;
        if (tS > bestS) { bestS = tS; bestDir = 5 * eighth; }
        tS = -py - s6;
        if (tS > bestS) { bestS = tS; bestDir = 6 * eighth; }
        tS = -d2 - s7;
        if (tS > bestS) { bestS = tS; bestDir = 7 * eighth; }

        if (bestS > cur + tipFillet || bestS > GRID_PAD) continue;

        let nxt = bestDir + 2;
        if (nxt === CIRCLE_N) nxt = 0;
        let sUp = px * CIRCLE_COS[nxt] + py * CIRCLE_SIN[nxt] - eSup[nxt];
        let dn = bestDir ? bestDir - 2 : CIRCLE_N - 2;
        let sDn = px * CIRCLE_COS[dn] + py * CIRCLE_SIN[dn] - eSup[dn];
        if (sUp > bestS) {
          do {
            sDn = bestS;
            bestS = sUp;
            bestDir = bestDir + 2 === CIRCLE_N ? 0 : bestDir + 2;
            nxt = bestDir + 2 === CIRCLE_N ? 0 : bestDir + 2;
            sUp = px * CIRCLE_COS[nxt] + py * CIRCLE_SIN[nxt] - eSup[nxt];
          } while (sUp > bestS);
        } else {
          while (sDn > bestS) {
            sUp = bestS;
            bestS = sDn;
            bestDir = bestDir ? bestDir - 2 : CIRCLE_N - 2;
            dn = bestDir ? bestDir - 2 : CIRCLE_N - 2;
            sDn = px * CIRCLE_COS[dn] + py * CIRCLE_SIN[dn] - eSup[dn];
          }
        }
        const denom = 2 * bestS - sDn - sUp;
        if (denom > 1e-6) {
          bestS += ((sUp - sDn) * (sUp - sDn)) / (8 * denom);
        }

        if (tipFillet > 0) {
          const pFil = Math.max(tipFillet - Math.abs(bestS - cur), 0) / tipFillet;
          grid[cell] = Math.min(bestS, cur) - (pFil * pFil * tipFillet) * 0.25;
        } else if (bestS < cur) {
          grid[cell] = bestS;
        }
      }
    }
  }

  private boxSmoothGrid(grid: Float32Array, passes: number, bbox?: [number, number, number, number]) {
    const gw = this.gridW;
    const [x0, y0, x1, y1] = bbox ?? [0, 0, gw - 1, this.gridH - 1];
    const tmp = this.blurTmp;
    for (let p = 0; p < passes; p++) {
      for (let j = y0; j <= y1; j++) {
        const rowA = j * gw + x0;
        const rowB = j * gw + x1;
        tmp[rowA] = grid[rowA];
        tmp[rowB] = grid[rowB];
        for (let i = rowA + 1; i < rowB; i++) {
          tmp[i] = (grid[i - 1] + 2 * grid[i] + grid[i + 1]) * 0.25;
        }
      }
      for (let j = y0 + 1; j < y1; j++) {
        for (let i = j * gw + x0, end = j * gw + x1; i <= end; i++) {
          grid[i] = (tmp[i - gw] + 2 * tmp[i] + tmp[i + gw]) * 0.25;
        }
      }
    }
  }

  private partBoundingCells(part: number): [number, number, number, number] {
    let minX = 1e9;
    let minY = 1e9;
    let maxX = -1e9;
    let maxY = -1e9;
    for (let i = 0; i < this.blobCount; i++) {
      if (this.partId[i] === part || (part >= PART_EAR_L && this.partId[i] === PART_SKULL)) {
        const r = this.avgR[i] * 1.5 + 4;
        if (this.bx[i] - r < minX) minX = this.bx[i] - r;
        if (this.bx[i] + r > maxX) maxX = this.bx[i] + r;
        if (this.by[i] - r < minY) minY = this.by[i] - r;
        if (this.by[i] + r > maxY) maxY = this.by[i] + r;
      }
    }
    return [
      Math.max(0, Math.floor((minX - this.gridX0) / this.gridStep)),
      Math.max(0, Math.floor((minY - this.gridY0) / this.gridStep)),
      Math.min(this.gridW - 1, Math.ceil((maxX - this.gridX0) / this.gridStep)),
      Math.min(this.gridH - 1, Math.ceil((maxY - this.gridY0) / this.gridStep)),
    ];
  }

  private composeSdf(rig: ResolvedCatRigData, pose: CatRigPose) {
    this.setupGrid();
    const cells = this.gridW * this.gridH;
    const active: boolean[] = [];

    for (const rg of this.ranges) {
      const grid = this.partGrids[rg.part];
      if (!active[rg.part]) {
        active[rg.part] = true;
        grid.fill(GRID_MAX_VAL, 0, cells);
      }
      const loopEnd = Math.max(rg.end, rg.start + 1);
      const isLegTip = rg.rimKind === 1 && rg.part !== PART_TAIL;
      for (let i = rg.start; i < loopEnd; i++) {
        this.stampCapsule(grid, i, Math.min(i + 1, rg.end), isLegTip && i === loopEnd - 1 ? 2.5 : 0);
      }
    }

    const baseFloor = pose.root.y;
    const standBlend =
      (1 - smoothstep(17, 24, pose.pelvis.y - baseFloor)) *
      (1 - smoothstep(0.2, 0.6, Math.abs(pose.root.roll)));

    if (standBlend > 0.02) {
      const pawEndIdx = this.ranges
        .filter((r) => r.rimKind === 1 && r.part !== PART_TAIL)
        .map((r) => ({ idx: r.end, lift: Math.max(0, this.worldY[r.end] - baseFloor - 5) }));
      for (let i = 0; i < pawEndIdx.length; i++) {
        for (let j = i + 1; j < pawEndIdx.length; j++) {
          this.stampCapsule(
            this.partGrids[PART_BODY],
            pawEndIdx[i].idx,
            pawEndIdx[j].idx,
            0,
            14 * (1 - standBlend) + 1.2 * Math.max(pawEndIdx[i].lift, pawEndIdx[j].lift),
          );
        }
        if (i < 2 && rig.upFactor > 0.05) {
          this.stampCapsule(
            this.partGrids[PART_BODY],
            this.chestBlobIdx,
            pawEndIdx[i].idx,
            0,
            14 * (1 - standBlend * rig.upFactor) + 1.2 * pawEndIdx[i].lift,
          );
        }
      }
    }

    const stepSq = this.gridStep * this.gridStep;
    const blurPasses = (rad: number) => Math.round((2 * rad * rad) / stepSq);
    for (let p = PART_LEG_START; p <= PART_LEG_START + 3; p++) {
      if (active[p]) this.boxSmoothGrid(this.partGrids[p], blurPasses(1.1), this.partBoundingCells(p));
    }

    const smin = (a: number, b: number, k: number) => {
      const h = k - Math.abs(a - b);
      return (a < b ? a : b) - (h > 0 ? (h * h) / (4 * k) : 0);
    };

    const gBody = this.partGrids[PART_BODY];
    const gSkull = this.partGrids[PART_SKULL];
    const gEarL = this.partGrids[PART_EAR_L];
    const gEarR = this.partGrids[PART_EAR_R];
    const gTail = this.partGrids[PART_TAIL];
    const legBlendK = 0.5 + 4.5 * (1 - standBlend);

    for (let i = 0; i < cells; i++) {
      let bodyU = smin(gBody[i], gSkull[i], 4);
      for (let p = PART_LEG_START; p <= PART_LEG_START + 3; p++) {
        const lm = smin(gBody[i], this.partGrids[p][i], legBlendK);
        if (lm < bodyU) bodyU = lm;
      }
      this.mergedGrid[i] = Math.min(bodyU, smin(gSkull[i], Math.min(gEarL[i], gEarR[i]), EAR_MELT));
    }

    this.blurOrig.set(this.mergedGrid.subarray(0, cells));
    this.boxSmoothGrid(this.mergedGrid, blurPasses(1.7));

    const tipL = projectIsoPoint(rig.earL.tip);
    const tipR = projectIsoPoint(rig.earR.tip);
    for (let j = 0, c = 0; j < this.gridH; j++) {
      const py = this.gridY0 + j * this.gridStep;
      for (let i = 0; i < this.gridW; i++, c++) {
        const px = this.gridX0 + i * this.gridStep;
        const d2 = Math.min(
          (px - tipL.x) * (px - tipL.x) + (py - tipL.y) * (py - tipL.y),
          (px - tipR.x) * (px - tipR.x) + (py - tipR.y) * (py - tipR.y),
        );
        if (d2 < 144) {
          this.mergedGrid[c] = mix(this.blurOrig[c], this.mergedGrid[c], smoothstep(4, 12, Math.sqrt(d2)));
        }
        this.mergedGrid[c] = smin(this.mergedGrid[c], gTail[c], 5);
      }
    }
    this.boxSmoothGrid(this.mergedGrid, 1);
  }

  private extractContours(grid: Float32Array, level: number, smoothPasses: number, bbox?: [number, number, number, number]): number[][] {
    const gw = this.gridW;
    const gh = this.gridH;
    const total = gw * gh;
    const edges = this.edgeTable;
    edges.fill(-1, 0, total * 2);
    const [x0, y0, x1, y1] = bbox ?? [0, 0, gw - 1, gh - 1];

    for (let j = y0; j < y1; j++) {
      for (let g = j * gw + x0, end = j * gw + x1; g < end; g++) {
        const mask =
          (grid[g] < level ? 1 : 0) |
          (grid[g + 1] < level ? 2 : 0) |
          (grid[g + gw + 1] < level ? 4 : 0) |
          (grid[g + gw] < level ? 8 : 0);
        if (mask === 0 || mask === 15) continue;
        const eTop = g * 2;
        const eRight = (g + 1) * 2 + 1;
        const eBot = (g + gw) * 2;
        const eLeft = g * 2 + 1;
        switch (mask) {
          case 1: edges[eLeft] = eTop; break;
          case 2: edges[eTop] = eRight; break;
          case 3: edges[eLeft] = eRight; break;
          case 4: edges[eRight] = eBot; break;
          case 6: edges[eTop] = eBot; break;
          case 7: edges[eLeft] = eBot; break;
          case 8: edges[eBot] = eLeft; break;
          case 9: edges[eBot] = eTop; break;
          case 11: edges[eBot] = eRight; break;
          case 12: edges[eRight] = eLeft; break;
          case 13: edges[eRight] = eTop; break;
          case 14: edges[eTop] = eLeft; break;
          case 5: edges[eLeft] = eTop; edges[eRight] = eBot; break;
          case 10: edges[eTop] = eRight; edges[eBot] = eLeft; break;
        }
      }
    }

    const loops: number[][] = [];
    for (let s = y0 * gw * 2, end = Math.min(total, (y1 + 1) * gw) * 2; s < end; s++) {
      if (edges[s] < 0) continue;
      let pts: number[] = [];
      let cur = s;
      while (cur >= 0 && edges[cur] >= 0) {
        const cell = cur >> 1;
        const vert = cur & 1;
        const vA = grid[cell];
        const vB = grid[vert ? cell + gw : cell + 1];
        const denom = vB - vA;
        const u = Math.abs(denom) > 1e-6 ? clamp((level - vA) / denom, 0, 1) : 0.5;
        const col = cell % gw;
        const row = (cell - col) / gw;
        pts.push(this.gridX0 + (col + (vert ? 0 : u)) * this.gridStep);
        pts.push(this.gridY0 + (row + (vert ? u : 0)) * this.gridStep);
        const nxt = edges[cur];
        edges[cur] = -1;
        cur = nxt;
      }
      if (pts.length >= 12) {
        for (let p = 0; p < smoothPasses; p++) {
          const n = pts.length;
          const next = new Array<number>(n);
          for (let k = 0; k < n; k++) {
            next[k] = (pts[(k - 2 + n) % n] + 2 * pts[k] + pts[(k + 2) % n]) * 0.25;
          }
          pts = next;
        }
        loops.push(pts);
      }
    }
    return loops;
  }

  private traceSmoothLoops(ctx: CanvasRenderingContext2D, loops: number[][]) {
    ctx.beginPath();
    for (const poly of loops) {
      const n = poly.length;
      ctx.moveTo((poly[n - 2] + poly[0]) * 0.5, (poly[n - 1] + poly[1]) * 0.5);
      for (let i = 0; i < n; i += 2) {
        const nxt = (i + 2) % n;
        ctx.quadraticCurveTo(poly[i], poly[i + 1], (poly[i] + poly[nxt]) * 0.5, (poly[i + 1] + poly[nxt + 1]) * 0.5);
      }
      ctx.closePath();
    }
  }

  private sampleSdfGrid(grid: Float32Array, px: number, py: number): number {
    const fi = clamp((px - this.gridX0) / this.gridStep, 0, Math.max(0, this.gridW - 1));
    const fj = clamp((py - this.gridY0) / this.gridStep, 0, Math.max(0, this.gridH - 1));
    const i0 = Math.min(Math.max(0, this.gridW - 2), Math.floor(fi));
    const j0 = Math.min(Math.max(0, this.gridH - 2), Math.floor(fj));
    const tx = fi - i0;
    const ty = fj - j0;
    const base = j0 * this.gridW + i0;
    return mix(
      mix(grid[base], grid[base + 1], tx),
      mix(grid[base + this.gridW], grid[base + this.gridW + 1], tx),
      ty,
    );
  }

  private isLightSurfaceAt(px: number, py: number, coatId: CursorPetCoat): boolean {
    if (coatId === 'tuxedo') {
      return this.sampleSdfGrid(this.patchGridA, px, py) < 0;
    }
    if (coatId === 'calico') {
      return this.sampleSdfGrid(this.patchGridA, px, py) > 0 && this.sampleSdfGrid(this.patchGridB, px, py) > 0;
    }
    return false;
  }

  private renderCoatMarkings(ctx: CanvasRenderingContext2D, rig: ResolvedCatRigData, coatId: CursorPetCoat) {
    const cells = this.gridW * this.gridH;
    const gw = this.gridW;
    const gh = this.gridH;
    const step = this.gridStep;
    const gx0 = this.gridX0;
    const gy0 = this.gridY0;

    const spineDelta = sub3(rig.chest, rig.pelvis);
    const spineLen = Math.max(1, len3(spineDelta));
    const spineFwd = norm3(spineDelta, v3(0, 0, 1));
    const torsoUp = rig.backDir;
    const torsoSide = norm3(cross3(torsoUp, spineFwd), v3(1, 0, 0));
    const neckDelta = sub3(rig.head, rig.chest);
    const neckLen = Math.max(1, len3(neckDelta));
    const neckDir = norm3(neckDelta, torsoUp);
    const neckBack = norm3(cross3(neckDir, torsoSide), torsoUp);

    const hxLen2 = Math.max(1e-4, dot3(rig.headAxes.x, rig.headAxes.x));
    const hyLen2 = Math.max(1e-4, dot3(rig.headAxes.y, rig.headAxes.y));
    const hzLen2 = Math.max(1e-4, dot3(rig.headAxes.z, rig.headAxes.z));

    const legDirs = rig.legs.map((lg) => ({
      lg,
      shinDir: norm3(sub3(lg.paw, lg.knee), v3(0, -1, 0)),
      foreMid: lerp3(lg.knee, lg.paw, 0.56),
      ankleSpot: lerp3(lg.knee, lg.paw, 0.72),
      outerDir: norm3(
        add3(v3(0, 0, 0), torsoSide, lg.side),
        v3(lg.side, 0, 0),
      ),
    }));

    const gridA = this.patchGridA;
    const gridB = this.patchGridB;
    gridA.fill(8, 0, cells);
    if (coatId === 'calico') gridB.fill(8, 0, cells);

    for (let j = 0; j < gh; j++) {
      const py = gy0 + j * step;
      for (let i = 0; i < gw; i++) {
        const c = j * gw + i;
        if (this.mergedGrid[c] >= 4.5) continue;
        const px = gx0 + i * step;

        let bestDepth = -1e9;
        let bestIdx = -1;
        let bestElDist2 = 1e9;
        let bestFallbackIdx = -1;
        let bestFallbackDepth = 0;

        for (let b = 0; b < this.blobCount; b++) {
          const dx = px - this.bx[b];
          const dy = py - this.by[b];
          const r2 = dx * dx + dy * dy;
          if (r2 <= this.boundR2[b]) {
            const q = 1 - (dx * dx * this.inv00[b] + 2 * dx * dy * this.inv01[b] + dy * dy * this.inv11[b]);
            if (q > 0) {
              const d = this.bDepth[b] + this.dzX[b] * dx + this.dzY[b] * dy + Math.sqrt(q * this.dzConst[b]);
              if (d > bestDepth) {
                bestDepth = d;
                bestIdx = b;
              }
              continue;
            }
          }
          if (bestIdx < 0) {
            const elDist2 = dx * dx * this.inv00[b] + 2 * dx * dy * this.inv01[b] + dy * dy * this.inv11[b];
            if (elDist2 < bestElDist2) {
              bestElDist2 = elDist2;
              bestFallbackIdx = b;
              bestFallbackDepth = this.bDepth[b] + this.dzX[b] * dx + this.dzY[b] * dy;
            }
          }
        }

        if (bestIdx < 0) {
          if (bestFallbackIdx < 0) continue;
          bestIdx = bestFallbackIdx;
          bestDepth = bestFallbackDepth;
        }

        const wx = px;
        const wy = bestDepth * CAT_SIN_EL - py * CAT_COS_EL;
        const wz = bestDepth * CAT_COS_EL + py * CAT_SIN_EL;
        const part = this.partId[bestIdx];

        const evalSkull = () => {
          const dx = wx - rig.head.x;
          const dy = wy - rig.head.y;
          const dz = wz - rig.head.z;
          return {
            sx: (dx * rig.headAxes.x.x + dy * rig.headAxes.x.y + dz * rig.headAxes.x.z) / (hxLen2 * RIG_SKULL[0]),
            sy: (dx * rig.headAxes.y.x + dy * rig.headAxes.y.y + dz * rig.headAxes.y.z) / (hyLen2 * RIG_SKULL[1]),
            sz: (dx * rig.headAxes.z.x + dy * rig.headAxes.z.y + dz * rig.headAxes.z.z) / (hzLen2 * RIG_SKULL[2]),
          };
        };

        const evalTorso = () => {
          const vx = wx - rig.pelvis.x;
          const vy = wy - rig.pelvis.y;
          const vz = wz - rig.pelvis.z;
          const tSpine = (vx * spineFwd.x + vy * spineFwd.y + vz * spineFwd.z) / spineLen;
          const tNeckRaw =
            ((wx - rig.chest.x) * neckDir.x +
              (wy - rig.chest.y) * neckDir.y +
              (wz - rig.chest.z) * neckDir.z) /
            neckLen;
          if (tNeckRaw > 0.08) {
            const tn = clamp(tNeckRaw, 0, 1);
            const nc = sampleQuad3(rig.chest, rig.neckCtl, rig.head, tn);
            const ox = wx - nc.x;
            const oy = wy - nc.y;
            const oz = wz - nc.z;
            return {
              tSpine: 1.0 + tn * 0.4,
              tNeck: tn,
              sideOff: ox * torsoSide.x + oy * torsoSide.y + oz * torsoSide.z,
              dorsalOff: ox * neckBack.x + oy * neckBack.y + oz * neckBack.z,
            };
          }
          const tc = clamp(tSpine, 0, 1);
          const sp = sampleQuad3(rig.pelvis, rig.mid, rig.chest, tc);
          const ox = wx - sp.x;
          const oy = wy - sp.y;
          const oz = wz - sp.z;
          return {
            tSpine,
            tNeck: 0,
            sideOff: ox * torsoSide.x + oy * torsoSide.y + oz * torsoSide.z,
            dorsalOff: ox * torsoUp.x + oy * torsoUp.y + oz * torsoUp.z,
          };
        };

        if (coatId === 'tuxedo') {
          let whiteSdf = 6;
          if (part === PART_SKULL) {
            const { sx, sy, sz } = evalSkull();
            // Narrow vertical white bridge rising between eyes, flaring across whisker pads below cheeks,
            // plus explicit orbital keepout so black mask wraps completely under BOTH olive-green eyes
            const chinCurve = smoothstep(-0.14, -0.44, sy);
            const bridgeW = 0.145 * smoothstep(0.48, 0.02, sy);
            const halfW = mix(bridgeW, 0.80, chinCurve);
            const frontMinZ = 0.24 - 0.46 * smoothstep(-0.12, -0.52, sy);
            const baseMask = Math.max((Math.abs(sx) - halfW) * 20, (frontMinZ - sz) * 20, (sy - 0.46) * 20);
            const eyeOrbit = Math.hypot((Math.abs(sx) - 0.46) / 0.29, (sy - 0.09) / 0.30);
            whiteSdf = clamp(Math.max(baseMask, (1.06 - eyeOrbit) * 18), -6, 6);
          } else if (part === PART_BODY) {
            const { tSpine, tNeck, sideOff, dorsalOff } = evalTorso();
            if (tNeck > 0) {
              whiteSdf = clamp(Math.max(dorsalOff - 2.8, Math.abs(sideOff) - 10.8), -6, 6);
            } else {
              // Chest front & throat bib (wider on viewer's-left shoulder to meet white legFR seamlessly)
              const shoulderW = sideOff < 0 ? 15.8 : 10.4;
              const chestDorsalLimit = mix(-3.2, 5.0, smoothstep(0.56, 1.0, tSpine));
              const chestBib = Math.max(
                dorsalOff - chestDorsalLimit,
                Math.abs(sideOff) - shoulderW,
                (0.46 - tSpine) * 18,
              );
              // Ventral belly strip extending seamlessly back toward hind legs
              const bellyBib = Math.max(
                dorsalOff + 3.6,
                Math.abs(sideOff) - 10.0,
                (-0.08 - tSpine) * 16,
              );
              whiteSdf = clamp(Math.min(chestBib, bellyBib), -6, 6);
            }
          } else if (part >= PART_LEG_START && part <= PART_LEG_START + 3) {
            const li = part - PART_LEG_START;
            const info = legDirs[li];
            const dSock =
              (wx - info.lg.paw.x) * info.shinDir.x +
              (wy - info.lg.paw.y) * info.shinDir.y +
              (wz - info.lg.paw.z) * info.shinDir.z;
            if (li === 1) {
              // Viewer's left front leg (legFR): mostly white with signature elongated dark forearm spot
              const scx = info.foreMid.x + info.outerDir.x * 2.8;
              const scy = info.foreMid.y + info.outerDir.y * 2.8;
              const scz = info.foreMid.z + info.outerDir.z * 2.8;
              const vx = wx - scx;
              const vy = wy - scy;
              const vz = wz - scz;
              const uAlong = vx * info.shinDir.x + vy * info.shinDir.y + vz * info.shinDir.z;
              const uOut = vx * info.outerDir.x + vy * info.outerDir.y + vz * info.outerDir.z;
              const dSpot = Math.hypot(uOut / 2.8, uAlong / 5.0);
              whiteSdf = dSpot < 1 ? (1 - dSpot) * 5.0 : -4.8;
            } else if (li === 0) {
              // Viewer's right front leg (legFL): black sleeve + crisp white mitten paw
              whiteSdf = clamp(-1.7 - dSock, -5.5, 5.5);
            } else {
              // Hind legs (legBL, legBR): tall crisp white hind socks
              whiteSdf = clamp(-4.2 - dSock, -5.5, 5.5);
            }
          }
          gridA[c] = whiteSdf;
        } else if (coatId === 'calico') {
          let gingerSdf = 6;
          let espressoSdf = 6;

          if (part === PART_EAR_L || part === PART_EAR_R) {
            espressoSdf = -4.5;
            gingerSdf = -5.5;
          } else if (part === PART_SKULL) {
            const { sx, sy, sz } = evalSkull();
            // White vertical forehead blaze & wide muzzle/whisker pads
            const blazeHalf = mix(0.11, 0.16, smoothstep(0.55, 0.04, sy));
            const muzzleOpen = smoothstep(-0.02, -0.22, sy) * smoothstep(-0.22, 0.15, sz);
            const leftCutY = -0.32 + 0.28 * Math.max(0, sz);
            const rightCutY = -0.36 + 0.24 * Math.max(0, sz);

            // Viewer's left cap (sx < -blazeHalf)
            if (sx < 0) {
              const gLeft = Math.max((sx + blazeHalf) * 20, (leftCutY - sy) * 20);
              const eLeft = Math.max((sx + 0.24) * 20, (leftCutY + 0.08 - sy) * 20);
              gingerSdf = Math.min(gingerSdf, gLeft);
              espressoSdf = Math.min(espressoSdf, eLeft);
            } else {
              // Viewer's right cap (sx > +blazeHalf): espresso ear/crown + warm ginger cheek below!
              const gRight = Math.max((blazeHalf - sx) * 20, (rightCutY - sy) * 20);
              const crownCutY = 0.18 + 0.12 * Math.max(0, sz);
              const eRightTop = Math.max((0.14 - sx) * 20, (crownCutY - sy) * 20);
              const eBack = Math.max((0.12 - sx) * 20, (sz + 0.12) * 20, (-0.18 - sy) * 20);
              gingerSdf = Math.min(gingerSdf, gRight);
              espressoSdf = Math.min(espressoSdf, Math.min(eRightTop, eBack));
            }

            // Back of skull nape tortoiseshell
            if (sz < -0.22) {
              gingerSdf = Math.min(gingerSdf, Math.max((sz + 0.22) * 20, (-0.42 - sy) * 20));
              espressoSdf = Math.min(espressoSdf, Math.max((sz + 0.30) * 20, (-0.28 - sy) * 20));
            }

            // Cleanly preserve white whisker pads on lower front cheeks
            if (muzzleOpen > 0.15) {
              const keepMuzzle = Math.max((Math.abs(sx) - 0.82) * 20, (sy + 0.06) * 20);
              if (keepMuzzle < 0) {
                gingerSdf = Math.max(gingerSdf, -keepMuzzle * muzzleOpen);
                espressoSdf = Math.max(espressoSdf, -keepMuzzle * muzzleOpen);
              }
            }

            // Signature small warm ginger spot under viewer's-left side of chin
            const dChin = Math.hypot((sx + 0.17) / 0.22, (sy + 0.68) / 0.24, (sz - 0.62) / 0.38);
            if (dChin < 1.25) {
              gingerSdf = Math.min(gingerSdf, (dChin - 1.0) * 10);
            }
          } else if (part === PART_BODY) {
            const { tSpine, tNeck, sideOff, dorsalOff } = evalTorso();
            if (tNeck > 0) {
              // Keep chest throat crisp cream-white while back nape carries subtle espresso/ginger collar
              gingerSdf = Math.max(2.0 - dorsalOff, (tNeck - 0.65) * 18);
              espressoSdf = Math.max(3.4 - dorsalOff, (tNeck - 0.55) * 18);
            } else {
              // Viewer's left warm ginger shoulder patch
              const gShoulder = Math.max(
                sideOff + 2.8,
                (-9.6 - dorsalOff),
                (0.40 - tSpine) * 20,
                (tSpine - 0.90) * 20,
              );
              // Main dorsal & left-flank espresso saddle with warm ginger halo
              const saddleBellyCut = -5.5 + 3.5 * smoothstep(0.0, 0.65, tSpine);
              const eSaddle = Math.max(
                (sideOff - 6.5),
                (saddleBellyCut - dorsalOff),
                (-0.08 - tSpine) * 20,
                (tSpine - 0.70) * 20,
              );
              const gSaddleHalo = eSaddle - 2.6;

              // Viewer's right hip / rear flank patch (keeps chest/front right shoulder cream-white)
              const gRightHip = Math.max(
                (4.5 - sideOff),
                (-5.0 - dorsalOff),
                (-0.05 - tSpine) * 20,
                (tSpine - 0.44) * 20,
              );
              const eRightHip = Math.max(
                (6.2 - sideOff),
                (-2.4 - dorsalOff),
                (0.02 - tSpine) * 20,
                (tSpine - 0.34) * 20,
              );

              gingerSdf = Math.min(gShoulder, gSaddleHalo, gRightHip);
              espressoSdf = Math.min(eSaddle, eRightHip);
            }
          } else if (part >= PART_LEG_START && part <= PART_LEG_START + 3) {
            const li = part - PART_LEG_START;
            const info = legDirs[li];
            const dSock =
              (wx - info.lg.paw.x) * info.shinDir.x +
              (wy - info.lg.paw.y) * info.shinDir.y +
              (wz - info.lg.paw.z) * info.shinDir.z;
            if (li === 0) {
              // Viewer's right front white leg: tiny warm ginger + espresso ankle spot above white paw
              const scx = info.ankleSpot.x + info.outerDir.x * 3.1;
              const scy = info.ankleSpot.y + info.outerDir.y * 3.1;
              const scz = info.ankleSpot.z + info.outerDir.z * 3.1;
              const dSpot = Math.hypot(wx - scx, wy - scy, wz - scz);
              gingerSdf = (dSpot - 3.3) * 1.6;
              espressoSdf = (dSpot - 2.1) * 1.6;
            } else if (li === 3) {
              // Viewer's left hind leg: upper thigh matches espresso + ginger saddle, lower ankle/paw stays cream-white
              gingerSdf = dSock + 5.0;
              espressoSdf = dSock + 6.2;
            } else if (li === 2) {
              // Viewer's right hind leg: cream-white sock/lower leg with high outer hip color
              gingerSdf = dSock + 7.2;
              espressoSdf = dSock + 8.4;
            }
          } else if (part === PART_TAIL) {
            let bestT = 0;
            let bestDist2 = 1e9;
            for (let k = 0; k < rig.tail.length; k++) {
              const tp = rig.tail[k];
              const d2 = (wx - tp.x) * (wx - tp.x) + (wy - tp.y) * (wy - tp.y) + (wz - tp.z) * (wz - tp.z);
              if (d2 < bestDist2) {
                bestDist2 = d2;
                bestT = k / Math.max(1, rig.tail.length - 1);
              }
            }
            gingerSdf = -4.5;
            espressoSdf = Math.max((0.20 - bestT) * 18, (bestT - 0.80) * 18) - 0.4;
          }

          gridA[c] = clamp(gingerSdf, -6, 6);
          gridB[c] = clamp(espressoSdf, -6, 6);
        }
      }
    }

    if (coatId === 'tuxedo') {
      this.boxSmoothGrid(gridA, 1);
      ctx.fillStyle = '#f8f9fa';
      this.traceSmoothLoops(ctx, this.extractContours(gridA, 0, 5));
      ctx.fill();
    } else if (coatId === 'calico') {
      this.boxSmoothGrid(gridA, 1);
      this.boxSmoothGrid(gridB, 1);
      ctx.fillStyle = '#d58b42';
      this.traceSmoothLoops(ctx, this.extractContours(gridA, 0, 5));
      ctx.fill();
      ctx.fillStyle = '#31241c';
      this.traceSmoothLoops(ctx, this.extractContours(gridB, 0, 5));
      ctx.fill();
    }
  }

  private renderInteriorRims(
    ctx: CanvasRenderingContext2D,
    rig: ResolvedCatRigData,
    palette: CatPalette,
    drawScale: number,
    coatId: CursorPetCoat,
  ) {
    const minRimW = Math.max(0.85, 1 / Math.max(0.25, drawScale));
    const lightRibbons: number[][] = [];
    let hasDarkRim = false;
    ctx.fillStyle = palette.rim;
    ctx.beginPath();
    for (const rg of this.ranges) {
      if (!rg.rimKind) continue;
      const rk = rg.rimKind;
      const selfBit = 1 << rg.part;
      const mask = rk === 1
        ? selfBit
        : rk === 2
          ? selfBit | (1 << PART_EAR_L) | (1 << PART_EAR_R)
          : selfBit | (1 << PART_SKULL);
      const sepMin = rk === 3 ? 5 : rk === 2 ? 0.8 : 0.6;
      const sepMax = rk === 3 ? 14 : rk === 2 ? 5 : 3.6;
      const earTipScreen = rk === 3
        ? projectIsoPoint(rg.part === PART_EAR_L ? rig.earL.tip : rig.earR.tip)
        : null;

      for (const poly of this.extractContours(this.partGrids[rg.part], 0, 3, this.partBoundingCells(rg.part))) {
        const n = poly.length / 2;
        if (n > this.rimWeights.length) {
          this.rimWeights = new Float32Array(n);
          this.rimScratch = new Float32Array(n);
          this.rimNx = new Float32Array(n);
          this.rimNy = new Float32Array(n);
        }
        let weights = this.rimWeights;
        let scratch = this.rimScratch;
        weights.fill(0, 0, n);
        const nx = this.rimNx;
        const ny = this.rimNy;
        let anyHit = false;

        for (let k = 0; k < n; k++) {
          const prev = (k - 2 + n) % n;
          const next = (k + 2) % n;
          const dx = poly[next * 2] - poly[prev * 2];
          const dy = poly[next * 2 + 1] - poly[prev * 2 + 1];
          const dl = Math.hypot(dx, dy) || 1;
          nx[k] = dy / dl;
          ny[k] = -dx / dl;

          const px = poly[k * 2];
          const py = poly[k * 2 + 1];
          let dAccum = 0;
          let wAccum = 0;
          for (let bi = rg.start; bi <= rg.end; bi++) {
            const ox = px - this.bx[bi];
            const oy = py - this.by[bi];
            const dist = Math.sqrt(ox * ox + oy * oy) - this.avgR[bi];
            if (dist > 12) continue;
            const wt = dist > 0 ? Math.exp(-dist / 1.5) : 1;
            dAccum += wt * (this.bDepth[bi] + this.dzX[bi] * ox + this.dzY[bi] * oy);
            wAccum += wt;
          }
          if (wAccum < 1e-8) continue;
          const localD = dAccum / wAccum;
          const behindD = this.depthAt(px + nx[k] * 0.6, py + ny[k] * 0.6, mask);
          const mergedInside = -this.mergedGrid[
            clamp(Math.round((py - this.gridY0) / this.gridStep), 0, this.gridH - 1) * this.gridW +
            clamp(Math.round((px - this.gridX0) / this.gridStep), 0, this.gridW - 1)
          ];
          if (behindD > -1e8 && behindD < localD + 0.4) {
            const tipFade = earTipScreen
              ? 1 - smoothstep(7, 15, Math.hypot(px - earTipScreen.x, py - earTipScreen.y))
              : 1;
            const w = smoothstep(sepMin, sepMax, localD - behindD) * smoothstep(0.8, 2.6, mergedInside) * tipFade;
            if (w > 0) {
              weights[k] = w;
              anyHit = true;
            }
          }
        }
        if (!anyHit) continue;

        const radCells = Math.max(1, Math.round(2.6 / this.gridStep));
        const morph = (op: (a: number, b: number) => number) => {
          for (let k = 0; k < n; k++) {
            let acc = weights[k];
            for (let d = -radCells; d <= radCells; d++) {
              acc = op(acc, weights[(k + d + n) % n]);
            }
            scratch[k] = acc;
          }
          const swap = weights;
          weights = scratch;
          scratch = swap;
        };
        morph(Math.max);
        morph(Math.min);
        morph(Math.min);
        morph(Math.max);
        for (let pass = 0; pass < 2; pass++) {
          for (let k = 0; k < n; k++) {
            let sum = 0;
            for (let d = -radCells; d <= radCells; d++) sum += weights[(k + d + n) % n];
            scratch[k] = sum / (2 * radCells + 1);
          }
          const swap = weights;
          weights = scratch;
          scratch = swap;
        }

        let zeroStart = 0;
        while (zeroStart < n && weights[zeroStart] > 0.04) zeroStart++;
        if (zeroStart === n) zeroStart = 0;
        for (let k = 0; k < n; ) {
          if (weights[(zeroStart + k) % n] <= 0.04) {
            k++;
            continue;
          }
          let m = k;
          let arcLen = 0;
          let peak = 0;
          while (m < n && weights[(zeroStart + m) % n] > 0.04) {
            const idx0 = (zeroStart + m) % n;
            const idx1 = (idx0 + 1) % n;
            arcLen += Math.hypot(poly[idx1 * 2] - poly[idx0 * 2], poly[idx1 * 2 + 1] - poly[idx0 * 2 + 1]);
            if (weights[idx0] > peak) peak = weights[idx0];
            m++;
          }
          if (arcLen > 9 && peak > 0.45) {
            const midP = (zeroStart + ((k + m) >> 1)) % n;
            const useLight =
              palette.rimLight !== null &&
              this.isLightSurfaceAt(poly[midP * 2], poly[midP * 2 + 1], coatId);
            if (useLight) {
              const ribbon: number[] = [];
              for (let u = k; u < m; u++) {
                const p = (zeroStart + u) % n;
                ribbon.push(poly[p * 2], poly[p * 2 + 1]);
              }
              for (let u = m - 1; u >= k; u--) {
                const p = (zeroStart + u) % n;
                const t = weights[p] * minRimW;
                ribbon.push(poly[p * 2] - nx[p] * t, poly[p * 2 + 1] - ny[p] * t);
              }
              lightRibbons.push(ribbon);
            } else {
              hasDarkRim = true;
              for (let u = k; u < m; u++) {
                const p = (zeroStart + u) % n;
                if (u === k) ctx.moveTo(poly[p * 2], poly[p * 2 + 1]);
                else ctx.lineTo(poly[p * 2], poly[p * 2 + 1]);
              }
              for (let u = m - 1; u >= k; u--) {
                const p = (zeroStart + u) % n;
                const t = weights[p] * minRimW;
                ctx.lineTo(poly[p * 2] - nx[p] * t, poly[p * 2 + 1] - ny[p] * t);
              }
              ctx.closePath();
            }
          }
          k = m;
        }
      }
    }
    if (hasDarkRim) {
      ctx.fill();
    }
    if (lightRibbons.length > 0 && palette.rimLight) {
      ctx.fillStyle = palette.rimLight;
      ctx.beginPath();
      for (const ribbon of lightRibbons) {
        ctx.moveTo(ribbon[0], ribbon[1]);
        for (let r = 2; r < ribbon.length; r += 2) {
          ctx.lineTo(ribbon[r], ribbon[r + 1]);
        }
        ctx.closePath();
      }
      ctx.fill();
    }
  }

  private renderTabbyStripes(ctx: CanvasRenderingContext2D, rig: ResolvedCatRigData, palette: CatPalette) {
    if (!palette.stripe) return;
    ctx.fillStyle = palette.stripe;
    ctx.beginPath();

    const drawBand = (
      sampleFn: (s: number) => { p: Vec3; n: Vec3; t: Vec3 },
      halfW: number,
      steps: number,
      depthTol: number,
    ) => {
      type SampleRec = { k: number; p: Vec3; t: Vec3; q: { x: number; y: number; depth: number }; bad: number };
      const getSample = (k: number): SampleRec => {
        const s = sampleFn(k);
        const q = projectIsoPoint(s.p);
        const face = s.n.y * CAT_SIN_EL + s.n.z * CAT_COS_EL;
        const bad = face < -0.12 ? 1 : this.depthAt(q.x, q.y, 0) > q.depth + depthTol ? 2 : 0;
        return { k, p: s.p, t: s.t, q, bad };
      };
      let seg: SampleRec[] = [];
      let clippedStart = false;
      const bisect = (okPt: SampleRec, badPt: SampleRec) => {
        let a = okPt;
        let b = badPt;
        for (let r = 0; r < 4; r++) {
          const mid = getSample((a.k + b.k) * 0.5);
          if (mid.bad) b = mid;
          else a = mid;
        }
        return { pt: a, clipEnd: b.bad === 2 };
      };
      const flush = (clipEnd: boolean) => {
        const len = seg.length;
        if (len < 2) {
          seg = [];
          return;
        }
        const arc = [0];
        for (let k = 1; k < len; k++) {
          arc.push(arc[k - 1] + Math.hypot(seg[k].q.x - seg[k - 1].q.x, seg[k].q.y - seg[k - 1].q.y));
        }
        const totalArc = arc[len - 1];
        const fade = smoothstep(halfW * 1.4, halfW * 4, totalArc);
        const tapW = halfW * 4;
        if (fade > 0.05) {
          const sideA: { x: number; y: number }[] = [];
          const sideB: { x: number; y: number }[] = [];
          for (let k = 0; k < len; k++) {
            let rad = halfW * fade * Math.pow(Math.max(0, 1 - seg[k].k * seg[k].k), 0.6);
            if (clippedStart) rad *= Math.sqrt(Math.min(1, arc[k] / tapW));
            if (clipEnd) rad *= Math.sqrt(Math.min(1, (totalArc - arc[k]) / tapW));
            sideA.push(projectIsoPoint(add3(seg[k].p, seg[k].t, rad)));
            sideB.push(projectIsoPoint(add3(seg[k].p, seg[k].t, -rad)));
          }
          sideB.reverse();
          ctx.moveTo(sideA[0].x, sideA[0].y);
          for (let k = 1; k < len; k++) {
            ctx.quadraticCurveTo(sideA[k - 1].x, sideA[k - 1].y, (sideA[k - 1].x + sideA[k].x) * 0.5, (sideA[k - 1].y + sideA[k].y) * 0.5);
          }
          ctx.lineTo(sideA[len - 1].x, sideA[len - 1].y);
          ctx.lineTo(sideB[0].x, sideB[0].y);
          for (let k = 1; k < len; k++) {
            ctx.quadraticCurveTo(sideB[k - 1].x, sideB[k - 1].y, (sideB[k - 1].x + sideB[k].x) * 0.5, (sideB[k - 1].y + sideB[k].y) * 0.5);
          }
          ctx.lineTo(sideB[len - 1].x, sideB[len - 1].y);
          ctx.closePath();
        }
        seg = [];
      };

      let prev: SampleRec | null = null;
      for (let m = 0; m <= steps; m++) {
        const cur = getSample((m / steps) * 2 - 1);
        if (cur.bad) {
          if (prev && !prev.bad) {
            const b = bisect(prev, cur);
            if (b.pt !== prev) seg.push(b.pt);
            flush(b.clipEnd);
          }
        } else {
          if (prev && prev.bad) {
            const b = bisect(cur, prev);
            clippedStart = b.clipEnd;
            if (b.pt !== cur) seg.push(b.pt);
          } else if (!prev) {
            clippedStart = false;
          }
          seg.push(cur);
        }
        prev = cur;
      }
      flush(false);
    };

    const up = rig.upFactor;
    const stretchScale = clamp(Math.pow(28 / Math.max(rig.spineLen, 8), 0.25), 0.93, 1.13);
    const makeRingSampler = (center: Vec3, tangent: Vec3, upVec: Vec3, rad: number, arcRad: number) => {
      const baseUp = norm3(add3(upVec, tangent, -dot3(upVec, tangent)), v3(0, 1, 0));
      const sideAx = cross3(tangent, baseUp);
      return (u: number) => {
        const ang = u * arcRad;
        const norm = add3(v3(baseUp.x * Math.cos(ang), baseUp.y * Math.cos(ang), baseUp.z * Math.cos(ang)), sideAx, Math.sin(ang));
        return { p: add3(center, norm, rad), n: norm, t: tangent };
      };
    };

    // Back stripes
    for (const [u, w, arc] of [[0.24, 1.9, 2.05], [0.49, 1.55, 2.1], [0.74, 1.9, 2.05]] as const) {
      const center = sampleQuad3(rig.pelvis, rig.mid, rig.chest, u);
      const tang = norm3(
        sub3(sampleQuad3(rig.pelvis, rig.mid, rig.chest, Math.min(1, u + 0.05)), sampleQuad3(rig.pelvis, rig.mid, rig.chest, Math.max(0, u - 0.05))),
        v3(0, 0, 1),
      );
      const rPel = mix(14.8, 19, up) * stretchScale;
      const rM = mix(14.4, 19, up) * stretchScale;
      const rCh = mix(14.6, 16.4, up) * stretchScale;
      const rad = (1 - u) * (1 - u) * rPel + 2 * u * (1 - u) * rM + u * u * rCh;
      drawBand(makeRingSampler(center, tang, rig.backDir, rad, arc), w, 16, 4);
    }

    // Tail rings
    for (const tu of [2.5, 4.7, 6.9, 9.1]) {
      const idx = Math.floor(tu);
      const c = lerp3(rig.tail[idx], rig.tail[idx + 1], tu - idx);
      const tg = norm3(sub3(rig.tail[idx + 1], rig.tail[idx]), v3(0, 1, 0));
      const r = mix(rig.tailRadii[idx], rig.tailRadii[idx + 1], tu - idx);
      drawBand(makeRingSampler(c, tg, v3(0, CAT_SIN_EL, CAT_COS_EL), r, 1.75), 1.25, 10, 2);
    }

    // Forehead 'M' marks
    const hx = norm3(rig.headAxes.x, v3(1, 0, 0));
    const hy = norm3(rig.headAxes.y, v3(0, 1, 0));
    const hz = norm3(rig.headAxes.z, v3(0, 0, 1));
    const evalHeadPt = (phi: number, th: number) => {
      const sx = RIG_SKULL[0] * Math.sin(phi);
      const sy = RIG_SKULL[1] * Math.cos(phi) * Math.sin(th);
      const sz = RIG_SKULL[2] * Math.cos(phi) * Math.cos(th);
      const nx = sx / (RIG_SKULL[0] * RIG_SKULL[0]);
      const ny = sy / (RIG_SKULL[1] * RIG_SKULL[1]);
      const nz = sz / (RIG_SKULL[2] * RIG_SKULL[2]);
      return {
        p: rig.headPoint(sx, sy, sz),
        n: norm3(add3(add3(v3(hx.x * nx, hx.y * nx, hx.z * nx), hy, ny), hz, nz), hz),
      };
    };
    const drawHeadLine = (p0: number, t0: number, p1: number, t1: number, w: number) => {
      drawBand((u) => {
        const k = (u + 1) * 0.5;
        const a = evalHeadPt(mix(p0, p1, k), mix(t0, t1, k));
        const b = evalHeadPt(mix(p0, p1, k + 0.03), mix(t0, t1, k + 0.03));
        return { p: a.p, n: a.n, t: norm3(cross3(sub3(b.p, a.p), a.n), hx) };
      }, w, 10, 1.2);
    };
    drawHeadLine(0, 0.65, 0, 1.45, 1.5);
    drawHeadLine(0.28, 0.68, 0.31, 1.42, 1.35);
    drawHeadLine(-0.28, 0.68, -0.31, 1.42, 1.35);
    ctx.fill();
  }

  private renderFace(ctx: CanvasRenderingContext2D, rig: ResolvedCatRigData, pose: CatRigPose, palette: CatPalette, drawScale: number) {
    const minW = Math.max(0.95 / Math.max(0.3, drawScale), 0.7);
    const makeSurfaceDecal = (az: number, el: number) => {
      const ca = Math.cos(az);
      const sa = Math.sin(az);
      const ce = Math.cos(el);
      const se = Math.sin(el);
      const baseDir = v3(sa * ce, se, ca * ce);
      const invLen = 1 / Math.sqrt(
        (baseDir.x / RIG_SKULL[0]) ** 2 +
        (baseDir.y / RIG_SKULL[1]) ** 2 +
        (baseDir.z / RIG_SKULL[2]) ** 2,
      );
      const px = baseDir.x * invLen;
      const py = baseDir.y * invLen;
      const pz = baseDir.z * invLen;
      const normL = norm3(v3(px / (RIG_SKULL[0] * RIG_SKULL[0]), py / (RIG_SKULL[1] * RIG_SKULL[1]), pz / (RIG_SKULL[2] * RIG_SKULL[2])), baseDir);
      const tangU = norm3(v3(normL.z, 0, -normL.x), v3(1, 0, 0));
      const tangV = cross3(normL, tangU);

      return (u: number, v: number) => {
        let qx = px + tangU.x * u + tangV.x * v;
        let qy = py + tangU.y * u + tangV.y * v;
        let qz = pz + tangU.z * u + tangV.z * v;
        const proj = 1 / Math.sqrt(
          (qx / RIG_SKULL[0]) ** 2 +
          (qy / RIG_SKULL[1]) ** 2 +
          (qz / RIG_SKULL[2]) ** 2,
        );
        qx *= proj;
        qy *= proj;
        qz *= proj;
        const gx = qx / (RIG_SKULL[0] * RIG_SKULL[0]);
        const gy = qy / (RIG_SKULL[1] * RIG_SKULL[1]);
        const gz = qz / (RIG_SKULL[2] * RIG_SKULL[2]);
        const gMag = Math.hypot(gx, gy, gz) || 1;
        const wy = rig.headAxes.x.y * gx + rig.headAxes.y.y * gy + rig.headAxes.z.y * gz;
        const wz = rig.headAxes.x.z * gx + rig.headAxes.y.z * gy + rig.headAxes.z.z * gz;
        const facing = (wy * CAT_SIN_EL + wz * CAT_COS_EL) / gMag / 0.8;
        const wp = rig.headPoint(qx, qy, qz);
        const scr = projectIsoPoint(wp);
        return {
          x: scr.x,
          y: scr.y,
          facing,
          ok: facing > 0.06 && this.depthAt(scr.x, scr.y, 1 << PART_SKULL) < scr.depth + 0.3,
        };
      };
    };

    type DecalPt = { x: number; y: number; facing: number; ok: boolean };
    const strokeDecal = (pts: DecalPt[], closed: boolean, baseWidth: number) => {
      const len = pts.length;
      let facSum = 0;
      let okCnt = 0;
      for (const p of pts) {
        if (p.ok) {
          facSum += p.facing;
          okCnt++;
        }
      }
      if (okCnt < 2) return;
      ctx.lineWidth = Math.max(minW, baseWidth * (0.45 + 0.55 * clamp((facSum / okCnt) * 1.15, 0, 1)));
      ctx.beginPath();
      if (closed && okCnt === len) {
        pts.forEach((p, idx) => (idx ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
      } else {
        let start = 0;
        if (closed) while (start < len && pts[start].ok) start++;
        let drawing = false;
        for (let k = 0; k < len; k++) {
          const pt = pts[(start + k) % len];
          if (pt.ok) {
            if (drawing) ctx.lineTo(pt.x, pt.y);
            else {
              ctx.moveTo(pt.x, pt.y);
              drawing = true;
            }
          } else {
            drawing = false;
          }
        }
      }
      ctx.stroke();
    };

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const open = clamp(pose.eyes.open, 0, 1.25);
    const happy = clamp(pose.eyes.happy, 0, 1);
    const dizzy = clamp(pose.eyes.dizzy, 0, 1);

    for (const side of [1, -1] as const) {
      const decal = makeSurfaceDecal(
        side * RIG_EYE_AZ + clamp(pose.eyes.lookX, -1, 1) * 0.09,
        RIG_EYE_EL + clamp(pose.eyes.lookY, -1, 1) * 0.09,
      );
      const center = decal(0, 0);
      const fade = smoothstep(0.08, 0.26, center.facing);
      if (fade <= 0) continue;

      ctx.strokeStyle = palette.eye;
      if (dizzy > 0.5) {
        const pts: DecalPt[] = [];
        const steps = 30;
        const r = RIG_EYE_R + 0.5;
        for (let k = 0; k <= steps; k++) {
          const t = k / steps;
          const ang = t * TAU * 2.15 + pose.eyes.phase * side;
          const rad = r * (0.06 + 0.94 * t);
          pts.push(decal(Math.cos(ang) * rad * side, Math.sin(ang) * rad));
        }
        strokeDecal(pts, false, RIG_EYE_W * 0.92);
        continue;
      }

      const blinkMix = Math.max(happy, 1 - smoothstep(0.3, 0.55, open));
      const rScale = RIG_EYE_R * mix(1, 0.75, dizzy * 2);
      const clOpen = Math.min(open, 1);
      let topS = clOpen > 0.12 ? mix(0.3, 1, (clOpen - 0.12) / 0.88) : mix(-0.5, 0.3, clOpen / 0.12);
      let botS = mix(-0.5, -1, Math.min(1, clOpen / 0.3));
      const wince = 0.16 * smoothstep(0, 0.3, clOpen) * (1 - smoothstep(0.45, 0.95, clOpen)) * (1 - happy) * side;
      if (open > 1) {
        topS = open;
        botS = -open;
      }
      topS = mix(topS, 0.62, happy);
      botS = mix(botS, 0.62, happy);
      const eyeY = mix(mix(1.2, 0, clOpen), -2, happy);
      const pts: DecalPt[] = [];
      const steps = 26;
      for (let k = 0; k < steps; k++) {
        const ang = (k / steps) * TAU;
        const s = Math.sin(ang);
        pts.push(
          decal(
            Math.cos(ang) * rScale * mix(1, 1.04, Math.max(happy, 1 - clOpen)),
            eyeY + rScale * ((s > 0 ? topS * s : -botS * s) - (s > 0 ? wince * Math.cos(ang) * s : 0)),
          ),
        );
      }

      if (palette.pupil && blinkMix <= 0.5) {
        const vis = pts.filter((p) => p.ok);
        if (vis.length > 5) {
          ctx.fillStyle = palette.pupil;
          ctx.beginPath();
          vis.forEach((p, idx) => (idx ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
          ctx.closePath();
          ctx.fill();
        }
      }
      if (palette.pupil && palette.nose && blinkMix <= 0.45) {
        ctx.strokeStyle = palette.pupil;
        strokeDecal(pts, true, RIG_EYE_W * 1.55);
      }
      ctx.strokeStyle = palette.eye;
      strokeDecal(pts, true, RIG_EYE_W * (palette.nose ? 1.2 : 1) * mix(1, 1.12, happy));
      // Add crisp subtle arc call to guarantee circular pupil highlight on coat accents
      if (blinkMix <= 0.45 && center.ok) {
        ctx.fillStyle = palette.pupil ? 'rgba(255,255,255,0.88)' : palette.eye;
        ctx.beginPath();
        ctx.arc(center.x - 1.1, center.y - 1.2, palette.pupil ? 1.15 : 0.75, 0, TAU);
        if (palette.pupil) ctx.fill();
      }
    }

    // Pink nose leather (Tuxedo & Calico) centered below eyes on upper whisker pads
    if (palette.nose) {
      const nDecal = makeSurfaceDecal(0, -0.15);
      const nCenter = nDecal(0, 0);
      if (nCenter.facing > 0.08 && nCenter.ok) {
        const noseShape: ReadonlyArray<readonly [number, number]> = [
          [0, 1.25],
          [2.35, 1.05],
          [2.65, 0.20],
          [1.35, -0.95],
          [0, -1.55],
          [-1.35, -0.95],
          [-2.65, 0.20],
          [-2.35, 1.05],
        ];
        const okNose = noseShape.map(([u, v]) => nDecal(u, v)).filter((p) => p.ok);
        if (okNose.length >= 4) {
          ctx.fillStyle = palette.nose;
          ctx.beginPath();
          okNose.forEach((p, idx) => (idx ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    // Open mouth when meowing
    const mOpen = clamp(pose.mouth.open, 0, 1.15);
    if (mOpen > 0.04) {
      const mDecal = makeSurfaceDecal(0, -0.3);
      const mCenter = mDecal(0, 0);
      if (mCenter.facing > 0.06) {
        const rx = mix(2.8, 7.6, Math.sqrt(Math.min(1, mOpen)));
        const ry = 12 * mOpen;
        const mPts: DecalPt[] = [];
        for (let k = 0; k < 20; k++) {
          const ang = (k / 20) * TAU;
          const s = Math.sin(ang);
          mPts.push(mDecal(Math.cos(ang) * rx * (s < 0 ? 1 - 0.1 * s * s : 1), 3.0 - 1.5 * mOpen + s * (s > 0 ? 2.1 * mOpen : ry)));
        }
        const okPts = mPts.filter((p) => p.ok);
        if (okPts.length >= 3) {
          ctx.fillStyle = palette.mouth;
          ctx.beginPath();
          okPts.forEach((p, idx) => (idx ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    ctx.restore();
  }

  render(
    rc: EffectRenderContext,
    x: number,
    y: number,
    rigScale: number,
    pose: CatRigPose,
    coatId: CursorPetCoat,
    extras: CatRenderExtras,
  ): Vec3 {
    const palette = resolveFluidCatPalette(coatId, rc);
    const rig = solveCatRig(pose);
    this.buildBlobs(rig, pose);

    const ctx = rc.ctx;
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.translate(x, y);
    ctx.scale(rigScale, rigScale);

    // 1. Ground Shadow under feet (runs BEFORE fillBlobHulls so shadow doesn't overwrite 3D hullSup)
    this.renderShadow(ctx, pose);

    const renderPawImpact = (layer: 'back' | 'front') => {
      if (extras.swatImpactAlpha <= 0.01) return;
      const fwd = rig.xfDir({ x: 0, y: 0, z: 1 });
      const drawFront = fwd.z > 0.1;
      if ((layer === 'front') !== drawFront) return;
      const frontL = rig.legs[0];
      const frontR = rig.legs[1];
      const anchor = extras.isDoubleSwat && frontL && frontR
        ? lerp3(frontL.foot, frontR.foot, 0.5)
        : (extras.swatSide > 0 ? frontL : frontR)?.foot;
      if (!anchor) return;
      const b = extras.swatImpactAlpha;
      const rootY = pose.root.y;
      const innerR = (extras.isDoubleSwat ? 17 : 11) + (1 - b) * 7;
      const rayLen = (3 + 5 * b) * (extras.isDoubleSwat ? 1.15 : 1);
      const heading = Math.atan2(fwd.x, fwd.z);
      ctx.save();
      ctx.globalAlpha = clamp(b * 1.8, 0, 1);
      ctx.lineCap = 'round';
      for (const pass of [0, 1] as const) {
        ctx.beginPath();
        for (let d = -2; d <= 2; d++) {
          const ang = heading + d * 0.62;
          const segScale = d & 1 ? 0.6 : 1;
          const sx = Math.sin(ang);
          const cz = Math.cos(ang);
          ctx.moveTo(anchor.x + sx * innerR, (anchor.z + cz * innerR) * CAT_SIN_EL - rootY * CAT_COS_EL);
          ctx.lineTo(
            anchor.x + sx * (innerR + rayLen * segScale),
            (anchor.z + cz * (innerR + rayLen * segScale)) * CAT_SIN_EL - rootY * CAT_COS_EL,
          );
        }
        ctx.strokeStyle = pass === 0 ? '#f6f6f3' : '#2b2b2b';
        ctx.lineWidth = pass === 0 ? 3.2 : 2.0;
        ctx.stroke();
      }
      ctx.restore();
    };

    renderPawImpact('back');

    // 2. Compute 3D ellipsoid support hulls & smooth-blended SDF across body, legs, skull, ears, tail
    this.fillBlobHulls();
    this.composeSdf(rig, pose);

    // 3. Light-mode ultra-subtle paper boundary
    if (rc.effectiveTheme === 'light') {
      ctx.fillStyle = '#c7cbd3';
      this.traceSmoothLoops(ctx, this.extractContours(this.mergedGrid, RIG_OUTLINE + 0.55, 6));
      ctx.fill();
    }

    // 4. Unified Vinyl Sticker White Contour
    ctx.fillStyle = '#f6f6f3';
    this.traceSmoothLoops(ctx, this.extractContours(this.mergedGrid, RIG_OUTLINE, 6));
    ctx.fill();

    // 5. Solid Continuous Fur Fill
    const furContours = this.extractContours(this.mergedGrid, 0, 1);
    ctx.fillStyle = palette.fur;
    this.traceSmoothLoops(ctx, furContours);
    ctx.fill();

    // 6. Clipped Coat Markings (Tuxedo / Calico / Orange / Accent)
    if (coatId === 'tuxedo' || coatId === 'calico') {
      ctx.save();
      if (typeof ctx.clip === 'function') {
        ctx.clip();
      }
      this.renderCoatMarkings(ctx, rig, coatId);
      if (palette.earInner) {
        const fwdNorm = norm3(rig.headAxes.z, v3(0, 0, 1));
        if (fwdNorm.y * CAT_SIN_EL + fwdNorm.z * CAT_COS_EL > 0.16) {
          for (const [partBit, earSide, earPose] of [
            [PART_EAR_L, 1, pose.earL],
            [PART_EAR_R, -1, pose.earR],
          ] as const) {
            const slBot = computeEarSlice(earSide, earPose, 19);
            const slMid = computeEarSlice(earSide, earPose, 11);
            const slTop = computeEarSlice(earSide, earPose, 5);
            const innerInX = slBot.hw * 0.48 * -earSide;
            const p0 = rig.headPoint(slBot.x + innerInX * 0.35, slBot.y + 1.5, slBot.z + slBot.th * 0.45);
            const p1 = rig.headPoint(slBot.x - innerInX * 0.45, slBot.y + 1.2, slBot.z + slBot.th * 0.42);
            const p2 = rig.headPoint(slMid.x - slMid.hw * 0.32 * earSide, slMid.y, slMid.z + slMid.th * 0.46);
            const p3 = rig.headPoint(slTop.x, slTop.y, slTop.z + slTop.th * 0.36);
            const p4 = rig.headPoint(slMid.x + slMid.hw * 0.22 * earSide, slMid.y, slMid.z + slMid.th * 0.46);
            const midScr = projectIsoPoint(lerp3(p0, p3, 0.45));
            const earMask = (1 << PART_SKULL) | (1 << PART_EAR_L) | (1 << PART_EAR_R);
            if (this.depthAt(midScr.x, midScr.y, earMask | (1 << partBit)) <= midScr.depth + 1.5) {
              const q0 = projectIsoPoint(p0);
              const q1 = projectIsoPoint(p1);
              const q2 = projectIsoPoint(p2);
              const q3 = projectIsoPoint(p3);
              const q4 = projectIsoPoint(p4);
              ctx.fillStyle = palette.earInner;
              ctx.beginPath();
              ctx.moveTo(q0.x, q0.y);
              ctx.quadraticCurveTo(q1.x, q1.y, q2.x, q2.y);
              ctx.quadraticCurveTo(q3.x, q3.y, q4.x, q4.y);
              ctx.closePath();
              ctx.fill();
            }
          }
        }
      }
      ctx.restore();
    } else if (palette.stripe) {
      ctx.save();
      if (typeof ctx.clip === 'function') {
        ctx.clip();
      }
      this.renderTabbyStripes(ctx, rig, palette);
      ctx.restore();
    }

    // 7. 3D Projected Ringed Eyes + Nose + Mouth + Subtle Depth Overlap Rim
    this.renderFace(ctx, rig, pose, palette, rigScale);
    this.renderInteriorRims(ctx, rig, palette, rigScale, coatId);

    // 8. World/Screen Interaction & Motion FX anchored in Rig Space
    const waistScr = projectIsoPoint(rig.mid);
    renderPawImpact('front');

    // Gentle Shake Wiggle Arcs
    if (extras.shakeArcAlpha > 0.15) {
      ctx.save();
      ctx.globalAlpha = extras.shakeArcAlpha;
      ctx.strokeStyle = rc.effectiveTheme === 'light' ? 'rgba(51, 65, 85, 0.72)' : 'rgba(241, 245, 249, 0.78)';
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      for (const side of [-1, 1] as const) {
        const a0 = side > 0 ? -0.5 : Math.PI - 0.5;
        ctx.beginPath();
        ctx.arc(waistScr.x + side * 30, waistScr.y - 6, 8.5, a0, a0 + 1.0, false);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Orbiting Dizzy Stars above Head
    if (extras.dizzyStarAlpha > 0.05) {
      const headScr = projectIsoPoint(rig.head);
      ctx.save();
      ctx.globalAlpha = extras.dizzyStarAlpha;
      ctx.fillStyle = palette.eye;
      for (let i = 0; i < 3; i++) {
        const ang = extras.dizzyStarPhase + (i * TAU) / 3;
        const sx = headScr.x + Math.cos(ang) * 23;
        const sy = headScr.y - 24 + Math.sin(ang) * 6.5;
        const sr = 5.4;
        ctx.beginPath();
        ctx.moveTo(sx, sy - sr);
        ctx.quadraticCurveTo(sx, sy, sx + sr, sy);
        ctx.quadraticCurveTo(sx, sy, sx, sy + sr);
        ctx.quadraticCurveTo(sx, sy, sx - sr, sy);
        ctx.quadraticCurveTo(sx, sy, sx, sy - sr);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // Playful "MEOW!" Comic Thought Bubble cleanly above ears with generous text padding
    if (extras.meowMix > 0.12) {
      const headScr = projectIsoPoint(rig.head);
      const earLT = projectIsoPoint(rig.earL.tip);
      const earRT = projectIsoPoint(rig.earR.tip);
      const topClearY = Math.min(headScr.y - 26, earLT.y, earRT.y) - 6;
      const pop = 0.78 + 0.22 * extras.meowMix;
      const fontSize = Math.round(16 * pop);
      ctx.save();
      ctx.globalAlpha = clamp(extras.meowMix * 1.15, 0, 1) * Math.max(0.85, rc.alphaFactor);
      ctx.font = `800 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
      const measuredW = typeof ctx.measureText === 'function' ? ctx.measureText('MEOW!').width : 0;
      const pillRx = Math.max(46 * pop, (measuredW > 0 ? measuredW * 0.5 : 32 * pop) + 14 * pop);
      const pillRy = 14.5 * pop;

      const viewMinX = (8 - x) / rigScale + pillRx;
      const viewMaxX = (rc.width - 8 - x) / rigScale - pillRx;
      const viewMinY = (8 - y) / rigScale + pillRy;
      const bx = clamp(headScr.x - 10, viewMinX, Math.max(viewMinX, viewMaxX));
      const by = Math.max(viewMinY, topClearY - 24 * pop - extras.meowMix * 4);
      const dot1Y = by + pillRy + 4.5 * pop;
      const dot2Y = dot1Y + 7.5 * pop;
      const dotX = mix(headScr.x, bx, 0.55);

      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#18181b';
      ctx.lineWidth = 2.2;

      ctx.beginPath();
      ctx.ellipse(lerp3(v3(headScr.x, 0, 0), v3(dotX, 0, 0), 0.35).x, dot2Y, 2.5 * pop, 2.1 * pop, 0, 0, TAU);
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.ellipse(dotX, dot1Y, 3.8 * pop, 3.0 * pop, 0, 0, TAU);
      ctx.fill();
      ctx.stroke();

      // Superellipse cloud pill (taller corners than pure ellipse so 'M' and '!' never kiss the border)
      ctx.beginPath();
      const segs = 40;
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * TAU;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const px = bx + Math.sign(ca) * Math.pow(Math.abs(ca), 0.78) * pillRx;
        const py = by + Math.sign(sa) * Math.pow(Math.abs(sa), 0.84) * pillRy;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#18181b';
      ctx.fillText('MEOW!', bx, by + 0.6);
      ctx.restore();
    }

    ctx.restore();
    return rig.head;
  }
}
