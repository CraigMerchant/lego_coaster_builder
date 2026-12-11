// "Design one for me": random layouts that close, don't clash, get the train round, fit a footprint
// and only use the track you own.
//
// Each try lays a plan on the same grid as the ThemePark Atlas importer: station, a run of straights
// for the lift, then a random walk of straights and 90° curves that keeps off its own track (it may
// cross it), closed back to the station with the importer's search. The importer's height planner
// then turns it into a coaster (lift, drop, hills, small steps), and the best try in the time
// allowed wins.

import {
  cellKey,
  closePlan,
  fromPlan,
  step,
  stepPoints,
  type AtlasRide,
  type Plan,
  type State,
} from "./atlas";
import { computeLayout, partsCount, type Layout } from "./layout";
import { simulate } from "./sim";
import { supportClashes } from "./supports";
import type { TrackStyle } from "./style";

export type DesignStyle = "balanced" | "compact" | "tall" | "twisty";

/** How each style shapes the random walk, the lift and the score. */
const STYLE_KNOBS: Record<
  DesignStyle,
  { moves: [number, number]; turns: number; lift: [number, number]; liftRun: [number, number]; tall: number; twist: number; length: number; area: number }
> = {
  balanced: { moves: [6, 20], turns: 0.58, lift: [2, 7], liftRun: [2, 5], tall: 0.6, twist: 0.8, length: 1, area: 0.2 },
  compact: { moves: [4, 10], turns: 0.7, lift: [1, 5], liftRun: [2, 4], tall: 0.5, twist: 0.8, length: 0.3, area: 2.5 },
  tall: { moves: [6, 18], turns: 0.5, lift: [4, 9], liftRun: [4, 7], tall: 1.6, twist: 0.5, length: 0.7, area: 0.2 },
  twisty: { moves: [10, 24], turns: 0.75, lift: [2, 6], liftRun: [2, 4], tall: 0.4, twist: 1.6, length: 0.8, area: 0.4 },
};

export interface GenerateOptions {
  style?: TrackStyle;
  /** What kind of ride to aim for. */
  design?: DesignStyle;
  /** Use the 10303 loop pieces (when you have four quarter loops, or no limit). */
  loops?: boolean;
  /** How many different designs to return, best first. */
  count?: number;
  /** Rail parts you own by part number; null for no limit. */
  owned: Record<string, number> | null;
  /** Largest footprint in studs (track centre lines; supports and rails add about 4 studs a side). */
  maxWidth?: number;
  maxDepth?: number;
  /** Time to spend trying, ms. */
  timeMs?: number;
  seed?: number;
  name?: string;
}

export interface Generated {
  layout: Layout;
  tries: number;
  pieces: number;
  heightBricks: number;
  timeS: number;
  loops: number;
}

/** Small seeded random numbers, so a seed gives the same layout again. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MARGIN = 4; // studs of rail and support either side of the centre line

/**
 * Swaps level straights for the same length in shorter ones (or the other way) when that's what
 * the owned track allows: a straight 16 is two straight 8s, a straight 8 two straight 4s.
 */
export function fitOwnedStraights(layout: Layout, owned: Record<string, number> | null): Layout {
  if (!owned) return layout;
  const pieces = layout.pieces.map((p) => ({ ...p }));
  const count = (id: string) => pieces.filter((p) => p.piece === id).length;
  const PART = { straight16: "25059", straight8: "26022", straight4: "80562" } as const;
  const have = (id: keyof typeof PART) => owned[PART[id]] ?? 0;
  const split = (from: keyof typeof PART, to: keyof typeof PART) => {
    while (count(from) > have(from) && count(to) + 2 <= have(to)) {
      const i = pieces.findIndex((p) => p.piece === from && !p.lift);
      if (i < 0) break;
      const { wheels } = pieces[i];
      const half = wheels ? { piece: to, reversed: false, wheels } : { piece: to, reversed: false };
      pieces.splice(i, 1, { ...half }, { ...half });
    }
  };
  split("straight16", "straight8");
  split("straight8", "straight4");
  split("straight16", "straight8");
  return { ...layout, pieces };
}

/** Fits the owned parts, if there's a limit. */
function fitsParts(layout: Layout, owned: Record<string, number> | null): boolean {
  if (!owned) return true;
  return partsCount(layout).every((p) => (owned[p.partNumber] ?? 0) >= p.quantity);
}

