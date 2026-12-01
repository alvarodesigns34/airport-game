import * as THREE from 'three';
import type { BuildingEntity, StandEntity } from '../core/types';
import {
  getGlowSpriteTexture,
  getSignageTexture,
  getTerminalFacadeEmissiveTexture,
  getTerminalFacadeTexture,
  getTowerGlassTexture,
} from './textures';

export interface BuildingVisualResult {
  group: THREE.Group;
  roofGroup?: THREE.Group;
  radarDish?: THREE.Object3D;
  update?: (dt: number, nightFactor: number, cutaway: boolean) => void;
}

export interface JetwayRig {
  group: THREE.Group;
  setExtension(progress01: number): void;
}

// ---------------------------------------------------------------------------
// Shared Architectural PBR Materials
// ---------------------------------------------------------------------------

interface ArchMaterials {
  concreteLight: THREE.MeshStandardMaterial;
  concreteMid: THREE.MeshStandardMaterial;
  concreteDark: THREE.MeshStandardMaterial;
  steelAnodized: THREE.MeshStandardMaterial;
  steelLight: THREE.MeshStandardMaterial;
  roofMembrane: THREE.MeshStandardMaterial;
  timberWarm: THREE.MeshStandardMaterial;
  terrazzoFloor: THREE.MeshStandardMaterial;
  redPaint: THREE.MeshStandardMaterial;
  yellowSafety: THREE.MeshStandardMaterial;
  orangeSafety: THREE.MeshStandardMaterial;
  ecoGreen: THREE.MeshStandardMaterial;
  solarGlass: THREE.MeshStandardMaterial;
  tankWhite: THREE.MeshStandardMaterial;
  blueAccent: THREE.MeshStandardMaterial;
  asphaltDark: THREE.MeshStandardMaterial;
  glassClear: THREE.MeshStandardMaterial;
}

let cachedArchMats: ArchMaterials | null = null;

function getArchMaterials(): ArchMaterials {
  if (cachedArchMats) return cachedArchMats;
  cachedArchMats = {
    concreteLight: new THREE.MeshStandardMaterial({
      color: '#cfd2ce',
      roughness: 0.78,
      metalness: 0.04,
    }),
    concreteMid: new THREE.MeshStandardMaterial({
      color: '#9ca09c',
      roughness: 0.82,
      metalness: 0.04,
    }),
    concreteDark: new THREE.MeshStandardMaterial({
      color: '#5a6068',
      roughness: 0.84,
      metalness: 0.08,
    }),
    steelAnodized: new THREE.MeshStandardMaterial({
      color: '#464e58',
      roughness: 0.34,
      metalness: 0.8,
    }),
    steelLight: new THREE.MeshStandardMaterial({
      color: '#bcc4ce',
      roughness: 0.28,
      metalness: 0.72,
    }),
    roofMembrane: new THREE.MeshStandardMaterial({
      color: '#d8dde2',
      roughness: 0.48,
      metalness: 0.24,
    }),
    timberWarm: new THREE.MeshStandardMaterial({
      color: '#9f754d',
      roughness: 0.68,
      metalness: 0.04,
    }),
    terrazzoFloor: new THREE.MeshStandardMaterial({
      color: '#d5d1c8',
      roughness: 0.36,
      metalness: 0.06,
    }),
    redPaint: new THREE.MeshStandardMaterial({
      color: '#c9362b',
      roughness: 0.42,
      metalness: 0.14,
    }),
    yellowSafety: new THREE.MeshStandardMaterial({
      color: '#f0b418',
      roughness: 0.46,
      metalness: 0.08,
    }),
    orangeSafety: new THREE.MeshStandardMaterial({
      color: '#e06d24',
      roughness: 0.46,
      metalness: 0.12,
    }),
    ecoGreen: new THREE.MeshStandardMaterial({
      color: '#2c7d5c',
      roughness: 0.44,
      metalness: 0.14,
    }),
    solarGlass: new THREE.MeshStandardMaterial({
      color: '#162d54',
      roughness: 0.1,
      metalness: 0.55,
      envMapIntensity: 1.8,
    }),
    tankWhite: new THREE.MeshStandardMaterial({
      color: '#ebedf0',
      roughness: 0.32,
      metalness: 0.28,
    }),
    blueAccent: new THREE.MeshStandardMaterial({
      color: '#25587c',
      roughness: 0.4,
      metalness: 0.22,
    }),
    asphaltDark: new THREE.MeshStandardMaterial({
      color: '#32363c',
      roughness: 0.82,
      metalness: 0.0,
    }),
    glassClear: new THREE.MeshStandardMaterial({
      color: '#739cb4',
      roughness: 0.08,
      metalness: 0.15,
      transparent: true,
      opacity: 0.62,
      envMapIntensity: 1.7,
    }),
  };
  return cachedArchMats;
}

function makeTerminalFacadeMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: getTerminalFacadeTexture(),
    emissiveMap: getTerminalFacadeEmissiveTexture(),
    emissive: new THREE.Color('#ffd394'),
    emissiveIntensity: 0.1,
    roughness: 0.1,
    metalness: 0.16,
    envMapIntensity: 1.6,
  });
}

function makeTowerGlassMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: getTowerGlassTexture(),
    emissive: new THREE.Color('#47c8cf'),
    emissiveIntensity: 0.14,
    roughness: 0.08,
    metalness: 0.18,
    transparent: true,
    opacity: 0.84,
    envMapIntensity: 1.85,
  });
}

function createObstructionBeacon(y: number, x = 0, z = 0): THREE.Mesh {
  const glowTex = getGlowSpriteTexture();
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.28, 8, 8),
    new THREE.MeshBasicMaterial({ color: '#ff3022' }),
  );
  mesh.position.set(x, y, z);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: '#ff3624',
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  sprite.scale.setScalar(3.4);
  mesh.add(sprite);
  return mesh;
}

// ---------------------------------------------------------------------------
// 1. Control Towers (tower_small, tower_large)
// ---------------------------------------------------------------------------

