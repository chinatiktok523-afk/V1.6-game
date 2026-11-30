import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ColliderBox } from './arena';
import { REORG_DISTRICT_TERRAIN_PADS } from './worldDistrictLayout';

const DISTRICT_NODE_PREFIXES = [
  'Mansion_Estate',
  'Apex_Bay',
  'Smart_City',
  'Grand_East',
  'Grand_West',
  'Science_District',
];

const CELL_SIZE = 8;

interface WalkableTriStore {
  // 10 floats per tri: ax,ay,az, bx,by,bz, cx,cy,cz, isTerrainFlag (1 or 0)
  data: Float32Array;
  count: number;
  cells: Map<number, number[]>;
}

interface CachedWorldBundle {
  prototype: THREE.Group;
  walkable: WalkableTriStore;
  colliders: ColliderBox[];
}

let cachedBundle: CachedWorldBundle | null = null;
let loadingPromise: Promise<CachedWorldBundle | null> | null = null;

function hashCell(ix: number, iz: number): number {
  return (ix + 4096) * 8192 + (iz + 4096);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(0.0001, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function getDistrictPadFloorClamp(wx: number, wz: number, curWy: number): number {
  if (curWy <= -0.38) return curWy;
  let clampedY = curWy;
  for (let i = 0; i < REORG_DISTRICT_TERRAIN_PADS.length; i++) {
    const p = REORG_DISTRICT_TERRAIN_PADS[i];
    const dx = wx < p.minX ? p.minX - wx : wx > p.maxX ? wx - p.maxX : 0;
    const dz = wz < p.minZ ? p.minZ - wz : wz > p.maxZ ? wz - p.maxZ : 0;
    const dist = Math.hypot(dx, dz);
    if (dist === 0) {
      return Math.min(clampedY, -0.38);
    }
    if (dist < p.feather) {
      const t = smoothstep(0, p.feather, dist);
      const maxAllowed = -0.38 + t * (curWy - -0.38);
      clampedY = Math.min(clampedY, maxAllowed);
    }
  }
  return clampedY;
}

function isDistrictBatchNode(name: string): boolean {
  for (let i = 0; i < DISTRICT_NODE_PREFIXES.length; i++) {
    if (name.startsWith(DISTRICT_NODE_PREFIXES[i])) return true;
  }
  return false;
}

function normalizeWorldGlbPrototype(root: THREE.Group): void {
  // 1. Restore all 6 reorganized districts from their centered export ty back to ground Y = 0
  root.traverse((obj) => {
    if (obj.name && isDistrictBatchNode(obj.name)) {
      obj.position.y = 0;
    }
  });
  root.updateMatrixWorld(true);

  const _v = new THREE.Vector3();
  const _invMat = new THREE.Matrix4();

  // 2. Clamp Mega_Terrain vertices inside district footprints below -0.38m so terrain hills never
  //    poke through city streets, racetracks, courtyards, or building floors, while preserving mountains.
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const geo = obj.geometry as THREE.BufferGeometry;
    if (geo) geo.userData.isSharedGlbResource = true;

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    let isTransparentSurface = false;
    for (let mi = 0; mi < mats.length; mi++) {
      const m = mats[mi];
      if (!m) continue;
      m.userData.isSharedGlbResource = true;
      if (m.transparent && m.opacity < 0.88) {
        isTransparentSurface = true;
      }
      if (m instanceof THREE.MeshStandardMaterial) {
        m.envMapIntensity = Math.min(0.85, Math.max(0.35, m.envMapIntensity ?? 0.65));
      }
    }

    obj.receiveShadow = !isTransparentSurface;
    obj.castShadow = !isTransparentSurface && !obj.name.startsWith('Mega_Terrain');

    if (obj.name.startsWith('Mega_Terrain') && geo && geo.attributes.position) {
      const pos = geo.attributes.position as THREE.BufferAttribute;
      _invMat.copy(obj.matrixWorld).invert();
      let modified = false;
      for (let i = 0; i < pos.count; i++) {
        _v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
        const targetWy = getDistrictPadFloorClamp(_v.x, _v.z, _v.y);
        if (Math.abs(targetWy - _v.y) > 0.001) {
          _v.y = targetWy;
          _v.applyMatrix4(_invMat);
          pos.setY(i, _v.y);
          modified = true;
        }
      }
      if (modified) {
        pos.needsUpdate = true;
        geo.computeVertexNormals();
        geo.computeBoundingBox();
        geo.computeBoundingSphere();
      }
    }
  });
}