function tryOne(rand: () => number, opts: GenerateOptions): Layout | null {
  const W = opts.maxWidth ?? Infinity;
  const D = opts.maxDepth ?? Infinity;
  const plan: Plan[] = ["S16", "S16"];
  const kind: string[] = ["station", "station"];
  const used = new Map<string, number>();
  let s: State = { x: 0, z: 0, h: 0 };
  let minX = 0;
  let maxX = 0;
  let minZ = 0;
  let maxZ = 0;
  const fits = (pts: [number, number][]) => {
    let a = minX;
    let b = maxX;
    let c = minZ;
    let d = maxZ;
    for (const [x, z] of pts) {
      a = Math.min(a, x);
      b = Math.max(b, x);
      c = Math.min(c, z);
      d = Math.max(d, z);
    }
    // Either way round on the table.
    const w = b - a + 2 * MARGIN;
    const h = d - c + 2 * MARGIN;
    return (w <= W && h <= D) || (w <= D && h <= W);
  };
  const lay = (p: Plan) => {
    const pts = stepPoints(s, p);
    pts.forEach((q, k) => {
      const prev: [number, number] = k ? pts[k - 1] : [s.x, s.z];
      const axis = Math.abs(q[0] - prev[0]) >= Math.abs(q[1] - prev[1]) ? 1 : 2;
      used.set(cellKey(q), ((used.get(cellKey(q)) ?? 0) & 3) | axis | ((plan.length - 1) << 2));
      minX = Math.min(minX, q[0]);
      maxX = Math.max(maxX, q[0]);
      minZ = Math.min(minZ, q[1]);
      maxZ = Math.max(maxZ, q[1]);
    });
    s = step(s, p);
  };
  // Station.
  lay("S16");
  lay("S16");
  const knobs = STYLE_KNOBS[opts.design ?? "balanced"];
  const between = ([a, b]: [number, number]) => a + Math.floor(rand() * (b - a + 1));
  const canLoop = !!opts.loops && (!opts.owned || (opts.owned["80564"] ?? 0) >= 4);
  let loops = 0;
  // Optional turn before the lift, then the lift run.
  if (rand() < 0.4) {
    const t: Plan = rand() < 0.7 ? "R" : "L";
    plan.push(t);
    kind.push("");
    lay(t);
  }
  const liftRun = between(knobs.liftRun);
  for (let k = 0; k < liftRun; k++) {
    if (!fits(stepPoints(s, "S16"))) return null;
    plan.push("S16");
    kind.push("lift_hill");
    lay("S16");
  }
  // Random walk. Right turns are favoured: they're the ones that can drop. A loop needs speed, so
  // it only comes a few pieces after the lift, once there's been room for a drop.
  const moves = between(knobs.moves);
  let crossings = 0;
  for (let k = 0; k < moves; k++) {
    const turn = knobs.turns;
    const loopChance = canLoop && loops < 2 && k >= 3 && plan[plan.length - 1] === "S16" ? 0.12 : 0;
    const options: [Plan, number][] = [
      ["O", loopChance],
      ["S16", (1 - turn) * 0.82 * (1 - loopChance)],
      ["S8", (1 - turn) * 0.18 * (1 - loopChance)],
      ["R", turn * 0.65 * (1 - loopChance)],
      ["L", turn * 0.35 * (1 - loopChance)],
    ];
    let placed = false;
    for (let attempt = 0; attempt < 6 && !placed; attempt++) {
      let r = rand();
      let p: Plan = "S16";
      for (const [q, w] of options) {
        if ((r -= w) <= 0) {
          p = q;
          break;
        }
      }
      const pts = stepPoints(s, p);
      if (!fits(pts)) continue;
      // Stay off existing track, apart from the odd square crossing.
      const hits = pts.filter((q) => used.has(cellKey(q))).length;
      if (hits > 0) {
        if (p !== "S16" || hits > 2 || crossings >= 2 || rand() < 0.5) continue;
        crossings++;
      }
      plan.push(p);
      kind.push("");
      lay(p);
      if (p === "O") {
        loops++;
        // Level track out of the loop.
        if (fits(stepPoints(s, "S16")) && !stepPoints(s, "S16").some((q) => used.has(cellKey(q)))) {
          plan.push("S16");
          kind.push("");
          lay("S16");
        }
      }
      placed = true;
    }
    if (!placed) break;
  }
  const close = closePlan(s, used, 14);
  if (!close) return null;
  for (const p of close) {
    if (!fits(stepPoints(s, p))) return null;
    plan.push(p);
    kind.push("");
    lay(p);
  }
  // A lift between about 12 and 48 bricks; the planner lowers it if the track can't come down.
  const liftLdu = 288 + between(knobs.lift) * 144 - 144;
  const ride: AtlasRide = {
    id: "generated",
    name: opts.name ?? "Designed for you",
    park: "",
    heightM: liftLdu / (20 * 1.6),
    lines: [],
    sections: [],
  };
  const r = fromPlan(ride, plan, kind, 1, [], opts.style);
  if (!r || !r.closed || r.collisions > 0 || !r.completes) return null;
  return { ...r.layout, name: opts.name ?? "Designed for you" };
}