function buildControlTower(building: BuildingEntity, isLarge: boolean): BuildingVisualResult {
  const mats = getArchMaterials();
  const group = new THREE.Group();
  const baseW = building.width;
  const baseD = building.depth;
  const shaftH = isLarge ? 38 : 22;

  // Base operations podium with glass entrance & HVAC roof units
  const podiumH = isLarge ? 6.5 : 4.5;
  const podium = new THREE.Mesh(
    new THREE.BoxGeometry(baseW * 0.9, podiumH, baseD * 0.86),
    mats.concreteLight,
  );
  podium.position.y = podiumH * 0.5;
  podium.castShadow = true;
  podium.receiveShadow = true;
  group.add(podium);

  const podiumGlassMat = makeTerminalFacadeMaterial();
  const podiumRibbon = new THREE.Mesh(
    new THREE.BoxGeometry(baseW * 0.91, podiumH * 0.45, baseD * 0.87),
    podiumGlassMat,
  );
  podiumRibbon.position.y = podiumH * 0.52;
  group.add(podiumRibbon);

  // Sculpted tapered concrete/steel tower shaft
  const shaftBottomR = isLarge ? 4.4 : 3.0;
  const shaftTopR = isLarge ? 3.2 : 2.2;
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(shaftTopR, shaftBottomR, shaftH, 8),
    mats.concreteLight,
  );
  shaft.position.y = podiumH + shaftH * 0.5;
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  group.add(shaft);

  // Exterior architectural steel ribs & vertical elevator/stair core
  const coreW = isLarge ? 2.4 : 1.7;
  const core = new THREE.Mesh(
    new THREE.BoxGeometry(coreW, shaftH + 1.5, coreW * 1.15),
    mats.steelAnodized,
  );
  core.position.set(0, podiumH + shaftH * 0.5, -shaftBottomR * 0.72);
  core.castShadow = true;
  group.add(core);

  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const rib = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, shaftH, 0.7),
      mats.steelAnodized,
    );
    rib.position.set(
      Math.cos(angle) * (shaftTopR + 0.35),
      podiumH + shaftH * 0.5,
      Math.sin(angle) * (shaftTopR + 0.35),
    );
    rib.rotation.y = -angle;
    group.add(rib);
  }

  // Equipment sub-cab collar deck
  const collarY = podiumH + shaftH;
  const collarR = isLarge ? 6.4 : 4.5;
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(collarR, shaftTopR * 1.15, 2.8, 12),
    mats.concreteDark,
  );
  collar.position.y = collarY + 1.4;
  collar.castShadow = true;
  group.add(collar);

  // Exterior catwalk railing around cab deck
  const rail = new THREE.Mesh(
    new THREE.TorusGeometry(collarR * 1.03, 0.1, 6, 24).rotateX(Math.PI * 0.5),
    mats.steelLight,
  );
  rail.position.y = collarY + 3.4;
  group.add(rail);

  // Canted outward-angled green-tinted panoramic ATC Cab (8-sided frustum, wider at top!)
  const cabH = isLarge ? 4.8 : 3.6;
  const cabY = collarY + 2.8;
  const cabBotR = collarR * 0.88;
  const cabTopR = collarR * 1.12;
  const cabGlassMat = makeTowerGlassMaterial();
  const cabGlass = new THREE.Mesh(
    new THREE.CylinderGeometry(cabTopR, cabBotR, cabH, 10, 1, true),
    cabGlassMat,
  );
  cabGlass.position.y = cabY + cabH * 0.5;
  group.add(cabGlass);

  // Anodized aluminum angled window mullions
  for (let i = 0; i < 10; i++) {
    const angle = (i / 10) * Math.PI * 2;
    const midR = (cabBotR + cabTopR) * 0.5;
    const mullion = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, cabH * 1.04, 0.22),
      mats.steelAnodized,
    );
    mullion.position.set(Math.cos(angle) * midR, cabY + cabH * 0.5, Math.sin(angle) * midR);
    mullion.rotation.y = -angle;
    mullion.rotation.z = -Math.atan2(cabTopR - cabBotR, cabH);
    group.add(mullion);
  }

  // Interior glowing ATC radar consoles visible through green cab glass!
  const consoleMat = new THREE.MeshStandardMaterial({
    color: '#202a36',
    emissive: new THREE.Color('#38c6d6'),
    emissiveIntensity: 0.65,
    roughness: 0.35,
  });
  const consoleRing = new THREE.Mesh(
    new THREE.CylinderGeometry(cabBotR * 0.68, cabBotR * 0.72, 1.15, 10),
    consoleMat,
  );
  consoleRing.position.y = cabY + 0.65;
  group.add(consoleRing);

  // Overhanging aerodynamic ATC cab roof slab
  const roofY = cabY + cabH;
  const roofCap = new THREE.Mesh(
    new THREE.CylinderGeometry(cabTopR * 0.84, cabTopR * 1.16, 1.35, 10),
    mats.steelAnodized,
  );
  roofCap.position.y = roofY + 0.65;
  roofCap.castShadow = true;
  group.add(roofCap);

  // Rooftop Rotating ASR Primary Surveillance Radar Dish
  const radarPivot = new THREE.Group();
  radarPivot.position.set(0, roofY + 1.5, 0);

  const radarPedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.55, 0.75, 1.8, 10),
    mats.steelLight,
  );
  radarPedestal.position.y = 0.9;
  radarPivot.add(radarPedestal);

  const dishW = isLarge ? 5.6 : 3.8;
  const dishH = isLarge ? 2.1 : 1.4;
  const dishBack = new THREE.Mesh(
    new THREE.BoxGeometry(dishW, dishH, 0.28),
    mats.orangeSafety,
  );
  dishBack.position.set(0, 2.2, 0);
  radarPivot.add(dishBack);

  const dishFront = new THREE.Mesh(
    new THREE.BoxGeometry(dishW * 0.94, dishH * 0.85, 0.14),
    mats.tankWhite,
  );
  dishFront.position.set(0, 2.2, 0.2);
  radarPivot.add(dishFront);

  // Secondary SSR bar antenna above primary dish
  const ssrBar = new THREE.Mesh(
    new THREE.BoxGeometry(dishW * 0.8, 0.32, 0.18),
    mats.steelLight,
  );
  ssrBar.position.set(0, 2.2 + dishH * 0.68, 0.05);
  radarPivot.add(ssrBar);

  group.add(radarPivot);

  // VHF comms whip antennas & red aviation obstruction beacons
  const beacons: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const ax = Math.cos(a) * cabTopR * 0.74;
    const az = Math.sin(a) * cabTopR * 0.74;
    const mastH = isLarge ? 4.4 : 3.0;
    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.08, mastH, 6),
      mats.steelLight,
    );
    mast.position.set(ax, roofY + 1.2 + mastH * 0.5, az);
    group.add(mast);
    if (i < 2) {
      const b = createObstructionBeacon(roofY + 1.3 + mastH, ax, az);
      group.add(b);
      beacons.push(b);
    }
  }

  let pulseT = 0;
  const update = (dt: number, nightFactor: number): void => {
    radarPivot.rotation.y += dt * (isLarge ? 1.45 : 1.85);
    pulseT += dt * 3.1;
    const beaconOn = Math.sin(pulseT) > -0.15;
    for (const b of beacons) {
      b.visible = beaconOn;
    }
    cabGlassMat.emissiveIntensity = 0.14 + nightFactor * 0.92;
    podiumGlassMat.emissiveIntensity = 0.08 + nightFactor * 1.15;
    consoleMat.emissiveIntensity = 0.45 + nightFactor * 1.1;
  };

  return { group, radarDish: radarPivot, update };
}

// ---------------------------------------------------------------------------
// 2. Passenger Terminals with Full Interior + Cutaway Roof Group
// ---------------------------------------------------------------------------

