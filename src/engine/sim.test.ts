import { describe, expect, it } from 'vitest';
import { computeLayout, type PlacedPiece } from './layout';
import { DEFAULT_PARAMS, forcesAtDistance, G, simulate } from './sim';
import { METRES_PER_LDU } from './math';
import { TEMPLATES } from './templates';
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
  P('curve90'),
  P('curve90'),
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
});
