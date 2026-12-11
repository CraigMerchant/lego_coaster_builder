// Runs the layout generator off the main thread: it tries layouts for a few seconds.
import { generateDesigns, type GenerateOptions } from './generate';

self.onmessage = (e: MessageEvent<GenerateOptions>) => {
  try {
    self.postMessage({ result: generateDesigns(e.data) });
  } catch (err) {
    self.postMessage({ error: (err as Error).message });
  }
};
