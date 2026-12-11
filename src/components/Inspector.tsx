import type { ComputedLayout, Collision } from '../engine/layout';
import { partsCount, supportEstimate } from '../engine/layout';
import type { SimResult } from '../engine/sim';
import type { ClosureSuggestion } from '../engine/closure';
import { getVariant, PIECES, variantLabel } from '../engine/pieces';
import { mechanicsParts, slug, toBrickLinkXml, toLDraw, toRebrickableCsv } from '../engine/export';
import { useEditor } from '../store';
import { DEFAULT_STYLE, STYLES, styleOf, type TrackStyle } from '../engine/style';
import { ELEVATOR_DEFAULT_REACH } from '../engine/pieces';
import { SpeedGraph } from './SpeedGraph';
import { supportClashes, supportParts } from '../engine/supports';
import { HeightProfilePanel } from './HeightProfilePanel';
import { download } from '../util/download';
import { ownedRails, SETS, shortfalls } from '../engine/inventory';

interface Props {
  computed: ComputedLayout;
  collisions: Collision[];
  sim: SimResult;
  suggestions: ClosureSuggestion[];
}

const LIFT_PRESETS = [
  { label: 'Hand crank', speed: 0.06 },
  { label: 'Motorised', speed: 0.12 },
];

const pieceName = (computed: ComputedLayout, i: number) => {
  const wp = computed.pieces[i];
  return wp ? `${i + 1} (${variantLabel(wp.variant)})` : `${i + 1}`;
};

