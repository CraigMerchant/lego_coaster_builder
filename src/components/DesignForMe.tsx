import { useRef, useState } from "react";
import type { DesignStyle, Generated, GenerateOptions } from "../engine/generate";
import { ownedRails, SETS } from "../engine/inventory";
import { useEditor } from "../store";
import { LayoutThumb } from "./LayoutThumb";

function generate(opts: GenerateOptions): Promise<Generated[]> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL("../engine/generate.worker.ts", import.meta.url), {
      type: "module",
    });
    w.onmessage = (e: MessageEvent<{ result?: Generated[]; error?: string }>) => {
      w.terminate();
      if (e.data.error) reject(new Error(e.data.error));
      else resolve(e.data.result ?? []);
    };
    w.onerror = (e) => {
      w.terminate();
      reject(new Error(e.message));
    };
    w.postMessage(opts);
  });
}

const DESIGNS: { id: DesignStyle; label: string; hint: string }[] = [
  { id: "balanced", label: "Balanced", hint: "A bit of everything" },
  { id: "compact", label: "Compact", hint: "Small footprint" },
  { id: "tall", label: "Tall", hint: "Big lift and drops" },
  { id: "twisty", label: "Twisty", hint: "Lots of turns" },
];

/** Designs layouts from the track you own, to fit a space you give, and lets you pick one. */
export function DesignForMeButton() {
  const dialog = useRef<HTMLDialogElement>(null);
  const owned = useEditor((s) => s.owned);
  const toggleOwned = useEditor((s) => s.toggleOwned);
  const load = useEditor((s) => s.load);
  const showToast = useEditor((s) => s.showToast);
  const style = useEditor((s) => s.layout.style);
  const [width, setWidth] = useState("");
  const [depth, setDepth] = useState("");
  const [design, setDesign] = useState<DesignStyle>("balanced");
  const [loops, setLoops] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [results, setResults] = useState<Generated[]>([]);
  const loopsPossible = !owned.length || owned.includes("10303");

  const run = async () => {
    setBusy(true);
    setMessage(null);
    setResults([]);
    const w = Number(width);
    const d = Number(depth);
    try {
      const found = await generate({
        owned: owned.length ? ownedRails(owned) : null,
        maxWidth: w > 0 ? w : undefined,
        maxDepth: d > 0 ? d : undefined,
        timeMs: 5000,
        seed: Math.floor(Math.random() * 2 ** 31),
        style,
        design,
        loops: loops && loopsPossible,
        count: 3,
        name: "Designed for you",
      });
      if (!found.length) {
        setMessage(
          owned.length
            ? "Nothing worked with that track in that space. Try a bigger space or add a set."
            : "Nothing worked in that space. Try a bigger one.",
        );
        return;
      }
      setResults(found);
    } catch (e) {
      setMessage(`It couldn’t design one: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button className="quiet" onClick={() => dialog.current?.showModal()}>
        Design one for me
      </button>
      <dialog ref={dialog} className="design-dialog" aria-labelledby="design-title">
        <header>
          <h2 id="design-title">Design one for me</h2>
          <button className="quiet" onClick={() => dialog.current?.close()} aria-label="Close">
            Close
          </button>
        </header>
        <p className="muted">
          Tries random layouts for a few seconds and offers the best three that close, don’t clash and
          get the train round.
        </p>
        <fieldset className="design-kinds">
          <legend>Kind of ride</legend>
          {DESIGNS.map((d) => (
            <label key={d.id} title={d.hint}>
              <input type="radio" name="design" checked={design === d.id} onChange={() => setDesign(d.id)} />
              {d.label}
            </label>
          ))}
        </fieldset>
        <fieldset>
          <legend>Use only the track in</legend>
          {SETS.map((set) => (
            <label key={set.id}>
              <input type="checkbox" checked={owned.includes(set.id)} onChange={() => toggleOwned(set.id)} />
              {set.name}
            </label>
          ))}
          {!owned.length && <p className="muted small">None ticked: any amount of track.</p>}
          <label>
            <input
              type="checkbox"
              checked={loops && loopsPossible}
              disabled={!loopsPossible}
              onChange={(e) => setLoops(e.target.checked)}
            />
            Loops{!loopsPossible && " (need the 10303 quarter loops)"}
          </label>
        </fieldset>
        <fieldset className="footprint">
          <legend>Space it has to fit, in studs</legend>
          <label>
            Width
            <input type="number" min={32} step={8} placeholder="any" value={width} onChange={(e) => setWidth(e.target.value)} />
          </label>
          <label>
            Depth
            <input type="number" min={32} step={8} placeholder="any" value={depth} onChange={(e) => setDepth(e.target.value)} />
          </label>
          <p className="muted small">A 48×48 baseplate is 48 studs across; a metre is 125 studs.</p>
        </fieldset>
        <div className="button-row">
          <button className="primary" onClick={run} disabled={busy}>
            {busy ? "Designing…" : results.length ? "Try again" : "Design it"}
          </button>
        </div>
        {message && <p aria-live="polite">{message}</p>}
        {results.length > 0 && (
          <>
            <p className="small">Pick one to open it:</p>
            <ul className="design-results">
              {results.map((g, i) => (
                <li key={i}>
                  <button
                    onClick={() => {
                      load(g.layout);
                      dialog.current?.close();
                      showToast(`Designed: ${g.pieces} pieces, ${g.heightBricks} bricks tall.`);
                    }}
                  >
                    <LayoutThumb layout={g.layout} size={88} />
                    <span>
                      <strong>{g.pieces} pieces</strong>
                      <span className="muted small">
                        {g.heightBricks} bricks tall · {g.timeS.toFixed(1)} s a lap
                        {g.loops ? ` · ${g.loops} ${g.loops === 1 ? "loop" : "loops"}` : ""}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </dialog>
    </>
  );
}
