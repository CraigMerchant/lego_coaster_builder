import type { Layout, PlacedPiece } from './layout';

const P = (piece: PlacedPiece['piece'], reversed = false, lift = false): PlacedPiece => ({ piece, reversed, lift });
/** A level piece with drive wheels, like the curve at the top of 10261's lift. */
const W = (piece: PlacedPiece['piece'], reversed = false): PlacedPiece => ({ piece, reversed, wheels: true });
/** A climbing piece with a chain lift. */
const L = (piece: PlacedPiece['piece']) => P(piece, true, true);
const run = (n: number, piece: PlacedPiece['piece']) => Array.from({ length: n }, () => P(piece));

/**
 * The LEGO City parks (60421, 60501): the same 16 rails, read from their instructions. Station
 * straights, a right-hand U-turn, the ramp up, and a spiral of six rising-curve pieces back down,
 * round twice in all. There's no lift: you push the train from the station to the top, so the app
 * marks the station and U-turn as drive wheels and the ramp as a lift (shown without a chain).
 */
const CITY_PARK: PlacedPiece[] = [
  ...Array.from({ length: 5 }, () => W('straight8')),
  W('curve90', true),
  W('curve90', true),
  L('rampLargeLower'),
  L('steep'),
  L('rampLargeUpper'),
  ...Array.from({ length: 6 }, () => P('curveRise', true)),
];
/** A climb of n steep pieces between the two large ramps (144 LDU, 6 bricks, per piece). */
const up = (n: number, lift = false) => [P('rampLargeLower', true, lift), ...Array.from({ length: n }, () => P('steep', true, lift)), P('rampLargeUpper', true, lift)];
/** The matching descent. */
const down = (n: number) => [P('rampLargeUpper'), ...run(n, 'steep'), P('rampLargeLower')];
const loop = () => [P('loopQuarter'), P('loopQuarter', true), P('loopQuarter'), P('loopQuarter', true)];

export interface Template {
  id: string;
  name: string;
  description: string;
  layout: Layout;
  /** The ride on ThemePark Atlas this was built by hand from; the importer uses it instead. */
  atlasId?: string;
}

