import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  BIKE_STYLES,
  type BikeStyleId,
  type VehicleKind,
} from '../types';
import { DigitalDisplayManager, type AnimatedDisplayEntry } from './digitalDisplays';
import { MAIN_SCREEN_VIDEO_PLAYLIST } from './lobbyConfig';
import {
  createDeformablePart,
  createVehicleCrashState,
  type DeformableMeshPart,
  type VehicleCrashState,
} from './vehicleCrashPhysics';
import type { VehicleDoorStyle, VehicleGlassPane, VehicleSpec } from './vehicles';

export const VEHICLE_GLB_KINDS: readonly VehicleKind[] = [
  'digital_bike',
  'electric_scooter',
  'revuelto_red',
  'cyber_pickup',
  'stealth_hyper',
  'rolls_copper_gt',
  'cyber_gold',
  'vision_silver',
  'terzo_silver',
  'gullwing_coupe',
  'range_black_suv',
  'thar_black_4x4',
  'challenger_scissor',
  'lambo_blue_hyper',
  'mansion_hyper_scissor',
  'mansion_escalade_gull',
  'mansion_hummer_gold',
  'mansion_escalade_dragon',
  'mansion_range_marble',
  'mansion_ev_gt',
  'apex_heli',
  'future_sports_car',
  'future_super_car',
  'future_suv',
  'future_bike',
  'future_heli',
  'future_flying_car',
  'future_drone',
  'future_tank',
  'koutone_hover',
] as const;

export interface BuiltVehicleAssembly {
  group: THREE.Group;
  wheels: THREE.Mesh[];
  frontWheelSteerPivots: THREE.Group[];
  wheelRadii: number[];
  wheelSides: number[];
  glassPanes: VehicleGlassPane[];
  mainRotor: THREE.Object3D | null;
  tailRotor: THREE.Object3D | null;
  auxRotors: THREE.Object3D[];
  hoverThrusters: THREE.Mesh[];
  turretGroup: THREE.Object3D | null;
  turretMuzzle: THREE.Object3D | null;
  turretFlash: THREE.Mesh | null;
  leanGroup: THREE.Group | null;
  steerPivot: THREE.Group | null;
  doorPivotL: THREE.Group | null;
  doorPivotR: THREE.Group | null;
  doorStyle: VehicleDoorStyle;
  driverSeatOffset: THREE.Vector3;
  dashEntry: AnimatedDisplayEntry | null;
  secondLcdEntry: AnimatedDisplayEntry | null;
  secondLcdMesh: THREE.Mesh | null;
  dashStartButtonMesh: THREE.Mesh | null;
  startBtnMat: THREE.MeshStandardMaterial | null;
  windowPanesFL: THREE.Mesh[];
  windowPanesFR: THREE.Mesh[];
  windowPanesRL: THREE.Mesh[];
  windowPanesRR: THREE.Mesh[];
  nightGlowBeams: THREE.Mesh[];
  nightLightMats: THREE.MeshBasicMaterial[];
  headlightMeshes: THREE.Mesh[];
  taillightMeshes: THREE.Mesh[];
  exhaustFlameMeshes: THREE.Mesh[];
  exhaustFlameMat: THREE.MeshBasicMaterial | null;
  hitMeshes: THREE.Mesh[];
  crashState: VehicleCrashState;
  partCount: number;
}

const cachedVehiclePrototypes = new Map<VehicleKind, THREE.Group>();
let preloadPromise: Promise<void> | null = null;

function markPrototypeResourcesShared(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      if (obj.geometry) {
        obj.geometry.userData.isSharedGlbResource = true;
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m) continue;
        m.userData.isSharedGlbResource = true;
        if (m instanceof THREE.MeshStandardMaterial) {
          m.envMapIntensity = Math.min(m.envMapIntensity ?? 1, 0.85);
          if (m.transparent && m.opacity < 0.95) {
            m.depthWrite = false;
            m.side = THREE.DoubleSide;
          }
        }
      }
      obj.updateMatrixWorld(false);
    }
  });
}

export function getCachedVehicleGlb(kind: VehicleKind): THREE.Group | null {
  return cachedVehiclePrototypes.get(kind) ?? null;
}

export function hasAllVehicleGlbsLoaded(): boolean {
  return cachedVehiclePrototypes.size >= VEHICLE_GLB_KINDS.length;
}