function buildWalkableAndColliders(root: THREE.Group): {
  walkable: WalkableTriStore;
  colliders: ColliderBox[];
} {
  root.updateMatrixWorld(true);

  const walkableChunks: number[] = [];
  const cells = new Map<number, number[]>();

  // 1m grid wall occupancy for vertical opaque faces -> greedy-merged ColliderBox[]
  // Keyed by (minYQuant, maxYQuant) -> Set of (gx, gz) cells
  const wallBuckets = new Map<string, { minY: number; maxY: number; cells: Set<number> }>();

  const _a = new THREE.Vector3();
  const _b = new THREE.Vector3();
  const _c = new THREE.Vector3();
  const _ab = new THREE.Vector3();
  const _ac = new THREE.Vector3();
  const _norm = new THREE.Vector3();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const isTransparent = mats.some((m) => m && m.transparent && m.opacity < 0.88);
    if (isTransparent) return;

    const geo = obj.geometry as THREE.BufferGeometry;
    const pos = geo.attributes.position;
    if (!pos) return;
    const index = geo.index;
    const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
    const isTerrain = obj.name.startsWith('Mega_Terrain') ? 1 : 0;
    const mw = obj.matrixWorld;

    for (let t = 0; t < triCount; t++) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

      _a.fromBufferAttribute(pos, i0).applyMatrix4(mw);
      _b.fromBufferAttribute(pos, i1).applyMatrix4(mw);
      _c.fromBufferAttribute(pos, i2).applyMatrix4(mw);

      _ab.subVectors(_b, _a);
      _ac.subVectors(_c, _a);
      _norm.crossVectors(_ab, _ac);
      const area2 = _norm.length();
      if (area2 < 1e-4) continue;
      const ny = _norm.y / area2;

      if (ny >= 0.55) {
        // Walkable / ground / ramp / roof / bridge deck triangle
        const triIdx = walkableChunks.length / 10;
        walkableChunks.push(_a.x, _a.y, _a.z, _b.x, _b.y, _b.z, _c.x, _c.y, _c.z, isTerrain);

        const minIx = Math.floor(Math.min(_a.x, _b.x, _c.x) / CELL_SIZE);
        const maxIx = Math.floor(Math.max(_a.x, _b.x, _c.x) / CELL_SIZE);
        const minIz = Math.floor(Math.min(_a.z, _b.z, _c.z) / CELL_SIZE);
        const maxIz = Math.floor(Math.max(_a.z, _b.z, _c.z) / CELL_SIZE);

        // Guard against any pathological giant mesh flooding thousands of cells
        if ((maxIx - minIx + 1) * (maxIz - minIz + 1) <= 900) {
          for (let ix = minIx; ix <= maxIx; ix++) {
            for (let iz = minIz; iz <= maxIz; iz++) {
              const key = hashCell(ix, iz);
              let list = cells.get(key);
              if (!list) {
                list = [];
                cells.set(key, list);
              }
              list.push(triIdx);
            }
          }
        }
      } else if (!isTerrain && Math.abs(ny) < 0.42) {
        // Vertical wall triangle -> quantize to 1m wall grid (skip low curbs <= 0.48m and extreme sky props > 65m)
        const minY = Math.min(_a.y, _b.y, _c.y);
        const maxY = Math.max(_a.y, _b.y, _c.y);
        if (maxY <= 0.48 || maxY - minY < 0.55 || minY > 65) continue;

        const qMinY = minY < 0.45 ? 0 : Math.round(minY * 2) / 2;
        const qMaxY = Math.round(maxY * 2) / 2;
        if (qMaxY - qMinY < 0.6) continue;

        const bucketKey = `${qMinY}_${qMaxY}`;
        let bucket = wallBuckets.get(bucketKey);
        if (!bucket) {
          bucket = { minY: qMinY, maxY: qMaxY, cells: new Set<number>() };
          wallBuckets.set(bucketKey, bucket);
        }

        // Rasterize triangle bounding span or edge samples onto 1m grid
        const minGx = Math.floor(Math.min(_a.x, _b.x, _c.x));
        const maxGx = Math.floor(Math.max(_a.x, _b.x, _c.x));
        const minGz = Math.floor(Math.min(_a.z, _b.z, _c.z));
        const maxGz = Math.floor(Math.max(_a.z, _b.z, _c.z));

        if ((maxGx - minGx + 1) * (maxGz - minGz + 1) <= 64) {
          // Sample along triangle edges for thin walls so diagonal walls don't inflate into huge squares
          const steps = Math.min(28, Math.max(1, Math.ceil(Math.max(maxGx - minGx, maxGz - minGz) * 1.5)));
          for (let s = 0; s <= steps; s++) {
            const u = s / steps;
            const px1 = _a.x + (_b.x - _a.x) * u;
            const pz1 = _a.z + (_b.z - _a.z) * u;
            const px2 = _a.x + (_c.x - _a.x) * u;
            const pz2 = _a.z + (_c.z - _a.z) * u;
            const px3 = _b.x + (_c.x - _b.x) * u;
            const pz3 = _b.z + (_c.z - _b.z) * u;
            bucket.cells.add(hashCell(Math.floor(px1), Math.floor(pz1)));
            bucket.cells.add(hashCell(Math.floor(px2), Math.floor(pz2)));
            bucket.cells.add(hashCell(Math.floor(px3), Math.floor(pz3)));
          }
        } else {
          // Long straight wall segment: sample edge midpoints/lines at 0.8m intervals
          const edges: Array<[THREE.Vector3, THREE.Vector3]> = [
            [_a, _b],
            [_b, _c],
            [_c, _a],
          ];
          for (let ei = 0; ei < 3; ei++) {
            const [p0, p1] = edges[ei];
            const len = Math.hypot(p1.x - p0.x, p1.z - p0.z);
            const steps = Math.min(180, Math.max(1, Math.ceil(len / 0.8)));
            for (let s = 0; s <= steps; s++) {
              const tStep = s / steps;
              const gx = Math.floor(p0.x + (p1.x - p0.x) * tStep);
              const gz = Math.floor(p0.z + (p1.z - p0.z) * tStep);
              bucket.cells.add(hashCell(gx, gz));
            }
          }
        }
      }
    }
  });

  // Greedy-merge contiguous 1m cells per height band into compact ColliderBox[]
  const colliders: ColliderBox[] = [];
  for (const bucket of wallBuckets.values()) {
    const visited = new Set<number>();
    const sorted = Array.from(bucket.cells).sort((a, b) => a - b);
    for (let i = 0; i < sorted.length; i++) {
      const startKey = sorted[i];
      if (visited.has(startKey)) continue;
      const iz0 = (startKey % 8192) - 4096;
      const ix0 = Math.floor(startKey / 8192) - 4096;

      // Expand along X first, then Z
      let w = 1;
      while (w < 48) {
        const nk = hashCell(ix0 + w, iz0);
        if (!bucket.cells.has(nk) || visited.has(nk)) break;
        w++;
      }
      let d = 1;
      outer: while (d < 48) {
        for (let dx = 0; dx < w; dx++) {
          const nk = hashCell(ix0 + dx, iz0 + d);
          if (!bucket.cells.has(nk) || visited.has(nk)) break outer;
        }
        d++;
      }

      for (let dx = 0; dx < w; dx++) {
        for (let dz = 0; dz < d; dz++) {
          visited.add(hashCell(ix0 + dx, iz0 + dz));
        }
      }

      const minX = ix0;
      const maxX = ix0 + w;
      const minZ = iz0;
      const maxZ = iz0 + d;
      colliders.push({
        minX,
        maxX,
        minY: bucket.minY,
        maxY: bucket.maxY,
        minZ,
        maxZ,
        cx: (minX + maxX) * 0.5,
        cz: (minZ + maxZ) * 0.5,
        halfW: w * 0.5,
        halfD: d * 0.5,
        rotY: 0,
        cosY: 1,
        sinY: 0,
        surface: 'concrete',
      });
    }
  }

  return {
    walkable: {
      data: new Float32Array(walkableChunks),
      count: walkableChunks.length / 10,
      cells,
    },
    colliders,
  };
}

