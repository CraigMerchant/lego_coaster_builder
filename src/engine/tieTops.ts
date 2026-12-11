// Where the cross ties of each lift-capable rail piece are, and how high their tops stand above the
// track centreline (LDU, along the track's up). Measured from the part models by casting rays down
// onto them (see docs/CALIBRATION.md); the chain lies on these. Keys are piece ids, "~" for reversed;
// each entry is [fraction along the piece, height].
export const TIE_TOPS: Record<string, [number, number][]> = {
  'rampSmall~': [[0.214, 8.0], [0.357, 10.2], [0.5, 10.0], [0.643, 10.4], [0.786, 9.7]],
  'rampLargeLower~': [[0.2, 10.1], [0.378, 10.1], [0.544, 9.7], [0.711, 8.2], [0.867, 5.1]],
  'steep~': [[0.259, 5.9], [0.481, 8.1], [0.704, 9.3], [0.889, 5.5]],
  'rampLargeUpper~': [[0.133, 5.9], [0.289, 9.2], [0.456, 8.8], [0.633, 9.2], [0.822, 9.7]],
  'straight16': [[0.113, 9.3], [0.263, 9.2], [0.35, 9.4], [0.425, 9.8], [0.5, 10.0], [0.575, 9.8], [0.65, 9.4], [0.738, 9.2], [0.887, 9.3]],
  'rampLargeUpper': [[0.178, 9.7], [0.367, 9.2], [0.544, 8.8], [0.711, 9.2], [0.867, 5.9]],
  'steep': [[0.111, 5.5], [0.296, 9.3], [0.518, 8.1], [0.741, 5.9]],
  'rampLargeLower': [[0.133, 5.1], [0.289, 8.2], [0.456, 9.7], [0.622, 10.1], [0.8, 10.1]],
  'rampSmall': [[0.214, 9.7], [0.357, 10.4], [0.5, 10.0], [0.643, 10.2], [0.786, 8.0]],
};
