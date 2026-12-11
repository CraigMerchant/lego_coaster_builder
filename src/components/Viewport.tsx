import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Grid, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { ComputedLayout, Collision, WorldPiece } from '../engine/layout';
import { type SimResult, distanceAtTime, forcesAtDistance, poseAtDistance, speedAtDistance } from '../engine/sim';
import { ColourLegend, rideStats, RideHud, speedColour } from './RideHud';
import { cross, normalize, sub, type Vec3, type Transform, forwardOf, upOf, METRES_PER_LDU } from '../engine/math';
import { useEditor } from '../store';
import { type Model, type Models, useModelStatus, useModels } from '../three/models';
import { reportLap, useFrameClock } from '../capture';
import { partOriginInLocal } from '../engine/pieces';
import { applyPoint, compose, type Mat3 } from '../engine/math';
import { styleOf, type StyleDef } from '../engine/style';
import { supportColumns } from '../engine/supports';
import { accelerators, CHAIN_PITCH, chainLinks, chainLoops, driveWheels, LAUNCH_TYRES, type ChainLoop } from '../engine/mechanics';

/** Scene units are studs. */
const S = 1 / 20;
const toV = (p: Vec3) => new THREE.Vector3(p[0] * S, p[1] * S, p[2] * S);

const COLORS = {
  rail: '#F6B83C',
  railSelected: '#17342F',
  railClash: '#C91A09',
  sleeper: '#5B6770',
  chain: '#2B2F33',
  tyre: '#24292E',
  hub: '#A9B4BC',
  support: '#A9B4BC',
  station: '#7D8C97',
  car: '#C91A09',
  carTrim: '#F4F4F4',
  ground: '#DCE0D5',
  end: '#17342F',
};

interface Props {
  computed: ComputedLayout;
  collisions: Collision[];
  sim: SimResult;
}

export function Viewport({ computed, collisions, sim }: Props) {
  const select = useEditor((s) => s.select);
  return (
    <div className="viewport">
      <Canvas
        camera={{ fov: 40, near: 0.5, far: 4000, position: [60, 50, 70] }}
        dpr={[1, 2]}
        onPointerMissed={() => select(null)}
        gl={{ antialias: true }}
      >
        <color attach="background" args={['#ECEBE3']} />
        <hemisphereLight args={['#ffffff', '#A3AE9F', 1.1]} />
        <directionalLight position={[40, 80, 30]} intensity={1.6} />
        <Scene computed={computed} collisions={collisions} sim={sim} />
      </Canvas>
      <ViewButtons sim={sim} />
      <RideHud />
      <LoadingParts />
    </div>
  );
}

function LoadingParts() {
  const status = useModelStatus();
  if (status !== 'loading') return null;
  return (
    <p className="viewport-loading" role="status">
      Loading LEGO parts…
    </p>
  );
}

function ViewButtons({ sim }: { sim: SimResult }) {
  const fitView = useEditor((s) => s.fitView);
  const rideAlong = useEditor((s) => s.rideAlong);
  const setRideAlong = useEditor((s) => s.setRideAlong);
  const trackColours = useEditor((s) => s.trackColours);
  const setTrackColours = useEditor((s) => s.setTrackColours);
  const maxG = useMemo(() => colourScale(sim, 'g'), [sim]);
  const canRide = sim.samples.length > 1;
  const playing = useEditor((s) => s.playing);
  const setPlaying = useEditor((s) => s.setPlaying);
  return (
    <div className="view-buttons">
      {/* On a phone the test run's own button is far down the page. */}
      <button className="quiet phone-only" onClick={() => setPlaying(!playing)} disabled={!canRide} aria-pressed={playing}>
        {playing ? 'Stop train' : 'Run train'}
      </button>
      <button className="quiet" onClick={fitView}>
        Fit view
      </button>
      <button
        className="quiet"
        onClick={() => setRideAlong(!rideAlong)}
        disabled={!canRide}
        aria-pressed={rideAlong}
      >
        {rideAlong ? 'Leave the train' : 'Ride along'}
      </button>
      <div className="colour-modes" role="group" aria-label="Colour the track by">
        <button className="quiet" onClick={() => setTrackColours(trackColours === 'speed' ? 'off' : 'speed')} aria-pressed={trackColours === 'speed'}>
          Speed colours
        </button>
        <button className="quiet" onClick={() => setTrackColours(trackColours === 'g' ? 'off' : 'g')} aria-pressed={trackColours === 'g'}>
          Force colours
        </button>
      </div>
      {trackColours !== 'off' && <ColourLegend mode={trackColours} max={trackColours === 'speed' ? sim.maxSpeed : maxG} />}
    </div>
  );
}

function Scene({ computed, collisions, sim }: Props) {
  const selected = useEditor((s) => s.selected);
  const trackColours = useEditor((s) => s.trackColours);
  const style = styleOf(useEditor((s) => s.layout.style));
  // With track colours on, the rails go pale grey and a coloured band runs along the track.
  const heat = useMemo(
    () => (trackColours === 'off' ? null : computed.pieces.map(() => '#D5DADF')),
    [trackColours, computed.pieces],
  );
  const models = useModels();
  // Until the part models are in, draw no track at all rather than the simple stand-in shapes, so
  // the layout doesn't appear once in plain tubes and then again in LEGO parts.
  const waiting = useModelStatus() === 'loading';
  const viewVersion = useEditor((s) => s.viewVersion);
  const clashing = useMemo(
    () => new Set([...collisions.flatMap((c) => [c.a, c.b]), ...computed.badJoints.map((j) => j.index)]),
    [collisions, computed.badJoints],
  );
  const groundY = (computed.pieces.length ? computed.bounds.min[1] : 0) * S - 0.8;
  const elevators = useMemo(
    () =>
      computed.pieces
        .filter((wp) => wp.variant.def.id === 'elevator')
        .map((wp) => ({ index: wp.index, reach: wp.variant.def.exitOverride?.t[0] ?? 80, up: upOf(wp.entry) })),
    [computed],
  );

  return (
    <>
      <CameraFit computed={computed} version={viewVersion} />
      <Grid
        position={[0, groundY, 0]}
        args={[400, 400]}
        cellSize={8}
        sectionSize={32}
        cellColor="#CDD3C8"
        sectionColor="#AEB9AC"
        cellThickness={0.6}
        sectionThickness={1}
        fadeDistance={500}
        infiniteGrid
      />
      {!waiting && computed.pieces.map((wp) => (
        <PieceMesh
          key={wp.index}
          wp={wp}
          selected={selected === wp.index}
          clash={clashing.has(wp.index)}
          groundY={groundY}
          models={models}
          style={style}
          heat={heat?.[wp.index]}
        />
      ))}
      {models && <Supports computed={computed} groundY={groundY} models={models} style={style} />}
      {/* The City parks have neither: the train is pushed up by hand. */}
      {!waiting && style.lift !== 'hand' && <DriveWheels computed={computed} models={models} />}
      {!waiting && style.lift !== 'hand' && <ChainLifts computed={computed} models={models} />}
      {!waiting && <Accelerators computed={computed} models={models} />}
      {!waiting && <Station start={computed.start} />}
      {!waiting && !computed.closure.closed && <OpenEnd frame={computed.end} />}
      {collisions.map((c) => (
        <mesh key={`${c.a}-${c.b}`} position={toV(c.point)}>
          <sphereGeometry args={[2.2, 20, 14]} />
          <meshBasicMaterial color={COLORS.railClash} transparent opacity={0.28} depthWrite={false} />
        </mesh>
      ))}
      {sim.stallAt !== null && <StallMarker sim={sim} />}
      {!waiting && trackColours !== 'off' && <ColourBand sim={sim} mode={trackColours} />}
      {!waiting && <Train sim={sim} closed={computed.closure.closed} models={models} style={style} elevators={elevators} />}
    </>
  );
}

