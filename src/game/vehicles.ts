import * as THREE from 'three';
import {
  type BikeStyleId,
  type GraphicsQuality,
  type VehicleCameraMode,
  type VehicleHudState,
  type VehicleInputState,
  type VehicleKind,
  type VehicleSpawnSpec,
} from '../types';
import { resolveVehicleBoxCollider, type ColliderBox } from './arena';
import { disposeObject3DResources } from './models';
import { DigitalDisplayManager, type AnimatedDisplayEntry } from './digitalDisplays';
import {
  forEachColliderInBounds,
  resolveCircleColliders2D,
  type ColliderSpatialGrid,
  type SimColliderBox,
} from './simulatorSystems';
import {
  applyVehicleCrashImpact,
  DetachedHoodPool,
  resetVehicleCrashState,
  stepVehicleCrashPhysics,
  type CrashImpactSummary,
  type VehicleCrashState,
} from './vehicleCrashPhysics';
import {
  canShowCarRemote,
  canVehicleMove,
  createDefaultMansionVehicleState,
  getSosPulseState,
  getVehicleSurfaceOffsetY,
  stepMansionVehicleMechanisms,
  type MansionVehicleControlState,
} from './mansionSystems';
import { getExhaustBackfireColorHex } from './swimmingPhysics';
import { soundEngine } from './audio';
import { buildVehicleFromGlbOrRig, type BuiltVehicleAssembly } from './vehicleGlbLoader';

export type VehicleDoorStyle = 'none' | 'swing' | 'gullwing' | 'scissor';

export interface VehicleSpec {
  kind: VehicleKind;
  name: string;
  maxHp: number;
  maxSpeed: number; // m/s
  reverseSpeed: number;
  accel: number;
  turnRate: number;
  seatHeight: number;
  camDist: number;
  camHeight: number;
  isHelicopter: boolean;
  isMansionExclusive?: boolean;
  doorStyle: VehicleDoorStyle;
  driverSeatOffset: [number, number, number];
  bodyW: number;
  bodyL: number;
  wheelRadius: number;
}

