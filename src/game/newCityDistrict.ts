import * as THREE from 'three';

export const HOSPITAL_ELEVATOR_INFO = {
  x: 315,
  z: -102,
  f2Y: 5.2,
  cabHalfSpan: 2.1,
} as const;

export const BAY_CITY_AVENUE_X = [275, 355, 435, 515];
export const BAY_CITY_AVENUE_Z = [-140, 0, 140];

export function isOnBayCityRoad(x: number, z: number): boolean {
  if (x < 220 || x > 565) return false;
  // Seamless East-West avenues extending from x=220 through the Bay City & Bridge approach
  for (let i = 0; i < BAY_CITY_AVENUE_Z.length; i++) {
    if (Math.abs(z - BAY_CITY_AVENUE_Z[i]) < 7.4 && x >= 220 && x <= 545) return true;
  }
  // North-South City Boulevards
  for (let i = 0; i < BAY_CITY_AVENUE_X.length; i++) {
    if (Math.abs(x - BAY_CITY_AVENUE_X[i]) < 7.4 && Math.abs(z) <= 215) return true;
  }
  // Harbor & Suburb collector loops
  if (Math.abs(Math.abs(z) - 210) < 5.8 && x >= 270 && x <= 522) return true;
  return false;
}

export function getBayCityCoastHeight(x: number, _z: number): number {
  if (x <= 548) return 0;
  if (x <= 566) {
    const t = THREE.MathUtils.smoothstep(x, 548, 566);
    return THREE.MathUtils.lerp(0, -0.45, t);
  }
  if (x <= 758) {
    const westT = THREE.MathUtils.clamp((x - 566) / 26, 0, 1);
    const eastT = THREE.MathUtils.clamp((758 - x) / 26, 0, 1);
    const depth = Math.min(westT, eastT);
    return THREE.MathUtils.lerp(-0.45, -3.6, depth);
  }
  if (x <= 784) {
    const t = THREE.MathUtils.smoothstep(x, 758, 784);
    return THREE.MathUtils.lerp(-0.45, 0, t);
  }
  return 0;
}
