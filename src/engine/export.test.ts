import { describe, expect, it } from 'vitest';
import { TEMPLATES } from './templates';
import { computeLayout, findCollisions } from './layout';
import { DEFAULT_PARAMS, simulate } from './sim';
import { decodeLayout, encodeLayout, mechanicsParts, toBrickLinkXml, toLDraw, toRebrickableCsv } from './export';
import { supportColumns } from './supports';

describe('templates', () => {
  for (const t of TEMPLATES) {
    it(`${t.name} closes, has no collisions and completes a lap`, () => {
      const c = computeLayout(t.layout);
      expect(c.closure.closed, c.closure.description).toBe(true);
      expect(findCollisions(c)).toHaveLength(0);
      expect(c.badJoints).toEqual([]);
      const r = simulate(c);
      expect(r.completed).toBe(true);
    });
  }
});

describe('exports', () => {
  const layout = TEMPLATES.find((t) => t.id === 'lift-drop')!.layout;

  it('LDraw export has one line per real piece', () => {
    const ldr = toLDraw(layout, { supports: false });
    const partLines = ldr.split('\n').filter((l) => l.startsWith('1 '));
    expect(partLines).toHaveLength(layout.pieces.length);
    expect(partLines[0]).toMatch(/26559\.dat$/);
    // 15 tokens: type, colour, xyz, 9 matrix values, file.
    expect(partLines[0].split(' ')).toHaveLength(15);
  });

  it('LDraw export includes the support columns', () => {
    const lines = toLDraw(layout).split('\n').filter((l) => l.startsWith('1 '));
    const computed = computeLayout(layout);
    const cols = supportColumns(computed);
    const bricks = cols.flatMap((c) => c.columns).reduce((a, c) => a + c.bricks, 0);
    expect(lines.filter((l) => l.endsWith(' 3941.dat'))).toHaveLength(bricks);
    expect(lines.filter((l) => l.endsWith(' 3022.dat'))).toHaveLength(cols.length);
    expect(lines.filter((l) => l.endsWith(' 3068b.dat'))).toHaveLength(cols.length);
    // The chain lift and its gears come too.
    expect(lines.filter((l) => l.endsWith(' 3711.dat')).length).toBeGreaterThan(20);
    expect(lines.filter((l) => l.endsWith(' 94925.dat'))).toHaveLength(2);
    // The parts lists count them too.
    expect(toRebrickableCsv(layout)).toContain(`3941,9999,${bricks}`);
  });

  it('a level straight exports with its centre 80 LDU along from the start', () => {
    const ldr = toLDraw({ name: 't', pieces: [{ piece: 'straight8', reversed: false }] });
    const line = ldr.split('\n').find((l) => l.startsWith('1 '))!;
    expect(line).toBe('1 191 80 0 0 1 0 0 0 1 0 0 0 1 26022.dat');
  });

  it('BrickLink and Rebrickable lists include counts', () => {
    expect(toBrickLinkXml(layout)).toContain('<ITEMID>25059</ITEMID>');
    expect(toRebrickableCsv(layout)).toContain('25059,9999,3');
  });

  it('share codes round-trip', () => {
    for (const t of TEMPLATES) {
      const decoded = decodeLayout(encodeLayout(t.layout));
      expect(decoded).not.toBeNull();
      expect(decoded!.name).toBe(t.layout.name);
      expect(decoded!.pieces.map((p) => [p.piece, p.reversed, !!p.lift, !!p.wheels, p.height ?? null])).toEqual(
        t.layout.pieces.map((p) => [p.piece, p.reversed, !!p.lift, !!p.wheels, p.height ?? null]),
      );
    }
  });

  it('rejects garbage share codes', () => {
    expect(decodeLayout('nonsense')).toBeNull();
  });
});

import { ownedRails, shortfalls, SETS } from './inventory';
import { partsCount } from './layout';

describe('inventory', () => {
  it('10261 has 44 rail pieces, matching LEGO’s description', () => {
    const total = Object.values(SETS.find((s) => s.id === '10261')!.rails).reduce((a, b) => a + b, 0);
    expect(total).toBe(44);
  });
  it('combines sets', () => {
    expect(ownedRails(['10261', '10303'])['25061']).toBe(17);
  });
  it('the shelf starter can be built from 10261 alone', () => {
    const t = TEMPLATES.find((x) => x.id === 'compact')!;
    expect(shortfalls(t.layout, ['10261'])).toEqual([]);
  });
  it('reports what is missing', () => {
    const t = TEMPLATES.find((x) => x.id === 'tight-loop')!;
    const s = shortfalls(t.layout, ['10261']);
    expect(s.find((x) => x.partNumber === '80564')?.missing).toBe(4);
  });
});

describe('templates fit the sets they claim to', () => {
  it('every template can be built with 10261 and 10303 together, or says what else it needs', () => {
    // The City parks' layouts are checked against their own sets below.
    for (const t of TEMPLATES.filter((x) => !/official-60/.test(x.id))) {
      const short = shortfalls(t.layout, ['10261', '10303']);
      if (/Needs more track than 10261 and 10303 together/.test(t.description)) {
        expect(short.length, t.id).toBeGreaterThan(0);
        for (const s of short) expect(t.description, t.id).toContain(`${s.missing} more`);
        for (const s of short) expect(t.description, t.id).toContain(s.partNumber);
      } else expect(short, t.id).toEqual([]);
    }
  });
  it('templates that say they fit 10261 do', () => {
    for (const t of TEMPLATES.filter((x) => /10261 box|either box/.test(x.description)))
      expect(shortfalls(t.layout, ['10261']), t.id).toEqual([]);
  });
});

