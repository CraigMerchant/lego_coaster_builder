# CoasterBrickBuilder

A browser-based designer for roller coasters built from the official LEGO coaster rail pieces. Lay out track, check it joins back up with the station, simulate the train running through it, and take away a parts list or a file for BrickLink Studio.

## Running it

```bash
npm install
npm run dev      # http://localhost:5173 (landing page); the editor is at /editor/
npm test         # geometry, simulation and export tests
npm run build    # production build in dist/
```

There are two pages. `/` is the landing page (`index.html`, with `src/landing/`): plain HTML that search engines can read, with a gallery of the starting layouts, and only a little script. `/editor/` is the editor (`editor/index.html`, the React app). Old links to `/` with a layout (`#v1.…`), `?atlas=` or `?profile=` are sent on to `/editor/`. The editor's logo goes back to `/`, which offers to carry on with the layout saved in the browser.

The landing page's gallery is generated from the templates, so it can't drift from the editor: after changing a template, run `node scripts/make_landing.mjs` (rewrites the gallery in `index.html` and `scripts/landing-data.json`), then with a build being served (`npm run build && npx vite preview --port 4173`) run `python3 scripts/make_landing_images.py` for the pictures and `python3 scripts/make_hero_video.py` for the hero video and still (one lap of 10261, recorded frame by frame with the editor's `?capture` mode; it takes about 20 minutes with software rendering).

## What works

- **Snap-together editor.** Pick a piece and it joins the open end, or goes in after the selected piece. Flip pieces (left/right turns, climb/descend), set elevator height, undo and redo.
- **Two kinds of drive.** A chain lift on climbing pieces pulls the train up at chain speed. Drive wheels on level pieces (straights and flat curves), like the horizontal wheels at the top of 10261's lift, push the train along at wheel speed and also brake it if it's going faster.
- **Closure check.** Says where the station is relative to the open end, and suggests up to three pieces that would close the circuit.
- **Rail angle check.** Flags joints where a steep rail end meets a level one. The connector blocks fit together, but the rails can't.
- **Clearance check.** Flags track that runs into other track.
- **Run simulation.** Speed along the track, where the train stalls, top speed, peak g, slowest crest, and a friction margin (how much more friction the layout tolerates before it stalls).
- **Train animation** in the 3D view.
- **Track I own.** Tick 10261, 10303, 60421 and/or 60501 and the palette shows how many of each piece you have spare, and the parts list shows what you're short of. Counts come from the sets' official inventories.
- **The official 10261 and 10303 layouts**, read from Studio models of the sets. 10261 closes exactly in the app; 10303 closes to 1.4 LDU.
- **The LEGO City parks, 60421 Robot World and 60501 Lava Land**, read from their instructions. They share the same 16 rails and the same route: station, U-turn, a ramp you push the train up by hand, and a spiral back down. They have their own colours (lime or orange track, grey columns); the cars are the 10303 ones standing in, and no chain or drive wheels are drawn or listed as the sets have none.
- **Build any real coaster** (the *Real coasters* button is hidden for now, until there is better height data; `?atlas=` links still work). It lists 472 roller coasters whose track is mapped on OpenStreetMap and collected by ThemePark Atlas. Pick one and its real layout is rebuilt from LEGO pieces: the plan is traced with straights and 90° curves, the lift and drops are added by swapping in ramps and steep track, and the result is repaired until it closes, has no clashes and the train gets round (adding drive wheels where it would stall). `?atlas=<park>/<ride>` opens one directly, so ThemePark Atlas can link to it. Maps don't record height, so an imported ride's lift, drop and hills are guessed (from the ride's height and its long straights, with heights stretched about 1.6× so tall rides look tall); where a ride has been built by hand, like The Big One, the hand-built layout is used instead. 396 of the 472 come out buildable, with the whole train simulated and friction calibrated against filmed runs.
- **Famous coasters in LEGO.** Revolution (Six Flags Magic Mountain), Big Thunder Mountain, the Coney Island Cyclone and The Big One (Blackpool), simplified to what the official pieces can do. Each template says what it simplifies, and Big Thunder and The Big One say which extra pieces they need beyond the two sets.
- **10303 building tricks.** *Vertical drop* (two curves on edge), *Ramp fold* (a ramp clipped at right angles to one on its side, for stretched loops), a tilt on any piece (the 10303 station leans so the train rolls into the tower), and an elevator with adjustable height and reach.
- **Six sample layouts**, each tested to close, keep clear of itself and complete a lap. The descriptions say which ones fit in the 10261 box alone.
- **Exports.** LDraw `.ldr` (opens in Studio and LDCad), BrickLink wanted-list XML, Rebrickable CSV.
- **Real LEGO parts in 3D.** Track pieces are drawn with the actual part shapes. Supports are built as in the sets (a 2×2 plate under each joint, a column of 2×2 round bricks, a 2×2 tile on the studs), and the train uses the cars from the sets. Pick the 10261 (red and white), 10303 (orange and dark blue), 60421 (lime and grey) or 60501 (orange and grey) colours under Parts. The train's path follows the real rails: on slopes and round loops the rails stand off the joint-to-joint path, so it's moved out by amounts measured from the part models (`src/engine/railFix.ts`).
- **Real heights from recordings.** Maps have no heights, so an imported ride can follow a [Coaster Logger](https://coasterlogger.app) recording of the real thing. The quickest way in is the bookmarklet offered in the ride's panel (*Use real heights from a recording*): drag it to the bookmarks bar, open a recording on coasterlogger.app and click it, and the app opens with the heights and asks which ride they're for. Coaster Logger doesn't let other sites read its data, which is why the bookmarklet runs on its page. You can also paste the recording's data in, or run `python3 scripts/fetch_profile.py <link> <park>/<ride>` to save it into `public/profiles/` for everyone). The importer then picks pieces so the heights follow the recording as closely as LEGO ramps allow (a shortest-path search over piece, height and pitch, keeping every climb after the lift within the energy the train has left), mirrors the ride if its drops turn left (LEGO can only drop on right-hand curves), and shows the real and LEGO profiles side by side. The Big One ships with one.
- **Ride along.** A rider's view from the front car, following behind the train, or a head-on view from just in front of the train looking back at the riders, or a third-person view you can drag round the train as it goes (a minifigure in a ThemePark Atlas T-shirt rides in the front seat), with speed (and what it would be at full size, about 1:42), vertical and sideways g, and height.
- **Speed and force colours.** A band along the track coloured from slow (blue) to fast (red), or by the force on riders.
- **The whole train.** The test run follows all three cars: the chain keeps hold until the last car is off the lift, and the train's weight is spread along its length over crests and dips. *Cars in the train* under the friction settings changes it.
- **The whole build in the downloads and parts lists.** Support columns (round bricks, with round plates to make up exact heights), the chain lift's links, gears and pulleys, and the drive wheels. Where a column would land on lower track it becomes a bridge: a 2×10 plate on two columns either side of the track below. The plates and tiles under the joints match the Studio model of 10261 exactly; the chain and gears are placed approximately.
- **Design one for me.** Tries random layouts for a few seconds and offers the best three (balanced, compact, tall or twisty, with 10303 loops if you like) that close, don't clash, get the train round, fit a space you give in studs and use only the track in the sets you tick.
- **Accelerators.** On a straight 8 or straight 16, *Add accelerator* puts in Masao Hidaka's launch: a tyre either side squeezes the car and fires the train out at launch speed (2.5 m/s by default, from his video; change it under the friction settings). It's drawn with its towers, gear train and Power Functions XL motor, the tyres spin while the train runs, and its parts go in the lists and the LDraw download. One train at a time: a second gets caught in it. *Launch into a loop* is a starting layout that uses one.
- **Edit anywhere.** Select a piece to flip it, add a chain, drive wheels or an accelerator, move it earlier or later, remove it, or add new pieces after it.
- **My layouts.** Save layouts in the browser, with a picture of each, and open them again.
- **Share links and autosave.** The whole layout fits in the URL hash.

## Reading a BrickLink Studio model

`.io` files from BrickLink Studio are zip archives (Studio's standard password) holding an LDraw model. Two scripts turn one into a layout:

```bash
python3 scripts/io_extract.py "docs/instructions/10261 Roller Coaster.io" rails.json   # every rail piece with its world transform
python3 scripts/io_chain.py rails.json chains.json                                     # matches joints and prints the ride order
```

The real-coaster list comes from ThemePark Atlas's park files (reviewed track layouts only):

```bash
python3 scripts/build_atlas_catalog.py ~/webdev/themeparkatlas/themepark_api public/atlas/catalog.json
```

A third script builds the 3D models the viewport draws (rail parts, support plate and tile, and the cars of both sets) from the geometry Studio inlines in the same files:

```bash
python3 scripts/build_models.py "docs/instructions/10261 Roller Coaster.io" docs/instructions/10303-Loop-Coaster.io public/models
```

The output in `public/models/` (about 1.8 MB) is committed, so the app doesn't need the `.io` files to run.

`io_chain.py` reports the worst joint gap. For the 10261 model every one of its 86 joints lines up to within 0.63 LDU, which is the best check so far that the piece geometry is right.

## Code layout

| Path | What it does |
| --- | --- |
| `src/engine/math.ts` | Rigid transforms. Units are LDraw units (1 stud = 20 LDU, 1 brick = 24 LDU). |
| `src/engine/pieces.ts` | The piece library: connector frames, centreline paths, rail pitch at each end. |
| `src/engine/layout.ts` | Chains pieces into world space; closure, bad joints, collisions, parts count. |
| `src/engine/closure.ts` | Searches piece sequences that close the circuit. |
| `src/engine/sim.ts` | One-dimensional energy-based run simulation. |
| `src/engine/export.ts` | LDraw / BrickLink / Rebrickable exports and share codes. |
| `src/engine/templates.ts` | Sample layouts (each one is tested to close and complete a lap). |
| `src/engine/inventory.ts` | Rail pieces in 10261, 10303, 60421 and 60501, and the shortfall check. |
| `src/engine/supports.ts` | Support columns under level joints, their parts, and columns that land on lower track. |
| `src/engine/atlas.ts` | ThemePark Atlas importer: plan tracing, height planning (guessed or from a recording), repairs. |
| `src/engine/profile.ts` | Height profiles from Coaster Logger recordings. |
| `src/engine/generate.ts` | *Design one for me*. |
| `src/engine/gallery.ts` | Saved layouts. |
| `src/components/` | React UI and the React Three Fiber 3D view. |

The engine has no UI dependencies, so it can run in a Web Worker or on a server later.

## Geometry: what's measured and what's estimated

See [docs/CALIBRATION.md](docs/CALIBRATION.md) for the full list and how to measure the rest.

- Connector positions for 25059, 26022, 80562, 25061, 80566, 34738, 26559, 26560 and 26561 come from the LDraw part library.
- **80564 (quarter loop) and Studio's 80566** are measured from the 10303 Studio model (see the calibration notes).
- The friction values are calibrated against two filmed runs (10261 and 10303); more films of custom layouts would make them firmer.

## Credits

Part geometry is derived from the [LDraw part library](https://library.ldraw.org/), licensed CC BY 4.0. Coaster parts by Philippe Hurbain and Gerald Lasser; straight 16L by David Merryweather.

The 3D models in `public/models/` were extracted from Studio models of the sets by Ryan Smith (10261) and inhong yoon (10303). The quarter loop (80564) and rising curve (80566) meshes are BrickLink Studio's own parts, not LDraw ones. Check the terms for those, and for the car builds, before publishing this repository.

The Big One template follows its track as mapped on OpenStreetMap (© OpenStreetMap contributors, ODbL 1.0), taken from ThemePark Atlas.

Height profiles come from [Coaster Logger](https://coasterlogger.app) recordings and stay credited to them, with a link to each recording; check their terms before adding many. The Big One's profile in `public/profiles/` was read from one recording every 4 m.

The accelerator is after [Masao Hidaka's design](https://www.youtube.com/watch?v=fCbMPoCJgdw), rebuilt from his video in `src/engine/accelerator.ldr` from LDraw library parts (tyres 2994 and 6578 as he lists them; the rest read off the video, so close but not stud for stud). `scripts/build_accelerator.py` fetches the parts from the LDraw library mirror on GitHub and builds its meshes.

Keep `docs/instructions/` (the LEGO building instructions and the Studio models) out of any public repository.

## Deploying

`netlify.toml` builds the app as a static site, and `.github/workflows/ci.yml` runs lint, tests and the build on each push.

Link previews: `index.html` has Open Graph and X/Twitter tags pointing at `https://coasterbrickbuilder.themeparkatlas.app/`, with the card in `public/og-image.jpg` (1200 × 630). If the domain changes, change it in those tags (preview images need a full URL). To remake the card after the look changes, serve a build (`npm run build && npx vite preview --port 4173`) and run `python3 scripts/make_og_image.py`; its layout is `scripts/og/card.html`.

Search: the landing page has a description, structured data (web app and FAQ), `public/sitemap.xml` and `public/robots.txt`, all pointing at the same domain.

LEGO® is a trademark of the LEGO Group, which does not sponsor, authorise or endorse this project.
