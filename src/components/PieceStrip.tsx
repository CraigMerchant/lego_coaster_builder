import { useEffect, useRef } from 'react';
import type { ComputedLayout, Collision } from '../engine/layout';
import { ELEVATOR_DEFAULT_BRICKS, ELEVATOR_DEFAULT_REACH, PIECES, variantLabel } from '../engine/pieces';
import { useEditor } from '../store';
import { PieceIcon } from './PieceIcon';

interface Props {
  computed: ComputedLayout;
  collisions: Collision[];
  stallPiece: number | null;
}

/** The layout as an ordered sequence of pieces, with tools for the selected one. */
export function PieceStrip({ computed, collisions, stallPiece }: Props) {
  const { layout, selected, select, removeSelected, moveSelected, reverseSelected, toggleLiftSelected, toggleWheelsSelected, toggleLaunchSelected, setHeightSelected, setReachSelected, setTiltSelected } = useEditor();
  const listRef = useRef<HTMLOListElement>(null);
  const clashing = new Set([...collisions.flatMap((c) => [c.a, c.b]), ...computed.badJoints.map((j) => j.index)]);
  const sel = selected !== null ? layout.pieces[selected] : null;
  const def = sel ? PIECES[sel.piece] : null;

  // Keep the selected piece (or the open end) in view by scrolling the strip only, never the page.
  useEffect(() => {
    const list = listRef.current;
    const el = list?.querySelector<HTMLElement>(selected === null ? 'li:last-child' : `[data-index="${selected}"]`);
    if (!list || !el) return;
    const left = el.offsetLeft - list.offsetLeft;
    if (left < list.scrollLeft) list.scrollLeft = left - 8;
    else if (left + el.offsetWidth > list.scrollLeft + list.clientWidth)
      list.scrollLeft = left + el.offsetWidth - list.clientWidth + 8;
  }, [selected, layout.pieces.length]);

  return (
    <section className="strip" aria-label="Piece sequence">
      <div className="strip-tools">
        {sel && def ? (
          <>
            <strong>
              Piece {selected! + 1}: {def.name}
              {def.partNumber && <span className="muted"> · part {def.partNumber}</span>}
            </strong>
            {def.reversedLabel && (
              <button onClick={reverseSelected}>
                Flip to {sel.reversed ? def.forwardLabel || 'forwards' : def.reversedLabel}
              </button>
            )}
            {def.liftCapable && (
              <button onClick={toggleLiftSelected} aria-pressed={!!sel.lift}>
                {sel.lift ? 'Remove chain lift' : 'Add chain lift'}
              </button>
            )}
            {def.wheelCapable && (
              <button onClick={toggleWheelsSelected} aria-pressed={!!sel.wheels} title="Friction wheels beside the track push the train along at wheel speed">
                {sel.wheels ? 'Remove drive wheels' : 'Add drive wheels'}
              </button>
            )}
            {def.launchCapable && (
              <button
                onClick={toggleLaunchSelected}
                aria-pressed={!!sel.launch}
                title="A tyre either side squeezes the car and fires the train out at launch speed (one train at a time)"
              >
                {sel.launch ? 'Remove accelerator' : 'Add accelerator'}
              </button>
            )}
            {sel.piece === 'elevator' && (
              <label className="inline-field">
                Height in bricks
                <input
                  type="number"
                  min={3}
                  max={120}
                  step="any"
                  value={Number((sel.height ?? ELEVATOR_DEFAULT_BRICKS).toFixed(2))}
                  onChange={(e) => setHeightSelected(Number(e.target.value))}
                />
              </label>
            )}
            {sel.piece === 'elevator' && (
              <label className="inline-field" title="How far forward the train comes off the lift">
                Reach in studs
                <input
                  type="number"
                  min={2}
                  max={60}
                  value={sel.reach ?? ELEVATOR_DEFAULT_REACH}
                  onChange={(e) => setReachSelected(Number(e.target.value))}
                />
              </label>
            )}
            <label className="inline-field" title="Lean this piece and the ones after it, nose up positive. A small downhill lean lets the train roll out of a station.">
              Tilt °
              <input
                type="number"
                min={-15}
                max={15}
                step={0.5}
                value={sel.tilt ?? 0}
                onChange={(e) => setTiltSelected(Number(e.target.value))}
              />
            </label>
            <button onClick={() => moveSelected(-1)} disabled={selected === 0} title="Swap with the piece before it">
              Move earlier
            </button>
            <button onClick={() => moveSelected(1)} disabled={selected === layout.pieces.length - 1} title="Swap with the piece after it">
              Move later
            </button>
            <button className="danger" onClick={removeSelected}>
              Remove piece
            </button>

            <button className="quiet" onClick={() => select(null)}>
              Done
            </button>
          </>
        ) : (
          <>
            <span className="muted">
              {layout.pieces.length} pieces. Select a piece here or in the 3D view to change it.
            </span>
            {layout.pieces.length > 0 && (
              <button className="quiet" onClick={removeSelected}>
                Remove last piece
              </button>
            )}
          </>
        )}
      </div>
      <ol className="strip-list" ref={listRef}>
        {computed.pieces.map((wp) => {
          const i = wp.index;
          const flags = [
            wp.placed.lift && wp.variant.def.liftCapable ? 'lift' : '',
            wp.placed.wheels && wp.variant.def.wheelCapable ? 'wheels' : '',
            wp.placed.launch && wp.variant.def.launchCapable ? 'launch' : '',
            clashing.has(i) ? 'clash' : '',
            stallPiece === i ? 'stall' : '',
            selected === i ? 'selected' : '',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <li key={i} data-index={i}>
              <button className={`strip-item ${flags}`} onClick={() => select(selected === i ? null : i)} title={variantLabel(wp.variant)} aria-pressed={selected === i}>
                <span className="strip-num">{i + 1}</span>
                <PieceIcon piece={wp.placed.piece} reversed={wp.placed.reversed} size={34} />
              </button>
            </li>
          );
        })}
        <li>
          <span className={`strip-end ${computed.closure.closed ? 'closed' : ''}`}>{computed.closure.closed ? 'Back at the station' : 'Open end'}</span>
        </li>
      </ol>
    </section>
  );
}
