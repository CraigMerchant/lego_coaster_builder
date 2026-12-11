import type { ProfileComparison } from './engine/atlas';
import { create } from 'zustand';
import type { Layout, PlacedPiece } from './engine/layout';
import { DEFAULT_PARAMS, type SimParams } from './engine/sim';
import { decodeLayout, encodeLayout } from './engine/export';
import { EMPTY_LAYOUT, TEMPLATES } from './engine/templates';
import { PIECES, type PieceId } from './engine/pieces';
import type { TrackStyle } from './engine/style';

export interface LayoutSource {
  title: string;
  park: string;
  url: string;
  /** ThemePark Atlas ride id, for rebuilding with a height profile. */
  atlasId?: string;
  /** Real heights next to the LEGO ones, when a recorded profile was used. */
  profile?: ProfileComparison;
  /** Built by hand rather than by the importer. */
  handmade?: boolean;
  notes: string[];
  ok: boolean;
  problems: string[];
}

// Storage keys keep the app's first name so layouts saved before the rename still load.
const STORAGE_KEY = 'brick-coaster-lab:layout';
const OWNED_KEY = 'brick-coaster-lab:owned-sets';
const HISTORY_LIMIT = 200;

interface EditorState {
  layout: Layout;
  /** Selected piece index; null means new pieces attach to the open end. */
  selected: number | null;
  past: Layout[];
  future: Layout[];
  params: SimParams;
  playing: boolean;
  toast: string | null;
  /** Coaster sets whose track the user owns (for the parts check). */
  owned: string[];
  toggleOwned: (setId: string) => void;
  /** Bumped to ask the 3D view to frame the whole layout. */
  viewVersion: number;
  fitView: () => void;
  /** Camera rides in the front car. */
  rideAlong: boolean;
  setRideAlong: (on: boolean) => void;
  /** From the front seat or following behind. */
  rideView: 'front' | 'facing' | 'chase' | 'orbit';
  setRideView: (v: 'front' | 'facing' | 'chase' | 'orbit') => void;
  /** Track coloured by how fast the train goes. */
  trackColours: 'off' | 'speed' | 'g';
  setTrackColours: (mode: 'off' | 'speed' | 'g') => void;

  addPiece: (piece: PieceId, reversed: boolean) => void;
  addPieces: (pieces: PlacedPiece[]) => void;
  select: (index: number | null) => void;
  removeSelected: () => void;
  /** Moves the selected piece earlier (-1) or later (+1) in the circuit. */
  moveSelected: (delta: -1 | 1) => void;
  reverseSelected: () => void;
  toggleLiftSelected: () => void;
  toggleWheelsSelected: () => void;
  toggleLaunchSelected: () => void;
  setHeightSelected: (bricks: number) => void;
  setReachSelected: (studs: number) => void;
  setTiltSelected: (degrees: number) => void;
  setStyle: (style: TrackStyle) => void;
  setName: (name: string) => void;
  load: (layout: Layout, source?: LayoutSource) => void;
  /** Where the current layout came from, when it was built from a real coaster. */
  source: LayoutSource | null;
  undo: () => void;
  redo: () => void;
  setParams: (p: Partial<SimParams>) => void;
  setPlaying: (playing: boolean) => void;
  showToast: (message: string) => void;
}

/** Takes the layout out of the address once it's loaded, so a reload keeps your edits (they're saved
 * in this browser) instead of going back to the link's layout. */
function clearAddress(param?: string) {
  const url = new URL(location.href);
  url.hash = '';
  if (param) url.searchParams.delete(param);
  history.replaceState(null, '', url.pathname + url.search);
}

function initialLayout(): Layout {
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('new')) {
    // "Start from scratch" on the landing page.
    clearAddress('new');
    return structuredClone(EMPTY_LAYOUT);
  }
  const fromHash = typeof location !== 'undefined' && location.hash.length > 1 ? decodeLayout(location.hash.slice(1)) : null;
  if (fromHash) {
    clearAddress();
    return fromHash;
  }
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const decoded = decodeLayout(saved);
      if (decoded) return decoded;
    }
  } catch {
    // Storage can be unavailable (private mode); fall back to a template.
  }
  return structuredClone(TEMPLATES.find((t) => t.id === 'official-10261')!.layout);
}