export function Inspector({ computed, collisions, sim, suggestions }: Props) {
  const { layout, select, addPieces, params, setParams, playing, setPlaying, owned, toggleOwned, setStyle, source } = useEditor();
  const count = layout.pieces.length;
  const parts = partsCount(layout);
  const supports = supportEstimate(computed);
  const supportList = [...supportParts(computed), ...mechanicsParts(computed, layout.style)];
  const columnClashes = supportClashes(computed);
  const bridged = columnClashes.filter((c) => c.bridged);
  const blocked = columnClashes.filter((c) => !c.bridged);
  const hasEstimated = layout.pieces.some((p) => PIECES[p.piece].estimated);
  const hasLift = layout.pieces.some((p) => p.lift || p.wheels || p.launch || p.piece === 'elevator');
  const stallPlaced = sim.stallPiece !== null ? layout.pieces[sim.stallPiece] : null;
  const stallDef = stallPlaced ? PIECES[stallPlaced.piece] : null;
  // A whole train has to fit on an elevator's carriage to ride up with it.
  const trainStuds = Math.ceil(((params.cars ?? 3) * styleOf(layout.style).carSpacing) / 20);
  const shortCarriages = layout.pieces.filter(
    (p) => p.piece === 'elevator' && (p.reach ?? ELEVATOR_DEFAULT_REACH) < trainStuds,
  );
  const wheelPieces = layout.pieces.filter((p) => p.wheels && PIECES[p.piece].wheelCapable).length;
  const launchPieces = layout.pieces.filter((p) => p.launch && PIECES[p.piece].launchCapable).length;
  const ownedCounts = ownedRails(owned);
  const missing = owned.length ? shortfalls(layout, owned) : [];
  const missingTotal = missing.reduce((a, m) => a + m.missing, 0);

  return (
    <aside className="inspector" aria-label="Test results">
      {source && (
        <section className="panel source-panel">
          <h2>From the real {source.title}</h2>
          <p>
            Traced from {source.title} at {source.park}, mapped on OpenStreetMap and collected by{' '}
            <a href={source.url} target="_blank" rel="noreferrer">
              ThemePark Atlas
            </a>
            .
          </p>
          {!source.ok && (
            <ul className="problems">
              {source.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          <ul className="notes">
            {source.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          <HeightProfilePanel source={source} />
          <p className="muted small">Track © OpenStreetMap contributors (ODbL).</p>
        </section>
      )}
      <section className="panel">
        <h2>Circuit</h2>
        {count === 0 ? (
          <p className="muted">Add pieces to build a circuit back to the station.</p>
        ) : computed.closure.closed ? (
          <p className="verdict good">The track joins back up with the station.</p>
        ) : (
          <>
            <p className="verdict warn">{computed.closure.description}</p>
            {suggestions.length > 0 && (
              <div className="suggestions">
                <p className="muted">These would close it:</p>
                {suggestions.map((s, i) => (
                  <button key={i} className="chip-button" onClick={() => addPieces(s.pieces)}>
                    Add {s.pieces.map((p) => variantLabel(getVariant(p.piece, p.reversed))).join(' + ')}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        {computed.badJoints.length > 0 && (
          <ul className="issues">
            {computed.badJoints.map((j) => (
              <li key={`j-${j.index}`}>
                <button className="link" onClick={() => select(j.index)}>
                  Piece {pieceName(computed, j.index)}
                </button>{' '}
                doesn't line up with piece {j.previous + 1}: one rail end is steep and the other is level.
              </li>
            ))}
          </ul>
        )}
        {collisions.length > 0 && (
          <ul className="issues">
            {collisions.slice(0, 6).map((c) => (
              <li key={`${c.a}-${c.b}`}>
                <button className="link" onClick={() => select(c.a)}>
                  Piece {pieceName(computed, c.a)}
                </button>{' '}
                runs into{' '}
                <button className="link" onClick={() => select(c.b)}>
                  piece {pieceName(computed, c.b)}
                </button>
                .
              </li>
            ))}
            {collisions.length > 6 && <li>And {collisions.length - 6} more clashes.</li>}
          </ul>
        )}
        {columnClashes.length > 0 && (
          <div className="column-clashes">
            {bridged.length > 0 && (
              <p className="muted">
                {bridged.length === 1 ? 'One support stands' : `${bridged.length} supports stand`} over lower track, so{' '}
                {bridged.length === 1 ? 'it’s' : 'they’re'} built as a bridge: a 2×10 plate under the joint on two columns either
                side of the track below.
              </p>
            )}
            {blocked.length > 0 && (
              <>
                <p className="verdict warn">
                  {blocked.length === 1 ? 'One support has' : `${blocked.length} supports have`} no room for a bridge either (marked
                  red). Move the track there, or build a frame by hand.
                </p>
                <ul className="column-notes">
                  {blocked.slice(0, 4).map((c) => (
                    <li key={`${c.piece}-${c.through}`}>
                      Under the start of{' '}
                      <button className="link" onClick={() => select(Math.min(c.piece, count - 1))}>
                        piece {pieceName(computed, Math.min(c.piece, count - 1))}
                      </button>
                      , over{' '}
                      <button className="link" onClick={() => select(c.through)}>
                        piece {pieceName(computed, c.through)}
                      </button>
                      .
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Test run</h2>
          <button
            className="primary"
            disabled={sim.samples.length < 2}
            onClick={() => setPlaying(!playing)}
            aria-pressed={playing}
          >
            {playing ? 'Stop train' : 'Run train'}
          </button>
        </div>
        {sim.samples.length < 2 ? (
          <p className="muted">Add a lift and a drop to test a run.</p>
        ) : (
          <>
            {sim.completed ? (
              <p className="verdict good">
                The train makes it {computed.closure.closed ? 'round the circuit' : 'to the end of the track'} in{' '}
                {sim.time.toFixed(1)} s.
              </p>
            ) : (
              <>
                <p className="verdict bad">
                  The train stalls on{' '}
                  <button className="link" onClick={() => sim.stallPiece !== null && select(sim.stallPiece)}>
                    piece {pieceName(computed, sim.stallPiece ?? 0)}
                  </button>{' '}
                  and rolls back.
                </p>
                {hasLift && stallDef?.wheelCapable && !stallPlaced?.wheels && (
                  <p className="muted">
                    That piece is level, so nothing pushes the train along it. Drive wheels there would keep it moving:{' '}
                    <button className="link" onClick={() => sim.stallPiece !== null && select(sim.stallPiece)}>
                      select piece {(sim.stallPiece ?? 0) + 1}
                    </button>{' '}
                    and add them.
                  </p>
                )}
                {!hasLift && (
                  <p className="muted">
                    There's no lift yet, so the train has no height to fall from. Add an elevator, or select a climbing
                    piece and add a chain lift.
                  </p>
                )}
              </>
            )}
            <dl className="stats">
              {sim.frictionMargin !== null && (
                <div>
                  <dt>Friction margin</dt>
                  <dd>
                    {sim.frictionMargin >= 20 ? 'over 20×' : `${sim.frictionMargin.toFixed(1)}×`}
                    <small>{marginWords(sim.frictionMargin)}</small>
                  </dd>
                </div>
              )}
              <div>
                <dt>Top speed</dt>
                <dd>
                  {sim.maxSpeed.toFixed(2)} m/s<small>{(sim.maxSpeed * 3.6).toFixed(1)} km/h</small>
                </dd>
              </div>
              <div>
                <dt>Peak force</dt>
                <dd>
                  {sim.maxG.toFixed(1)} g<small>on the minifigures</small>
                </dd>
              </div>
              {sim.minCrestSpeed !== null && sim.minCrestPiece !== null && (
                <div>
                  <dt>Slowest crest</dt>
                  <dd>
                    {sim.minCrestSpeed.toFixed(2)} m/s
                    <small>
                      <button className="link" onClick={() => select(sim.minCrestPiece!)}>
                        piece {sim.minCrestPiece + 1}
                      </button>
                    </small>
                  </dd>
                </div>
              )}
            </dl>
            <SpeedGraph result={sim} onPickPiece={select} />
            <details className="settings">
              <summary>Friction, lift and wheel settings</summary>
              <p className="muted">
                Friction is matched to filmed runs of the real 10261 and 10303. Lift speed only changes the
                ride time, never whether the train gets round.
              </p>
              <Slider label="Rolling resistance" value={params.rolling} min={0.005} max={0.08} step={0.001} onChange={(v) => setParams({ rolling: v })} />
              <Slider label="Extra drag in curves" value={params.curveDrag} min={0} max={0.5} step={0.01} onChange={(v) => setParams({ curveDrag: v })} />
              <div className="lift-presets" role="group" aria-label="Lift speed">
                {LIFT_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    className={Math.abs(params.liftSpeed - p.speed) < 0.005 ? 'preset active' : 'preset'}
                    aria-pressed={Math.abs(params.liftSpeed - p.speed) < 0.005}
                    onClick={() => setParams({ liftSpeed: p.speed })}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <Slider label="Lift speed (m/s)" value={params.liftSpeed} min={0.03} max={0.4} step={0.01} onChange={(v) => setParams({ liftSpeed: v })} />
              <Slider
                label="Accelerator speed (m/s)"
                value={params.launchSpeed ?? 2.5}
                min={0.5}
                max={4}
                step={0.1}
                onChange={(v) => setParams({ launchSpeed: v })}
              />
              <Slider label="Drive wheel speed (m/s)" value={params.wheelSpeed} min={0.05} max={0.6} step={0.01} onChange={(v) => setParams({ wheelSpeed: v })} />
              <Slider label="Cars in the train" value={params.cars ?? 3} min={1} max={3} step={1} onChange={(v) => setParams({ cars: v })} />
            </details>
          </>
        )}
      </section>

      <section className="panel">
        <h2>Parts</h2>
        <label className="style-pick">
          Colours
          <select value={layout.style ?? DEFAULT_STYLE} onChange={(e) => setStyle(e.target.value as TrackStyle)}>
            {(Object.keys(STYLES) as TrackStyle[]).map((s) => (
              <option key={s} value={s}>
                {STYLES[s].label}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="owned">
          <legend>Track I own</legend>
          {SETS.map((set) => (
            <label key={set.id}>
              <input type="checkbox" checked={owned.includes(set.id)} onChange={() => toggleOwned(set.id)} />
              {set.name}
            </label>
          ))}
        </fieldset>
        {owned.length > 0 && parts.length > 0 && (
          <p className={`verdict ${missingTotal ? 'warn' : 'good'}`}>
            {missingTotal
              ? `You're ${missingTotal} ${missingTotal === 1 ? 'piece' : 'pieces'} short. The wanted list below covers the whole layout.`
              : 'You have every rail piece this layout needs.'}
          </p>
        )}
        {parts.length === 0 ? (
          <p className="muted">No rail pieces yet.</p>
        ) : (
          <>
            <table className="parts">
              <thead>
                <tr>
                  <th scope="col">Part</th>
                  <th scope="col">Piece</th>
                  <th scope="col" className="num">
                    Need
                  </th>
                  {owned.length > 0 && (
                    <th scope="col" className="num">
                      Own
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {parts.map((p) => (
                  <tr key={p.partNumber} className={owned.length && (ownedCounts[p.partNumber] ?? 0) < p.quantity ? 'short' : ''}>
                    <td>{p.partNumber}</td>
                    <td>{p.name}</td>
                    <td className="num">{p.quantity}</td>
                    {owned.length > 0 && <td className="num">{ownedCounts[p.partNumber] ?? 0}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
            {supportList.length > 0 && (
              <>
                <h3 className="parts-sub">{launchPieces > 0 ? 'Supports, chain, drive wheels and accelerators' : 'Supports, chain and drive wheels'}</h3>
                <table className="parts">
                  <tbody>
                    {supportList.map((p) => (
                      <tr key={p.partNumber}>
                        <td>{p.partNumber}</td>
                        <td>{p.name}</td>
                        <td className="num">{p.quantity}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="muted">
                  The tallest column is about {supports.tallestBricks} bricks. The downloads include all of these; the
                  chain and gears are placed approximately, so check them in Studio.
                </p>
              </>
            )}
            {styleOf(layout.style).lift === 'hand' ? (
              <p className="muted">
                In this set you push the train from the station to the top by hand. The test run treats the drive-wheel and
                lift pieces as your push, and nothing is listed or drawn for them.
              </p>
            ) : (
              wheelPieces > 0 && (
                <p className="muted">
                  Drive wheels on {wheelPieces} {wheelPieces === 1 ? 'piece' : 'pieces'}. The tyres are in the list; the motor and
                  gearing that turn them aren't.
                </p>
              )
            )}
            {launchPieces > 0 && (
              <p className="muted">
                {launchPieces === 1 ? 'The accelerator is' : `The ${launchPieces} accelerators are`} after Masao Hidaka's design (
                <a href="https://www.youtube.com/watch?v=fCbMPoCJgdw" target="_blank" rel="noreferrer">
                  video
                </a>
                ), rebuilt from the video, so close but not stud for stud. Its parts are in the list above. It runs one train
                at a time: a second one gets caught in it. Set the gap between the tyres to suit your cars, and line the track up
                with the middle of the tyres.
              </p>
            )}
            {shortCarriages.length > 0 && (
              <p className="verdict warn">
                {shortCarriages.length === 1 ? 'An elevator carriage is' : `${shortCarriages.length} elevator carriages are`} shorter
                than the train ({trainStuds} studs), so not all of it fits on to ride up. Set the reach to at least{' '}
                {trainStuds} studs.
              </p>
            )}
            {styleOf(layout.style).standInCars && (
              <p className="muted">The cars shown are the 10303 ones, standing in for this set’s own.</p>
            )}
            {hasEstimated && <p className="muted">Some piece shapes in this layout are estimated.</p>}
            <div className="button-row">
              <button onClick={() => download(`${slug(layout.name)}.ldr`, toLDraw(layout), 'text/plain')}>Download LDraw file</button>
              <button onClick={() => download(`${slug(layout.name)}-bricklink.xml`, toBrickLinkXml(layout), 'application/xml')}>
                BrickLink wanted list
              </button>
              <button onClick={() => download(`${slug(layout.name)}-rebrickable.csv`, toRebrickableCsv(layout), 'text/csv')}>
                Rebrickable CSV
              </button>
            </div>
          </>
        )}
      </section>
    </aside>
  );
}

function marginWords(m: number): string {
  if (m < 1.1) return 'tight: small changes could stall it';
  if (m < 1.5) return 'about as much as the official sets';
  if (m < 2) return 'some room to spare';
  return 'plenty of room to spare';
}

function Slider(props: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  return (
    <label className="slider">
      <span>
        {props.label}
        <output>{props.value.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')}</output>
      </span>
      <input type="range" min={props.min} max={props.max} step={props.step} value={props.value} onChange={(e) => props.onChange(Number(e.target.value))} />
    </label>
  );
}
