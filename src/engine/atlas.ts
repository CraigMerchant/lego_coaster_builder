// Turns a real roller coaster's track layout from ThemePark Atlas into a LEGO layout.
//
// ThemePark Atlas traces track from OpenStreetMap (© OpenStreetMap contributors, ODbL 1.0) and keeps
// it as polyline6 lines with marked sections (station, lift hill, launch, brakes). Here we:
//   1. join the lines into one circuit and decide which way the train runs,
//   2. trace the plan with straights and 90° curves (LEGO track only turns in right angles),
//   3. close it back to the station with a short search,
//   4. give it height by swapping pieces for ones with the same footprint: ramps and steep track
//      for straights, descending curves for right turns, chain lift on the lift,
//   5. repair what the test run or the clash check finds: drive wheels where the train would stall,
//      and moving drops so crossing track has room.

import {
  computeLayout,
  findCollisions,
  type Layout,
  type PlacedPiece,
} from "./layout";
import { DEFAULT_PARAMS, simulate } from "./sim";
import type { TrackStyle } from "./style";
import { heightAt, type HeightProfile } from "./profile";

export interface AtlasRide {
  id: string;
  name: string;
  park: string;
  country?: string | null;
  heightM?: number | null;
  dropM?: number | null;
  lengthM?: number | null;
  inversions?: number | null;
  type?: string | null;
  multiTrack?: boolean;
  lines: string[];
  sections: { kind: string; line: number }[];
  layers?: { line: number; layer: number }[];
}

export interface AtlasCatalog {
  source: string;
  attribution: string;
  rides: AtlasRide[];
}

export interface ImportResult {
  layout: Layout;
  /** Studs per metre used for the plan. */
  scale: number;
  /** Plain-language notes on what was simplified. */
  notes: string[];
  closed: boolean;
  collisions: number;
  completes: boolean;
  /** Set when the heights came from a recorded profile. */
  profileFit?: ProfileComparison;
  /** How far the LEGO heights are from the recording on average (root mean square), metres. */
  fitError?: number;
}

export interface ProfileComparison {
  source: string;
  url: string;
  /** [metres along the track, metres above the station]. */
  real: [number, number][];
  /** The LEGO version's heights in the same real metres. */
  lego: [number, number][];
}

type V2 = [number, number];

// ---------- 1. Geometry from ThemePark Atlas --------------------------------------------------

export function decodePolyline(s: string, precision = 6): V2[] {
  const out: V2[] = [];
  let i = 0;
  let lat = 0;
  let lng = 0;
  const f = 10 ** precision;
  while (i < s.length) {
    for (let which = 0; which < 2; which++) {
      let shift = 0;
      let res = 0;
      let b: number;
      do {
        b = s.charCodeAt(i++) - 63;
        res |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20 && i < s.length);
      const d = res & 1 ? ~(res >> 1) : res >> 1;
      if (which === 0) lat += d;
      else lng += d;
    }
    out.push([lat / f, lng / f]);
  }
  return out;
}