export async function preloadAllVehicleGlbs(
  onProgress?: (loaded: number, total: number, kind: VehicleKind) => void,
): Promise<void> {
  if (typeof window === 'undefined') return;
  if (hasAllVehicleGlbsLoaded()) return;
  if (preloadPromise) return preloadPromise;

  preloadPromise = (async () => {
    const loader = new GLTFLoader();
    const total = VEHICLE_GLB_KINDS.length;
    let loaded = 0;
    const BATCH_SIZE = 5;

    for (let i = 0; i < total; i += BATCH_SIZE) {
      const batch = VEHICLE_GLB_KINDS.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map(async (kind) => {
          if (cachedVehiclePrototypes.has(kind)) {
            loaded++;
            onProgress?.(loaded, total, kind);
            return;
          }
          const url = `./assets/vehicles/${kind}_realistic.glb`;
          try {
            const gltf = await loader.loadAsync(url);
            markPrototypeResourcesShared(gltf.scene);
            cachedVehiclePrototypes.set(kind, gltf.scene);
          } catch (err) {
            console.warn(`[VehicleGlbLoader] Failed to load ${url}:`, err);
          } finally {
            loaded++;
            onProgress?.(loaded, total, kind);
          }
        }),
      );
    }
  })();

  try {
    await preloadPromise;
  } finally {
    preloadPromise = null;
  }
}

function parseIndexedSuffix(name: string, prefix: string): number {
  const rest = name.slice(prefix.length);
  const parsed = Number.parseInt(rest, 10);
  return Number.isFinite(parsed) ? parsed : 999;
}

function attachNightBeams(
  parent: THREE.Group,
  frontZ: number,
  lightY: number,
  spreadX: number,
): THREE.Mesh[] {
  const beams: THREE.Mesh[] = [];
  const beamGeo = new THREE.ConeGeometry(0.95, 7.5, 10, 1, true);
  beamGeo.rotateX(Math.PI * 0.5);
  beamGeo.translate(0, 0, -3.75);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  [-spreadX, spreadX].forEach((bx) => {
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(bx, lightY, frontZ);
    beam.rotation.x = 0.08;
    beam.visible = false;
    parent.add(beam);
    beams.push(beam);
  });
  return beams;
}

function attachCockpitDisplays(
  id: string,
  kind: VehicleKind,
  spec: VehicleSpec,
  displays: DigitalDisplayManager | null | undefined,
  parent: THREE.Object3D,
): {
  dashEntry: AnimatedDisplayEntry | null;
  secondLcdEntry: AnimatedDisplayEntry | null;
  secondLcdMesh: THREE.Mesh | null;
  dashStartButtonMesh: THREE.Mesh | null;
  startBtnMat: THREE.MeshStandardMaterial | null;
} {
  let dashEntry: AnimatedDisplayEntry | null = null;
  let secondLcdEntry: AnimatedDisplayEntry | null = null;
  let secondLcdMesh: THREE.Mesh | null = null;
  let dashStartButtonMesh: THREE.Mesh | null = null;
  let startBtnMat: THREE.MeshStandardMaterial | null = null;

  const isTwoWheeler =
    kind === 'digital_bike' || kind === 'electric_scooter' || kind === 'future_bike';
  const isTank = kind === 'future_tank';

  if (displays && !isTank) {
    const mode = isTwoWheeler ? 'bike_dash' : 'car_cockpit';
    const { material: dashMat, entry } = displays.createDisplayMaterial(mode, { intervalSec: 0.08 });
    dashEntry = entry;
    dashEntry.vehicleId = id;
    dashEntry.title = spec.name;
    dashEntry.hpValue = spec.maxHp;
    dashEntry.maxHpValue = spec.maxHp;

    const dashScreen = new THREE.Mesh(
      isTwoWheeler ? new THREE.PlaneGeometry(0.18, 0.09) : new THREE.PlaneGeometry(0.36, 0.12),
      dashMat,
    );
    if (isTwoWheeler) {
      dashScreen.position.set(0, kind === 'electric_scooter' ? 0.96 : 0.98, -0.45);
      dashScreen.rotation.x = -0.68;
    } else {
      const seatY = spec.driverSeatOffset[1];
      dashScreen.position.set(spec.driverSeatOffset[0], seatY - 0.14, spec.driverSeatOffset[2] - 0.56);
      dashScreen.rotation.x = -0.18;
    }
    parent.add(dashScreen);
  }

  if (spec.isMansionExclusive) {
    startBtnMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.1,
      roughness: 0.25,
      metalness: 0.35,
    });
    const btnGeo = new THREE.CylinderGeometry(0.026, 0.028, 0.018, 12);
    btnGeo.rotateX(Math.PI * 0.5);
    dashStartButtonMesh = new THREE.Mesh(btnGeo, startBtnMat);
    dashStartButtonMesh.position.set(
      spec.driverSeatOffset[0] + 0.22,
      spec.driverSeatOffset[1] - 0.2,
      spec.driverSeatOffset[2] - 0.52,
    );
    dashStartButtonMesh.userData.vehicleId = id;
    dashStartButtonMesh.userData.vehiclePart = 'start_button';
    parent.add(dashStartButtonMesh);

    if (displays) {
      const vidDisplay = displays.createVideoDisplayMaterial(MAIN_SCREEN_VIDEO_PLAYLIST, 'car_second_lcd');
      secondLcdEntry = vidDisplay.entry;
      secondLcdEntry.vehicleId = id;
      secondLcdEntry.audioMode = 'vehicle_lcd';
      secondLcdEntry.audioRangeMeters = 14;
      secondLcdEntry.maxAudioVolume = 0.24;

      const lcdBezel = new THREE.Mesh(
        new THREE.BoxGeometry(0.56, 0.29, 0.022),
        new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35, metalness: 0.72 }),
      );
      lcdBezel.position.set(0.05, Math.max(1.48, spec.driverSeatOffset[1] + 0.06), -0.35);
      lcdBezel.rotation.set(-0.08, -0.14, 0);

      secondLcdMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.26), vidDisplay.material);
      secondLcdMesh.position.set(0.05, Math.max(1.48, spec.driverSeatOffset[1] + 0.06), -0.335);
      secondLcdMesh.rotation.set(-0.08, -0.14, 0);
      parent.add(lcdBezel, secondLcdMesh);
    }
  }

  return { dashEntry, secondLcdEntry, secondLcdMesh, dashStartButtonMesh, startBtnMat };
}

