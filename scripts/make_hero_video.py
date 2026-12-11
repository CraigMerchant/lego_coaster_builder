"""The landing page's hero: one lap of 10261 (motorised lift), as a seamless looping video and a
still to show until it plays.

Needs a built app being served (npm run build && npx vite preview --port 4173), Playwright for
Python with Chromium, ffmpeg, and scripts/landing-data.json from `node scripts/make_landing.mjs`.
Opens the editor with ?capture, which makes everything move one fixed step per recorded frame.

Usage: python3 scripts/make_hero_video.py [http://localhost:4173/]
Writes public/hero.mp4 (H.264, no sound) and public/hero.jpg, both 1200 x 900.
"""
import io, json, os, shutil, subprocess, sys, tempfile
import numpy as np
from playwright.sync_api import sync_playwright
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..')
URL = (sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4173/').rstrip('/')
FPS = 30
SPEED = 2.0  # the video runs twice as fast as the train
W, H = 1200, 900
code = next(d['code'] for d in json.load(open(os.path.join(ROOT, 'scripts', 'landing-data.json'))) if d['id'] == 'official-10261')
work = tempfile.mkdtemp()

with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-webgl'])
    page = b.new_page(viewport={'width': 1780, 'height': 1180})
    page.goto(f'{URL}/editor/?capture#{code}')
    page.wait_for_timeout(3000)
    page.add_style_tag(content='.view-buttons,.ride-hud,.viewport-loading{display:none!important}')
    page.evaluate("window.__editor.getState().setParams({ liftSpeed: 0.12 })")
    view = page.locator('.viewport')
    box = view.bounding_box()
    page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
    for _ in range(3):
        page.mouse.wheel(0, 200)
        page.wait_for_timeout(120)
    page.wait_for_timeout(600)

    # Frame the layout once, from a still with no train: a fixed 4:3 box round the track.
    still = np.asarray(Image.open(io.BytesIO(view.screenshot())).convert('RGB')).astype(int)
    mask = ((still.max(axis=2) - still.min(axis=2)) > 45) | (still.sum(axis=2) < 360)
    ys, xs = np.nonzero(mask)
    cx, cy = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2
    bw, bh = (xs.max() - xs.min()) * 1.12, (ys.max() - ys.min()) * 1.12
    bw, bh = (bh * 4 / 3, bh) if bw / bh < 4 / 3 else (bw, bw * 3 / 4)
    ih, iw = still.shape[:2]
    scale = min(1, iw / bw, ih / bh)
    bw, bh = bw * scale, bh * scale
    left = int(min(max(0, cx - bw / 2), iw - bw))
    top = int(min(max(0, cy - bh / 2), ih - bh))
    crop = (left, top, int(bw), int(bh))

    page.evaluate("window.__capture = { step: 0, dt: 0 }")
    page.evaluate("window.__editor.getState().setPlaying(true)")
    page.wait_for_timeout(500)
    lap = page.evaluate("window.__lapTime")
    n = round(lap / SPEED * FPS)
    dt = lap / n
    print(f'lap {lap:.2f} s, {n} frames')
    for i in range(n):
        page.evaluate(f"window.__capture = {{ step: {i + 1}, dt: {0 if i == 0 else dt} }}")
        page.evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))")
        page.screenshot(path=os.path.join(work, f'f{i:04d}.png'), clip={'x': box['x'] + crop[0], 'y': box['y'] + crop[1], 'width': crop[2], 'height': crop[3]})
    b.close()

subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', str(FPS), '-i', os.path.join(work, 'f%04d.png'),
                '-vf', f'scale={W}:{H}:flags=lanczos', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '30',
                '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', os.path.join(ROOT, 'public', 'hero.mp4')], check=True)
Image.open(os.path.join(work, 'f0000.png')).convert('RGB').resize((W, H), Image.LANCZOS).save(
    os.path.join(ROOT, 'public', 'hero.jpg'), quality=80, optimize=True, progressive=True)
shutil.rmtree(work)
print('wrote public/hero.mp4 and public/hero.jpg')