function buildTerminal(
  building: BuildingEntity,
  tier: 'small' | 'regional' | 'international' | 'mega',
): BuildingVisualResult {
  const mats = getArchMaterials();
  const group = new THREE.Group();
  const roofGroup = new THREE.Group();
  roofGroup.name = 'terminalRoof';

  const W = building.width;
  const D = building.depth;
  const wallH =
    tier === 'small' ? 7.2 : tier === 'regional' ? 9.5 : tier === 'international' ? 12.2 : 14.5;

  // --- Terrazzo Foundation Floor ---
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(W + 2.4, 0.55, D + 2.4),
    mats.concreteMid,
  );
  slab.position.y = 0.275;
  slab.receiveShadow = true;
  group.add(slab);

  const floor = new THREE.Mesh(
    new THREE.BoxGeometry(W - 0.6, 0.14, D - 0.6),
    mats.terrazzoFloor,
  );
  floor.position.y = 0.58;
  floor.receiveShadow = true;
  group.add(floor);

  // --- Curtain Wall Glass Perimeter (lower half opaque cutaway-safe when roof hidden) ---
  const facadeMat = makeTerminalFacadeMaterial();
  const wallThick = 0.45;
  const frontWall = new THREE.Mesh(new THREE.BoxGeometry(W, wallH, wallThick), facadeMat);
  frontWall.position.set(0, 0.55 + wallH * 0.5, D * 0.5 - wallThick * 0.5);
  frontWall.castShadow = true;
  group.add(frontWall);

  const backWall = new THREE.Mesh(new THREE.BoxGeometry(W, wallH, wallThick), facadeMat);
  backWall.position.set(0, 0.55 + wallH * 0.5, -D * 0.5 + wallThick * 0.5);
  backWall.castShadow = true;
  group.add(backWall);

  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(wallThick, wallH, D - 0.8), facadeMat);
  leftWall.position.set(-W * 0.5 + wallThick * 0.5, 0.55 + wallH * 0.5, 0);
  group.add(leftWall);

  const rightWall = new THREE.Mesh(new THREE.BoxGeometry(wallThick, wallH, D - 0.8), facadeMat);
  rightWall.position.set(W * 0.5 - wallThick * 0.5, 0.55 + wallH * 0.5, 0);
  group.add(rightWall);

  // Structural interior steel columns
  const colSpacing = 12;
  const colCount = Math.max(3, Math.floor(W / colSpacing));
  for (let i = 0; i <= colCount; i++) {
    const cx = -W * 0.44 + (i / colCount) * W * 0.88;
    for (const cz of [-D * 0.34, D * 0.34]) {
      const col = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.38, wallH, 8),
        mats.steelAnodized,
      );
      col.position.set(cx, 0.55 + wallH * 0.5, cz);
      group.add(col);
    }
  }

  // --- FULL MODELED INTERIOR (Visible clearly in Cutaway Mode & through Glass) ---
  const interior = new THREE.Group();
  interior.position.y = 0.65;

  const boardEmissiveMat = new THREE.MeshStandardMaterial({
    color: '#172230',
    emissive: new THREE.Color('#38a6d6'),
    emissiveIntensity: 0.85,
    roughness: 0.25,
  });

  const shopGlowMat = new THREE.MeshStandardMaterial({
    color: '#2c251d',
    emissive: new THREE.Color('#ffbe66'),
    emissiveIntensity: 0.7,
    roughness: 0.35,
  });

  // 1. Check-in desks along landside (-Z) with glowing flight information boards
  const deskCount = Math.max(3, Math.floor(W / 12));
  const deskZoneZ = -D * 0.28;
  for (let i = 0; i < deskCount; i++) {
    const dx = -W * 0.38 + (i / Math.max(1, deskCount - 1)) * W * 0.76;
    const desk = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.15, 1.6), mats.concreteLight);
    desk.position.set(dx, 0.58, deskZoneZ);
    interior.add(desk);

    const counterTop = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.14, 1.7), mats.timberWarm);
    counterTop.position.set(dx, 1.2, deskZoneZ);
    interior.add(counterTop);

    // Overhead glowing FIDS flight board
    const board = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.0, 0.22), boardEmissiveMat);
    board.position.set(dx, 2.8, deskZoneZ - 0.6);
    interior.add(board);
  }

  // 2. Security X-Ray Lanes in central spine
  const laneCount = Math.max(2, Math.floor(W / 18));
  for (let i = 0; i < laneCount; i++) {
    const lx = -W * 0.28 + (i / Math.max(1, laneCount - 1)) * W * 0.56;
    const tunnel = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.4, 3.6), mats.steelAnodized);
    tunnel.position.set(lx, 0.7, -D * 0.04);
    interior.add(tunnel);

    const arch = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.3, 0.45), mats.blueAccent);
    arch.position.set(lx + 1.7, 1.15, -D * 0.04);
    interior.add(arch);
  }

  // 3. Rows of Gate Waiting Seating along airside (+Z)
  const seatBlocks = Math.max(3, Math.floor(W / 14));
  for (let i = 0; i < seatBlocks; i++) {
    const sx = -W * 0.38 + (i / Math.max(1, seatBlocks - 1)) * W * 0.76;
    for (let row = 0; row < 2; row++) {
      const bench = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.55, 0.85), mats.blueAccent);
      bench.position.set(sx, 0.42, D * 0.24 + row * 2.1);
      interior.add(bench);
      const backrest = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.55, 0.18), mats.steelAnodized);
      backrest.position.set(sx, 0.82, D * 0.24 + row * 2.1 - 0.35);
      interior.add(backrest);
    }
  }

  // 4. Duty-Free / Retail Storefront Kiosks & Baggage Carousel
  const retailCount = tier === 'small' ? 1 : tier === 'regional' ? 2 : 4;
  for (let i = 0; i < retailCount; i++) {
    const rx = -W * 0.34 + ((i + 0.5) / retailCount) * W * 0.68;
    const shop = new THREE.Mesh(new THREE.BoxGeometry(6.5, 3.0, 4.0), shopGlowMat);
    shop.position.set(rx, 1.5, D * 0.05);
    interior.add(shop);
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(7.0, 0.35, 4.4), mats.timberWarm);
    canopy.position.set(rx, 3.15, D * 0.05);
    interior.add(canopy);
  }

  // Baggage Claim Oval Carousel on one flank
  const carousel = new THREE.Mesh(
    new THREE.TorusGeometry(Math.min(4.2, D * 0.15), 0.55, 8, 20).rotateX(Math.PI * 0.5),
    mats.asphaltDark,
  );
  carousel.position.set(W * 0.35, 0.55, -D * 0.05);
  interior.add(carousel);

  group.add(interior);

  // --- Exterior Drop-Off Canopy on Landside (-Z) ---
  const dropCanopy = new THREE.Mesh(
    new THREE.BoxGeometry(W * 0.78, 0.45, 5.4),
    mats.steelLight,
  );
  dropCanopy.position.set(0, 4.8, -D * 0.5 - 2.6);
  dropCanopy.castShadow = true;
  group.add(dropCanopy);

  const supportCount = Math.max(3, Math.floor(W / 18));
  for (let i = 0; i < supportCount; i++) {
    const px = -W * 0.36 + (i / Math.max(1, supportCount - 1)) * W * 0.72;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 4.6, 8), mats.steelAnodized);
    post.position.set(px, 2.3, -D * 0.5 - 4.6);
    group.add(post);
  }

  // --- Curved Steel-Truss Cantilevered Architectural Roof (inside roofGroup for Cutaway!) ---
  const roofBaseY = 0.55 + wallH;
  const roofOverhangW = W + 6.5;
  const roofOverhangD = D + 7.2;

  // Sculpted wave/vaulted roof profile
  const archShape = new THREE.Shape();
  const halfD = roofOverhangD * 0.5;
  const crownH = tier === 'mega' ? 5.2 : tier === 'international' ? 4.0 : tier === 'regional' ? 3.0 : 2.1;
  archShape.moveTo(-halfD, 0);
  archShape.quadraticCurveTo(0, crownH * 1.65, halfD, 0.6);
  archShape.lineTo(halfD, -0.55);
  archShape.quadraticCurveTo(0, crownH * 1.65 - 1.15, -halfD, -0.75);
  archShape.closePath();

  const roofGeo = new THREE.ExtrudeGeometry(archShape, {
    depth: roofOverhangW,
    bevelEnabled: true,
    bevelThickness: 0.25,
    bevelSize: 0.25,
    bevelSegments: 2,
  });
  roofGeo.rotateY(Math.PI * 0.5);
  roofGeo.translate(-roofOverhangW * 0.5, roofBaseY, 0);
  const mainRoof = new THREE.Mesh(roofGeo, mats.roofMembrane);
  mainRoof.castShadow = true;
  mainRoof.receiveShadow = true;
  roofGroup.add(mainRoof);

  // Exposed structural curved truss ribs & glass skylights
  const ribCount = Math.max(4, Math.floor(W / 10));
  for (let i = 0; i <= ribCount; i++) {
    const rx = -W * 0.48 + (i / ribCount) * W * 0.96;
    const rib = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.75, roofOverhangD * 0.94),
      mats.steelAnodized,
    );
    rib.position.set(rx, roofBaseY + crownH * 0.72, 0);
    roofGroup.add(rib);
  }

  // Skylight glass ribbon along ridge
  const skylight = new THREE.Mesh(
    new THREE.BoxGeometry(W * 0.84, 0.25, D * 0.22),
    mats.glassClear,
  );
  skylight.position.set(0, roofBaseY + crownH * 0.92, 0);
  roofGroup.add(skylight);

  // Subtle rooftop mechanical penthouse units (international & mega)
  if (tier === 'international' || tier === 'mega') {
    for (const side of [-1, 1]) {
      const hvac = new THREE.Mesh(new THREE.BoxGeometry(6.5, 2.0, 4.2), mats.steelAnodized);
      hvac.position.set(side * W * 0.28, roofBaseY + crownH * 0.65, -D * 0.16);
      roofGroup.add(hvac);
    }
  }

  group.add(roofGroup);

  // Warm interior floor wash glow plane at night
  const interiorGlowMat = new THREE.MeshBasicMaterial({
    color: '#ffcf88',
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const glowPlane = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.92, D * 0.88), interiorGlowMat);
  glowPlane.rotation.x = -Math.PI * 0.5;
  glowPlane.position.y = 0.78;
  group.add(glowPlane);

  frontWall.userData.dynamic = true;
  backWall.userData.dynamic = true;
  leftWall.userData.dynamic = true;
  rightWall.userData.dynamic = true;

  // Smooth roof cutaway & night lighting update
  let roofOpacity = 1;
  const update = (dt: number, nightFactor: number, cutaway: boolean): void => {
    const targetVis = cutaway ? 0 : 1;
    roofOpacity += (targetVis - roofOpacity) * Math.min(1, dt * 14);
    if (cutaway) {
      roofGroup.visible = false;
    } else {
      roofGroup.visible = true;
      roofGroup.position.y = (1 - roofOpacity) * 4.5;
    }

    // Lower curtain wall height slightly during cutaway so interior & walking passengers are crystal-clear
    const wallScaleY = cutaway ? 0.30 : 1.0;
    frontWall.scale.y = wallScaleY;
    frontWall.position.y = 0.55 + wallH * wallScaleY * 0.5;
    backWall.scale.y = wallScaleY;
    backWall.position.y = 0.55 + wallH * wallScaleY * 0.5;
    leftWall.scale.y = wallScaleY;
    leftWall.position.y = 0.55 + wallH * wallScaleY * 0.5;
    rightWall.scale.y = wallScaleY;
    rightWall.position.y = 0.55 + wallH * wallScaleY * 0.5;

    facadeMat.emissiveIntensity = 0.08 + nightFactor * 1.25;
    shopGlowMat.emissiveIntensity = 0.4 + nightFactor * 1.15;
    boardEmissiveMat.emissiveIntensity = 0.65 + nightFactor * 0.85;
    interiorGlowMat.opacity = nightFactor * (cutaway ? 0.28 : 0.12);
  };

  return { group, roofGroup, update };
}

