import * as THREE from 'three';
import type { RunwayEntity, TaxiNode, TaxiSegment } from '../core/types';
import { getGlowSpriteTexture, getSignageTexture } from './textures';

export interface AirfieldLightingSystem {
  group: THREE.Group;
  update: (
    timeSec: number,
    nightFactor: number,
    visibilityM: number,
    runways: RunwayEntity[],
  ) => void;
  dispose: () => void;
}

interface LightRecord {
  x: number;
  y: number;
  z: number;
  baseColor: THREE.Color;
  haloScale: number;
  category:
    | 'rwy_edge'
    | 'rwy_center'
    | 'rwy_end0'
    | 'rwy_end1'
    | 'als_end0'
    | 'als_end1'
    | 'rabbit_end0'
    | 'rabbit_end1'
    | 'papi'
    | 'twy_edge'
    | 'twy_center'
    | 'guard_a'
    | 'guard_b'
    | 'stop_bar';
  runwayId?: string;
  seqIndex?: number; // for sequenced ALS rabbit strobes
}

function runwayBasis(headingDeg: number): {
  dirX: number;
  dirZ: number;
  rightX: number;
  rightZ: number;
} {
  // Aviation North = -Z, East = +X
  const rad = THREE.MathUtils.degToRad(headingDeg);
  const dirX = Math.sin(rad);
  const dirZ = -Math.cos(rad);
  const rightX = -dirZ;
  const rightZ = dirX;
  return { dirX, dirZ, rightX, rightZ };
}

