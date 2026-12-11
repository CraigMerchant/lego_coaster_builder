import { compose, cross, normalize, type Transform, type Mat3, type Vec3 } from './math';
import { computeLayout, type Layout, partsCount, type PlacedPiece } from './layout';
import { styleOf, type TrackStyle } from './style';
import { SUPPORT_PARTS, supportColumns, supportParts } from './supports';
import { accelerators, chainLinks, chainLoops, driveWheels } from './mechanics';
import acceleratorLdr from './accelerator.ldr?raw';
import { getVariant, partOriginInLocal, PIECES, type PieceId } from './pieces';

/** LDraw colour used when a piece has none (Bright Light Orange, the 10303 rail colour). */
export const DEFAULT_LDRAW_COLOR = 191;

const flipC = (t: Transform): Transform => {
  // C = diag(1, -1, -1): converts between app axes and LDraw axes. C⁻¹ = C.
  const r = t.r;
  const cr: Mat3 = [r[0], -r[1], -r[2], -r[3], r[4], r[5], -r[6], r[7], r[8]];
  const ct: Vec3 = [t.t[0], -t.t[1], -t.t[2]];
  return { r: cr, t: ct };
};

const fmt = (n: number) => {
  const v = Math.abs(n) < 1e-6 ? 0 : n;
  return Number(v.toFixed(4)).toString();
};

/** LDraw model with one line per rail piece. Studio and LDCad can open it. */
export function toLDraw(layout: Layout, opts: { supports?: boolean; mechanics?: boolean } = {}): string {
  const computed = computeLayout(layout);
  const withSupports = opts.supports ?? true;
  const withMechanics = opts.mechanics ?? withSupports;
  const lines = [
    `0 ${layout.name || 'Coaster layout'}`,
    `0 Name: ${slug(layout.name)}.ldr`,
    '0 Author: CoasterBrickBuilder',
    withSupports
      ? withMechanics
        ? '0 // Rails, supports, lift chain with its gears, and drive wheels. The trains are not included.'
        : '0 // Rails and support columns. The lift chain, drive wheels and trains are not included.'
      : '0 // Rail pieces only. Supports, lift chain, drive wheels and trains are not included.',
  ];
  for (const wp of computed.pieces) {
    const def = wp.variant.def;
    if (def.virtual) {
      lines.push(`0 // ${def.name} (not a LEGO part) between pieces ${wp.index} and ${wp.index + 1}`);
      continue;
    }
    const color = wp.placed.color ?? styleOf(layout.style).railColour;
    if (def.subParts) {
      for (const sp of def.subParts) {
        const local = compose(wp.variant.fromForward, flipC({ r: sp.r as Mat3, t: sp.t }));
        const world = flipC(compose(wp.entry, local));
        lines.push(['1', color, ...world.t.map(fmt), ...world.r.map(fmt), `${sp.part}.dat`].join(' '));
      }
      continue;
    }
    const origin = partOriginInLocal(def);
    // Estimated parts have no LDraw origin: place them at their entry joint and say so.
    const local = origin ? compose(wp.variant.fromForward, origin) : wp.variant.fromForward;
    if (!origin) lines.push(`0 // ${def.partNumber} position is estimated; check it in your editor`);
    const world = flipC(compose(wp.entry, local));
    const r = world.r;
    lines.push(
      ['1', color, ...world.t.map(fmt), ...r.map(fmt), `${def.partNumber}.dat`].join(' '),
    );
  }
  if (withSupports) {
    const style = styleOf(layout.style);
    const I: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const part = (colour: number, t: [number, number, number], r: Mat3, name: string) => {
      const w = flipC({ r, t });
      lines.push(['1', colour, ...w.t.map(fmt), ...w.r.map(fmt), `${name}.dat`].join(' '));
    };
    lines.push('0 // Supports');
    for (const c of supportColumns(computed)) {
      const j = c.joint;
      const at = (dy: number) => compose(j, { r: I, t: [0, dy, 0] });
      // Plate under the joint, tile over its studs, round bricks down to the floor (LDraw origins are
      // at the top of each part).
      const plate = at(-8);
      part(style.supportColour, plate.t, plate.r, SUPPORT_PARTS.plate.partNumber);
      const tile = at(8);
      part(style.railColour, tile.t, tile.r, SUPPORT_PARTS.tile.partNumber);
      if (c.bridge) {
        // A 2x10 plate under the joint, across the lower track.
        const [dx, dz] = c.bridge.dir;
        part(style.supportColour, [j.t[0], j.t[1] - 16, j.t[2]], [dx, 0, -dz, 0, 1, 0, dz, 0, dx], SUPPORT_PARTS.beam.partNumber);
      }
      // Round bricks, then round plates to make up the height, down to the floor.
      for (const col of c.columns) {
        for (let k = 0; k < col.bricks; k++)
          part(style.supportColour, [col.x, col.top - 24 * k, col.z], I, SUPPORT_PARTS.brick.partNumber);
        for (let k = 0; k < col.plates; k++)
          part(style.supportColour, [col.x, col.top - 24 * col.bricks - 8 * k, col.z], I, SUPPORT_PARTS.roundPlate.partNumber);
      }
    }
  }
  if (withMechanics) mechanicsLines(computed, styleOf(layout.style).lift === 'hand').forEach((l) => lines.push(l));
  return lines.join('\n') + '\n';
}

