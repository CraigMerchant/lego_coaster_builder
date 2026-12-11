import { useEffect, useMemo, useRef, useState } from "react";
import type { AtlasCatalog } from "../engine/atlas";
import { bookmarkletCode, profileFromParam, rideNameFromRecording, saveProfile } from "../engine/profile";
import { useEditor } from "../store";
import { loadCatalog, useLoadRide } from "./RealCoasters";

const appUrl = () => `${location.origin}${import.meta.env.BASE_URL}editor/`;

/**
 * A link to drag to the bookmarks bar. React won't render javascript: links, so the address is set
 * on the element directly.
 */
export function BookmarkletLink() {
  const ref = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    ref.current?.setAttribute("href", bookmarkletCode(appUrl()));
  }, []);
  return (
    <a
      ref={ref}
      className="bookmarklet"
      onClick={(e) => e.preventDefault()}
      title="Drag me to your bookmarks bar"
    >
      Heights to CoasterBrickBuilder
    </a>
  );
}

/**
 * Opened by the bookmarklet with ?profile=…: asks which ride the recording is of (guessing from its
 * name), saves the heights for it and builds it.
 */
export function ProfileLinkDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  const loadRide = useLoadRide();
  const showToast = useEditor((s) => s.showToast);
  const [incoming] = useState(() => {
    const raw = new URLSearchParams(location.search).get("profile");
    return raw ? profileFromParam(raw) : null;
  });
  const [catalog, setCatalog] = useState<AtlasCatalog | null>(null);
  const [query, setQuery] = useState(() => (incoming ? rideNameFromRecording(incoming.recordingId) : ""));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (new URLSearchParams(location.search).has("profile")) {
      // Take it out of the address so a reload doesn't ask again.
      const url = new URL(location.href);
      url.searchParams.delete("profile");
      history.replaceState(null, "", url);
      if (!incoming) showToast("That recording link couldn’t be read.");
    }
    if (!incoming) return;
    dialog.current?.showModal();
    loadCatalog().then(setCatalog, () => showToast("The list of coasters couldn’t be loaded."));
  }, [incoming, showToast]);

  const matches = useMemo(() => {
    if (!catalog) return [];
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return catalog.rides
      .filter((r) => words.every((w) => `${r.name} ${r.park}`.toLowerCase().includes(w)))
      .slice(0, 30);
  }, [catalog, query]);

  if (!incoming) return null;
  return (
    <dialog ref={dialog} className="real-coasters" aria-labelledby="profile-link-title">
      <header>
        <h2 id="profile-link-title">Heights from a Coaster Logger recording</h2>
        <button className="quiet" onClick={() => dialog.current?.close()} aria-label="Close">
          Close
        </button>
      </header>
      <p className="muted">
        {Math.round(incoming.lengthM)} m of track, {incoming.lifts.length}{" "}
        {incoming.lifts.length === 1 ? "lift" : "lifts"}. Which ride is it?
      </p>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-label="Search by ride or park"
        autoFocus
      />
      {!catalog && <p className="muted">Loading the list…</p>}
      {catalog && !matches.length && <p className="muted">No ride matches. Try fewer words.</p>}
      <ul>
        {matches.map((r) => (
          <li key={r.id}>
            <button
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                const { recordingId: _unused, ...rest } = incoming;
                void _unused;
                saveProfile({ ...rest, atlasId: r.id });
                try {
                  await loadRide(r, { automatic: true });
                  dialog.current?.close();
                } finally {
                  setBusy(false);
                }
              }}
            >
              <strong>{r.name}</strong>
              <span>{r.park}</span>
            </button>
          </li>
        ))}
      </ul>
      {busy && <p className="muted">Building it with the real heights…</p>}
    </dialog>
  );
}