export const VEHICLE_SPECS: Record<VehicleKind, VehicleSpec> = {
  digital_bike: {
    kind: 'digital_bike',
    name: 'Volt-X Digital Bike',
    maxHp: 380,
    maxSpeed: 23.0,
    reverseSpeed: 9.5,
    accel: 36,
    turnRate: 3.15,
    seatHeight: 1.06,
    camDist: 4.05,
    camHeight: 2.05,
    isHelicopter: false,
    doorStyle: 'none',
    driverSeatOffset: [0, 1.54, 0.2],
    bodyW: 0.78,
    bodyL: 2.15,
    wheelRadius: 0.42,
  },
  electric_scooter: {
    kind: 'electric_scooter',
    name: 'Apex Smart E-Scooter',
    maxHp: 260,
    maxSpeed: 19.5,
    reverseSpeed: 6.5,
    accel: 34,
    turnRate: 3.6,
    seatHeight: 1.05,
    camDist: 3.4,
    camHeight: 1.95,
    isHelicopter: false,
    doorStyle: 'none',
    driverSeatOffset: [0, 1.88, 0.08],
    bodyW: 0.62,
    bodyL: 1.45,
    wheelRadius: 0.22,
  },
  revuelto_red: {
    kind: 'revuelto_red',
    name: 'Apex Revuelto V12',
    maxHp: 760,
    maxSpeed: 39.5,
    reverseSpeed: 15.5,
    accel: 34,
    turnRate: 2.65,
    seatHeight: 1.26,
    camDist: 6.8,
    camHeight: 2.55,
    isHelicopter: false,
    doorStyle: 'scissor',
    driverSeatOffset: [-0.42, 1.24, 0.08],
    bodyW: 2.08,
    bodyL: 4.65,
    wheelRadius: 0.39,
  },
  cyber_pickup: {
    kind: 'cyber_pickup',
    name: 'Stealth Cyber Pickup',
    maxHp: 1080,
    maxSpeed: 29.0,
    reverseSpeed: 13.0,
    accel: 24,
    turnRate: 2.15,
    seatHeight: 1.8,
    camDist: 7.9,
    camHeight: 3.25,
    isHelicopter: false,
    doorStyle: 'swing',
    driverSeatOffset: [-0.46, 1.68, -0.18],
    bodyW: 2.18,
    bodyL: 5.25,
    wheelRadius: 0.49,
  },
  stealth_hyper: {
    kind: 'stealth_hyper',
    name: 'Valkyrie Stealth Hyper',
    maxHp: 820,
    maxSpeed: 41.0,
    reverseSpeed: 16.0,
    accel: 35,
    turnRate: 2.7,
    seatHeight: 1.24,
    camDist: 6.75,
    camHeight: 2.52,
    isHelicopter: false,
    doorStyle: 'scissor',
    driverSeatOffset: [-0.42, 1.24, 0.08],
    bodyW: 2.08,
    bodyL: 4.62,
    wheelRadius: 0.38,
  },
  rolls_copper_gt: {
    kind: 'rolls_copper_gt',
    name: 'Sovereign Copper GT',
    maxHp: 940,
    maxSpeed: 32.5,
    reverseSpeed: 13.5,
    accel: 26,
    turnRate: 2.35,
    seatHeight: 1.48,
    camDist: 7.25,
    camHeight: 2.82,
    isHelicopter: false,
    doorStyle: 'swing',
    driverSeatOffset: [-0.44, 1.38, 0.14],
    bodyW: 2.06,
    bodyL: 4.88,
    wheelRadius: 0.43,
  },
  cyber_gold: {
    kind: 'cyber_gold',
    name: 'Midas Gold Cybertruck',
    maxHp: 1120,
    maxSpeed: 30.5,
    reverseSpeed: 13.5,
    accel: 25,
    turnRate: 2.18,
    seatHeight: 1.8,
    camDist: 7.9,
    camHeight: 3.25,
    isHelicopter: false,
    doorStyle: 'swing',
    driverSeatOffset: [-0.46, 1.68, -0.18],
    bodyW: 2.18,
    bodyL: 5.25,
    wheelRadius: 0.49,
  },
  vision_silver: {
    kind: 'vision_silver',
    name: 'EQ Vision Concept',
    maxHp: 820,
    maxSpeed: 35.5,
    reverseSpeed: 14.5,
    accel: 30,
    turnRate: 2.55,
    seatHeight: 1.46,
    camDist: 7.0,
    camHeight: 2.75,
    isHelicopter: false,
    doorStyle: 'swing',
    driverSeatOffset: [-0.43, 1.38, 0.1],
    bodyW: 2.04,
    bodyL: 4.78,
    wheelRadius: 0.42,
  },
  terzo_silver: {
    kind: 'terzo_silver',
    name: 'Terzo Hyper Concept',
    maxHp: 780,
    maxSpeed: 40.5,
    reverseSpeed: 16.0,
    accel: 36,
    turnRate: 2.72,
    seatHeight: 1.24,
    camDist: 6.75,
    camHeight: 2.52,
    isHelicopter: false,
    doorStyle: 'scissor',
    driverSeatOffset: [-0.41, 1.24, 0.06],
    bodyW: 2.1,
    bodyL: 4.68,
    wheelRadius: 0.4,
  },
  gullwing_coupe: {
    kind: 'gullwing_coupe',
    name: 'Obsidian Gullwing EV',
    maxHp: 850,
    maxSpeed: 34.0,
    reverseSpeed: 14.0,
    accel: 29,
    turnRate: 2.5,
    seatHeight: 1.5,
    camDist: 7.0,
    camHeight: 2.82,
    isHelicopter: false,
    doorStyle: 'gullwing',
    driverSeatOffset: [-0.43, 1.38, 0.02],
    bodyW: 2.04,
    bodyL: 4.55,
    wheelRadius: 0.43,
  },
  range_black_suv: {
    kind: 'range_black_suv',
    name: 'Monarch Black SVR',
    maxHp: 1020,
    maxSpeed: 28.5,
    reverseSpeed: 12.5,
    accel: 23,
    turnRate: 2.25,
    seatHeight: 1.78,
    camDist: 7.75,
    camHeight: 3.35,
    isHelicopter: false,
    doorStyle: 'swing',
    driverSeatOffset: [-0.46, 1.58, -0.05],
    bodyW: 2.12,
    bodyL: 4.78,
    wheelRadius: 0.46,
  },
  thar_black_4x4: {
    kind: 'thar_black_4x4',
    name: 'Thar Trail 4x4',
    maxHp: 960,
    maxSpeed: 25.5,
    reverseSpeed: 12.0,
    accel: 21,
    turnRate: 2.4,
    seatHeight: 1.8,
    camDist: 7.2,
    camHeight: 3.25,
    isHelicopter: false,
    doorStyle: 'swing',
    driverSeatOffset: [-0.42, 1.62, 0.05],
    bodyW: 1.92,
    bodyL: 4.18,
    wheelRadius: 0.46,
  },
  challenger_scissor: {
    kind: 'challenger_scissor',
    name: 'Phantom Scissor GT',
    maxHp: 840,
    maxSpeed: 36.0,
    reverseSpeed: 14.5,
    accel: 31,
    turnRate: 2.58,
    seatHeight: 1.46,
    camDist: 7.0,
    camHeight: 2.75,
    isHelicopter: false,
    doorStyle: 'scissor',
    driverSeatOffset: [-0.44, 1.38, 0.08],
    bodyW: 2.04,
    bodyL: 4.74,
    wheelRadius: 0.41,
  },
  lambo_blue_hyper: {
    kind: 'lambo_blue_hyper',
    name: 'Cobalt Apex Roadster',
    maxHp: 780,
    maxSpeed: 40.0,
    reverseSpeed: 15.8,
    accel: 35,
    turnRate: 2.7,
    seatHeight: 1.26,
    camDist: 6.8,
    camHeight: 2.55,
    isHelicopter: false,
    doorStyle: 'scissor',
    driverSeatOffset: [-0.42, 1.24, 0.08],
    bodyW: 2.08,
    bodyL: 4.65,
    wheelRadius: 0.39,
  },
  mansion_hyper_scissor: {
    kind: 'mansion_hyper_scissor',
    name: 'Obsidian Monarch Scissor Hypercar',
    maxHp: 960,
    maxSpeed: 44.0,
    reverseSpeed: 16.5,
    accel: 38,
    turnRate: 2.75,
    seatHeight: 1.26,
    camDist: 6.9,
    camHeight: 2.55,
    isHelicopter: false,
    isMansionExclusive: true,
    doorStyle: 'scissor',
    driverSeatOffset: [-0.42, 1.24, 0.14],
    bodyW: 2.1,
    bodyL: 4.72,
    wheelRadius: 0.4,
  },
  mansion_escalade_gull: {
    kind: 'mansion_escalade_gull',
    name: 'Escalade Gullwing Bespoke Edition',
    maxHp: 1200,
    maxSpeed: 33.5,
    reverseSpeed: 14.0,
    accel: 28,
    turnRate: 2.32,
    seatHeight: 1.82,
    camDist: 7.9,
    camHeight: 3.35,
    isHelicopter: false,
    isMansionExclusive: true,
    doorStyle: 'gullwing',
    driverSeatOffset: [-0.46, 1.62, 0.04],
    bodyW: 2.12,
    bodyL: 5.08,
    wheelRadius: 0.48,
  },
  mansion_hummer_gold: {
    kind: 'mansion_hummer_gold',
    name: 'Apex Armored Gold Exoskeleton Hummer',
    maxHp: 1450,
    maxSpeed: 31.0,
    reverseSpeed: 13.5,
    accel: 26,
    turnRate: 2.2,
    seatHeight: 1.86,
    camDist: 8.1,
    camHeight: 3.4,
    isHelicopter: false,
    isMansionExclusive: true,
    doorStyle: 'swing',
    driverSeatOffset: [-0.48, 1.64, 0.04],
    bodyW: 2.22,
    bodyL: 4.92,
    wheelRadius: 0.5,
  },
  mansion_escalade_dragon: {
    kind: 'mansion_escalade_dragon',
    name: 'Imperial Dragon Gold Escalade',
    maxHp: 1180,
    maxSpeed: 34.0,
    reverseSpeed: 14.2,
    accel: 28,
    turnRate: 2.35,
    seatHeight: 1.82,
    camDist: 7.9,
    camHeight: 3.35,
    isHelicopter: false,
    isMansionExclusive: true,
    doorStyle: 'swing',
    driverSeatOffset: [-0.46, 1.62, 0.04],
    bodyW: 2.12,
    bodyL: 5.08,
    wheelRadius: 0.48,
  },
  mansion_range_marble: {
    kind: 'mansion_range_marble',
    name: 'Carrara Marble & Gold Designer SUV',
    maxHp: 1160,
    maxSpeed: 34.5,
    reverseSpeed: 14.2,
    accel: 29,
    turnRate: 2.4,
    seatHeight: 1.8,
    camDist: 7.8,
    camHeight: 3.3,
    isHelicopter: false,
    isMansionExclusive: true,
    doorStyle: 'swing',
    driverSeatOffset: [-0.46, 1.6, 0.04],
    bodyW: 2.1,
    bodyL: 4.98,
    wheelRadius: 0.47,
  },
  mansion_ev_gt: {
    kind: 'mansion_ev_gt',
    name: 'Apex Zero-Emission EV Hyper GT',
    maxHp: 940,
    maxSpeed: 43.0,
    reverseSpeed: 16.2,
    accel: 39,
    turnRate: 2.75,
    seatHeight: 1.26,
    camDist: 6.85,
    camHeight: 2.55,
    isHelicopter: false,
    isMansionExclusive: true,
    doorStyle: 'scissor',
    driverSeatOffset: [-0.42, 1.24, 0.14],
    bodyW: 2.08,
    bodyL: 4.7,
    wheelRadius: 0.4,
  },
  apex_heli: {
    kind: 'apex_heli',
    name: 'Apex Phantom Stealth Helicopter',
    maxHp: 1350,
    maxSpeed: 42.0,
    reverseSpeed: 16.0,
    accel: 24,
    turnRate: 2.15,
    seatHeight: 1.55,
    camDist: 10.5,
    camHeight: 3.8,
    isHelicopter: true,
    isMansionExclusive: false,
    doorStyle: 'swing',
    driverSeatOffset: [0, 1.48, -1.0],
    bodyW: 3.0,
    bodyL: 7.4,
    wheelRadius: 0.45,
  },
  future_sports_car: {
    kind: 'future_sports_car',
    name: 'Future Silver Aero Sports Car',
    maxHp: 880,
    maxSpeed: 42.5,
    reverseSpeed: 16.5,
    accel: 37,
    turnRate: 2.75,
    seatHeight: 1.24,
    camDist: 6.75,
    camHeight: 2.5,
    isHelicopter: false,
    doorStyle: 'scissor',
    driverSeatOffset: [-0.41, 1.24, 0.08],
    bodyW: 2.08,
    bodyL: 4.66,
    wheelRadius: 0.39,
  },
  future_super_car: {
    kind: 'future_super_car',
    name: 'Super Future Crimson Hypercar',
    maxHp: 900,
    maxSpeed: 45.0,
    reverseSpeed: 17.5,
    accel: 40,
    turnRate: 2.82,
    seatHeight: 1.22,
    camDist: 6.8,
    camHeight: 2.48,
    isHelicopter: false,
    doorStyle: 'scissor',
    driverSeatOffset: [-0.41, 1.22, 0.08],
    bodyW: 2.1,
    bodyL: 4.72,
    wheelRadius: 0.39,
  },
  future_suv: {
    kind: 'future_suv',
    name: 'Future Tactical White SUV',
    maxHp: 1180,
    maxSpeed: 31.5,
    reverseSpeed: 13.8,
    accel: 26,
    turnRate: 2.32,
    seatHeight: 1.78,
    camDist: 7.75,
    camHeight: 3.3,
    isHelicopter: false,
    doorStyle: 'swing',
    driverSeatOffset: [-0.46, 1.58, -0.02],
    bodyW: 2.14,
    bodyL: 4.86,
    wheelRadius: 0.47,
  },
  future_bike: {
    kind: 'future_bike',
    name: 'Future Neon-Halo Superbike',
    maxHp: 440,
    maxSpeed: 29.0,
    reverseSpeed: 10.5,
    accel: 40,
    turnRate: 3.3,
    seatHeight: 1.06,
    camDist: 4.1,
    camHeight: 2.05,
    isHelicopter: false,
    doorStyle: 'none',
    driverSeatOffset: [0, 1.54, 0.2],
    bodyW: 0.8,
    bodyL: 2.18,
    wheelRadius: 0.42,
  },
  future_heli: {
    kind: 'future_heli',
    name: 'Future Aero White Helicopter',
    maxHp: 1420,
    maxSpeed: 46.0,
    reverseSpeed: 18.0,
    accel: 26,
    turnRate: 2.25,
    seatHeight: 1.52,
    camDist: 10.2,
    camHeight: 3.7,
    isHelicopter: true,
    doorStyle: 'swing',
    driverSeatOffset: [0, 1.44, -1.05],
    bodyW: 2.9,
    bodyL: 7.1,
    wheelRadius: 0.45,
  },
  future_flying_car: {
    kind: 'future_flying_car',
    name: 'Future Thruster Flying Car',
    maxHp: 960,
    maxSpeed: 48.0,
    reverseSpeed: 18.0,
    accel: 34,
    turnRate: 2.55,
    seatHeight: 1.38,
    camDist: 7.4,
    camHeight: 2.8,
    isHelicopter: true,
    doorStyle: 'gullwing',
    driverSeatOffset: [-0.41, 1.38, 0.06],
    bodyW: 2.14,
    bodyL: 4.74,
    wheelRadius: 0.39,
  },
  future_drone: {
    kind: 'future_drone',
    name: 'Future Quad-Tilt Passenger Drone',
    maxHp: 1120,
    maxSpeed: 44.0,
    reverseSpeed: 18.0,
    accel: 28,
    turnRate: 2.4,
    seatHeight: 1.48,
    camDist: 8.6,
    camHeight: 3.25,
    isHelicopter: true,
    doorStyle: 'gullwing',
    driverSeatOffset: [0, 1.48, -0.35],
    bodyW: 4.2,
    bodyL: 4.8,
    wheelRadius: 0.35,
  },
  future_tank: {
    kind: 'future_tank',
    name: 'Future Railgun Stealth Tank',
    maxHp: 2200,
    maxSpeed: 24.5,
    reverseSpeed: 11.5,
    accel: 20,
    turnRate: 1.9,
    seatHeight: 1.65,
    camDist: 8.8,
    camHeight: 3.55,
    isHelicopter: false,
    doorStyle: 'swing',
    driverSeatOffset: [0, 1.62, -0.05],
    bodyW: 3.1,
    bodyL: 5.8,
    wheelRadius: 0.44,
  },
  koutone_hover: {
    kind: 'koutone_hover',
    name: 'Koutone Ice-Blue Hover Coupe',
    maxHp: 980,
    maxSpeed: 43.0,
    reverseSpeed: 16.5,
    accel: 36,
    turnRate: 2.68,
    seatHeight: 1.34,
    camDist: 6.85,
    camHeight: 2.62,
    isHelicopter: false,
    doorStyle: 'gullwing',
    driverSeatOffset: [-0.38, 1.34, 0.06],
    bodyW: 2.04,
    bodyL: 4.78,
    wheelRadius: 0.38,
  },
};

export interface VehicleGlassPane {
  mesh: THREE.Mesh;
  state: 'intact' | 'cracked' | 'shattered';
  baseOpacity: number;
  baseColor: number;
  baseMaterial: THREE.Material;
}

