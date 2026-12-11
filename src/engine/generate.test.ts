import { describe, expect, it } from 'vitest';
import { generateLayout, fitOwnedStraights } from './generate';
import { ownedRails } from './inventory';
import { computeLayout, findCollisions, partsCount } from './layout';
import { simulate } from './sim';

describe('design one for me', () => {
  it('designs a working layout from the 10261 box that fits a space', () => {
    const owned = ownedRails(['10261']);
    const r = generateLayout({ owned, maxWidth: 160, maxDepth: 120, timeMs: 2500, seed: 11 });
    expect(r).not.toBeNull();
    const c = computeLayout(r!.layout);
    expect(c.closure.closed).toBe(true);
    expect(findCollisions(c)).toHaveLength(0);
    expect(simulate(c).completed).toBe(true);
    for (const p of partsCount(r!.layout)) expect(p.quantity).toBeLessThanOrEqual(owned[p.partNumber] ?? 0);
    const xs = c.pieces.flatMap((p) => p.points.map((q) => q[0] / 20));
    const zs = c.pieces.flatMap((p) => p.points.map((q) => q[2] / 20));
    const w = Math.max(...xs) - Math.min(...xs);
    const d = Math.max(...zs) - Math.min(...zs);
    expect(Math.min(w, d)).toBeLessThanOrEqual(120);
    expect(Math.max(w, d)).toBeLessThanOrEqual(160);
  }, 20000);

  it('splits straights when that is what you own', () => {
    const layout = { name: 't', pieces: [{ piece: 'straight16' as const, reversed: false, wheels: true }] };
    const out = fitOwnedStraights(layout, { '25059': 0, '26022': 2 });
    expect(out.pieces).toEqual([
      { piece: 'straight8', reversed: false, wheels: true },
      { piece: 'straight8', reversed: false, wheels: true },
    ]);
  });
});
