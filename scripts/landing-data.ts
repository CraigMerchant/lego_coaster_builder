// Facts about each starting layout for the landing page gallery, worked out by the same engine as
// the editor so the cards can't drift from the app. Loaded by scripts/make_landing.mjs.
import { TEMPLATES, templateGroup } from '../src/engine/templates';
import { computeLayout, partsCount } from '../src/engine/layout';
import { DEFAULT_PARAMS, simulate } from '../src/engine/sim';
import { styleOf } from '../src/engine/style';
import { encodeLayout } from '../src/engine/export';
import { METRES_PER_LDU } from '../src/engine/math';

/** The real rides the famous layouts follow, on ThemePark Atlas. */
const ATLAS = 'https://themeparkatlas.app/parks/';
const REAL_RIDES: Record<string, string> = {
  'famous-revolution': `${ATLAS}six_flags_magic_mountain/rides/the_great_american_revolution`,
  'famous-big-thunder': `${ATLAS}magic_kingdom_park/rides/big_thunder_mountain_railroad_401`,
  'famous-cyclone': `${ATLAS}luna_park_coney_island/rides/coney_island_cyclone`,
  'famous-big-one': `${ATLAS}blackpool_pleasure_beach_resort/rides/the_big_one`,
};

export function landingData() {
  return TEMPLATES.map((t) => {
    const computed = computeLayout(t.layout);
    const style = styleOf(t.layout.style);
    const sim = simulate(computed, { ...DEFAULT_PARAMS, carSpacing: style.carSpacing }, { quick: true });
    const pieces = partsCount(t.layout).reduce((a, p) => a + p.quantity, 0);
    const heightCm = Math.round((computed.bounds.max[1] - computed.bounds.min[1]) * METRES_PER_LDU * 100);
    const p = t.layout.pieces;
    const ride = p.some((x) => x.piece === 'elevator')
      ? 'Elevator'
      : p.some((x) => x.launch)
        ? 'Accelerator'
        : style.lift === 'hand'
          ? 'Pushed by hand'
          : p.some((x) => x.lift)
            ? 'Chain lift'
            : 'Drive wheels';
    const loops = p.filter((x) => x.piece === 'loopQuarter').length / 4;
    return {
      id: t.id,
      name: t.name.replace(/, in LEGO$| \(official layout\)$/, ''),
      group: templateGroup(t.id),
      description: t.description,
      code: encodeLayout(t.layout),
      pieces,
      heightCm,
      seconds: Math.round(sim.time),
      completes: sim.completed,
      ride,
      loops: Math.round(loops),
      realRide: REAL_RIDES[t.id] ?? null,
    };
  });
}