export function createAirfieldLightingSystem(
  runways: RunwayEntity[],
  taxiNodes: TaxiNode[],
  taxiSegments: TaxiSegment[],
): AirfieldLightingSystem {
  const group = new THREE.Group();
  group.name = 'airfield_lighting_system';

  const disposables: Array<{ dispose: () => void }> = [];
  const records: LightRecord[] = [];
  const standPools: Array<{ x: number; z: number }> = [];

  const C_WHITE = new THREE.Color('#fff9ec');
  const C_AMBER = new THREE.Color('#ffaa1d');
  const C_GREEN = new THREE.Color('#1ce86e');
  const C_RED = new THREE.Color('#ff2924');
  const C_BLUE = new THREE.Color('#2888ff');
  const C_ALS_WHITE = new THREE.Color('#ffffff');

  // -------------------------------------------------------------------------
  // 1. Collect Runway Lights (Edge, Centerline, Threshold/End, ALS, Rabbit, PAPI)
  // -------------------------------------------------------------------------
  for (const rwy of runways) {
    const { dirX, dirZ, rightX, rightZ } = runwayBasis(rwy.headingDeg);
    const halfL = rwy.length * 0.5;
    const halfW = rwy.width * 0.5 + 1.4;
    const amberZone = Math.min(600, rwy.length * 0.28);

    // Runway Edge Lights (white, turning amber in last 600m at both ends)
    const edgeStep = 48;
    const edgeCount = Math.max(4, Math.floor(rwy.length / edgeStep));
    for (let i = 0; i <= edgeCount; i++) {
      const s = -halfL + (i / edgeCount) * rwy.length;
      const distFromEnd = Math.min(s + halfL, halfL - s);
      const isAmber = distFromEnd < amberZone;
      for (const side of [-1, 1]) {
        records.push({
          x: rwy.x + dirX * s + rightX * (side * halfW),
          y: 0.42,
          z: rwy.z + dirZ * s + rightZ * (side * halfW),
          baseColor: isAmber ? C_AMBER : C_WHITE,
          haloScale: 4.8,
          category: 'rwy_edge',
          runwayId: rwy.id,
        });
      }
    }

    // Runway Centerline Inset Lights
    const clStep = 45;
    const clCount = Math.max(6, Math.floor((rwy.length - 80) / clStep));
    for (let i = 0; i <= clCount; i++) {
      const s = -halfL + 40 + (i / clCount) * (rwy.length - 80);
      const distFromEnd = Math.min(s + halfL, halfL - s);
      const col = distFromEnd < 220 ? C_RED : distFromEnd < 480 && i % 2 === 0 ? C_RED : C_WHITE;
      records.push({
        x: rwy.x + dirX * s,
        y: 0.14,
        z: rwy.z + dirZ * s,
        baseColor: col,
        haloScale: 3.6,
        category: 'rwy_center',
        runwayId: rwy.id,
      });
    }

    // Threshold / End Bars (End 0 at -halfL, End 1 at +halfL)
    const barLamps = 10;
    for (const endIdx of [0, 1] as const) {
      const sEnd = endIdx === 0 ? -halfL : halfL;
      const cat = endIdx === 0 ? 'rwy_end0' : 'rwy_end1';
      for (let i = 0; i < barLamps; i++) {
        const lat = -halfW * 0.88 + (i / (barLamps - 1)) * halfW * 1.76;
        records.push({
          x: rwy.x + dirX * sEnd + rightX * lat,
          y: 0.35,
          z: rwy.z + dirZ * sEnd + rightZ * lat,
          baseColor: endIdx === 0 ? C_GREEN : C_RED,
          haloScale: 5.2,
          category: cat,
          runwayId: rwy.id,
        });
      }

      // ALS (Approach Lighting System): Crossbars extending 340m outward from threshold
      // + Sequenced Flashing "Rabbit" Strobes racing inward toward threshold!
      const outSign = endIdx === 0 ? -1 : 1;
      const alsCat = endIdx === 0 ? 'als_end0' : 'als_end1';
      const rabbitCat = endIdx === 0 ? 'rabbit_end0' : 'rabbit_end1';
      const alsRows = 11;
      for (let row = 1; row <= alsRows; row++) {
        const distOut = row * 30;
        const s = sEnd + outSign * distOut;
        // Wide decision crossbar at 150m (row 5) and 300m (row 10)
        const lateralOffsets =
          row === 5
            ? [-16, -12, -8, -4, 0, 4, 8, 12, 16]
            : row === 10
              ? [-12, -8, -4, 0, 4, 8, 12]
              : [-3.5, 0, 3.5];

        for (const lat of lateralOffsets) {
          records.push({
            x: rwy.x + dirX * s + rightX * lat,
            y: 0.72,
            z: rwy.z + dirZ * s + rightZ * lat,
            baseColor: C_ALS_WHITE,
            haloScale: 5.8,
            category: alsCat,
            runwayId: rwy.id,
          });
        }

        // Sequenced Rabbit Strobe on centerline (seqIndex: 0 = farthest, alsRows-1 = closest to threshold)
        records.push({
          x: rwy.x + dirX * s,
          y: 0.95,
          z: rwy.z + dirZ * s,
          baseColor: C_ALS_WHITE,
          haloScale: 10.5,
          category: rabbitCat,
          runwayId: rwy.id,
          seqIndex: alsRows - row,
        });
      }

      // PAPI (4-unit Precision Approach Path Indicator on left side of TDZ)
      const papiS = sEnd - outSign * Math.min(260, rwy.length * 0.22);
      const papiLeftSign = endIdx === 0 ? -1 : 1;
      const papiBaseLat = papiLeftSign * (halfW + 10.5);
      for (let p = 0; p < 4; p++) {
        const lat = papiBaseLat + papiLeftSign * (p * 3.2);
        const px = rwy.x + dirX * papiS + rightX * lat;
        const pz = rwy.z + dirZ * papiS + rightZ * lat;
        records.push({
          x: px,
          y: 0.78,
          z: pz,
          // Authentic 3° glidepath indication: 2 white + 2 red
          baseColor: p < 2 ? C_WHITE : C_RED,
          haloScale: 6.4,
          category: 'papi',
          runwayId: rwy.id,
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // 2. Collect Taxiway Edge (Cobalt Blue), Centerline (Emerald Green) & Hold-Short Stop Bars
  // -------------------------------------------------------------------------
  const nodeMap = new Map<string, TaxiNode>();
  for (const n of taxiNodes) {
    nodeMap.set(n.id, n);
  }

  for (const seg of taxiSegments) {
    if (seg.isRunway) continue;
    const a = nodeMap.get(seg.from);
    const b = nodeMap.get(seg.to);
    if (!a || !b) continue;

    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 4) continue;

    const ux = dx / len;
    const uz = dz / len;
    const rx = -uz;
    const rz = ux;
    const twyHalfW = Math.min(13.5, Math.max(8.5, seg.maxWingspan * 0.26));

    const step = 22;
    const count = Math.max(2, Math.floor(len / step));
    for (let i = 1; i < count; i++) {
      const t = i / count;
      const mx = a.x + dx * t;
      const mz = a.z + dz * t;

      // Emerald green centerline
      records.push({
        x: mx,
        y: 0.14,
        z: mz,
        baseColor: C_GREEN,
        haloScale: 2.9,
        category: 'twy_center',
      });

      // Cobalt blue edge lights on both sides
      for (const side of [-1, 1]) {
        records.push({
          x: mx + rx * (side * twyHalfW),
          y: 0.38,
          z: mz + rz * (side * twyHalfW),
          baseColor: C_BLUE,
          haloScale: 3.4,
          category: 'twy_edge',
        });
      }
    }
  }

  // Hold-Short Runway Guard Wig-Wags (alternating amber) + Red Stop Bar + ICAO Signage
  const signPostMat = new THREE.MeshStandardMaterial({ color: '#2b313a', roughness: 0.6, metalness: 0.6 });
  const signHousingMat = new THREE.MeshStandardMaterial({ color: '#1b2028', roughness: 0.5, metalness: 0.5 });
  disposables.push(signPostMat, signHousingMat);

  const signBoxGeo = new THREE.BoxGeometry(3.8, 1.35, 0.28);
  const signLegGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.65, 6);
  disposables.push(signBoxGeo, signLegGeo);

  let signCount = 0;
  for (const node of taxiNodes) {
    if (node.kind === 'hold_short') {
      // Find direction toward nearest runway or connected segment to orient stop bar cleanly
      let dirX = 1;
      let dirZ = 0;
      for (const seg of taxiSegments) {
        if (seg.from === node.id || seg.to === node.id) {
          const otherId = seg.from === node.id ? seg.to : seg.from;
          const other = nodeMap.get(otherId);
          if (other) {
            const d = Math.hypot(other.x - node.x, other.z - node.z);
            if (d > 1) {
              dirX = (other.x - node.x) / d;
              dirZ = (other.z - node.z) / d;
              break;
            }
          }
        }
      }
      const perpX = -dirZ;
      const perpZ = dirX;

      // Red Stop Bar inset lights across taxiway width
      for (let i = -2; i <= 2; i++) {
        records.push({
          x: node.x + perpX * (i * 3.4),
          y: 0.16,
          z: node.z + perpZ * (i * 3.4),
          baseColor: C_RED,
          haloScale: 3.8,
          category: 'stop_bar',
        });
      }

      // Alternating Runway Guard ("Wig-Wag") Amber lights flanking hold-short line
      records.push({
        x: node.x + perpX * 11.5,
        y: 0.72,
        z: node.z + perpZ * 11.5,
        baseColor: C_AMBER,
        haloScale: 5.2,
        category: 'guard_a',
      });
      records.push({
        x: node.x - perpX * 11.5,
        y: 0.72,
        z: node.z - perpZ * 11.5,
        baseColor: C_AMBER,
        haloScale: 5.2,
        category: 'guard_b',
      });

      // Authentic ICAO Red/White Mandatory Runway Hold-Short Board
      if (signCount < 32) {
        const label = node.label ?? '09-27';
        const faceTex = getSignageTexture(label, '#c9362b', '#f6f8fa');
        const faceMat = new THREE.MeshBasicMaterial({ map: faceTex });
        disposables.push(faceMat);

        const signGroup = new THREE.Group();
        signGroup.position.set(node.x + perpX * 13.8, 0, node.z + perpZ * 13.8);
        signGroup.rotation.y = Math.atan2(dirX, dirZ);

        const board = new THREE.Mesh(signBoxGeo, [
          signHousingMat,
          signHousingMat,
          signHousingMat,
          signHousingMat,
          faceMat,
          faceMat,
        ]);
        board.position.y = 1.05;
        signGroup.add(board);

        for (const lx of [-1.2, 1.2]) {
          const leg = new THREE.Mesh(signLegGeo, signPostMat);
          leg.position.set(lx, 0.32, 0);
          signGroup.add(leg);
        }
        group.add(signGroup);
        signCount++;
      }
    } else if (node.kind === 'taxiway' && node.label && signCount < 44) {
      // ICAO Yellow/Black Taxiway Location & Direction Sign
      const faceTex = getSignageTexture(node.label, '#f0b418', '#15181c');
      const faceMat = new THREE.MeshBasicMaterial({ map: faceTex });
      disposables.push(faceMat);

      const signGroup = new THREE.Group();
      signGroup.position.set(node.x + 13.0, 0, node.z + 13.0);
      const board = new THREE.Mesh(signBoxGeo, [
        signHousingMat,
        signHousingMat,
        signHousingMat,
        signHousingMat,
        faceMat,
        faceMat,
      ]);
      board.position.y = 1.05;
      signGroup.add(board);
      for (const lx of [-1.2, 1.2]) {
        const leg = new THREE.Mesh(signLegGeo, signPostMat);
        leg.position.set(lx, 0.32, 0);
        signGroup.add(leg);
      }
      group.add(signGroup);
      signCount++;
    } else if (node.kind === 'stand') {
      standPools.push({ x: node.x, z: node.z });
    }
  }

  // -------------------------------------------------------------------------
  // 3. Build InstancedMeshes for Lamp Fixtures + Additive Glow Halos + Apron Flood Pools
  // -------------------------------------------------------------------------
  const totalLights = Math.max(1, records.length);

  // Fixture glowing bulb core
  const bulbGeo = new THREE.OctahedronGeometry(0.28, 1);
  const bulbMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const bulbInst = new THREE.InstancedMesh(bulbGeo, bulbMat, totalLights);
  bulbInst.frustumCulled = false;

  // Additive radial glow halo (horizontal ground reflection disc + vertical crossed glow)
  const glowTex = getGlowSpriteTexture();
  const haloPlaneA = new THREE.PlaneGeometry(1, 1);
  const haloPlaneB = new THREE.PlaneGeometry(1, 1);
  haloPlaneB.rotateX(-Math.PI * 0.5);
  // Merge into one crisp low-poly 2-quad billboard+ground halo geometry so halos glow from both top-down & low-angle cameras!
  const haloGeo = mergeTwoPlanes(haloPlaneA, haloPlaneB);
  haloPlaneA.dispose();
  haloPlaneB.dispose();

  const haloMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: '#ffffff',
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const haloInst = new THREE.InstancedMesh(haloGeo, haloMat, totalLights);
  haloInst.frustumCulled = false;

  disposables.push(bulbGeo, bulbMat, haloGeo, haloMat);
  group.add(bulbInst, haloInst);

  // Apron LED 5000K Floodlight Pools projected onto concrete stands at night
  let poolInst: THREE.InstancedMesh | null = null;
  let poolMat: THREE.MeshBasicMaterial | null = null;
  if (standPools.length > 0) {
    const poolGeo = new THREE.PlaneGeometry(46, 46);
    poolGeo.rotateX(-Math.PI * 0.5);
    poolMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: '#dceeff',
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    poolInst = new THREE.InstancedMesh(poolGeo, poolMat, standPools.length);
    poolInst.frustumCulled = false;
    const dummyPool = new THREE.Object3D();
    for (let i = 0; i < standPools.length; i++) {
      const sp = standPools[i]!;
      dummyPool.position.set(sp.x, 0.08, sp.z);
      dummyPool.updateMatrix();
      poolInst.setMatrixAt(i, dummyPool.matrix);
    }
    poolInst.instanceMatrix.needsUpdate = true;
    disposables.push(poolGeo, poolMat);
    group.add(poolInst);
  }

  // Pre-populate static positions & colors
  const dummy = new THREE.Object3D();
  const scratchColor = new THREE.Color();

  for (let i = 0; i < records.length; i++) {
    const rec = records[i]!;
    dummy.position.set(rec.x, rec.y, rec.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    bulbInst.setMatrixAt(i, dummy.matrix);

    dummy.scale.setScalar(rec.haloScale);
    dummy.updateMatrix();
    haloInst.setMatrixAt(i, dummy.matrix);

    bulbInst.setColorAt(i, rec.baseColor);
    haloInst.setColorAt(i, rec.baseColor);
  }
  bulbInst.instanceMatrix.needsUpdate = true;
  haloInst.instanceMatrix.needsUpdate = true;
  if (bulbInst.instanceColor) bulbInst.instanceColor.needsUpdate = true;
  if (haloInst.instanceColor) haloInst.instanceColor.needsUpdate = true;

  // Lookup map reused every frame without allocation
  const activeEndByRunway = new Map<string, 0 | 1>();

  const update = (
    timeSec: number,
    nightFactor: number,
    visibilityM: number,
    liveRunways: RunwayEntity[],
  ): void => {
    activeEndByRunway.clear();
    for (const r of liveRunways) {
      activeEndByRunway.set(r.id, r.activeEnd);
    }

    // Airfield lighting intensity rises at dusk/night OR during low-visibility fog/rain/snow
    const lowVisBoost = visibilityM < 5000 ? Math.min(1, (5000 - visibilityM) / 3500) : 0;
    const lightStrength = Math.min(1, Math.max(nightFactor * 1.15, lowVisBoost * 0.95));

    haloMat.opacity = 0.14 + lightStrength * 0.86;
    if (poolMat) {
      poolMat.opacity = nightFactor * 0.34;
    }

    // Sequenced ALS "rabbit" strobe races from row 0 -> 10 at ~2.2 sweeps/sec
    const rabbitSlot = Math.floor(timeSec * 22) % 14;
    const wigWagA = Math.sin(timeSec * 5.2) > 0;
    const stopBarPulse = 0.72 + Math.sin(timeSec * 4.0) * 0.28;

    for (let i = 0; i < records.length; i++) {
      const rec = records[i]!;
      const activeEnd = rec.runwayId !== undefined ? (activeEndByRunway.get(rec.runwayId) ?? 0) : 0;

      let intensity = 0.35 + lightStrength * 0.85;
      scratchColor.copy(rec.baseColor);

      if (rec.category === 'rwy_end0') {
        scratchColor.copy(activeEnd === 0 ? C_GREEN : C_RED);
      } else if (rec.category === 'rwy_end1') {
        scratchColor.copy(activeEnd === 1 ? C_GREEN : C_RED);
      } else if (rec.category === 'als_end0') {
        intensity = activeEnd === 0 ? 0.35 + lightStrength * 0.95 : 0.04;
      } else if (rec.category === 'als_end1') {
        intensity = activeEnd === 1 ? 0.35 + lightStrength * 0.95 : 0.04;
      } else if (rec.category === 'rabbit_end0') {
        const isLit = activeEnd === 0 && rec.seqIndex === rabbitSlot;
        intensity = isLit ? 1.8 : 0.0;
      } else if (rec.category === 'rabbit_end1') {
        const isLit = activeEnd === 1 && rec.seqIndex === rabbitSlot;
        intensity = isLit ? 1.8 : 0.0;
      } else if (rec.category === 'guard_a') {
        intensity = wigWagA ? 1.25 : 0.08;
      } else if (rec.category === 'guard_b') {
        intensity = !wigWagA ? 1.25 : 0.08;
      } else if (rec.category === 'stop_bar') {
        intensity = (0.45 + lightStrength * 0.75) * stopBarPulse;
      } else if (rec.category === 'papi') {
        intensity = 0.65 + lightStrength * 0.7;
      }

      scratchColor.multiplyScalar(intensity);
      bulbInst.setColorAt(i, scratchColor);
      haloInst.setColorAt(i, scratchColor);
    }

    if (bulbInst.instanceColor) bulbInst.instanceColor.needsUpdate = true;
    if (haloInst.instanceColor) haloInst.instanceColor.needsUpdate = true;
  };

  // Run initial update so lights have clean initial state
  update(0, 0.25, 10000, runways);

  const dispose = (): void => {
    for (const d of disposables) {
      d.dispose();
    }
    bulbInst.dispose();
    haloInst.dispose();
    if (poolInst) poolInst.dispose();
  };

  return { group, update, dispose };
}

/**
 * Merges two simple PlaneGeometries into a single BufferGeometry (zero external imports).
 */
function mergeTwoPlanes(a: THREE.PlaneGeometry, b: THREE.PlaneGeometry): THREE.BufferGeometry {
  const posA = a.attributes.position!;
  const posB = b.attributes.position!;
  const uvA = a.attributes.uv!;
  const uvB = b.attributes.uv!;
  const idxA = a.index!;
  const idxB = b.index!;

  const totalVerts = posA.count + posB.count;
  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  positions.set(posA.array as Float32Array, 0);
  positions.set(posB.array as Float32Array, posA.count * 3);
  uvs.set(uvA.array as Float32Array, 0);
  uvs.set(uvB.array as Float32Array, uvA.count * 2);

  const indices = new Uint16Array(idxA.count + idxB.count);
  for (let i = 0; i < idxA.count; i++) {
    indices[i] = idxA.getX(i);
  }
  for (let i = 0; i < idxB.count; i++) {
    indices[idxA.count + i] = idxB.getX(i) + posA.count;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}
