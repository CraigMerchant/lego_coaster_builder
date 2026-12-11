// The landing page's only script: fonts and styles, the "carry on" card for a layout saved in this
// browser, and the hero video, which takes over from the still image once it's playing.
import '@fontsource-variable/dm-sans';
import '@fontsource-variable/playfair-display';
import './landing.css';

// Same keys as the editor (src/store.ts, src/engine/gallery.ts).
const LAYOUT_KEY = 'brick-coaster-lab:layout';
const GALLERY_KEY = 'brick-coaster-lab:gallery';

function showContinue() {
  let saved: string | null = null;
  let others = 0;
  try {
    saved = localStorage.getItem(LAYOUT_KEY);
    const list = JSON.parse(localStorage.getItem(GALLERY_KEY) ?? '[]');
    others = Array.isArray(list) ? list.length : 0;
  } catch {
    return;
  }
  // Share code: v1.<name in base64>.<optional style><pieces, one capital letter each>
  const m = saved && /^v1\.([^.]*)\.(Z[1-9])?([A-Za-z0-9.-]*)$/.exec(saved);
  if (!m) return;
  const pieces = (m[3].match(/[A-M]/g) ?? []).length;
  if (!pieces) return;
  let name = '';
  try {
    name = decodeURIComponent(escape(atob(m[1])));
  } catch {
    name = '';
  }
  const card = document.getElementById('continue');
  const nameEl = document.getElementById('continue-name');
  const facts = document.getElementById('continue-facts');
  if (!card || !nameEl || !facts) return;
  nameEl.textContent = name || 'your coaster';
  facts.textContent =
    `${pieces} ${pieces === 1 ? 'piece' : 'pieces'}` +
    (others ? ` · ${others} more in My layouts` : '');
  card.hidden = false;
}

function startVideo() {
  const video = document.querySelector<HTMLVideoElement>('.hero-video');
  if (!video) return;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  if (reduce || saveData) return;
  const begin = () => {
    video.src = video.dataset.src ?? '';
    video.addEventListener('playing', () => video.classList.add('is-playing'), { once: true });
    video.play().catch(() => {
      // Autoplay refused (some data-saving modes): the still image stays.
    });
  };
  // After the page has loaded, so the video never holds up the first view.
  if (document.readyState === 'complete') begin();
  else window.addEventListener('load', begin, { once: true });
}

showContinue();
startVideo();