// These are original starter layouts, not the official set layouts. Each one closes and runs in
// the simulation with the default (calibrated) friction values.
export const TEMPLATES: Template[] = [
  {
    id: 'official-10261',
    name: '10261 Roller Coaster (official layout)',
    description:
      'The real 10261 route, read from a Studio model of the set: 42 rail pieces, a 42-brick chain lift and a descending spiral back to the station. The spare transfer-table track is left out.',
    layout: {
      name: '10261 Roller Coaster',
      style: '10261',
      pieces: [
        { piece: 'straight8', reversed: false, wheels: true },
        { piece: 'straight16', reversed: false, wheels: true },
        { piece: 'straight8', reversed: false, wheels: true },
        { piece: 'straight16', reversed: false, wheels: true },
        { piece: 'curve90', reversed: true },
        { piece: 'rampSmall', reversed: false },
        { piece: 'curve90', reversed: true },
        { piece: 'rampLargeLower', reversed: true, lift: true },
        { piece: 'steep', reversed: true, lift: true },
        { piece: 'steep', reversed: true, lift: true },
        { piece: 'steep', reversed: true, lift: true },
        { piece: 'steep', reversed: true, lift: true },
        { piece: 'steep', reversed: true, lift: true },
        { piece: 'rampLargeUpper', reversed: true, lift: true },
        { piece: 'curve90', reversed: true, wheels: true },
        { piece: 'straight8', reversed: false, wheels: true },
        { piece: 'curve90', reversed: true, wheels: true },
        { piece: 'rampLargeUpper', reversed: false },
        { piece: 'steep', reversed: false },
        { piece: 'steep', reversed: false },
        { piece: 'rampLargeLower', reversed: false },
        { piece: 'rampLargeLower', reversed: true },
        { piece: 'rampLargeUpper', reversed: true },
        { piece: 'curve90', reversed: true },
        { piece: 'curve90', reversed: true },
        { piece: 'rampLargeUpper', reversed: false },
        { piece: 'rampLargeLower', reversed: false },
        { piece: 'rampSmall', reversed: true },
        { piece: 'rampSmall', reversed: false },
        { piece: 'straight8', reversed: false },
        { piece: 'curve90', reversed: true },
        { piece: 'straight8', reversed: false },
        { piece: 'curve90', reversed: true },
        { piece: 'rampSmall', reversed: false },
        { piece: 'curve90', reversed: true },
        { piece: 'rampSmall', reversed: false },
        { piece: 'curve90', reversed: true },
        { piece: 'rampSmall', reversed: false },
        { piece: 'curve90', reversed: true },
        { piece: 'rampSmall', reversed: false },
        { piece: 'curve90', reversed: true },
        { piece: 'rampSmall', reversed: false },
      ],
    },
  },
  {
    id: 'official-60421',
    name: '60421 Robot World Roller-Coaster Park (official layout)',
    description:
      'The LEGO City park’s route, read from its instructions: five straights through the station, a U-turn, a ramp you push the train up by hand (there’s no chain), then six rising-curve pieces spiralling down round the building, twice round in all. The cars are stand-ins: the City cars aren’t modelled yet.',
    layout: { name: '60421 Robot World Roller-Coaster Park', style: '60421', pieces: CITY_PARK },
  },
  {
    id: 'official-60501',
    name: '60501 Lava Land Amusement Park (official layout)',
    description:
      'The same route as 60421 (the two City parks share their track): five straights through the station, a U-turn, a ramp you push the train up by hand, then a spiral of six rising-curve pieces down round the volcano. The cars are stand-ins: the City cars aren’t modelled yet.',
    layout: { name: '60501 Lava Land Amusement Park', style: '60501', pieces: CITY_PARK },
  },
  {
    id: 'official-10303',
    name: '10303 Loop Coaster (official layout)',
    description:
      'The real 10303 route, read from a Studio model of the set: the elevator tower, a spiral and a vertical drop, the stretched first loop (ramps folded onto ramps on their side, with two quarter loops over the top), then a standard loop and back to the station. The station leans about 3° so the train rolls into the tower, and the tower sets it down level.',
    layout: {
      name: '10303 Loop Coaster',
      pieces: [
        // The station leans 1 in 20 (2.86°) downhill towards the tower.
        { piece: 'straight16', reversed: false, tilt: -2.86 },
        P('straight4'),
        // The tower lifts the train 77½ bricks, levels it and sets it down 20 studs further on.
        { piece: 'elevator', reversed: false, height: 77.5, reach: 20, tilt: 2.86 },
        P('curveRise', true),
        P('curveRise', true),
        P('dropBend'),
        P('straight8'),
        P('straight16'),
        P('straight16'),
        // Bottom of the drop, then the stretched loop: ramp, fold, ramp on its side, two quarters over the top.
        P('rampLargeLower', true),
        P('fold'),
        P('rampLargeLower'),
        P('rampLargeLower', true),
        P('fold'),
        P('rampLargeLower'),
        P('loopQuarter'),
        P('loopQuarter', true),
        P('rampLargeLower', true),
        P('fold'),
        P('steep'),
        P('rampLargeLower'),
        // The standard loop.
        ...loop(),
        P('straight8'),
        P('curveRise'),
        P('curve90'),
        P('rampSmall'),
        P('curve90'),
        P('straight4'),
        P('straight8'),
        P('curve90', true),
      ],
    },
  },
  {
    id: 'famous-revolution',
    name: 'Revolution (Six Flags Magic Mountain), in LEGO',
    description:
      "After the 1976 Schwarzkopf coaster, the first modern coaster with a vertical loop: a chain lift, three curving dives that each drop further, a run down into the loop, then a turn and a long run home. Simplified: the dives are turns and small drops, the lift is taller than the real one's share so the train still has speed for the loop after the curves, and the final helix is left out. Drive wheels on the run home stand in for the brakes. 112 × 184 studs, 54 bricks tall. Needs more track than 10261 and 10303 together: 3 more steep pieces (26561) and 2 more straight 16s (25059).",
    layout: {
      name: 'Revolution (Six Flags Magic Mountain), in LEGO',
      style: '10303',
      pieces: [
    W('straight16'), W('straight16'),
    W('curve90', true),
    L('rampLargeLower'), L('steep'), L('steep'), L('steep'), L('steep'), L('steep'), L('steep'), L('steep'), L('rampLargeUpper'),
    W('curve90'),
    // three curving dives
    P('rampLargeUpper'), P('rampLargeLower'), P('curve90'),
    P('rampSmall'), P('curve90'),
    P('rampSmall'), P('curve90'),
    // down to the loop
    P('rampLargeUpper'), P('steep'), P('steep'), P('steep'), P('steep'), P('rampLargeLower'),
    P('straight8'),
    ...loop(),
    P('straight16'),
    // a turn back and a long run home on the brake tyres
    P('curve90', true), ...run(2, 'straight16'), P('straight8'),
    W('curve90', true), ...Array.from({ length: 10 }, () => W('straight16')), W('curve90', true),
      ],
    },
  },
  {
    id: 'famous-big-thunder',
    name: 'Big Thunder Mountain, in LEGO',
    description:
      "Follows the Magic Kingdom layout, traced from OpenStreetMap (via ThemePark Atlas): from the station the first lift climbs, the track wanders round the west side, the second lift climbs through the middle, a loop over the top leads into the 540° downhill helix in the centre, then up to the third lift, a loop out to the east and one round the bottom back to the station. Drive wheels on the flat track before and after the lifts, and round the last loop, stand in for the ride's extra chains and brakes. Simplified: every curve is a 90° LEGO curve, and the third lift sits east of the first rather than just west of it. 160 × 152 studs, 24 bricks tall. Needs more track than 10261 and 10303 together: 11 more straight 16s (25059), 3 more 90° curves (25061), 4 more small ramps (34738) and 3 more rising curves (80566).",
    layout: {
      name: 'Big Thunder Mountain, in LEGO',
      style: '10261',
      pieces: [
        // station N
        W('straight16'), W('straight16'),
        // lift 1 N
        ...up(1, true),
        // top: left W
        W('curve90'), W('straight8'), W('curve90'),
        // drop S
        ...run(2, 'rampSmall'),
        // right W
        P('curve90', true),
        // W run
        ...run(2, 'straight16'), P('straight8'),
        // right N
        P('curve90', true),
        // N west side
        ...run(1, 'rampSmall'), P('straight16'),
        // U-turn top-left
        P('curve90', true), P('curve90', true),
        // S west edge
        ...run(3, 'rampSmall'), ...run(3, 'straight16'),
        // bottom-left U
        P('curve90'), P('curve90'),
        // lift 2 N
        ...up(2, true),
        // N
        W('straight16'), W('straight16'),
        // U-turn to E
        W('curve90', true), W('straight8'), W('curve90', true),
        // S into helix
        ...run(2, 'rampSmall'), P('straight16'),
        // 540 helix
        P('curveRise', true), P('curveRise', true), P('curveRise', true), P('curveRise', true), P('curveRise', true), P('curveRise', true),
        // N to top
        ...run(5, 'straight16'),
        // top U to E
        W('curve90', true), W('straight16'), W('straight16'), W('straight8'), W('curve90', true),
        // lift 3 S
        ...up(1, true),
        // east loop
        W('curve90'), ...run(1, 'rampSmall'), P('curve90'), ...run(1, 'rampSmall'), P('curve90'), P('curve90'), ...run(1, 'rampSmall'),
        // S east side
        ...run(3, 'rampSmall'), ...run(2, 'straight16'), P('straight8'),
        // right W
        P('curve90', true),
        // W bottom
        ...run(3, 'straight16'),
        // bottom loop, on the station's brake tyres
        W('curve90', true), W('curve90', true), W('straight8'), W('curve90'),
        // into station
        W('straight16'),
      ],
    },
  },
  {
    id: 'famous-cyclone',
    name: 'Coney Island Cyclone, in LEGO',
    description:
      'After the 1927 wooden twister: a chain lift, a 180° turn at the top, the big first drop beside the lift, then climbs into 180° fan turns and more drops in a compact footprint. Simplified: the real first drop is about 58°; the steepest LEGO piece is 42°. 120 × 72 studs, 36 bricks tall.',
    layout: {
      name: 'Coney Island Cyclone, in LEGO',
      style: '10261',
      pieces: [
    W('straight16'), W('straight16'),
    L('rampLargeLower'), L('steep'), L('steep'), L('steep'), L('steep'), L('rampLargeUpper'),
    W('curve90'), W('curve90'),
    P('rampLargeUpper'), P('steep'), P('steep'), P('steep'), P('steep'), P('rampLargeLower'),
    P('rampLargeLower', true), P('rampLargeUpper', true),
    P('curve90', true), P('curve90', true),
    P('rampLargeUpper'), P('rampLargeLower'),
    P('rampSmall', true), P('rampSmall', true),
    P('curve90'), P('curve90'),
    P('rampSmall'), P('rampSmall'),
    P('straight16'), P('straight16'),
    P('curve90'), ...run(3, 'straight16'), P('curve90'),
      ],
    },
  },
  {
    id: 'famous-big-one',
    atlasId: 'blackpool_pleasure_beach_resort/the_big_one',
    name: 'The Big One (Blackpool), in LEGO',
    description:
      "Follows the real ride: the plan is traced from OpenStreetMap (via ThemePark Atlas) and the heights from a ride recorded with Coaster Logger. One chain lift heads away from the station, a right turn takes it into the big drop, then it runs free: a hill about 70% as tall as the lift, the turnaround up in the air, three more hills each lower than the last, and a fourth with the mid-course brake run along its top. Then round the back of the park and through the final brakes into the station. Simplified: the right turn comes at the crest, because LEGO steep track can't turn; every curve is a 90° LEGO curve; the later hills are lower than the real ones and the rising 360° turn is left out, because a LEGO train loses more speed in curves. 152 × 408 studs, 54 bricks tall. Needs more track than 10261 and 10303 together: 20 more steep pieces (26561), 6 more upper large ramps (26560), 4 more lower large ramps (26559) and 5 more straight 16s (25059).",
    layout: {
      name: 'The Big One (Blackpool), in LEGO',
      style: '10303',
      pieces: [
      // Station, then the one chain lift: a straight diagonal away from the station.
      W('straight16'), W('straight16'),
      ...up(7, true),
      // Over the top with a right turn (real: during the drop; LEGO steep track can't turn).
      W('straight8'), W('curve90', true),
      // The first drop, all the way down.
      ...down(7),
      P('straight16'),
      // Hill 1 along the seafront: about 70% of the lift (real 41.5 m of 60 m).
      ...up(4), ...down(4),
      P('straight16'),
      // Hill 2 is the turnaround itself, up in the air (real 29 m).
      ...up(2),
      P('curve90', true), P('curve90', true),
      ...down(2),
      P('straight16'),
      // The run home: hills 3 to 5, each lower (real 25.7, 21.5 and 16.7 m).
      ...up(1), ...down(1), P('straight16'),
      ...up(0), ...down(0), P('straight16'),
      ...up(0), ...down(0),
      // Hill 6 has the mid-course brake run along its top (real 14.9 m): tyres hold the train there.
      ...up(0), W('straight16'), ...down(0),
      // Round the back of the park and into the final brakes. The real ride's rising 360° turn
      // (10.6 m) is left out: a LEGO train has no speed left for it after four flat curves.
      P('curve90'),
      ...run(2, 'straight16'), P('straight8'),
      W('straight16'), W('straight16'), W('straight16'), W('straight16'),
      W('curve90'),
      W('straight16'), W('straight16'), W('straight16'), W('straight16'),
      W('curve90'),
      ],
    },
  },
  {
    id: 'wild-mouse',
    name: 'Wild mouse',
    description:
      'An original layout: a chain lift, then tight hairpins that step down a small drop at a time, a final drop and a long run back on drive wheels. Drive wheels also push the train into the first hairpin. 160 × 120 studs, 30 bricks tall.',
    layout: {
      name: 'Wild mouse',
      style: '10303',
      pieces: [
    W('straight16'), W('straight16'),
    ...up(3, true),
    W('straight8'),
    W('curve90'), W('curve90'), P('rampSmall'),
    P('curve90', true), P('curve90', true), P('rampSmall'),
    P('curve90'), P('curve90'), P('rampSmall'),
    P('curve90', true), P('curve90', true), P('rampSmall'),
    P('rampLargeUpper'), P('steep'), P('rampLargeLower'),
    P('curve90', true), ...run(3, 'straight16'), ...run(6, 'straight8'), P('curve90', true),
    ...Array.from({ length: 8 }, () => W('straight16')), W('straight8'),
    W('curve90', true), W('curve90', true),
      ],
    },
  },
  {
    id: 'compact',
    name: 'Shelf starter',
    description: 'The smallest layout that runs: a 12-brick lift, a turn at the top and one drop. 60 x 28 studs. Fits either box.',
    layout: {
      name: 'Shelf starter',
      pieces: [
        P('rampLargeLower', true, true),
        P('rampLargeUpper', true, true),
        W('curve90'),
        W('curve90'),
        P('rampLargeUpper'),
        P('rampLargeLower'),
        P('curve90'),
        P('curve90'),
      ],
    },
  },
  {
    id: 'lift-drop',
    name: 'Lift hill and drop',
    description: 'An 18-brick chain lift, a straight drop and a long run back, on drive wheels at the end. Fits in the 10261 box.',
    layout: {
      name: 'Lift hill and drop',
      pieces: [
        P('rampLargeLower', true, true),
        P('steep', true, true),
        P('rampLargeUpper', true, true),
        P('rampLargeUpper'),
        P('steep'),
        P('rampLargeLower'),
        P('curve90'),
        P('curve90'),
        ...run(3, 'straight16'),
        ...Array.from({ length: 4 }, () => W('straight8')),
        W('curve90'),
        W('curve90'),
      ],
    },
  },
  {
    id: 'crossover',
    name: 'Crossover',
    description: 'The drop swings back under the lift hill, then spirals down to the station. 92 x 28 studs.',
    layout: {
      name: 'Crossover',
      pieces: [
        P('rampLargeLower', true, true),
        P('steep', true, true),
        P('rampLargeUpper', true, true),
        W('curve90'),
        W('curve90'),
        P('rampLargeUpper'),
        P('rampLargeLower'),
        P('curve90'),
        P('curve90', true),
        P('straight8'),
        P('curve90', true),
        P('curveRise', true),
        P('curveRise', true),
        P('curve90'),
      ],
    },
  },
  {
    id: 'camelbacks',
    name: 'Camelback hills',
    description: 'A 24-brick lift and a drop into two small airtime hills, then back along the floor. Fits in the 10261 box.',
    layout: {
      name: 'Camelback hills',
      pieces: [
        P('rampLargeLower', true, true),
        P('steep', true, true),
        P('steep', true, true),
        P('rampLargeUpper', true, true),
        W('curve90'),
        W('curve90'),
        P('rampLargeUpper'),
        P('steep'),
        P('rampLargeLower'),
        P('rampSmall', true),
        P('rampSmall'),
        P('rampSmall', true),
        P('rampSmall'),
        P('rampSmall'),
        P('rampSmall'),
        P('curve90'),
        P('curve90'),
        ...run(3, 'straight16'),
        ...run(5, 'straight8'),
      ],
    },
  },
  {
    id: 'helix',
    name: 'Drop into a spiral',
    description: 'A 24-brick lift, a drop, then a full spiral down using the three rising curves from 10303, and drive wheels for the run back.',
    layout: {
      name: 'Drop into a spiral',
      pieces: [
        P('rampLargeLower', true, true),
        P('steep', true, true),
        P('steep', true, true),
        P('rampLargeUpper', true, true),
        P('rampLargeUpper'),
        P('rampLargeLower'),
        P('curveRise', true),
        P('curveRise', true),
        P('curveRise', true),
        P('curve90', true),
        P('rampSmall'),
        P('curve90'),
        P('curve90'),
        ...Array.from({ length: 6 }, () => W('straight16')),
        W('curve90'),
        W('curve90'),
      ],
    },
  },
  {
    id: 'launch-loop',
    name: 'Launch into a loop',
    description:
      "An accelerator fires the train straight out of the station into a full loop, as in Masao Hidaka's video: no lift at all. A long run back on drive wheels brings it round to the station. One train at a time.",
    layout: {
      name: 'Launch into a loop',
      pieces: [
        W('straight16'),
        W('straight16'),
        { piece: 'straight16', reversed: false, launch: true },
        P('straight8'),
        ...loop(),
        ...run(2, 'straight16'),
        P('curve90'),
        P('straight8'),
        P('curve90'),
        ...Array.from({ length: 5 }, () => W('straight16')),
        W('straight8'),
        W('curve90'),
        W('curve90'),
      ],
    },
  },
  {
    id: 'tight-loop',
    name: 'Elevator and loop',
    description:
      'A 39-brick elevator (its carriage takes the whole train), a big drop and a full loop of four quarter-loop pieces, using the loop shape measured from the 10303 model, then drive wheels back to the elevator.',
    layout: {
      name: 'Elevator and loop',
      pieces: [
        { piece: 'elevator', reversed: false, height: 39 },
        P('rampLargeUpper'),
        P('steep'),
        P('steep'),
        P('steep'),
        P('rampLargeLower'),
        ...loop(),
        ...run(3, 'rampSmall'),
        P('curve90'),
        P('straight8'),
        P('curve90'),
        ...Array.from({ length: 7 }, () => W('straight16')),
        W('straight8'),
        W('straight4'),
        W('curve90'),
        W('curve90'),
      ],
    },
  },
];

export const TEMPLATE_GROUPS = [
  { id: 'official', label: 'The official sets' },
  { id: 'famous', label: 'Famous coasters in LEGO' },
  { id: 'ideas', label: 'Ideas to start from' },
] as const;

export function templateGroup(id: string): (typeof TEMPLATE_GROUPS)[number]['id'] {
  if (id.startsWith('official-')) return 'official';
  if (id.startsWith('famous-')) return 'famous';
  return 'ideas';
}

export const EMPTY_LAYOUT: Layout = { name: 'My coaster', pieces: [] };
