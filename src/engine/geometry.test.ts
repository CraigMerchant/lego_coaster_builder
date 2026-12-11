import { describe, expect, it } from 'vitest';
import { allVariants, getVariant, PIECE_ORDER, PIECES } from './pieces';
import { computeLayout, findCollisions, type Layout, type PlacedPiece, partsCount } from './layout';
import { forwardOf, length, sub, upOf } from './math';
import { suggestClosures } from './closure';
import { RAIL_FIX } from './railFix';

const P = (piece: PlacedPiece['piece'], reversed = false): PlacedPiece => ({ piece, reversed });

describe('piece library', () => {
  it('every variant path ends at its exit connector (or the rails beside it)', () => {
    for (const v of allVariants(true)) {
      // Where the rails stand off the joint (RAIL_FIX), the path ends that far out along the track's up.
      const fix = RAIL_FIX[v.def.id];
      const [startFix, endFix] = fix ? (v.reversed ? [fix[fix.length - 1], fix[0]] : [fix[0], fix[fix.length - 1]]) : [0, 0];
      const last = v.samples[v.samples.length - 1].p;
      expect(Math.abs(length(sub(last, v.exit.t)) - Math.abs(endFix)), `${v.def.id} reversed=${v.reversed}`).toBeLessThan(0.01);
      const first = v.samples[0].p;
      expect(Math.abs(length(first) - Math.abs(startFix)), `${v.def.id} start`).toBeLessThan(0.01);
    }
  });

  it('pieces that meet have their rail paths meet too', () => {
    // A steep run, a loop and back: no jumps between pieces' paths.
    const pieces: PlacedPiece[] = [
      { piece: 'rampLargeLower', reversed: true },
      { piece: 'steep', reversed: true },
      { piece: 'rampLargeUpper', reversed: true },
      { piece: 'loopQuarter', reversed: false },
      { piece: 'loopQuarter', reversed: true },
    ];
    const c = computeLayout({ name: 'joins', pieces });
    for (let i = 1; i < c.pieces.length; i++) {
      const a = c.pieces[i - 1].points;
      const b = c.pieces[i].points;
      expect(length(sub(a[a.length - 1], b[0])), `between ${i - 1} and ${i}`).toBeLessThan(1.5);
    }
  });

  it('straight 8L is 8 studs long and level', () => {
    const v = getVariant('straight8', false);
    expect(v.exit.t[0]).toBeCloseTo(160);
    expect(v.exit.t[1]).toBeCloseTo(0);
    expect(v.exit.t[2]).toBeCloseTo(0);
  });

  it('flat curve turns 90° left on a 12-stud radius', () => {
    const v = getVariant('curve90', false);
    expect(v.exit.t[0]).toBeCloseTo(240);
    expect(v.exit.t[2]).toBeCloseTo(-240);
    const f = forwardOf(v.exit);
    expect(f[0]).toBeCloseTo(0);
    expect(f[2]).toBeCloseTo(-1);
  });

  it('reversed flat curve turns right', () => {
    const v = getVariant('curve90', true);
    expect(v.exit.t[0]).toBeCloseTo(240);
    expect(v.exit.t[2]).toBeCloseTo(240);
  });

  it('ramps drop the right number of bricks', () => {
    expect(getVariant('rampSmall', false).exit.t[1]).toBeCloseTo(-72);
    expect(getVariant('rampSmall', true).exit.t[1]).toBeCloseTo(72);
    expect(getVariant('rampLargeUpper', false).exit.t[1]).toBeCloseTo(-144);
    expect(getVariant('rampLargeLower', false).exit.t[1]).toBeCloseTo(-144);
    expect(getVariant('steep', false).exit.t[1]).toBeCloseTo(-144);
    expect(getVariant('curveRise', false).exit.t[1]).toBeCloseTo(72);
  });

  it('ramps stay level at both connectors', () => {
    for (const id of ['rampSmall', 'rampLargeUpper', 'rampLargeLower', 'steep', 'curveRise'] as const)
      for (const rev of [false, true]) {
        const v = getVariant(id, rev);
        expect(upOf(v.exit)[1], `${id} ${rev}`).toBeCloseTo(1);
      }
  });

  it('a loop of alternating quarters (as in 10303) exits level, shifted 8 studs sideways', () => {
    const c = computeLayout({
      name: 'loop',
      pieces: [P('loopQuarter'), P('loopQuarter', true), P('loopQuarter'), P('loopQuarter', true)],
    });
    const f = forwardOf(c.end);
    expect(f[0]).toBeCloseTo(1);
    expect(upOf(c.end)[1]).toBeCloseTo(1);
    expect(c.end.t[0]).toBeCloseTo(0);
    expect(c.end.t[1]).toBeCloseTo(0);
    expect(Math.abs(c.end.t[2])).toBeCloseTo(160, 0);
    // Measured: 574 LDU across, 463 LDU tall.
    const ys = c.pieces.flatMap((w) => w.points.map((p) => p[1]));
    expect(Math.max(...ys)).toBeCloseTo(463.2, 0);
  });

  it('every piece in the order list exists', () => {
    for (const id of PIECE_ORDER) expect(PIECES[id]).toBeDefined();
  });
});