const dist = (a: V2, b: V2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function polyLength(p: V2[]): number {
  let L = 0;
  for (let i = 1; i < p.length; i++) L += dist(p[i - 1], p[i]);
  return L;
}

interface Circuit {
  /** Points in metres, x east, y north, in ride order, closed (last joins first). */
  pts: V2[];
  /** Section kind at each point ('' for none). */
  kind: string[];
}

/** Joins a ride's lines into the longest closed circuit (dropping spurs such as storage tracks). */
export function rideCircuit(ride: AtlasRide): Circuit | null {
  const latlon = ride.lines
    .map((l) => decodePolyline(l))
    .filter((l) => l.length >= 2);
  if (!latlon.length) return null;
  const all = latlon.flat();
  const lat0 = all.reduce((a, p) => a + p[0], 0) / all.length;
  const lon0 = all.reduce((a, p) => a + p[1], 0) / all.length;
  const kx = Math.cos((lat0 * Math.PI) / 180) * 111320;
  const lines: V2[][] = latlon.map((l) =>
    l.map(([la, lo]) => [(lo - lon0) * kx, (la - lat0) * 110540] as V2),
  );
  const kindOf = new Map<number, string>();
  for (const s of ride.sections) {
    const prev = kindOf.get(s.line);
    // Lift and launch win over the rest.
    if (!prev || s.kind === "lift_hill" || s.kind === "launch_straight")
      kindOf.set(s.line, s.kind);
  }

  // Nodes: line ends within 2 m of each other.
  const nodes: V2[] = [];
  const nodeOf = (p: V2) => {
    for (let i = 0; i < nodes.length; i++) if (dist(nodes[i], p) < 6) return i;
    nodes.push(p);
    return nodes.length - 1;
  };
  const edges = lines.map((l, i) => ({
    i,
    a: nodeOf(l[0]),
    b: nodeOf(l[l.length - 1]),
    len: polyLength(l),
  }));
  // Longest cycle by depth-first search over edges, with a step budget.
  const adj = new Map<number, typeof edges>();
  for (const e of edges) {
    if (e.a === e.b) continue;
    adj.set(e.a, [...(adj.get(e.a) ?? []), e]);
    adj.set(e.b, [...(adj.get(e.b) ?? []), e]);
  }
  // A line that closes on itself is a circuit on its own.
  let best: { edges: { i: number; rev: boolean }[]; len: number } = {
    edges: [],
    len: 0,
  };
  for (const e of edges)
    if (e.a === e.b && e.len > best.len)
      best = { edges: [{ i: e.i, rev: false }], len: e.len };
  let budget = 200000;
  const used = new Set<number>();
  const visit = (
    start: number,
    node: number,
    path: { i: number; rev: boolean }[],
    len: number,
  ) => {
    if (budget-- <= 0) return;
    for (const e of adj.get(node) ?? []) {
      if (used.has(e.i)) continue;
      const next = e.a === node ? e.b : e.a;
      const step = { i: e.i, rev: e.a !== node };
      if (next === start) {
        if (len + e.len > best.len)
          best = { edges: [...path, step], len: len + e.len };
        continue;
      }
      if (
        path.some((p) => {
          const ed = edges[p.i];
          return (p.rev ? ed.a : ed.b) === next;
        })
      )
        continue;
      used.add(e.i);
      visit(start, next, [...path, step], len + e.len);
      used.delete(e.i);
    }
  };
  for (const e of edges) {
    if (e.a === e.b || budget <= 0) continue;
    used.add(e.i);
    visit(e.a, e.b, [{ i: e.i, rev: false }], e.len);
    used.delete(e.i);
  }
  if (!best.edges.length) {
    // No closed loop (gaps in the mapping): chain the lines end to end, nearest first.
    const left = new Set(lines.map((_, i) => i));
    let curI = lines.reduce(
      (m, l, i) => (polyLength(l) > polyLength(lines[m]) ? i : m),
      0,
    );
    left.delete(curI);
    const chain = [{ i: curI, rev: false }];
    let end = lines[curI][lines[curI].length - 1];
    while (left.size) {
      let bestI = -1;
      let bestRev = false;
      let bestD = Infinity;
      for (const i of left) {
        const l = lines[i];
        const d0 = dist(end, l[0]);
        const d1 = dist(end, l[l.length - 1]);
        if (d0 < bestD) [bestD, bestI, bestRev] = [d0, i, false];
        if (d1 < bestD) [bestD, bestI, bestRev] = [d1, i, true];
      }
      if (bestD > 40) break;
      left.delete(bestI);
      chain.push({ i: bestI, rev: bestRev });
      const l = lines[bestI];
      end = bestRev ? l[0] : l[l.length - 1];
    }
    const total = chain.reduce((a, c) => a + polyLength(lines[c.i]), 0);
    if (dist(end, lines[chain[0].i][0]) > Math.max(40, total * 0.15))
      return null;
    best = { edges: chain, len: total };
  }
  const pts: V2[] = [];
  const kind: string[] = [];
  for (const { i, rev } of best.edges) {
    const l = rev ? [...lines[i]].reverse() : lines[i];
    l.forEach((p, k) => {
      if (k === 0 && pts.length) return;
      pts.push(p);
      kind.push(kindOf.get(i) ?? "");
    });
  }
  if (pts.length > 2 && dist(pts[0], pts[pts.length - 1]) < 2) {
    pts.pop();
    kind.pop();
  }
  return { pts, kind };
}

// ---------- 2. Ride order and start --------------------------------------------------------

/** Resamples a closed polyline every `step` metres. */
function resample(c: Circuit, step: number): Circuit {
  const n = c.pts.length;
  const out: V2[] = [];
  const kind: string[] = [];
  let carry = 0;
  for (let i = 0; i < n; i++) {
    const a = c.pts[i];
    const b = c.pts[(i + 1) % n];
    const L = dist(a, b);
    let d = carry;
    while (d < L) {
      const t = d / L;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      kind.push(c.kind[i]);
      d += step;
    }
    carry = d - L;
  }
  return { pts: out, kind };
}

function reverse(c: Circuit): Circuit {
  return { pts: [...c.pts].reverse(), kind: [...c.kind].reverse() };
}

function rotate(c: Circuit, k: number): Circuit {
  return {
    pts: [...c.pts.slice(k), ...c.pts.slice(0, k)],
    kind: [...c.kind.slice(k), ...c.kind.slice(0, k)],
  };
}

const isClimb = (k: string) => k === "lift_hill" || k === "launch_straight";

/** Index of the straightest stretch of about `len` samples: a stand-in for an unmarked lift. */
function straightestRun(c: Circuit, len: number): number {
  const n = c.pts.length;
  let best = 0;
  let bestScore = -Infinity;
  for (let i = 0; i < n; i++) {
    const a = c.pts[i];
    const b = c.pts[(i + len) % n];
    let path = 0;
    for (let k = 0; k < len; k++)
      path += dist(c.pts[(i + k) % n], c.pts[(i + k + 1) % n]);
    const score = dist(a, b) / Math.max(1e-6, path);
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

/**
 * Puts the circuit in ride order starting at the station. With a marked station and lift, the
 * direction is the one where the lift comes soon after the station. Without a station, the station
 * goes just before the first lift; without a lift, the lift is the straightest stretch.
 */
function orient(
  c0: Circuit,
  step: number,
  scale: number,
  heightM: number,
  /** From a recording: how long the lift is and how far after the station it starts, metres. */
  liftHint?: { lengthM: number; startM: number },
): { c: Circuit; notes: string[] } {
  const notes: string[] = [];
  let c = c0;
  const hasLift = c.kind.some(isClimb);
  const stationAt = (cc: Circuit) => cc.kind.findIndex((k) => k === "station");
  if (!hasLift) {
    // Long enough for a lift of a few pieces at this scale.
    // A chain lift climbs at roughly 30–40°, so its length is about 1.7 times the ride's height.
    const len = Math.max(
      4,
      Math.round(
        (liftHint
          ? Math.max(liftHint.lengthM, 72 / scale)
          : Math.max(40, 72 / scale, Math.min(160, heightM * 1.7))) / step,
      ),
    );
    const i = straightestRun(c, len);
    c = {
      pts: c.pts,
      kind: c.kind.map((k, j) =>
        (j - i + c.pts.length) % c.pts.length < len ? "lift_hill" : k,
      ),
    };
    notes.push(
      liftHint
        ? "The lift isn’t marked on the map, so it goes on the straightest stretch as long as the recorded one."
        : "The lift isn’t marked, so it goes on the straightest stretch of track.",
    );
  }
  // Direction: the lift should come soon after the station.
  const gap = (cc: Circuit) => {
    const s = stationAt(cc);
    if (s < 0) return 0;
    const n = cc.pts.length;
    for (let k = 0; k < n; k++)
      if (isClimb(cc.kind[(s + k) % n]) && cc.kind[(s + k) % n] !== "station")
        return k;
    return n;
  };
  if (stationAt(c) >= 0 && gap(reverse(c)) < gap(c)) c = reverse(c);
  let s = stationAt(c);
  if (s >= 0) {
    // Start at the end of the station run, so the LEGO station (two straights) sits on it.
    const n = c.pts.length;
    let e = s;
    while (c.kind[(e + 1) % n] === "station" && (e + 1) % n !== s)
      e = (e + 1) % n;
    s = (e - Math.round(32 / step) + n) % n;
  } else {
    const n = c.pts.length;
    // The start of the first lift run (it may wrap past index 0).
    let lift = c.kind.findIndex(
      (k, j) => isClimb(k) && !isClimb(c.kind[(j - 1 + n) % n]),
    );
    if (lift < 0) lift = 0;
    s = (lift - Math.round(Math.max(40, liftHint?.startM ?? 0) / step) + n) % n;
    notes.push(
      liftHint
        ? "The station isn’t marked on the map, so it goes where the recording puts it before the lift."
        : "The station isn’t marked, so it goes just before the lift.",
    );
  }
  return { c: rotate(c, s), notes };
}

// ---------- 3. Plan tracing -----------------------------------------------------------------

/** Plan moves: straights, 90° turns, and O, a standard 10303 loop (it comes out 8 studs to the right). */
export type Plan = "S16" | "S8" | "L" | "R" | "O";

export interface State {
  x: number;
  z: number;
  h: number; // heading: 0 +x, 1 -z (left), 2 -x, 3 +z
}

const DIRS: V2[] = [
  [1, 0],
  [0, -1],
  [-1, 0],
  [0, 1],
];

export function step(s: State, p: Plan): State {
  const [fx, fz] = DIRS[s.h];
  const [lx, lz] = DIRS[(s.h + 1) % 4];
  switch (p) {
    case "S16":
      return { x: s.x + fx * 16, z: s.z + fz * 16, h: s.h };
    case "S8":
      return { x: s.x + fx * 8, z: s.z + fz * 8, h: s.h };
    case "L":
      return {
        x: s.x + fx * 12 + lx * 12,
        z: s.z + fz * 12 + lz * 12,
        h: (s.h + 1) % 4,
      };
    case "R":
      return {
        x: s.x + fx * 12 - lx * 12,
        z: s.z + fz * 12 - lz * 12,
        h: (s.h + 3) % 4,
      };
    case "O":
      return { x: s.x - lx * 8, z: s.z - lz * 8, h: s.h };
  }
}

const planLength = (p: Plan) =>
  p === "S16" ? 16 : p === "S8" ? 8 : p === "O" ? 72 : 18.85;

/** Built pieces a plan piece becomes: a straight 16 on a steep run is two steep pieces, a loop four quarters. */
const piecesOf = (p: Plan, r: Role) =>
  p === "O"
    ? 4
    : (r.t === "liftSteep" || r.t === "dropSteep" || r.t === "hillSteep") &&
        p === "S16"
      ? 2
      : 1;

/** Points along a plan piece, for the overlap check. */
export function stepPoints(s: State, p: Plan): V2[] {
  const out: V2[] = [];
  const e = step(s, p);
  if (p === "O") {
    // The loop's ground track runs ahead and back over itself; on the plan it takes the spot ahead
    // (the 3D clash check covers the parts overhead).
    const [fx, fz] = DIRS[s.h];
    const [lx, lz] = DIRS[(s.h + 1) % 4];
    return [
      [s.x + fx * 10 - lx * 2, s.z + fz * 10 - lz * 2],
      [s.x + fx * 14 - lx * 4, s.z + fz * 14 - lz * 4],
      [e.x, e.z],
    ];
  }
  const n = p === "S8" ? 2 : 4;
  for (let k = 1; k <= n; k++) {
    if (p === "S16" || p === "S8")
      out.push([s.x + ((e.x - s.x) * k) / n, s.z + ((e.z - s.z) * k) / n]);
    else {
      const a = (k / n) * (Math.PI / 2);
      const [fx, fz] = DIRS[s.h];
      const [lx, lz] = DIRS[(s.h + 1) % 4];
      const sgn = p === "L" ? 1 : -1;
      const f = 12 * Math.sin(a);
      const l = sgn * 12 * (1 - Math.cos(a));
      out.push([s.x + fx * f + lx * l, s.z + fz * f + lz * l]);
    }
  }
  return out;
}

interface Target {
  pts: V2[]; // studs, in LEGO plan axes (x, z)
  cum: number[];
  kind: string[];
  length: number;
  /**
   * With a recorded profile: how steeply the real ride drops at a distance along the plan (0 to 1),
   * and which turn can't drop there ("L" normally; "R" when the plan will be mirrored).
   */
  drop?: { at: (d: number) => number; noDropTurn: Plan };
}

function targetAt(t: Target, d: number): { p: V2; dir: V2; kind: string } {
  const L = t.length;
  const dd = Math.min(Math.max(d, 0), L - 1e-6);
  let i = 0;
  let lo = 0;
  let hi = t.cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (t.cum[mid] <= dd) lo = mid;
    else hi = mid - 1;
  }
  i = Math.min(lo, t.pts.length - 2);
  const a = t.pts[i];
  const b = t.pts[i + 1];
  const seg = t.cum[i + 1] - t.cum[i] || 1;
  const u = (dd - t.cum[i]) / seg;
  const dir: V2 = [(b[0] - a[0]) / seg, (b[1] - a[1]) / seg];
  return {
    p: [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u],
    dir,
    kind: t.kind[i],
  };
}

/** Plan-level search for a few pieces that end exactly at the station, avoiding existing track. */
export function closePlan(
  from: State,
  used: Map<string, number>,
  maxPieces = 16,
): Plan[] | null {
  const goal = (s: State) => s.x === 0 && s.z === 0 && s.h === 0;
  const key = (s: State) => `${s.x},${s.z},${s.h}`;
  const moves: Plan[] = ["S16", "S8", "L", "R"];
  // Best-first on pieces + distance estimate, with a binary heap.
  const h = (s: State) => (Math.abs(s.x) + Math.abs(s.z)) / 16;
  type Node = { s: State; path: Plan[]; f: number; g: number };
  const heap: Node[] = [];
  const push = (n: Node) => {
    heap.push(n);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p].f <= heap[i].f) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = (): Node => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l].f < heap[m].f) m = l;
        if (r < heap.length && heap[r].f < heap[m].f) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  push({ s: from, path: [], f: h(from), g: 0 });
  const seen = new Map<string, number>([[key(from), 0]]);
  let expanded = 0;
  while (heap.length && expanded < 60000) {
    const cur = pop();
    expanded++;
    if (goal(cur.s) && cur.path.length) return cur.path;
    if (cur.path.length >= maxPieces) continue;
    // Cells of the closing stretch so far (bar its last piece), which it mustn't cross.
    let mine: Set<string> | null = null;
    if (cur.path.length > 1) {
      mine = new Set<string>();
      let st = from;
      for (const q of cur.path.slice(0, -1)) {
        for (const pt of stepPoints(st, q)) mine.add(cellKey(pt));
        st = step(st, q);
      }
    }
    for (const m of moves) {
      const n = step(cur.s, m);
      const pts = stepPoints(cur.s, m);
      const end = goal(n);
      // Don't run over track that's already there (the last point may be the station itself).
      let over = end ? 0 : overlapCost(used, cur.s, m);
      // The closing stretch mustn't cross itself either.
      if (!end && mine && pts.some((pt) => mine!.has(cellKey(pt)))) over += 3000;
      const g = cur.g + 1 + over / 100;
      const kk = key(n);
      if ((seen.get(kk) ?? Infinity) <= g) continue;
      seen.set(kk, g);
      push({ s: n, path: [...cur.path, m], f: g + h(n) * 1.2, g });
    }
  }
  return null;
}