/** Frames the whole layout when asked (on load and from the Fit view button). */
function CameraFit({ computed, version }: { computed: ComputedLayout; version: number }) {
  const { camera, controls, size } = useThree() as unknown as {
    camera: THREE.PerspectiveCamera;
    controls: OrbitControlsImpl | null;
    size: { width: number; height: number };
  };
  // Refit when the canvas first gets its real size (narrow screens), not on every resize.
  const sized = size.width > 0 && size.height > 0;
  const latest = useRef(computed);
  latest.current = computed;
  useEffect(() => {
    const c = latest.current;
    const min = c.pieces.length ? c.bounds.min : ([-200, 0, -200] as Vec3);
    const max = c.pieces.length ? c.bounds.max : ([200, 100, 200] as Vec3);
    const center = new THREE.Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2).multiplyScalar(S);
    const radius = Math.max(20, (Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) * S) / 2);
    // Fit the narrower of the two view angles so tall phones still see the whole layout.
    const vHalf = (camera.fov * Math.PI) / 360;
    const aspect = size.height > 0 ? size.width / size.height : camera.aspect;
    const hHalf = Math.atan(Math.tan(vHalf) * aspect);
    // Compact layouts can come a little closer; long ones need the full distance or their ends get cut off.
    const spanX = max[0] - min[0];
    const spanZ = max[2] - min[2];
    const long = Math.max(spanX, spanZ) > 2.5 * Math.max(1, Math.min(spanX, spanZ));
    const dist = (radius / Math.sin(Math.min(vHalf, hHalf))) * (aspect < 1 || long ? 1 : 0.8);
    camera.position.copy(center.clone().add(new THREE.Vector3(0.55, 0.5, 0.67).normalize().multiplyScalar(dist)));
    camera.lookAt(center);
    if (controls) {
      controls.target.copy(center);
      controls.update();
    }
  }, [version, camera, controls, sized]);
  const riding = useEditor((s) => s.rideAlong && s.playing);
  const setRideAlong = useEditor((s) => s.setRideAlong);
  const rideAlong = useEditor((s) => s.rideAlong);
  const playing = useEditor((s) => s.playing);
  const rideView = useEditor((s) => s.rideView);
  // Stopping the train (or editing) ends the ride and goes back to the overview.
  useEffect(() => {
    if (rideAlong && !playing) setRideAlong(false);
  }, [rideAlong, playing, setRideAlong]);
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const close = riding && rideView !== 'orbit';
    cam.fov = close ? 70 : 40;
    cam.near = close ? 0.05 : 0.5;
    cam.updateProjectionMatrix();
    if (!close) cam.up.set(0, 1, 0);
  }, [riding, rideView, camera]);
  // In the third-person view the controls stay on (drag to look round the train); the train moves
  // their target along with it.
  return (
    <OrbitControls
      makeDefault
      enabled={!riding || rideView === 'orbit'}
      enableDamping
      dampingFactor={0.12}
      maxPolarAngle={Math.PI * 0.49}
    />
  );
}

function basis(fwd: Vec3, up: Vec3): THREE.Matrix4 {
  const f = normalize(fwd);
  const z = normalize(cross(f, up));
  const u = cross(z, f);
  return new THREE.Matrix4().makeBasis(new THREE.Vector3(...f), new THREE.Vector3(...u), new THREE.Vector3(...z));
}

function frameMatrix(t: Transform, offset: Vec3 = [0, 0, 0]): THREE.Matrix4 {
  const m = basis(forwardOf(t), upOf(t));
  const o = new THREE.Vector3(...offset).applyMatrix4(m);
  m.setPosition(new THREE.Vector3(t.t[0] * S + o.x, t.t[1] * S + o.y, t.t[2] * S + o.z));
  return m;
}

const sleeperGeo = new THREE.BoxGeometry(0.45, 0.35, 3.3);
// Horizontal drive wheel: a tyre with a light hub, axis along the track's up direction.
const tyreGeo = new THREE.CylinderGeometry(0.95, 0.95, 0.7, 24);
const supportGeo = new THREE.BoxGeometry(1.6, 1, 1.6);

interface PieceProps {
  wp: WorldPiece;
  selected: boolean;
  clash: boolean;
  groundY: number;
  models: Models | null;
  style: StyleDef;
  /** Colour from the speed colours view. */
  heat?: string;
}