describe('layout', () => {
  const oval: Layout = {
    name: 'oval',
    pieces: [P('straight8'), P('curve90'), P('curve90'), P('straight8'), P('curve90'), P('curve90')],
  };

  it('an oval of 4 curves and 2 straights closes', () => {
    const c = computeLayout(oval);
    expect(c.closure.closed).toBe(true);
    expect(c.closure.gap).toBeLessThan(0.01);
  });

  it('an open layout reports where the station is', () => {
    const c = computeLayout({ name: 'x', pieces: oval.pieces.slice(0, 5) });
    expect(c.closure.closed).toBe(false);
    expect(c.closure.description).toMatch(/Open/);
  });

  it('a drop and climb with curves closes', () => {
    const c = computeLayout({
      name: 'hill',
      pieces: [
        P('rampLargeLower', true), // level, then up
        P('rampLargeUpper', true), // up to crest
        P('curve90'),
        P('curve90'),
        P('rampLargeUpper'), // crest, then down
        P('rampLargeLower'), // down to level
        P('curve90'),
        P('curve90'),
      ],
    });
    expect(c.end.t[1]).toBeCloseTo(0);
    expect(c.closure.closed).toBe(true);
  });

  it('the oval has no collisions', () => {
    expect(findCollisions(computeLayout(oval))).toHaveLength(0);
  });

  it('track that crosses itself at the same height collides', () => {
    // A figure of eight at one level must cross itself.
    const pieces = [
      P('straight8'), P('straight8'),
      P('curve90'), P('curve90'), P('curve90'),
      P('straight8'), P('straight8'),
      P('curve90', true), P('curve90', true), P('curve90', true),
    ];
    const c = computeLayout({ name: 'eight', pieces });
    expect(findCollisions(c).length).toBeGreaterThan(0);
  });

  it('counts parts by part number', () => {
    const counts = partsCount(oval);
    expect(counts.find((c) => c.partNumber === '25061')?.quantity).toBe(4);
    expect(counts.find((c) => c.partNumber === '26022')?.quantity).toBe(2);
  });
});

describe('rail angles at joints', () => {
  it('a crest followed by a level piece is a bad joint', () => {
    const c = computeLayout({ name: 'x', pieces: [P('rampLargeUpper'), P('rampSmall')] });
    expect(c.badJoints).toEqual([{ index: 1, previous: 0 }]);
  });
  it('crest, steep, run-out joins cleanly', () => {
    const c = computeLayout({ name: 'x', pieces: [P('rampLargeUpper'), P('steep'), P('rampLargeLower'), P('straight8')] });
    expect(c.badJoints).toEqual([]);
  });
  it('a climb uses the reversed pieces cleanly', () => {
    const c = computeLayout({ name: 'x', pieces: [P('rampLargeLower', true), P('steep', true), P('rampLargeUpper', true)] });
    expect(c.badJoints).toEqual([]);
  });
});

describe('closure search', () => {
  it('finds the missing curve of an oval', () => {
    const open = computeLayout({
      name: 'x',
      pieces: [P('straight8'), P('curve90'), P('curve90'), P('straight8'), P('curve90')],
    });
    const s = suggestClosures(open.start, open.end, 2);
    expect(s.length).toBeGreaterThan(0);
    expect(s[0].pieces).toEqual([{ piece: 'curve90', reversed: false }]);
  });
});