const CELL = 6;

/** Cost of laying a piece over cells already used: small for a crossing, large for running along. */
function overlapCost(
  used: Map<string, number>,
  st: State,
  p: Plan,
  at = Infinity,
): number {
  const pts = stepPoints(st, p);
  let cost = 0;
  pts.forEach((q, k) => {
    const prev: V2 = k ? pts[k - 1] : [st.x, st.z];
    const axis = Math.abs(q[0] - prev[0]) >= Math.abs(q[1] - prev[1]) ? 1 : 2;
    const v = used.get(cellKey(q));
    if (v === undefined) return;
    // Track laid only a few pieces ago can't be far enough above or below to cross.
    const recent = at - (v >> 2) < 14;
    if (recent) cost += 3000;
    else if (v & axis) cost += 400;
    else cost += 15;
  });
  return cost;
}
export const cellKey = (p: V2) =>
  `${Math.round(p[0] / CELL)},${Math.round(p[1] / CELL)}`;

interface Traced {
  plan: Plan[];
  /** Section kind of the target where each piece was laid. */
  kind: string[];
}

function trace(t: Target): Traced | null {
  const plan: Plan[] = ["S16", "S16"];
  const kind: string[] = ["station", "station"];
  let s: State = { x: 32, z: 0, h: 0 };
  let d = 32;
  const states: State[] = [{ x: 0, z: 0, h: 0 }, { x: 16, z: 0, h: 0 }, s];
  const used = new Map<string, number>();
  const mark = (m: Map<string, number>, st: State, p: Plan) => {
    const pts = stepPoints(st, p);
    pts.forEach((q, k) => {
      // Which way the track runs through this cell: along x (1) or along z (2).
      const prev: V2 = k ? pts[k - 1] : [st.x, st.z];
      const axis = Math.abs(q[0] - prev[0]) >= Math.abs(q[1] - prev[1]) ? 1 : 2;
      m.set(cellKey(q), ((m.get(cellKey(q)) ?? 0) & 3) | axis | (idx << 2));
    });
  };
  let idx = 0;
  for (const st of [states[0], states[1]]) mark(used, st, "S16");
  const remember = (st: State, p: Plan) => {
    idx = plan.length;
    mark(used, st, p);
  };

  const seqs: Plan[][] = [];
  for (const a of ["S16", "S8", "L", "R"] as Plan[])
    for (const b of ["S16", "S8", "L", "R"] as Plan[]) seqs.push([a, b]);

  let guard = 0;
  while (d < t.length - 40 && guard++ < 2000) {
    const here = targetAt(t, d);
    const climbing = isClimb(here.kind);
    let best: Plan[] | null = null;
    let bestScore = Infinity;
    for (const seq of seqs) {
      if (climbing && seq.some((p) => p !== "S16")) continue;
      let st = s;
      let len = 0;
      let score = 0;
      for (const p of seq) {
        const before = st;
        st = step(st, p);
        len += planLength(p);
        const tg = targetAt(t, d + len);
        score += dist([st.x, st.z], tg.p) ** 2;
        // Heading against the target direction.
        const [fx, fz] = DIRS[st.h];
        score += 60 * (1 - (fx * tg.dir[0] + fz * tg.dir[1]));
        if (p === "L" || p === "R") score += 12;
        // Where the real ride drops, keep to straights (big drops) or turns that can drop.
        if (t.drop && (p === "L" || p === "R")) {
          const w = t.drop.at(d + len);
          score += w * (p === t.drop.noDropTurn ? 120 : 30);
        }
        // Long straights leave room for drops and hills.
        if (p === "S8") score += 4;
        // Crossing earlier track is fine (real coasters do, at different heights); running along
        // on top of it is not.
        score += overlapCost(used, before, p, plan.length);
      }
      if (score < bestScore) {
        bestScore = score;
        best = seq;
      }
    }
    const p = best![0];
    remember(s, p);
    plan.push(p);
    kind.push(here.kind);
    s = step(s, p);
    states.push(s);
    // Progress: nearest point on the target just ahead of where we were.
    let bestD = d + planLength(p);
    let bestDist = Infinity;
    for (let k = 0; k <= 30; k++) {
      const cand = d + (k / 30) * planLength(p) * 2.5;
      const q = targetAt(t, cand).p;
      const e = dist(q, [s.x, s.z]);
      if (e < bestDist) {
        bestDist = e;
        bestD = cand;
      }
    }
    d = Math.max(d + planLength(p) * 0.5, bestD);
  }
  // Close to the station, backing off a few pieces if the search can't find a way.
  for (let back = 0; back <= 8 && plan.length - back > 4; back++) {
    const keep = plan.length - back;
    const used2 = new Map<string, number>();
    for (let i = 0; i < keep; i++) {
      idx = i;
      mark(used2, states[i], plan[i]);
    }
    const tail = closePlan(states[keep], used2);
    if (tail)
      return mergeStraights(
        [...plan.slice(0, keep), ...tail],
        [...kind.slice(0, keep), ...tail.map(() => "")],
      );
  }
  return null;
}

/** Two straight 8s in a row are a straight 16 (same footprint), which ramps and hills can use. */
function mergeStraights(plan: Plan[], kind: string[]): Traced {
  const p: Plan[] = [];
  const k: string[] = [];
  for (let i = 0; i < plan.length; i++) {
    if (plan[i] === "S8" && plan[i + 1] === "S8" && kind[i] === kind[i + 1]) {
      p.push("S16");
      k.push(kind[i]);
      i++;
    } else {
      p.push(plan[i]);
      k.push(kind[i]);
    }
  }
  return { plan: p, kind: k };
}

// ---------- 4. Heights --------------------------------------------------------------------------

