import * as THREE from 'three';
import { BIKE_STYLES, GraphicsQuality, type VehicleSpawnSpec } from '../types';
import {
  addCollider,
  buildExplosiveBarrel,
  type BarrelActor,
  type BreakableGlassPane,
  type BuiltArena,
  type ColliderBox,
  type CoverNode,
  type DoorwayTrigger,
  type MansionSeatSpot,
  type RampSurface,
  type SupplyCrateActor,
  type WorldInteractable,
} from './arena';
import { DigitalDisplayManager } from './digitalDisplays';
import { instantiateWorldGlb } from './glbWorldLoader';
import { MANSION_HELIPAD_COORDS, SPACEPORT_HELIPAD_COORDS, shouldFlattenNorthExpansion } from './mansionSystems';
import { disposeObject3DResources, MaterialLibrary } from './models';
import { BAY_CITY_AVENUE_X, BAY_CITY_AVENUE_Z, getBayCityCoastHeight, isOnBayCityRoad } from './newCityDistrict';
import { getGrandEastCityGroundHeight, isOnGrandEastRoad } from './grandEastCity';
import { getGrandWestCityGroundHeight, isOnGrandWestRoad } from './grandWestCity';
import { createAtmosphericSkyDome, createRealisticWater, type RealisticWaterSystem } from './realisticWorld';
import {
  SCIENCE_DOMES_CATALOG,
  createInitialScienceDistrictState,
  isInScienceDistrictZone,
  isOnScienceDistrictRoad,
  updateOnDemandInteriorLoading,
  type ScienceDistrictSimulationState,
  type ScienceDomeId,
  type ScienceLabDepartmentId,
} from './scienceDistrictSystems';
import type { ScienceDistrictController } from './scienceDistrictWorld';
import { SimulatorNpcManager, type MallNavData, type MegaWorldEnvironmentData } from './simulatorNpcs';
import { createElevatorState, type GangBossStyleId } from './simulatorSystems';
import {
  SMART_CITY_CONTROL_TERMINALS,
  SMART_CITY_REPAIR_STATIONS,
  applySmartCityCommand,
  createInitialSmartCityState,
  isOnSmartCityRoad,
  repairAllSmartCityUnits,
  stepSmartCityState,
  type SmartCityCommand,
  type SmartCitySimulationState,
} from './smartCitySystems';
import type { SmartCityWorldController } from './smartCityWorld';
import { getMansionPoolBedDepth } from './swimmingPhysics';
import { ProceduralTextureSet } from './textures';
import { shiftCoord, REORG_WORLD_BOUNDS, WORLD_DISTRICT_SHIFTS, type DistrictKey } from './worldDistrictLayout';
import { WorldStreamingController } from './worldStreaming';
import { WorldWildlifeController } from './worldWildlifeProps';

const AVENUE_X = [-140, 0, 140];
const AVENUE_Z = [-140, 0, 140];
const SEINE_RIVER_Z = 166;
const SEINE_HALF_W = 11;

const ALL_MALL_FOOTPRINTS: ReadonlyArray<{ cx: number; cz: number; hw: number; hd: number }> = [
  { cx: -44, cz: -36, hw: 29, hd: 20 },
  { cx: -184, cz: -96, hw: 29, hd: 20 },
  { cx: 188, cz: -44, hw: 29, hd: 20 },
  { cx: -184, cz: 88, hw: 29, hd: 20 },
  { cx: 68, cz: 188, hw: 29, hd: 20 },
  { cx: 315, cz: 42, hw: 29, hd: 20 },
  { cx: 1092, cz: -212, hw: 29, hd: 20 },
  { cx: 875, cz: -212, hw: 26, hd: 24 },
  { cx: -580, cz: 224, hw: 29, hd: 20 },
  { cx: -842, cz: 224, hw: 26, hd: 24 },
  { cx: 315, cz: -102, hw: 18, hd: 14 },
  { cx: 26, cz: 34, hw: 16, hd: 20 },
  { cx: 395, cz: 36, hw: 19, hd: 13 },
  { cx: 958, cz: 232, hw: 162, hd: 68 },
];

export function isInsidePavedBuildingPad(x: number, z: number, pad = 0): boolean {
  for (let i = 0; i < ALL_MALL_FOOTPRINTS.length; i++) {
    const m = ALL_MALL_FOOTPRINTS[i];
    if (Math.abs(x - m.cx) <= m.hw + pad && Math.abs(z - m.cz) <= m.hd + pad) {
      return true;
    }
  }
  return false;
}

export function isOnMegaRoad(x: number, z: number): boolean {
  if (isOnSmartCityRoad(x, z)) return true;
  if (isOnScienceDistrictRoad(x, z)) return true;
  if (isOnBayCityRoad(x, z)) return true;
  if (isOnGrandEastRoad(x, z)) return true;
  if (isOnGrandWestRoad(x, z)) return true;
  for (let i = 0; i < AVENUE_X.length; i++) {
    if (Math.abs(x - AVENUE_X[i]) < 7.2 && Math.abs(z) < 265) return true;
  }
  for (let i = 0; i < AVENUE_Z.length; i++) {
    if (Math.abs(z - AVENUE_Z[i]) < 7.2 && Math.abs(x) < 265) return true;
  }
  if (Math.abs(Math.abs(x) - 208) < 5.6 && Math.abs(z) < 214) return true;
  if (Math.abs(Math.abs(z) - 208) < 5.6 && Math.abs(x) < 214) return true;
  if (Math.abs(z - 36) < 5.4 && x >= 140 && x <= 192) return true;
  if (Math.abs(z - 60) < 5.2 && x >= 52 && x <= 140) return true;
  if (Math.abs(x - 58) < 5.2 && z >= 0 && z <= 140) return true;
  if (Math.abs(x - 188) < 5.4 && z >= -208 && z <= -140) return true;
  if (Math.abs(x - 192) < 5.4 && z >= 140 && z <= 208) return true;
  if (Math.abs(x) < 7.2 && z <= -208 && z >= -248) return true;
  return false;
}

export function getSnowMountainHeight(x: number, z: number): number {
  if (x > -154 || z > -154 || x < -265 || z < -265) return 0;
  const distFromRoadX = Math.max(0, -154 - x);
  const distFromRoadZ = Math.max(0, -154 - z);
  const edgeBlend = Math.min(1, distFromRoadX / 18) * Math.min(1, distFromRoadZ / 18);
  const peakFactor = THREE.MathUtils.clamp((-168 - z) / 88, 0, 1);
  const ridgeWave = Math.sin(x * 0.045) * 1.4 + Math.cos(z * 0.04) * 1.1;
  return Math.max(0, edgeBlend * (peakFactor * 24.5 + ridgeWave));
}

