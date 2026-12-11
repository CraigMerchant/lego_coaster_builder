import { describe, expect, it } from 'vitest';
import { computeLayout, type PlacedPiece } from './layout';
import { DEFAULT_PARAMS, forcesAtDistance, G, simulate } from './sim';
import { METRES_PER_LDU } from './math';
import { TEMPLATES } from './templates';
import { styleOf } from './style';
const TEMPLATES_LIFT_DROP = TEMPLATES.find((t) => t.id === 'lift-drop')!.layout.pieces;

const P = (piece: PlacedPiece['piece'], reversed = false, lift = false): PlacedPiece => ({ piece, reversed, lift });

// Chain lift up 18 bricks, straight drop, U-turn, run back along the floor, U-turn into the lift.
const liftAndDrop: PlacedPiece[] = [
  P('rampLargeLower', true, true),
  P('steep', true, true),
  P('rampLargeUpper', true, true),
  P('rampLargeUpper'),
  P('steep'),
  P('rampLargeLower'),
  P('curve90'),
  P('curve90'),
  ...Array.from({ length: 10 }, () => P('straight8')),
  // The U-turn back into the lift is on drive wheels, as at the stations of the real sets.
  { piece: 'curve90', reversed: false, wheels: true },
  { piece: 'curve90', reversed: false, wheels: true },
];