// ---------------------------------------------------------------------------
// 3. Animated Telescoping Jetway Rig
// ---------------------------------------------------------------------------

export function createJetwayRig(stand: StandEntity): JetwayRig {
  const mats = getArchMaterials();
  const group = new THREE.Group();
  group.name = `jetway_${stand.id}`;
  group.position.set(stand.x, 0, stand.z);
  group.rotation.y = THREE.MathUtils.degToRad(stand.headingDeg);

  // Anchor offset: positioned toward terminal side (+Z ahead & +X port door side of parked aircraft)
  const bridgeRoot = new THREE.Group();
  const anchorX = stand.sizeClass === 'large' ? 14 : 10;
  const anchorZ = stand.sizeClass === 'large' ? 20 : 14;
  bridgeRoot.position.set(anchorX, 0, anchorZ);
  // Aim bridge diagonally back toward parked aircraft forward left door
  bridgeRoot.rotation.y = Math.atan2(-anchorX * 0.72, -anchorZ * 0.72);
  group.add(bridgeRoot);

  const deckY = stand.sizeClass === 'large' ? 5.2 : 4.2;

  // Fixed Rotunda support column & cylindrical pivot drum
  const rotundaCol = new THREE.Mesh(
    new THREE.CylinderGeometry(0.65, 0.85, deckY - 0.6, 12),
    mats.concreteMid,
  );
  rotundaCol.position.y = (deckY - 0.6) * 0.5;
  rotundaCol.castShadow = true;
  bridgeRoot.add(rotundaCol);

  const rotunda = new THREE.Mesh(
    new THREE.CylinderGeometry(1.75, 1.75, 2.9, 16),
    mats.steelLight,
  );
  rotunda.position.y = deckY;
  rotunda.castShadow = true;
  bridgeRoot.add(rotunda);

  // Outer fixed tunnel section
  const outerLen = 7.5;
  const outerTunnel = new THREE.Mesh(
    new THREE.BoxGeometry(2.3, 2.65, outerLen),
    mats.tankWhite,
  );
  outerTunnel.position.set(0, deckY, outerLen * 0.5 + 0.8);
  outerTunnel.castShadow = true;
  bridgeRoot.add(outerTunnel);

  const windowStrip = new THREE.Mesh(
    new THREE.BoxGeometry(2.36, 0.9, outerLen * 0.82),
    mats.glassClear,
  );
  windowStrip.position.set(0, deckY + 0.25, outerLen * 0.5 + 0.8);
  bridgeRoot.add(windowStrip);

  // Inner telescoping section + drive bogie + accordion bellows cab
  const telescopeGroup = new THREE.Group();
  bridgeRoot.add(telescopeGroup);

  const innerLen = 8.0;
  const innerTunnel = new THREE.Mesh(
    new THREE.BoxGeometry(2.05, 2.4, innerLen),
    mats.concreteLight,
  );
  innerTunnel.position.set(0, deckY, outerLen * 0.5 + 2.2);
  innerTunnel.castShadow = true;
  telescopeGroup.add(innerTunnel);

  // Wheeled drive bogie column supporting outer end of telescoping tunnel
  const bogieZ = outerLen * 0.5 + 4.8;
  const driveCol = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.32, deckY - 0.8, 10),
    mats.steelAnodized,
  );
  driveCol.position.set(0, (deckY - 0.8) * 0.5 + 0.4, bogieZ);
  telescopeGroup.add(driveCol);

  const bogieAxle = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.45, 0.65), mats.yellowSafety);
  bogieAxle.position.set(0, 0.52, bogieZ);
  telescopeGroup.add(bogieAxle);

  const wheelGeo = new THREE.CylinderGeometry(0.48, 0.48, 0.36, 12).rotateZ(Math.PI * 0.5);
  const tireMat = new THREE.MeshStandardMaterial({ color: '#1e2024', roughness: 0.88 });
  for (const sx of [-1.25, 1.25]) {
    const w = new THREE.Mesh(wheelGeo, tireMat);
    w.position.set(sx, 0.48, bogieZ);
    telescopeGroup.add(w);
  }

  // Cab & accordion bellows canopy that mates with aircraft fuselage
  const cab = new THREE.Mesh(new THREE.BoxGeometry(2.35, 2.55, 1.9), mats.steelAnodized);
  cab.position.set(0, deckY, bogieZ + 1.6);
  telescopeGroup.add(cab);

  const bellows = new THREE.Mesh(new THREE.BoxGeometry(2.25, 2.45, 1.1), mats.asphaltDark);
  bellows.position.set(0, deckY, bogieZ + 2.8);
  telescopeGroup.add(bellows);

  const setExtension = (progress01: number): void => {
    const t = Math.max(0, Math.min(1, progress01));
    const maxExtend = stand.sizeClass === 'large' ? 8.8 : 6.4;
    telescopeGroup.position.z = t * maxExtend;
    bellows.scale.z = 0.55 + t * 0.85;
  };

  setExtension(stand.jetwayProgress);

  return { group, setExtension };
}

// ---------------------------------------------------------------------------
// 4. Stand Markings & Apron Floodlight Mast
// ---------------------------------------------------------------------------

export function createStandMarkingsGroup(stand: StandEntity): THREE.Group {
  const group = new THREE.Group();
  group.name = `stand_markings_${stand.id}`;
  group.position.set(stand.x, 0.04, stand.z);
  group.rotation.y = THREE.MathUtils.degToRad(stand.headingDeg);

  const size =
    stand.sizeClass === 'large' || stand.sizeClass === 'cargo'
      ? 58
      : stand.sizeClass === 'medium'
        ? 40
        : 28;
  const half = size * 0.5;

  const yellowMat = new THREE.MeshBasicMaterial({ color: '#f0b418', depthWrite: false });
  const blackMat = new THREE.MeshBasicMaterial({ color: '#1b1e22', depthWrite: false });
  const redMat = new THREE.MeshBasicMaterial({ color: '#c9362b', depthWrite: false });

  // Black contrast border + Yellow lead-in centerline
  const borderLine = new THREE.Mesh(new THREE.PlaneGeometry(0.65, size * 0.84), blackMat);
  borderLine.rotation.x = -Math.PI * 0.5;
  group.add(borderLine);

  const centerLine = new THREE.Mesh(new THREE.PlaneGeometry(0.32, size * 0.82), yellowMat);
  centerLine.rotation.x = -Math.PI * 0.5;
  centerLine.position.y = 0.008;
  group.add(centerLine);

  // Nosewheel stop bars
  for (const offset of [half * 0.34, half * 0.48]) {
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 0.36), yellowMat);
    bar.rotation.x = -Math.PI * 0.5;
    bar.position.set(0, 0.01, offset);
    group.add(bar);
  }

  // Red Equipment Restraint Box (ERA perimeter around aircraft stand)
  const eraW = size * 0.88;
  const eraD = size * 0.86;
  const stripeW = 0.28;
  const sides: Array<[number, number, number, number]> = [
    [0, -eraD * 0.5, eraW, stripeW],
    [0, eraD * 0.5, eraW, stripeW],
    [-eraW * 0.5, 0, stripeW, eraD],
    [eraW * 0.5, 0, stripeW, eraD],
  ];
  for (const [sx, sz, sw, sd] of sides) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(sw, sd), redMat);
    m.rotation.x = -Math.PI * 0.5;
    m.position.set(sx, 0.012, sz);
    group.add(m);
  }

  // Painted Stand Label Decal (e.g., "A1") on pavement
  const labelTex = getSignageTexture(stand.label, '#f0b418', '#15181c');
  const labelMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(5.6, 2.4),
    new THREE.MeshBasicMaterial({ map: labelTex, depthWrite: false }),
  );
  labelMesh.rotation.x = -Math.PI * 0.5;
  labelMesh.position.set(0, 0.016, half * 0.68);
  group.add(labelMesh);

  // Apron LED Floodlight Mast on front-corner of stand
  const mats = getArchMaterials();
  const mastH = stand.sizeClass === 'large' ? 18 : 13.5;
  const mastGroup = new THREE.Group();
  mastGroup.position.set(-half * 0.86, 0, half * 0.82);

  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.28, mastH, 8),
    mats.steelAnodized,
  );
  pole.position.y = mastH * 0.5;
  pole.castShadow = true;
  mastGroup.add(pole);

  const crossBar = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.32, 0.6), mats.steelLight);
  crossBar.position.set(0.4, mastH, -0.3);
  crossBar.rotation.y = Math.PI * 0.25;
  mastGroup.add(crossBar);

  // 3 LED 5000K floodlight lamp heads
  const lampHeadMat = new THREE.MeshBasicMaterial({ color: '#edf6ff' });
  for (const lx of [-0.85, 0, 0.85]) {
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.28, 0.35), lampHeadMat);
    head.position.set(lx, -0.1, 0.15);
    crossBar.add(head);
  }
  group.add(mastGroup);

  return group;
}