/** LDraw part lines: [colour, position, rotation, part]. */
type PartLine = [number, Vec3, Mat3, string];

// The drive wheel from the top of the 10261 lift, relative to the tyre centre (LDraw axes), read
// from the Studio model of the set: rim, tyre, and the red bush below that it turns on.
const WHEEL_PARTS: PartLine[] = [
  [71, [0, 0, 0], [0.9848, 0.1736, 0, 0, 0, 1, 0.1736, -0.9848, 0], '55982'],
  [256, [0, 0, 0], [0.1736, -0.9848, 0, 0, 0, 1, -0.9848, -0.1736, 0], '30648'],
  [4, [0, 30, 0], [0.8192, -0.5736, 0, 0, 0, 1, -0.5736, -0.8192, 0], '13971'],
];

/** App frame (columns a, b, c at p) for a part modelled in LDraw axes, as the 3D view places it. */
const frameOf = (a: Vec3, b: Vec3, c: Vec3, p: Vec3): Transform => ({
  r: [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]],
  t: p,
});

/** The accelerator's parts in its own frame (src/engine/accelerator.ldr). The motor is listed with
 * its cable (58121c01); the 3D view draws it without. */
const ACCELERATOR_PARTS = acceleratorLdr
  .split(/\r?\n/)
  .map((ln) => ln.trim().split(/\s+/))
  .filter((t) => t[0] === '1' && t.length >= 15)
  .map((t) => {
    const n = t.slice(2, 14).map(Number);
    const part = t[14].replace(/\.dat$/i, '');
    return { colour: Number(t[1]), t: [n[0], n[1], n[2]] as Vec3, r: n.slice(3) as Mat3, part: part === '58121' ? '58121c01' : part };
  });

/** Names for the accelerator's parts list. */
const ACCELERATOR_NAMES: Record<string, string> = {
  '2994': 'Wheel 30.4 x 14 VR',
  '6578': 'Tyre 30.4 x 14 VR',
  '3708': 'Technic axle 12',
  '32524': 'Technic beam 7',
  '32073': 'Technic axle 5',
  '43093': 'Technic axle pin with friction',
  '6558': 'Technic pin long with friction',
  '6538b': 'Technic axle connector',
  '43857': 'Technic beam 2',
  '6589': 'Technic gear 12 tooth bevel',
  '32278': 'Technic beam 15',
  '3647': 'Technic gear 8 tooth',
  '40490': 'Technic beam 9',
  '3705': 'Technic axle 4',
  '3648b': 'Technic gear 24 tooth',
  '4519': 'Technic axle 3',
  '58121c01': 'Power Functions XL motor',
};