export interface VehicleActor {
  id: string;
  kind: VehicleKind;
  spec: VehicleSpec;
  group: THREE.Group;
  wheels: THREE.Mesh[];
  frontWheelSteerPivots?: THREE.Group[];
  wheelRadii: number[];
  wheelSides: number[];
  puncturedWheels: boolean[];
  glassPanes: VehicleGlassPane[];
  wobblePhase: number;
  mainRotor: THREE.Object3D | null;
  tailRotor: THREE.Object3D | null;
  auxRotors?: THREE.Object3D[];
  hoverThrusters?: THREE.Mesh[];
  turretGroup: THREE.Object3D | null;
  turretMuzzle: THREE.Object3D | null;
  turretFlash: THREE.Mesh | null;
  leanGroup?: THREE.Group | null;
  steerPivot?: THREE.Group | null;
  doorPivotL?: THREE.Group | null;
  doorPivotR?: THREE.Group | null;
  doorStyle: VehicleDoorStyle;
  doorTimerL: number;
  doorOpenL?: number;
  driverSeatOffset: THREE.Vector3;
  bikeSteer?: number;
  bikeLean?: number;
  dashEntry?: AnimatedDisplayEntry | null;
  secondLcdEntry?: AnimatedDisplayEntry | null;
  secondLcdMesh?: THREE.Mesh | null;
  dashStartButtonMesh?: THREE.Mesh | null;
  startBtnMat?: THREE.MeshStandardMaterial | null;
  windowPanesFL?: THREE.Mesh[];
  windowPanesFR?: THREE.Mesh[];
  windowPanesRL?: THREE.Mesh[];
  windowPanesRR?: THREE.Mesh[];
  mansionState: MansionVehicleControlState;
  nightGlowBeams?: THREE.Mesh[];
  nightLightMats?: THREE.MeshBasicMaterial[];
  headlightMeshes: THREE.Mesh[];
  taillightMeshes: THREE.Mesh[];
  exhaustFlameMeshes?: THREE.Mesh[];
  exhaustFlameMat?: THREE.MeshBasicMaterial | null;
  backfireTimer?: number;
  backfireCooldown?: number;
  headlightsBroken: boolean;
  bulletHoleDecals: THREE.Mesh[];
  hitMeshes: THREE.Mesh[];
  crashState: VehicleCrashState;
  position: THREE.Vector3;
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
  vertVel: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  driverId: string | null;
  smokeTimer: number;
}

export interface VehicleDriveStepResult {
  collided: boolean;
  impactSpeedMs: number;
  impactPoint: THREE.Vector3;
  impactNormal: THREE.Vector3;
  crashSummary: CrashImpactSummary | null;
}

// Pre-allocated scratch vectors for VehicleManager (zero-GC collision & physics path)
const _scratchImpactPt = new THREE.Vector3();
const _scratchImpactDir = new THREE.Vector3();
const _scratchVelWorld = new THREE.Vector3();
const _scratchStepResult: VehicleDriveStepResult = {
  collided: false,
  impactSpeedMs: 0,
  impactPoint: new THREE.Vector3(),
  impactNormal: new THREE.Vector3(),
  crashSummary: null,
};

let sharedCrackedGlassTex: THREE.CanvasTexture | null = null;
export function getSharedCrackedGlassTexture(): THREE.CanvasTexture {
  if (sharedCrackedGlassTex) return sharedCrackedGlassTex;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = 'rgba(130, 178, 210, 0.34)';
    ctx.fillRect(0, 0, 256, 256);

    const drawWeb = (cx: number, cy: number, rays: number, scale: number) => {
      ctx.strokeStyle = 'rgba(240, 249, 255, 0.94)';
      ctx.lineWidth = 2.0;
      for (let i = 0; i < rays; i++) {
        const a = (i / rays) * Math.PI * 2 + (i % 2) * 0.14;
        const len = (54 + ((i * 23) % 45)) * scale;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        const mx = cx + Math.cos(a + 0.08) * len * 0.52;
        const my = cy + Math.sin(a + 0.08) * len * 0.52;
        ctx.lineTo(mx, my);
        ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
        ctx.stroke();
      }
      ctx.lineWidth = 1.3;
      [14, 28, 46, 66].forEach((r) => {
        ctx.beginPath();
        ctx.arc(cx, cy, r * scale, 0, Math.PI * 2);
        ctx.stroke();
      });
    };
    drawWeb(92, 118, 13, 1.0);
    drawWeb(178, 146, 10, 0.72);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  sharedCrackedGlassTex = tex;
  return tex;
}

let sharedBrokenLightMat: THREE.MeshStandardMaterial | null = null;
function getSharedBrokenLightMaterial(): THREE.MeshStandardMaterial {
  if (sharedBrokenLightMat) return sharedBrokenLightMat;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.lineWidth = 2.2;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(64, 64);
      ctx.lineTo(64 + Math.cos(a) * 58, 64 + Math.sin(a) * 58);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(64, 64, 18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(64, 64, 38, 0, Math.PI * 2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  sharedBrokenLightMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    map: tex,
    roughness: 0.72,
    metalness: 0.25,
  });
  return sharedBrokenLightMat;
}

let sharedBulletHoleMat: THREE.MeshBasicMaterial | null = null;
let sharedBulletHoleGeo: THREE.PlaneGeometry | null = null;
function getSharedBulletHoleAssets(): { geo: THREE.PlaneGeometry; mat: THREE.MeshBasicMaterial } {
  if (sharedBulletHoleGeo && sharedBulletHoleMat) {
    return { geo: sharedBulletHoleGeo, mat: sharedBulletHoleMat };
  }
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 64, 64);
    const scorch = ctx.createRadialGradient(32, 32, 4, 32, 32, 28);
    scorch.addColorStop(0, 'rgba(10, 10, 12, 0.96)');
    scorch.addColorStop(0.42, 'rgba(30, 34, 42, 0.75)');
    scorch.addColorStop(0.68, 'rgba(203, 213, 225, 0.55)');
    scorch.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = scorch;
    ctx.beginPath();
    ctx.arc(32, 32, 28, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      ctx.beginPath();
      ctx.moveTo(32 + Math.cos(a) * 9, 32 + Math.sin(a) * 9);
      ctx.lineTo(32 + Math.cos(a) * 16, 32 + Math.sin(a) * 16);
      ctx.stroke();
    }

    ctx.fillStyle = '#020408';
    ctx.beginPath();
    ctx.arc(32, 32, 10, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  sharedBulletHoleGeo = new THREE.PlaneGeometry(0.115, 0.115);
  sharedBulletHoleMat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    side: THREE.DoubleSide,
  });
  return { geo: sharedBulletHoleGeo, mat: sharedBulletHoleMat };
}

export function buildDigitalBikeMesh(
  id: string,
  isSoftwareGl: boolean,
  displays?: DigitalDisplayManager | null,
  bikeStyle: BikeStyleId = 'volt_green',
  isFutureHoloBike = false,
): BuiltVehicleAssembly {
  const kind: VehicleKind = isFutureHoloBike ? 'future_bike' : 'digital_bike';
  return buildVehicleFromGlbOrRig(id, kind, VEHICLE_SPECS[kind], isSoftwareGl, displays, bikeStyle);
}

export function applyDoorRotation(
  pivot: THREE.Group | null | undefined,
  style: VehicleDoorStyle,
  openAmount: number,
  sideSign: number,
) {
  if (!pivot) return;
  if (style === 'swing') {
    pivot.rotation.set(0, sideSign * openAmount * 1.05, 0);
  } else if (style === 'gullwing') {
    pivot.rotation.set(0, 0, sideSign * openAmount * 1.12);
  } else if (style === 'scissor') {
    pivot.rotation.set(-openAmount * 1.02, sideSign * openAmount * 0.16, 0);
  } else {
    pivot.rotation.set(0, 0, 0);
  }
}

function stepWindowPanesGroup(meshes: THREE.Mesh[] | undefined, openAmt: number) {
  if (!meshes || meshes.length === 0) return;
  const clamped = Math.max(0, Math.min(1, openAmt));
  const scaleY = Math.max(0.05, 1 - clamped * 0.92);
  for (let i = 0; i < meshes.length; i++) {
    const m = meshes[i];
    const baseY = (m.userData.baseGlassY as number | undefined) ?? m.position.y;
    const baseH = (m.userData.baseGlassH as number | undefined) ?? 0.46;
    m.scale.y = scaleY;
    m.position.y = baseY - (baseH * (1 - scaleY)) * 0.5;
  }
}

const OFF_HEADLIGHT_MAT = new THREE.MeshStandardMaterial({
  color: 0x334155,
  roughness: 0.45,
  metalness: 0.35,
});
const OFF_TAILLIGHT_MAT = new THREE.MeshStandardMaterial({
  color: 0x3b0d0d,
  roughness: 0.52,
  metalness: 0.28,
});

function getSurfaceAlignedGroundY(
  x: number,
  z: number,
  rawGroundY: number,
): number {
  if (rawGroundY < -0.05) return rawGroundY;
  return Math.max(rawGroundY, getVehicleSurfaceOffsetY(x, z, rawGroundY));
}

function applyVehicleLightVisuals(
  v: VehicleActor,
  lightsLit: boolean,
  beamLit: boolean,
  beamOpacity = 0.24,
) {
  for (let i = 0; i < v.headlightMeshes.length; i++) {
    const m = v.headlightMeshes[i];
    if (m.userData.lightBroken) continue;
    if (!m.userData.origMaterial) m.userData.origMaterial = m.material;
    m.material = lightsLit ? (m.userData.origMaterial as THREE.Material) : OFF_HEADLIGHT_MAT;
  }
  for (let i = 0; i < v.taillightMeshes.length; i++) {
    const m = v.taillightMeshes[i];
    if (m.userData.lightBroken) continue;
    if (!m.userData.origMaterial) m.userData.origMaterial = m.material;
    m.material = lightsLit ? (m.userData.origMaterial as THREE.Material) : OFF_TAILLIGHT_MAT;
  }
  if (v.nightGlowBeams) {
    for (let b = 0; b < v.nightGlowBeams.length; b++) {
      const bm = v.nightGlowBeams[b];
      bm.visible = beamLit && !v.destroyed && !v.headlightsBroken;
      const bmMat = bm.material as THREE.MeshBasicMaterial | undefined;
      if (bmMat && typeof bmMat.opacity === 'number') bmMat.opacity = beamOpacity;
    }
  }
}