// ---------------------------------------------------------------------------
// 5. All Remaining Specialized Airport Buildings (Zero Plain Grey Boxes!)
// ---------------------------------------------------------------------------

function buildCargoTerminal(b: BuildingEntity): BuildingVisualResult {
  const mats = getArchMaterials();
  const g = new THREE.Group();
  const W = b.width;
  const D = b.depth;
  const H = 11.5;

  // Concrete freight apron foundation
  const base = new THREE.Mesh(new THREE.BoxGeometry(W + 4, 0.6, D + 4), mats.concreteMid);
  base.position.y = 0.3;
  base.receiveShadow = true;
  g.add(base);

  // Main industrial warehouse body with structural pilasters
  const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D * 0.82), mats.concreteLight);
  body.position.set(0, 0.6 + H * 0.5, 0);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Sawtooth / pitched steel hangar roof
  const roof = new THREE.Mesh(new THREE.BoxGeometry(W + 1.8, 1.1, D * 0.9), mats.steelAnodized);
  roof.position.set(0, 0.6 + H + 0.55, 0);
  roof.castShadow = true;
  g.add(roof);

  // Orange logistics stripe & clerestory windows
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(W + 0.2, 1.3, D * 0.83), mats.orangeSafety);
  stripe.position.set(0, H - 1.2, 0);
  g.add(stripe);

  const winMat = makeTerminalFacadeMaterial();
  const clerestory = new THREE.Mesh(new THREE.BoxGeometry(W * 0.92, 1.6, D * 0.84), winMat);
  clerestory.position.set(0, H - 3.0, 0);
  g.add(clerestory);

  // Airside & landside roller shutter cargo doors
  const doorCount = Math.max(4, Math.floor(W / 10));
  for (let i = 0; i < doorCount; i++) {
    const dx = -W * 0.4 + (i / Math.max(1, doorCount - 1)) * W * 0.8;
    for (const side of [-1, 1]) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(4.6, 4.8, 0.35), mats.steelAnodized);
      door.position.set(dx, 3.0, side * (D * 0.41 + 0.1));
      g.add(door);
      const bumper = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.35, 0.5), mats.yellowSafety);
      bumper.position.set(dx, 0.75, side * (D * 0.41 + 0.3));
      g.add(bumper);
    }
  }

  // Stacked aluminum ULD cargo containers on apron outside
  for (let i = 0; i < 4; i++) {
    const uld = new THREE.Mesh(new THREE.BoxGeometry(3.1, 1.9, 2.4), mats.steelLight);
    uld.position.set(-W * 0.32 + i * 5.2, 1.55, D * 0.47);
    uld.castShadow = true;
    g.add(uld);
  }

  return {
    group: g,
    update: (_dt, night) => {
      winMat.emissiveIntensity = 0.1 + night * 1.1;
    },
  };
}

function buildFuelDepot(b: BuildingEntity, isSaf: boolean): BuildingVisualResult {
  const mats = getArchMaterials();
  const g = new THREE.Group();
  const W = b.width;
  const D = b.depth;

  // Concrete containment bund wall
  const pad = new THREE.Mesh(new THREE.BoxGeometry(W, 0.4, D), mats.concreteMid);
  pad.position.y = 0.2;
  pad.receiveShadow = true;
  g.add(pad);

  const bundH = 1.2;
  const wallN = new THREE.Mesh(new THREE.BoxGeometry(W, bundH, 0.45), mats.concreteDark);
  wallN.position.set(0, bundH * 0.5, D * 0.5 - 0.22);
  g.add(wallN);
  const wallS = wallN.clone();
  wallS.position.z = -D * 0.5 + 0.22;
  g.add(wallS);
  const wallE = new THREE.Mesh(new THREE.BoxGeometry(0.45, bundH, D), mats.concreteDark);
  wallE.position.set(W * 0.5 - 0.22, bundH * 0.5, 0);
  g.add(wallE);
  const wallW = wallE.clone();
  wallW.position.x = -W * 0.5 + 0.22;
  g.add(wallW);

  // Gleaming cylindrical Jet-A1 / SAF storage tanks with hazard bands
  const tankCount = isSaf ? 3 : 2;
  const tankR = isSaf ? 3.8 : 4.4;
  const tankH = isSaf ? 8.2 : 6.8;
  for (let i = 0; i < tankCount; i++) {
    const tx = -W * 0.28 + (i / Math.max(1, tankCount - 1)) * W * 0.52;
    const tank = new THREE.Mesh(
      new THREE.CylinderGeometry(tankR, tankR, tankH, 20),
      mats.tankWhite,
    );
    tank.position.set(tx, 0.4 + tankH * 0.5, -D * 0.12);
    tank.castShadow = true;
    g.add(tank);

    // Domed roof cap
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(tankR, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.45),
      mats.tankWhite,
    );
    dome.position.set(tx, 0.4 + tankH - 0.3, -D * 0.12);
    g.add(dome);

    // Hazard / Eco identification collar band
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(tankR + 0.08, tankR + 0.08, 0.9, 20),
      isSaf ? mats.ecoGreen : mats.yellowSafety,
    );
    band.position.set(tx, 0.4 + tankH * 0.68, -D * 0.12);
    g.add(band);
  }

  // Overhead fuel manifold piping & pump house
  const pipe = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.32, W * 0.72, 10).rotateZ(Math.PI * 0.5),
    isSaf ? mats.ecoGreen : mats.redPaint,
  );
  pipe.position.set(0, 3.2, D * 0.22);
  g.add(pipe);

  const pumpHouse = new THREE.Mesh(new THREE.BoxGeometry(5.5, 3.2, 4.0), mats.steelAnodized);
  pumpHouse.position.set(W * 0.28, 2.0, D * 0.24);
  pumpHouse.castShadow = true;
  g.add(pumpHouse);

  // SAF bio-refinery distillation towers & flare stack
  if (isSaf) {
    for (const sx of [-W * 0.34, -W * 0.22]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, 13.5, 14), mats.steelLight);
      col.position.set(sx, 7.1, D * 0.22);
      col.castShadow = true;
      g.add(col);
    }
    g.add(createObstructionBeacon(14.4, -W * 0.34, D * 0.22));
  }

  return { group: g };
}

function buildSolarFarm(b: BuildingEntity): BuildingVisualResult {
  const mats = getArchMaterials();
  const g = new THREE.Group();
  const W = b.width;
  const D = b.depth;

  // Gravel maintenance base pad
  const pad = new THREE.Mesh(new THREE.BoxGeometry(W, 0.22, D), mats.concreteMid);
  pad.position.y = 0.11;
  pad.receiveShadow = true;
  g.add(pad);

  // Grid of tilted photovoltaic panel tables
  const rows = 5;
  const cols = 6;
  const panelW = (W - 6) / cols - 0.8;
  const panelD = (D - 6) / rows - 1.4;
  const panelGeo = new THREE.BoxGeometry(panelW, 0.12, panelD);
  const frameGeo = new THREE.BoxGeometry(panelW + 0.18, 0.08, panelD + 0.18);

  for (let r = 0; r < rows; r++) {
    const rz = -D * 0.42 + (r / Math.max(1, rows - 1)) * D * 0.84;
    for (let c = 0; c < cols; c++) {
      const cx = -W * 0.42 + (c / Math.max(1, cols - 1)) * W * 0.84;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 1.4, 6), mats.steelLight);
      post.position.set(cx, 0.7, rz);
      g.add(post);

      const frame = new THREE.Mesh(frameGeo, mats.steelLight);
      frame.position.set(cx, 1.42, rz);
      frame.rotation.x = 0.38;
      g.add(frame);

      const pv = new THREE.Mesh(panelGeo, mats.solarGlass);
      pv.position.set(cx, 1.48, rz);
      pv.rotation.x = 0.38;
      pv.castShadow = true;
      g.add(pv);
    }
  }

  // Inverter transformer cabin on flank
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.6, 3.2), mats.tankWhite);
  cabin.position.set(W * 0.42, 1.5, D * 0.4);
  g.add(cabin);
  const ecoStripe = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.5, 3.3), mats.ecoGreen);
  ecoStripe.position.set(W * 0.42, 2.3, D * 0.4);
  g.add(ecoStripe);

  return { group: g };
}

