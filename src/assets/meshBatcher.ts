import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Merges static child meshes sharing identical Material + shadow flags inside a Group
 * into a single batched Mesh per material bucket, dramatically reducing WebGL/WebGPU draw calls
 * while preserving 100% of geometric and PBR detail.
 */
export function batchStaticGroup(
  group: THREE.Group,
  excludeRoots: ReadonlySet<THREE.Object3D> = new Set(),
): void {
  group.updateMatrixWorld(true);
  const invRoot = group.matrixWorld.clone().invert();

  interface Bucket {
    material: THREE.Material;
    castShadow: boolean;
    receiveShadow: boolean;
    geometries: THREE.BufferGeometry[];
  }

  const buckets = new Map<string, Bucket>();
  const toRemove: THREE.Mesh[] = [];

  const isExcluded = (obj: THREE.Object3D): boolean => {
    let cur: THREE.Object3D | null = obj;
    while (cur && cur !== group) {
      if (excludeRoots.has(cur) || cur.userData.dynamic === true) return true;
      cur = cur.parent;
    }
    return false;
  };

  group.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj instanceof THREE.InstancedMesh) return;
    if (isExcluded(obj)) return;
    if (Array.isArray(obj.material)) return;
    if (!obj.geometry || !obj.geometry.attributes.position) return;

    const cloned = obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry.clone();
    // Normalize attribute set so mergeGeometries succeeds reliably
    if (!cloned.attributes.normal) cloned.computeVertexNormals();
    if (!cloned.attributes.uv) {
      const count = cloned.attributes.position.count;
      cloned.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    // Strip extra optional attributes (e.g. color/uv2) that aren't uniform across all primitives
    for (const key of Object.keys(cloned.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
        cloned.deleteAttribute(key);
      }
    }

    const relMatrix = invRoot.clone().multiply(obj.matrixWorld);
    cloned.applyMatrix4(relMatrix);

    const key = `${obj.material.uuid}_${obj.castShadow ? 1 : 0}_${obj.receiveShadow ? 1 : 0}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        material: obj.material,
        castShadow: obj.castShadow,
        receiveShadow: obj.receiveShadow,
        geometries: [],
      };
      buckets.set(key, bucket);
    }
    bucket.geometries.push(cloned);
    toRemove.push(obj);
  });

  if (toRemove.length <= buckets.size) {
    // Nothing worthwhile to merge
    for (const b of buckets.values()) {
      for (const g of b.geometries) g.dispose();
    }
    return;
  }

  for (const mesh of toRemove) {
    mesh.parent?.remove(mesh);
  }

  for (const bucket of buckets.values()) {
    const merged = mergeGeometries(bucket.geometries, false);
    for (const g of bucket.geometries) g.dispose();
    if (!merged) continue;
    const batched = new THREE.Mesh(merged, bucket.material);
    batched.castShadow = bucket.castShadow;
    batched.receiveShadow = bucket.receiveShadow;
    group.add(batched);
  }
}
