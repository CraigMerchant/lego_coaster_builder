"""Make public/og-image.jpg, the link preview card (1200 x 630).

Renders the default layout (10261) in the app, then lays it out beside the name with
scripts/og/card.html. Needs a built app being served (npm run build && npx vite preview --port 4173)
and Playwright for Python with Chromium.

Usage: python3 scripts/make_og_image.py [http://localhost:4173/]
"""
import os, shutil, sys, tempfile
from playwright.sync_api import sync_playwright
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..')
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4173/'

work = tempfile.mkdtemp()
fonts = os.path.join(ROOT, 'node_modules', '@fontsource-variable')
shutil.copy(os.path.join(fonts, 'playfair-display', 'files', 'playfair-display-latin-wght-normal.woff2'), os.path.join(work, 'pf.woff2'))
shutil.copy(os.path.join(fonts, 'dm-sans', 'files', 'dm-sans-latin-wght-normal.woff2'), os.path.join(work, 'dm.woff2'))
shutil.copy(os.path.join(ROOT, 'public', 'atlas-logo.svg'), os.path.join(work, 'logo.svg'))
shutil.copy(os.path.join(ROOT, 'scripts', 'og', 'card.html'), os.path.join(work, 'card.html'))

with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-webgl'])
    page = b.new_page(viewport={'width': 1500, 'height': 1000}, device_scale_factor=2)
    page.goto(URL)
    page.wait_for_timeout(3000)
    picker = page.locator('select').first
    label = next(o for o in picker.locator('option').all_text_contents() if '10261' in o)
    picker.select_option(label=label)
    page.wait_for_timeout(3000)
    page.add_style_tag(content='.view-buttons,.ride-hud{display:none!important}')
    page.wait_for_timeout(500)
    page.locator('.viewport').screenshot(path=os.path.join(work, 'render.png'))
    card = b.new_page(viewport={'width': 1200, 'height': 630})
    card.goto('file://' + os.path.join(work, 'card.html'))
    card.wait_for_timeout(800)
    card.screenshot(path=os.path.join(work, 'card.png'))
    b.close()

Image.open(os.path.join(work, 'card.png')).convert('RGB').save(os.path.join(ROOT, 'public', 'og-image.jpg'), quality=88)
print('wrote public/og-image.jpg')
