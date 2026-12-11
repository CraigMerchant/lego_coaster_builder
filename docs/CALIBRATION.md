# Calibration and measurements

The app is only useful if its geometry and its stall predictions match real bricks. This is the list of what still needs checking, and how.

## 1. Piece geometry

| Part | Source | Status |
| --- | --- | --- |
| 26022 Straight 8L | LDraw (official) | From data |
| 80562 Straight 4L | LDraw (unofficial) | Assumed centred like 26022; check the length is exactly 80 LDU |
| 25061 Curve 90°, radius 12 | LDraw (official) | From data |
| 80566 Rising curve, 3 bricks | LDraw (unofficial) | Ends from data; height profile fitted to sleeper positions |
| 34738 Small ramp, 3 bricks | LDraw (official) | Ends from data; S-curve shape approximated |
| 26560 Large ramp, upper | LDraw (official) | Ends from data; shape approximated |
| 26559 Large ramp, lower | LDraw (official) | Ends from data; shape approximated |
| 26561 Steep straight | LDraw (official) | From data, about 42° |
| 25059 Straight 16L | LDraw (official) | From data |
| 80564 Quarter loop | Studio model of 10303 (`bl_80564`) | Measured: both ends solved from neighbouring pieces with zero residual. 287 LDU forward, 231.6 LDU up, 2 studs sideways. A loop alternates its two orientations |

### The quarter loop (measured)

The quarter loop isn't in the LDraw library, but the 10303 Studio model uses Studio's own version of it. Its two ends were solved from where it meets neighbouring pieces whose geometry is already proven: one end is level, the other vertical, and the track moves 287 LDU forward, 231.6 LDU up and 40 LDU (2 studs) sideways between them. A full loop is therefore an ellipse 574 LDU across and 463 LDU tall that shifts the track 8 studs. 10303's tight loop uses the piece alternately: level-to-vertical, then vertical-to-level over the top.

### How 10303 builds its loops

Read from the Studio model of the set (all joints matched, worst gap 2 LDU):

- **Second loop:** four quarter-loop pieces, alternating orientation.
- **First (stretched) loop:** ramp base climbing → *fold* → ramp base on its side going up vertically → two quarter loops over the top → ramp base on its side coming down → *fold* → steep → ramp base to level.
- **Fold:** a ramp's steep end clipped at right angles to a ramp turned on its side. Both connector blocks are at the steep end; the second part's origin is the first's turned by `[[0,-1,0],[-1,0,0],[0,0,-1]]` and moved (-42, -42, 0) LDU. All three folds in the model match this exactly. The rail kinks by about 6° (90° minus twice the 42° ramp angle). In the app it's a virtual piece, *Ramp fold*.
- **Drop bend:** two 25061 curves stood on edge, back to back, turn level track straight down at the top of the drop: 255.8 LDU forward and 255.1 down, joint to joint. In the app it's *Vertical drop*.
- **Station and tower:** the two station pieces lean 1 in 20 (2.86°) so the train rolls into the tower. The tower lifts it 1,860 LDU (77½ bricks) and sets it down level 20 studs further on. The other seven straights are the tower's guide column; the 26560s and a 34738 are roof and counterweight.

### Official set layouts

**10261: done.** The route came from a Studio model of the set (`scripts/io_extract.py`, `scripts/io_chain.py`). All 86 joints line up within 0.63 LDU, and the 42-piece circuit closes in the app with a 0.00 LDU gap and 0.00° heading error. That confirms the connector geometry of 25059, 26022, 25061, 34738, 26559, 26560 and 26561. The other two of the set's 44 pieces are the spare transfer-table track.

Two details the instructions alone didn't make clear: the lift uses five steep pieces and the drop two, and the train rolls from the station down a small ramp to the foot of the lift.

**10303: done.** The official template closes to 1.4 LDU and the train completes the circuit at the default friction (about 18 s with the slower lift, friction margin 2.7×).

## 2. Simulation friction

Defaults in `src/engine/sim.ts`: rolling resistance 0.02, extra curve drag 0.01, lift speed 0.06 m/s (chain and elevator alike: the motor sets the speed, whatever speed the train arrives at). These are guesses.

### Method

1. Film 10261 and 10303 running at 60 fps or more from the side, with a ruler in the frame. YouTube videos of the sets work for a first pass.
2. Note the time the train takes between two clear points (for example the crest and the bottom of the first drop, and the entry and exit of the loop).
3. Build the same section in the app and compare the simulated times and speeds.
4. Adjust the two friction values until the simulated section times are within about 10%.
5. Test on at least three custom layouts built in real bricks, including one designed to stall just short of a crest. The app should predict the stall.

Record each measurement here with the date and the set, so the values can be traced.

| Date | Set / layout | Section | Measured | Simulated | Notes |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

Note: with the default friction, 10261 only just gets from the station to the foot of the lift at the default drive-wheel speed. Reviewers of the real set report the same thing, so it's a useful first calibration point.

## 3. Known simplifications

- The train is treated as a single point. Real trains crest hills more slowly, because part of the train is still climbing while the front descends.
- Wheel load uses the size of the curve load, not its direction. That's fine for flat curves and dips, but it slightly overstates friction over crests.
- Supports are estimated as one column per joint and aren't drawn brick by brick.

## Cross-tie heights (chain lift)

`src/engine/tieTops.ts` lists where each lift-capable rail piece's cross ties are and how high their
tops stand above the track centreline. They were measured in the app by casting rays straight down
(along the track's up) from above each centreline point onto the rendered part models, then keeping
the highest hit per tie. Straights have their ties about 10 LDU up; the steep piece's about 24–28,
so the chain rides much higher there than a fixed offset would put it. Re-measure if the part
models change.

## Rails off the path (slopes and loops)

Each piece's path runs from joint frame to joint frame, but the real rails don't always lie on that
line: on the steep piece they stand 18 LDU further off it than on level track, the large ramps blend
between the two, and at the sides of a loop quarter the rails are about 55 LDU inside the path.
`src/engine/railFix.ts` moves each piece's path out to the rails. The amounts were measured in the
app by casting rays down onto both rails at every path sample (forward orientation), then smoothed
with a degree-5 fit. The fold between two ramps is redrawn from rail end to rail end
(`bridgeFolds` in layout.ts). After this, the cross-tie heights for the chain (above) were
measured again against the corrected paths.

## LEGO City parks (60421, 60501)

Rail counts are from the parts lists at the back of the instructions (element IDs looked up on
Brick Owl: 6268053 / 6609603 straight 8 = 26022, 6268052 / 6609606 curve = 25061, 6480183 /
6609608 rising curve = 80566, 6480184 = 26560, 6480185 / 6609602 = 26561, and the remaining long
ramp = 26559). The route was read from the track-building steps (60421 book 2 steps 276–284, 60501
steps 368–384) and checked by closing it in the app: only one order of the five straights closes.