function buildDeicingPad(b: BuildingEntity): BuildingVisualResult {
  const mats = getArchMaterials();
  const g = new THREE.Group();
  const W = b.width;
  const D = b.depth;

  const pad = new THREE.Mesh(new THREE.BoxGeometry(W, 0.28, D), mats.concreteDark);
  pad.position.y = 0.14;
  pad.receiveShadow = true;
  g.add(pad);

  // Glycol collection drainage trenches
  const trenchMat = new THREE.MeshStandardMaterial({ color: '#398b6c', roughness: 0.4 });
  for (const sx of [-W * 0.32, W * 0.32]) {
    const trench = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.06, D * 0.84), trenchMat);
    trench.position.set(sx, 0.3, 0);
    g.add(trench);
  }

  // Centerline yellow guide
  const guide = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.05, D * 0.9), mats.yellowSafety);
  guide.position.y = 0.31;
  g.add(guide);

  // Dual articulated deicing gantry booms on flanks
  const booms: THREE.Object3D[] = [];
  for (const side of [-1, 1]) {
    const tower = new THREE.Mesh(new THREE.BoxGeometry(2.0, 9.5, 2.0), mats.orangeSafety);
    tower.position.set(side * (W * 0.42), 4.9, 0);
    tower.castShadow = true;
    g.add(tower);

    const boomPivot = new THREE.Group();
    boomPivot.position.set(side * (W * 0.42), 9.2, 0);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(W * 0.32, 0.45, 0.55), mats.yellowSafety);
    arm.position.set(-side * W * 0.14, 0.8, 0);
    arm.rotation.z = side * -0.18;
    boomPivot.add(arm);
    g.add(boomPivot);
    booms.push(boomPivot);
  }

  // Heated glycol storage tank
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 5.2, 16), mats.ecoGreen);
  tank.position.set(W * 0.38, 2.8, -D * 0.38);
  g.add(tank);

  let t = 0;
  return {
    group: g,
    update: (dt) => {
      t += dt;
      for (let i = 0; i < booms.length; i++) {
        const bm = booms[i];
        if (bm) bm.rotation.y = Math.sin(t * 0.6 + i * Math.PI) * 0.24;
      }
    },
  };
}

function buildEmergencyDepot(b: BuildingEntity, isFire: boolean): BuildingVisualResult {
  const mats = getArchMaterials();
  const g = new THREE.Group();
  const W = b.width;
  const D = b.depth;
  const H = 6.8;

  const base = new THREE.Mesh(new THREE.BoxGeometry(W + 3, 0.35, D + 4), mats.concreteMid);
  base.position.y = 0.175;
  base.receiveShadow = true;
  g.add(base);

  const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D * 0.8), mats.concreteLight);
  body.position.set(0, 0.35 + H * 0.5, -D * 0.06);
  body.castShadow = true;
  g.add(body);

  // Accent header fascia (ARFF Red for Fire Station, High-Vis Orange for Snowplow Depot)
  const accentMat = isFire ? mats.redPaint : mats.orangeSafety;
  const header = new THREE.Mesh(new THREE.BoxGeometry(W + 0.8, 1.6, D * 0.86), accentMat);
  header.position.set(0, H + 0.4, -D * 0.06);
  header.castShadow = true;
  g.add(header);

  // Equipment drive-through bay doors
  const bays = isFire ? 4 : 3;
  const bayMat = isFire ? mats.redPaint : mats.steelAnodized;
  for (let i = 0; i < bays; i++) {
    const bx = -W * 0.34 + (i / Math.max(1, bays - 1)) * W * 0.68;
    const door = new THREE.Mesh(new THREE.BoxGeometry(4.4, 4.4, 0.4), bayMat);
    door.position.set(bx, 2.55, D * 0.34);
    g.add(door);

    const doorGlass = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.0, 0.46), mats.glassClear);
    doorGlass.position.set(bx, 3.6, D * 0.34);
    g.add(doorGlass);
  }

  if (isFire) {
    // Observation & hose drying tower on flank
    const watchTower = new THREE.Mesh(new THREE.BoxGeometry(4.4, 12.0, 4.4), mats.concreteDark);
    watchTower.position.set(-W * 0.38, 6.35, -D * 0.25);
    watchTower.castShadow = true;
    g.add(watchTower);

    const watchCab = new THREE.Mesh(new THREE.BoxGeometry(4.8, 2.4, 4.8), makeTowerGlassMaterial());
    watchCab.position.set(-W * 0.38, 11.4, -D * 0.25);
    g.add(watchCab);
    g.add(createObstructionBeacon(13.2, -W * 0.38, -D * 0.25));
  } else {
    // De-icing salt / sand hopper silo for snowplow depot
    const silo = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 7.2, 16), mats.yellowSafety);
    silo.position.set(W * 0.38, 5.2, -D * 0.25);
    silo.castShadow = true;
    g.add(silo);
    const hopper = new THREE.Mesh(new THREE.ConeGeometry(2.6, 2.4, 16).rotateX(Math.PI), mats.steelAnodized);
    hopper.position.set(W * 0.38, 1.6, -D * 0.25);
    g.add(hopper);
  }

  return { group: g };
}

function buildParkingLot(b: BuildingEntity): BuildingVisualResult {
  const mats = getArchMaterials();
  const g = new THREE.Group();
  const W = b.width;
  const D = b.depth;

  const asphalt = new THREE.Mesh(new THREE.BoxGeometry(W, 0.22, D), mats.asphaltDark);
  asphalt.position.y = 0.11;
  asphalt.receiveShadow = true;
  g.add(asphalt);

  // Parking bay white dividers & colorful parked cars
  const stripeMat = new THREE.MeshBasicMaterial({ color: '#e6e8ec' });
  const carColors = ['#d8dde4', '#2c384a', '#9c342d', '#3e627e', '#6c747e', '#c69e3d', '#242930'];

  const rows = 3;
  const spots = Math.max(6, Math.floor((W - 6) / 4.2));
  for (let r = 0; r < rows; r++) {
    const rz = -D * 0.34 + (r / Math.max(1, rows - 1)) * D * 0.68;
    const laneLine = new THREE.Mesh(new THREE.PlaneGeometry(W - 6, 0.22), stripeMat);
    laneLine.rotation.x = -Math.PI * 0.5;
    laneLine.position.set(0, 0.24, rz);
    g.add(laneLine);

    for (let s = 0; s < spots; s++) {
      const sx = -W * 0.42 + (s / Math.max(1, spots - 1)) * W * 0.84;
      // Deterministic occupancy (~68%)
      if ((r * 13 + s * 7) % 10 < 7) {
        const cHex = carColors[(r * 5 + s * 3) % carColors.length] ?? '#d8dde4';
        const carMat = new THREE.MeshStandardMaterial({ color: cHex, roughness: 0.3, metalness: 0.45 });
        const body = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.72, 4.1), carMat);
        body.position.set(sx, 0.62, rz);
        body.castShadow = true;
        g.add(body);
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.52, 2.1), mats.glassClear);
        cabin.position.set(sx, 1.18, rz - 0.15);
        g.add(cabin);
      }
    }
  }

  // Light poles with glowing LED fixtures at night
  const lampHeads: THREE.MeshBasicMaterial[] = [];
  for (const lx of [-W * 0.3, 0, W * 0.3]) {
    for (const lz of [-D * 0.38, D * 0.38]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 7.5, 6), mats.steelAnodized);
      pole.position.set(lx, 3.85, lz);
      g.add(pole);
      const lMat = new THREE.MeshBasicMaterial({ color: '#fff3d6' });
      lampHeads.push(lMat);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.18, 0.45), lMat);
      lamp.position.set(lx, 7.6, lz);
      g.add(lamp);
    }
  }

  // Entry toll booth
  const booth = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.5, 2.2), mats.blueAccent);
  booth.position.set(W * 0.44, 1.45, D * 0.42);
  g.add(booth);

  return {
    group: g,
    update: (_dt, night) => {
      const lum = 0.5 + night * 0.5;
      for (const m of lampHeads) {
        m.color.setRGB(lum, lum * 0.95, lum * 0.82);
      }
    },
  };
}

