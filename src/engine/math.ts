// Minimal rigid-transform maths for track layout.
// App coordinates: right-handed, Y up. Units are LDraw units (LDU): 1 stud = 20 LDU, 1 brick = 24 LDU, 1 plate = 8 LDU.

export type Vec3 = [number, number, number];

/** 3x3 rotation, row-major. */
export type Mat3 = [number, number, number, number, number, number, number, number, number];

export interface Transform {
  r: Mat3;
  t: Vec3;
}

export const LDU_PER_STUD = 20;
export const LDU_PER_BRICK = 24;
export const LDU_PER_PLATE = 8;
export const METRES_PER_LDU = 0.0004;

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const normalize = (a: Vec3): Vec3 => {
  const l = length(a);
  return l === 0 ? [0, 0, 0] : scale(a, 1 / l);
};
export const lerp = (a: Vec3, b: Vec3, u: number): Vec3 => add(a, scale(sub(b, a), u));

export const IDENTITY: Transform = { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };

export function mulMat(a: Mat3, b: Mat3): Mat3 {
  const o: Mat3 = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
  return o;
}

export function transpose(a: Mat3): Mat3 {
  return [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
}

export function mulVec(a: Mat3, v: Vec3): Vec3 {
  return [
    a[0] * v[0] + a[1] * v[1] + a[2] * v[2],
    a[3] * v[0] + a[4] * v[1] + a[5] * v[2],
    a[6] * v[0] + a[7] * v[1] + a[8] * v[2],
  ];
}

export function compose(a: Transform, b: Transform): Transform {
  return { r: mulMat(a.r, b.r), t: add(mulVec(a.r, b.t), a.t) };
}

export function invert(a: Transform): Transform {
  const rt = transpose(a.r);
  return { r: rt, t: scale(mulVec(rt, a.t), -1) };
}

export const applyPoint = (a: Transform, p: Vec3): Vec3 => add(mulVec(a.r, p), a.t);
export const applyDir = (a: Transform, d: Vec3): Vec3 => mulVec(a.r, d);

/** Build a frame whose local +X is `fwd`, local +Y is `up`, local +Z is fwd × up. */
export function frameFrom(pos: Vec3, fwd: Vec3, up: Vec3): Transform {
  const f = normalize(fwd);
  // Gram-Schmidt so slightly inconsistent input still yields a rotation.
  const u = normalize(sub(up, scale(f, dot(up, f))));
  const z = cross(f, u);
  // Columns are the local axes expressed in world coordinates.
  return { r: [f[0], u[0], z[0], f[1], u[1], z[1], f[2], u[2], z[2]], t: pos };
}

export const forwardOf = (a: Transform): Vec3 => [a.r[0], a.r[3], a.r[6]];
export const upOf = (a: Transform): Vec3 => [a.r[1], a.r[4], a.r[7]];
export const sideOf = (a: Transform): Vec3 => [a.r[2], a.r[5], a.r[8]];

/** Rotation by angle about local +Y. */
/** Rotation about local Z (the side axis): positive tips the nose up. */
export function rotZ(angle: number): Transform {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { r: [c, -s, 0, s, c, 0, 0, 0, 1], t: [0, 0, 0] };
}

export function rotY(angle: number): Transform {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { r: [c, 0, s, 0, 1, 0, -s, 0, c], t: [0, 0, 0] };
}

/** Angle in radians between two unit vectors. */
export function angleBetween(a: Vec3, b: Vec3): number {
  return Math.acos(Math.max(-1, Math.min(1, dot(normalize(a), normalize(b)))));
}

/** LDraw uses -Y up. Rotating 180° about X keeps the coordinate system right-handed. */
export const fromLDraw = (v: Vec3): Vec3 => [v[0], -v[1], -v[2]];
export const toLDraw = fromLDraw;

export const smoothstep = (u: number): number => u * u * (3 - 2 * u);