function PieceMesh({ wp, selected, clash, groundY, models, style, heat }: PieceProps) {
  const select = useEditor((s) => s.select);
  const parts = useMemo(() => partPlacements(wp), [wp]);
  const def = wp.variant.def;
  const real = !!models && parts.length > 0 && parts.every((p) => models[p.model]);
  // Once the part models are in, virtual pieces (elevator, fold) have no rails of their own.
  const drawRails = !real && !(models && def.virtual);
  const geo = useMemo(() => buildPieceGeometry(wp, drawRails), [wp, drawRails]);
  useEffect(() => () => geo.rails.forEach((g) => g.dispose()), [geo]);
  const sleepers = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    for (const [mesh, mats] of [
      [sleepers.current, geo.sleepers],
    ] as const) {
      if (!mesh) continue;
      mats.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.instanceMatrix.needsUpdate = true;
    }
  }, [geo]);

  const railHex = wp.placed.color !== undefined ? (LDRAW_HEX[wp.placed.color] ?? style.railHex) : style.railHex;
  const color = selected
    ? COLORS.railSelected
    : clash
      ? COLORS.railClash
      : heat ?? (real ? railHex : COLORS.rail);

  // Without the part models, a plain column under the entry joint when the track is upright there.
  const entryUp = upOf(wp.entry);
  const jointY = wp.entry.t[1] * S;
  const supportH = jointY - groundY - 0.9;
  const showSupport = !models && !def.virtual && entryUp[1] > 0.95 && supportH > 0.6;

  return (
    <group
      onClick={(e) => {
        e.stopPropagation();
        select(wp.index);
      }}
    >
      {real &&
        parts.map((p, i) => <PartModel key={i} model={models![p.model]} matrix={p.matrix} main={color} />)}
      {geo.rails.map((g, i) => (
        <mesh key={i} geometry={g}>
          <meshStandardMaterial color={g.userData.chain ? COLORS.chain : color} roughness={0.45} metalness={0.05} />
        </mesh>
      ))}
      {geo.sleepers.length > 0 && (
        <instancedMesh ref={sleepers} args={[sleeperGeo, undefined, geo.sleepers.length]}>
          <meshStandardMaterial color={selected ? COLORS.railSelected : COLORS.sleeper} roughness={0.7} />
        </instancedMesh>
      )}
      {showSupport && (
        <mesh geometry={supportGeo} position={[wp.entry.t[0] * S, groundY + supportH / 2, wp.entry.t[2] * S]} scale={[1, supportH, 1]}>
          <meshStandardMaterial color={COLORS.support} roughness={0.8} />
        </mesh>
      )}
      {def.id === 'elevator' &&
        (models?.['25059'] ? (
          <LiftTower wp={wp} groundY={groundY} models={models} railHex={selected ? COLORS.railSelected : railHex} style={style} />
        ) : (
          <ElevatorTower wp={wp} groundY={groundY} />
        ))}
    </group>
  );
}

/** How high each lift carriage is right now, in LDU, by piece index. Written by Train, read by LiftTower. */
const carriageLift = new Map<number, number>();

/** Track pieces that make up a level run of the given length, longest first. */
function railRun(length: number): { part: string; x: number }[] {
  const out: { part: string; x: number }[] = [];
  let x = 0;
  for (const [part, len] of [['25059', 320], ['26022', 160], ['80562', 80]] as const)
    while (length - x >= len - 0.5) {
      out.push({ part, x: x + len / 2 });
      x += len;
    }
  return out;
}

/** In the 10303 the tower stands this far to the side of the track, with its rails facing it. */
const TOWER_OFFSET = 288;

/**
 * The 10303 lift: a carriage of real track the train rolls onto, which rides up a tower of vertical
 * straights beside it until it lines up with the track at the top.
 */
function LiftTower({ wp, groundY, models, railHex, style }: { wp: WorldPiece; groundY: number; models: Models; railHex: string; style: StyleDef }) {
  const carriage = useRef<THREE.Group>(null);
  const items = useMemo(() => {
    const def = wp.variant.def;
    const reach = def.exitOverride?.t[0] ?? 80;
    const h = def.exitOverride?.t[1] ?? 0;
    const I: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const deck = railRun(reach).map(({ part, x }) => ({ part, m: sceneMatrix({ r: I, t: [x, 0, 0] }) }));
    // Tower rails: along the rail is up, the rail tops face the track (-Z), the part's side is -X.
    const r: Mat3 = [0, 0, -1, 1, 0, 0, 0, -1, 0];
    const base = wp.entry.t[1];
    const bottom = groundY / S;
    const count = Math.max(1, Math.ceil((h + base - bottom + 120) / 320));
    const tower = Array.from({ length: count }, (_, k) => ({
      part: '25059',
      m: sceneMatrix(compose(wp.entry, { r, t: [reach / 2, bottom - base + 160 + k * 320, TOWER_OFFSET] })),
    }));
    const columns = [-30, 30].map((dx) => {
      const foot = applyPoint(wp.entry, [reach / 2 + dx, 0, TOWER_OFFSET + 50]);
      return { x: foot[0] * S, z: foot[2] * S };
    });
    return { deck, tower, columns, bricks: Math.ceil((count * 320) / 24), reach };
  }, [wp, groundY]);
  useFrame(() => {
    if (!carriage.current) return;
    const lift = carriageLift.get(wp.index) ?? 0;
    carriage.current.matrix.copy(sceneMatrix(compose(wp.entry, { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, lift, 0] })));
    carriage.current.matrixWorldNeedsUpdate = true;
  });
  return (
    <>
      <group ref={carriage} matrixAutoUpdate={false} matrix={sceneMatrix(wp.entry)}>
        {items.deck.map(({ part, m }, i) => models[part] && <PartModel key={i} model={models[part]} matrix={m} main={railHex} />)}
        {/* The arm that ties the carriage to the tower. */}
        <mesh position={[(items.reach / 2) * S, -16 * S, ((TOWER_OFFSET + 30) / 2) * S]} material={material(style.supportHex)}>
          <boxGeometry args={[80 * S, 16 * S, (TOWER_OFFSET - 30) * S]} />
        </mesh>
      </group>
      {items.tower.map(({ part, m }, i) => models[part] && <PartModel key={`t${i}`} model={models[part]} matrix={m} main={railHex} />)}
      {items.columns.map((c, i) => (
        <mesh key={`c${i}`} geometry={columnGeometry(items.bricks)} material={material(style.supportHex)} position={[c.x, groundY, c.z]} />
      ))}
    </>
  );
}

function ElevatorTower({ wp, groundY }: { wp: WorldPiece; groundY: number }) {
  const h = wp.exit.t[1] * S - groundY;
  const m = frameMatrix(wp.entry, [2, 0, 0]);
  const pos = new THREE.Vector3().setFromMatrixPosition(m);
  return (
    <mesh position={[pos.x, groundY + h / 2, pos.z]}>
      <boxGeometry args={[3, h, 4.5]} />
      <meshStandardMaterial color={COLORS.support} transparent opacity={0.55} roughness={0.8} />
    </mesh>
  );
}

