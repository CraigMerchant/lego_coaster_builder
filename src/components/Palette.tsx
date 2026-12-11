import { PIECES, type PieceId } from '../engine/pieces';
import { useEditor } from '../store';
import { ownedRails } from '../engine/inventory';
import { PieceIcon } from './PieceIcon';

interface PaletteItem {
  piece: PieceId;
  reversed: boolean;
  label: string;
  /** Adds several pieces at once (e.g. a whole loop). */
  pieces?: { piece: PieceId; reversed: boolean }[];
  title?: string;
}

const FULL_LOOP = [
  { piece: 'loopQuarter' as const, reversed: false },
  { piece: 'loopQuarter' as const, reversed: true },
  { piece: 'loopQuarter' as const, reversed: false },
  { piece: 'loopQuarter' as const, reversed: true },
];

const GROUPS: { title: string; items: PaletteItem[] }[] = [
  {
    title: 'Straights',
    items: [
      { piece: 'straight16', reversed: false, label: 'Straight 16' },
      { piece: 'straight8', reversed: false, label: 'Straight 8' },
      { piece: 'straight4', reversed: false, label: 'Straight 4' },
    ],
  },
  {
    title: 'Curves',
    items: [
      { piece: 'curve90', reversed: false, label: 'Left' },
      { piece: 'curve90', reversed: true, label: 'Right' },
      { piece: 'curveRise', reversed: false, label: 'Climb left' },
      { piece: 'curveRise', reversed: true, label: 'Drop right' },
    ],
  },
  {
    title: 'Going down',
    items: [
      { piece: 'rampSmall', reversed: false, label: 'Small ramp' },
      { piece: 'rampLargeUpper', reversed: false, label: 'Crest' },
      { piece: 'steep', reversed: false, label: 'Steep' },
      { piece: 'rampLargeLower', reversed: false, label: 'Run-out' },
    ],
  },
  {
    title: 'Going up',
    items: [
      { piece: 'rampSmall', reversed: true, label: 'Small ramp' },
      { piece: 'rampLargeLower', reversed: true, label: 'Lift start' },
      { piece: 'steep', reversed: true, label: 'Steep' },
      { piece: 'rampLargeUpper', reversed: true, label: 'Top' },
    ],
  },
  {
    title: 'Loop and lifts',
    items: [
      { piece: 'loopQuarter', reversed: false, label: 'Full loop', pieces: FULL_LOOP, title: 'Four quarter-loop pieces, alternating as in 10303. Shifts the track 8 studs sideways.' },
      { piece: 'loopQuarter', reversed: false, label: 'Loop ¼ up' },
      { piece: 'loopQuarter', reversed: true, label: 'Loop ¼ over' },
      { piece: 'elevator', reversed: false, label: 'Elevator' },
      { piece: 'dropBend', reversed: false, label: 'Vertical drop', title: 'Two 90° curves stood on edge: level track bends straight down, as at the top of the 10303 drop.' },
      { piece: 'fold', reversed: false, label: 'Ramp fold', title: 'Joins a ramp climbing at its steep end to a ramp turned on its side, as in the 10303 stretched loop. Not a part: the ramps clip together at right angles.' },
    ],
  },
];

export function Palette() {
  const addPiece = useEditor((s) => s.addPiece);
  const addPieces = useEditor((s) => s.addPieces);
  const selected = useEditor((s) => s.selected);
  const pieces = useEditor((s) => s.layout.pieces);
  const owned = useEditor((s) => s.owned);
  const count = pieces.length;
  const ownedCounts = ownedRails(owned);
  const used: Record<string, number> = {};
  for (const p of pieces) {
    const part = PIECES[p.piece].partNumber;
    if (part) used[part] = (used[part] ?? 0) + 1;
  }
  const leftOf = (part: string | null) => (part ? (ownedCounts[part] ?? 0) - (used[part] ?? 0) : null);
  return (
    <nav className="palette" aria-label="Track pieces">
      <p className="palette-hint">
        {selected === null
          ? count === 0
            ? 'Pick a piece to start at the station.'
            : 'Pieces join on at the open end.'
          : `Pieces go in after piece ${selected + 1}.`}
      </p>
      {GROUPS.map((g) => (
        <section key={g.title} className="palette-group">
          <h2>{g.title}</h2>
          <div className="palette-grid">
            {g.items.map((it) => {
              const def = PIECES[it.piece];
              const left = owned.length ? leftOf(def.partNumber) : null;
              return (
                <button
                  key={`${it.label}-${it.piece}-${it.reversed}`}
                  className="palette-item"
                  onClick={() => (it.pieces ? addPieces(it.pieces) : addPiece(it.piece, it.reversed))}
                  title={it.title ?? `${def.name}${def.partNumber ? ` (part ${def.partNumber})` : ''}${def.estimated ? '. Shape is estimated.' : ''}`}
                >
                  <PieceIcon piece={it.piece} reversed={it.reversed} />
                  <span>{it.label}</span>
                  {def.estimated && <span className="palette-flag" aria-label="estimated shape">≈</span>}
                  {left !== null && (
                    <span className={`palette-left ${left <= 0 ? 'none' : ''}`}>{left > 0 ? `${left} spare` : left === 0 ? 'none spare' : `${-left} short`}</span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </nav>
  );
}