export function unifiedSimulatorGroundHeight(
  x: number,
  z: number,
  currentY?: number,
  ramps: RampSurface[] = [],
): number {
  const mansionPoolBed = getMansionPoolBedDepth(x, z);
  if (mansionPoolBed !== null) return mansionPoolBed;

  let base = getSnowMountainHeight(x, z);

  if (x >= -265 && x <= -24) {
    const rDist = Math.abs(z - SEINE_RIVER_Z);
    if (rDist < SEINE_HALF_W) {
      const bankT = THREE.MathUtils.smoothstep(rDist, SEINE_HALF_W - 2.6, SEINE_HALF_W);
      base = Math.min(base, THREE.MathUtils.lerp(-2.1, 0, bankT));
    }
  }

  const lakeDist = Math.hypot(x + 216, z + 158);
  if (lakeDist < 17) {
    const lt = THREE.MathUtils.smoothstep(lakeDist, 12, 17);
    base = Math.min(base, THREE.MathUtils.lerp(-1.6, 0, lt));
  }

  if (x < -265) {
    base = getGrandWestCityGroundHeight(x, z);
  }

  if (x > 548) {
    if (Math.hypot(x - 742, z + 155) < 26) {
      base = getGrandEastCityGroundHeight(x, z);
    } else if (x <= 784) {
      base = Math.min(base, getBayCityCoastHeight(x, z));
    } else {
      base = getGrandEastCityGroundHeight(x, z);
    }
  }

  const zEdge = Math.max(0, Math.abs(z) - 295);
  if (zEdge > 0 && x >= -265 && x < 548 && !shouldFlattenNorthExpansion(x, z)) {
    const northFeather = z < -210 ? THREE.MathUtils.clamp((Math.abs(x) - 142) / 68, 0, 1) : 1;
    base = Math.max(base, Math.min(14, zEdge * 0.45) * northFeather);
  }

  if (isOnSmartCityRoad(x, z)) {
    base = Math.max(base, 0.22);
  }

  for (let i = 0; i < ramps.length; i++) {
    const r = ramps[i];
    if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) {
      const coord = r.axis === 'x' ? x : z;
      const span = r.endCoord - r.startCoord;
      const t = Math.abs(span) < 0.001 ? 0 : THREE.MathUtils.clamp((coord - r.startCoord) / span, 0, 1);
      const ry = THREE.MathUtils.lerp(r.startY, r.endY, t);
      if (currentY !== undefined && ry > currentY + 1.35) continue;
      if (ry > base) base = ry;
    }
  }
  return base;
}

function makeShiftedMallNav(
  _id: string,
  name: string,
  rawCx: number,
  rawCz: number,
  district: DistrictKey,
): MallNavData {
  const { x: cx, z: cz } = shiftCoord(rawCx, rawCz, district);
  const hw = 27;
  const hd = 19;
  const fh = 5.0;
  return {
    name,
    elevatorState: createElevatorState([0, fh, fh * 2]),
    nav: {
      cx,
      cz,
      halfW: hw,
      halfD: hd,
      doorNorthZ: cz - hd,
      doorSouthZ: cz + hd,
      elevatorX: cx + 10,
      elevatorZ: cz - 10,
      floorHeight: fh,
      stairX: cx - 12,
      stairBottomZ: cz + 7.5,
      stairMidZ: cz,
      stairTopZ: cz - 6.5,
    },
    clothesSpots: [
      { x: cx - 15, y: 0, z: cz - 5 },
      { x: cx - 8, y: 0, z: cz + 3 },
      { x: cx + 10, y: fh, z: cz - 4 },
      { x: cx - 4, y: fh * 2, z: cz + 2 },
    ],
    watchSpots: [
      { x: cx + 13, y: 0, z: cz - 5 },
      { x: cx + 14, y: fh, z: cz + 4 },
    ],
    perfumeShoeSpots: [
      { x: cx + 4, y: 0, z: cz + 6 },
      { x: cx - 12, y: fh, z: cz - 4 },
    ],
    foodCourtSpots: [
      { x: cx + 6, y: fh, z: cz + 5 },
      { x: cx + 10, y: fh * 2, z: cz - 5 },
    ],
    cashierSpots: [
      { x: cx - 16, y: 0, z: cz - 3, yaw: Math.PI * 0.5 },
      { x: cx + 14, y: fh, z: cz + 3, yaw: -Math.PI * 0.5 },
    ],
  };
}

function makeShiftedRectLoop(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  clockwise: boolean,
  district: DistrictKey,
) {
  const s = WORLD_DISTRICT_SHIFTS[district];
  return {
    minX: Number((minX + s.dx).toFixed(3)),
    maxX: Number((maxX + s.dx).toFixed(3)),
    minZ: Number((minZ + s.dz).toFixed(3)),
    maxZ: Number((maxZ + s.dz).toFixed(3)),
    clockwise,
  };
}

function createGlbSmartCityController(
  interactables: WorldInteractable[],
  isReducedQ: boolean,
): SmartCityWorldController {
  const root = new THREE.Group();
  root.name = 'SmartCityControllerRoot';
  root.userData.keepInArenaRoot = true;
  const state: SmartCitySimulationState = createInitialSmartCityState();
  const sShift = WORLD_DISTRICT_SHIFTS.smartCity;
  const dummyMeshes: THREE.Object3D[] = [];

  SMART_CITY_CONTROL_TERMINALS.forEach((term) => {
    const pos = shiftCoord(term.x, term.z, 'smartCity');
    interactables.push({
      id: term.id,
      x: pos.x,
      y: term.y,
      z: pos.z,
      radius: 4.5,
      category: 'dashboard',
      getLabel: () => `Open Smart City AI Dashboard (${term.label})`,
      trigger: () => `Opened ${term.label}`,
    });
  });

  SMART_CITY_REPAIR_STATIONS.forEach((st) => {
    const pos = shiftCoord(st.x, st.z, 'smartCity');
    interactables.push({
      id: st.id,
      x: pos.x,
      y: st.y,
      z: pos.z,
      radius: 5.0,
      category: 'refuel',
      getLabel: () => `Repair & Restore All Smart City Units (${st.label})`,
      trigger: () => {
        const count = repairAllSmartCityUnits(state);
        return count > 0
          ? `Restored ${count} Smart City units!`
          : 'All Smart City units already at 100% integrity!';
      },
    });
  });

  const localPlayer = { x: 0, z: 0 };
  const localVeh = { x: 0, z: 0 };

  return {
    root,
    getState: () => state,
    getShootableMeshes: () => dummyMeshes,
    getAimTargetInfo: () => null,
    handleBulletHit: () => ({ hit: false }),
    handleExplosion: () => false,
    repairAll: () => repairAllSmartCityUnits(state),
    applyCommand: (cmd: SmartCityCommand) => applySmartCityCommand(state, cmd),
    update: (dt, _elapsed, _nightFactor, daylightFactor) => {
      stepSmartCityState(state, isReducedQ ? Math.min(dt, 0.06) : dt, daylightFactor);
    },
    dispose: () => {},
  };
}