/** LDraw colours a placed piece can be given. */
const LDRAW_HEX: Record<number, string> = { 4: '#B40000', 191: '#FCAC00', 1: '#1E5AA8', 14: '#FAC80A', 15: '#F4F4F4', 0: '#1B2A34', 2: '#00852B', 25: '#D67923', 72: '#646464', 71: '#969696' };

/** Scene matrix for a transform in LDU and scene axes. */
function sceneMatrix(t: Transform): THREE.Matrix4 {
  const r = t.r;
  return new THREE.Matrix4().set(r[0], r[1], r[2], t.t[0] * S, r[3], r[4], r[5], t.t[1] * S, r[6], r[7], r[8], t.t[2] * S, 0, 0, 0, 1);
}

/** Where each LEGO part of a placed piece goes, matching the LDraw export. */
function partPlacements(wp: WorldPiece): { model: string; matrix: THREE.Matrix4 }[] {
  const def = wp.variant.def;
  if (def.virtual || !def.partNumber) return [];
  const local = compose(wp.entry, wp.variant.fromForward);
  if (def.subParts)
    return def.subParts.map((sp) => {
      // The sub-part transform is in LDraw axes; conjugate it into scene axes.
      const r = sp.r;
      const t: Transform = { r: [r[0], -r[1], -r[2], -r[3], r[4], r[5], -r[6], r[7], r[8]], t: [sp.t[0], -sp.t[1], -sp.t[2]] };
      return { model: sp.part, matrix: sceneMatrix(compose(local, t)) };
    });
  const origin = partOriginInLocal(def);
  if (!origin) return [];
  return [{ model: def.partNumber, matrix: sceneMatrix(compose(local, origin)) }];
}

const materials = new Map<string, THREE.MeshStandardMaterial>();
function material(hex: string): THREE.MeshStandardMaterial {
  let m = materials.get(hex);
  if (!m) {
    // ABS plastic: fairly glossy, not metallic.
    m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.32, metalness: 0 });
    materials.set(hex, m);
  }
  return m;
}
const edgeMaterial = new THREE.LineBasicMaterial({ color: '#1B2A34', transparent: true, opacity: 0.35 });

function PartModel({
  model,
  matrix,
  main,
  recolour,
}: {
  model: Model;
  matrix: THREE.Matrix4;
  main?: string;
  /** Colours to swap, from the model's own colour to another. */
  recolour?: Record<string, string>;
}) {
  return (
    <group matrixAutoUpdate={false} matrix={matrix}>
      {model.groups.map((g, i) => (
        <mesh
          key={i}
          geometry={g.geometry}
          material={material(g.colour === 'main' ? (main ?? '#8A928D') : (recolour?.[g.colour] ?? g.colour))}
        />
      ))}
      {model.edges && <lineSegments geometry={model.edges} material={edgeMaterial} />}
    </group>
  );
}

/**
 * Drive wheels as in the sets: a few horizontal tyres beside each stretch of wheel track, on the
 * outside of curves (placed by the engine, so the LDraw export matches).
 */
function DriveWheels({ computed, models }: { computed: ComputedLayout; models: Models | null }) {
  const wheels = useMemo(
    () =>
      driveWheels(computed).map((w) => {
        const m = basis(w.fwd, w.up);
        m.setPosition(toV(w.p));
        return m;
      }),
    [computed],
  );
  const model = models?.['drivewheel'];
  return (
    <>
      {wheels.map((m, i) =>
        model ? (
          <PartModel key={i} model={model} matrix={m} />
        ) : (
          <mesh key={i} geometry={tyreGeo} matrixAutoUpdate={false} matrix={m}>
            <meshStandardMaterial color={COLORS.tyre} roughness={0.9} />
          </mesh>
        ),
      )}
    </>
  );
}

/**
 * Accelerators (after Masao Hidaka's design): the frame, gears and motor at the middle of the piece,
 * and a tyre each side that spins while the train runs.
 */
function Accelerators({ computed, models }: { computed: ComputedLayout; models: Models | null }) {
  const playing = useEditor((s) => s.playing);
  const units = useMemo(
    () =>
      accelerators(computed).map((a) => {
        const m = basis(a.fwd, a.up);
        m.setPosition(toV(a.p));
        // Tyre centres: the model's LDraw frame (x, y down, z) is (x, -y, -z) in the scene.
        const tyres = LAUNCH_TYRES.map((t) => m.clone().multiply(new THREE.Matrix4().makeTranslation(t[0] * S, -t[1] * S, -t[2] * S)));
        return { m, tyres };
      }),
    [computed],
  );
  const spin = useRef(0);
  const tyreRefs = useRef<(THREE.Group | null)[]>([]);
  const clock = useFrameClock();
  useFrame((_, dt) => {
    if (!playing) return;
    const step = clock(dt);
    if (step === null) return;
    // Shown much slower than the real tyres turn (over 1,500 rpm), so the eye can follow it.
    spin.current += step * 12;
    tyreRefs.current.forEach((g, k) => g && (g.rotation.y = (k % 2 ? 1 : -1) * spin.current));
  });
  const frame = models?.['accelframe'];
  const tyre = models?.['acceltyre'];
  return (
    <>
      {units.map((u, i) => (
        <group key={i}>
          {frame && <PartModel model={frame} matrix={u.m} />}
          {u.tyres.map((tm, k) => (
            <group key={k} matrixAutoUpdate={false} matrix={tm}>
              <group ref={(el) => void (tyreRefs.current[i * 2 + k] = el)}>
                {tyre ? (
                  <PartModel model={tyre} matrix={IDENTITY4} />
                ) : (
                  <mesh geometry={tyreGeo}>
                    <meshStandardMaterial color={COLORS.tyre} roughness={0.9} />
                  </mesh>
                )}
              </group>
            </group>
          ))}
        </group>
      ))}
    </>
  );
}

/** A low-poly chain link along +Z: two side plates and the pin, about the size of 3711. */
const chainLinkGeo = (() => {
  const parts: THREE.BufferGeometry[] = [];
  for (const x of [-7, 7]) {
    const plate = new THREE.BoxGeometry(2.5 * S, 9 * S, 22 * S);
    plate.translate(x * S, 0, 8 * S);
    parts.push(plate);
  }
  const pin = new THREE.CylinderGeometry(3 * S, 3 * S, 16 * S, 8);
  pin.rotateZ(Math.PI / 2);
  parts.push(pin);
  const merged = mergeGeometries(parts.map((g) => g.toNonIndexed()));
  parts.forEach((g) => g.dispose());
  merged.computeVertexNormals();
  return merged;
})();
const chainMaterial = new THREE.MeshStandardMaterial({ color: '#1B2A34', roughness: 0.5, metalness: 0.2 });

