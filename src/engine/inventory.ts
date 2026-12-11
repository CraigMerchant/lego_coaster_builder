import type { Layout } from './layout';
import { partsCount } from './layout';

export interface SetInventory {
  id: string;
  name: string;
  /** Rail pieces in the set, by LEGO design ID. */
  rails: Record<string, number>;
}

// Rail counts from the Brickset inventories of each set (LEGO replacement-parts data).
// 10303 includes the track used for the station roof and counterweight, since you own those pieces too.
export const SETS: SetInventory[] = [
  {
    id: '10261',
    name: '10261 Roller Coaster',
    rails: { '34738': 8, '25059': 3, '25061': 12, '26022': 6, '26559': 4, '26560': 4, '26561': 7 },
  },
  {
    id: '10303',
    name: '10303 Loop Coaster',
    rails: {
      '80564': 6,
      '80566': 3,
      '80562': 2,
      '26559': 6,
      '26022': 3,
      '34738': 2,
      '25061': 5,
      '26561': 1,
      '25059': 10,
      '26560': 4,
    },
  },
  // The two LEGO City parks have the same 16 rails (read from their instructions' parts lists):
  // 60421 in lime, 60501 in orange.
  {
    id: '60421',
    name: '60421 Robot World Roller-Coaster Park',
    rails: { '26022': 5, '25061': 2, '80566': 6, '26559': 1, '26560': 1, '26561': 1 },
  },
  {
    id: '60501',
    name: '60501 Lava Land Amusement Park',
    rails: { '26022': 5, '25061': 2, '80566': 6, '26559': 1, '26560': 1, '26561': 1 },
  },
];

export function ownedRails(setIds: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const set of SETS)
    if (setIds.includes(set.id)) for (const [part, qty] of Object.entries(set.rails)) out[part] = (out[part] ?? 0) + qty;
  return out;
}

export interface Shortfall {
  partNumber: string;
  name: string;
  needed: number;
  owned: number;
  missing: number;
}

/** Pieces the layout needs beyond what the chosen sets provide. */
export function shortfalls(layout: Layout, setIds: string[]): Shortfall[] {
  const owned = ownedRails(setIds);
  return partsCount(layout)
    .map((p) => ({
      partNumber: p.partNumber,
      name: p.name,
      needed: p.quantity,
      owned: owned[p.partNumber] ?? 0,
      missing: Math.max(0, p.quantity - (owned[p.partNumber] ?? 0)),
    }))
    .filter((s) => s.missing > 0);
}