describe('simulation', () => {
  it('without friction, a drop of h gives speed sqrt(2gh)', () => {
    const c = computeLayout({ name: 'drop', pieces: [P('rampLargeUpper'), P('steep'), P('rampLargeLower')] });
    const r = simulate(c, { rolling: 0, curveDrag: 0, liftSpeed: 0, wheelSpeed: 0, startSpeed: 0.0001 });
    const h = 432 * METRES_PER_LDU;
    expect(r.completed).toBe(true);
    expect(r.speeds[r.speeds.length - 1]).toBeCloseTo(Math.sqrt(2 * G * h), 2);
  });

  it('a lift hill circuit completes with margin', () => {
    const c = computeLayout({ name: 'lift', pieces: liftAndDrop });
    expect(c.closure.closed).toBe(true);
    const r = simulate(c);
    expect(r.completed).toBe(true);
    expect(r.frictionMargin).toBeGreaterThan(1);
    expect(r.maxSpeed).toBeGreaterThan(0.8);
  });

  it('stalls when the second hill is as tall as the first', () => {
    const pieces: PlacedPiece[] = [
      P('rampSmall', true, true),
      P('rampSmall'),
      P('straight8'),
      P('rampSmall', true), // same height again: friction means it can't make it
      P('straight8'),
    ];
    // One car on its own: friction means it can't get back up to the same height.
    const r = simulate(computeLayout({ name: 'twin', pieces }), { ...DEFAULT_PARAMS, cars: 1 });
    expect(r.completed).toBe(false);
    expect(r.stallPiece).toBe(3);
  });

  it('the chain keeps hold of the train until its last car is off the lift', () => {
    const pieces: PlacedPiece[] = [
      P('rampLargeLower', true, true),
      P('rampLargeUpper', true, true),
      P('rampLargeUpper'),
      P('rampLargeLower'),
      P('straight16'),
    ];
    const layout = computeLayout({ name: 'hold', pieces });
    const one = simulate(layout, { ...DEFAULT_PARAMS, cars: 1 });
    const three = simulate(layout);
    // Just over the top, one car is already speeding up; the train is still held by its tail.
    const top = one.samples.find((smp) => smp.piece === 2)!.s;
    const i = one.samples.findIndex((smp) => smp.s > top + 150 * METRES_PER_LDU);
    expect(one.speeds[i]).toBeGreaterThan(DEFAULT_PARAMS.liftSpeed);
    expect(three.speeds[i]).toBeCloseTo(DEFAULT_PARAMS.liftSpeed, 5);
  });

  it('a flat oval with no lift barely moves and reports a stall', () => {
    const pieces = [P('straight8'), P('curve90'), P('curve90'), P('straight8'), P('curve90'), P('curve90')];
    const r = simulate(computeLayout({ name: 'flat', pieces }), { ...DEFAULT_PARAMS, startSpeed: 0.05 });
    expect(r.completed).toBe(false);
  });

  it('drive wheels carry the train across a level top section that it would otherwise stall on', () => {
    const top = (wheels: boolean): PlacedPiece[] => [
      P('rampLargeLower', true, true),
      P('rampLargeUpper', true, true),
      { piece: 'straight16', reversed: false, wheels },
      { piece: 'straight16', reversed: false, wheels },
      P('rampLargeUpper'),
      P('rampLargeLower'),
    ];
    expect(simulate(computeLayout({ name: 'no wheels', pieces: top(false) })).completed).toBe(false);
    const r = simulate(computeLayout({ name: 'wheels', pieces: top(true) }));
    expect(r.completed).toBe(true);
  });

  it('drive wheels also brake a fast train to wheel speed', () => {
    const pieces: PlacedPiece[] = [
      P('rampLargeUpper'),
      P('steep'),
      P('rampLargeLower'),
      { piece: 'straight16', reversed: false, wheels: true },
    ];
    const r = simulate(computeLayout({ name: 'brake', pieces }));
    expect(r.speeds[r.speeds.length - 1]).toBeCloseTo(DEFAULT_PARAMS.wheelSpeed, 5);
  });

  it('a chain lift on a level piece is ignored', () => {
    const pieces: PlacedPiece[] = [{ piece: 'straight16', reversed: false, lift: true }, P('straight16')];
    const r = simulate(computeLayout({ name: 'x', pieces }));
    expect(r.samples.some((smp) => smp.lift)).toBe(false);
  });

  it('a full loop after a big drop completes', () => {
    const pieces: PlacedPiece[] = [
      { piece: 'elevator', reversed: false, height: 40 },
      P('rampLargeUpper'),
      P('steep'),
      P('steep'),
      P('steep'),
      P('rampLargeLower'),
      P('loopQuarter'),
      P('loopQuarter', true),
      P('loopQuarter'),
      P('loopQuarter', true),
      P('straight8'),
    ];
    const r = simulate(computeLayout({ name: 'loop', pieces }));
    expect(r.completed).toBe(true);
    expect(r.maxG).toBeGreaterThan(1.5);
  });

  it('riders feel 1 g on the level and more at the bottom of a dip', () => {
    const layout = computeLayout({ name: 'dip', pieces: TEMPLATES_LIFT_DROP });
    const r = simulate(layout);
    const flat = forcesAtDistance(r, r.samples[3].s);
    expect(flat.vertical).toBeCloseTo(1, 1);
    let most = 0;
    for (const smp of r.samples) most = Math.max(most, forcesAtDistance(r, smp.s).vertical);
    expect(most).toBeGreaterThan(1.3);
  });

  describe('calibrated against filmed runs of the real sets (docs/CALIBRATION.md)', () => {
    const timeline = (id: string, extra: Partial<typeof DEFAULT_PARAMS> = {}) => {
      const t = TEMPLATES.find((x) => x.id === id)!;
      const r = simulate(computeLayout(t.layout), { ...DEFAULT_PARAMS, ...extra, carSpacing: styleOf(t.layout.style).carSpacing });
      const start: Record<number, number> = {};
      let T = 0;
      for (let i = 0; i < r.samples.length; i++) {
        if (i > 0) T += (r.samples[i].s - r.samples[i - 1].s) / Math.max(1e-6, (r.speeds[i] + r.speeds[i - 1]) / 2);
        start[r.samples[i].piece] ??= T;
      }
      return { r, start, end: T };
    };

    it('10261: the first drop and the run back take about as long as filmed', () => {
      const { r, start, end } = timeline('official-10261');
      expect(r.completed).toBe(true);
      // Filmed: release to the far crest about 0.75 s, far crest to the station about 3.9 s.
      expect(start[24] - start[18]).toBeGreaterThan(0.5);
      expect(start[24] - start[18]).toBeLessThan(0.9);
      expect(end - start[24]).toBeGreaterThan(3);
      expect(end - start[24]).toBeLessThan(4.5);
      // The real train crawls over the far crest: it gets round, but without much to spare.
      expect(r.frictionMargin!).toBeLessThan(2);
    });

    it('10303: the carriage shoves the train off, and it is back at the station in about 2.5 s', () => {
      const { r, start, end } = timeline('official-10303');
      expect(r.completed).toBe(true);
      expect(start[4] - start[3]).toBeLessThan(0.8);
      expect(end - start[3]).toBeGreaterThan(2.2);
      expect(end - start[3]).toBeLessThan(3.4);
    });

    it('lift speed changes the ride time but never whether it gets round', () => {
      for (const id of ['official-10261', 'official-10303', 'lift-drop', 'tight-loop']) {
        const slow = timeline(id, { liftSpeed: 0.06 });
        const fast = timeline(id, { liftSpeed: 0.12 });
        expect(slow.r.completed, id).toBe(true);
        expect(fast.r.completed, id).toBe(true);
        expect(fast.r.time, id).toBeLessThan(slow.r.time);
      }
    });
  });
});