/**
 * The chain lift as in 10261: a loop of Technic chain up the middle of the lift track, round a gear
 * at each end. It moves at lift speed while the train runs.
 */
function ChainLifts({ computed, models }: { computed: ComputedLayout; models: Models | null }) {
  const playing = useEditor((s) => s.playing);
  const liftSpeed = useEditor((s) => s.params.liftSpeed);
  const loops = useMemo(() => chainLoops(computed), [computed]);

  const meshes = useRef<(THREE.InstancedMesh | null)[]>([]);
  const shift = useRef(0);
  const place = (loop: ChainLoop, mesh: THREE.InstancedMesh) => {
    const m = new THREE.Matrix4();
    chainLinks(loop, shift.current, mesh.count).forEach((l, i) => {
      const nrm = normalize(cross(l.dir, l.side));
      m.makeBasis(new THREE.Vector3(...l.side), new THREE.Vector3(...nrm), new THREE.Vector3(...l.dir));
      m.setPosition(toV(l.p));
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  // Links are placed on the first frame after the loops change (the meshes exist by then), and
  // every frame while the train runs.
  const placed = useRef<ChainLoop[] | null>(null);
  const clock = useFrameClock();
  useFrame((_, dt) => {
    if (placed.current !== loops) shift.current = 0;
    else if (!playing) return;
    else {
      const step = clock(dt);
      if (step === null) return;
      shift.current += (step * liftSpeed) / METRES_PER_LDU;
    }
    let all = true;
    loops.forEach((loop, i) => {
      if (meshes.current[i]) place(loop, meshes.current[i]!);
      else all = false;
    });
    if (all) placed.current = loops;
  });

  const gear = models?.['94925'];
  const pulley = models?.['4185'];
  return (
    <>
      {loops.map((loop, i) => (
        <group key={i}>
          <instancedMesh
            ref={(el) => void (meshes.current[i] = el)}
            args={[chainLinkGeo, chainMaterial, Math.max(1, Math.round(loop.length / CHAIN_PITCH))]}
          />
          {loop.gears.map((g, j) => {
            // The gear turns about the track's side axis; its own axis is scene Z.
            const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(...g.fwd), new THREE.Vector3(...g.up), new THREE.Vector3(...g.side));
            m.setPosition(toV(g.centre));
            const at = (k: number) => m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, k * S));
            return (
              <group key={j}>
                {gear && <PartModel model={gear} matrix={m} main="#969696" />}
                {pulley && <PartModel model={pulley} matrix={at(15)} main="#1B2A34" />}
                {pulley && <PartModel model={pulley} matrix={at(-15)} main="#1B2A34" />}
              </group>
            );
          })}
        </group>
      ))}
    </>
  );
}

const BRICK = 24 * S;
const columnCache = new Map<number, THREE.LatheGeometry>();
/** A stack of 2x2 round bricks (3941), drawn as one turned shape with a groove at each seam. */
function columnGeometry(bricks: number): THREE.LatheGeometry {
  let g = columnCache.get(bricks);
  if (!g) {
    const r = 19.6 * S;
    const groove = 18.8 * S;
    const pts: THREE.Vector2[] = [new THREE.Vector2(0, 0)];
    for (let b = 0; b < bricks; b++) {
      const y = b * BRICK;
      pts.push(new THREE.Vector2(groove, y), new THREE.Vector2(r, y + 0.04), new THREE.Vector2(r, y + BRICK - 0.04), new THREE.Vector2(groove, y + BRICK));
    }
    pts.push(new THREE.Vector2(0, bricks * BRICK));
    g = new THREE.LatheGeometry(pts, 28);
    columnCache.set(bricks, g);
  }
  return g;
}

/**
 * Supports as in the sets: where two pieces meet, their end blocks sit on a 2x2 plate on a column of
 * 2x2 round bricks, and a 2x2 tile covers the studs on top.
 */
function Supports({ computed, models, style }: { computed: ComputedLayout; groundY: number; models: Models; style: StyleDef }) {
  const sups = useMemo(() => supportColumns(computed), [computed]);
  const plate = models['3022'];
  const tile = models['3068b'];
  const I: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  return (
    <>
      {sups.map((sp, i) => {
        const j = sp.joint;
        const below = compose(j, { r: I, t: [0, -8, 0] });
        const above = compose(j, { r: I, t: [0, 8, 0] });
        const hex = sp.blocked !== undefined ? COLORS.railClash : style.supportHex;
        return (
          <group key={i}>
            {plate && <PartModel model={plate} matrix={sceneMatrix(below)} main={style.supportHex} />}
            {tile && <PartModel model={tile} matrix={sceneMatrix(above)} main={style.railHex} />}
            {sp.bridge && (
              // The 2x10 plate across the lower track.
              <mesh
                position={[j.t[0] * S, (j.t[1] - 20) * S, j.t[2] * S]}
                rotation={[0, -Math.atan2(sp.bridge.dir[1], sp.bridge.dir[0]), 0]}
                material={material(hex)}
              >
                <boxGeometry args={[200 * S, 8 * S, 40 * S]} />
              </mesh>
            )}
            {sp.columns.map((c, k) => (
              <group key={k}>
                {c.bricks > 0 && (
                  <mesh geometry={columnGeometry(c.bricks)} material={material(hex)} position={[c.x * S, (c.top - c.bricks * 24) * S, c.z * S]} />
                )}
                {c.plates > 0 && (
                  <mesh material={material(hex)} position={[c.x * S, (c.top - c.bricks * 24 - c.plates * 4) * S, c.z * S]}>
                    <cylinderGeometry args={[19.6 * S, 19.6 * S, c.plates * 8 * S, 24]} />
                  </mesh>
                )}
              </group>
            ))}
          </group>
        );
      })}
    </>
  );
}