describe('official 10261 layout', () => {
  const t = TEMPLATES.find((x) => x.id === 'official-10261')!;
  it('uses the 42 circuit pieces of the set (44 minus the spare transfer-table pair)', () => {
    expect(t.layout.pieces).toHaveLength(42);
    const owned = ownedRails(['10261']);
    for (const p of partsCount(t.layout)) {
      const spare = p.partNumber === '25059' || p.partNumber === '26022' ? 1 : 0;
      expect(p.quantity, p.partNumber).toBe(owned[p.partNumber] - spare);
    }
  });
  it('closes exactly, which checks every piece shape it uses', () => {
    const c = computeLayout(t.layout);
    expect(c.closure.gap).toBeLessThan(0.01);
    expect(c.closure.angleError).toBeLessThan(0.01);
  });
});

describe('official 10303 layout', () => {
  const t = TEMPLATES.find((x) => x.id === 'official-10303')!;
  it('uses the circuit pieces of the set: the rest are tower, roof and spares', () => {
    const owned = ownedRails(['10303']);
    const used = Object.fromEntries(partsCount(t.layout).map((p) => [p.partNumber, p.quantity]));
    expect(used).toEqual({ '80564': 6, '80566': 3, '80562': 2, '26559': 6, '26022': 3, '34738': 1, '25061': 5, '26561': 1, '25059': 3 });
    for (const [part, n] of Object.entries(used)) expect(n, part).toBeLessThanOrEqual(owned[part]);
  });
  it('closes, with the station tilt levelled again by the tower', () => {
    const c = computeLayout(t.layout);
    expect(c.closure.closed).toBe(true);
    expect(c.closure.gap).toBeLessThan(2);
    expect(c.badJoints).toEqual([]);
  });
  it('rolls out of the station and completes the circuit', () => {
    const s = simulate(computeLayout(t.layout));
    expect(s.completed).toBe(true);
  });
  it('exports the drop bend as two curves on edge', () => {
    const ldr = toLDraw(t.layout);
    expect(ldr.match(/ 25061\.dat/g)).toHaveLength(5);
    expect(ldr).toContain('Fold onto a ramp on its side');
  });
});

describe('track style', () => {
  it('survives a share link and colours the LDraw export', () => {
    const t = TEMPLATES.find((x) => x.id === 'official-10261')!;
    expect(decodeLayout(encodeLayout(t.layout))?.style).toBe('10261');
    expect(toLDraw(t.layout)).toMatch(/^1 4 /m);
    const plain = TEMPLATES.find((x) => x.id === 'compact')!;
    expect(decodeLayout(encodeLayout(plain.layout))?.style).toBeUndefined();
    expect(toLDraw(plain.layout)).toMatch(/^1 191 /m);
  });
});

describe('LEGO City parks', () => {
  for (const id of ['60421', '60501'] as const) {
    it(`${id} uses exactly the rails in the set, closes and gets round`, () => {
      const t = TEMPLATES.find((x) => x.id === `official-${id}`)!;
      const owned = SETS.find((s) => s.id === id)!.rails;
      const used = Object.fromEntries(partsCount(t.layout).map((p) => [p.partNumber, p.quantity]));
      expect(used).toEqual(owned);
      const c = computeLayout(t.layout);
      expect(c.closure.closed).toBe(true);
      expect(findCollisions(c)).toHaveLength(0);
      expect(simulate(c).completed).toBe(true);
      // Its look survives a share link.
      expect(decodeLayout(encodeLayout(t.layout))!.style).toBe(id);
      // Pushed by hand: no chain or drive wheels in the download.
      const ldr = toLDraw(t.layout);
      expect(ldr).not.toContain('3711.dat');
      expect(ldr).not.toContain('30648.dat');
    });
  }
});

describe('accelerator', () => {
  const t = TEMPLATES.find((x) => x.id === 'launch-loop')!;
  it('survives a share link', () => {
    const decoded = decodeLayout(encodeLayout(t.layout))!;
    expect(decoded.pieces.filter((p) => p.launch)).toHaveLength(1);
    expect(decoded.pieces[2].launch).toBe(true);
  });
  it('is only kept on straights long enough for it', () => {
    const code = encodeLayout({ name: '', pieces: [{ piece: 'curve90', reversed: false, launch: true }] });
    expect(decodeLayout(code)!.pieces[0].launch).toBeUndefined();
  });
  it('fires the train out at launch speed, into the loop and round', () => {
    const r = simulate(computeLayout(t.layout));
    expect(r.completed).toBe(true);
    const on = r.samples.findIndex((s) => s.piece === 2);
    const after = r.samples.findIndex((s) => s.piece === 3);
    expect(r.speeds[after]).toBeGreaterThan(2);
    expect(r.speeds[on]).toBeGreaterThan(DEFAULT_PARAMS.wheelSpeed);
  });
  it('exports its parts, tyres and motor included', () => {
    const ldr = toLDraw(t.layout, { supports: false, mechanics: true });
    expect(ldr).toContain('6578.dat');
    expect(ldr).toContain('2994.dat');
    expect(ldr).toContain('58121c01.dat');
    const parts = mechanicsParts(computeLayout(t.layout), t.layout.style);
    expect(parts.find((p) => p.partNumber === '6578')?.quantity).toBe(2);
    expect(parts.find((p) => p.partNumber === '58121c01')?.quantity).toBe(1);
  });
});