function buildAirportHotel(b: BuildingEntity): BuildingVisualResult {
  const mats = getArchMaterials();
  const g = new THREE.Group();
  const W = b.width;
  const D = b.depth;
  const floors = 7;
  const floorH = 3.4;
  const totalH = floors * floorH;

  const facadeMat = makeTerminalFacadeMaterial();

  // Lobby podium & porte-cochere drop-off canopy
  const lobby = new THREE.Mesh(new THREE.BoxGeometry(W * 0.94, 4.4, D * 0.86), mats.concreteLight);
  lobby.position.y = 2.2;
  lobby.castShadow = true;
  g.add(lobby);

  const canopy = new THREE.Mesh(new THREE.BoxGeometry(W * 0.42, 0.55, 6.2), mats.timberWarm);
  canopy.position.set(0, 4.2, D * 0.48 + 2.4);
  g.add(canopy);

  // Sculpted tower block with horizontal balcony slabs
  const tower = new THREE.Mesh(new THREE.BoxGeometry(W * 0.86, totalH, D * 0.66), facadeMat);
  tower.position.set(0, 4.4 + totalH * 0.5, -D * 0.04);
  tower.castShadow = true;
  g.add(tower);

  for (let f = 1; f <= floors; f++) {
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.9, 0.42, D * 0.72),
      mats.concreteLight,
    );
    slab.position.set(0, 4.4 + f * floorH, -D * 0.04);
    g.add(slab);
  }

  // Rooftop skybar glass pavilion & pergola
  const skybar = new THREE.Mesh(new THREE.BoxGeometry(W * 0.52, 3.2, D * 0.44), facadeMat);
  skybar.position.set(0, 4.4 + totalH + 1.8, -D * 0.04);
  g.add(skybar);
  const skyRoof = new THREE.Mesh(new THREE.BoxGeometry(W * 0.6, 0.45, D * 0.52), mats.steelAnodized);
  skyRoof.position.set(0, 4.4 + totalH + 3.6, -D * 0.04);
  g.add(skyRoof);

  g.add(createObstructionBeacon(4.4 + totalH + 4.4, W * 0.25, -D * 0.04));

  return {
    group: g,
    update: (_dt, night) => {
      facadeMat.emissiveIntensity = 0.08 + night * 1.3;
    },
  };
}

function buildMetroStation(b: BuildingEntity): BuildingVisualResult {
  const mats = getArchMaterials();
  const g = new THREE.Group();
  const W = b.width;
  const D = b.depth;

  // Elevated viaduct concrete piers & twin track deck extending past station
  const deckY = 6.2;
  const trackLen = W * 1.45;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(trackLen, 1.1, 9.5), mats.concreteMid);
  deck.position.set(0, deckY, 0);
  deck.castShadow = true;
  g.add(deck);

  for (const px of [-W * 0.58, -W * 0.28, 0, W * 0.28, W * 0.58]) {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(2.2, deckY, 5.2), mats.concreteDark);
    pier.position.set(px, deckY * 0.5, 0);
    pier.castShadow = true;
    g.add(pier);
  }

  // Twin steel rails
  for (const rz of [-2.8, -1.4, 1.4, 2.8]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(trackLen, 0.16, 0.14), mats.steelLight);
    rail.position.set(0, deckY + 0.62, rz);
    g.add(rail);
  }

  // Arched steel-and-glass station concourse canopy
  const facadeMat = makeTerminalFacadeMaterial();
  const stationHall = new THREE.Mesh(new THREE.BoxGeometry(W * 0.84, 7.6, D * 0.72), facadeMat);
  stationHall.position.set(0, 3.8, 0);
  stationHall.castShadow = true;
  g.add(stationHall);

  const roofArch = new THREE.Mesh(
    new THREE.CylinderGeometry(D * 0.42, D * 0.42, W * 0.9, 16, 1, false, 0, Math.PI).rotateZ(Math.PI * 0.5),
    mats.roofMembrane,
  );
  roofArch.position.set(0, deckY + 1.8, 0);
  roofArch.scale.set(1, 0.55, 1);
  roofArch.castShadow = true;
  g.add(roofArch);

  // Animated Airport Express Commuter Train silhouette gliding along viaduct!
  const train = new THREE.Group();
  train.position.set(0, deckY + 1.85, 2.1);
  const trainMat = new THREE.MeshStandardMaterial({ color: '#eef2f6', roughness: 0.26, metalness: 0.35 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: '#38a6d6', roughness: 0.3 });
  const headlightMat = new THREE.MeshBasicMaterial({ color: '#fff8de' });

  for (let car = 0; car < 3; car++) {
    const cx = (car - 1) * 11.2;
    const body = new THREE.Mesh(new THREE.BoxGeometry(10.6, 2.4, 2.65), trainMat);
    body.position.x = cx;
    train.add(body);
    const band = new THREE.Mesh(new THREE.BoxGeometry(10.65, 0.42, 2.7), stripeMat);
    band.position.set(cx, -0.45, 0);
    train.add(band);
    const windows = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.85, 2.7), mats.glassClear);
    windows.position.set(cx, 0.35, 0);
    train.add(windows);
  }
  const headLight = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.35, 1.8), headlightMat);
  headLight.position.set(16.5, -0.5, 0);
  train.add(headLight);
  g.add(train);

  let trainPhase = 0;
  return {
    group: g,
    update: (dt, night) => {
      facadeMat.emissiveIntensity = 0.12 + night * 1.25;
      trainPhase += dt * 0.38;
      // Smooth stop-and-go cycle at station platform
      const s = Math.sin(trainPhase);
      const dwell = Math.abs(s) < 0.28 ? 0 : Math.sign(s) * ((Math.abs(s) - 0.28) / 0.72);
      train.position.x = dwell * (trackLen * 0.36);
    },
  };
}

function buildIlsArray(b: BuildingEntity, isCat3: boolean): BuildingVisualResult {
  const mats = getArchMaterials();
  const g = new THREE.Group();
  const W = b.width;
  const D = b.depth;

  const plinth = new THREE.Mesh(new THREE.BoxGeometry(W, 0.35, D * 0.55), mats.concreteMid);
  plinth.position.y = 0.175;
  g.add(plinth);

  // Authentic ICAO red & white striped localizer dipole antenna array
  const dipoles = isCat3 ? 11 : 7;
  for (let i = 0; i < dipoles; i++) {
    const dx = -W * 0.44 + (i / Math.max(1, dipoles - 1)) * W * 0.88;
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.12, 2.8, 8),
      i % 2 === 0 ? mats.redPaint : mats.tankWhite,
    );
    post.position.set(dx, 1.75, 0);
    g.add(post);

    const dipole = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.14, 1.25), mats.redPaint);
    dipole.position.set(dx, 2.95, 0.18);
    g.add(dipole);
  }

  // Equipment shelter cabin with AC unit
  const shelter = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.4, 2.6), mats.tankWhite);
  shelter.position.set(W * 0.32, 1.55, -D * 0.28);
  shelter.castShadow = true;
  g.add(shelter);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(3.46, 0.5, 2.66), mats.redPaint);
  stripe.position.set(W * 0.32, 2.25, -D * 0.28);
  g.add(stripe);

  // Secondary glideslope lattice mast for CAT III precision approach
  if (isCat3) {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.35, 9.5, 8), mats.redPaint);
    mast.position.set(-W * 0.36, 4.9, -D * 0.25);
    g.add(mast);
    for (const ay of [3.5, 6.2, 8.8]) {
      const dish = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.7, 0.5), mats.tankWhite);
      dish.position.set(-W * 0.36, ay, -D * 0.25 + 0.35);
      g.add(dish);
    }
    g.add(createObstructionBeacon(10.1, -W * 0.36, -D * 0.25));
  } else {
    g.add(createObstructionBeacon(3.6, 0, 0));
  }

  return { group: g };
}

function buildBackupGenerator(b: BuildingEntity): BuildingVisualResult {
  const mats = getArchMaterials();
  const g = new THREE.Group();
  const W = b.width;
  const D = b.depth;

  const pad = new THREE.Mesh(new THREE.BoxGeometry(W, 0.35, D), mats.concreteDark);
  pad.position.y = 0.175;
  g.add(pad);

  // Twin acoustic turbine generator housings
  for (const sz of [-D * 0.2, D * 0.2]) {
    const unit = new THREE.Mesh(new THREE.BoxGeometry(W * 0.56, 3.6, D * 0.32), mats.steelAnodized);
    unit.position.set(-W * 0.14, 2.15, sz);
    unit.castShadow = true;
    g.add(unit);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(W * 0.57, 0.45, D * 0.33), mats.yellowSafety);
    stripe.position.set(-W * 0.14, 3.4, sz);
    g.add(stripe);

    const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 3.4, 10), mats.steelLight);
    stack.position.set(-W * 0.32, 5.4, sz);
    g.add(stack);
  }

  // High-voltage transformer yard with ceramic insulators
  const xfmr = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.8, 4.4), mats.concreteMid);
  xfmr.position.set(W * 0.3, 1.75, 0);
  g.add(xfmr);

  for (const iz of [-1.2, 0, 1.2]) {
    const bush = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 1.4, 8), mats.steelLight);
    bush.position.set(W * 0.3, 3.8, iz);
    g.add(bush);
  }

  return { group: g };
}