function initialOwned(): string[] {
  try {
    const raw = localStorage.getItem(OWNED_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export const useEditor = create<EditorState>((set, get) => {
  /** Apply a change to the layout, recording undo history. */
  const commit = (next: Layout, selected: number | null = get().selected) => {
    const { layout, past } = get();
    set({ layout: next, selected, past: [...past, layout].slice(-HISTORY_LIMIT), future: [], playing: false });
  };
  const withPieces = (fn: (pieces: PlacedPiece[]) => PlacedPiece[]) => ({ ...get().layout, pieces: fn([...get().layout.pieces]) });

  return {
    layout: initialLayout(),
    selected: null,
    past: [],
    future: [],
    params: DEFAULT_PARAMS,
    playing: false,
    toast: null,
    viewVersion: 0,
    owned: initialOwned(),
    toggleOwned: (setId) => {
      const cur = get().owned;
      const owned = cur.includes(setId) ? cur.filter((x) => x !== setId) : [...cur, setId];
      set({ owned });
      try {
        localStorage.setItem(OWNED_KEY, JSON.stringify(owned));
      } catch {
        // Ignore storage errors.
      }
    },
    fitView: () => set({ viewVersion: get().viewVersion + 1, rideAlong: false }),
    rideAlong: false,
    setRideAlong: (on) => set(on ? { rideAlong: true, playing: true } : { rideAlong: false, viewVersion: get().viewVersion + 1 }),
    rideView: 'front',
    setRideView: (v) => set({ rideView: v }),
    trackColours: 'off',
    setTrackColours: (mode) => set({ trackColours: mode }),

    addPiece: (piece, reversed) => get().addPieces([{ piece, reversed }]),
    addPieces: (items) => {
      const { selected } = get();
      const at = selected === null ? get().layout.pieces.length : selected + 1;
      const next = withPieces((p) => {
        p.splice(at, 0, ...items.map((i) => ({ ...i })));
        return p;
      });
      commit(next, selected === null ? null : at + items.length - 1);
    },
    select: (index) => set({ selected: index }),
    removeSelected: () => {
      const { selected, layout } = get();
      if (selected === null) {
        if (!layout.pieces.length) return;
        commit(withPieces((p) => p.slice(0, -1)), null);
        return;
      }
      const next = withPieces((p) => {
        p.splice(selected, 1);
        return p;
      });
      commit(next, next.pieces.length === 0 ? null : Math.min(selected, next.pieces.length - 1));
    },
    moveSelected: (delta) => {
      const { selected, layout } = get();
      if (selected === null) return;
      const to = selected + delta;
      if (to < 0 || to >= layout.pieces.length) return;
      commit(
        withPieces((p) => {
          [p[selected], p[to]] = [p[to], p[selected]];
          return p;
        }),
        to,
      );
    },
    reverseSelected: () => {
      const { selected } = get();
      if (selected === null) return;
      commit(
        withPieces((p) => {
          const cur = p[selected];
          if (!PIECES[cur.piece].reversedLabel) return p;
          p[selected] = { ...cur, reversed: !cur.reversed };
          return p;
        }),
      );
    },
    toggleLiftSelected: () => {
      const { selected } = get();
      if (selected === null) return;
      commit(
        withPieces((p) => {
          const cur = p[selected];
          if (!PIECES[cur.piece].liftCapable) return p;
          p[selected] = { ...cur, lift: !cur.lift };
          return p;
        }),
      );
    },
    toggleWheelsSelected: () => {
      const { selected } = get();
      if (selected === null) return;
      commit(
        withPieces((p) => {
          const cur = p[selected];
          if (!PIECES[cur.piece].wheelCapable) return p;
          p[selected] = { ...cur, wheels: !cur.wheels };
          return p;
        }),
      );
    },
    toggleLaunchSelected: () => {
      const { selected } = get();
      if (selected === null) return;
      commit(
        withPieces((p) => {
          const cur = p[selected];
          if (!PIECES[cur.piece].launchCapable) return p;
          const { launch, ...rest } = cur;
          p[selected] = launch ? rest : { ...rest, launch: true };
          return p;
        }),
      );
    },
    setHeightSelected: (bricks) => {
      const { selected } = get();
      if (selected === null) return;
      // Whole plates: a brick is three plates.
      const h = Math.max(3, Math.min(120, Math.round(bricks * 3) / 3));
      commit(
        withPieces((p) => {
          p[selected] = { ...p[selected], height: h };
          return p;
        }),
      );
    },
    setReachSelected: (studs) => {
      const { selected } = get();
      if (selected === null) return;
      const r = Math.max(2, Math.min(60, Math.round(studs)));
      commit(
        withPieces((p) => {
          p[selected] = { ...p[selected], reach: r };
          return p;
        }),
      );
    },
    setTiltSelected: (degrees) => {
      const { selected } = get();
      if (selected === null) return;
      const t = Math.max(-15, Math.min(15, Math.round(degrees * 100) / 100));
      commit(
        withPieces((p) => {
          const next = { ...p[selected] };
          if (t) next.tilt = t;
          else delete next.tilt;
          p[selected] = next;
          return p;
        }),
      );
    },
    setStyle: (style) => commit({ ...get().layout, style }),
    setName: (name) => set({ layout: { ...get().layout, name } }),
    source: null,
    load: (layout, source) => {
      commit(structuredClone(layout), null);
      set({ viewVersion: get().viewVersion + 1, source: source ?? null });
    },
    undo: () => {
      const { past, layout, future } = get();
      if (!past.length) return;
      set({ layout: past[past.length - 1], past: past.slice(0, -1), future: [layout, ...future], selected: null, playing: false });
    },
    redo: () => {
      const { past, layout, future } = get();
      if (!future.length) return;
      set({ layout: future[0], future: future.slice(1), past: [...past, layout], selected: null, playing: false });
    },
    setParams: (p) => set({ params: { ...get().params, ...p } }),
    setPlaying: (playing) => set({ playing }),
    showToast: (message) => {
      set({ toast: message });
      setTimeout(() => {
        if (get().toast === message) set({ toast: null });
      }, 2400);
    },
  };
});

// Autosave.
useEditor.subscribe((state, prev) => {
  if (state.layout === prev.layout) return;
  try {
    localStorage.setItem(STORAGE_KEY, encodeLayout(state.layout));
  } catch {
    // Ignore storage errors.
  }
});