function createGlbScienceDistrictController(interactables: WorldInteractable[]): ScienceDistrictController {
  const root = new THREE.Group();
  root.name = 'ScienceDistrictControllerRoot';
  root.userData.keepInArenaRoot = true;
  const state: ScienceDistrictSimulationState = createInitialScienceDistrictState();
  const sShift = WORLD_DISTRICT_SHIFTS.scienceDistrict;

  SCIENCE_DOMES_CATALOG.forEach((dome) => {
    const pos = shiftCoord(dome.x, dome.z + dome.radius + 1.2, 'scienceDistrict');
    interactables.push({
      id: `sci_${dome.id}`,
      x: pos.x,
      y: 0.4,
      z: pos.z,
      radius: 4.5,
      category: 'dashboard',
      getLabel: () => `Explore ${dome.title}`,
      trigger: () => `Opened ${dome.title}`,
    });
  });

  const labPortal = shiftCoord(64, -592, 'scienceDistrict');
  const museumPortal = shiftCoord(168, -592, 'scienceDistrict');
  interactables.push(
    {
      id: 'sci_future_lab_portal',
      x: labPortal.x,
      y: 0.4,
      z: labPortal.z,
      radius: 5.5,
      category: 'dashboard',
      getLabel: () => 'Future Lab Console · 10 Research Labs',
      trigger: () => 'Future Lab Interface Ready',
    },
    {
      id: 'sci_museum_portal',
      x: museumPortal.x,
      y: 0.4,
      z: museumPortal.z,
      radius: 5.5,
      category: 'dashboard',
      getLabel: () => 'Science Museum Guide & 8 Domes',
      trigger: () => 'Science Museum Interface Ready',
    },
  );

  const localPlayer = { x: 0, z: 0 };

  return {
    root,
    getState: () => state,
    setActiveBuilding: (target) => {
      state.activeBuilding = target;
    },
    setActiveDepartment: (dept: ScienceLabDepartmentId) => {
      state.activeLabDept = dept;
      state.activeBuilding = 'future_lab';
    },
    toggleDomeBoost: (domeId: ScienceDomeId) => {
      state.boostedDomes[domeId] = !state.boostedDomes[domeId];
      return state.boostedDomes[domeId];
    },
    toggleLabRobots: () => {
      state.labRobotsActive = !state.labRobotsActive;
      return state.labRobotsActive;
    },
    toggleLabOverdrive: () => {
      state.labEnergyOverdrive = !state.labEnergyOverdrive;
      return state.labEnergyOverdrive;
    },
    setElevatorFloor: (floor: 1 | 2 | 3) => {
      state.elevatorFloor = { labWest: floor, labEast: floor };
    },
    update: (_dt, _elapsed, playerPos) => {
      localPlayer.x = playerPos.x - sShift.dx;
      localPlayer.z = playerPos.z - sShift.dz;
      updateOnDemandInteriorLoading(state, localPlayer.x, localPlayer.z, localPlayer.x, localPlayer.z);
    },
    dispose: () => {},
  };
}