/** What each plan piece becomes in 3D. */
type Role =
  | { t: "flat" }
  | { t: "liftLower" }
  | { t: "liftSteep" }
  | { t: "liftUpper" }
  | { t: "small" } // rampSmall down, on an S16
  | { t: "dropUpper"; hill?: number }
  | { t: "dropSteep"; hill?: number }
  | { t: "dropLower"; hill?: number }
  | { t: "hillLower"; hill?: number } // climbing into a camelback hill, no chain
  | { t: "hillSteep"; hill?: number }
  | { t: "hillUpper"; hill?: number }
  | { t: "helix" } // descending right curve
  | { t: "smallUp"; lift?: boolean } // rampSmall up, on an S16
  | { t: "climbL" }; // climbing left curve

/** Expands a plan into pieces given roles. A straight 16 in a steep run becomes two steep pieces. */
function build(
  plan: Plan[],
  roles: Role[],
  wheels: Set<number>,
): PlacedPiece[] {
  const out: PlacedPiece[] = [];
  plan.forEach((p, i) => {
    const r = roles[i];
    const w = wheels.has(i);
    const flat = (
      piece: PlacedPiece["piece"],
      reversed = false,
    ): PlacedPiece =>
      w ? { piece, reversed, wheels: true } : { piece, reversed };
    switch (r.t) {
      case "flat":
        if (p === "S16") out.push(flat("straight16"));
        else if (p === "S8") out.push(flat("straight8"));
        else if (p === "O")
          for (let k = 0; k < 4; k++)
            out.push({ piece: "loopQuarter", reversed: k % 2 === 1 });
        else out.push(flat("curve90", p === "R"));
        break;
      case "liftLower":
        out.push({ piece: "rampLargeLower", reversed: true, lift: true });
        break;
      case "liftUpper":
        out.push({ piece: "rampLargeUpper", reversed: true, lift: true });
        break;
      case "liftSteep":
        for (let k = 0; k < (p === "S16" ? 2 : 1); k++)
          out.push({ piece: "steep", reversed: true, lift: true });
        break;
      case "small":
        out.push({ piece: "rampSmall", reversed: false });
        break;
      case "dropUpper":
        out.push({ piece: "rampLargeUpper", reversed: false });
        break;
      case "dropLower":
        out.push({ piece: "rampLargeLower", reversed: false });
        break;
      case "dropSteep":
        for (let k = 0; k < (p === "S16" ? 2 : 1); k++)
          out.push({ piece: "steep", reversed: false });
        break;
      case "helix":
        out.push({ piece: "curveRise", reversed: true });
        break;
      case "smallUp":
        out.push(
          r.lift
            ? { piece: "rampSmall", reversed: true, lift: true }
            : { piece: "rampSmall", reversed: true },
        );
        break;
      case "climbL":
        out.push({ piece: "curveRise", reversed: false });
        break;
      case "hillLower":
        out.push({ piece: "rampLargeLower", reversed: true });
        break;
      case "hillSteep":
        for (let k = 0; k < (p === "S16" ? 2 : 1); k++)
          out.push({ piece: "steep", reversed: true });
        break;
      case "hillUpper":
        out.push({ piece: "rampLargeUpper", reversed: true });
        break;
    }
  });
  return out;
}

/** Height change of a role in LDU (positive up). */
function rise(p: Plan, r: Role): number {
  switch (r.t) {
    case "liftLower":
    case "liftUpper":
    case "hillLower":
    case "hillUpper":
      return 144;
    case "liftSteep":
    case "hillSteep":
      return p === "S16" ? 288 : 144;
    case "dropUpper":
    case "dropLower":
      return -144;
    case "dropSteep":
      return p === "S16" ? -288 : -144;
    case "small":
    case "helix":
      return -72;
    case "smallUp":
    case "climbL":
      return 72;
    default:
      return 0;
  }
}

interface Lift {
  /** First and last plan index of the straight run used for the lift. */
  from: number;
  to: number;
}

/** Finds the lifts: runs of straights traced inside a lift or launch section. */
function findLifts(plan: Plan[], kind: string[]): Lift[] {
  const lifts: Lift[] = [];
  let i = 0;
  while (i < plan.length) {
    if (isClimb(kind[i]) && (plan[i] === "S16" || plan[i] === "S8")) {
      let j = i;
      while (
        j + 1 < plan.length &&
        isClimb(kind[j + 1]) &&
        (plan[j + 1] === "S16" || plan[j + 1] === "S8")
      )
        j++;
      // A lift needs a straight 16 at each end (the two large ramps).
      let a = i;
      while (a <= j && plan[a] !== "S16") a++;
      let b = j;
      while (b >= a && plan[b] !== "S16") b--;
      if (b > a) lifts.push({ from: a, to: b });
      i = j + 1;
    } else i++;
  }
  return lifts;
}

/** Steep pieces a run of plan straights holds between its first and last straight 16. */
const steepSlots = (plan: Plan[], a: number, b: number) => {
  let n = 0;
  for (let k = a + 1; k < b; k++) n += plan[k] === "S16" ? 2 : 1;
  return n;
};

/**
 * Lays out heights: each lift climbs to its target, then the track after it comes down to the
 * ground by the next lift (or the station) using a big drop first and small steps after.
 */
function planHeights(
  plan: Plan[],
  kind: string[],
  targetLdu: number,
  spread: Spread = "even",
  bigDrop = true,
  hills = true,
): { roles: Role[]; lifts: Lift[] } {
  const roles: Role[] = plan.map(() => ({ t: "flat" }));
  let lifts = findLifts(plan, kind);
  if (!lifts.length) {
    // No usable lift run: use the longest run of straights anywhere after the station.
    let best: Lift | null = null;
    let i = 2;
    while (i < plan.length) {
      if (plan[i] === "S16" || plan[i] === "S8") {
        let j = i;
        while (
          j + 1 < plan.length &&
          (plan[j + 1] === "S16" || plan[j + 1] === "S8")
        )
          j++;
        let a = i;
        while (a <= j && plan[a] !== "S16") a++;
        let b = j;
        while (b >= a && plan[b] !== "S16") b--;
        if (
          b > a &&
          (!best ||
            steepSlots(plan, a, b) > steepSlots(plan, best.from, best.to))
        )
          best = { from: a, to: b };
        i = j + 1;
      } else i++;
    }
    lifts = best ? [best] : [];
  }
  lifts.forEach((lf, k) => {
    const sectionEnd = k + 1 < lifts.length ? lifts[k + 1].from : plan.length;
    // What the track after the crest can come down by.
    const capacity = descentCapacity(plan, lf.to + 1, sectionEnd);
    const want = Math.min(k === 0 ? targetLdu : targetLdu * 0.6, capacity);
    // Use the end of the straight run: lower ramp, enough steep, upper ramp at the crest.
    const slots = Math.max(0, Math.round(want / 144) - 2);
    let a = lf.from;
    while (a < lf.to && steepSlots(plan, a, lf.to) > slots) {
      a++;
      while (a < lf.to && plan[a] !== "S16") a++;
    }
    // Lower the lift a piece at a time until the track after it can come all the way down.
    for (;;) {
      if (a >= lf.to) return;
      const height = 288 + 144 * steepSlots(plan, a, lf.to);
      const trial = roles.slice();
      // Heights so far, with this lift in place, so the hills know how high the crest is.
      trial[a] = { t: "liftLower" };
      for (let m = a + 1; m < lf.to; m++) trial[m] = { t: "liftSteep" };
      trial[lf.to] = { t: "liftUpper" };
      if (
        descend(
          plan,
          trial,
          lf.to + 1,
          sectionEnd,
          height,
          spread,
          bigDrop,
          hills,
        ) <= 0
      ) {
        for (let m = lf.to + 1; m < sectionEnd; m++) roles[m] = trial[m];
        break;
      }
      a++;
      while (a < lf.to && plan[a] !== "S16") a++;
    }
    lf.from = a;
    roles[a] = { t: "liftLower" };
    for (let m = a + 1; m < lf.to; m++) roles[m] = { t: "liftSteep" };
    roles[lf.to] = { t: "liftUpper" };
  });
  return { roles, lifts };
}

let hillIds = 0;

/**
 * Camelback hills on the runs of level straights after the drop: the train climbs on its own
 * speed and drops again by the same amount, so the circuit still closes. Each hill is lower than
 * the last and stays well under the lift's height, so the train can carry over it.
 */
