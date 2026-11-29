/**
 * Pure deterministic layout constants & coordinate transforms for the reorganized GLB open world
 * (`reorganized_open_world_v1.glb`). Zero Three.js or DOM dependencies so Node tests and browser share
 * a single source of truth.
 */

export interface DistrictShift2D {
  readonly dx: number;
  readonly dz: number;
}

export const WORLD_DISTRICT_SHIFTS = {
  mansion: { dx: -1226.752, dz: 598.93 },
  apexBay: { dx: 207.816, dz: 263.695 },
  smartCity: { dx: -1185.584, dz: -227.93 },
  grandEast: { dx: -617.419, dz: -684.645 },
  grandWest: { dx: 1051.478, dz: 934.238 },
  scienceDistrict: { dx: -1270.03, dz: 1882.739 },
} as const;

export type DistrictKey = keyof typeof WORLD_DISTRICT_SHIFTS;

export const REORG_WORLD_BOUNDS = {
  minX: -1570,
  maxX: 1860,
  minZ: -1580,
  maxZ: 1480,
} as const;

export const REORG_LOBBY_STAGE = {
  soldierX: WORLD_DISTRICT_SHIFTS.mansion.dx - 1.2,
  soldierZ: -274 + WORLD_DISTRICT_SHIFTS.mansion.dz, // 324.93
  bikeX: WORLD_DISTRICT_SHIFTS.mansion.dx + 1.35,
  bikeZ: -274 + WORLD_DISTRICT_SHIFTS.mansion.dz - 0.35, // 324.58
  droneCenterX: WORLD_DISTRICT_SHIFTS.apexBay.dx, // 207.816
  droneCenterZ: WORLD_DISTRICT_SHIFTS.apexBay.dz, // 263.695
} as const;

export function shiftCoord(x: number, z: number, district: DistrictKey): { x: number; z: number } {
  const s = WORLD_DISTRICT_SHIFTS[district];
  return { x: Number((x + s.dx).toFixed(3)), z: Number((z + s.dz).toFixed(3)) };
}

/**
 * District flattening bounds inside `reorganized_open_world_v1.glb` where `Mega_Terrain` vertices
 * above `-0.35m` are depressed underneath district streets, slabs, and courtyards.
 */
export const REORG_DISTRICT_TERRAIN_PADS: ReadonlyArray<{
  id: DistrictKey;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  feather: number;
}> = [
  { id: 'mansion', minX: -1316, maxX: -1014, minZ: 117, maxZ: 425, feather: 24 },
  { id: 'apexBay', minX: -534, maxX: 1500, minZ: 23, maxZ: 519, feather: 22 },
  { id: 'smartCity', minX: -1594, maxX: -737, minZ: -1423, maxZ: -86, feather: 20 },
  { id: 'grandEast', minX: -627, maxX: 1594, minZ: -1121, maxZ: -388, feather: 22 },
  { id: 'grandWest', minX: -88, maxX: 1054, minZ: 657, maxZ: 1395, feather: 22 },
  { id: 'scienceDistrict', minX: -1385, maxX: -946, minZ: 628, maxZ: 1423, feather: 22 },
];
