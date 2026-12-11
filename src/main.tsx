import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/dm-sans';
import '@fontsource-variable/playfair-display';
import './index.css';
import App from './App.tsx';
import { preloadModels } from './three/models';
import { useEditor } from './store';

// Start fetching the LEGO part meshes straight away, alongside the first render.
void preloadModels();

// The hero-video recorder (scripts/make_hero_video.py) sets the lift speed and starts the train.
if (new URLSearchParams(location.search).has('capture')) (window as unknown as { __editor: typeof useEditor }).__editor = useEditor;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
