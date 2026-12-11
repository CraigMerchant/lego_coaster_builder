// Runs the ThemePark Atlas import off the main thread: it can take a few seconds.
import { importRide, type AtlasRide } from './atlas';
import type { HeightProfile } from './profile';

self.onmessage = (e: MessageEvent<{ ride: AtlasRide; profile?: HeightProfile | null }>) => {
  try {
    const result = importRide(e.data.ride, undefined, e.data.profile);
    self.postMessage({ result });
  } catch (err) {
    self.postMessage({ error: (err as Error).message });
  }
};