function addHills(
  plan: Plan[],
  roles: Role[],
  from: number,
  to: number,
  crest: number,
) {
  let limit = crest * 0.72;
  let i = from;
  const flatStraight = (k: number) =>
    k < to && roles[k].t === "flat" && (plan[k] === "S16" || plan[k] === "S8");
  while (i < to && limit >= 288) {
    if (!(flatStraight(i) && plan[i] === "S16")) {
      i++;
      continue;
    }
    let j = i;
    while (flatStraight(j + 1)) j++;
    // Height of the track here, from what's been laid out so far.
    let h = 0;
    for (let k = 0; k < i; k++) h += rise(plan[k], roles[k]);
    let placed = false;
    // Largest symmetric hill in this run: climb i..b, crest between b and b+1, drop b+1..c.
    for (let b = j - 1; b > i && !placed; b--) {
      if (plan[b] !== "S16" || plan[b + 1] !== "S16") continue;
      const m = steepSlots(plan, i, b);
      const top = 288 + 144 * m;
      if (h + top > limit) continue;
      // Find c with the same number of steep slots on the way down.
      for (let c = b + 2; c <= j; c++) {
        if (plan[c] !== "S16" || steepSlots(plan, b + 1, c) !== m) continue;
        const id = ++hillIds;
        roles[i] = { t: "hillLower", hill: id };
        for (let k = i + 1; k < b; k++) roles[k] = { t: "hillSteep", hill: id };
        roles[b] = { t: "hillUpper", hill: id };
        roles[b + 1] = { t: "dropUpper", hill: id };
        for (let k = b + 2; k < c; k++) roles[k] = { t: "dropSteep", hill: id };
        roles[c] = { t: "dropLower", hill: id };
        limit = (h + top) * 0.8;
        i = c + 1;
        placed = true;
        break;
      }
    }
    if (!placed) i = j + 1;
  }
}

function descentCapacity(plan: Plan[], from: number, to: number): number {
  let c = 0;
  for (let i = from; i < to; i++)
    if (plan[i] === "S16" || plan[i] === "R") c += 72;
  // Big drops do better than small ramps on runs of straights.
  let i = from;
  while (i < to) {
    if (plan[i] === "S16") {
      let j = i;
      while (j + 1 < to && (plan[j + 1] === "S16" || plan[j + 1] === "S8")) j++;
      let b = j;
      while (b > i && plan[b] !== "S16") b--;
      if (b > i) {
        let smalls = 0;
        for (let k = i; k <= b; k++) if (plan[k] === "S16") smalls++;
        c += 288 + 144 * steepSlots(plan, i, b) - 72 * smalls;
      }
      i = j + 1;
    } else i++;
  }
  return c;
}

/** Brings the track down by `height` between plan indices [from, to): big drop first, then steps. */
type Spread = "even" | "early" | "late";

function descend(
  plan: Plan[],
  roles: Role[],
  from: number,
  to: number,
  height: number,
  spread: Spread = "even",
  bigDrop = true,
  hills = true,
): number {
  let need = height;
  // First run of straights after the crest (within the first half of the section) takes the big drop.
  const half = from + Math.max(1, Math.floor((to - from) / 2));
  // If the first long straight is a way past the crest, don't cruise level until it: come down
  // part of the way through the curves first (right turns spiral down, straights get small ramps).
  if (bigDrop) {
    let rs = from;
    while (
      rs < half &&
      !(
        plan[rs] === "S16" &&
        plan
          .slice(rs + 1, half)
          .some(
            (p, k) =>
              p === "S16" &&
              plan
                .slice(rs + 1, rs + 1 + k)
                .every((q) => q !== "L" && q !== "R"),
          )
      )
    )
      rs++;
    if (rs - from > 4) {
      const before: number[] = [];
      for (let k = from; k < rs; k++)
        if (roles[k].t === "flat" && (plan[k] === "S16" || plan[k] === "R"))
          before.push(k);
      const n = Math.min(before.length, Math.floor((0.3 * need) / 72));
      for (let s = 0; s < n; s++) {
        const k = before[s];
        roles[k] = plan[k] === "R" ? { t: "helix" } : { t: "small" };
      }
      need -= n * 72;
    }
  }
  let i = from;
  while (bigDrop && i < half && need >= 288) {
    if (plan[i] === "S16") {
      let j = i;
      while (j + 1 < to && (plan[j + 1] === "S16" || plan[j + 1] === "S8")) j++;
      let b = j;
      while (b > i && plan[b] !== "S16") b--;
      if (b > i) {
        // Shrink the run from the far end until the drop fits what's needed.
        while (b > i && 288 + 144 * steepSlots(plan, i, b) > need) {
          b--;
          while (b > i && plan[b] !== "S16") b--;
        }
        if (b > i) {
          roles[i] = { t: "dropUpper" };
          for (let m = i + 1; m < b; m++) roles[m] = { t: "dropSteep" };
          roles[b] = { t: "dropLower" };
          need -= 288 + 144 * steepSlots(plan, i, b);
          i = b + 1;
          continue;
        }
      }
      i = j + 1;
    } else i++;
  }
  // Camelback hills on the straights that are left, before the small steps break them up.
  if (hills) {
    let crest = 0;
    for (let k = 0; k < from; k++) crest += rise(plan[k], roles[k]);
    addHills(plan, roles, from, to, crest);
  }
  // Then 72 LDU steps, spread evenly over the free straights and right turns.
  const free: number[] = [];
  for (let k = from; k < to; k++)
    if (roles[k].t === "flat" && (plan[k] === "S16" || plan[k] === "R"))
      free.push(k);
  const steps = Math.min(free.length, Math.ceil(need / 72));
  for (let s = 0; s < steps; s++) {
    const k =
      spread === "early"
        ? free[s]
        : spread === "late"
          ? free[free.length - steps + s]
          : free[Math.floor(((s + 0.5) * free.length) / steps)];
    roles[k] = plan[k] === "R" ? { t: "helix" } : { t: "small" };
  }
  return need - steps * 72;
}

const traceCache = new Map<string, Traced | null>();


/** Repairs judge stalls with a single car (see the end of fromPlan). */
const ONE_CAR = { ...DEFAULT_PARAMS, cars: 1 };

// ---------- 4b. Heights from a real profile -----------------------------------------------------


interface ProfileFit {
  roles: Role[];
  /** Distance along the real ride, metres, at the end of each plan piece. */
  dM: number[];
  /** Height units (72 LDU) per real metre. */
  unitsPerMetre: number;
}

/**
 * Picks pieces so the heights follow a recorded profile as closely as the parts allow: a shortest-
 * path search over (piece, height, pitch), where the cost is how far each piece ends from the real
 * height. Heights move in 72 LDU steps (a small ramp or rising curve), or 144/288 per piece on
 * ramps and steep track. Climbing on the lift gets the chain; anywhere else the train climbs on
 * its own speed, so after each lift the track stays under `carry` of the lift's height.
 */
