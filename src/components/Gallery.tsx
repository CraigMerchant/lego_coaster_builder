import { useRef, useState } from 'react';
import { deleteSaved, listSaved, openSaved, saveLayout, type SavedLayout } from '../engine/gallery';
import { useEditor } from '../store';
import { decodeLayout } from '../engine/export';
import { LayoutThumb } from './LayoutThumb';

/** Your saved layouts: save the current one, open or delete others. */
export function GalleryButton() {
  const dialog = useRef<HTMLDialogElement>(null);
  const layout = useEditor((s) => s.layout);
  const load = useEditor((s) => s.load);
  const showToast = useEditor((s) => s.showToast);
  const [list, setList] = useState<SavedLayout[]>([]);
  const refresh = () => setList(listSaved());

  const save = () => {
    if (saveLayout(layout)) {
      refresh();
      showToast(`Saved “${layout.name.trim() || 'Untitled coaster'}”.`);
    } else showToast('It couldn’t be saved: this browser’s storage is full or turned off.');
  };

  return (
    <>
      <button
        className="quiet"
        onClick={() => {
          refresh();
          dialog.current?.showModal();
        }}
      >
        My layouts
      </button>
      <dialog ref={dialog} className="design-dialog gallery" aria-labelledby="gallery-title">
        <header>
          <h2 id="gallery-title">My layouts</h2>
          <button className="quiet" onClick={() => dialog.current?.close()} aria-label="Close">
            Close
          </button>
        </header>
        <p className="muted">Kept in this browser. To move one to another device, use its share link.</p>
        <div className="button-row">
          <button className="primary" onClick={save} disabled={!layout.pieces.length}>
            Save “{layout.name.trim() || 'Untitled coaster'}”
          </button>
        </div>
        {list.length === 0 ? (
          <p className="muted">Nothing saved yet.</p>
        ) : (
          <ul className="gallery-list">
            {list.map((s) => (
              <li key={s.id}>
                <button
                  className="gallery-open"
                  onClick={() => {
                    const l = openSaved(s.id);
                    if (!l) {
                      showToast('That layout couldn’t be read.');
                      return;
                    }
                    load(l);
                    dialog.current?.close();
                  }}
                >
                  {(() => {
                    const l = decodeLayout(s.code);
                    return l ? <LayoutThumb layout={l} size={64} /> : null;
                  })()}
                  <span className="gallery-text">
                    <strong>{s.name}</strong>
                    <span className="muted small">
                      {s.pieces} pieces, saved {new Date(s.savedAt).toLocaleDateString()}
                    </span>
                  </span>
                </button>
                <button
                  className="quiet"
                  aria-label={`Delete ${s.name}`}
                  onClick={() => {
                    deleteSaved(s.id);
                    refresh();
                  }}
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        )}
      </dialog>
    </>
  );
}