function attachTurretEffects(id: string, turretGroup: THREE.Object3D): {
  turretMuzzle: THREE.Object3D;
  turretFlash: THREE.Mesh;
} {
  const turretMuzzle = new THREE.Object3D();
  turretMuzzle.position.set(0, 0.34, -4.32);

  const turretFlash = new THREE.Mesh(
    new THREE.ConeGeometry(0.28, 0.85, 8),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, toneMapped: false }),
  );
  turretFlash.rotation.x = -Math.PI * 0.5;
  turretFlash.position.set(0, 0.34, -4.65);
  turretFlash.visible = false;
  turretFlash.userData.vehicleId = id;

  turretGroup.add(turretMuzzle, turretFlash);
  return { turretMuzzle, turretFlash };
}

function buildFromCachedGlb(
  id: string,
  kind: VehicleKind,
  spec: VehicleSpec,
  proto: THREE.Group,
  isSoftwareGl: boolean,
  displays: DigitalDisplayManager | null | undefined,
  bikeStyle: BikeStyleId,
): BuiltVehicleAssembly {
  const group = new THREE.Group();
  const root = proto.clone(true);
  group.add(root);

  const wheelCandidates: Array<{ idx: number; obj: THREE.Mesh }> = [];
  const frontWheelCandidates: Array<{ idx: number; obj: THREE.Group }> = [];
  const auxRotorCandidates: Array<{ idx: number; obj: THREE.Object3D }> = [];
  const thrusterCandidates: Array<{ idx: number; obj: THREE.Mesh }> = [];
  const glassPanes: VehicleGlassPane[] = [];
  const windowPanesFL: THREE.Mesh[] = [];
  const windowPanesFR: THREE.Mesh[] = [];
  const windowPanesRL: THREE.Mesh[] = [];
  const windowPanesRR: THREE.Mesh[] = [];
  const headlightMeshes: THREE.Mesh[] = [];
  const taillightMeshes: THREE.Mesh[] = [];
  const hitMeshes: THREE.Mesh[] = [];
  const deformCandidates: THREE.Mesh[] = [];

  let doorPivotL: THREE.Group | null = null;
  let doorPivotR: THREE.Group | null = null;
  let leanGroup: THREE.Group | null = null;
  let steerPivot: THREE.Group | null = null;
  let mainRotor: THREE.Object3D | null = null;
  let tailRotor: THREE.Object3D | null = null;
  let turretGroup: THREE.Object3D | null = null;
  let partCount = 0;

  const isTwoWheeler =
    kind === 'digital_bike' || kind === 'electric_scooter' || kind === 'future_bike';
  const bikePal =
    kind === 'digital_bike'
      ? BIKE_STYLES.find((b) => b.id === bikeStyle) ?? BIKE_STYLES[0]
      : null;

  const collectUnderDoor = (pivot: THREE.Object3D | null, out: THREE.Mesh[]) => {
    if (!pivot) return;
    pivot.traverse((ch) => {
      if (ch instanceof THREE.Mesh && ch.name.startsWith('glass_pane_')) {
        const box = new THREE.Box3().setFromObject(ch);
        ch.userData.baseGlassY = ch.position.y;
        ch.userData.baseGlassH = Math.max(0.24, box.max.y - box.min.y);
        out.push(ch);
      }
    });
  };

  root.updateMatrixWorld(true);

  root.traverse((obj) => {
    const nm = obj.name || '';
    if (nm.startsWith('steer_pivot_') && obj instanceof THREE.Group) {
      frontWheelCandidates.push({ idx: parseIndexedSuffix(nm, 'steer_pivot_'), obj });
    } else if (nm.startsWith('wheel_')) {
      wheelCandidates.push({ idx: parseIndexedSuffix(nm, 'wheel_'), obj: obj as THREE.Mesh });
    } else if (nm === 'door_left_pivot' && obj instanceof THREE.Group) {
      doorPivotL = obj;
    } else if (nm === 'door_right_pivot' && obj instanceof THREE.Group) {
      doorPivotR = obj;
    } else if (nm === 'bike_lean_group' && obj instanceof THREE.Group) {
      leanGroup = obj;
    } else if (nm === 'bike_steer_pivot' && obj instanceof THREE.Group) {
      steerPivot = obj;
    } else if (nm === 'main_rotor') {
      mainRotor = obj;
    } else if (nm === 'tail_rotor') {
      tailRotor = obj;
    } else if (nm.startsWith('aux_rotor_')) {
      auxRotorCandidates.push({ idx: parseIndexedSuffix(nm, 'aux_rotor_'), obj });
    } else if (nm.startsWith('hover_thruster_') && obj instanceof THREE.Mesh) {
      thrusterCandidates.push({ idx: parseIndexedSuffix(nm, 'hover_thruster_'), obj });
    } else if (nm === 'turret') {
      turretGroup = obj;
    }

    if (obj instanceof THREE.Mesh) {
      partCount++;
      obj.castShadow = !isSoftwareGl;
      obj.receiveShadow = true;
      obj.userData.vehicleId = id;

      if (nm.startsWith('headlight_')) {
        obj.userData.vehiclePart = 'headlight';
        obj.userData.origMaterial = obj.material;
        obj.userData.lightBroken = false;
        headlightMeshes.push(obj);
        hitMeshes.push(obj);
      } else if (nm.startsWith('taillight_')) {
        if (isTwoWheeler && kind !== 'electric_scooter' && obj.position.z > 0.95) {
          obj.position.z = 0.805;
        }
        obj.userData.vehiclePart = 'taillight';
        obj.userData.origMaterial = obj.material;
        obj.userData.lightBroken = false;
        taillightMeshes.push(obj);
        hitMeshes.push(obj);
      } else if (nm.startsWith('glass_pane_')) {
        const idx = glassPanes.length;
        obj.userData.vehiclePart = 'glass';
        obj.userData.glassIdx = idx;
        const baseMat = obj.material as THREE.Material;
        const baseOpacity =
          baseMat instanceof THREE.MeshStandardMaterial ? baseMat.opacity : 0.35;
        const baseColor =
          baseMat instanceof THREE.MeshStandardMaterial ? baseMat.color.getHex() : 0x7dd3fc;
        glassPanes.push({
          mesh: obj,
          state: 'intact',
          baseOpacity,
          baseColor,
          baseMaterial: baseMat,
        });
        hitMeshes.push(obj);
      } else {
        hitMeshes.push(obj);
        if (
          !spec.isHelicopter &&
          !isTwoWheeler &&
          kind !== 'future_tank' &&
          deformCandidates.length < 6 &&
          nm.startsWith('chassis_part_')
        ) {
          deformCandidates.push(obj);
        }
      }

      // Optional non-destructive neon trim accent for non-default digital bike styles
      if (bikePal && bikeStyle !== 'volt_green' && !nm.startsWith('glass_') && !nm.startsWith('headlight_') && !nm.startsWith('taillight_')) {
        const m = obj.material;
        if (m instanceof THREE.MeshBasicMaterial && m.color.getHex() === 0x1aff66) {
          const tinted = m.clone();
          tinted.color.setHex(bikePal.neonHex);
          tinted.userData.isSharedGlbResource = false;
          obj.material = tinted;
        } else if (
          m instanceof THREE.MeshStandardMaterial &&
          m.color.g > 0.82 &&
          m.color.r < 0.22 &&
          m.color.b < 0.38
        ) {
          const tinted = m.clone();
          tinted.color.setHex(bikePal.neonHex);
          tinted.userData.isSharedGlbResource = false;
          obj.material = tinted;
        }
      }
    }
  });

  if (doorPivotL) collectUnderDoor(doorPivotL, windowPanesFL);
  if (doorPivotR) collectUnderDoor(doorPivotR, windowPanesFR);

  frontWheelCandidates.sort((a, b) => a.idx - b.idx);
  wheelCandidates.sort((a, b) => a.idx - b.idx);
  auxRotorCandidates.sort((a, b) => a.idx - b.idx);
  thrusterCandidates.sort((a, b) => a.idx - b.idx);

  const frontWheelSteerPivots = frontWheelCandidates.map((c) => c.obj);
  const wheels = wheelCandidates.map((c) => c.obj);
  const auxRotors = auxRotorCandidates.map((c) => c.obj);
  const hoverThrusters = thrusterCandidates.map((c) => c.obj);

  if (!mainRotor && auxRotors.length > 0) {
    mainRotor = auxRotors[0];
  }

  // digital_bike_realistic.glb & future_bike_realistic.glb only export 4cm axle caps inside wheel_0/wheel_1;
  // attach realistic sportbike tires, alloy rims, brake rotors & neon rim halos and ground to Y=0.
  if (isTwoWheeler && wheels.length > 0) {
    const _wBox = new THREE.Box3();
    const _wSize = new THREE.Vector3();
    let attachedBikeTires = false;
    const neonHex = bikePal ? bikePal.neonHex : kind === 'future_bike' ? 0x0ea5e9 : 0x1aff66;

    wheels.forEach((w, wheelIdx) => {
      _wBox.setFromObject(w);
      _wBox.getSize(_wSize);
      const maxDim = Math.max(_wSize.x, _wSize.y, _wSize.z);
      if (maxDim < 0.16) {
        attachedBikeTires = true;
        const isRear = wheelIdx === 1;
        const tireRadius = isRear ? 0.39 : 0.37;
        const tireWidth = isRear ? 0.17 : 0.135;

        const tireGeo = new THREE.CylinderGeometry(tireRadius, tireRadius, tireWidth, 24);
        tireGeo.rotateZ(Math.PI * 0.5);
        tireGeo.userData.isSharedGlbResource = false;
        const tireMat = new THREE.MeshStandardMaterial({
          color: 0x111827,
          roughness: 0.78,
          metalness: 0.1,
        });
        tireMat.userData.isSharedGlbResource = false;
        const tireMesh = new THREE.Mesh(tireGeo, tireMat);
        tireMesh.castShadow = !isSoftwareGl;
        tireMesh.receiveShadow = true;

        const rimGeo = new THREE.CylinderGeometry(tireRadius * 0.68, tireRadius * 0.68, tireWidth + 0.008, 18);
        rimGeo.rotateZ(Math.PI * 0.5);
        rimGeo.userData.isSharedGlbResource = false;
        const rimMat = new THREE.MeshStandardMaterial({
          color: 0x334155,
          roughness: 0.34,
          metalness: 0.78,
        });
        rimMat.userData.isSharedGlbResource = false;
        const rimMesh = new THREE.Mesh(rimGeo, rimMat);

        const rotorGeo = new THREE.CylinderGeometry(tireRadius * 0.52, tireRadius * 0.52, tireWidth + 0.018, 16);
        rotorGeo.rotateZ(Math.PI * 0.5);
        rotorGeo.userData.isSharedGlbResource = false;
        const rotorMat = new THREE.MeshStandardMaterial({
          color: 0x94a3b8,
          roughness: 0.24,
          metalness: 0.88,
        });
        rotorMat.userData.isSharedGlbResource = false;
        const rotorMesh = new THREE.Mesh(rotorGeo, rotorMat);

        const haloGeo = new THREE.TorusGeometry(tireRadius * 0.69, 0.014, 8, 28);
        haloGeo.rotateY(Math.PI * 0.5);
        haloGeo.userData.isSharedGlbResource = false;
        const haloMat = new THREE.MeshBasicMaterial({
          color: neonHex,
          toneMapped: false,
        });
        haloMat.userData.isSharedGlbResource = false;
        const haloL = new THREE.Mesh(haloGeo, haloMat);
        haloL.position.x = -tireWidth * 0.505;
        const haloR = new THREE.Mesh(haloGeo, haloMat);
        haloR.position.x = tireWidth * 0.505;

        w.add(tireMesh, rimMesh, rotorMesh, haloL, haloR);
      }
    });

    if (attachedBikeTires) {
      root.updateMatrixWorld(true);
      const _rootBox = new THREE.Box3().setFromObject(root);
      if (Number.isFinite(_rootBox.min.y) && Math.abs(_rootBox.min.y) > 0.002) {
        root.position.y -= _rootBox.min.y;
        root.updateMatrixWorld(true);
      }
    }
  }

  const wheelRadii: number[] = [];
  const wheelSides: number[] = [];
  const _wPos = new THREE.Vector3();
  wheels.forEach((w, wheelIdx) => {
    w.getWorldPosition(_wPos);
    wheelRadii.push(spec.wheelRadius);
    wheelSides.push(isTwoWheeler ? 0 : _wPos.x < -0.05 ? -1 : _wPos.x > 0.05 ? 1 : 0);
    w.traverse((ch) => {
      if (ch instanceof THREE.Mesh) {
        ch.userData.vehicleId = id;
        ch.userData.vehiclePart = 'wheel';
        ch.userData.wheelIdx = wheelIdx;
      }
    });
  });

  // Deformable front nose/bumper parts (clone geometry only on candidate meshes so shared GLB stays intact)
  const deformParts: DeformableMeshPart[] = [];
  const _box = new THREE.Box3();
  const _center = new THREE.Vector3();
  for (const m of deformCandidates) {
    if (deformParts.length >= 4) break;
    _box.setFromObject(m);
    _box.getCenter(_center);
    if (_center.z < -spec.bodyL * 0.18 && _center.y < 1.35) {
      const clonedGeo = m.geometry.clone();
      clonedGeo.userData.isSharedGlbResource = false;
      m.geometry = clonedGeo;
      deformParts.push(createDeformablePart(m, 0.92));
    }
  }

  let turretMuzzle: THREE.Object3D | null = null;
  let turretFlash: THREE.Mesh | null = null;
  if (kind === 'future_tank' && turretGroup) {
    const tfx = attachTurretEffects(id, turretGroup);
    turretMuzzle = tfx.turretMuzzle;
    turretFlash = tfx.turretFlash;
  }

  const nightGlowBeams = attachNightBeams(
    group,
    -spec.bodyL * 0.5,
    isTwoWheeler ? 0.65 : spec.isHelicopter ? 0.9 : 0.72,
    isTwoWheeler ? 0.14 : spec.bodyW * 0.34,
  );

  const cockpit = attachCockpitDisplays(id, kind, spec, displays, group);

  const exhaustFlameMeshes: THREE.Mesh[] = [];
  let exhaustFlameMat: THREE.MeshBasicMaterial | null = null;
  if (spec.isMansionExclusive && kind !== 'mansion_ev_gt') {
    exhaustFlameMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const flameGeo = new THREE.ConeGeometry(0.065, 0.42, 8);
    flameGeo.rotateX(Math.PI * 0.5);
    flameGeo.translate(0, 0, 0.21);
    [-0.58, 0.58].forEach((ex) => {
      const fm = new THREE.Mesh(flameGeo, exhaustFlameMat!);
      fm.position.set(ex, 0.34, spec.bodyL * 0.48);
      fm.visible = false;
      group.add(fm);
      exhaustFlameMeshes.push(fm);
    });
  }

  return {
    group,
    wheels,
    frontWheelSteerPivots,
    wheelRadii,
    wheelSides,
    glassPanes,
    mainRotor,
    tailRotor,
    auxRotors,
    hoverThrusters,
    turretGroup,
    turretMuzzle,
    turretFlash,
    leanGroup,
    steerPivot,
    doorPivotL,
    doorPivotR,
    doorStyle: spec.doorStyle,
    driverSeatOffset: new THREE.Vector3(...spec.driverSeatOffset),
    dashEntry: cockpit.dashEntry,
    secondLcdEntry: cockpit.secondLcdEntry,
    secondLcdMesh: cockpit.secondLcdMesh,
    dashStartButtonMesh: cockpit.dashStartButtonMesh,
    startBtnMat: cockpit.startBtnMat,
    windowPanesFL,
    windowPanesFR,
    windowPanesRL,
    windowPanesRR,
    nightGlowBeams,
    nightLightMats: [],
    headlightMeshes,
    taillightMeshes,
    exhaustFlameMeshes,
    exhaustFlameMat,
    hitMeshes,
    crashState: createVehicleCrashState({ deformParts }),
    partCount,
  };
}

