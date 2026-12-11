// The official sets look different: 10261 has red track on white columns and blue cars, 10303
// orange track on dark blue columns and azure cars, and the LEGO City parks lime (60421) or orange
// (60501) track on grey columns. A layout picks one look.

export type TrackStyle = '10261' | '10303' | '60421' | '60501';

export interface StyleDef {
  label: string;
  /** LDraw colour code of the rails (and the tiles on top of each support). */
  railColour: number;
  railHex: string;
  supportHex: string;
  /** LDraw colour code of the support columns and plates. */
  supportColour: number;
  /** Car models from public/models, front car first. */
  cars: string[];
  /** Distance between car centres in LDU. */
  carSpacing: number;
  /**
   * How trains get up the lift: a chain (10261, 10303), or pushed up by hand (the City parks have no
   * lift mechanism). The test run treats both as a steady climb; only a chain is drawn and listed.
   */
  lift?: 'chain' | 'hand';
  /** The cars are stand-ins (no model of this set's own cars yet). */
  standInCars?: boolean;
}

export const STYLES: Record<TrackStyle, StyleDef> = {
  '10261': {
    label: '10261: red track, white columns',
    railColour: 4,
    railHex: '#B40000',
    supportHex: '#F4F4F4',
    supportColour: 15,
    cars: ['car10261_0', 'car10261_1', 'car10261_2'],
    carSpacing: 126,
  },
  '10303': {
    label: '10303: orange track, dark blue columns',
    railColour: 191,
    railHex: '#FCAC00',
    supportHex: '#19325A',
    supportColour: 272,
    cars: ['car10303', 'car10303', 'car10303'],
    carSpacing: 120,
  },
  '60421': {
    label: '60421: lime track, grey columns',
    railColour: 27,
    railHex: '#A5CA18',
    supportHex: '#969696',
    supportColour: 71,
    cars: ['car10303', 'car10303', 'car10303'],
    carSpacing: 120,
    lift: 'hand',
    standInCars: true,
  },
  '60501': {
    label: '60501: orange track, grey columns',
    railColour: 25,
    railHex: '#FE8A18',
    supportHex: '#969696',
    supportColour: 71,
    cars: ['car10303', 'car10303', 'car10303'],
    carSpacing: 120,
    lift: 'hand',
    standInCars: true,
  },
};

export const DEFAULT_STYLE: TrackStyle = '10303';

export const styleOf = (s: TrackStyle | undefined): StyleDef => STYLES[s ?? DEFAULT_STYLE];