function stepMansionVisualMechanisms(v: VehicleActor, dt: number, elapsedSec = 0) {
  stepMansionVehicleMechanisms(v.mansionState, dt);

  if (v.mansionState.isMansionExclusive && v.doorStyle !== 'none') {
    v.doorOpenL = v.mansionState.doorOpenL;
    applyDoorRotation(v.doorPivotL, v.doorStyle, v.mansionState.doorOpenL, -1);
    applyDoorRotation(v.doorPivotR, v.doorStyle, v.mansionState.doorOpenR, 1);
  }

  if (v.mansionState.isMansionExclusive) {
    stepWindowPanesGroup(v.windowPanesFL, v.mansionState.windowOpenFL);
    stepWindowPanesGroup(v.windowPanesFR, v.mansionState.windowOpenFR);
    stepWindowPanesGroup(v.windowPanesRL, v.mansionState.windowOpenRL);
    stepWindowPanesGroup(v.windowPanesRR, v.mansionState.windowOpenRR);
  }

  if (v.startBtnMat) {
    if (v.mansionState.engineRunning) {
      v.startBtnMat.color.setHex(0x10b981);
      v.startBtnMat.emissive.setHex(0x10b981);
      v.startBtnMat.emissiveIntensity = 1.65;
    } else if (v.mansionState.engineStartTimer > 0) {
      v.startBtnMat.color.setHex(0xf59e0b);
      v.startBtnMat.emissive.setHex(0xf59e0b);
      v.startBtnMat.emissiveIntensity = 2.2;
    } else {
      const pulse = 1.0 + Math.sin(elapsedSec * 5.2) * 0.45;
      v.startBtnMat.color.setHex(0xef4444);
      v.startBtnMat.emissive.setHex(0xef4444);
      v.startBtnMat.emissiveIntensity = pulse;
    }
  }

  const sosPulse = getSosPulseState(v.mansionState.sosFlashTimer);
  if (sosPulse.active) {
    applyVehicleLightVisuals(v, sosPulse.lit, sosPulse.lit, sosPulse.lit ? 0.36 : 0);
  } else if (v.mansionState.isMansionExclusive) {
    const flashOn = v.mansionState.hazardFlashTimer > 0 && Math.floor(v.mansionState.hazardFlashTimer * 8) % 2 === 0;
    const lit = (v.mansionState.headlightsOn || flashOn) && !v.destroyed && !v.headlightsBroken;
    applyVehicleLightVisuals(v, lit, lit, flashOn ? 0.34 : 0.22);
  } else {
    const lit = v.mansionState.headlightsOn && !v.destroyed && !v.headlightsBroken;
    for (let i = 0; i < v.headlightMeshes.length; i++) {
      const m = v.headlightMeshes[i];
      if (!m.userData.lightBroken) {
        if (!m.userData.origMaterial) m.userData.origMaterial = m.material;
        m.material = lit ? (m.userData.origMaterial as THREE.Material) : OFF_HEADLIGHT_MAT;
      }
    }
    for (let i = 0; i < v.taillightMeshes.length; i++) {
      const m = v.taillightMeshes[i];
      if (!m.userData.lightBroken) {
        if (!m.userData.origMaterial) m.userData.origMaterial = m.material;
        m.material = lit ? (m.userData.origMaterial as THREE.Material) : OFF_TAILLIGHT_MAT;
      }
    }
    if (!lit && v.nightGlowBeams) {
      for (let b = 0; b < v.nightGlowBeams.length; b++) v.nightGlowBeams[b].visible = false;
    }
  }

  if (v.exhaustFlameMeshes && v.exhaustFlameMat) {
    v.backfireTimer = Math.max(0, (v.backfireTimer ?? 0) - dt);
    v.backfireCooldown = Math.max(0, (v.backfireCooldown ?? 0) - dt);
    const speedKmh = Math.abs(v.speed) * 3.6;
    const isBlazing =
      v.mansionState.engineRunning &&
      !v.destroyed &&
      (speedKmh >= 18 || v.backfireTimer > 0);
    if (isBlazing) {
      const hex = getExhaustBackfireColorHex(speedKmh);
      v.exhaustFlameMat.color.setHex(hex);
      const speedMix = THREE.MathUtils.clamp(speedKmh / 135, 0.25, 1.35);
      const flicker = 0.65 + Math.abs(Math.sin(elapsedSec * 42 + v.wobblePhase)) * 0.72;
      const pulseLen = (v.backfireTimer > 0 ? 1.45 : speedMix) * flicker;
      v.exhaustFlameMat.opacity = Math.min(0.95, 0.48 + speedMix * 0.42);
      for (let ei = 0; ei < v.exhaustFlameMeshes.length; ei++) {
        const fm = v.exhaustFlameMeshes[ei];
        fm.visible = true;
        fm.scale.set(0.85 + flicker * 0.25, 0.85 + flicker * 0.25, pulseLen);
      }
    } else {
      for (let ei = 0; ei < v.exhaustFlameMeshes.length; ei++) {
        v.exhaustFlameMeshes[ei].visible = false;
      }
    }
  }
}

function stepVehicleLeftDoor(v: VehicleActor, dt: number, speedScale = 1) {
  if (v.mansionState.isMansionExclusive) return;
  if (v.doorStyle === 'none') return;
  if (v.doorTimerL > 0) {
    v.doorTimerL = Math.max(0, v.doorTimerL - dt * speedScale);
    const targetOpen = v.doorTimerL > 0.48 ? 1 : THREE.MathUtils.clamp(v.doorTimerL / 0.42, 0, 1);
    const cur = v.doorOpenL ?? 0;
    const rate = targetOpen > cur ? 15 : 8.5;
    v.doorOpenL = THREE.MathUtils.lerp(cur, targetOpen, Math.min(1, dt * rate));
    applyDoorRotation(v.doorPivotL, v.doorStyle, v.doorOpenL, -1);
  } else if ((v.doorOpenL ?? 0) > 0.005) {
    v.doorOpenL = THREE.MathUtils.lerp(v.doorOpenL ?? 0, 0, Math.min(1, dt * 10));
    if (v.doorOpenL < 0.01) v.doorOpenL = 0;
    applyDoorRotation(v.doorPivotL, v.doorStyle, v.doorOpenL, -1);
  }
}

export class VehicleManager {
  public vehicles: VehicleActor[] = [];
  public shootableMeshes: THREE.Mesh[] = [];
  private rootGroup = new THREE.Group();
  private scene: THREE.Scene;
  private isSoftwareGl: boolean;
  private displays = new DigitalDisplayManager();
  public detachedHoodPool: DetachedHoodPool;

  constructor(scene: THREE.Scene, isSoftwareGl: boolean) {
    this.scene = scene;
    this.isSoftwareGl = isSoftwareGl;
    this.scene.add(this.rootGroup);
    this.detachedHoodPool = new DetachedHoodPool(this.scene);
  }

  public clear() {
    this.displays.dispose();
    this.displays = new DigitalDisplayManager();
    this.detachedHoodPool.clearAll();
    disposeObject3DResources(this.rootGroup);
    this.rootGroup.clear();
    this.vehicles = [];
    this.shootableMeshes = [];
  }

  public dispose() {
    this.clear();
    this.detachedHoodPool.dispose();
    this.scene.remove(this.rootGroup);
  }

  public spawnAll(
    specs: VehicleSpawnSpec[],
    groundHeightAt: (x: number, z: number, curY?: number) => number,
  ) {
    this.clear();
    for (const sp of specs) {
      const refY = sp.y ?? 0.4;
      const rawY = groundHeightAt(sp.x, sp.z, refY);
      const spawnY = sp.y !== undefined ? Math.max(sp.y, rawY) : getSurfaceAlignedGroundY(sp.x, sp.z, rawY);
      this.spawnSingle(
        sp.id,
        sp.kind,
        sp.x,
        spawnY,
        sp.z,
        sp.yaw,
        sp.bikeStyle ?? 'volt_green',
        false,
      );
    }
  }

