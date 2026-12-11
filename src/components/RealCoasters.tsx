import { useEffect, useMemo, useRef, useState } from "react";
import type { AtlasCatalog, AtlasRide, ImportResult } from "../engine/atlas";
import { useEditor } from "../store";
import { TEMPLATES } from "../engine/templates";
import { findProfile, type HeightProfile } from "../engine/profile";

let catalogPromise: Promise<AtlasCatalog> | null = null;
export function loadCatalog(): Promise<AtlasCatalog> {
  catalogPromise ??= fetch(
    `${import.meta.env.BASE_URL}atlas/catalog.json`,
  ).then((r) => {
    if (!r.ok) throw new Error("catalog");
    return r.json();
  });
  return catalogPromise;
}

/** Builds a ride in a worker. */
export function buildRide(
  ride: AtlasRide,
  profile?: HeightProfile | null,
): Promise<ImportResult | null> {
  return new Promise((resolve, reject) => {
    const w = new Worker(
      new URL("../engine/atlas.worker.ts", import.meta.url),
      { type: "module" },
    );
    w.onmessage = (
      e: MessageEvent<{ result?: ImportResult | null; error?: string }>,
    ) => {
      w.terminate();
      if (e.data.error) reject(new Error(e.data.error));
      else resolve(e.data.result ?? null);
    };
    w.onerror = (e) => {
      w.terminate();
      reject(new Error(e.message));
    };
    w.postMessage({ ride, profile });
  });
}

export const atlasUrl = (id: string) => {
  const [park, ride] = id.split("/");
  return `https://themeparkatlas.app/parks/${park}/rides/${ride}`;
};

/** Loads a built ride into the editor with its source and notes. */
export function useLoadRide() {
  const load = useEditor((s) => s.load);
  const showToast = useEditor((s) => s.showToast);
  return async (ride: AtlasRide, opts: { automatic?: boolean } = {}) => {
    // A layout built by hand from this ride beats an automatic one, unless asked for.
    const handmade = TEMPLATES.find((t) => t.atlasId === ride.id);
    if (handmade && !opts.automatic) {
      load(handmade.layout, {
        title: ride.name,
        park: ride.park,
        url: atlasUrl(ride.id),
        atlasId: ride.id,
        handmade: true,
        notes: [
          "Built by hand from the real layout, with its lift, drop and hills in the right places.",
          handmade.description,
        ],
        ok: true,
        problems: [],
      });
      return true;
    }
    const profile = await findProfile(ride.id);
    const result = await buildRide(ride, profile);
    if (!result) {
      showToast(`${ride.name} couldn’t be built from its map data.`);
      return false;
    }
    load(result.layout, {
      title: ride.name,
      park: ride.park,
      url: atlasUrl(ride.id),
      atlasId: ride.id,
      ...(result.profileFit ? { profile: result.profileFit } : {}),
      notes: result.notes,
      ok: result.closed && result.collisions === 0 && result.completes,
      problems: [
        ...(result.closed
          ? []
          : ["It doesn’t quite join back up with the station."]),
        ...(result.collisions
          ? [
              `${result.collisions} place${result.collisions === 1 ? "" : "s"} where track clashes.`,
            ]
          : []),
        ...(result.completes ? [] : ["The train doesn’t make it round yet."]),
      ],
    });
    return true;
  };
}

export function RealCoastersButton() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [catalog, setCatalog] = useState<AtlasCatalog | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [building, setBuilding] = useState<string | null>(null);
  const loadRide = useLoadRide();

  const open = () => {
    dialog.current?.showModal();
    loadCatalog().then(setCatalog, () => setFailed(true));
  };
  const matches = useMemo(() => {
    if (!catalog) return [];
    const q = query.trim().toLowerCase();
    const list = q
      ? catalog.rides.filter((r) =>
          `${r.name} ${r.park} ${r.country ?? ""}`.toLowerCase().includes(q),
        )
      : catalog.rides;
    return list.slice(0, 80);
  }, [catalog, query]);

  const pick = async (r: AtlasRide) => {
    setBuilding(r.id);
    try {
      if (await loadRide(r)) dialog.current?.close();
    } finally {
      setBuilding(null);
    }
  };

  return (
    <>
      <button className="quiet" onClick={open}>
        Real coasters
      </button>
      <dialog
        ref={dialog}
        className="real-coasters"
        aria-labelledby="real-coasters-title"
      >
        <header>
          <h2 id="real-coasters-title">Build a real coaster</h2>
          <button
            className="quiet"
            onClick={() => dialog.current?.close()}
            aria-label="Close"
          >
            Close
          </button>
        </header>
        <p className="muted">
          Pick a coaster and its real layout, mapped on OpenStreetMap and
          collected by{" "}
          <a href="https://themeparkatlas.app" target="_blank" rel="noreferrer">
            ThemePark Atlas
          </a>
          , is rebuilt from LEGO pieces. Curves become right angles and
          inversions are left out.
        </p>
        <input
          type="search"
          placeholder="Search by ride or park"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
          aria-label="Search by ride or park"
        />
        {failed && <p>The list of coasters couldn’t be loaded.</p>}
        {!catalog && !failed && <p className="muted">Loading the list…</p>}
        <ul>
          {matches.map((r) => (
            <li key={r.id}>
              <button onClick={() => pick(r)} disabled={building !== null}>
                <strong>
                  {r.name}
                  {TEMPLATES.some((t) => t.atlasId === r.id)
                    ? " (built by hand)"
                    : ""}
                </strong>
                <span>
                  {r.park}
                  {r.heightM ? ` · ${Math.round(r.heightM)} m tall` : ""}
                </span>
                {building === r.id && <em>Building…</em>}
              </button>
            </li>
          ))}
        </ul>
        {catalog && (
          <p className="muted small">
            {catalog.rides.length} coasters. Track © OpenStreetMap contributors
            (ODbL).
          </p>
        )}
      </dialog>
    </>
  );
}

/** Opens ?atlas=<park>/<ride> on start, so ThemePark Atlas can link straight to a LEGO version. */
export function useAtlasLink() {
  const loadRide = useLoadRide();
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("atlas");
    if (!id) return;
    loadCatalog().then((c) => {
      const ride = c.rides.find((r) => r.id === id);
      if (ride) loadRide(ride);
    });
    // Only on first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