function buildPieceGeometry(wp: WorldPiece, drawRails = true) {
  const pts = wp.points;
  const n = pts.length;
  const left: THREE.Vector3[] = [];
  const right: THREE.Vector3[] = [];
  const centre: THREE.Vector3[] = [];
  const sleepers: THREE.Matrix4[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(n - 1, i + 1)];
    const fwd = normalize(sub(b, a));
    const up = wp.ups[i];
    const side = normalize(cross(fwd, up));
    const p = pts[i];
    left.push(toV([p[0] + side[0] * 30, p[1] + side[1] * 30, p[2] + side[2] * 30]));
    right.push(toV([p[0] - side[0] * 30, p[1] - side[1] * 30, p[2] - side[2] * 30]));
    // Chain between the rails, just below their tops.
    const ch = drawRails ? -10 : 8;
    centre.push(toV([p[0] + up[0] * ch, p[1] + up[1] * ch, p[2] + up[2] * ch]));
    if (drawRails && i % 3 === 1 && i < n - 1) {
      const m = basis(fwd, up);
      const below = toV([p[0] - up[0] * 6, p[1] - up[1] * 6, p[2] - up[2] * 6]);
      m.setPosition(below);
      sleepers.push(m);
    }

  }
  const segs = Math.max(8, n * 2);
  const tube = (v: THREE.Vector3[], r: number) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(v), segs, r, 8, false);
  const rails = drawRails ? [tube(left, 0.22), tube(right, 0.22)] : [];

  return { rails, sleepers };
}

/** A low platform on the right of the first piece, plus a start line across the rails. */
function Station({ start }: { start: Transform }) {
  const m = useMemo(() => frameMatrix(start), [start]);
  return (
    <group matrixAutoUpdate={false} matrix={m}>
      <mesh position={[4, -0.9, 3.4]}>
        <boxGeometry args={[8, 0.8, 2.2]} />
        <meshStandardMaterial color={COLORS.station} roughness={0.8} />
      </mesh>
      <mesh position={[0, 0.05, 0]}>
        <boxGeometry args={[0.35, 0.12, 3.6]} />
        <meshStandardMaterial color={COLORS.end} />
      </mesh>
    </group>
  );
}

function OpenEnd({ frame }: { frame: Transform }) {
  const m = useMemo(() => {
    const base = frameMatrix(frame, [1.4, 0, 0]);
    // Cone points along +Y by default; turn it to point along the track's forward axis.
    return base.multiply(new THREE.Matrix4().makeRotationZ(-Math.PI / 2));
  }, [frame]);
  return (
    <mesh matrixAutoUpdate={false} matrix={m}>
      <coneGeometry args={[1.1, 2.6, 24]} />
      <meshStandardMaterial color={COLORS.end} />
    </mesh>
  );
}

function StallMarker({ sim }: { sim: SimResult }) {
  const pose = poseAtDistance(sim.samples, sim.stallAt ?? 0);
  return (
    <mesh position={toV(pose.p)}>
      <torusGeometry args={[2.4, 0.25, 12, 40]} />
      <meshBasicMaterial color={COLORS.railClash} />
    </mesh>
  );
}

const CAR_LENGTH_LDU = 56;
const CAR_GAP_LDU = 64;
const CARS = 3;
/** The car chassis sits this far above the joint line of the track it runs on (both sets). */
const CHASSIS_HEIGHT_LDU = 46;

interface Elevator {
  index: number;
  reach: number;
  up: Vec3;
}

interface TrainProps {
  sim: SimResult;
  closed: boolean;
  models: Models | null;
  style: StyleDef;
  elevators: Elevator[];
}

/** Where an elevator sits along the run, in metres: start of the carriage, its far end, the exit at the top. */
interface LiftSpan {
  index: number;
  s0: number;
  sB: number;
  sT: number;
  up: Vec3;
}