/** Chain links, gears and pulleys for each chain lift, and drive wheels. */
function mechanicsLines(computed: ReturnType<typeof computeLayout>, handPushed = false): string[] {
  const out: string[] = [];
  const line = (colour: number, w: Transform, part: string) =>
    out.push(['1', colour, ...w.t.map(fmt), ...w.r.map(fmt), `${part}.dat`].join(' '));
  const I: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  // Pushed by hand (the City parks): no chain or drive wheels, but an accelerator can still go in.
  const loops = handPushed ? [] : chainLoops(computed);
  if (loops.length) out.push('0 // Chain lift');
  for (const loop of loops) {
    for (const l of chainLinks(loop)) {
      // Technic chain link: its own z along the chain, y down through the link (towards the track
      // inside of the loop), x across. That frame in app axes, then to LDraw (C = diag(1, -1, -1)).
      const nrm = normalize(cross(l.dir, l.side));
      const r: Mat3 = [l.side[0], nrm[0], l.dir[0], l.side[1], nrm[1], l.dir[1], l.side[2], nrm[2], l.dir[2]];
      line(0, { r: [r[0], r[1], r[2], -r[3], -r[4], -r[5], -r[6], -r[7], -r[8]], t: [l.p[0], -l.p[1], -l.p[2]] }, '3711');
    }
    for (const g of loop.gears) {
      const at = flipC(frameOf(g.fwd, g.up, g.side, g.centre));
      line(71, at, '94925');
      for (const dz of [15, -15]) line(0, compose(at, { r: I, t: [0, 0, dz] }), '4185');
    }
  }
  const launches = accelerators(computed);
  if (launches.length) out.push('0 // Accelerators (after Masao Hidaka)');
  for (const a of launches) {
    const f = normalize(a.fwd);
    const z = normalize(cross(f, a.up));
    const u = cross(z, f);
    const at = flipC(frameOf(f, u, z, a.p));
    for (const p of ACCELERATOR_PARTS) line(p.colour, compose(at, { r: p.r, t: p.t }), p.part);
  }
  const wheels = handPushed ? [] : driveWheels(computed);
  if (wheels.length) out.push('0 // Drive wheels');
  for (const w of wheels) {
    const f = normalize(w.fwd);
    const z = normalize(cross(f, w.up));
    const u = cross(z, f);
    const at = flipC(frameOf(f, u, z, w.p));
    for (const [colour, t, r, part] of WHEEL_PARTS) line(colour, compose(at, { r, t }), part);
  }
  return out;
}

/** Chain, gears and drive wheel parts. */
export function mechanicsParts(computed: ReturnType<typeof computeLayout>, style?: TrackStyle) {
  // Pushed by hand (the City parks): no chain or drive wheels to build.
  if (styleOf(style).lift === 'hand') return acceleratorParts(accelerators(computed).length);
  const loops = chainLoops(computed);
  const links = loops.reduce((a, l) => a + chainLinks(l).length, 0);
  const wheels = driveWheels(computed).length;
  const launches = accelerators(computed).length;
  return [
    ...(links ? [{ partNumber: '3711', name: 'Technic chain link', quantity: links }] : []),
    ...(loops.length
      ? [
          { partNumber: '94925', name: 'Technic gear 16 tooth', quantity: loops.length * 2 },
          { partNumber: '4185', name: 'Technic wedge belt wheel', quantity: loops.length * 4 },
        ]
      : []),
    ...acceleratorParts(launches),
    ...(wheels
      ? [
          { partNumber: '30648', name: 'Tyre 56 x 26', quantity: wheels },
          { partNumber: '55982', name: 'Wheel 18 x 14 with axle hole', quantity: wheels },
          { partNumber: '13971', name: 'Technic bush 3L', quantity: wheels },
        ]
      : []),
  ];
}

/** Parts for n accelerators. */
export function acceleratorParts(n: number) {
  if (!n) return [];
  const counts = new Map<string, number>();
  for (const p of ACCELERATOR_PARTS) counts.set(p.part, (counts.get(p.part) ?? 0) + 1);
  return [...counts].map(([partNumber, q]) => ({ partNumber, name: ACCELERATOR_NAMES[partNumber] ?? partNumber, quantity: q * n }));
}

/** Rails, supports, chain and drive wheels together, for shopping lists. */
export function buildParts(layout: Layout) {
  const computed = computeLayout(layout);
  return [...partsCount(layout), ...supportParts(computed), ...mechanicsParts(computed, layout.style)];
}

/** BrickLink wanted-list XML (any colour). */
export function toBrickLinkXml(layout: Layout): string {
  const items = buildParts(layout)
    .map(
      (p) =>
        `  <ITEM>\n    <ITEMTYPE>P</ITEMTYPE>\n    <ITEMID>${p.partNumber}</ITEMID>\n    <MINQTY>${p.quantity}</MINQTY>\n  </ITEM>`,
    )
    .join('\n');
  return `<INVENTORY>\n${items}\n</INVENTORY>\n`;
}