export function buildUnifiedSimulatorArena(
  scene: THREE.Scene,
  textures: ProceduralTextureSet,
  mats: MaterialLibrary,
  isSoftwareGl: boolean,
  graphicsQuality: GraphicsQuality = 'medium',
): BuiltArena {
  const arenaGroup = new THREE.Group();
  const colliders: ColliderBox[] = [];
  const dynamicColliders: ColliderBox[] = [];
  const ramps: RampSurface[] = [];
  const coverNodes: CoverNode[] = [];
  const doorways: DoorwayTrigger[] = [];
  const interactables: WorldInteractable[] = [];
  const mansionSeats: MansionSeatSpot[] = [];
  const barrels: BarrelActor[] = [];
  const shootableEnv: THREE.Object3D[] = [];
  const breakableGlass: BreakableGlassPane[] = [];
  const supplyCrates: SupplyCrateActor[] = [];
  const clouds: THREE.Group[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const streetLampMats: THREE.MeshBasicMaterial[] = [];
  const windowEmissiveMats: Array<THREE.MeshStandardMaterial | THREE.MeshLambertMaterial> = [];
  const nightGlowMats: Array<{
    mat: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
    nightHex: number;
    dayHex: number;
    nightIntensity: number;
  }> = [];

  const isLowQ = graphicsQuality === 'low';
  const isMedQ = graphicsQuality === 'medium';
  const isReducedQ = isLowQ || isMedQ;

  const displays = new DigitalDisplayManager();
  const worldStreaming = new WorldStreamingController();

  scene.background = new THREE.Color(0x9bd2f7);
  scene.fog = new THREE.FogExp2(0xbadff5, 0.00072);

  // 1. Mount Reorganized GLB Open World (`reorganized_open_world_v1.glb`) at ground Y=0
  const worldGlb = instantiateWorldGlb(isSoftwareGl);
  if (worldGlb) {
    worldGlb.group.userData.keepInArenaRoot = true;
    arenaGroup.add(worldGlb.group);
    colliders.push(...worldGlb.colliders);
  }

  const groundHeightAt = (x: number, z: number, currentY?: number): number => {
    if (worldGlb) {
      const glbY = worldGlb.queryGroundHeight(x, z, currentY);
      if (glbY !== null) return glbY;
    }
    return unifiedSimulatorGroundHeight(x, z, currentY, ramps);
  };

  // 2. Atmospheric SkyDome + Animated Ocean/River Basin Water Surface
  const skyDome = createAtmosphericSkyDome(arenaGroup, geometries, materials, {
    radius: 3200,
    isNight: false,
    cloudCount: isLowQ ? 22 : isMedQ ? 34 : isSoftwareGl ? 36 : 54,
  });
  skyDome.mesh.position.set(145, 0, -50);
  skyDome.cloudInstanced.position.set(145, 0, -50);
  skyDome.mesh.userData.keepInArenaRoot = true;
  skyDome.cloudInstanced.userData.keepInArenaRoot = true;

  const oceanWaterSys = createRealisticWater(
    3600,
    3300,
    -0.5,
    (x, z) => groundHeightAt(x, z, 0),
    textures,
    geometries,
    materials,
    {
      segsX: isLowQ ? 26 : isMedQ ? 40 : 56,
      segsZ: isLowQ ? 26 : isMedQ ? 40 : 56,
      centerX: 145,
      centerZ: -50,
    },
  );
  oceanWaterSys.mesh.userData.keepInArenaRoot = true;
  arenaGroup.add(oceanWaterSys.mesh);
  const waters: RealisticWaterSystem[] = [oceanWaterSys];

  // 3. Tactical Explosive Red Drums placed across all reorganized districts
  const drumSpecs: Array<{ x: number; z: number; district: DistrictKey }> = [
    { x: 176, z: 42, district: 'apexBay' },
    { x: 178, z: 43.2, district: 'apexBay' },
    { x: 34, z: -74, district: 'apexBay' },
    { x: -98, z: 74, district: 'apexBay' },
    { x: 116, z: -74, district: 'apexBay' },
    { x: -12, z: -26, district: 'apexBay' },
    { x: 22, z: 12, district: 'apexBay' },
    { x: -68, z: -24, district: 'apexBay' },
    { x: 68, z: -24, district: 'apexBay' },
    { x: 296, z: 12, district: 'apexBay' },
    { x: 540, z: 14, district: 'apexBay' },
    { x: 18, z: -220, district: 'mansion' },
    { x: -18, z: -220, district: 'mansion' },
    { x: 960, z: 18, district: 'grandEast' },
    { x: 1120, z: 165, district: 'grandEast' },
    { x: -532, z: 32, district: 'grandWest' },
    { x: -705, z: -232, district: 'grandWest' },
    { x: -980, z: -110, district: 'grandWest' },
  ];
  drumSpecs.forEach((spec, idx) => {
    const id = idx + 1;
    const pos = shiftCoord(spec.x, spec.z, spec.district);
    const by = groundHeightAt(pos.x, pos.z, 0);
    const builtBarrel = buildExplosiveBarrel(id, mats, isSoftwareGl, geometries, materials);
    builtBarrel.group.position.set(pos.x, by, pos.z);
    builtBarrel.group.userData.keepInArenaRoot = true;
    arenaGroup.add(builtBarrel.group);
    shootableEnv.push(builtBarrel.hitMesh);
    addCollider(colliders, pos.x, by, pos.z, 0.95, 1.3, 0.95, 0, 'metal');
    barrels.push({
      id,
      group: builtBarrel.group,
      tiltGroup: builtBarrel.tiltGroup,
      hitMesh: builtBarrel.hitMesh,
      holeMesh: builtBarrel.holeMesh,
      streamMesh: builtBarrel.streamMesh,
      puddleMesh: builtBarrel.puddleMesh,
      fireMesh: builtBarrel.fireMesh,
      position: new THREE.Vector3(pos.x, by, pos.z),
      puddlePos: new THREE.Vector3(pos.x, by, pos.z),
      health: 50,
      exploded: false,
      bulletHits: 0,
      fallen: false,
      tiltAngle: 0,
      tiltDirX: 1,
      tiltDirZ: 0,
      velX: 0,
      velY: 0,
      velZ: 0,
      rollAngle: 0,
      colliderRemoved: false,
      leaking: false,
      leakDirX: 1,
      leakDirZ: 0,
      leakHeight: 0.72,
      puddleRadius: 0,
      ignited: false,
      fireProgress: 0,
    });
  });

  // 4. Player Vehicles across all 6 Reorganized Districts (All 30 VehicleKind models represented!)
  const vehicleSpawns: VehicleSpawnSpec[] = [
    // Central & Apex Bay Hub
    { id: 'mega_bike_volt', kind: 'digital_bike', ...shiftCoord(-11.5, -12.5, 'apexBay'), yaw: 0.25, bikeStyle: BIKE_STYLES[0].id },
    { id: 'mega_bike_arctic', kind: 'digital_bike', ...shiftCoord(-14.0, -12.5, 'apexBay'), yaw: 0.2, bikeStyle: BIKE_STYLES[1].id },
    { id: 'mega_bike_gold', kind: 'digital_bike', ...shiftCoord(-16.5, -12.5, 'apexBay'), yaw: 0.15, bikeStyle: BIKE_STYLES[2].id },
    { id: 'mega_bike_emerald', kind: 'digital_bike', ...shiftCoord(-19.0, -12.5, 'apexBay'), yaw: 0.1, bikeStyle: BIKE_STYLES[3].id },
    { id: 'mega_bike_bat', kind: 'digital_bike', ...shiftCoord(11.5, 12.0, 'apexBay'), yaw: -0.35, bikeStyle: BIKE_STYLES[4].id },
    { id: 'mega_revuelto_hotel', kind: 'revuelto_red', ...shiftCoord(16, 12, 'apexBay'), yaw: Math.PI * 0.5 },
    { id: 'mega_rolls_mall', kind: 'rolls_copper_gt', ...shiftCoord(-24, -16, 'apexBay'), yaw: -Math.PI * 0.5 },
    { id: 'mega_vision_hub', kind: 'vision_silver', ...shiftCoord(14, -16, 'apexBay'), yaw: 0 },
    { id: 'mega_range_park', kind: 'range_black_suv', ...shiftCoord(-26, 22, 'apexBay'), yaw: Math.PI },
    { id: 'mega_stealth_dropzone', kind: 'stealth_hyper', ...shiftCoord(162, 18, 'apexBay'), yaw: -Math.PI * 0.5 },
    { id: 'mega_challenger_dropzone', kind: 'challenger_scissor', ...shiftCoord(170, 54, 'apexBay'), yaw: Math.PI },
    { id: 'mega_thar_farm', kind: 'thar_black_4x4', ...shiftCoord(-128, -148, 'apexBay'), yaw: 0.5 },
    { id: 'mega_cyber_snow', kind: 'cyber_pickup', ...shiftCoord(-148, -158, 'apexBay'), yaw: -0.6 },
    { id: 'mega_gullwing_resort', kind: 'gullwing_coupe', ...shiftCoord(64, 48, 'apexBay'), yaw: -0.75 },
    { id: 'mega_bike_bay_beach', kind: 'digital_bike', ...shiftCoord(528, 10, 'apexBay'), yaw: -0.4, bikeStyle: BIKE_STYLES[2].id },
    { id: 'mega_terzo_bay_automax', kind: 'terzo_silver', ...shiftCoord(315, 98, 'apexBay'), yaw: 0 },
    { id: 'mega_cyber_gold_bay', kind: 'cyber_gold', ...shiftCoord(386, 46, 'apexBay'), yaw: -0.5 },
    { id: 'mega_lambo_blue_bay', kind: 'lambo_blue_hyper', ...shiftCoord(536, 16, 'apexBay'), yaw: -Math.PI * 0.5 },
    // Grand East City Fleet
    { id: 'east_bike_bridge_gate', kind: 'digital_bike', ...shiftCoord(822, -12, 'grandEast'), yaw: -Math.PI * 0.5, bikeStyle: BIKE_STYLES[0].id },
    { id: 'east_stealth_ring', kind: 'stealth_hyper', ...shiftCoord(960, -8, 'grandEast'), yaw: Math.PI * 0.5 },
    { id: 'east_bike_chinatown', kind: 'digital_bike', ...shiftCoord(944, 222, 'grandEast'), yaw: Math.PI * 0.5, bikeStyle: BIKE_STYLES[2].id },
    { id: 'east_rolls_castle', kind: 'rolls_copper_gt', ...shiftCoord(1122, 182, 'grandEast'), yaw: Math.PI * 0.5 },
    { id: 'east_revuelto_airport', kind: 'revuelto_red', ...shiftCoord(1162, -138, 'grandEast'), yaw: 0.45 },
    { id: 'east_bike_valley', kind: 'digital_bike', ...shiftCoord(1222, -82, 'grandEast'), yaw: 0.2, bikeStyle: BIKE_STYLES[4].id },
    // Grand West City Fleet
    { id: 'west_bike_bridge_gate', kind: 'digital_bike', ...shiftCoord(-242, -12, 'grandWest'), yaw: Math.PI * 0.5, bikeStyle: BIKE_STYLES[1].id },
    { id: 'west_lambo_gp', kind: 'lambo_blue_hyper', ...shiftCoord(-705, -229, 'grandWest'), yaw: Math.PI * 0.5 },
    { id: 'west_bike_biodomes', kind: 'digital_bike', ...shiftCoord(-582, 100, 'grandWest'), yaw: Math.PI * 0.5, bikeStyle: BIKE_STYLES[3].id },
    { id: 'west_thar_pyramid', kind: 'thar_black_4x4', ...shiftCoord(-978, 164, 'grandWest'), yaw: Math.PI * 0.5 },
    { id: 'west_cyber_spaceport', kind: 'cyber_gold', ...shiftCoord(-959, -225, 'grandWest'), yaw: 0.35 },
    {
      id: 'spaceport_heli',
      kind: 'apex_heli',
      x: SPACEPORT_HELIPAD_COORDS.x,
      z: SPACEPORT_HELIPAD_COORDS.z,
      yaw: SPACEPORT_HELIPAD_COORDS.yaw,
    },
    // Private Mansion Estate Exclusive Fleet
    { id: 'mansion_showroom_hyper', kind: 'mansion_hyper_scissor', ...shiftCoord(-53, -334, 'mansion'), yaw: Math.PI * 0.94 },
    { id: 'mansion_showroom_escalade_gull', kind: 'mansion_escalade_gull', ...shiftCoord(-69, -334, 'mansion'), yaw: Math.PI * 0.94 },
    { id: 'mansion_showroom_hummer_gold', kind: 'mansion_hummer_gold', ...shiftCoord(-53, -350, 'mansion'), yaw: Math.PI * 0.96 },
    { id: 'mansion_showroom_escalade_dragon', kind: 'mansion_escalade_dragon', ...shiftCoord(-69, -350, 'mansion'), yaw: Math.PI * 0.96 },
    { id: 'mansion_showroom_range_marble', kind: 'mansion_range_marble', ...shiftCoord(-53, -366, 'mansion'), yaw: Math.PI },
    { id: 'mansion_showroom_ev_gt', kind: 'mansion_ev_gt', ...shiftCoord(-69, -366, 'mansion'), yaw: Math.PI },
    { id: 'mansion_courtyard_showcase', kind: 'mansion_hyper_scissor', ...shiftCoord(-12, -306, 'mansion'), yaw: Math.PI * 0.85 },
    {
      id: 'mansion_courtyard_heli',
      kind: 'apex_heli',
      x: MANSION_HELIPAD_COORDS.x,
      y: MANSION_HELIPAD_COORDS.deckY,
      z: MANSION_HELIPAD_COORDS.z,
      yaw: MANSION_HELIPAD_COORDS.yaw,
    },
    // Smart City Electric Scooters
    { id: 'sc_scooter_gate_plaza', kind: 'electric_scooter', ...shiftCoord(-105, -450, 'smartCity'), yaw: 0.45 },
    { id: 'sc_scooter_eco_park', kind: 'electric_scooter', ...shiftCoord(-93, -474, 'smartCity'), yaw: -0.35 },
    { id: 'sc_scooter_station_plaza', kind: 'electric_scooter', ...shiftCoord(-121, -536, 'smartCity'), yaw: 0.9 },
    { id: 'sc_scooter_research_plaza', kind: 'electric_scooter', ...shiftCoord(-134, -554, 'smartCity'), yaw: -0.8 },
    // Science District / Future City Fleet (All 9 Futuristic Vehicles)
    { id: 'sci_ev_sport_1', kind: 'future_sports_car', ...shiftCoord(-2, -501, 'scienceDistrict'), yaw: 0 },
    { id: 'sci_ev_super_2', kind: 'future_super_car', ...shiftCoord(5.5, -501, 'scienceDistrict'), yaw: 0 },
    { id: 'sci_ev_bike_1', kind: 'future_bike', ...shiftCoord(13, -501, 'scienceDistrict'), yaw: 0 },
    { id: 'sci_ev_koutone_1', kind: 'koutone_hover', ...shiftCoord(20.5, -501, 'scienceDistrict'), yaw: 0 },
    { id: 'sci_plaza_suv_1', kind: 'future_suv', ...shiftCoord(58, -489, 'scienceDistrict'), yaw: 0 },
    { id: 'sci_plaza_flying_1', kind: 'future_flying_car', ...shiftCoord(117, -578, 'scienceDistrict'), yaw: 0 },
    { id: 'sci_plaza_heli_1', kind: 'future_heli', ...shiftCoord(117, -592, 'scienceDistrict'), yaw: 0 },
    { id: 'sci_east_drone_1', kind: 'future_drone', ...shiftCoord(232, -506, 'scienceDistrict'), yaw: -Math.PI * 0.5 },
    { id: 'sci_east_tank_1', kind: 'future_tank', ...shiftCoord(232, -532, 'scienceDistrict'), yaw: -Math.PI * 0.5 },
  ];

  // 5. Shifted Living World Navigation, NPC Zones, Road Loops & Ambient Environment
  const stadiumDummyGeo = new THREE.SphereGeometry(0.1, 4, 4);
  const stadiumDummyMat = new THREE.MeshBasicMaterial({ visible: false });
  geometries.push(stadiumDummyGeo);
  materials.push(stadiumDummyMat);
  const stadiumBallAnchor = new THREE.Mesh(stadiumDummyGeo, stadiumDummyMat);
  const stadiumCenter = shiftCoord(188, -195, 'apexBay');
  stadiumBallAnchor.position.set(stadiumCenter.x, 0.45, stadiumCenter.z);
  arenaGroup.add(stadiumBallAnchor);

  const malls: MallNavData[] = [
    makeShiftedMallNav('mall_central', 'GRAND ATRIUM MALL', -44, -36, 'apexBay'),
    makeShiftedMallNav('mall_paradise', 'ALPINE GALLERIA', -184, -96, 'apexBay'),
    makeShiftedMallNav('mall_metro', 'METRO SKY PLAZA', 188, -44, 'apexBay'),
    makeShiftedMallNav('mall_seine', 'GALERIES SEINE', -184, 88, 'apexBay'),
    makeShiftedMallNav('mall_suburb', 'SUBURB EMPORIUM', 68, 188, 'apexBay'),
    makeShiftedMallNav('mall_bay', 'APEX BAY MALL', 315, 42, 'apexBay'),
    makeShiftedMallNav('mall_east', 'CROWN GALLERIA EAST', 1092, -212, 'grandEast'),
    makeShiftedMallNav('mall_west', 'HELIOS GALLERIA WEST', -580, 224, 'grandWest'),
  ];

  const baseAndBayRoadLoops = [
    makeShiftedRectLoop(-140, 0, -140, 0, true, 'apexBay'),
    makeShiftedRectLoop(0, 140, -140, 0, true, 'apexBay'),
    makeShiftedRectLoop(-140, 140, 0, 140, true, 'apexBay'),
    makeShiftedRectLoop(-208, 208, -208, 208, true, 'apexBay'),
    makeShiftedRectLoop(275, 435, -140, 0, true, 'apexBay'),
    makeShiftedRectLoop(355, 515, 0, 140, true, 'apexBay'),
    makeShiftedRectLoop(275, 515, -210, 210, true, 'apexBay'),
  ];
  const eastRoadLoops = [
    makeShiftedRectLoop(1020, 1280, -120, 130, true, 'grandEast'),
    makeShiftedRectLoop(820, 1120, -220, 240, true, 'grandEast'),
  ];
  const westRoadLoops = [
    makeShiftedRectLoop(-895, -515, -245, 0, true, 'grandWest'),
    makeShiftedRectLoop(-895, -515, 0, 175, true, 'grandWest'),
  ];
  const eastRoadRectLoopStartIdx = baseAndBayRoadLoops.length;
  const westRoadRectLoopStartIdx = eastRoadRectLoopStartIdx + eastRoadLoops.length;

  const hotelPos = shiftCoord(26, 34, 'apexBay');
  const parkPos = shiftCoord(-46, 44, 'apexBay');
  const abShift = WORLD_DISTRICT_SHIFTS.apexBay;
  const geShift = WORLD_DISTRICT_SHIFTS.grandEast;
  const gwShift = WORLD_DISTRICT_SHIFTS.grandWest;
  const mShift = WORLD_DISTRICT_SHIFTS.mansion;

  const npcEnv: MegaWorldEnvironmentData = {
    colliders,
    seats: [
      { id: 'hb1', tableId: 'ht1', venue: 'hotel_banquet', ...shiftCoord(31.1, 30.5, 'apexBay'), y: 0, lookAtX: 32.5 + abShift.dx, lookAtZ: 30.5 + abShift.dz, hasHotFood: true },
      { id: 'hb2', tableId: 'ht1', venue: 'hotel_banquet', ...shiftCoord(33.9, 30.5, 'apexBay'), y: 0, lookAtX: 32.5 + abShift.dx, lookAtZ: 30.5 + abShift.dz, hasHotFood: true },
      { id: 'sb1', tableId: 'st1', venue: 'seine_bistro', ...shiftCoord(-108, 121, 'apexBay'), y: 0, lookAtX: -106 + abShift.dx, lookAtZ: 121 + abShift.dz, hasHotFood: true },
      { id: 'mf1', tableId: 'mt1', venue: 'mall_food_court', ...shiftCoord(-34.8, -28.4, 'apexBay'), y: 5.0, lookAtX: -34.8 + abShift.dx, lookAtZ: -28.4 + abShift.dz, hasHotFood: true },
    ],
    hotFoodSpots: [
      { ...shiftCoord(32.5, 30.5, 'apexBay'), y: 1.0 },
      { ...shiftCoord(36.2, 37.2, 'apexBay'), y: 1.0 },
      { ...shiftCoord(-106, 121, 'apexBay'), y: 1.0 },
    ],
    houses: [
      { ...shiftCoord(112, 116, 'apexBay'), doorX: 112 + abShift.dx, doorZ: 122.5 + abShift.dz },
      { ...shiftCoord(158, 116, 'apexBay'), doorX: 158 + abShift.dx, doorZ: 122.5 + abShift.dz },
      { ...shiftCoord(174, 168, 'apexBay'), doorX: 174 + abShift.dx, doorZ: 161.5 + abShift.dz },
      { ...shiftCoord(315, 184, 'apexBay'), doorX: 315 + abShift.dx, doorZ: 171 + abShift.dz },
      { ...shiftCoord(395, 184, 'apexBay'), doorX: 395 + abShift.dx, doorZ: 171 + abShift.dz },
    ],
    intersections: [
      { ...shiftCoord(0, 0, 'apexBay'), offsetSec: 0 },
      { ...shiftCoord(-140, 0, 'apexBay'), offsetSec: 4 },
      { ...shiftCoord(140, 0, 'apexBay'), offsetSec: 8 },
      { ...shiftCoord(0, -140, 'apexBay'), offsetSec: 5 },
      { ...shiftCoord(0, 140, 'apexBay'), offsetSec: 10 },
      { ...shiftCoord(275, 0, 'apexBay'), offsetSec: 2 },
      { ...shiftCoord(355, 0, 'apexBay'), offsetSec: 6 },
      { ...shiftCoord(435, 0, 'apexBay'), offsetSec: 3 },
      { ...shiftCoord(515, 0, 'apexBay'), offsetSec: 9 },
      { ...shiftCoord(960, 0, 'grandEast'), offsetSec: 1 },
      { ...shiftCoord(-515, 0, 'grandWest'), offsetSec: 4 },
      { ...shiftCoord(-895, 0, 'grandWest'), offsetSec: 7 },
    ],
    signalVisuals: [],
    busStops: [
      shiftCoord(-10, 22, 'apexBay'),
      shiftCoord(10, -26, 'apexBay'),
      shiftCoord(112, 112, 'apexBay'),
      shiftCoord(315, -24, 'apexBay'),
    ],
    gasStations: [
      { ...shiftCoord(26, -76, 'apexBay'), fuelBays: [{ ...shiftCoord(22, -76, 'apexBay'), yaw: 0 }] },
      { ...shiftCoord(-108, 76, 'apexBay'), fuelBays: [{ ...shiftCoord(-104, 76, 'apexBay'), yaw: 0 }] },
      { ...shiftCoord(108, -76, 'apexBay'), fuelBays: [{ ...shiftCoord(104, -76, 'apexBay'), yaw: 0 }] },
    ],
    malls,
    hotelCoords: {
      cx: hotelPos.x,
      cz: hotelPos.z,
      doorNorth: shiftCoord(26, 23.2, 'apexBay'),
      doorSouth: shiftCoord(26, 44.8, 'apexBay'),
      receptionSpots: [
        { ...shiftCoord(18.2, 30.5, 'apexBay'), yaw: -Math.PI * 0.5 },
        { ...shiftCoord(18.2, 33.2, 'apexBay'), yaw: -Math.PI * 0.5 },
      ],
      kitchenSpots: [
        { ...shiftCoord(33.5, 25.5, 'apexBay'), yaw: 0 },
        { ...shiftCoord(36.2, 25.5, 'apexBay'), yaw: 0 },
      ],
      cleanWaypoints: [
        shiftCoord(24, 30, 'apexBay'),
        shiftCoord(29, 38, 'apexBay'),
        shiftCoord(22, 42, 'apexBay'),
      ],
    },
    parkCoords: {
      cx: parkPos.x,
      cz: parkPos.z,
      benches: [
        { ...shiftCoord(-52, 38, 'apexBay'), yaw: Math.PI * 0.5 },
        { ...shiftCoord(-40, 38, 'apexBay'), yaw: -Math.PI * 0.5 },
        { ...shiftCoord(475, 42, 'apexBay'), yaw: 0 },
        { ...shiftCoord(875, -212, 'grandEast'), yaw: 0 },
        { ...shiftCoord(-842, 224, 'grandWest'), yaw: Math.PI },
      ],
      playgroundSpots: [
        shiftCoord(-36, 50, 'apexBay'),
        shiftCoord(-31, 49, 'apexBay'),
        shiftCoord(-34, 55, 'apexBay'),
        shiftCoord(-37, 56, 'apexBay'),
      ],
      gymSpots: [
        { ...shiftCoord(-58, 31, 'apexBay'), mode: 'jump' },
        { ...shiftCoord(-55, 31, 'apexBay'), mode: 'pushup' },
        { ...shiftCoord(-52, 31, 'apexBay'), mode: 'stretch' },
      ],
      jogLoop: [
        shiftCoord(-64, 26, 'apexBay'),
        shiftCoord(-28, 26, 'apexBay'),
        shiftCoord(-28, 62, 'apexBay'),
        shiftCoord(-64, 62, 'apexBay'),
      ],
      cycleLoop: [
        shiftCoord(-68, 22, 'apexBay'),
        shiftCoord(-24, 22, 'apexBay'),
        shiftCoord(-24, 66, 'apexBay'),
        shiftCoord(-68, 66, 'apexBay'),
      ],
    },
    festivalCoords: {
      stalls: [shiftCoord(76, 82, 'apexBay'), shiftCoord(92, 82, 'apexBay')],
      jokerSpots: [shiftCoord(84, 86, 'apexBay')],
      crowdSpots: [
        shiftCoord(78, 86, 'apexBay'),
        shiftCoord(90, 86, 'apexBay'),
        shiftCoord(84, 78, 'apexBay'),
      ],
    },
    stadiumCoords: {
      cx: stadiumCenter.x,
      cz: stadiumCenter.z,
      ballMesh: stadiumBallAnchor,
      pitchSpots: [
        shiftCoord(180, -199, 'apexBay'),
        shiftCoord(196, -191, 'apexBay'),
        shiftCoord(184, -192, 'apexBay'),
        shiftCoord(192, -198, 'apexBay'),
      ],
      spectatorSeats: [
        { ...shiftCoord(178, -207.8, 'apexBay'), y: 1.9, yaw: 0 },
        { ...shiftCoord(192, -207.8, 'apexBay'), y: 1.9, yaw: 0 },
        { ...shiftCoord(178, -182.2, 'apexBay'), y: 1.9, yaw: Math.PI },
        { ...shiftCoord(192, -182.2, 'apexBay'), y: 1.9, yaw: Math.PI },
      ],
    },
    stationBenches: [],
    trainCarStates: [],
    mountainCamps: [
      {
        ...shiftCoord(-166, -172, 'apexBay'),
        seatSpots: [
          { ...shiftCoord(-163, -168.5, 'apexBay'), yaw: Math.PI },
          { ...shiftCoord(-161, -170, 'apexBay'), yaw: -Math.PI * 0.5 },
        ],
      },
    ],
    powerPlantSpots: [
      shiftCoord(180, 178, 'apexBay'),
      shiftCoord(194, 176, 'apexBay'),
      shiftCoord(188, 194, 'apexBay'),
    ],
    buildingResidentSpots: [
      shiftCoord(190, -88, 'apexBay'),
      shiftCoord(182, -96, 'apexBay'),
      shiftCoord(-112, 179, 'apexBay'),
      shiftCoord(180, 22, 'apexBay'),
      shiftCoord(315, 172, 'apexBay'),
    ],
    hospitalSpots: [
      shiftCoord(315, -85, 'apexBay'),
      shiftCoord(310, -94, 'apexBay'),
      shiftCoord(320, -94, 'apexBay'),
    ],
    beachSpots: [
      shiftCoord(552, -24, 'apexBay'),
      shiftCoord(554, 22, 'apexBay'),
      shiftCoord(552, 54, 'apexBay'),
    ],
    gangAnchors: [
      { name: 'Dropzone Crimson Syndicate', ...shiftCoord(192, 48, 'apexBay'), bossId: 'don_crimson' },
      { name: 'Power Plant Old Guard', ...shiftCoord(206, 170, 'apexBay'), bossId: 'big_barnaby' },
      { name: 'Seine Dock Crow Crew', ...shiftCoord(-186, 182, 'apexBay'), bossId: 'spectre_crow' },
    ] as Array<{ name: string; x: number; z: number; bossId: GangBossStyleId }>,
    farmPlots: [
      shiftCoord(-116, -172, 'apexBay'),
      shiftCoord(-104, -172, 'apexBay'),
      shiftCoord(-116, -192, 'apexBay'),
    ],
    touristSpots: [
      { ...shiftCoord(-182, 185, 'apexBay'), lookAtX: -195 + abShift.dx, lookAtZ: 205 + abShift.dz },
      { ...shiftCoord(26, 18, 'apexBay'), lookAtX: 26 + abShift.dx, lookAtZ: 34 + abShift.dz },
      { ...shiftCoord(162, -172, 'apexBay'), lookAtX: 188 + abShift.dx, lookAtZ: -195 + abShift.dz },
      { ...shiftCoord(-475, 12, 'grandWest'), lookAtX: -355 + gwShift.dx, lookAtZ: gwShift.dz },
    ],
    constructionSpots: [shiftCoord(102, -184, 'apexBay'), shiftCoord(112, -188, 'apexBay')],
    gardenSpots: [
      shiftCoord(112, 192, 'apexBay'),
      shiftCoord(-46, 36, 'apexBay'),
      shiftCoord(-50, 52, 'apexBay'),
    ],
    deliveryRoutes: [
      {
        fromX: 176 + abShift.dx,
        fromZ: 174 + abShift.dz,
        toX: -44 + abShift.dx,
        toZ: -13 + abShift.dz,
      },
      {
        fromX: 326 + abShift.dx,
        fromZ: -164 + abShift.dz,
        toX: 315 + abShift.dx,
        toZ: -102 + abShift.dz,
      },
    ],
    snowSlope: {
      lanes: [
        { x: -178 + abShift.dx, topZ: -245 + abShift.dz, bottomZ: -168 + abShift.dz },
        { x: -192 + abShift.dx, topZ: -245 + abShift.dz, bottomZ: -168 + abShift.dz },
        { x: -206 + abShift.dx, topZ: -245 + abShift.dz, bottomZ: -168 + abShift.dz },
      ],
      getHeight: (x: number, z: number) => groundHeightAt(x, z, 0),
    },
    roadRectLoops: [...baseAndBayRoadLoops, ...eastRoadLoops, ...westRoadLoops],
    eastRoadRectLoopStartIdx,
    westRoadRectLoopStartIdx,
    roadCircleLoops: [
      { cx: 960 + geShift.dx, cz: geShift.dz, radius: 52, clockwise: true },
    ],
    castleFootGuards: [
      { ...shiftCoord(1258, 178, 'grandEast'), patrolX: 1258 + geShift.dx, patrolZ: 196 + geShift.dz },
      { ...shiftCoord(1262, 196, 'grandEast'), patrolX: 1262 + geShift.dx, patrolZ: 178 + geShift.dz },
    ],
    castleHorseGuards: [
      {
        waypoints: [
          shiftCoord(1220, 165, 'grandEast'),
          shiftCoord(1250, 165, 'grandEast'),
          shiftCoord(1250, 210, 'grandEast'),
          shiftCoord(1220, 210, 'grandEast'),
        ],
        horseColor: 0x7c2d12,
      },
    ],
    castleInteriorSpots: [
      { ...shiftCoord(1280, 185, 'grandEast'), yaw: 0 },
      { ...shiftCoord(1288, 188, 'grandEast'), yaw: Math.PI },
    ],
    hospitalBeds: [
      { ...shiftCoord(310, -102, 'apexBay'), y: 0, yaw: 0 },
      { ...shiftCoord(320, -102, 'apexBay'), y: 0, yaw: 0 },
    ],
    hospitalDoctorSpots: [
      { ...shiftCoord(315, -96, 'apexBay'), y: 0 },
      { ...shiftCoord(315, -104, 'apexBay'), y: 5.2 },
    ],
    showroomSpots: [
      { ...shiftCoord(395, 34, 'apexBay'), yaw: 0 },
      { ...shiftCoord(392, 38, 'apexBay'), yaw: Math.PI * 0.5 },
    ],
    beachLoungers: [
      { ...shiftCoord(554.9, -62, 'apexBay'), y: 0.36, yaw: -Math.PI * 0.5 },
      { ...shiftCoord(554.9, 22, 'apexBay'), y: 0.36, yaw: -Math.PI * 0.5 },
    ],
    infinityPoolZone: {
      minX: 19 + abShift.dx,
      maxX: 33 + abShift.dx,
      minZ: 49.5 + abShift.dz,
      maxZ: 57.0 + abShift.dz,
      y: 0.16,
    },
    mansionPartyZone: {
      minX: -14 + mShift.dx,
      maxX: 42 + mShift.dx,
      minZ: -386 + mShift.dz,
      maxZ: -326 + mShift.dz,
      y: 11.6,
      djX: mShift.dx,
      djZ: -378 + mShift.dz,
    },
    eastCitizenSpots: [
      { ...shiftCoord(955, 222, 'grandEast'), role: 'chinatown' },
      { ...shiftCoord(1092, -192, 'grandEast'), role: 'airport' },
      { ...shiftCoord(960, -8, 'grandEast'), role: 'ring_park' },
      { ...shiftCoord(1248, 188, 'grandEast'), role: 'castle_villager' },
    ],
    westCitizenSpots: [
      { ...shiftCoord(-955, -145, 'grandWest'), role: 'spaceport' },
      { ...shiftCoord(-582, 100, 'grandWest'), role: 'biodome' },
      { ...shiftCoord(-705, 192, 'grandWest'), role: 'marina' },
      { ...shiftCoord(-705, -232, 'grandWest'), role: 'cyber_tokyo' },
      { ...shiftCoord(-985, 175, 'grandWest'), role: 'pyramid' },
    ],
    groundHeightAt,
  };

  const npcManager = new SimulatorNpcManager(npcEnv, isSoftwareGl);
  npcManager.root.userData.keepInArenaRoot = true;
  arenaGroup.add(npcManager.root);

  const wildlifeProps = new WorldWildlifeController(arenaGroup, [], isSoftwareGl);
  wildlifeProps.root.userData.keepInArenaRoot = true;

  const smartCity = createGlbSmartCityController(interactables, isReducedQ);
  const scienceDistrict = createGlbScienceDistrictController(interactables);
  arenaGroup.add(smartCity.root, scienceDistrict.root);

  scene.add(arenaGroup);
  arenaGroup.updateMatrixWorld(true);

  return {
    arenaGroup,
    colliders,
    dynamicColliders,
    ramps,
    coverNodes,
    doorways,
    interactables,
    mansionSeats,
    boostPads: [],
    stuntRings: [],
    raceCheckpoints: [],
    barrels,
    shootableEnv,
    breakableGlass,
    displays,
    shootableScreens: [],
    wildlifeProps,
    supplyCrates,
    clouds,
    groundHeightAt,
    playableRadius: 1750,
    zoneCenter: { x: 145, z: -50 },
    mapBounds: { ...REORG_WORLD_BOUNDS },
    interiorSpawns: [],
    vehicleSpawns,
    dayNightTargets: {
      cloudMat: skyDome.cloudMat,
      streetLampMats,
      windowEmissiveMats,
      nightGlowMats,
      lodDetailGroups: [],
    },
    realisticTargets: {
      skyDome,
      waters,
      grass: null,
      terrainSplats: [],
    },
    npcManager,
    smartCity,
    scienceDistrict,
    worldStreaming,
    update: (dt: number, elapsed: number, cameraPos?: THREE.Vector3 | null, quality?: GraphicsQuality) => {
      const q = quality ?? graphicsQuality;
      const perfScale = q === 'low' ? 2.8 : q === 'medium' ? 1.9 : isSoftwareGl ? 1.5 : 1;
      displays.update(elapsed, dt, cameraPos, null, perfScale, q);
      skyDome.update(elapsed);
      for (let w = 0; w < waters.length; w++) {
        if (waters[w].mesh.visible) {
          waters[w].update(elapsed);
        }
      }
    },
    dispose: () => {
      worldStreaming.dispose();
      smartCity.dispose();
      scienceDistrict.dispose();
      wildlifeProps.dispose();
      displays.dispose();
      npcManager.dispose();
      disposeObject3DResources(arenaGroup, mats.sharedSet);
      scene.remove(arenaGroup);
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
