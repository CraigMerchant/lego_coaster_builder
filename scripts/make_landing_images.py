"""Pictures for the landing page gallery: each starting layout in the editor's 3D view.

Needs a built app being served (npm run build && npx vite preview --port 4173), Playwright for
Python with Chromium, and scripts/landing-data.json from `node scripts/make_landing.mjs`.

Usage: python3 scripts/make_landing_images.py [http://localhost:4173/]
Writes public/layouts/<id>.jpg (560 x 350).
"""
import io, json, os, sys
from playwright.sync_api import sync_playwright
from PIL import Image
import numpy as np

ROOT = os.path.join(os.path.dirname(__file__), '..')
URL = (sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4173/').rstrip('/')
OUT = os.path.join(ROOT, 'public', 'layouts')
os.makedirs(OUT, exist_ok=True)
data = json.load(open(os.path.join(ROOT, 'scripts', 'landing-data.json')))

with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-webgl'])
    page = b.new_page(viewport={'width': 1800, 'height': 1150}, device_scale_factor=1.25)
    for d in data:
        page.goto('about:blank')
        page.goto(f"{URL}/editor/#{d['code']}")
        page.wait_for_timeout(2500)
        page.add_style_tag(content='.view-buttons,.ride-hud,.viewport-loading{display:none!important}')
        # Step back a little from the fitted view so nothing touches the edge; the crop below frames it.
        box = page.locator('.viewport').bounding_box()
        page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
        for _ in range(4):
            page.mouse.wheel(0, 200)
            page.wait_for_timeout(120)
        page.wait_for_timeout(600)
        page.wait_for_timeout(300)
        shot = page.locator('.viewport').screenshot()
        im = Image.open(io.BytesIO(shot)).convert('RGB')
        # Frame the coaster: the box round the track and columns,
        # with a margin, widened to 8:5 and kept inside the picture.
        w, h = im.size
        px = np.asarray(im).astype(int)
        # Track and cars are colourful or dark; the floor and its grid lines are pale and grey.
        mask = ((px.max(axis=2) - px.min(axis=2)) > 45) | (px.sum(axis=2) < 360)
        ys, xs = np.nonzero(mask)
        x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        bw, bh = (x1 - x0) * 1.18, (y1 - y0) * 1.18
        if bw / bh < 8 / 5:
            bw = bh * 8 / 5
        else:
            bh = bw * 5 / 8
        bw, bh = min(bw, w), min(bh, h)
        if bw / bh > 8 / 5:
            bw = bh * 8 / 5
        else:
            bh = bw * 5 / 8
        left = min(max(0, cx - bw / 2), w - bw)
        top = min(max(0, cy - bh / 2), h - bh)
        im = im.crop((round(left), round(top), round(left + bw), round(top + bh))).resize((560, 350), Image.LANCZOS)
        im.save(os.path.join(OUT, f"{d['id']}.jpg"), quality=82, optimize=True, progressive=True)
        print(d['id'])
    b.close()