export function queryGlbGroundHeight(
  walkable: WalkableTriStore,
  x: number,
  z: number,
  currentY?: number,
): number | null {
  const ix = Math.floor(x / CELL_SIZE);
  const iz = Math.floor(z / CELL_SIZE);
  const triIndices = walkable.cells.get(hashCell(ix, iz));
  if (!triIndices || triIndices.length === 0) return null;

  const d = walkable.data;
  let bestY = -Infinity;
  let found = false;

  for (let i = 0; i < triIndices.length; i++) {
    const base = triIndices[i] * 10;
    const ax = d[base];
    const ay = d[base + 1];
    const az = d[base + 2];
    const bx = d[base + 3];
    const by = d[base + 4];
    const bz = d[base + 5];
    const cx = d[base + 6];
    const cy = d[base + 7];
    const cz = d[base + 8];
    const isTerrain = d[base + 9] > 0.5;

    // 2D bounding rejection
    const minX = ax < bx ? (ax < cx ? ax : cx) : bx < cx ? bx : cx;
    const maxX = ax > bx ? (ax > cx ? ax : cx) : bx > cx ? bx : cx;
    if (x < minX - 0.08 || x > maxX + 0.08) continue;
    const minZ = az < bz ? (az < cz ? az : cz) : bz < cz ? bz : cz;
    const maxZ = az > bz ? (az > cz ? az : cz) : bz > cz ? bz : cz;
    if (z < minZ - 0.08 || z > maxZ + 0.08) continue;

    // Barycentric coordinates in XZ plane
    const v0x = cx - ax;
    const v0z = cz - az;
    const v1x = bx - ax;
    const v1z = bz - az;
    const v2x = x - ax;
    const v2z = z - az;

    const dot00 = v0x * v0x + v0z * v0z;
    const dot01 = v0x * v1x + v0z * v1z;
    const dot02 = v0x * v2x + v0z * v2z;
    const dot11 = v1x * v1x + v1z * v1z;
    const dot12 = v1x * v2x + v1z * v2z;

    const denom = dot00 * dot11 - dot01 * dot01;
    if (Math.abs(denom) < 1e-6) continue;
    const invDenom = 1 / denom;
    const u = (dot11 * dot02 - dot01 * dot12) * invDenom;
    const v = (dot00 * dot12 - dot01 * dot02) * invDenom;

    if (u >= -0.025 && v >= -0.025 && u + v <= 1.025) {
      const y = ay + u * (cy - ay) + v * (by - ay);
      if (currentY !== undefined) {
        if (y > currentY + 1.35) continue;
      } else {
        // When spawning/sampling without currentY, ignore high building roofs above 2.2m
        if (!isTerrain && y > 2.2) continue;
      }
      if (!found || y > bestY) {
        bestY = y;
        found = true;
      }
    }
  }

  return found ? bestY : null;
}

