# LEGO coaster layout designer: project plan

Dec 10, 2026 · @Craig

## Summary

We will build a browser-based designer for LEGO roller coasters made from the official LEGO coaster rail pieces. You lay out track, the app checks that it fits together, simulates the train running through it, and gives you a parts list and a Studio-compatible file. Working name: **Brick Coaster Lab** (open question: final name).

**Who it's for.** Adult LEGO fans and families who own the coaster sets and want to build their own layouts, MOC designers who publish coaster instructions, and coaster enthusiasts who want to recreate real rides.

**The gap.** General LEGO CAD tools (BrickLink Studio, LDCad, Mecabricks) can place coaster rail, but they don't snap it into valid circuits or tell you whether the train will make it round. Today builders find out by building, and a stalled train means rebuilding the hill. A tool built around this one track system can do both.

**Why it suits you.** It sits between LEGO and theme parks, it's fun to build, and the 3D editor and physics simulation make a strong portfolio piece. It also links naturally to ThemePark Atlas: "recreate this real coaster in LEGO".

## The track system

The app supports one closed set of official coaster rail pieces, about 9 elements, so we can describe every piece's exact geometry by hand. The rail has been in production since 2017, and the 2022 Loop Coaster (10303) added the loop and the rising spiral curve.

| Part | Name | LDraw status | Source |
| --- | --- | --- | --- |
| 26022 | Straight 8L | Official | [BrickLink](https://www.bricklink.com/v2/catalog/catalogitem.page?P=26022), [Brick Architect](https://brickarchitect.com/parts/26022) |
| 80562 | Straight 4L | Unofficial | [LDraw](https://library.ldraw.org/parts/31114) |
| 25061 | Curve 90° (13 x 13) | Check | [Brick Owl](https://www.brickowl.com/us/catalog/lego-parts/vehicle/train) |
| 34738 | Ramp small, S-shape, 3 bricks rise | Official | [LDraw](https://library.ldraw.org/parts/6118) |
| 26559 | Ramp large lower, S-shape, 6 bricks rise | Official | [LDraw](https://library.ldraw.org/parts/2899) |
| 26560 | Ramp large upper, S-shape | Official | [LDraw](https://library.ldraw.org/parts/2900) |
| 26561 | Slope 2 x 8 x 6 | Check | [Brick Owl](https://www.brickowl.com/us/catalog/lego-parts/vehicle/train) |
| 80564 | Loop quarter 4 x 12 x 10 | Check | [Brick Owl](https://www.brickowl.com/us/catalog/lego-parts/vehicle/train), [LDraw forum](https://forums.ldraw.org/post-47695.html) |
| 80566 | Curve 90°, radius 12, 3 bricks rise | Unofficial | [LDraw](https://library.ldraw.org/parts/33598) |

**Geometry.** Each piece is defined as a start connector, an end connector (position plus orientation), and a centreline path for the train. We take the connector positions from the LDraw part files, which are CC BY 4.0, and check them against a real build. Because every joint is a rigid transform, a layout is just a chain of matrices, so the app can compute exactly where the track ends up.

**Supports.** Track sits on brick columns and Technic beams. For the MVP, supports are generated as simple stacks of the right height and counted in the parts list, rather than modelled brick by brick.

**Open question.** Several Loop Coaster parts are still unofficial or unchecked in LDraw. Before building, confirm current part numbers and geometry for each piece, ideally by measuring real parts.

## MVP features

The MVP lets someone design a layout, see whether it will run, and take a parts list away. Everything else waits.

### In the MVP

1. **Snap-to-track editor.** Choose the next piece from a palette and it attaches to the open end. The editor has undo, delete, rotate-at-join and a 3D orbit camera. No free placement, so every layout is valid by construction.
2. **Closure check.** Shows when the last piece's end meets the station start, and how far off it is (studs and plates) when it doesn't. Suggests pieces that would close the gap.
3. **Clearance check.** Flags track that passes through other track or through supports.
4. **Run simulation.** Animates a train from the lift top under gravity and friction. Shows a speed graph along the track and marks where the train would stall or roll back.
5. **Parts list.** Counts track pieces by part number and estimates support columns. Exports as a BrickLink XML wanted list and a Rebrickable CSV.
6. **Export.** Downloads an LDraw (.ldr) file, which BrickLink Studio can import, for anyone who wants to build supports and scenery in detail.
7. **Save and share.** Layouts are saved to a link without an account (the URL or a short id). Accounts are optional and only for keeping a list of your designs.
8. **Starter templates.** The layouts of the official sets (10261 Roller Coaster, 10303 Loop Coaster), as the obvious starting point for anyone who owns them.

### Left out of the MVP

- Detailed brick-by-brick supports and scenery, which Studio already does well.
- Building instructions (a possible later phase).
- Motorised lifts and Powered Up control.
- A public gallery, likes and comments (phase 3).
- Non-official track (custom or 3D-printed pieces).

## How it works

A layout is stored as an ordered list of pieces, and one geometry engine turns that list into positions. The 3D view, the simulation and the exports all read from it, so they can never disagree.

_Diagram (architecture · 7 components): see the [online plan](https://claude.ai/artifact/YE2dwmdLnisgwS1b4URibq)._

### Geometry engine

- Each piece has a transform from its start connector to its end connector. Placing a piece multiplies the current transform by the piece's transform, so the end of the track is always known exactly.
- **Closure.** Compare the final transform with the station start, both position and direction, within a small tolerance. Then search 1–3 piece combinations that would close the gap.
- **Clearance.** Sample each centreline as points and run a simple distance check between non-adjacent segments, plus each piece's support footprint.

### Run simulation

The train moves along one dimension, distance along the track, so this is not a full 3D physics engine. That keeps it fast and predictable.

- Speed comes from energy conservation: height lost turns into speed, minus losses for rolling friction per stud travelled and extra drag on curves.
- **Loops.** At the top of a loop the train must be fast enough for its weight to be held against the track (v² ≥ g × r for the loop radius). The simulation flags a loop that fails this, with a margin.
- **Calibration.** The friction values are guesses until measured. Film the official sets running, time sections, and fit the coefficients so the simulation matches. Publish the method on the site, since builders will want to know how much to trust it.
- **Train variants.** Train length and weight change the results, so the simulation offers the official 2-car and 3-car trains, plus custom weight.

### Exports

- **LDraw (.ldr).** One line per piece with its part number, colour and transform matrix. BrickLink Studio imports it.
- **Parts lists.** BrickLink XML wanted list and Rebrickable CSV, so people can order exactly what's missing.

## Tech stack

The whole designer runs in the browser, and the server only stores layouts. That keeps hosting cheap and makes the app feel instant.

| Layer | Choice | Why |
| --- | --- | --- |
| App | Vite + React + TypeScript | Same stack as When Is It Back |
| 3D | Three.js via React Three Fiber, with drei helpers | Mature, well documented, good for an editor with an orbit camera |
| Track meshes | Simplified meshes made from the LDraw part files, exported to glTF | Real LDraw meshes are heavy; a simplified rail profile swept along each centreline is lighter and good enough |
| Geometry and simulation | Plain TypeScript module with no UI dependencies, run in a Web Worker for the closure search | Easy to unit test; the CPU-heavy search doesn't freeze the editor |
| State | Zustand, with undo history | Small, and suits an editor |
| Storage | Supabase (layouts table, optional email auth) | Already familiar; row-level security for private layouts |
| Marketing and SEO pages | Static pages (Astro, or pre-rendered React) on the same domain | The editor itself won't rank; content pages will |
| Hosting | Netlify or Cloudflare Pages | Static hosting, cheap |
| Tests | Vitest for geometry and physics; Playwright for the editor | The geometry engine is where bugs would be costly |

**Where AI fits.** AI isn't the core of this project, and doesn't need to be. One optional feature is "describe a coaster": you type "a compact layout with one loop that fits on a 48 x 48 baseplate", and an LLM proposes piece sequences that the geometry engine then validates. That would be a nice demo built on the AI Feature Starter, but it belongs after the MVP.

## Roadmap

The work runs in 4 phases. The gates check accuracy before anything goes public, because a designer that gets the geometry or the physics wrong is worse than no designer.

_Diagram (roadmap · 4 phases, 3 gates): see the [online plan](https://claude.ai/artifact/YE2dwmdLnisgwS1b4URibq)._

- **Phase 0 gate.** Rebuilding the official 10261 and 10303 layouts in the engine must close exactly. If they don't, the piece data is wrong.
- **Phase 1 gate.** The simulation's stall predictions must match real test runs on the official sets plus at least 3 custom layouts built in real bricks. Building these is also good content to share.
- **Phase 2.** Ride recreations pull real coasters from ThemePark Atlas, such as "a LEGO Nemesis-style layout". The baseplate footprint shows the layout's size against standard baseplates and a shelf or table you enter.
- **Phase 3** only starts once people are regularly saving layouts. A gallery with no layouts in it puts people off.

Phases are sized by scope, not dates. Phase 0 is the right size for a few weekends; set later dates once that pace is known.

## Getting users

The audience is small but easy to find: LEGO coaster builders gather in a few online places, and a video of a layout that the app predicted correctly is the best advert.

### Community

- **Show real builds.** Post short videos of layouts designed in the app and then built in real bricks, side by side with the simulation, on r/lego, Eurobricks, Flickr and YouTube Shorts.
- **Contact coaster MOC designers.** Offer to model their published layouts in the app and link back to their instructions. It's useful for them and adds starter layouts.
- **Fan sites.** Pitch it to LEGO news sites (Brickset, Brick Fanatics, BrickNerd) once the simulation is calibrated. "A tool that tells you if your LEGO coaster will work" is an easy story.

### Search

The editor itself won't rank, so we add static content pages next to it:

- One page per track piece: geometry, what it's used for, which sets include it, and where to buy it. Searches for part numbers like "26022" or "lego coaster loop piece" are steady.
- Guides such as "How to build a LEGO roller coaster that doesn't stall", "Extending the LEGO Loop Coaster" and "LEGO coaster track: every piece explained".
- One page per shared layout that a user chooses to publish, with a rendered image, its parts list and stats.

### ThemePark Atlas

Link real coasters on ThemePark Atlas to LEGO recreations in the app ("Build this in LEGO") and link back from each recreation. Both sites gain from it, and it gives coaster enthusiasts a reason to try the app.

## Risks, open questions and next steps

The main risk is inaccuracy. If a layout the app says works stalls in real bricks, builders stop trusting the app.

| Risk | Mitigation |
| --- | --- |
| Piece geometry is slightly wrong | Take it from LDraw files, check it against real parts, and test that the official set layouts close |
| Simulation predicts wrongly | Calibrate against filmed runs; show a margin ("clears this hill with 20% to spare") rather than a bare yes or no |
| Real builds have flex, wear and track that isn't quite aligned | Say on the site that the simulation assumes a solid build; recommend extra margin on long layouts |
| LEGO adds new coaster pieces | The piece library is data, so adding a piece means adding a record, not changing code |
| Trademark | Use "LEGO" only to describe compatibility, with a clear "not affiliated" notice; no LEGO logo; name the product something else |
| Small audience | Accept it: this is a portfolio and passion project first; the ThemePark Atlas links and content pages widen reach |

### Open questions

- Final name and domain, or a section of ThemePark Atlas.
- Which coaster parts you own for calibration runs (at least 10261 or 10303 is needed).
- Whether to support the older chain lift and the 10303 elevator as separate lift types.

### Next steps

- [ ] Confirm the full piece list and current LDraw status of each part
- [ ] Write the piece library: connectors and centrelines for all 9 parts, as JSON
- [ ] Build the geometry engine with unit tests that rebuild 10261 and 10303
- [ ] Make a basic Three.js view that draws a layout from the piece chain
- [ ] Film the official sets running and measure section times for calibration
- [ ] Add the 1D simulation and compare it with the measurements

### Sources

- [BrickLink: 26022 Roller Coaster Straight 8L](https://www.bricklink.com/v2/catalog/catalogitem.page?P=26022)
- [Brick Architect: part 26022](https://brickarchitect.com/parts/26022)
- [Brick Owl: LEGO train and coaster parts](https://www.brickowl.com/us/catalog/lego-parts/vehicle/train)
- [LDraw: 34738 Ramp small](https://library.ldraw.org/parts/6118), [26559](https://library.ldraw.org/parts/2899), [26560](https://library.ldraw.org/parts/2900), [80562](https://library.ldraw.org/parts/31114), [80566 subpart](https://library.ldraw.org/parts/33598)
- [LDraw forum: new roller coaster parts](https://forums.ldraw.org/post-47695.html)
- [LEGO.com: Loop Coaster 10303](https://www.lego.com/product/10303)
- [Brick Fanatics: 10303 Loop Coaster launch](https://www.brickfanatics.com/lego-icons-10303-loop-coaster-is-available-now-for-vips)