function fitProfile(
  plan: Plan[],
  kind: string[],
  prof: HeightProfile,
  unitsPerMetre: number,
  carry: number,
): ProfileFit | null {
  const n = plan.length;
  const HMAX = 24;
  // Plan distance (studs) at the start and end of each piece.
  const end: number[] = [];
  let acc = 0;
  for (const p of plan) end.push((acc += planLength(p)));
  const startOf = (i: number) => (i === 0 ? 0 : end[i - 1]);
  const total = acc;

  // Line the plan up with the recording: start, lift start, lift top, end.
  const realLifts = [...prof.lifts, ...(prof.launches ?? [])].sort((a, b) => a[0] - b[0]);
  const planLift = findLifts(plan, kind)[0];
  const xs = [0];
  const ys = [0];
  if (planLift && realLifts.length) {
    const a = startOf(planLift.from);
    const b = end[planLift.to];
    if (a > 0 && b > a && b < total && realLifts[0][0] > 0 && realLifts[0][1] < prof.lengthM) {
      xs.push(a, b);
      ys.push(realLifts[0][0], realLifts[0][1]);
    }
  }
  xs.push(total);
  ys.push(prof.lengthM);
  const toReal = (x: number) => {
    let k = 0;
    while (k < xs.length - 2 && x > xs[k + 1]) k++;
    return ys[k] + ((ys[k + 1] - ys[k]) * (x - xs[k])) / (xs[k + 1] - xs[k]);
  };
  const dM = end.map(toReal);
  const midM = plan.map((_, i) => toReal((startOf(i) + end[i]) / 2));
  const target = dM.map((d) => Math.max(0, Math.min(HMAX, heightAt(prof, d) * unitsPerMetre)));
  const inLift = plan.map(
    (_, i) =>
      realLifts.some(([a, b]) => midM[i] >= a - 4 && midM[i] <= b + 4) ||
      (!!planLift && i >= planLift.from && i <= planLift.to),
  );
  // How high the track may climb: nothing before the first lift; after a lift, under the height
  // the train still has energy for. Rolling resistance (more in curves) eats into it piece by
  // piece, as in the test run, with some to spare.
  const lossOf = (p: Plan) =>
    (p === "S16" ? 320 * 0.02 : p === "S8" ? 160 * 0.02 : 377 * 0.035) * 1.3 / 72;
  const ceiling: number[] = [];
  let energy = 0;
  for (let i = 0; i < n; i++) {
    if (inLift[i]) {
      let j = i;
      let top = 0;
      while (j < n && inLift[j]) top = Math.max(top, target[j++]);
      for (let k = i; k < j; k++) ceiling.push(HMAX);
      energy = top * carry - 0.5;
      i = j - 1;
    } else {
      energy -= lossOf(plan[i]);
      // Flange rubbing in a flat curve takes a share of the speed, not a fixed amount: about half
      // of the train's kinetic energy goes in each 90° curve (sim.ts, curve drag).
      if (plan[i] === "L" || plan[i] === "R") energy = Math.min(energy, target[i] + (energy - target[i]) * 0.5);
      ceiling.push(i < 2 ? 0 : Math.max(0, Math.floor(energy)));
    }
  }

  // Moves: [pitch before, pitch after, height change, role]. Pitch 0 level, 1 climbing, 2 dropping.
  type Move = [number, number, number, Role];
  const movesFor = (i: number): Move[] => {
    const p = plan[i];
    const lift = inLift[i];
    if (i < 2) return [[0, 0, 0, { t: "flat" }]];
    if (p === "S16")
      return [
        [0, 0, 0, { t: "flat" }],
        [0, 0, -1, { t: "small" }],
        [0, 0, 1, lift ? { t: "smallUp", lift: true } : { t: "smallUp" }],
        [0, 1, 2, lift ? { t: "liftLower" } : { t: "hillLower" }],
        [1, 1, 4, lift ? { t: "liftSteep" } : { t: "hillSteep" }],
        [1, 0, 2, lift ? { t: "liftUpper" } : { t: "hillUpper" }],
        [0, 2, -2, { t: "dropUpper" }],
        [2, 2, -4, { t: "dropSteep" }],
        [2, 0, -2, { t: "dropLower" }],
      ];
    if (p === "S8")
      return [
        [0, 0, 0, { t: "flat" }],
        [1, 1, 2, lift ? { t: "liftSteep" } : { t: "hillSteep" }],
        [2, 2, -2, { t: "dropSteep" }],
      ];
    if (p === "O") return [[0, 0, 0, { t: "flat" }]];
    if (p === "L")
      return lift
        ? [[0, 0, 0, { t: "flat" }]]
        : [
            [0, 0, 0, { t: "flat" }],
            [0, 0, 1, { t: "climbL" }],
          ];
    return [
      [0, 0, 0, { t: "flat" }],
      [0, 0, -1, { t: "helix" }],
    ];
  };

  const S = 3 * (HMAX + 1);
  const key = (pitch: number, h: number) => pitch * (HMAX + 1) + h;
  let cost = new Float64Array(S).fill(Infinity);
  cost[key(0, 0)] = 0;
  const back: Int32Array[] = [];
  const how: Int8Array[] = [];
  for (let i = 0; i < n; i++) {
    const next = new Float64Array(S).fill(Infinity);
    const b = new Int32Array(S).fill(-1);
    const m = new Int8Array(S).fill(-1);
    const moves = movesFor(i);
    const w = planLength(plan[i]) / 16;
    for (let pitch = 0; pitch < 3; pitch++)
      for (let h = 0; h <= HMAX; h++) {
        const c0 = cost[key(pitch, h)];
        if (c0 === Infinity) continue;
        moves.forEach(([from, to, dh, role], mi) => {
          if (from !== pitch) return;
          const h2 = h + dh;
          if (h2 < 0 || h2 > HMAX) return;
          // Climbing past the ceiling (it may drop back below it).
          if (dh > 0 && h2 > ceiling[i]) return;
          const err = h2 - target[i];
          const c = c0 + w * err * err + (role.t === "flat" ? 0 : 0.02);
          const k2 = key(to, h2);
          if (c < next[k2]) {
            next[k2] = c;
            b[k2] = key(pitch, h);
            m[k2] = mi;
          }
        });
      }
    cost = next;
    back.push(b);
    how.push(m);
  }
  if (cost[key(0, 0)] === Infinity) return null;
  const roles: Role[] = Array.from({ length: n });
  let s = key(0, 0);
  for (let i = n - 1; i >= 0; i--) {
    roles[i] = movesFor(i)[how[i][s]][3];
    s = back[i][s];
  }
  return { roles, dM, unitsPerMetre };
}

// ---------- 5. Repairs and the whole import ------------------------------------------------------

const heightsOf = (plan: Plan[], roles: Role[]) => {
  let h = 0;
  return plan.map((p, i) => (h += rise(p, roles[i])));
};

function importOnce(
  ride: AtlasRide,
  style: TrackStyle | undefined,
  scaleFactor: number,
  flip: boolean,
  profile?: HeightProfile | null,
  mirror = false,
): ImportResult | null {
  const raw = rideCircuit(ride);
  if (!raw) return null;
  const notes: string[] = [];
  // Scale: the plan to about 200 studs across, between 0.5 and 1.5 studs per metre.
  const xs = raw.pts.map((p) => p[0]);
  const ys = raw.pts.map((p) => p[1]);
  const span = Math.max(
    Math.max(...xs) - Math.min(...xs),
    Math.max(...ys) - Math.min(...ys),
    1,
  );
  const scale = Math.min(1.5, Math.max(0.5, 200 / span)) * scaleFactor;
  const sampled = flip ? reverse(resample(raw, 2)) : resample(raw, 2);
  const firstLift = profile
    ? [...profile.lifts, ...(profile.launches ?? [])].sort((a, b) => a[0] - b[0])[0]
    : undefined;
  const { c, notes: orientNotes } = orient(
    sampled,
    2,
    scale,
    ride.heightM ?? 25,
    firstLift && profile
      ? {
          lengthM: firstLift[1] - firstLift[0],
          startM: firstLift[0],
        }
      : undefined,
  );
  notes.push(...orientNotes);

  // Into LEGO plan axes: the station heads along +x, and the rider's left is -z.
  const p0 = c.pts[0];
  const ahead = c.pts[Math.min(c.pts.length - 1, Math.round(16 / 2))];
  const th = Math.atan2(ahead[1] - p0[1], ahead[0] - p0[0]);
  const cos = Math.cos(-th);
  const sin = Math.sin(-th);
  const pts: V2[] = c.pts.map(([x, y]) => {
    const dx = (x - p0[0]) * scale;
    const dy = (y - p0[1]) * scale;
    const z = -(dx * sin + dy * cos);
    return [dx * cos - dy * sin, z];
  });
  pts.push([0, 0]);
  const cum = [0];
  for (let i = 1; i < pts.length; i++)
    cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  const target: Target = {
    pts,
    cum,
    kind: [...c.kind, c.kind[0]],
    length: cum[cum.length - 1],
    ...(profile
      ? {
          drop: {
            // Plan studs back to metres along the ride, then the recording's slope over the next 15 m.
            at: (d: number) => {
              const m = (d / cum[cum.length - 1]) * profile.lengthM;
              const slope = (heightAt(profile, m + 15) - heightAt(profile, m)) / 15;
              return Math.max(0, Math.min(1, -slope * 2.5));
            },
            noDropTurn: (mirror ? "R" : "L") as Plan,
          },
        }
      : {}),
  };

  // Tracing is the slow part, and a mirror image traces to the mirrored plan (left and right turns
  // swapped), so each trace is kept for the other way round.
  const key = `${ride.id}|${scaleFactor}|${flip}|${firstLift?.join(",") ?? ""}|${profile ? mirror : ""}`;
  let base = traceCache.get(key);
  if (base === undefined) {
    base = trace(target);
    traceCache.set(key, base);
    if (traceCache.size > 24) traceCache.delete(traceCache.keys().next().value!);
  }
  if (!base) return null;
  const traced = mirror
    ? {
        plan: base.plan.map((p) => (p === "L" ? "R" : p === "R" ? "L" : p)) as Plan[],
        kind: base.kind,
      }
    : base;
  if (mirror)
    notes.push(
      "It’s a mirror image of the real ride: LEGO track can only drop on right-hand curves, and the real drops turn left.",
    );
  return fromPlan(ride, traced.plan, traced.kind, scale, notes, style, profile);
}

