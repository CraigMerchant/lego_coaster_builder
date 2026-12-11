// How far the real rails stand above each piece's centreline path, beyond the 18 LDU they stand on
// level track: measured from the part models (rays cast down onto both rails at every centreline
// sample, forward orientation; see docs/CALIBRATION.md). The paths are drawn from the joint frames,
// and on slopes and round the loop the real rails sit higher (on the steep piece by 18 LDU, at the
// sides of a loop by about 55), so the path is moved out by these amounts to follow the rails.
// One value per forward sample, entry to exit, smoothed (a degree-5 fit to the measurements, within
// about a stud of them) so the path has no kinks for the test run to read as jolts.
export const RAIL_FIX: Partial<Record<string, number[]>> = {
  rampSmall: [0.0, -0.3, -0.4, -0.3, -0.1, 0.2, 0.5, 0.9, 1.2, 1.5, 1.7, 1.8, 1.9, 1.9, 1.8, 1.7, 1.4, 1.2, 0.8, 0.4, 0.0, -0.4, -0.8, -1.2, -1.6, -1.9, -2.2, -2.4, -2.6, -2.6, -2.6, -2.5, -2.3, -2.1, -1.8, -1.4, -1.0, -0.6, -0.3, 0.0, 0.2, 0.2, -0.0],
  rampLargeUpper: [-0.0, -0.2, -0.3, -0.3, -0.2, -0.1, 0.0, 0.2, 0.5, 0.8, 1.1, 1.5, 1.9, 2.3, 2.8, 3.3, 3.8, 4.3, 4.8, 5.4, 5.9, 6.5, 7.0, 7.6, 8.2, 8.8, 9.4, 9.9, 10.5, 11.1, 11.7, 12.2, 12.8, 13.4, 13.9, 14.4, 14.9, 15.4, 15.8, 16.3, 16.7, 17.0, 17.4, 17.7, 17.9, 18.1],
  rampLargeLower: [18.5, 18.5, 18.5, 18.3, 18.0, 17.6, 17.2, 16.7, 16.2, 15.6, 15.0, 14.4, 13.8, 13.1, 12.5, 11.9, 11.3, 10.6, 10.0, 9.4, 8.9, 8.3, 7.8, 7.2, 6.7, 6.2, 5.7, 5.3, 4.8, 4.4, 4.0, 3.6, 3.2, 2.8, 2.4, 2.1, 1.7, 1.4, 1.1, 0.9, 0.6, 0.4, 0.2, 0.1, 0.0, 0.0],
  steep: [18.5, 18.5, 18.5, 18.5, 18.4, 18.4, 18.4, 18.4, 18.4, 18.4, 18.4, 18.3, 18.3, 18.3, 18.3, 18.3, 18.3, 18.3, 18.2, 18.2, 18.2, 18.2, 18.2, 18.2, 18.2, 18.2, 18.1, 18.1],
  loopQuarter: [-0.1, -0.2, -0.1, 0.2, 0.6, 1.1, 1.8, 2.6, 3.5, 4.5, 5.6, 6.8, 8.0, 9.3, 10.7, 12.1, 13.6, 15.1, 16.6, 18.1, 19.7, 21.3, 22.8, 24.4, 26.0, 27.5, 29.1, 30.6, 32.1, 33.6, 35.0, 36.5, 37.9, 39.2, 40.5, 41.8, 43.0, 44.2, 45.3, 46.4, 47.4, 48.4, 49.3, 50.1, 50.9, 51.7, 52.3, 52.9, 53.5, 54.0, 54.4, 54.8, 55.1],
};
