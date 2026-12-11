import { useState } from "react";
import type { ProfileComparison } from "../engine/atlas";
import {
  coasterLoggerApiUrl,
  coasterLoggerId,
  forgetProfile,
  profileFromCoasterLogger,
  saveProfile,
  savedProfiles,
} from "../engine/profile";
import { useEditor, type LayoutSource } from "../store";
import { loadCatalog, useLoadRide } from "./RealCoasters";
import { BookmarkletLink } from "./ProfileLink";

/** The real ride's heights against the LEGO version's, along the track. */
export function ProfileChart({ profile }: { profile: ProfileComparison }) {
  const W = 260;
  const H = 96;
  const pad = 4;
  const maxD = Math.max(
    1,
    ...profile.real.map((p) => p[0]),
    ...profile.lego.map((p) => p[0]),
  );
  const ys = [...profile.real, ...profile.lego].map((p) => p[1]);
  const minH = Math.min(0, ...ys);
  const maxH = Math.max(1, ...ys);
  const x = (d: number) => pad + (d / maxD) * (W - 2 * pad);
  const y = (h: number) => H - pad - ((h - minH) / (maxH - minH)) * (H - 2 * pad);
  const line = (pts: [number, number][]) =>
    pts
      .map(
        (p, i) => `${i ? "L" : "M"}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`,
      )
      .join("");
  return (
    <figure className="profile-chart">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Height along the track: the real ride against the LEGO version"
      >
        <line x1={pad} x2={W - pad} y1={y(0)} y2={y(0)} className="ground" />
        <path d={line(profile.real)} className="real" />
        <path d={line(profile.lego)} className="lego" />
      </svg>
      <figcaption>
        <span className="key real">Real ride</span>
        <span className="key lego">LEGO version</span>
        <span className="muted">
          {Math.round(maxD)} m of track, scaled to fit
        </span>
      </figcaption>
    </figure>
  );
}

/**
 * Heights for an imported ride: shows how the LEGO version follows a recording, or lets you add one
 * from Coaster Logger. Coaster Logger doesn't let other sites read its recordings, so the data is
 * opened in a new tab and pasted (or dropped) back in.
 */
export function HeightProfilePanel({ source }: { source: LayoutSource }) {
  const loadRide = useLoadRide();
  const showToast = useEditor((s) => s.showToast);
  const [adding, setAdding] = useState(false);
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const atlasId = source.atlasId;
  if (!atlasId) return null;
  const id = coasterLoggerId(link);
  const own = savedProfiles()[atlasId];

  const rebuild = async (automatic = true) => {
    const ride = (await loadCatalog()).rides.find((r) => r.id === atlasId);
    if (ride) await loadRide(ride, { automatic });
  };

  const applyData = async (text: string) => {
    setError(null);
    if (!id) {
      setError("Paste the recording’s link first.");
      return;
    }
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      setError(
        "That isn’t the recording’s data. Copy everything on the page that opened, then paste it here.",
      );
      return;
    }
    try {
      const prof = profileFromCoasterLogger(
        data,
        `https://coasterlogger.app/view/${id}`,
        atlasId,
      );
      saveProfile(prof);
      setBusy(true);
      await rebuild();
      setAdding(false);
      showToast(`Rebuilt with the heights from the recording.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="height-profile">
      {source.profile && (
        <>
          <ProfileChart profile={source.profile} />
          <p className="muted small">
            Heights from a{" "}
            <a href={source.profile.url} target="_blank" rel="noreferrer">
              {source.profile.source} recording
            </a>
            .
            {own && (
              <>
                {" "}
                <button
                  className="link-button"
                  onClick={async () => {
                    forgetProfile(atlasId);
                    setBusy(true);
                    await rebuild();
                    setBusy(false);
                  }}
                  disabled={busy}
                >
                  Remove it
                </button>
              </>
            )}
          </p>
        </>
      )}
      {source.handmade && (
        <button className="chip-button" onClick={() => rebuild(true)}>
          Build it automatically instead
        </button>
      )}
      {!source.handmade && !source.profile && !adding && (
        <button className="chip-button" onClick={() => setAdding(true)}>
          Use real heights from a recording
        </button>
      )}
      {adding && (
        <div className="add-profile">
          <p className="small">
            Quickest: drag <BookmarkletLink /> to your bookmarks bar, open a
            recording of this ride on coasterlogger.app and click the bookmark.
            It comes straight back here.
          </p>
          <p className="small muted">Or paste the recording’s link:</p>
          <label>
            Coaster Logger link
            <input
              type="url"
              placeholder="https://coasterlogger.app/view/…"
              value={link}
              onChange={(e) => setLink(e.target.value)}
            />
          </label>
          {link && !id && (
            <p className="problems small">
              That isn’t a Coaster Logger recording link.
            </p>
          )}
          {id && (
            <>
              <p className="small">
                <a
                  href={coasterLoggerApiUrl(id)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open the recording’s data
                </a>
                , select all of it, copy it and paste it below (or drop a saved
                file here).
              </p>
              <textarea
                rows={3}
                placeholder="Paste the recording’s data"
                aria-label="Recording data"
                disabled={busy}
                onPaste={(e) => {
                  e.preventDefault();
                  applyData(e.clipboardData.getData("text"));
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={async (e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files[0];
                  if (f) applyData(await f.text());
                }}
              />
            </>
          )}
          {busy && <p className="muted small">Rebuilding…</p>}
          {error && <p className="problems small">{error}</p>}
          <button className="link-button" onClick={() => setAdding(false)}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
