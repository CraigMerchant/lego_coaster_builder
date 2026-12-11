// Saved layouts, kept in this browser.
import { decodeLayout, encodeLayout } from './export';
import type { Layout } from './layout';

const KEY = 'brick-coaster-lab:gallery';

export interface SavedLayout {
  id: string;
  name: string;
  /** Share-link text of the layout. */
  code: string;
  pieces: number;
  savedAt: string;
}

export function listSaved(): SavedLayout[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as SavedLayout[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function write(list: SavedLayout[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

/** Saves a layout; one with the same name is replaced. Returns false if storage is full or blocked. */
export function saveLayout(layout: Layout): boolean {
  const name = layout.name.trim() || 'Untitled coaster';
  const list = listSaved().filter((s) => s.name !== name);
  list.unshift({
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    code: encodeLayout({ ...layout, name }),
    pieces: layout.pieces.length,
    savedAt: new Date().toISOString(),
  });
  return write(list);
}

export function openSaved(id: string): Layout | null {
  const s = listSaved().find((x) => x.id === id);
  return s ? decodeLayout(s.code) : null;
}

export function deleteSaved(id: string): void {
  write(listSaved().filter((s) => s.id !== id));
}