function Train({ sim, closed, models, style, elevators }: TrainProps) {
  const real = !!models && style.cars.every((c) => models[c]);
  const spacing = real ? style.carSpacing : CAR_GAP_LDU;
  const lift = real ? CHASSIS_HEIGHT_LDU : 0;
  const playing = useEditor((s) => s.playing);
  const riding = useEditor((s) => s.rideAlong && s.playing);
  const carCount = useEditor((s) => s.params.cars ?? CARS);
  const rideView = useEditor((s) => s.rideView);
  useEffect(() => {
    lookSet.current = false;
    orbitFrom.current = null;
  }, [rideView]);
  const setPlaying = useEditor((s) => s.setPlaying);
  const camera = useThree((s) => s.camera);
  const look = useRef(new THREE.Quaternion());
  const orbitFrom = useRef<THREE.Vector3 | null>(null);
  const getThree = useThree((s) => s.get);
  const lookSet = useRef(false);
  const prevVel = useRef<THREE.Vector3 | null>(null);
  const group = useRef<THREE.Group>(null);
  const cars = useRef<(THREE.Group | null)[]>([]);
  const t = useRef(0);
  const holdUntil = useRef<number | null>(null);
  const total = sim.samples.length ? sim.samples[sim.samples.length - 1].s : 0;
  const spans = useMemo<LiftSpan[]>(
    () =>
      elevators.flatMap((e) => {
        const own = sim.samples.filter((smp) => smp.piece === e.index);
        if (!own.length) return [];
        const s0 = own[0].s;
        return [{ index: e.index, s0, sB: s0 + e.reach * METRES_PER_LDU, sT: own[own.length - 1].s, up: e.up }];
      }),
    [elevators, sim],
  );
  useEffect(() => () => carriageLift.clear(), []);

  useEffect(() => {
    t.current = 0;
    holdUntil.current = null;
    prevVel.current = null;
    lookSet.current = false;
    orbitFrom.current = null;
    rideStats.active = false;
  }, [sim, playing]);

  const clock = useFrameClock();
  reportLap(sim.completed ? sim.time : 0);
  useFrame((_, dt) => {
    if (!group.current) return;
    group.current.visible = playing && sim.samples.length > 1;
    if (!playing || sim.samples.length < 2) {
      carriageLift.clear();
      return;
    }
    const step = clock(dt);
    if (step === null) return;
    t.current += step;
    // A closed circuit that gets round just keeps going: the next lap starts where this one ends,
    // with no pause at the station.
    if (sim.completed && closed && sim.time > 0 && t.current >= sim.time) t.current -= sim.time;
    let lead = distanceAtTime(sim, t.current);
    const finished = sim.completed ? t.current >= sim.time : lead >= (sim.stallAt ?? total) - 1e-4;
    if (finished) {
      if (holdUntil.current === null) holdUntil.current = t.current + 1;
      if (t.current >= holdUntil.current) {
        if (sim.completed && closed) {
          t.current = 0;
          holdUntil.current = null;
          lead = 0;
        } else {
          setPlaying(false);
          return;
        }
      }
    }
    cars.current.length = carCount;
    const offsets = cars.current.map((_, k) => (k * spacing + (real ? spacing / 2 : CAR_LENGTH_LDU / 2)) * METRES_PER_LDU);
    // Lift carriages: the train rolls on and stops at the far end, the carriage carries it up, then
    // the train rolls off at the top. Between those, cars ride on the carriage, not along the path.
    for (const sp of spans) {
      const H = sp.sT - sp.sB;
      const last = lead - offsets[offsets.length - 1];
      let h = 0;
      if (lead > sp.sB && lead <= sp.sT) h = lead - sp.sB;
      else if (lead > sp.sT && last - H < sp.sB) h = H;
      else if (lead > sp.sT) h = Math.max(0, H - (last - H - sp.sB) * 4); // back down once the train is off
      carriageLift.set(sp.index, h / METRES_PER_LDU);
    }
    cars.current.forEach((car, k) => {
      if (!car) return;
      let s = lead - offsets[k];
      if (s < 0) s = closed ? s + total : 0;
      let raise = 0;
      let raiseUp: Vec3 = [0, 1, 0];
      for (const sp of spans) {
        const H = sp.sT - sp.sB;
        if (lead > sp.sB && lead <= sp.sT && s > sp.s0 - offsets[k]) {
          // Rising: the car stays where it stopped on the carriage.
          s = sp.sB - offsets[k];
          raise = lead - sp.sB;
          raiseUp = sp.up;
        } else if (lead > sp.sT && s < sp.sT && s - H >= sp.s0 - 1e-6) {
          // Rolling off at the top: still on the raised carriage.
          s -= H;
          raise = H;
          raiseUp = sp.up;
        }
      }
      const pose = poseAtDistance(sim.samples, s);
      const r = raise / METRES_PER_LDU;
      const p: Vec3 = [pose.p[0] + raiseUp[0] * r, pose.p[1] + raiseUp[1] * r, pose.p[2] + raiseUp[2] * r];
      const m = basis(pose.fwd, pose.up);
      m.setPosition(toV([p[0] + pose.up[0] * lift, p[1] + pose.up[1] * lift, p[2] + pose.up[2] * lift]));
      car.matrix.copy(m);
      car.matrixWorldNeedsUpdate = true;
      drawn[k] = { p, fwd: pose.fwd, up: pose.up, s, raised: raise > 0 };
    });
    drawn.length = cars.current.length;
    const front = drawn[0];
    if (front) frontCar(front.p, front.fwd, front.up, front.s, front.raised, step);
  });

  /** Where each car was drawn this frame (on a lift carriage that's off the path), front first. */
  const drawn: { p: Vec3; fwd: Vec3; up: Vec3; s: number; raised: boolean }[] = useMemo(() => [], []);

  // Rider's view from the front car, and the speed and forces a rider would feel.
  const frontCar = (p: Vec3, fwd: Vec3, up: Vec3, s: number, onCarriage: boolean, dt: number) => {
    const v = onCarriage ? 0 : speedAtDistance(sim, s);
    const forces = onCarriage ? { vertical: 1, lateral: 0 } : forcesAtDistance(sim, s);
    const k = Math.min(1, dt * 8);
    rideStats.speed = v;
    rideStats.gVertical += (forces.vertical - rideStats.gVertical) * k;
    rideStats.gLateral += (forces.lateral - rideStats.gLateral) * k;
    rideStats.height = (p[1] - (sim.samples[0]?.p[1] ?? 0)) * METRES_PER_LDU;
    rideStats.active = true;
    if (!riding) return;
    const upV = new THREE.Vector3(...up).normalize();
    let eye: THREE.Vector3;
    let target: THREE.Vector3;
    let camUp: THREE.Vector3;
    // The cameras go by where the cars are drawn, not the path: on a lift carriage the train sits
    // on the carriage while the path runs straight up the tower.
    const tailCar = drawn[drawn.length - 1] ?? drawn[0];
    const middle: Vec3 = [0, 1, 2].map((c) => drawn.reduce((a, d) => a + d.p[c], 0) / Math.max(1, drawn.length)) as Vec3;
    if (rideView === 'orbit') {
      // Third person: the view keeps its angle and distance to the middle of the train (drag to
      // change them), and slides along with it.
      const centre = toV([middle[0], middle[1] + 40, middle[2]]);
      const controls = getThree().controls as unknown as { target: THREE.Vector3; update: () => void } | null;
      if (!orbitFrom.current) {
        const tp = tailCar.p;
        const tf = tailCar.fwd;
        camera.position.copy(toV([tp[0] - tf[0] * 700 + tf[2] * 500, tp[1] + 450, tp[2] - tf[2] * 700 - tf[0] * 500]));
        camera.lookAt(centre);
      } else camera.position.add(centre.clone().sub(orbitFrom.current));
      orbitFrom.current = centre;
      if (controls) {
        controls.target.copy(centre);
        controls.update();
      }
      return;
    }
    if (rideView === 'facing') {
      // Head-on: a camera held out in front of the front car, a little above it, looking back at
      // the rider and the train behind, like an on-ride photo. It's fixed to the car, so it tips
      // with it over hills and round loops.
      const f = new THREE.Vector3(...fwd).normalize();
      const base = toV(p);
      eye = base.clone().add(f.clone().multiplyScalar(240 * S)).add(upV.clone().multiplyScalar((lift + 100) * S));
      target = base.clone().add(f.clone().multiplyScalar(-60 * S)).add(upV.clone().multiplyScalar((lift + 40) * S));
      camUp = upV;
    } else if (rideView === 'chase') {
      // Behind and above the last car, looking at the middle of the train.
      const tp = tailCar.p;
      const tf = tailCar.fwd;
      const back = 260;
      eye = toV([tp[0] - tf[0] * back, tp[1] + 200, tp[2] - tf[2] * back]);
      target = toV(middle);
      camUp = new THREE.Vector3(0, 1, 0);
    } else {
      // In the front seat, looking at the track a little way ahead, so the view follows the line
      // of the track rather than jolting at every joint. Riding up on a lift carriage, look ahead
      // along the carriage instead (the path ahead runs up the tower).
      eye = toV([p[0] + up[0] * (lift + 50), p[1] + up[1] * (lift + 50), p[2] + up[2] * (lift + 50)]);
      if (onCarriage) target = eye.clone().add(new THREE.Vector3(...fwd).multiplyScalar(120 * S)).add(new THREE.Vector3(...up).multiplyScalar(-30 * S));
      else {
        const ahead = poseAtDistance(sim.samples, s + 0.12);
        target = toV([ahead.p[0] + ahead.up[0] * (lift + 10), ahead.p[1] + ahead.up[1] * (lift + 10), ahead.p[2] + ahead.up[2] * (lift + 10)]);
      }
      if (target.distanceToSquared(eye) < 1e-6) target = eye.clone().add(new THREE.Vector3(...fwd));
      camUp = upV;
    }
    // Ease position and direction: smooth, but close enough to stay with the train.
    const first = !lookSet.current;
    camera.position.lerp(eye, first ? 1 : rideView === 'chase' ? Math.min(1, dt * 4) : 1);
    const m = new THREE.Matrix4().lookAt(camera.position, target, camUp);
    const q = new THREE.Quaternion().setFromRotationMatrix(m);
    look.current.slerp(q, first ? 1 : Math.min(1, dt * 10));
    lookSet.current = true;
    camera.quaternion.copy(look.current);
  };

  return (
    <group ref={group} visible={false}>
      {Array.from({ length: carCount }, (_, k) => (
        <group key={k} ref={(el) => void (cars.current[k] = el)} matrixAutoUpdate={false}>
          {real ? (
            <PartModel model={models![style.cars[k]]} matrix={IDENTITY4} />
          ) : (
            <SimpleCar />
          )}
          {/* A rider in the front seat (you are them in the front-seat view). */}
          {real && k === 0 && models!['rider'] && !(riding && rideView === 'front') && (
            <group matrixAutoUpdate={false} matrix={RIDER_OFFSET[style.cars[0]] ?? IDENTITY4}>
              <PartModel model={models!['rider']} matrix={IDENTITY4} recolour={RIDER_SHIRT} />
              <RiderLogo />
            </group>
          )}
        </group>
      ))}
    </group>
  );
}

