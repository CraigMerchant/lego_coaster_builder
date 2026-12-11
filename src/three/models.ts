// Loads the part and car meshes built by scripts/build_models.py.
//
// Geometry arrives in LDraw part coordinates (Y down, 1/16 LDU). It's converted here to scene axes
// (Y up) and scene units (studs), so a model only needs the piece's own transform to be placed.

import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Scene units are studs: 20 LDU. */
export const SCENE_SCALE = 1 / 20;

export interface ModelGroup {
  /** 'main' takes the track (or car body) colour; otherwise a fixed hex colour. */
  colour: string;
  geometry: THREE.BufferGeometry;
}

export interface Model {
  groups: ModelGroup[];
  edges: THREE.BufferGeometry | null;
}

interface ManifestGroup {
  colour: string;
  positions: [number, number];
  indices: [number, number, 16 | 32];
}

interface Manifest {
  scale: number;
  models: Record<string, { file: string; groups: ManifestGroup[]; edges: [number, number] | null }>;
}

export type Models = Record<string, Model>;

let loading: Promise<Models> | null = null;
let loaded: Models | null = null;

function toScene(src: Int16Array, scale: number): Float32Array {
  const k = SCENE_SCALE / scale;
  const out = new Float32Array(src.length);
  // LDraw to scene axes: (x, -y, -z). Two flips keep the winding.
  for (let i = 0; i < src.length; i += 3) {
    out[i] = src[i] * k;
    out[i + 1] = -src[i + 1] * k;
    out[i + 2] = -src[i + 2] * k;
  }
  return out;
}

async function load(): Promise<Models> {
  const base = `${import.meta.env.BASE_URL}models/`;
  const manifest: Manifest = await (await fetch(`${base}manifest.json`)).json();
  const entries = await Promise.all(
    Object.entries(manifest.models).map(async ([name, m]) => {
      const buf = await (await fetch(base + m.file)).arrayBuffer();
      const groups = m.groups.map((g) => {
        const pos = toScene(new Int16Array(buf, g.positions[0], g.positions[1] * 3), manifest.scale);
        const idx =
          g.indices[2] === 32 ? new Uint32Array(buf, g.indices[0], g.indices[1]) : new Uint16Array(buf, g.indices[0], g.indices[1]);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geo.setIndex(new THREE.BufferAttribute(idx.slice(), 1));
        // LEGO parts are mostly flat faces with rounded studs and rails: keep the sharp edges sharp.
        const smooth = toCreasedNormals(geo, Math.PI / 5);
        geo.dispose();
        smooth.computeBoundingSphere();
        return { colour: g.colour, geometry: smooth };
      });
      let edges: THREE.BufferGeometry | null = null;
      if (m.edges) {
        edges = new THREE.BufferGeometry();
        edges.setAttribute('position', new THREE.BufferAttribute(toScene(new Int16Array(buf, m.edges[0], m.edges[1] * 3), manifest.scale), 3));
        edges.computeBoundingSphere();
      }
      return [name, { groups, edges }] as const;
    }),
  );
  loaded = Object.fromEntries(entries);
  return loaded;
}

/** The models, or null until they've loaded. If they fail to load the viewport keeps its simple shapes. */
export function useModels(): Models | null {
  const [models, setModels] = useState<Models | null>(loaded);
  useEffect(() => {
    if (loaded) return;
    let live = true;
    loading ??= load();
    loading.then(
      (m) => live && setModels(m),
      (err) => console.warn('Part models failed to load; using simple shapes.', err),
    );
    return () => {
      live = false;
    };
  }, []);
  return models;
}