/** Tries random layouts for a while and returns the best that work, best first (up to `count`). */
export function generateDesigns(opts: GenerateOptions): Generated[] {
  const start = Date.now();
  const rand = rng(opts.seed ?? Date.now());
  const budget = opts.timeMs ?? 3000;
  const knobs = STYLE_KNOBS[opts.design ?? "balanced"];
  const found: (Generated & { score: number; key: string })[] = [];
  let tries = 0;
  while (Date.now() - start < budget) {
    tries++;
    const made = tryOne(rand, opts);
    if (!made) continue;
    const layout = fitOwnedStraights(made, opts.owned);
    if (!fitsParts(layout, opts.owned)) continue;
    const computed = computeLayout(layout);
    const sim = simulate(computed);
    if (!sim.completed) continue;
    const ys = computed.pieces.map((p) => p.exit.t[1]);
    const height = Math.max(0, ...ys) / 24;
    const curves = layout.pieces.filter((p) => p.piece === "curve90" || p.piece === "curveRise").length;
    const drops = layout.pieces.filter((p) => !p.lift && (p.piece === "steep" || p.piece === "rampLargeUpper")).length;
    const hills = layout.pieces.filter((p) => !p.lift && p.piece === "rampLargeLower" && p.reversed).length;
    const loops = layout.pieces.filter((p) => p.piece === "loopQuarter").length / 4;
    // Long level stretches are dull: count straights beyond the third in a row.
    let flatRun = 0;
    let dull = 0;
    computed.pieces.forEach((wp) => {
      const level = Math.abs(wp.entry.t[1] - wp.exit.t[1]) < 1 && (wp.placed.piece === "straight16" || wp.placed.piece === "straight8");
      flatRun = level ? flatRun + 1 : 0;
      if (flatRun > 3) dull++;
    });
    // Footprint in square studs, per 32x32 baseplate.
    const xs = computed.pieces.flatMap((wp) => wp.points.map((q) => q[0] / 20));
    const zs = computed.pieces.flatMap((wp) => wp.points.map((q) => q[2] / 20));
    const plates = ((Math.max(...xs) - Math.min(...xs)) * (Math.max(...zs) - Math.min(...zs))) / 1024;
    const score =
      layout.pieces.length * 0.5 * knobs.length -
      plates * knobs.area +
      height * knobs.tall +
      curves * knobs.twist +
      drops * 2 +
      hills * 3 +
      loops * 8 -
      dull * 1.5 +
      Math.min(2, sim.frictionMargin ?? 0) * 4 -
      supportClashes(computed).reduce((a, c) => a + (c.bridged ? 1 : 4), 0);
    // Designs count as the same if they have the same pieces in the same order.
    const key = layout.pieces.map((p) => p.piece[0] + (p.reversed ? "r" : "")).join("");
    if (found.some((f) => f.key === key)) continue;
    found.push({
      layout,
      score,
      key,
      tries: 0,
      pieces: layout.pieces.length,
      heightBricks: Math.round(height),
      timeS: sim.time,
      loops,
    });
    found.sort((x, y) => y.score - x.score);
    found.length = Math.min(found.length, Math.max(1, opts.count ?? 1));
  }
  return found.map(({ score: _s, key: _k, ...g }) => ({ ...g, tries }));
}

/** The single best design, or null. */
export function generateLayout(opts: GenerateOptions): Generated | null {
  return generateDesigns({ ...opts, count: 1 })[0] ?? null;
}