const IDENTITY4 = new THREE.Matrix4();

/** The rider's top (bright pink in the set) in the ThemePark Atlas off-white, sleeves and all. */
const RIDER_SHIRT: Record<string, string> = { '#E4ADC8': '#F5F4EE' };

/** The ThemePark Atlas logo, printed on the front of the rider's torso like a T-shirt logo. */
const riderLogo = (() => {
  const texture = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}atlas-logo.svg`);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const material = new THREE.MeshStandardMaterial({
    map: texture,
    transparent: true,
    roughness: 0.6,
    // Drawn just in front of the torso; the offset keeps it from flickering against it.
    polygonOffset: true,
    polygonOffsetFactor: -2,
    depthWrite: false,
  });
  // 12 LDU across, facing forward (+x in the car's frame).
  const geometry = new THREE.PlaneGeometry(12 * S, 12 * S);
  geometry.rotateY(Math.PI / 2);
  return { material, geometry };
})();

/** In the rider model's frame (scene units): the torso's front face is at x = -8 LDU; the logo sits
 * mid-chest, clear of the neck. */
function RiderLogo() {
  return <mesh geometry={riderLogo.geometry} material={riderLogo.material} position={[-7.7 * S, 37.5 * S, 0]} />;
}
/** The rider model sits in a 10303 car; nudges for the other cars' seats (scene units). */
const RIDER_OFFSET: Record<string, THREE.Matrix4> = {};

/** Top of the colour scale: the fastest speed, or the heaviest force (at least 2 g). */
function colourScale(sim: SimResult, mode: 'speed' | 'g'): number {
  if (mode === 'speed') return sim.maxSpeed;
  // A high percentile rather than the very top: a joint can spike one point.
  const gs = sim.samples.map((smp) => forcesAtDistance(sim, smp.s).vertical).sort((a, b) => a - b);
  const top = gs[Math.floor(gs.length * 0.98)] ?? 2;
  return Math.max(2, Math.ceil(top * 2) / 2);
}

/** A band just above the track, coloured point by point by speed or by the force on riders. */
function ColourBand({ sim, mode }: { sim: SimResult; mode: 'speed' | 'g' }) {
  const geometries = useMemo(() => {
    const smp = sim.samples;
    if (smp.length < 2) return [];
    const max = colourScale(sim, mode);
    // The train never reaches track after a stall: leave that grey.
    const end = sim.stallAt ?? Infinity;
    const values = smp.map((x, i) =>
      x.s > end ? -1 : mode === 'speed' ? sim.speeds[i] : Math.max(0, forcesAtDistance(sim, x.s).vertical),
    );
    // One band per stretch of track, skipping lift carriages (the train rides up on them, off the track).
    const runs: number[][] = [];
    let run: number[] = [];
    smp.forEach((x, i) => {
      if (x.elevator) {
        if (run.length > 1) runs.push(run);
        run = [];
      } else run.push(i);
    });
    if (run.length > 1) runs.push(run);
    const radial = 6;
    return runs.map((idx) => {
      const pts = idx.map((i) => {
        const x = smp[i];
        return toV([x.p[0] + x.up[0] * 26, x.p[1] + x.up[1] * 26, x.p[2] + x.up[2] * 26]);
      });
      const segs = (pts.length - 1) * 2;
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), segs, 0.45, radial, false);
      const colors: number[] = [];
      const c = new THREE.Color();
      for (let ring = 0; ring <= segs; ring++) {
        const v = values[idx[Math.min(idx.length - 1, Math.round(ring / 2))]];
        c.set(v < 0 ? '#9AA3AD' : speedColour(v, max));
        for (let k = 0; k <= radial; k++) colors.push(c.r, c.g, c.b);
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      return g;
    });
  }, [sim, mode]);
  useEffect(() => () => geometries.forEach((g) => g.dispose()), [geometries]);
  return (
    <>
      {geometries.map((g, i) => (
        <mesh key={i} geometry={g}>
          <meshBasicMaterial vertexColors toneMapped={false} />
        </mesh>
      ))}
    </>
  );
}

function SimpleCar() {
  return (
    <>
          <mesh position={[0, 1.3, 0]}>
            <boxGeometry args={[2.6, 1.6, 3.8]} />
            <meshStandardMaterial color={COLORS.car} roughness={0.4} />
          </mesh>
          <mesh position={[0, 2.25, 0]}>
            <boxGeometry args={[1.8, 0.3, 3.9]} />
            <meshStandardMaterial color={COLORS.carTrim} roughness={0.5} />
          </mesh>
    </>
  );
}

