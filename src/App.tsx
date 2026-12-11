import { useEffect, useMemo } from 'react';
import { computeLayout, findCollisions } from './engine/layout';
import { styleOf } from './engine/style';
import { simulate } from './engine/sim';
import { suggestClosures } from './engine/closure';
import { encodeLayout } from './engine/export';
import { EMPTY_LAYOUT, TEMPLATE_GROUPS, TEMPLATES, templateGroup } from './engine/templates';
import { useEditor } from './store';
import { shortfalls } from './engine/inventory';
import { Palette } from './components/Palette';
import { Inspector } from './components/Inspector';
import { PieceStrip } from './components/PieceStrip';
import { Viewport } from './components/Viewport';
import { useAtlasLink } from './components/RealCoasters';
import { DesignForMeButton } from './components/DesignForMe';
import { GalleryButton } from './components/Gallery';
import { ProfileLinkDialog } from './components/ProfileLink';

export default function App() {
  const layout = useEditor((s) => s.layout);
  const params = useEditor((s) => s.params);
  const toast = useEditor((s) => s.toast);

  const computed = useMemo(() => computeLayout(layout), [layout]);
  const collisions = useMemo(() => findCollisions(computed), [computed]);
  const style = useEditor((s) => s.layout.style);
  // The test run follows the whole train, spaced like the cars of the chosen set.
  const sim = useMemo(
    () => simulate(computed, { ...params, carSpacing: styleOf(style).carSpacing }),
    [computed, params, style],
  );
  const suggestions = useMemo(() => {
    if (computed.closure.closed || computed.pieces.length === 0 || computed.closure.gap > 1400) return [];
    const ps = computed.pieces;
    return suggestClosures(computed.start, computed.end, 3, 4, {
      end: ps[ps.length - 1].variant.pitch[1],
      start: ps[0].variant.pitch[0],
    });
  }, [computed]);

  useKeyboardShortcuts();
  useAtlasLink();

  return (
    <div className="app">
      <TopBar />
      <Palette />
      <main className="stage">
        <Viewport computed={computed} collisions={collisions} sim={sim} />
      </main>
      <p className="small-screen-note">
        Building is easiest on a computer. On a phone you can look round a layout, run the train and ride along: drag to
        turn the view, pinch to zoom.
      </p>
      <Inspector computed={computed} collisions={collisions} sim={sim} suggestions={suggestions} />
      <PieceStrip computed={computed} collisions={collisions} stallPiece={sim.completed ? null : sim.stallPiece} />
      <div className="toast" role="status" aria-live="polite">
        {toast}
      </div>
    </div>
  );
}

function TopBar() {
  const { layout, setName, load, undo, redo, past, future, showToast, owned } = useEditor();

  const share = async () => {
    const url = `${location.origin}${location.pathname}#${encodeLayout(layout)}`;
    history.replaceState(null, '', url);
    try {
      await navigator.clipboard.writeText(url);
      showToast('Link copied. Anyone with it can open this layout.');
    } catch {
      showToast('The link is in the address bar. Copy it from there.');
    }
  };

  return (
    <header className="topbar">
      <a className="brand" href={import.meta.env.BASE_URL} title="CoasterBrickBuilder home">
        <img src={`${import.meta.env.BASE_URL}atlas-logo.svg`} width="28" height="28" alt="" />
        <span>CoasterBrickBuilder</span>
      </a>
      <label className="name-field">
        <span className="visually-hidden">Layout name</span>
        <input value={layout.name} onChange={(e) => setName(e.target.value)} placeholder="Name your coaster" />
      </label>
      <div className="topbar-actions">
        <label className="template-picker">
          <span className="visually-hidden">Start from a layout</span>
          <select
            value=""
            onChange={(e) => {
              const id = e.target.value;
              if (!id) return;
              if (id === 'empty') load(EMPTY_LAYOUT);
              else {
                const t = TEMPLATES.find((x) => x.id === id);
                if (t) load(t.layout);
              }
            }}
          >
            <option value="">Start from…</option>
            <option value="empty">An empty station</option>
            {TEMPLATE_GROUPS.map((g) => (
              <optgroup key={g.label} label={g.label}>
                {TEMPLATES.filter((t) => templateGroup(t.id) === g.id).map((t) => (
                  <option key={t.id} value={t.id} title={t.description}>
                    {t.name}
                    {owned.length > 0 && shortfalls(t.layout, owned).length === 0 ? ' (you have the parts)' : ''}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        {/* Real coasters (ThemePark Atlas import) is hidden until there's better height data. */}
        <DesignForMeButton />
        <GalleryButton />
        <ProfileLinkDialog />
        <button className="quiet undo-redo" onClick={undo} disabled={!past.length} title="Undo (Ctrl+Z)">
          Undo
        </button>
        <button className="quiet undo-redo" onClick={redo} disabled={!future.length} title="Redo (Ctrl+Shift+Z)">
          Redo
        </button>
        <button onClick={share}>Copy share link</button>
      </div>
    </header>
  );
}

/** Three stacked rails rising, drawn from the same orange as the track. */

function useKeyboardShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('input, select, textarea')) return;
      const s = useEditor.getState();
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        s.redo();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        s.removeSelected();
      } else if (e.key === 'Escape') {
        s.select(null);
      } else if (e.key.toLowerCase() === 'f' && !mod) {
        s.reverseSelected();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const n = s.layout.pieces.length;
        if (!n) return;
        const cur = s.selected ?? n;
        const next = e.key === 'ArrowLeft' ? Math.max(0, cur - 1) : cur + 1;
        s.select(next >= n ? null : next);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