/**
 * Heights, pieces and repairs for a traced plan: the second half of an import, also used by the
 * layout generator with plans of its own.
 */
export function fromPlan(
  ride: AtlasRide,
  plan: Plan[],
  kind: string[],
  scale: number,
  notes: string[],
  style?: TrackStyle,
  profile?: HeightProfile | null,
): ImportResult | null {

  // Heights are exaggerated against the plan: big rides shrink a lot to fit a table, and at the same
  // scale their drops would look tame. This keeps tall rides looking tall.
  const VERTICAL = 1.6;
  const targetLdu = Math.max(
    288,
    Math.min(1728, (ride.heightM ?? 30) * scale * 20 * VERTICAL),
  );
  let roles: Role[] = [];
  const wheels = new Set<number>([0, 1]);
  const name = `${ride.name}, in LEGO`;
  const make = () =>
    ({
      name,
      pieces: build(plan, roles, wheels),
      ...(style ? { style } : {}),
    }) as Layout;

  // Which plan piece each built piece came from (a straight 16 in a steep run becomes two pieces).
  const planOfPiece = () => {
    const out: number[] = [];
    plan.forEach((p, i) => {
      const n = piecesOf(p, roles[i]);
      for (let k = 0; k < n; k++) out.push(i);
    });
    return out;
  };
  // Stretches a 72 LDU step can move within without changing any lift: from a crest to the next lift.
  const sectionOf = (i: number): [number, number] => {
    let lo = i;
    while (lo > 0 && !roles[lo - 1].t.startsWith("lift")) lo--;
    let hi = i;
    while (hi < plan.length - 1 && !roles[hi + 1].t.startsWith("lift")) hi++;
    return [lo, hi];
  };

  // Repair clashes: crossing track needs about 6 bricks between the passes. Scored by how much
  // clearance is missing, so moves that only help partway still count.
  const CLEAR = 144;
  const evaluate = () => {
    const comp = computeLayout(make());
    const cols = findCollisions(comp);
    let deficit = 0;
    for (const c of cols) {
      const ya = (comp.pieces[c.a].entry.t[1] + comp.pieces[c.a].exit.t[1]) / 2;
      const yb = (comp.pieces[c.b].entry.t[1] + comp.pieces[c.b].exit.t[1]) / 2;
      deficit += Math.max(10, CLEAR - Math.abs(ya - yb));
    }
    return { comp, cols, deficit };
  };
  // Repairs: clashes first, then drive wheels (and, for guessed heights, easier hills) where the
  // train stalls. With a real profile the heights stay put apart from moving small steps.
  const repairOnce = (fixedHeights: boolean, clashes: boolean) => {
    let cur = evaluate();
    // With recorded heights there are several builds to try, so each gets a time limit.
    const deadline = fixedHeights ? Date.now() + 1500 : Infinity;
    for (
      let round = 0;
      clashes && round < 60 && cur.cols.length > 0 && Date.now() < deadline;
      round++
    ) {
      const map = planOfPiece();
      let best: { s: number; f: number; e: ReturnType<typeof evaluate> } | null =
        null;
      // Work on the clashes in turn until one of them can be improved.
      for (const col of cur.cols.slice(0, 4)) {
        const pa = map[col.a];
        const pb = map[col.b];
        const ya = cur.comp.pieces[col.a].entry.t[1];
        const yb = cur.comp.pieces[col.b].entry.t[1];
        // Raise the higher pass or lower the lower one: a step moved from before X to after X raises X.
        const targets: { x: number; up: boolean }[] = [
          { x: yb >= ya ? pb : pa, up: true },
          { x: yb >= ya ? pa : pb, up: false },
        ];
        for (const { x, up } of targets) {
          const [lo, hi] = sectionOf(x);
          const steps: number[] = [];
          const free: number[] = [];
          for (let i = lo; i <= hi; i++) {
            if (roles[i].t === "small" || roles[i].t === "helix") steps.push(i);
            else if (
              roles[i].t === "flat" &&
              (plan[i] === "S16" || plan[i] === "R") &&
              i > 1
            )
              free.push(i);
          }
          const from = steps
            .filter((i) => (up ? i <= x : i > x))
            .sort((m, n) => Math.abs(m - x) - Math.abs(n - x))
            .slice(0, 5);
          const to = free
            .filter((i) => (up ? i > x : i <= x))
            .sort((m, n) => Math.abs(m - x) - Math.abs(n - x))
            .slice(0, 5);
          for (const sIdx of from)
            for (const fIdx of to) {
              const old = roles[sIdx];
              roles[sIdx] = { t: "flat" };
              roles[fIdx] = plan[fIdx] === "R" ? { t: "helix" } : { t: "small" };
              const e = evaluate();
              if (e.deficit < (best?.e.deficit ?? cur.deficit) - 1)
                best = { s: sIdx, f: fIdx, e };
              roles[fIdx] = { t: "flat" };
              roles[sIdx] = old;
            }
        }
        if (best) break;
      }
      // (TypeScript can't see the assignments inside the loops above.)
      const chosen = best as {
        s: number;
        f: number;
        e: ReturnType<typeof evaluate>;
      } | null;
      if (!chosen) {
        // No step move helps: take out a hill that sits on one of the clashing pieces.
        const hillOf = (i: number) => (roles[i] as { hill?: number }).hill;
        let removed = false;
        for (const col of cur.cols) {
          const h = hillOf(map[col.a]) ?? hillOf(map[col.b]);
          if (h === undefined) continue;
          roles.forEach((r, i) => {
            if ((r as { hill?: number }).hill === h) roles[i] = { t: "flat" };
          });
          cur = evaluate();
          removed = true;
          break;
        }
        if (removed) continue;
        break;
      }
      roles[chosen.f] = plan[chosen.f] === "R" ? { t: "helix" } : { t: "small" };
      roles[chosen.s] = { t: "flat" };
      cur = chosen.e;
    }

    const pieceOfPlan: number[] = [];
    const indexMap = () => {
      pieceOfPlan.length = 0;
      let k = 0;
      plan.forEach((p, i) => {
        pieceOfPlan.push(k);
        k += piecesOf(p, roles[i]);
      });
    };
    let sim = simulate(cur.comp, ONE_CAR, { quick: true });
    for (
      let round = 0;
      round < 40 && !sim.completed && sim.stallPiece !== null;
      round++
    ) {
      indexMap();
      const planIdx = Math.max(
        0,
        pieceOfPlan.findIndex(
          (k, i) =>
            k <= sim.stallPiece! &&
            (pieceOfPlan[i + 1] ?? Infinity) > sim.stallPiece!,
        ),
      );
      // Drive wheels on the level pieces leading up to the stall.
      let k = planIdx;
      let added = 0;
      while (k >= 0 && added < 4) {
        if (roles[k].t === "flat" && !wheels.has(k)) {
          wheels.add(k);
          added++;
        } else if (roles[k].t !== "flat") break;
        k--;
      }
      // A hill the train can't get over comes out.
      const hillAt = (i: number) => {
        const r = roles[i] as { hill?: number };
        return r.hill;
      };
      let hill: number | undefined;
      for (
        let q = planIdx;
        q >= Math.max(0, planIdx - 6) && hill === undefined;
        q--
      )
        hill = hillAt(q);
      if (hill !== undefined) {
        roles.forEach((r, i) => {
          if ((r as { hill?: number }).hill === hill) roles[i] = { t: "flat" };
        });
        added = 1;
      }
      if (!added) {
        // Nothing level before it: flatten the step that slowed it and try again.
        if (
          !fixedHeights &&
          (roles[planIdx].t === "small" || roles[planIdx].t === "helix")
        )
          roles[planIdx] = { t: "flat" };
        else break;
      }
      cur = evaluate();
      sim = simulate(cur.comp, ONE_CAR, { quick: true });
    }
    return { cur, sim };
  };
  // Fixing a stall (flattening a step, taking out a hill) can bring a clash back, so go round again.
  const repair = (fixedHeights: boolean, clashes = true) => {
    let r = repairOnce(fixedHeights, clashes);
    for (let pass = 1; pass < 3 && clashes && r.cur.cols.length > 0; pass++) {
      const before = r.cur.cols.length;
      r = repairOnce(fixedHeights, clashes);
      if (r.cur.cols.length >= before && r.sim.completed) break;
    }
    return r;
  };

  let fit: ProfileFit | null = null;
  if (profile) {
    // Real heights, scaled like the guessed ones but kept within the tallest a layout can go.
    const peak = Math.max(1, ...profile.profile.map((q) => q[1]));
    // Heights are stretched more than for guessed ones (they're the point of a recording), up to
    // 20 units (60 bricks) for the tallest point.
    let unitsPerMetre = Math.min((scale * 20 * VERTICAL * 1.5) / 72, 20 / peak);
    // And no taller than the lift can climb on the straights it has: otherwise the lift comes up
    // short and everything after it is out of proportion.
    const lift = findLifts(plan, kind)[0];
    const realLift = [...profile.lifts, ...(profile.launches ?? [])].sort((a, b) => a[0] - b[0])[0];
    if (lift && realLift) {
      let rise = 0;
      for (const [d, h] of profile.profile) if (d >= realLift[0] && d <= realLift[1] + 10) rise = Math.max(rise, h);
      const canClimb = (288 + 144 * steepSlots(plan, lift.from, lift.to)) / 72;
      if (rise > 1) unitsPerMetre = Math.min(unitsPerMetre, canClimb / rise);
    }
    let bestRank = Infinity;
    let best: { roles: Role[]; wheels: number[]; fit: ProfileFit } | null =
      null;
    // Find the highest carry the train gets round with (wheels added where it stalls), then
    // sort out crossings once, for that one.
    for (const carry of [1, 0.85, 0.7, 0.55, 0.4]) {
      const f = fitProfile(plan, kind, profile, unitsPerMetre, carry);
      if (!f) continue;
      roles = f.roles;
      wheels.clear();
      wheels.add(0).add(1);
      const { cur: c, sim: sm } = repair(true, false);
      const rank =
        (c.comp.closure.closed ? 0 : 1000) + (sm.completed ? 0 : 100);
      if (rank < bestRank) {
        bestRank = rank;
        best = { roles: roles.slice(), wheels: [...wheels], fit: f };
      }
      if (rank === 0) break;
    }
    if (best) {
      roles = best.roles;
      wheels.clear();
      best.wheels.forEach((w) => wheels.add(w));
      fit = best.fit;
      repair(true);
    }
  }
  if (!fit) {
    // Try a few ways of spreading the descents and keep the one with the fewest clashes.
    let bestClashes = Infinity;
    // Options with the big drop and hills come first, so they win ties: they're what makes a coaster
    // look like itself. Without them is a last resort when crossings won't otherwise fit.
    for (const spread of ["even", "late", "early"] as Spread[])
      for (const [hills, big] of [
        [true, true],
        [false, true],
        [false, false],
      ] as const) {
        const trial = planHeights(
          plan,
          kind,
          targetLdu,
          spread,
          big,
          hills,
        ).roles;
        const comp = computeLayout({
          name: "",
          pieces: build(plan, trial, new Set([0, 1])),
        });
        const n = findCollisions(comp).length + (comp.closure.closed ? 0 : 1000);
        if (n < bestClashes) {
          // Prefer hills when it's a tie.
          bestClashes = n;
          roles = trial;
        }
      }
    repair(false);
  }

  // The repairs above judge with one car, which the height planning was tuned for. The whole train
  // behaves a little differently over crests and off the lift; where it stalls, drive wheels on the
  // level track before the stall see it through without changing any heights (so no new clashes).
  {
    let trainSim = simulate(computeLayout(make()), undefined, { quick: true });
    for (let round = 0; round < 20 && !trainSim.completed && trainSim.stallPiece !== null; round++) {
      const map = planOfPiece();
      let k = map[trainSim.stallPiece] ?? 0;
      let added = 0;
      while (k >= 0 && added < 3) {
        if (roles[k].t === "flat" && !wheels.has(k)) {
          wheels.add(k);
          added++;
        } else if (roles[k].t !== "flat" && added) break;
        k--;
      }
      if (!added) break;
      trainSim = simulate(computeLayout(make()), undefined, { quick: true });
    }
  }
  const layout = make();
  const comp = computeLayout(layout);
  const finalSim = simulate(comp, undefined, { quick: true });
  const heights = heightsOf(plan, roles);
  if (heights[heights.length - 1] !== 0)
    notes.push("The heights didn’t come back to the station level.");
  if ((ride.inversions ?? 0) > 0)
    notes.push(
      `The real ride has ${ride.inversions} inversion${ride.inversions === 1 ? "" : "s"}; LEGO track can’t roll, so they’re left out.`,
    );
  if (ride.sections.some((s) => s.kind === "launch_straight"))
    notes.push("The launch is a chain lift here; LEGO can’t launch a train.");
  notes.unshift(
    fit && profile
      ? `Heights follow a ${profile.source} recording of the real ride, scaled to fit and rounded to what LEGO ramps can do.`
      : "Maps don’t record height, so the lift, drops and hills are a guess from the ride’s height and where the long straights are.",
  );
  notes.push(
    "Every curve is a 90° LEGO curve, so smooth curves become right angles.",
  );
  return {
    layout,
    scale,
    notes,
    closed: comp.closure.closed,
    collisions: findCollisions(comp).length,
    completes: finalSim.completed,
    ...(fit && profile ? profileResult(profile, fit, plan, roles) : {}),
  };
}