  public spawnDynamicVehicle(
    kind: VehicleKind,
    x: number,
    y: number,
    z: number,
    yaw: number,
    idPrefix = 'hijack',
    opts?: { bikeStyle?: BikeStyleId; openLeftDoor?: boolean },
  ): VehicleActor {
    const id = `${idPrefix}_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    return this.spawnSingle(
      id,
      kind,
      x,
      y,
      z,
      yaw,
      opts?.bikeStyle ?? 'volt_green',
      Boolean(opts?.openLeftDoor),
    );
  }

  private spawnSingle(
    id: string,
    kind: VehicleKind,
    x: number,
    y: number,
    z: number,
    yaw: number,
    bikeStyle: BikeStyleId,
    openLeftDoor: boolean,
  ): VehicleActor {
    const spec = VEHICLE_SPECS[kind];
    const built = buildVehicleFromGlbOrRig(id, kind, spec, this.isSoftwareGl, this.displays, bikeStyle);
    built.group.position.set(x, y, z);
    built.group.rotation.y = yaw;
    this.rootGroup.add(built.group);

    const doorTimerL = openLeftDoor && built.doorStyle !== 'none' ? 1.1 : 0;
    if (doorTimerL > 0) {
      applyDoorRotation(built.doorPivotL, built.doorStyle, 0.25, -1);
    }

    const actor: VehicleActor = {
      id,
      kind,
      spec,
      group: built.group,
      wheels: built.wheels,
      frontWheelSteerPivots: built.frontWheelSteerPivots ?? [],
      wheelRadii: built.wheelRadii,
      wheelSides: built.wheelSides,
      puncturedWheels: built.wheels.map(() => false),
      glassPanes: built.glassPanes,
      wobblePhase: 0,
      mainRotor: built.mainRotor,
      tailRotor: built.tailRotor,
      auxRotors: built.auxRotors ?? [],
      hoverThrusters: built.hoverThrusters ?? [],
      turretGroup: built.turretGroup,
      turretMuzzle: built.turretMuzzle,
      turretFlash: built.turretFlash,
      leanGroup: built.leanGroup ?? null,
      steerPivot: built.steerPivot ?? null,
      doorPivotL: built.doorPivotL ?? null,
      doorPivotR: built.doorPivotR ?? null,
      doorStyle: built.doorStyle,
      doorTimerL,
      doorOpenL: openLeftDoor && built.doorStyle !== 'none' ? 0.25 : 0,
      driverSeatOffset: built.driverSeatOffset,
      bikeSteer: 0,
      bikeLean: 0,
      dashEntry: built.dashEntry ?? null,
      secondLcdEntry: built.secondLcdEntry ?? null,
      secondLcdMesh: built.secondLcdMesh ?? null,
      dashStartButtonMesh: built.dashStartButtonMesh ?? null,
      startBtnMat: built.startBtnMat ?? null,
      windowPanesFL: built.windowPanesFL ?? [],
      windowPanesFR: built.windowPanesFR ?? [],
      windowPanesRL: built.windowPanesRL ?? [],
      windowPanesRR: built.windowPanesRR ?? [],
      mansionState: createDefaultMansionVehicleState(
        Boolean(spec.isMansionExclusive),
        Boolean(spec.isHelicopter),
      ),
      nightGlowBeams: built.nightGlowBeams ?? [],
      nightLightMats: built.nightLightMats ?? [],
      headlightMeshes: built.headlightMeshes,
      taillightMeshes: built.taillightMeshes,
      exhaustFlameMeshes: built.exhaustFlameMeshes ?? [],
      exhaustFlameMat: built.exhaustFlameMat ?? null,
      backfireTimer: 0,
      backfireCooldown: 0,
      headlightsBroken: false,
      bulletHoleDecals: [],
      hitMeshes: built.hitMeshes,
      crashState: built.crashState,
      position: new THREE.Vector3(x, y, z),
      yaw,
      pitch: 0,
      roll: 0,
      speed: 0,
      vertVel: 0,
      hp: spec.maxHp,
      maxHp: spec.maxHp,
      destroyed: false,
      driverId: null,
      smokeTimer: 0,
    };
    if (actor.dashEntry) {
      actor.dashEntry.vehicleId = id;
      actor.dashEntry.worldPos = actor.position;
    }
    if (actor.secondLcdEntry) {
      actor.secondLcdEntry.vehicleId = id;
      actor.secondLcdEntry.worldPos = actor.position;
    }
    this.vehicles.push(actor);
    this.shootableMeshes.push(...built.hitMeshes);
    return actor;
  }

  public setNightGlow(nightFactor: number) {
    const showBeams = nightFactor > 0.28;
    const beamOpacity = Math.max(0, Math.min(0.26, (nightFactor - 0.2) * 0.34));
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.mansionState.isMansionExclusive || v.mansionState.sosFlashTimer > 0) continue;
      if (v.nightGlowBeams) {
        for (let b = 0; b < v.nightGlowBeams.length; b++) {
          const bm = v.nightGlowBeams[b];
          bm.visible = showBeams && v.mansionState.headlightsOn && !v.destroyed && !v.headlightsBroken;
          const m = bm.material as THREE.MeshBasicMaterial;
          if (m && typeof m.opacity === 'number') m.opacity = beamOpacity;
        }
      }
    }
  }

  public hitVehiclePart(
    vehicle: VehicleActor,
    mesh: THREE.Object3D,
    damage = 25,
    hitPoint?: THREE.Vector3,
    hitNormal?: THREE.Vector3,
  ): 'body' | 'cracked' | 'shattered' | 'punctured' | 'light_cracked' {
    const part = mesh.userData.vehiclePart as string | undefined;
    if (part === 'headlight' || part === 'taillight') {
      const lm = mesh as THREE.Mesh;
      if (!lm.userData.lightBroken) {
        lm.userData.lightBroken = true;
        lm.material = getSharedBrokenLightMaterial();
        if (part === 'headlight' && vehicle.headlightMeshes.every((h) => h.userData.lightBroken)) {
          vehicle.headlightsBroken = true;
          if (vehicle.nightGlowBeams) {
            for (let b = 0; b < vehicle.nightGlowBeams.length; b++) {
              vehicle.nightGlowBeams[b].visible = false;
            }
          }
        }
        return 'light_cracked';
      }
      return 'body';
    }
    if (part === 'glass') {
      const gIdx = mesh.userData.glassIdx as number | undefined;
      const pane = gIdx !== undefined ? vehicle.glassPanes[gIdx] : undefined;
      if (pane) {
        if (pane.state === 'intact' && damage < 55) {
          pane.state = 'cracked';
          const crackedMat = new THREE.MeshStandardMaterial({
            color: 0xdbeafe,
            map: getSharedCrackedGlassTexture(),
            roughness: 0.45,
            metalness: 0.25,
            transparent: true,
            opacity: Math.max(0.84, pane.baseOpacity),
          });
          pane.mesh.material = crackedMat;
          return 'cracked';
        }
        if (pane.state !== 'shattered') {
          pane.state = 'shattered';
          pane.mesh.visible = false;
          const hIdx = vehicle.hitMeshes.indexOf(pane.mesh);
          if (hIdx >= 0) vehicle.hitMeshes.splice(hIdx, 1);
          const sIdx = this.shootableMeshes.indexOf(pane.mesh);
          if (sIdx >= 0) this.shootableMeshes.splice(sIdx, 1);
          return 'shattered';
        }
      }
    } else if (part === 'wheel') {
      const wIdx = mesh.userData.wheelIdx as number | undefined;
      if (wIdx !== undefined && wIdx >= 0 && wIdx < vehicle.wheels.length && !vehicle.puncturedWheels[wIdx]) {
        vehicle.puncturedWheels[wIdx] = true;
        const w = vehicle.wheels[wIdx];
        const rad = vehicle.wheelRadii[wIdx] ?? 0.44;
        const side = vehicle.wheelSides[wIdx] ?? 0;
        w.position.y -= rad * 0.22;
        w.scale.set(1, 0.78, 0.78);
        if (side !== 0) {
          w.rotation.z += side * 0.14;
        }
        return 'punctured';
      }
    }

    if (hitPoint && hitNormal && !vehicle.destroyed) {
      const { geo, mat } = getSharedBulletHoleAssets();
      let decal: THREE.Mesh;
      if (vehicle.bulletHoleDecals.length >= 24) {
        decal = vehicle.bulletHoleDecals.shift()!;
      } else {
        decal = new THREE.Mesh(geo, mat);
        decal.userData.isBulletHoleDecal = true;
        vehicle.group.add(decal);
      }
      vehicle.group.updateMatrixWorld();
      _scratchImpactPt.copy(hitPoint).addScaledVector(hitNormal, 0.018);
      vehicle.group.worldToLocal(_scratchImpactPt);
      _scratchImpactDir.copy(hitPoint).addScaledVector(hitNormal, 1.0);
      vehicle.group.worldToLocal(_scratchImpactDir);
      decal.position.copy(_scratchImpactPt);
      decal.lookAt(vehicle.group.localToWorld(_scratchImpactDir.clone()));
      decal.rotateZ((vehicle.bulletHoleDecals.length * 1.37) % (Math.PI * 2));
      decal.visible = true;
      vehicle.bulletHoleDecals.push(decal);
    }
    return 'body';
  }

  public findNearestAvailable(pos: THREE.Vector3, maxDist = 5.4): VehicleActor | null {
    let best: VehicleActor | null = null;
    let bestDist = maxDist;
    for (const v of this.vehicles) {
      if (v.destroyed) continue;
      if (v.driverId !== null) continue;
      const d = Math.hypot(v.position.x - pos.x, v.position.z - pos.z);
      if (d < bestDist && Math.abs(v.position.y - pos.y) < 4.5) {
        best = v;
        bestDist = d;
      }
    }
    return best;
  }

  public getById(id: string | null): VehicleActor | null {
    if (!id) return null;
    return this.vehicles.find((v) => v.id === id) || null;
  }

  public repairVehicle(v: VehicleActor) {
    v.hp = v.maxHp;
    resetVehicleCrashState(v.crashState);
    for (let i = 0; i < v.glassPanes.length; i++) {
      const pane = v.glassPanes[i];
      pane.state = 'intact';
      pane.mesh.material = pane.baseMaterial;
      pane.mesh.visible = true;
      if (!v.hitMeshes.includes(pane.mesh)) {
        v.hitMeshes.push(pane.mesh);
      }
      if (!this.shootableMeshes.includes(pane.mesh)) {
        this.shootableMeshes.push(pane.mesh);
      }
    }
    for (let i = 0; i < v.puncturedWheels.length; i++) {
      if (v.puncturedWheels[i]) {
        v.puncturedWheels[i] = false;
        const w = v.wheels[i];
        const rad = v.wheelRadii[i] ?? 0.44;
        const side = v.wheelSides[i] ?? 0;
        w.position.y += rad * 0.22;
        w.scale.set(1, 1, 1);
        if (side !== 0) {
          w.rotation.z -= side * 0.14;
        }
      }
    }
    v.headlightsBroken = false;
    for (let i = 0; i < v.headlightMeshes.length; i++) {
      const hl = v.headlightMeshes[i];
      hl.userData.lightBroken = false;
      if (hl.userData.origMaterial) hl.material = hl.userData.origMaterial as THREE.Material;
    }
    for (let i = 0; i < v.taillightMeshes.length; i++) {
      const tl = v.taillightMeshes[i];
      tl.userData.lightBroken = false;
      if (tl.userData.origMaterial) tl.material = tl.userData.origMaterial as THREE.Material;
    }
    for (let i = 0; i < v.bulletHoleDecals.length; i++) {
      v.group.remove(v.bulletHoleDecals[i]);
    }
    v.bulletHoleDecals.length = 0;
  }

  public applyDamageImpact(
    vehicle: VehicleActor,
    worldPoint: THREE.Vector3,
    worldInwardDir: THREE.Vector3,
    impactSpeedMs: number,
  ): CrashImpactSummary | null {
    if (vehicle.destroyed || vehicle.kind === 'digital_bike' || vehicle.kind === 'electric_scooter' || vehicle.kind === 'future_bike') return null;
    _scratchVelWorld.set(
      -Math.sin(vehicle.yaw) * vehicle.speed,
      0,
      -Math.cos(vehicle.yaw) * vehicle.speed,
    );
    const summary = applyVehicleCrashImpact(
      vehicle.crashState,
      worldPoint,
      worldInwardDir,
      impactSpeedMs,
      _scratchVelWorld,
      this.detachedHoodPool,
    );
    if (summary.shatterWindshield && vehicle.glassPanes.length > 0) {
      this.hitVehiclePart(vehicle, vehicle.glassPanes[0].mesh, 38);
    }
    return summary;
  }

  public stepLocalDriven(
    vehicle: VehicleActor,
    input: VehicleInputState,
    dt: number,
    groundHeightAt: (x: number, z: number, currentY?: number) => number,
    colliders: ColliderBox[],
    mapBounds: { minX: number; maxX: number; minZ: number; maxZ: number },
    extraColliders: readonly SimColliderBox[] = [],
    colliderGrid?: ColliderSpatialGrid | null,
    elapsedSec?: number,
    dynamicColliders: readonly ColliderBox[] = [],
  ): VehicleDriveStepResult {
    _scratchStepResult.collided = false;
    _scratchStepResult.impactSpeedMs = 0;
    _scratchStepResult.crashSummary = null;
    if (vehicle.destroyed) return _scratchStepResult;
    const spec = vehicle.spec;

    stepMansionVisualMechanisms(vehicle, dt, elapsedSec ?? 0);
    if (vehicle.mansionState.isMansionExclusive) {
      const spdKmh = Math.abs(vehicle.speed) * 3.6;
      if (
        vehicle.mansionState.engineRunning &&
        (vehicle.backfireCooldown ?? 0) <= 0 &&
        ((input.throttle > 0.5 && spdKmh > 38 && Math.random() < dt * 1.1) ||
          (Math.abs(input.throttle) < 0.08 && spdKmh > 52 && Math.random() < dt * 2.2))
      ) {
        vehicle.backfireTimer = 0.28;
        vehicle.backfireCooldown = 1.4;
        soundEngine.playExhaustBackfire(spdKmh, 0);
      }
    }

    const engineReady = canVehicleMove(vehicle.mansionState);
    const effectiveThrottle = engineReady ? input.throttle : 0;

    if (spec.isHelicopter) {
      vehicle.mansionState.rotorRpm = Math.min(1, vehicle.mansionState.rotorRpm + dt * 0.72);
      const canLift = vehicle.mansionState.rotorRpm > 0.32;
      const targetSpd =
        effectiveThrottle > 0.05
          ? effectiveThrottle * spec.maxSpeed
          : effectiveThrottle < -0.05
            ? effectiveThrottle * spec.reverseSpeed
            : 0;
      vehicle.speed = THREE.MathUtils.lerp(vehicle.speed, targetSpd, Math.min(1, dt * 2.8));
      vehicle.yaw -= input.steer * spec.turnRate * dt;

      const fwdX = -Math.sin(vehicle.yaw);
      const fwdZ = -Math.cos(vehicle.yaw);
      let nextX = THREE.MathUtils.clamp(vehicle.position.x + fwdX * vehicle.speed * dt, mapBounds.minX, mapBounds.maxX);
      let nextZ = THREE.MathUtils.clamp(vehicle.position.z + fwdZ * vehicle.speed * dt, mapBounds.minZ, mapBounds.maxZ);

      const floorAtDest = getSurfaceAlignedGroundY(
        nextX,
        nextZ,
        groundHeightAt(nextX, nextZ, vehicle.position.y),
      );
      if (input.ascend && canLift) {
        vehicle.vertVel = THREE.MathUtils.lerp(vehicle.vertVel, 14.5, Math.min(1, dt * 4.5));
      } else if (input.descend) {
        vehicle.vertVel = THREE.MathUtils.lerp(vehicle.vertVel, -13.5, Math.min(1, dt * 5.0));
      } else {
        const airborne = vehicle.position.y > floorAtDest + 0.35;
        vehicle.vertVel = THREE.MathUtils.lerp(vehicle.vertVel, airborne ? -0.35 : 0, Math.min(1, dt * 4.2));
      }
      let nextY = vehicle.position.y + vehicle.vertVel * dt;
      if (nextY <= floorAtDest) {
        nextY = floorAtDest;
        vehicle.vertVel = Math.max(0, vehicle.vertVel);
      }
      nextY = Math.min(floorAtDest + 160, nextY);

      const radius = 1.95;
      const boxRes = { x: nextX, z: nextZ, hitNormalX: 0, hitNormalZ: 0, collided: false };
      const resolveHeliBox = (c: ColliderBox) => {
        if (resolveVehicleBoxCollider(nextX, nextZ, nextY, radius, 2.4, c, boxRes)) {
          nextX = boxRes.x;
          nextZ = boxRes.z;
          vehicle.speed *= 0.45;
          _scratchStepResult.collided = true;
        }
      };
      if (colliderGrid) {
        forEachColliderInBounds(
          colliderGrid,
          nextX - radius - 1,
          nextZ - radius - 1,
          nextX + radius + 1,
          nextZ + radius + 1,
          (idx) => resolveHeliBox(colliders[idx]),
        );
      } else {
        for (let i = 0; i < colliders.length; i++) resolveHeliBox(colliders[i]);
      }
      for (let i = 0; i < dynamicColliders.length; i++) {
        resolveHeliBox(dynamicColliders[i]);
      }

      vehicle.position.set(nextX, nextY, nextZ);
      const isAirborne = nextY > floorAtDest + 0.35;
      const targetPitch = isAirborne ? -THREE.MathUtils.clamp(vehicle.speed / spec.maxSpeed, -0.5, 1) * 0.22 : 0;
      const targetRoll = isAirborne ? -input.steer * 0.22 : 0;
      vehicle.pitch = THREE.MathUtils.lerp(vehicle.pitch, targetPitch, Math.min(1, dt * 6));
      vehicle.roll = THREE.MathUtils.lerp(vehicle.roll, targetRoll, Math.min(1, dt * 6));

      if (vehicle.mainRotor) vehicle.mainRotor.rotation.y += dt * (4 + vehicle.mansionState.rotorRpm * 24);
      if (vehicle.auxRotors && vehicle.auxRotors.length > 0) {
        const spin = dt * (5 + vehicle.mansionState.rotorRpm * 26);
        for (let ai = 0; ai < vehicle.auxRotors.length; ai++) {
          vehicle.auxRotors[ai].rotation.y += ai % 2 === 0 ? spin : -spin;
        }
      }
      if (vehicle.hoverThrusters && vehicle.hoverThrusters.length > 0) {
        const pulse = 0.85 + Math.sin((elapsedSec ?? 0) * 18) * 0.25;
        for (let ti = 0; ti < vehicle.hoverThrusters.length; ti++) {
          vehicle.hoverThrusters[ti].scale.set(1, pulse, 1);
        }
      }
      if (vehicle.tailRotor) vehicle.tailRotor.rotation.x += dt * (5 + vehicle.mansionState.rotorRpm * 28);

      vehicle.group.position.copy(vehicle.position);
      vehicle.group.rotation.order = 'YXZ';
      vehicle.group.rotation.y = vehicle.yaw;
      vehicle.group.rotation.x = vehicle.pitch;
      vehicle.group.rotation.z = vehicle.roll;
      return _scratchStepResult;
    }

    let puncturedCount = 0;
    let leftPunctures = 0;
    let rightPunctures = 0;
    for (let wi = 0; wi < vehicle.puncturedWheels.length; wi++) {
      if (vehicle.puncturedWheels[wi]) {
        puncturedCount++;
        const s = vehicle.wheelSides[wi] ?? 0;
        if (s < 0) leftPunctures++;
        else if (s > 0) rightPunctures++;
      }
    }
    const tireSpeedScale = Math.max(0.42, 1 - puncturedCount * 0.16);

    const speedNorm = Math.min(1, Math.abs(vehicle.speed) / Math.max(4, spec.maxSpeed * 0.44));
    const progressiveTorque = 0.24 + 0.76 * speedNorm;
    if (effectiveThrottle < -0.04) {
      if (vehicle.speed > 1.2) {
        vehicle.speed = THREE.MathUtils.lerp(vehicle.speed, 0, Math.min(1, dt * 6.5));
      } else {
        const target = effectiveThrottle * spec.reverseSpeed * tireSpeedScale;
        vehicle.speed = THREE.MathUtils.lerp(vehicle.speed, target, Math.min(1, dt * (spec.accel / 7.8) * progressiveTorque));
      }
    } else if (effectiveThrottle > 0.04) {
      if (vehicle.speed < -1.2) {
        vehicle.speed = THREE.MathUtils.lerp(vehicle.speed, 0, Math.min(1, dt * 6.5));
      } else {
        const target = effectiveThrottle * spec.maxSpeed * tireSpeedScale;
        vehicle.speed = THREE.MathUtils.lerp(vehicle.speed, target, Math.min(1, dt * (spec.accel / 8.5) * progressiveTorque));
      }
    } else {
      vehicle.speed = THREE.MathUtils.lerp(vehicle.speed, 0, Math.min(1, dt * 2.6));
    }

    const speedSign = vehicle.speed >= -0.15 ? 1 : -1;
    const activeMoveSteer = Math.abs(input.throttle) > 0.05 ? 0.42 : 0;
    const steerAuthority = Math.max(activeMoveSteer, Math.min(1, Math.abs(vehicle.speed) / 3.2));
    vehicle.yaw -= input.steer * spec.turnRate * steerAuthority * speedSign * dt;
    if (puncturedCount > 0 && Math.abs(vehicle.speed) > 1.2) {
      vehicle.wobblePhase += dt * (9 + Math.abs(vehicle.speed) * 0.7);
      const sidePull = (leftPunctures - rightPunctures) * 0.24;
      const shimmy = Math.sin(vehicle.wobblePhase) * 0.11 * Math.min(2, puncturedCount);
      vehicle.yaw += (sidePull + shimmy) * dt * Math.min(1, Math.abs(vehicle.speed) / 7);
    }

    const preImpactSpeed = vehicle.speed;
    const absPreImpactSpeed = Math.abs(preImpactSpeed);
    const fwdX = -Math.sin(vehicle.yaw);
    const fwdZ = -Math.cos(vehicle.yaw);
    const nextX = THREE.MathUtils.clamp(vehicle.position.x + fwdX * vehicle.speed * dt, mapBounds.minX, mapBounds.maxX);
    const nextZ = THREE.MathUtils.clamp(vehicle.position.z + fwdZ * vehicle.speed * dt, mapBounds.minZ, mapBounds.maxZ);

    let finalX = nextX;
    let finalZ = nextZ;
    const isTwoWheeler = vehicle.kind === 'digital_bike' || vehicle.kind === 'electric_scooter' || vehicle.kind === 'future_bike';
    const radius = vehicle.kind === 'electric_scooter' ? 0.55 : (vehicle.kind === 'digital_bike' || vehicle.kind === 'future_bike') ? 0.85 : Math.max(1.38, spec.bodyW * 0.74);
    const curGy = groundHeightAt(finalX, finalZ, vehicle.position.y);
    let hitNormalX = -fwdX;
    let hitNormalZ = -fwdZ;

    const boxRes = { x: finalX, z: finalZ, hitNormalX: -fwdX, hitNormalZ: -fwdZ, collided: false };
    const resolveStaticBox = (c: ColliderBox) => {
      if (resolveVehicleBoxCollider(finalX, finalZ, curGy, radius, 2.2, c, boxRes)) {
        finalX = boxRes.x;
        finalZ = boxRes.z;
        hitNormalX = boxRes.hitNormalX;
        hitNormalZ = boxRes.hitNormalZ;
        _scratchStepResult.collided = true;
        vehicle.speed *= 0.4;
      }
    };

    if (colliderGrid) {
      forEachColliderInBounds(
        colliderGrid,
        finalX - radius - 1,
        finalZ - radius - 1,
        finalX + radius + 1,
        finalZ + radius + 1,
        (idx) => resolveStaticBox(colliders[idx]),
      );
    } else {
      for (let i = 0; i < colliders.length; i++) {
        resolveStaticBox(colliders[i]);
      }
    }
    for (let i = 0; i < dynamicColliders.length; i++) {
      resolveStaticBox(dynamicColliders[i]);
    }

    if (extraColliders.length > 0) {
      const preExtraX = finalX;
      const preExtraZ = finalZ;
      const vehRes = resolveCircleColliders2D(finalX, vehicle.position.y, finalZ, radius, 2.0, extraColliders);
      if (vehRes.collided) {
        finalX = vehRes.x;
        finalZ = vehRes.z;
        const dx = finalX - preExtraX;
        const dz = finalZ - preExtraZ;
        const dLen = Math.hypot(dx, dz);
        if (dLen > 0.001) {
          hitNormalX = dx / dLen;
          hitNormalZ = dz / dLen;
        }
        _scratchStepResult.collided = true;
        vehicle.speed *= 0.45;
      }
    }

    const rawNextY = getSurfaceAlignedGroundY(
      finalX,
      finalZ,
      groundHeightAt(finalX, finalZ, vehicle.position.y),
    );
    const nextY = rawNextY - Math.min(0.12, puncturedCount * 0.045);
    if (rawNextY < -2.35) {
      vehicle.speed *= 0.9;
    }

    vehicle.position.set(finalX, nextY, finalZ);

    if (_scratchStepResult.collided && absPreImpactSpeed >= 5.0) {
      _scratchStepResult.impactSpeedMs = absPreImpactSpeed;
      _scratchImpactPt.set(
        finalX - hitNormalX * (radius * 0.92),
        nextY + (isTwoWheeler ? 0.58 : 0.72),
        finalZ - hitNormalZ * (radius * 0.92),
      );
      _scratchStepResult.impactPoint.copy(_scratchImpactPt);
      _scratchStepResult.impactNormal.set(hitNormalX, 0, hitNormalZ);
      _scratchImpactDir.set(hitNormalX, 0.14, hitNormalZ).normalize();
      _scratchVelWorld.set(fwdX * preImpactSpeed, 0, fwdZ * preImpactSpeed);

      if (!isTwoWheeler) {
        const crashRes = applyVehicleCrashImpact(
          vehicle.crashState,
          _scratchImpactPt,
          _scratchImpactDir,
          absPreImpactSpeed,
          _scratchVelWorld,
          this.detachedHoodPool,
        );
        _scratchStepResult.crashSummary = crashRes;
        if (crashRes.shatterWindshield && vehicle.glassPanes.length > 0) {
          this.hitVehiclePart(vehicle, vehicle.glassPanes[0].mesh, 38);
        }
        vehicle.pitch = THREE.MathUtils.clamp(vehicle.pitch - 0.09, -0.25, 0.25);
        vehicle.hp = Math.max(25, vehicle.hp - Math.round(absPreImpactSpeed * 1.35));
      } else {
        vehicle.hp = Math.max(20, vehicle.hp - Math.round(absPreImpactSpeed * 1.15));
      }
    }

    const hFwd = groundHeightAt(finalX + fwdX * 1.4, finalZ + fwdZ * 1.4, nextY);
    const hBack = groundHeightAt(finalX - fwdX * 1.4, finalZ - fwdZ * 1.4, nextY);
    const slopePitch = Math.atan2(hFwd - hBack, 2.8);
    const flatRollBias = (rightPunctures - leftPunctures) * 0.045;
    vehicle.pitch = THREE.MathUtils.lerp(vehicle.pitch, slopePitch, Math.min(1, dt * 8));
    vehicle.roll = THREE.MathUtils.lerp(
      vehicle.roll,
      (isTwoWheeler ? 0 : -input.steer * steerAuthority * 0.09) + flatRollBias,
      Math.min(1, dt * 8),
    );

    if (isTwoWheeler) {
      const speedNormBike = Math.min(1, Math.abs(vehicle.speed) / 14);
      const targetSteer = -input.steer * (vehicle.kind === 'electric_scooter' ? 0.42 : 0.36);
      const targetLean = -input.steer * (vehicle.kind === 'electric_scooter' ? 0.08 + speedNormBike * 0.14 : 0.14 + speedNormBike * 0.24);
      vehicle.bikeSteer = THREE.MathUtils.lerp(vehicle.bikeSteer ?? 0, targetSteer, Math.min(1, dt * 10));
      vehicle.bikeLean = THREE.MathUtils.lerp(vehicle.bikeLean ?? 0, targetLean, Math.min(1, dt * 9));
      if (vehicle.steerPivot) vehicle.steerPivot.rotation.y = vehicle.bikeSteer;
      if (vehicle.leanGroup) vehicle.leanGroup.rotation.z = vehicle.bikeLean;
    } else {
      if (vehicle.steerPivot) {
        vehicle.steerPivot.rotation.z = THREE.MathUtils.lerp(
          vehicle.steerPivot.rotation.z,
          -input.steer * 0.72,
          Math.min(1, dt * 11),
        );
      }
      if (vehicle.frontWheelSteerPivots && vehicle.frontWheelSteerPivots.length > 0) {
        const targetFrontSteer = -input.steer * 0.42;
        const steerStep = Math.min(1, dt * 11);
        for (let fi = 0; fi < vehicle.frontWheelSteerPivots.length; fi++) {
          const fp = vehicle.frontWheelSteerPivots[fi];
          fp.rotation.y = THREE.MathUtils.lerp(fp.rotation.y, targetFrontSteer, steerStep);
        }
      }
      stepVehicleLeftDoor(vehicle, dt, Math.abs(vehicle.speed) > 1.2 ? 1.55 : 0.95);
      stepVehicleCrashPhysics(vehicle.crashState, vehicle.speed, dt, elapsedSec);
    }

    if (vehicle.dashEntry) {
      vehicle.dashEntry.liveValue = vehicle.speed * 3.6;
      vehicle.dashEntry.hpValue = Math.max(0, Math.round(vehicle.hp));
      vehicle.dashEntry.maxHpValue = vehicle.maxHp;
    }

    if (vehicle.hoverThrusters && vehicle.hoverThrusters.length > 0) {
      const pulse = 0.85 + Math.sin((elapsedSec ?? 0) * 18) * 0.22;
      for (let ti = 0; ti < vehicle.hoverThrusters.length; ti++) {
        vehicle.hoverThrusters[ti].scale.set(1, pulse, 1);
      }
    }

    const wheelSpinMul =
      vehicle.kind === 'electric_scooter'
        ? 4.4
        : vehicle.kind === 'digital_bike' || vehicle.kind === 'future_bike'
          ? 2.4
          : 2.2;
    for (let wi = 0; wi < vehicle.wheels.length; wi++) {
      vehicle.wheels[wi].rotation.x -= vehicle.speed * dt * wheelSpinMul;
    }

    vehicle.group.position.copy(vehicle.position);
    vehicle.group.rotation.order = 'YXZ';
    vehicle.group.rotation.y = vehicle.yaw;
    vehicle.group.rotation.x = vehicle.pitch;
    vehicle.group.rotation.z = vehicle.roll;

    return _scratchStepResult;
  }

  public updateDisplaysAudio(
    listenerPos: { x: number; y: number; z: number },
    activeVehicleId: string | null,
    globalMuted: boolean,
  ) {
    this.displays.updateSpatialAudio(listenerPos, activeVehicleId, globalMuted);
  }

  public updateAmbient(
    dt: number,
    localDrivenId: string | null,
    elapsedSec = 0,
    groundHeightAt?: (x: number, z: number, curY?: number) => number,
    colliders?: ColliderBox[],
    mapBounds?: { minX: number; maxX: number; minZ: number; maxZ: number },
    extraColliders: readonly SimColliderBox[] = [],
    colliderGrid?: ColliderSpatialGrid | null,
    cameraPos?: THREE.Vector3 | null,
    maxVisibleDist = 420,
    dynamicColliders: readonly ColliderBox[] = [],
    graphicsQuality: GraphicsQuality = 'high',
  ) {
    const perfScale =
      graphicsQuality === 'low' ? 2.6 : graphicsQuality === 'medium' ? 1.8 : this.isSoftwareGl ? 1.5 : 1;
    this.displays.update(elapsedSec, dt, cameraPos, localDrivenId, perfScale, graphicsQuality);
    if (groundHeightAt) {
      this.detachedHoodPool.step(dt, groundHeightAt);
    }
    const maxVisDistSq = maxVisibleDist * maxVisibleDist;
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.id === localDrivenId) {
        v.group.visible = true;
        continue;
      }

      const isMovingOrAirborne =
        (!v.destroyed && Math.abs(v.speed) > 0.12) ||
        Math.abs(v.vertVel) > 0.05 ||
        (v.spec.isHelicopter && v.mansionState.rotorRpm > 0.01);

      if (cameraPos && !isMovingOrAirborne) {
        const dx = v.position.x - cameraPos.x;
        const dz = v.position.z - cameraPos.z;
        const inRange = dx * dx + dz * dz <= maxVisDistSq;
        v.group.visible = inRange;
        if (!inRange) {
          continue;
        }
      } else {
        v.group.visible = true;
      }

      let isCoasting = false;
      if (!v.destroyed && Math.abs(v.speed) > 0.12 && groundHeightAt) {
        isCoasting = true;
        const preSpeed = v.speed;
        const fwdX = -Math.sin(v.yaw);
        const fwdZ = -Math.cos(v.yaw);
        let finalX = v.position.x + fwdX * v.speed * dt;
        let finalZ = v.position.z + fwdZ * v.speed * dt;
        if (mapBounds) {
          finalX = THREE.MathUtils.clamp(finalX, mapBounds.minX, mapBounds.maxX);
          finalZ = THREE.MathUtils.clamp(finalZ, mapBounds.minZ, mapBounds.maxZ);
        }

        const radius =
          v.kind === 'electric_scooter' ? 0.55 : v.kind === 'digital_bike' ? 0.85 : Math.max(1.38, v.spec.bodyW * 0.74);
        const curGy = groundHeightAt(finalX, finalZ, v.position.y);
        let collided = false;
        let hitNormalX = -fwdX;
        let hitNormalZ = -fwdZ;

        const boxRes = { x: finalX, z: finalZ, hitNormalX: -fwdX, hitNormalZ: -fwdZ, collided: false };
        const resolveBox = (c: ColliderBox) => {
          if (resolveVehicleBoxCollider(finalX, finalZ, curGy, radius, 2.2, c, boxRes)) {
            finalX = boxRes.x;
            finalZ = boxRes.z;
            hitNormalX = boxRes.hitNormalX;
            hitNormalZ = boxRes.hitNormalZ;
            collided = true;
          }
        };

        if (colliders) {
          if (colliderGrid) {
            forEachColliderInBounds(
              colliderGrid,
              finalX - radius - 1,
              finalZ - radius - 1,
              finalX + radius + 1,
              finalZ + radius + 1,
              (idx) => resolveBox(colliders[idx]),
            );
          } else {
            for (let ci = 0; ci < colliders.length; ci++) {
              resolveBox(colliders[ci]);
            }
          }
        }
        for (let di = 0; di < dynamicColliders.length; di++) {
          resolveBox(dynamicColliders[di]);
        }

        if (extraColliders.length > 0) {
          const vehRes = resolveCircleColliders2D(finalX, v.position.y, finalZ, radius, 2.0, extraColliders);
          if (vehRes.collided) {
            finalX = vehRes.x;
            finalZ = vehRes.z;
            collided = true;
          }
        }

        const nextY = getSurfaceAlignedGroundY(
          finalX,
          finalZ,
          groundHeightAt(finalX, finalZ, v.position.y),
        );
        v.position.set(finalX, nextY, finalZ);
        const hFwd = groundHeightAt(finalX + fwdX * 1.4, finalZ + fwdZ * 1.4, nextY);
        const hBack = groundHeightAt(finalX - fwdX * 1.4, finalZ - fwdZ * 1.4, nextY);
        v.pitch = THREE.MathUtils.lerp(v.pitch, Math.atan2(hFwd - hBack, 2.8), Math.min(1, dt * 8));

        const spinFactor = v.kind === 'electric_scooter' ? 4.4 : v.kind === 'digital_bike' ? 2.4 : 2.2;
        for (let wi = 0; wi < v.wheels.length; wi++) {
          v.wheels[wi].rotation.x -= v.speed * dt * spinFactor;
        }

        if (collided) {
          const absImpact = Math.abs(preSpeed);
          v.speed *= 0.32;
          if (absImpact >= 5.0 && v.kind !== 'digital_bike' && v.kind !== 'electric_scooter') {
            _scratchImpactPt.set(finalX - hitNormalX * radius, nextY + 0.72, finalZ - hitNormalZ * radius);
            _scratchImpactDir.set(hitNormalX, 0.14, hitNormalZ).normalize();
            this.applyDamageImpact(v, _scratchImpactPt, _scratchImpactDir, absImpact);
          }
        } else {
          v.speed *= Math.exp(-0.82 * dt);
        }
        if (Math.abs(v.speed) <= 0.14) v.speed = 0;
      }

      if (v.spec.isHelicopter) {
        v.mansionState.rotorRpm = Math.max(0, v.mansionState.rotorRpm - dt * 0.38);
        if (v.mainRotor && v.mansionState.rotorRpm > 0.01) {
          v.mainRotor.rotation.y += dt * v.mansionState.rotorRpm * 24;
        }
        if (v.auxRotors && v.auxRotors.length > 0 && v.mansionState.rotorRpm > 0.01) {
          const spin = dt * v.mansionState.rotorRpm * 26;
          for (let ai = 0; ai < v.auxRotors.length; ai++) {
            v.auxRotors[ai].rotation.y += ai % 2 === 0 ? spin : -spin;
          }
        }
        if (v.tailRotor && v.mansionState.rotorRpm > 0.01) {
          v.tailRotor.rotation.x += dt * v.mansionState.rotorRpm * 28;
        }
        if (groundHeightAt) {
          const padGy = getSurfaceAlignedGroundY(
            v.position.x,
            v.position.z,
            groundHeightAt(v.position.x, v.position.z, v.position.y),
          );
          if (v.position.y > padGy + 0.05) {
            v.vertVel = Math.max(-9.5, v.vertVel - 6.5 * dt);
            v.position.y = Math.max(padGy, v.position.y + v.vertVel * dt);
          } else {
            v.position.y = padGy;
            v.vertVel = 0;
            v.pitch = THREE.MathUtils.lerp(v.pitch, 0, Math.min(1, dt * 6));
            v.roll = THREE.MathUtils.lerp(v.roll, 0, Math.min(1, dt * 6));
          }
        }
      }

      stepMansionVisualMechanisms(v, dt, elapsedSec);
      if ((v.kind === 'digital_bike' || v.kind === 'electric_scooter' || v.kind === 'future_bike') && v.leanGroup && !v.driverId) {
        const targetLean = v.kind === 'electric_scooter' ? 0.02 : Math.abs(v.speed) > 1.0 ? 0.04 : 0.08;
        v.leanGroup.rotation.z = THREE.MathUtils.lerp(v.leanGroup.rotation.z, targetLean, Math.min(1, dt * 4));
      }
      stepVehicleLeftDoor(v, dt, 0.92);
      stepVehicleCrashPhysics(v.crashState, v.speed, dt, elapsedSec);
      if (isCoasting) {
        v.group.position.copy(v.position);
      } else {
        v.group.position.lerp(v.position, Math.min(1, dt * 14));
      }
      v.group.rotation.order = 'YXZ';
      v.group.rotation.y = v.yaw;
      v.group.rotation.x = v.pitch;
      v.group.rotation.z = v.roll;
    }
  }

  public markDestroyed(v: VehicleActor, groundHeightAt?: (x: number, z: number) => number) {
    if (v.destroyed) return;
    v.destroyed = true;
    v.hp = 0;
    v.speed = 0;
    v.vertVel = 0;
    v.driverId = null;

    if (groundHeightAt) {
      const gy = groundHeightAt(v.position.x, v.position.z);
      if (v.position.y > gy + 0.15) {
        v.position.y = gy;
      }
    }
    v.roll = 0.07;
    v.pitch = -0.05;
    v.group.position.copy(v.position);
    v.group.rotation.order = 'YXZ';
    v.group.rotation.y = v.yaw;
    v.group.rotation.x = v.pitch;
    v.group.rotation.z = v.roll;

    const charredMat = new THREE.MeshStandardMaterial({
      color: 0x1c1e22,
      roughness: 0.94,
      metalness: 0.18,
    });
    v.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.material = charredMat;
      }
    });
  }

  public findNearestMansionRemoteTarget(playerPos: THREE.Vector3, maxDist = 8.5): VehicleActor | null {
    let best: VehicleActor | null = null;
    let bestDist = maxDist;
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      const d = Math.hypot(v.position.x - playerPos.x, v.position.z - playerPos.z);
      if (Math.abs(v.position.y - playerPos.y) > 4.5) continue;
      if (canShowCarRemote(v.mansionState, v.driverId !== null, v.destroyed, d, bestDist)) {
        best = v;
        bestDist = d;
      }
    }
    return best;
  }

  public buildHudState(
    activeVehicle: VehicleActor | null,
    playerPos: THREE.Vector3,
    groundHeightAt: (x: number, z: number, curY?: number) => number,
    cameraMode: VehicleCameraMode = 'outer',
    blockedReason?: string | null,
  ): VehicleHudState {
    if (activeVehicle) {
      const gy = groundHeightAt(activeVehicle.position.x, activeVehicle.position.z, activeVehicle.position.y);
      const speedKmh = Math.round(Math.abs(activeVehicle.speed) * 3.6);
      const gear =
        activeVehicle.speed < -0.35
          ? 'R'
          : Math.abs(activeVehicle.speed) <= 0.35
            ? 'N'
            : speedKmh < 24
              ? '1'
              : speedKmh < 48
                ? '2'
                : speedKmh < 78
                  ? '3'
                  : speedKmh < 110
                    ? '4'
                    : '5';
      const ms = activeVehicle.mansionState;
      return {
        inVehicle: true,
        vehicleId: activeVehicle.id,
        vehicleKind: activeVehicle.kind,
        vehicleName: activeVehicle.spec.name,
        speedKmh,
        gear,
        health: Math.max(0, Math.round(activeVehicle.hp)),
        maxHealth: activeVehicle.maxHp,
        altitude: Math.max(0, Math.round(activeVehicle.position.y - gy)),
        crashStage: activeVehicle.crashState?.stage ?? 0,
        cameraMode,
        nearbyVehicleId: null,
        nearbyVehicleName: null,
        nearbyVehicleKind: null,
        nearbyHijackVehicle: null,
        hasMountedGun: Boolean(activeVehicle.turretGroup),
        mansion: ms.isMansionExclusive
          ? {
              nearbyRemote: null,
              active: {
                isMansionExclusive: ms.isMansionExclusive,
                isHelicopter: ms.isHelicopter,
                locked: ms.locked,
                engineRunning: ms.engineRunning,
                cranking: ms.engineStartTimer > 0,
                doorsOpen: ms.doorTargetL > 0.5 || ms.doorOpenL > 0.5,
                windowOpenFL: ms.windowTargetFL,
                windowOpenFR: ms.windowTargetFR,
                windowOpenRL: ms.windowTargetRL,
                windowOpenRR: ms.windowTargetRR,
                headlightsOn: ms.headlightsOn,
                rotorRpm: ms.rotorRpm,
              },
              blockedReason: blockedReason ?? null,
            }
          : undefined,
      };
    }

    const nearby = this.findNearestAvailable(playerPos, 5.6);
    const remoteTarget = this.findNearestMansionRemoteTarget(playerPos, 8.5);
    return {
      inVehicle: false,
      vehicleId: null,
      vehicleKind: null,
      vehicleName: null,
      speedKmh: 0,
      gear: 'N',
      health: 0,
      maxHealth: 0,
      altitude: 0,
      crashStage: 0,
      cameraMode,
      nearbyVehicleId: nearby?.id ?? null,
      nearbyVehicleName: nearby?.spec.name ?? null,
      nearbyVehicleKind: nearby?.kind ?? null,
      nearbyHijackVehicle: null,
      hasMountedGun: false,
      mansion:
        remoteTarget || blockedReason
          ? {
              nearbyRemote: remoteTarget
                ? {
                    vehicleId: remoteTarget.id,
                    vehicleName: remoteTarget.spec.name,
                    locked: remoteTarget.mansionState.locked,
                    doorsOpen: remoteTarget.mansionState.doorTargetL > 0.5,
                    distanceMeters: Number(
                      Math.hypot(
                        remoteTarget.position.x - playerPos.x,
                        remoteTarget.position.z - playerPos.z,
                      ).toFixed(1),
                    ),
                  }
                : null,
              active: null,
              blockedReason: blockedReason ?? null,
            }
          : undefined,
    };
  }
}