/** Rebrickable parts-list CSV. Colour 9999 means "any colour". */
export function toRebrickableCsv(layout: Layout): string {
  const rows = buildParts(layout).map((p) => `${p.partNumber},9999,${p.quantity}`);
  return ['Part,Color,Quantity', ...rows].join('\n') + '\n';
}

export function slug(name: string): string {
  return (name || 'coaster').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'coaster';
}

// ---- Share links ----------------------------------------------------------------------------

const CODES: Record<PieceId, string> = {
  straight16: 'K',
  straight8: 'A',
  straight4: 'B',
  curve90: 'C',
  curveRise: 'D',
  rampSmall: 'E',
  rampLargeUpper: 'F',
  rampLargeLower: 'G',
  steep: 'H',
  loopQuarter: 'I',
  elevator: 'J',
  fold: 'L',
  dropBend: 'M',
};
const BY_CODE = Object.fromEntries(Object.entries(CODES).map(([k, v]) => [v, k])) as Record<string, PieceId>;

/** Compact text form: one letter per piece, then r (reversed), l (chain lift), w (drive wheels), h<bricks> (elevator height), x<studs> (elevator reach), t<degrees> (tilt). */
export function encodeLayout(layout: Layout): string {
  const body = layout.pieces
    .map((p) => {
      let s = CODES[p.piece];
      if (p.reversed) s += 'r';
      if (p.lift) s += 'l';
      if (p.wheels) s += 'w';
      if (p.launch) s += 'a';
      if (p.piece === 'elevator' && p.height) s += `h${Number(p.height.toFixed(2))}`;
      if (p.piece === 'elevator' && p.reach) s += `x${p.reach}`;
      if (p.tilt) s += `t${Number(p.tilt.toFixed(2))}`;
      return s;
    })
    .join('');
  const name = btoa(unescape(encodeURIComponent(layout.name || ''))).replace(/=+$/, '');
  const style = layout.style ? STYLE_CODES[layout.style] : '';
  return `v1.${name}.${style}${body}`;
}

/** Share-link codes for a layout's look (10303, the default, has none). */
const STYLE_CODES: Record<TrackStyle, string> = { '10261': 'Z1', '10303': '', '60421': 'Z4', '60501': 'Z5' };

export function decodeLayout(text: string): Layout | null {
  const m = /^v1\.([^.]*)\.((?:Z[1-9])?[A-Mrlwahxt0-9.-]*)$/.exec(text.trim());
  if (!m) return null;
  let name = '';
  try {
    name = decodeURIComponent(escape(atob(m[1])));
  } catch {
    name = '';
  }
  const pieces: PlacedPiece[] = [];
  let body = m[2];
  let style: TrackStyle | undefined;
  if (body.startsWith('Z')) {
    style = (Object.keys(STYLE_CODES) as TrackStyle[]).find((k) => STYLE_CODES[k] === body.slice(0, 2)) ?? '10303';
    body = body.slice(2);
  }
  const re = /([A-M])(r?)(l?)(w?)(a?)(?:h(\d+(?:\.\d+)?))?(?:x(\d+))?(?:t(-?\d+(?:\.\d+)?))?/g;
  let t: RegExpExecArray | null;
  while ((t = re.exec(body))) {
    const piece = BY_CODE[t[1]];
    if (!piece) return null;
    const placed: PlacedPiece = { piece, reversed: t[2] === 'r' };
    if (t[3]) placed.lift = true;
    if (t[4]) placed.wheels = true;
    if (t[5]) placed.launch = true;
    if (t[6]) placed.height = Number(t[6]);
    if (t[7]) placed.reach = Number(t[7]);
    if (t[8]) placed.tilt = Number(t[8]);
    // Ignore flags a piece can't have.
    if (placed.reversed && !PIECES[piece].reversedLabel) placed.reversed = false;
    if (placed.lift && !PIECES[piece].liftCapable) delete placed.lift;
    if (placed.wheels && !PIECES[piece].wheelCapable) delete placed.wheels;
    if (placed.launch && !PIECES[piece].launchCapable) delete placed.launch;
    pieces.push(placed);
  }
  // Make sure every piece resolves.
  for (const p of pieces) getVariant(p.piece, p.reversed, p.height, p.reach);
  return style ? { name, pieces, style } : { name, pieces };
}