interface WorldChunksManifest {
  format: 'gzip-glb' | 'raw-glb';
  chunks: string[];
  totalCompressedBytes: number;
  totalRawBytes: number;
}

async function readResponseWithProgress(
  resp: Response,
  onDelta: (bytes: number) => void,
): Promise<Uint8Array> {
  if (!resp.body) {
    const ab = await resp.arrayBuffer();
    onDelta(ab.byteLength);
    return new Uint8Array(ab);
  }
  const reader = resp.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      parts.push(value);
      total += value.byteLength;
      onDelta(value.byteLength);
    }
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (let i = 0; i < parts.length; i++) {
    out.set(parts[i], off);
    off += parts[i].byteLength;
  }
  return out;
}

async function fetchWorldGlbBuffer(
  url: string,
  onProgress?: (fraction: number) => void,
): Promise<ArrayBuffer> {
  const manifestUrl = url.replace(/\.glb(?:\?.*)?$/i, '.chunks.json');
  if (manifestUrl !== url) {
    try {
      const mResp = await fetch(manifestUrl);
      if (mResp.ok) {
        const manifest = (await mResp.json()) as WorldChunksManifest;
        if (Array.isArray(manifest.chunks) && manifest.chunks.length > 0) {
          const totalBytes = Math.max(1, manifest.totalCompressedBytes || 1);
          let receivedBytes = 0;
          const chunkArrays = await Promise.all(
            manifest.chunks.map(async (chunkUrl) => {
              const cResp = await fetch(chunkUrl);
              if (!cResp.ok) {
                throw new Error(`HTTP ${cResp.status} loading ${chunkUrl}`);
              }
              return readResponseWithProgress(cResp, (delta) => {
                receivedBytes += delta;
                onProgress?.(Math.min(0.82, (receivedBytes / totalBytes) * 0.82));
              });
            }),
          );

          const combinedSize = chunkArrays.reduce((sum, arr) => sum + arr.byteLength, 0);
          const merged = new Uint8Array(combinedSize);
          let off = 0;
          for (let i = 0; i < chunkArrays.length; i++) {
            merged.set(chunkArrays[i], off);
            off += chunkArrays[i].byteLength;
          }

          if (manifest.format === 'gzip-glb') {
            if (typeof DecompressionStream === 'undefined') {
              throw new Error('Browser DecompressionStream API unavailable for gzip-glb world');
            }
            const ds = new DecompressionStream('gzip');
            const decompressedStream = new Blob([merged]).stream().pipeThrough(ds);
            const buffer = await new Response(decompressedStream).arrayBuffer();
            onProgress?.(0.86);
            return buffer;
          }

          onProgress?.(0.86);
          return merged.buffer;
        }
      }
    } catch (manifestErr) {
      console.warn('Chunked world manifest load failed, falling back to single GLB:', manifestErr);
    }
  }

  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`HTTP ${resp.status} loading ${url}`);

  const total = Number(resp.headers.get('content-length') || 0);
  if (resp.body && total > 0 && onProgress) {
    let received = 0;
    const merged = await readResponseWithProgress(resp, (delta) => {
      received += delta;
      onProgress(Math.min(0.85, (received / total) * 0.85));
    });
    return merged.buffer.slice(merged.byteOffset, merged.byteOffset + merged.byteLength) as ArrayBuffer;
  }

  const buffer = await resp.arrayBuffer();
  onProgress?.(0.85);
  return buffer;
}