/**
 * Lightweight deterministic structural rig used only in headless Node tests before
 * `preloadAllVehicleGlbs()` runs in the browser. Zero heavyweight procedural vehicle bodies.
 */
function buildStructuralTestRig(
  id: string,
  kind: VehicleKind,
  spec: VehicleSpec,
  displays: DigitalDisplayManager | null | undefined,
): BuiltVehicleAssembly {
  const group = new THREE.Group();
  const wheels: THREE.Mesh[] = [];
  const frontWheelSteerPivots: THREE.Group[] = [];
  const wheelRadii: number[] = [];
  const wheelSides: number[] = [];
  const glassPanes: VehicleGlassPane[] = [];
  const hitMeshes: THREE.Mesh[] = [];
  const headlightMeshes: THREE.Mesh[] = [];
  const taillightMeshes: THREE.Mesh[] = [];
  const auxRotors: THREE.Object3D[] = [];
  const hoverThrusters: THREE.Mesh[] = [];

  const stubGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
  const stubMat = new THREE.MeshStandardMaterial({ color: 0x334155 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.35 });
  const hlMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });
  const tlMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });

  const isTwoWheeler =
    kind === 'digital_bike' || kind === 'electric_scooter' || kind === 'future_bike';
  const leanGroup = isTwoWheeler ? new THREE.Group() : null;
  const steerPivot = new THREE.Group();
  if (leanGroup) {
    group.add(leanGroup);
    leanGroup.add(steerPivot);
  } else {
    group.add(steerPivot);
  }

  let partCount = 0;
  const addStub = (parent: THREE.Object3D, partRole?: string, x = 0, y = 0.5, z = 0) => {
    const m = new THREE.Mesh(stubGeo, partRole === 'glass' ? glassMat : partRole === 'headlight' ? hlMat : partRole === 'taillight' ? tlMat : stubMat);
    m.position.set(x, y, z);
    m.userData.vehicleId = id;
    if (partRole) m.userData.vehiclePart = partRole;
    parent.add(m);
    hitMeshes.push(m);
    partCount++;
    return m;
  };

  if (isTwoWheeler) {
    const frontWheel = addStub(steerPivot, 'wheel', 0, spec.wheelRadius, -0.75);
    frontWheel.userData.wheelIdx = 0;
    const rearWheel = addStub(leanGroup!, 'wheel', 0, spec.wheelRadius, 0.75);
    rearWheel.userData.wheelIdx = 1;
    wheels.push(frontWheel, rearWheel);
    wheelRadii.push(spec.wheelRadius, spec.wheelRadius);
    wheelSides.push(0, 0);

    for (let p = 0; p < 12; p++) {
      addStub(p < 4 ? steerPivot : leanGroup!, 'body', 0, 0.65 + p * 0.02, (p - 6) * 0.12);
    }
    const ws = addStub(steerPivot, 'glass', 0, 0.9, -0.5);
    ws.userData.glassIdx = 0;
    glassPanes.push({ mesh: ws, state: 'intact', baseOpacity: 0.35, baseColor: 0x7dd3fc, baseMaterial: glassMat });
    const hl = addStub(steerPivot, 'headlight', 0, 0.72, -0.9);
    hl.userData.origMaterial = hlMat;
    headlightMeshes.push(hl);
    const tl = addStub(leanGroup!, 'taillight', 0, 0.72, 0.9);
    tl.userData.origMaterial = tlMat;
    taillightMeshes.push(tl);
  } else if (kind === 'apex_heli' || kind === 'future_heli') {
    addStub(group, 'body', 0, 1.0, 0);
    const ws = addStub(group, 'glass', 0, 1.4, -1.2);
    ws.userData.glassIdx = 0;
    glassPanes.push({ mesh: ws, state: 'intact', baseOpacity: 0.35, baseColor: 0x7dd3fc, baseMaterial: glassMat });
    const mainRotor = new THREE.Group();
    mainRotor.position.set(0, 2.4, 0);
    addStub(mainRotor, 'rotor', 0, 0, 0);
    const tailRotor = new THREE.Group();
    tailRotor.position.set(0.12, 1.85, 4.4);
    addStub(tailRotor, 'rotor', 0, 0, 0);
    group.add(mainRotor, tailRotor);

    const cockpit = attachCockpitDisplays(id, kind, spec, displays, group);
    return {
      group,
      wheels,
      frontWheelSteerPivots,
      wheelRadii,
      wheelSides,
      glassPanes,
      mainRotor,
      tailRotor,
      auxRotors,
      hoverThrusters,
      turretGroup: null,
      turretMuzzle: null,
      turretFlash: null,
      leanGroup: null,
      steerPivot,
      doorPivotL: new THREE.Group(),
      doorPivotR: new THREE.Group(),
      doorStyle: spec.doorStyle,
      driverSeatOffset: new THREE.Vector3(...spec.driverSeatOffset),
      dashEntry: cockpit.dashEntry,
      secondLcdEntry: null,
      secondLcdMesh: null,
      dashStartButtonMesh: null,
      startBtnMat: null,
      windowPanesFL: [],
      windowPanesFR: [],
      windowPanesRL: [],
      windowPanesRR: [],
      nightGlowBeams: [],
      nightLightMats: [],
      headlightMeshes,
      taillightMeshes,
      exhaustFlameMeshes: [],
      exhaustFlameMat: null,
      hitMeshes,
      crashState: createVehicleCrashState({}),
      partCount,
    };
  } else if (kind === 'future_drone') {
    addStub(group, 'body', 0, 1.1, 0);
    for (let i = 0; i < 4; i++) {
      const r = new THREE.Group();
      addStub(r, 'rotor', i % 2 === 0 ? -1.5 : 1.5, 1.3, i < 2 ? -1.4 : 1.4);
      auxRotors.push(r);
      group.add(r);
    }
  } else {
    addStub(group, 'body', 0, 0.7, 0);
    const ws = addStub(group, 'glass', 0, 1.3, -0.7);
    ws.userData.glassIdx = 0;
    glassPanes.push({ mesh: ws, state: 'intact', baseOpacity: 0.35, baseColor: 0x7dd3fc, baseMaterial: glassMat });
    const hl = addStub(group, 'headlight', 0, 0.7, -2.0);
    hl.userData.origMaterial = hlMat;
    headlightMeshes.push(hl);
    const tl = addStub(group, 'taillight', 0, 0.7, 2.0);
    tl.userData.origMaterial = tlMat;
    taillightMeshes.push(tl);

    if (kind === 'future_tank') {
      for (let w = 0; w < 12; w++) {
        const wm = addStub(group, 'wheel', w < 6 ? -1.2 : 1.2, 0.35, -2.0 + (w % 6) * 0.8);
        wm.userData.wheelIdx = w;
        wheels.push(wm);
        wheelRadii.push(spec.wheelRadius);
        wheelSides.push(w < 6 ? -1 : 1);
      }
      const turretGroup = new THREE.Group();
      turretGroup.position.set(0, 1.38, 0.05);
      addStub(turretGroup, 'body', 0, 0.3, 0);
      const tfx = attachTurretEffects(id, turretGroup);
      group.add(turretGroup);
      const cockpit = attachCockpitDisplays(id, kind, spec, displays, group);
      return {
        group,
        wheels,
        frontWheelSteerPivots,
        wheelRadii,
        wheelSides,
        glassPanes,
        mainRotor: null,
        tailRotor: null,
        auxRotors,
        hoverThrusters,
        turretGroup,
        turretMuzzle: tfx.turretMuzzle,
        turretFlash: tfx.turretFlash,
        leanGroup: null,
        steerPivot: null,
        doorPivotL: new THREE.Group(),
        doorPivotR: new THREE.Group(),
        doorStyle: spec.doorStyle,
        driverSeatOffset: new THREE.Vector3(...spec.driverSeatOffset),
        dashEntry: cockpit.dashEntry,
        secondLcdEntry: null,
        secondLcdMesh: null,
        dashStartButtonMesh: null,
        startBtnMat: null,
        windowPanesFL: [],
        windowPanesFR: [],
        windowPanesRL: [],
        windowPanesRR: [],
        nightGlowBeams: [],
        nightLightMats: [],
        headlightMeshes,
        taillightMeshes,
        exhaustFlameMeshes: [],
        exhaustFlameMat: null,
        hitMeshes,
        crashState: createVehicleCrashState({}),
        partCount,
      };
    }

    if (kind === 'future_flying_car' || kind === 'koutone_hover') {
      for (let t = 0; t < 4; t++) {
        hoverThrusters.push(addStub(group, 'thruster', t % 2 === 0 ? -0.95 : 0.95, 0.25, t < 2 ? -1.4 : 1.4));
      }
    }

    if (kind !== 'koutone_hover') {
      const coords: Array<[number, number]> = [
        [-1.0, -1.45],
        [1.0, -1.45],
        [-1.0, 1.45],
        [1.0, 1.45],
      ];
      coords.forEach(([wx, wz], wIdx) => {
        const wm = addStub(group, 'wheel', 0, 0, 0);
        wm.userData.wheelIdx = wIdx;
        if (wz < 0) {
          const piv = new THREE.Group();
          piv.position.set(wx, spec.wheelRadius, wz);
          piv.add(wm);
          group.add(piv);
          frontWheelSteerPivots.push(piv);
        } else {
          wm.position.set(wx, spec.wheelRadius, wz);
        }
        wheels.push(wm);
        wheelRadii.push(spec.wheelRadius);
        wheelSides.push(wx < 0 ? -1 : 1);
      });
    }
  }

  const doorPivotL = new THREE.Group();
  const doorPivotR = new THREE.Group();
  group.add(doorPivotL, doorPivotR);
  const cockpit = attachCockpitDisplays(id, kind, spec, displays, group);

  return {
    group,
    wheels,
    frontWheelSteerPivots,
    wheelRadii,
    wheelSides,
    glassPanes,
    mainRotor: auxRotors[0] ?? null,
    tailRotor: null,
    auxRotors,
    hoverThrusters,
    turretGroup: null,
    turretMuzzle: null,
    turretFlash: null,
    leanGroup,
    steerPivot,
    doorPivotL,
    doorPivotR,
    doorStyle: spec.doorStyle,
    driverSeatOffset: new THREE.Vector3(...spec.driverSeatOffset),
    dashEntry: cockpit.dashEntry,
    secondLcdEntry: cockpit.secondLcdEntry,
    secondLcdMesh: cockpit.secondLcdMesh,
    dashStartButtonMesh: cockpit.dashStartButtonMesh,
    startBtnMat: cockpit.startBtnMat,
    windowPanesFL: [],
    windowPanesFR: [],
    windowPanesRL: [],
    windowPanesRR: [],
    nightGlowBeams: [],
    nightLightMats: [],
    headlightMeshes,
    taillightMeshes,
    exhaustFlameMeshes: [],
    exhaustFlameMat: null,
    hitMeshes,
    crashState: createVehicleCrashState({}),
    partCount,
  };
}

export function buildVehicleFromGlbOrRig(
  id: string,
  kind: VehicleKind,
  spec: VehicleSpec,
  isSoftwareGl: boolean,
  displays?: DigitalDisplayManager | null,
  bikeStyle: BikeStyleId = 'volt_green',
): BuiltVehicleAssembly {
  const proto = cachedVehiclePrototypes.get(kind);
  if (proto) {
    return buildFromCachedGlb(id, kind, spec, proto, isSoftwareGl, displays, bikeStyle);
  }
  return buildStructuralTestRig(id, kind, spec, displays);
}
