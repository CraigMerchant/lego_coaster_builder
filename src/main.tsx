import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/dm-sans';
import '@fontsource-variable/playfair-display';
import './index.css';
import App from './App.tsx';
import { preloadModels } from './three/models';

// Start fetching the LEGO part meshes straight away, alongside the first render.
void preloadModels();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