export async function preloadWorldGlb(
  url = './assets/world/reorganized_open_world_v1.glb',
  onProgress?: (fraction: number) => void,
): Promise<boolean> {
  if (cachedBundle) {
    onProgress?.(1);
    return true;
  }
  if (loadingPromise) {
    const res = await loadingPromise;
    onProgress?.(1);
    return res !== null;
  }
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return false;
  }

  loadingPromise = (async () => {
    try {
      const buffer = await fetchWorldGlbBuffer(url, onProgress);

      const loader = new GLTFLoader();
      const gltf = await loader.parseAsync(buffer, './assets/world/');
      onProgress?.(0.93);

      const prototype = gltf.scene;
      prototype.name = 'ReorganizedOpenWorldGLB';
      normalizeWorldGlbPrototype(prototype);

      const { walkable, colliders } = buildWalkableAndColliders(prototype);
      onProgress?.(1);

      cachedBundle = { prototype, walkable, colliders };
      return cachedBundle;
    } catch (err) {
      console.error('Failed to preload world GLB:', err);
      return null;
    } finally {
      loadingPromise = null;
    }
  })();

  const bundle = await loadingPromise;
  return bundle !== null;
}

export function hasLoadedWorldGlb(): boolean {
  return cachedBundle !== null;
}

export function instantiateWorldGlb(isSoftwareGl: boolean): {
  group: THREE.Group;
  colliders: ColliderBox[];
  queryGroundHeight: (x: number, z: number, currentY?: number) => number | null;
} | null {
  if (!cachedBundle) return null;
  const clone = cachedBundle.prototype.clone(true);
  clone.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const isTransparentSurface = mats.some((m) => m && m.transparent && m.opacity < 0.88);
      obj.receiveShadow = !isTransparentSurface;
      obj.castShadow = !isSoftwareGl && !isTransparentSurface && !obj.name.startsWith('Mega_Terrain');
    }
  });
  const walkable = cachedBundle.walkable;
  return {
    group: clone,
    colliders: cachedBundle.colliders,
    queryGroundHeight: (x: number, z: number, currentY?: number) =>
      queryGlbGroundHeight(walkable, x, z, currentY),
  };
}