function buildTerminalAnnex(
  b: BuildingEntity,
  kind:
    | 'security_checkpoint'
    | 'baggage_belt'
    | 'customs_hall'
    | 'duty_free'
    | 'commercial_shop'
    | 'vip_lounge',
): BuildingVisualResult {
  const mats = getArchMaterials();
  const g = new THREE.Group();
  const W = b.width;
  const D = b.depth;
  const H = kind === 'customs_hall' ? 7.4 : kind === 'vip_lounge' ? 6.8 : 5.8;

  const facadeMat = makeTerminalFacadeMaterial();
  const accentMat =
    kind === 'duty_free'
      ? mats.yellowSafety
      : kind === 'vip_lounge'
        ? mats.timberWarm
        : kind === 'customs_hall'
          ? mats.blueAccent
          : kind === 'security_checkpoint'
            ? mats.steelAnodized
            : kind === 'baggage_belt'
              ? mats.orangeSafety
              : mats.ecoGreen;

  const base = new THREE.Mesh(new THREE.BoxGeometry(W + 1, 0.45, D + 1), mats.concreteMid);
  base.position.y = 0.225;
  base.receiveShadow = true;
  g.add(base);

  const shell = new THREE.Mesh(new THREE.BoxGeometry(W * 0.94, H, D * 0.9), facadeMat);
  shell.position.y = 0.45 + H * 0.5;
  shell.castShadow = true;
  g.add(shell);

  // Sculpted cantilevered roof fascia with architectural accent cornice
  const roof = new THREE.Mesh(new THREE.BoxGeometry(W + 1.4, 0.65, D + 1.4), mats.roofMembrane);
  roof.position.y = 0.45 + H + 0.32;
  roof.castShadow = true;
  g.add(roof);

  const fascia = new THREE.Mesh(new THREE.BoxGeometry(W + 1.6, 0.45, D + 1.6), accentMat);
  fascia.position.y = 0.45 + H + 0.72;
  g.add(fascia);

  // Signature recognizable rooftop / exterior detail per annex type
  if (kind === 'baggage_belt') {
    // External covered tug-cart unloading canopy & conveyor portal
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(W * 0.7, 0.35, 4.2), mats.steelAnodized);
    canopy.position.set(0, 3.6, D * 0.5 + 1.8);
    g.add(canopy);
  } else if (kind === 'vip_lounge') {
    // Rooftop timber pergola terrace overlooking airside
    for (let i = -3; i <= 3; i++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.25, D * 0.68), mats.timberWarm);
      slat.position.set(i * (W * 0.11), 0.45 + H + 1.6, 0);
      g.add(slat);
    }
  } else if (kind === 'customs_hall') {
    const signTex = getSignageTexture('CUSTOMS', '#1c3b64', '#f2f5f8');
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(8.5, 1.8, 0.3),
      new THREE.MeshBasicMaterial({ map: signTex }),
    );
    sign.position.set(0, H + 1.6, D * 0.46);
    g.add(sign);
  } else if (kind === 'duty_free') {
    const signTex = getSignageTexture('DUTY FREE', '#1a1e26', '#f2c14e');
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(8.2, 1.7, 0.3),
      new THREE.MeshBasicMaterial({ map: signTex }),
    );
    sign.position.set(0, H + 1.6, D * 0.46);
    g.add(sign);
  } else if (kind === 'security_checkpoint') {
    const signTex = getSignageTexture('SECURITY', '#202b38', '#38c6d6');
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, 1.5, 0.3),
      new THREE.MeshBasicMaterial({ map: signTex }),
    );
    sign.position.set(0, H + 1.5, D * 0.46);
    g.add(sign);
  }

  return {
    group: g,
    update: (_dt, night) => {
      facadeMat.emissiveIntensity = 0.12 + night * 1.25;
    },
  };
}

function buildStandaloneJetway(b: BuildingEntity): BuildingVisualResult {
  const dummyStand: StandEntity = {
    id: b.id,
    label: 'G1',
    x: 0,
    z: 0,
    headingDeg: 0,
    sizeClass: 'medium',
    maxWingspan: 36,
    hasJetway: true,
    jetwayProgress: 0.65,
    occupiedBy: null,
    reservedBy: null,
    terminalId: null,
    nodeId: '',
    pushbackNodeId: '',
  };
  const rig = createJetwayRig(dummyStand);
  return { group: rig.group };
}

function buildAirsidePavementPreview(b: BuildingEntity): BuildingVisualResult {
  const mats = getArchMaterials();
  const g = new THREE.Group();
  const isStand =
    b.type === 'stand_small' ||
    b.type === 'stand_medium' ||
    b.type === 'stand_large' ||
    b.type === 'stand_cargo';
  const mat = isStand ? mats.concreteMid : mats.asphaltDark;
  const pad = new THREE.Mesh(new THREE.BoxGeometry(b.width, 0.16, b.depth), mat);
  pad.position.y = 0.08;
  pad.receiveShadow = true;
  g.add(pad);

  const line = new THREE.Mesh(
    new THREE.BoxGeometry(0.45, 0.04, b.depth * 0.85),
    b.type === 'runway' || b.type === 'runway_reinforced' ? mats.tankWhite : mats.yellowSafety,
  );
  line.position.y = 0.18;
  g.add(line);

  return { group: g };
}

// ---------------------------------------------------------------------------
// Master Factory covering ALL 33 BuildingType values exhaustively
// ---------------------------------------------------------------------------

export function createBuildingMesh(building: BuildingEntity): BuildingVisualResult {
  let result: BuildingVisualResult;

  switch (building.type) {
    case 'tower_small':
      result = buildControlTower(building, false);
      break;
    case 'tower_large':
      result = buildControlTower(building, true);
      break;
    case 'terminal_small':
      result = buildTerminal(building, 'small');
      break;
    case 'terminal_regional':
      result = buildTerminal(building, 'regional');
      break;
    case 'terminal_international':
      result = buildTerminal(building, 'international');
      break;
    case 'terminal_mega':
      result = buildTerminal(building, 'mega');
      break;
    case 'jetway':
      result = buildStandaloneJetway(building);
      break;
    case 'security_checkpoint':
    case 'baggage_belt':
    case 'customs_hall':
    case 'duty_free':
    case 'commercial_shop':
    case 'vip_lounge':
      result = buildTerminalAnnex(building, building.type);
      break;
    case 'cargo_terminal':
      result = buildCargoTerminal(building);
      break;
    case 'fuel_depot':
      result = buildFuelDepot(building, false);
      break;
    case 'saf_plant':
      result = buildFuelDepot(building, true);
      break;
    case 'solar_farm':
      result = buildSolarFarm(building);
      break;
    case 'deicing_pad':
      result = buildDeicingPad(building);
      break;
    case 'fire_station':
      result = buildEmergencyDepot(building, true);
      break;
    case 'snowplow_depot':
      result = buildEmergencyDepot(building, false);
      break;
    case 'parking_lot':
      result = buildParkingLot(building);
      break;
    case 'airport_hotel':
      result = buildAirportHotel(building);
      break;
    case 'metro_station':
      result = buildMetroStation(building);
      break;
    case 'ils_cat1':
      result = buildIlsArray(building, false);
      break;
    case 'ils_cat3':
      result = buildIlsArray(building, true);
      break;
    case 'backup_generator':
      result = buildBackupGenerator(building);
      break;
    case 'runway':
    case 'runway_reinforced':
    case 'taxiway':
    case 'stand_small':
    case 'stand_medium':
    case 'stand_large':
    case 'stand_cargo':
      result = buildAirsidePavementPreview(building);
      break;
    default: {
      const _exhaustive: never = building.type;
      throw new Error(`Unhandled BuildingType: ${String(_exhaustive)}`);
    }
  }

  result.group.name = `building_${building.type}_${building.id}`;
  result.group.position.set(building.x, 0, building.z);
  result.group.rotation.y = THREE.MathUtils.degToRad(building.rotationDeg);

  return result;
}