function profileResult(
  profile: HeightProfile,
  fit: ProfileFit,
  plan: Plan[],
  roles: Role[],
): { profileFit: ProfileComparison; fitError: number } {
  const profileFit = compareProfile(profile, fit, plan, roles);
  let sum = 0;
  for (const [d, h] of profileFit.lego) sum += (h - heightAt(profile, d)) ** 2;
  return {
    profileFit,
    fitError: Math.sqrt(sum / Math.max(1, profileFit.lego.length)),
  };
}

/** The real profile next to the LEGO one, both in real metres, for a chart. */
function compareProfile(
  profile: HeightProfile,
  fit: ProfileFit,
  plan: Plan[],
  roles: Role[],
): ProfileComparison {
  const every = Math.max(1, Math.ceil(profile.profile.length / 300));
  const real = profile.profile.filter(
    (_, i) => i % every === 0 || i === profile.profile.length - 1,
  );
  const h = heightsOf(plan, roles);
  const lego: [number, number][] = [[0, 0]];
  h.forEach((v, i) =>
    lego.push([
      Math.round(fit.dM[i] * 10) / 10,
      Math.round(((v / 72) / fit.unitsPerMetre) * 10) / 10,
    ]),
  );
  return { source: profile.source, url: profile.url, real, lego };
}

/**
 * Imports a ride, trying a couple of scales (and, when the data doesn't say which way the train
 * runs, both directions), and keeps the best: a closed circuit without clashes that the train gets
 * round, then the fewest clashes.
 */
export function importRide(
  ride: AtlasRide,
  style?: TrackStyle,
  profile?: HeightProfile | null,
): ImportResult | null {
  const knowsDirection =
    ride.sections.some((s) => s.kind === "station") &&
    ride.sections.some((s) => isClimb(s.kind));
  const tries: [number, boolean, boolean][] = [
    [1, false, false],
    [1.3, false, false],
  ];
  if (!knowsDirection) tries.push([1, true, false], [1.3, true, false]);
  // With real heights, a mirror image can follow them better (LEGO only drops on right turns), so
  // each way is tried as a pair, mirror second.
  if (profile)
    tries.splice(
      0,
      tries.length,
      ...tries.flatMap(
        ([f, fl]) =>
          [
            [f, fl, false],
            [f, fl, true],
          ] as [number, boolean, boolean][],
      ),
    );
  let best: ImportResult | null = null;
  // Heights from a recording only count against how well it's built: 1 m of error = 1 clash.
  const rank = (r: ImportResult) =>
    (r.closed ? 0 : 1000) +
    (r.completes ? 0 : 100) +
    r.collisions * 10 +
    (r.fitError ?? 0) / 2;
  for (const [f, flip, mirror] of tries) {
    const r = importOnce(ride, style, f, flip, profile, mirror);
    if (!r) continue;
    if (!best || rank(r) < rank(best)) best = r;
    // A clean build is good enough; with a profile, once both scales and mirror images are tried
    // (a bigger plan has more room for the drops).
    const clean = best.closed && best.completes && best.collisions === 0;
    if (clean && (!profile || (mirror && f > 1))) break;
  }
  return best;
}
