import * as THREE from 'three';
import type { AircraftFamilyId, AirlineId } from '../core/types';
import { AIRCRAFT_SPECS, type AircraftSpec } from '../data/aircraft';
import { AIRLINE_SPECS, type AirlineSpec } from '../data/airlines';
import { getGlowSpriteTexture } from './textures';

/**
 * Coordinate convention for all AircraftVisualRig meshes:
 * - Forward (nose): +Z
 * - Aft (tail): -Z
 * - Up: +Y
 * - Port (left wing, RED nav light): +X
 * - Starboard (right wing, GREEN nav light): -X
 * - Ground contact: main & nose gear tires rest at y = 0.0 when gearDown = 1.
 */

export interface AircraftAnimationParams {
  rpm: number;
  gearDown: number;
  flaps: number;
  reversers: number;
  strobeOn: boolean;
  landingLightsOn: boolean;
  isNight: boolean;
  humidity: number;
  speed: number;
  dt: number;
}

export interface AircraftVisualRig {
  root: THREE.Group;
  lod: THREE.LOD;
  propellers: THREE.Object3D[];
  fanBlades: THREE.Object3D[];
  gearGroup: THREE.Group;
  reverserParts: THREE.Object3D[];
  flapParts: THREE.Object3D[];
  navLights: THREE.Object3D[];
  strobeLights: THREE.Mesh[];
  landingLightMeshes: THREE.Mesh[];
  heatPlumes: THREE.Mesh[];
  wingVapor: THREE.Mesh[];
  setAnimationState(params: AircraftAnimationParams): void;
}

// ---------------------------------------------------------------------------
// Livery Texture Generators & Caching
// ---------------------------------------------------------------------------

interface LiveryMaterialSet {
  fuselageMat: THREE.MeshStandardMaterial;
  tailMat: THREE.MeshStandardMaterial;
  wingMat: THREE.MeshStandardMaterial;
  accentMat: THREE.MeshStandardMaterial;
  nacelleMat: THREE.MeshStandardMaterial;
}

const liveryCache = new Map<string, LiveryMaterialSet>();

// Shared static PBR materials for subcomponents
let sharedChromeMat: THREE.MeshStandardMaterial | null = null;
let sharedDarkMetalMat: THREE.MeshStandardMaterial | null = null;
let sharedRubberMat: THREE.MeshStandardMaterial | null = null;
let sharedCockpitGlassMat: THREE.MeshStandardMaterial | null = null;
let sharedFanBladeMat: THREE.MeshStandardMaterial | null = null;
let sharedPropBladeMat: THREE.MeshStandardMaterial | null = null;
let sharedRedNavMat: THREE.MeshBasicMaterial | null = null;
let sharedGreenNavMat: THREE.MeshBasicMaterial | null = null;
let sharedWhiteNavMat: THREE.MeshBasicMaterial | null = null;
let sharedBeaconMat: THREE.MeshBasicMaterial | null = null;

function getSharedMaterials() {
  if (!sharedChromeMat) {
    sharedChromeMat = new THREE.MeshStandardMaterial({
      color: '#d8dee6',
      metalness: 0.86,
      roughness: 0.18,
    });
    sharedDarkMetalMat = new THREE.MeshStandardMaterial({
      color: '#2b313a',
      metalness: 0.72,
      roughness: 0.36,
    });
    sharedRubberMat = new THREE.MeshStandardMaterial({
      color: '#1b1d21',
      metalness: 0.02,
      roughness: 0.88,
    });
    sharedCockpitGlassMat = new THREE.MeshStandardMaterial({
      color: '#131d28',
      metalness: 0.42,
      roughness: 0.06,
      envMapIntensity: 2.0,
    });
    sharedFanBladeMat = new THREE.MeshStandardMaterial({
      color: '#343b44',
      metalness: 0.78,
      roughness: 0.28,
    });
    sharedPropBladeMat = new THREE.MeshStandardMaterial({
      color: '#20242a',
      metalness: 0.35,
      roughness: 0.42,
    });
    sharedRedNavMat = new THREE.MeshBasicMaterial({ color: '#ff2b2b' });
    sharedGreenNavMat = new THREE.MeshBasicMaterial({ color: '#22ee66' });
    sharedWhiteNavMat = new THREE.MeshBasicMaterial({ color: '#f4f8ff' });
    sharedBeaconMat = new THREE.MeshBasicMaterial({ color: '#ff3624' });
  }
  return {
    chrome: sharedChromeMat,
    darkMetal: sharedDarkMetalMat!,
    rubber: sharedRubberMat!,
    cockpitGlass: sharedCockpitGlassMat!,
    fanBlade: sharedFanBladeMat!,
    propBlade: sharedPropBladeMat!,
    redNav: sharedRedNavMat!,
    greenNav: sharedGreenNavMat!,
    whiteNav: sharedWhiteNavMat!,
    beacon: sharedBeaconMat!,
  };
}

function createFuselageLiveryTextures(
  spec: AircraftSpec,
  airline: AirlineSpec,
): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture } {
  const W = 1024;
  const H = 512;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  const eCanvas = document.createElement('canvas');
  eCanvas.width = W;
  eCanvas.height = H;
  const eCtx = eCanvas.getContext('2d')!;
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, W, H);

  // NOTE on LatheGeometry UV mapping:
  // V goes along the profile from tail (v = 0, bottom of canvas) to nose (v = 1, top of canvas) or vice versa.
  // In Three.js LatheGeometry, u wraps around circumference [0..1] (0 = +X, 0.25 = -Z, 0.5 = -X, 0.75 = +Z before rotation).
  // After we rotate LatheGeometry around X by +PI/2 so axis Y -> +Z:
  //   y (profile height) maps to +Z (nose at v=1 -> y_canvas = 0, tail at v=0 -> y_canvas = H).
  //   theta=0 -> +X (port side), theta=PI/2 -> +Y (top crown), theta=PI -> -X (starboard side), theta=3PI/2 -> -Y (belly).
  // Wait: let's keep it crystal clear:
  // u = 0.0 -> +X (port side)
  // u = 0.25 -> -Y (belly) or +Y (top)? Let's check Three.js LatheGeometry formula:
  //   vertex.x = radius * sin(phi), vertex.y = profile.y, vertex.z = radius * cos(phi), phi = u * 2PI
  // After rotateX(+PI/2): (x, y, z) -> (x, -z, y)
  //   So:
  //   u = 0.0  (phi=0)    -> x=0,  y=-R (BELLY),   z=profile.y
  //   u = 0.25 (phi=PI/2) -> x=+R (PORT), y=0,     z=profile.y
  //   u = 0.50 (phi=PI)   -> x=0,  y=+R (TOP),     z=profile.y
  //   u = 0.75 (phi=3PI/2)-> x=-R (STBD), y=0,     z=profile.y
  // And in CanvasTexture (flipY = true by default):
  //   canvasY = 0 corresponds to v = 1 (NOSE, max profile.y -> max +Z)
  //   canvasY = H corresponds to v = 0 (TAIL, min profile.y -> min -Z)
  // That means along canvas X:
  //   x = 0 and x = W is the BELLY
  //   x = 0.25*W is PORT side centerline
  //   x = 0.50*W is TOP crown
  //   x = 0.75*W is STARBOARD side centerline!

  // 1. Primary satin fuselage paint
  ctx.fillStyle = airline.primaryColor;
  ctx.fillRect(0, 0, W, H);

  // 2. Belly fairing / lower fuselage metallic-grey or secondary paint
  const bellyColor = airline.tier === 'low_cost' ? airline.secondaryColor : '#CFD5DD';
  const bellyWidth = W * 0.18;
  ctx.fillStyle = bellyColor;
  ctx.fillRect(0, 0, bellyWidth, H);
  ctx.fillRect(W - bellyWidth, 0, bellyWidth, H);

  // Subtle belly wear shading right at u=0 / u=1
  const bellyGradL = ctx.createLinearGradient(0, 0, W * 0.14, 0);
  bellyGradL.addColorStop(0, 'rgba(30, 35, 42, 0.22)');
  bellyGradL.addColorStop(1, 'rgba(30, 35, 42, 0)');
  ctx.fillStyle = bellyGradL;
  ctx.fillRect(0, 0, W * 0.14, H);

  const bellyGradR = ctx.createLinearGradient(W, 0, W * 0.86, 0);
  bellyGradR.addColorStop(0, 'rgba(30, 35, 42, 0.22)');
  bellyGradR.addColorStop(1, 'rgba(30, 35, 42, 0)');
  ctx.fillStyle = bellyGradR;
  ctx.fillRect(W * 0.86, 0, W * 0.14, H);

  // 3. Dynamic Cheatlines along Port (0.25*W) and Starboard (0.75*W)
  const drawSideStripe = (sideCenterX: number, sign: 1 | -1) => {
    // Primary cheatline just below window line (shifted slightly toward belly)
    const stripeX = sideCenterX - sign * W * 0.042;
    ctx.fillStyle = airline.secondaryColor;
    ctx.fillRect(stripeX - W * 0.016, H * 0.1, W * 0.032, H * 0.84);

    // Accent pinstripe
    const accentX = sideCenterX - sign * W * 0.02;
    ctx.fillStyle = airline.accentColor;
    ctx.fillRect(accentX - W * 0.006, H * 0.11, W * 0.012, H * 0.82);

    // Swept rear tail wrap band
    ctx.fillStyle = airline.tailColor;
    ctx.beginPath();
    ctx.moveTo(sideCenterX - sign * W * 0.15, H * 0.78);
    ctx.lineTo(sideCenterX + sign * W * 0.16, H * 0.86);
    ctx.lineTo(sideCenterX + sign * W * 0.16, H);
    ctx.lineTo(sideCenterX - sign * W * 0.15, H);
    ctx.closePath();
    ctx.fill();
  };
  drawSideStripe(W * 0.25, 1);
  drawSideStripe(W * 0.75, -1);

  // 4. Subtle panel ring seams along fuselage
  ctx.strokeStyle = 'rgba(40, 48, 58, 0.13)';
  ctx.lineWidth = 1.2;
  for (let y = H * 0.12; y < H * 0.92; y += H * 0.065) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // Radome nosecone ring seam
  ctx.strokeStyle = 'rgba(45, 50, 56, 0.42)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(0, H * 0.085);
  ctx.lineTo(W, H * 0.085);
  ctx.stroke();

  // 5. Passenger Cabin Windows (or Cargo Doors for Freighter)
  const drawCabinWindows = (sideCenterX: number, sign: 1 | -1) => {
    if (spec.isCargo) {
      // Freighter main deck cargo door outline & caution markings
      ctx.strokeStyle = '#38404A';
      ctx.lineWidth = 3;
      const doorX = sideCenterX + sign * W * 0.01;
      ctx.strokeRect(doorX - W * 0.032, H * 0.22, W * 0.064, H * 0.16);
      // Hazard amber latches
      ctx.fillStyle = airline.accentColor;
      ctx.fillRect(doorX - W * 0.032, H * 0.22, W * 0.064, 5);
      ctx.fillRect(doorX - W * 0.032, H * 0.38 - 5, W * 0.064, 5);
      return;
    }

    const windowCount =
      spec.id === 'light_prop'
        ? 3
        : spec.id === 'private_jet'
          ? 7
          : spec.id === 'regional_turboprop'
            ? 17
            : spec.id === 'regional_jet'
              ? 22
              : spec.id === 'narrowbody'
                ? 28
                : spec.id === 'widebody'
                  ? 38
                  : 42;

    const yStart = spec.id === 'light_prop' ? H * 0.34 : H * 0.18;
    const yEnd = spec.id === 'light_prop' ? H * 0.56 : H * 0.78;
    const stepY = (yEnd - yStart) / Math.max(1, windowCount);
    const winW = spec.id === 'private_jet' ? W * 0.022 : W * 0.015;
    const winH = Math.max(3.5, stepY * 0.52);

    const rows = spec.doubleDeck
      ? [sideCenterX + sign * W * 0.014, sideCenterX + sign * W * 0.062]
      : [sideCenterX + sign * W * 0.026];

    for (const rowX of rows) {
      for (let i = 0; i < windowCount; i++) {
        // Leave small door breaks at front, mid, rear
        if (windowCount > 15 && (i === 0 || i === Math.floor(windowCount * 0.52) || i === windowCount - 1)) {
          continue;
        }
        const wy = yStart + i * stepY;
        ctx.fillStyle = '#18222D';
        ctx.fillRect(rowX - winW * 0.5, wy, winW, winH);

        // Warm cabin interior glow in emissive map
        eCtx.fillStyle = '#ffd598';
        eCtx.fillRect(rowX - winW * 0.42, wy + 0.5, winW * 0.84, Math.max(2, winH - 1));
      }
    }

    // Passenger boarding door frames
    if (spec.id !== 'light_prop') {
      ctx.strokeStyle = 'rgba(38, 46, 56, 0.55)';
      ctx.lineWidth = 2;
      const doorX = sideCenterX + sign * W * 0.015;
      ctx.strokeRect(doorX - W * 0.02, H * 0.15, W * 0.04, H * 0.036);
      ctx.strokeRect(doorX - W * 0.02, H * 0.77, W * 0.04, H * 0.036);
    }
  };

  drawCabinWindows(W * 0.25, 1);
  drawCabinWindows(W * 0.75, -1);

  // 6. Airline Callsign Wordmark painted along upper forward fuselage
  if (spec.id !== 'light_prop') {
    const drawWordmark = (xPos: number, flip: boolean) => {
      ctx.save();
      ctx.translate(xPos, H * 0.3);
      ctx.rotate(flip ? Math.PI * 0.5 : -Math.PI * 0.5);
      ctx.fillStyle = airline.secondaryColor;
      ctx.font = '800 22px "Inter", "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(airline.callsignWord, 0, 0);
      ctx.restore();
    };
    drawWordmark(W * 0.34, false);
    drawWordmark(W * 0.66, true);
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  map.needsUpdate = true;

  const emissiveMap = new THREE.CanvasTexture(eCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = 4;
  emissiveMap.needsUpdate = true;

  return { map, emissiveMap };
}

function createTailLiveryTexture(airline: AirlineSpec): THREE.CanvasTexture {
  const S = 512;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = airline.tailColor;
  ctx.fillRect(0, 0, S, S);

  // Dynamic sweeping geometric airline fin emblem
  ctx.fillStyle = airline.secondaryColor;
  ctx.beginPath();
  ctx.moveTo(0, S * 0.75);
  ctx.lineTo(S, S * 0.18);
  ctx.lineTo(S, S * 0.45);
  ctx.lineTo(0, S);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = airline.accentColor;
  ctx.beginPath();
  ctx.moveTo(0, S * 0.62);
  ctx.lineTo(S, S * 0.08);
  ctx.lineTo(S, S * 0.22);
  ctx.lineTo(0, S * 0.74);
  ctx.closePath();
  ctx.fill();

  // Stylized circular/wing crest mark
  ctx.strokeStyle = airline.primaryColor;
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(S * 0.52, S * 0.52, S * 0.19, Math.PI * 0.15, Math.PI * 1.45);
  ctx.stroke();

  // Subtle rudder hinge line
  ctx.strokeStyle = 'rgba(15, 20, 26, 0.38)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(S * 0.24, 0);
  ctx.lineTo(S * 0.24, S);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function getLiveryMaterials(spec: AircraftSpec, airline: AirlineSpec): LiveryMaterialSet {
  const key = `${spec.id}_${airline.id}`;
  const existing = liveryCache.get(key);
  if (existing) return existing;

  const fuseTex = createFuselageLiveryTextures(spec, airline);
  const tailTex = createTailLiveryTexture(airline);

  const set: LiveryMaterialSet = {
    fuselageMat: new THREE.MeshStandardMaterial({
      map: fuseTex.map,
      emissiveMap: fuseTex.emissiveMap,
      emissive: new THREE.Color('#ffd08a'),
      emissiveIntensity: 0.2,
      roughness: 0.28,
      metalness: 0.22,
      envMapIntensity: 1.25,
    }),
    tailMat: new THREE.MeshStandardMaterial({
      map: tailTex,
      roughness: 0.3,
      metalness: 0.18,
      envMapIntensity: 1.15,
    }),
    wingMat: new THREE.MeshStandardMaterial({
      color: '#e2e6ec',
      roughness: 0.32,
      metalness: 0.26,
      envMapIntensity: 1.2,
    }),
    accentMat: new THREE.MeshStandardMaterial({
      color: airline.accentColor,
      roughness: 0.3,
      metalness: 0.24,
    }),
    nacelleMat: new THREE.MeshStandardMaterial({
      color: airline.tier === 'low_cost' ? airline.secondaryColor : airline.primaryColor,
      roughness: 0.26,
      metalness: 0.3,
      envMapIntensity: 1.3,
    }),
  };

  liveryCache.set(key, set);
  return set;
}

// ---------------------------------------------------------------------------
// Procedural Geometry Builders
// ---------------------------------------------------------------------------

/**
 * Builds a sleek lofted fuselage aligned along +Z (nose at +halfLen, tail at -halfLen).
 */
function buildFuselageGeometry(
  length: number,
  radiusX: number,
  radiusY: number,
  isLightProp: boolean,
): THREE.BufferGeometry {
  const half = length * 0.5;
  const points: THREE.Vector2[] = [];

  // Profile from tail (-half) to nose (+half)
  const samples = isLightProp
    ? [
        [0.0, -1.0],
        [0.24, -0.94],
        [0.44, -0.58],
        [0.86, -0.18],
        [1.0, 0.15],
        [0.98, 0.48],
        [0.82, 0.74],
        [0.54, 0.91],
        [0.2, 0.98],
        [0.0, 1.0],
      ]
    : [
        [0.0, -1.0],
        [0.14, -0.96],
        [0.42, -0.82],
        [0.78, -0.66],
        [0.97, -0.48],
        [1.0, -0.25],
        [1.0, 0.52],
        [0.97, 0.68],
        [0.86, 0.8],
        [0.64, 0.9],
        [0.36, 0.965],
        [0.14, 0.992],
        [0.0, 1.0],
      ];

  for (const [rFrac, zFrac] of samples) {
    points.push(new THREE.Vector2((rFrac ?? 0) * radiusX, (zFrac ?? 0) * half));
  }

  const geo = new THREE.LatheGeometry(points, 24);
  // Rotate so Lathe Y axis -> +Z (forward)
  geo.rotateX(Math.PI * 0.5);
  // Scale vertically to achieve oval widebody/double-decker cross-section
  if (Math.abs(radiusY - radiusX) > 0.01) {
    geo.scale(1, radiusY / radiusX, 1);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds one swept wing (port = +1 along +X, starboard = -1 along -X) with airfoil thickness taper.
 */
function buildSweptWingMesh(params: {
  side: 1 | -1;
  halfSpan: number;
  rootChord: number;
  tipChord: number;
  sweepBack: number;
  thickness: number;
  dihedralDeg: number;
  material: THREE.Material;
}): THREE.Mesh {
  const { side, halfSpan, rootChord, tipChord, sweepBack, thickness, dihedralDeg, material } = params;

  const shape = new THREE.Shape();
  // Shape in XY where X = span (0 -> halfSpan), Y = chord (+Y = leading edge / +Z)
  shape.moveTo(0, rootChord * 0.5);
  shape.lineTo(halfSpan, rootChord * 0.5 - sweepBack);
  shape.lineTo(halfSpan, rootChord * 0.5 - sweepBack - tipChord);
  shape.lineTo(0, -rootChord * 0.5);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: thickness * 0.35,
    bevelSize: thickness * 0.32,
    bevelSegments: 2,
  });

  // Extrude is along +Z, shape X=span, shape Y=chord -> rotateX(+PI/2) maps +Y to +Z (nose) and +Z depth to -Y
  geo.rotateX(Math.PI * 0.5);
  // Center vertically around y = 0
  geo.translate(0, thickness * 0.5, 0);

  // Taper vertical thickness smoothly toward wingtip
  const pos = geo.attributes.position;
  if (pos) {
    for (let i = 0; i < pos.count; i++) {
      const sx = pos.getX(i);
      const t = Math.max(0, Math.min(1, sx / Math.max(0.01, halfSpan)));
      const yScale = 1 - t * 0.62;
      pos.setY(i, pos.getY(i) * yScale);
      if (side < 0) {
        pos.setX(i, -sx);
      }
    }
    if (side < 0) {
      // Flip winding order when mirroring X
      const idx = geo.index;
      if (idx) {
        for (let i = 0; i < idx.count; i += 3) {
          const b = idx.getX(i + 1);
          const c = idx.getX(i + 2);
          idx.setX(i + 1, c);
          idx.setX(i + 2, b);
        }
      } else {
        for (let i = 0; i < pos.count; i += 3) {
          const x1 = pos.getX(i + 1);
          const y1 = pos.getY(i + 1);
          const z1 = pos.getZ(i + 1);
          pos.setXYZ(i + 1, pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
          pos.setXYZ(i + 2, x1, y1, z1);
        }
      }
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  }

  const mesh = new THREE.Mesh(geo, material);
  mesh.rotation.z = side * THREE.MathUtils.degToRad(dihedralDeg);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Builds vertical stabilizer fin aligned on centerline in YZ plane.
 */
function buildVerticalTailMesh(
  rootChord: number,
  tipChord: number,
  height: number,
  sweepBack: number,
  thickness: number,
  material: THREE.Material,
): THREE.Mesh {
  const shape = new THREE.Shape();
  // Shape X = Z (aft = -X, forward = +X), Shape Y = height
  shape.moveTo(rootChord * 0.5, 0);
  shape.lineTo(rootChord * 0.5 - sweepBack, height);
  shape.lineTo(rootChord * 0.5 - sweepBack - tipChord, height);
  shape.lineTo(-rootChord * 0.5, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: thickness * 0.3,
    bevelSize: thickness * 0.25,
    bevelSegments: 2,
  });
  // Rotate so shape X -> +Z, shape Y -> +Y, extrude Z -> +X
  geo.rotateY(-Math.PI * 0.5);
  geo.translate(thickness * 0.5, 0, 0);

  // Normalize UVs cleanly onto [0..1] for tail livery texture
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  if (pos && uv) {
    const minZ = -rootChord * 0.5 - sweepBack;
    const maxZ = rootChord * 0.5;
    const spanZ = Math.max(0.1, maxZ - minZ);
    for (let i = 0; i < pos.count; i++) {
      const pz = pos.getZ(i);
      const py = pos.getY(i);
      uv.setXY(i, (pz - minZ) / spanZ, py / Math.max(0.1, height));
    }
    uv.needsUpdate = true;
  }

  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Builds a realistic turbofan nacelle with metallic intake lip, spinning fan blades,
 * exhaust cone, sliding thrust reverser cowl sleeve, and heat shimmer plume.
 */
function buildJetEngineAssembly(params: {
  radius: number;
  length: number;
  nacelleMat: THREE.Material;
  pylonLength: number;
  pylonUp: boolean;
}): {
  group: THREE.Group;
  fanHub: THREE.Object3D;
  reverserSleeve: THREE.Object3D;
  heatPlume: THREE.Mesh;
} {
  const { radius, length, nacelleMat, pylonLength, pylonUp } = params;
  const shared = getSharedMaterials();
  const group = new THREE.Group();

  // Outer aerodynamic nacelle cowl
  const cowlGeo = new THREE.CylinderGeometry(radius * 0.92, radius * 1.0, length * 0.72, 20, 1, false);
  cowlGeo.rotateX(Math.PI * 0.5);
  const cowl = new THREE.Mesh(cowlGeo, nacelleMat);
  cowl.position.z = length * 0.14;
  cowl.castShadow = true;
  group.add(cowl);

  // Sliding thrust reverser sleeve (translates aft along -Z when reversers > 0)
  const reverserGeo = new THREE.CylinderGeometry(radius * 0.88, radius * 0.95, length * 0.36, 18);
  reverserGeo.rotateX(Math.PI * 0.5);
  const reverserSleeve = new THREE.Mesh(reverserGeo, nacelleMat);
  reverserSleeve.position.z = -length * 0.14;
  reverserSleeve.userData.restZ = -length * 0.14;
  reverserSleeve.userData.travelZ = length * 0.24;
  group.add(reverserSleeve);

  // Dark reverser cascade exposed underneath when sleeve opens
  const cascadeGeo = new THREE.CylinderGeometry(radius * 0.82, radius * 0.84, length * 0.34, 16);
  cascadeGeo.rotateX(Math.PI * 0.5);
  const cascade = new THREE.Mesh(cascadeGeo, shared.darkMetal);
  cascade.position.z = -length * 0.16;
  group.add(cascade);

  // Gleaming metallic intake lip ring
  const lipGeo = new THREE.TorusGeometry(radius * 0.93, radius * 0.11, 10, 22);
  const lip = new THREE.Mesh(lipGeo, shared.chrome);
  lip.position.z = length * 0.49;
  group.add(lip);

  // Dark intake throat
  const intakeGeo = new THREE.CylinderGeometry(radius * 0.84, radius * 0.84, length * 0.18, 16);
  intakeGeo.rotateX(Math.PI * 0.5);
  const intake = new THREE.Mesh(intakeGeo, shared.darkMetal);
  intake.position.z = length * 0.41;
  group.add(intake);

  // Spinning fan hub & radial blades
  const fanHub = new THREE.Group();
  fanHub.position.z = length * 0.44;
  const spinner = new THREE.Mesh(
    new THREE.ConeGeometry(radius * 0.24, radius * 0.5, 12).rotateX(Math.PI * 0.5),
    shared.darkMetal,
  );
  spinner.position.z = radius * 0.18;
  fanHub.add(spinner);

  const bladeCount = 14;
  const bladeGeo = new THREE.BoxGeometry(radius * 0.13, radius * 0.72, radius * 0.04);
  for (let i = 0; i < bladeCount; i++) {
    const angle = (i / bladeCount) * Math.PI * 2;
    const blade = new THREE.Mesh(bladeGeo, shared.fanBlade);
    blade.position.set(Math.cos(angle) * radius * 0.44, Math.sin(angle) * radius * 0.44, 0);
    blade.rotation.z = angle + Math.PI * 0.5;
    blade.rotation.x = 0.45;
    fanHub.add(blade);
  }
  group.add(fanHub);

  // Core exhaust nozzle & tailcone
  const nozzleGeo = new THREE.CylinderGeometry(radius * 0.52, radius * 0.72, length * 0.34, 16);
  nozzleGeo.rotateX(Math.PI * 0.5);
  const nozzle = new THREE.Mesh(nozzleGeo, shared.darkMetal);
  nozzle.position.z = -length * 0.46;
  group.add(nozzle);

  const exhaustPlug = new THREE.Mesh(
    new THREE.ConeGeometry(radius * 0.32, length * 0.28, 12).rotateX(-Math.PI * 0.5),
    shared.chrome,
  );
  exhaustPlug.position.z = -length * 0.7;
  group.add(exhaustPlug);

  // Wing/fuselage mounting pylon
  if (pylonLength > 0.01) {
    const pylonGeo = new THREE.BoxGeometry(
      pylonUp ? radius * 0.28 : pylonLength,
      pylonUp ? pylonLength : radius * 0.26,
      length * 0.65,
    );
    const pylon = new THREE.Mesh(pylonGeo, nacelleMat);
    if (pylonUp) {
      pylon.position.set(0, radius * 0.75 + pylonLength * 0.42, -length * 0.04);
    } else {
      pylon.position.set(0, 0, -length * 0.04);
    }
    group.add(pylon);
  }

  // Translucent heat shimmer exhaust plume
  const plumeMat = new THREE.MeshBasicMaterial({
    color: '#ffcaa0',
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const plumeGeo = new THREE.ConeGeometry(radius * 0.68, length * 2.3, 12, 1, true);
  plumeGeo.rotateX(-Math.PI * 0.5);
  plumeGeo.translate(0, 0, -length * 1.15);
  const heatPlume = new THREE.Mesh(plumeGeo, plumeMat);
  heatPlume.position.z = -length * 0.58;
  group.add(heatPlume);

  return { group, fanHub, reverserSleeve, heatPlume };
}

/**
 * Builds a spinning propeller hub (2-blade piston or 6-blade scimitar turboprop) + blur disc.
 */
function buildPropellerAssembly(radius: number, bladeCount: number): THREE.Group {
  const shared = getSharedMaterials();
  const propGroup = new THREE.Group();

  const spinner = new THREE.Mesh(
    new THREE.ConeGeometry(radius * 0.16, radius * 0.38, 12).rotateX(Math.PI * 0.5),
    shared.chrome,
  );
  spinner.position.z = radius * 0.14;
  propGroup.add(spinner);

  const bladeGeo = new THREE.BoxGeometry(radius * 0.1, radius * 0.92, radius * 0.025);
  for (let i = 0; i < bladeCount; i++) {
    const angle = (i / bladeCount) * Math.PI * 2;
    const holder = new THREE.Group();
    holder.rotation.z = angle;

    const blade = new THREE.Mesh(bladeGeo, shared.propBlade);
    blade.position.y = radius * 0.48;
    blade.rotation.y = 0.25;
    holder.add(blade);

    // High-visibility yellow prop tip stripe
    const tip = new THREE.Mesh(
      new THREE.BoxGeometry(radius * 0.105, radius * 0.12, radius * 0.028),
      new THREE.MeshBasicMaterial({ color: '#f2c12e' }),
    );
    tip.position.y = radius * 0.9;
    holder.add(tip);

    propGroup.add(holder);
  }

  // Subtle translucent motion-blur disc visible at high RPM
  const discMat = new THREE.MeshBasicMaterial({
    color: '#9aa4b0',
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const disc = new THREE.Mesh(new THREE.RingGeometry(radius * 0.16, radius * 0.96, 24), discMat);
  disc.name = 'propBlurDisc';
  propGroup.add(disc);

  return propGroup;
}

/**
 * Builds a landing gear strut assembly with hydraulic oleo cylinder and rubber tires.
 */
function buildLandingGearLeg(params: {
  height: number;
  wheelRadius: number;
  wheelsPerSide: number;
  bogieRows: number;
}): THREE.Group {
  const { height, wheelRadius, wheelsPerSide, bogieRows } = params;
  const shared = getSharedMaterials();
  const leg = new THREE.Group();

  const strutR = Math.max(0.06, wheelRadius * 0.26);
  const upperStrut = new THREE.Mesh(
    new THREE.CylinderGeometry(strutR, strutR * 0.9, height * 0.65, 10),
    shared.darkMetal,
  );
  upperStrut.position.y = -height * 0.32;
  leg.add(upperStrut);

  const oleo = new THREE.Mesh(
    new THREE.CylinderGeometry(strutR * 0.72, strutR * 0.72, height * 0.4, 10),
    shared.chrome,
  );
  oleo.position.y = -height * 0.74;
  leg.add(oleo);

  const tireW = wheelRadius * 0.42;
  const tireGeo = new THREE.CylinderGeometry(wheelRadius, wheelRadius, tireW, 14);
  tireGeo.rotateZ(Math.PI * 0.5);
  const rimGeo = new THREE.CylinderGeometry(wheelRadius * 0.5, wheelRadius * 0.5, tireW * 1.04, 10);
  rimGeo.rotateZ(Math.PI * 0.5);

  for (let row = 0; row < bogieRows; row++) {
    const zOff = (row - (bogieRows - 1) * 0.5) * wheelRadius * 2.25;
    for (let s = 0; s < wheelsPerSide; s++) {
      const xOff =
        wheelsPerSide === 1
          ? 0
          : (s === 0 ? -1 : 1) * (strutR * 1.3 + tireW * 0.65);
      const wheel = new THREE.Mesh(tireGeo, shared.rubber);
      wheel.position.set(xOff, -height + wheelRadius, zOff);
      wheel.castShadow = true;
      leg.add(wheel);

      const rim = new THREE.Mesh(rimGeo, shared.chrome);
      rim.position.copy(wheel.position);
      leg.add(rim);
    }
  }

  return leg;
}

// ---------------------------------------------------------------------------
// High-Detail, Medium-Detail, and Low-Detail Aircraft Rig Builder
// ---------------------------------------------------------------------------

export function createAircraftRig(
  familyId: AircraftFamilyId,
  airlineId: AirlineId,
): AircraftVisualRig {
  const spec = AIRCRAFT_SPECS[familyId];
  const airline = AIRLINE_SPECS[airlineId];
  const livery = getLiveryMaterials(spec, airline);
  const shared = getSharedMaterials();
  const glowTex = getGlowSpriteTexture();

  const root = new THREE.Group();
  root.name = `aircraft_${familyId}_${airlineId}`;

  const lod = new THREE.LOD();
  root.add(lod);

  const propellers: THREE.Object3D[] = [];
  const fanBlades: THREE.Object3D[] = [];
  const reverserParts: THREE.Object3D[] = [];
  const flapParts: THREE.Object3D[] = [];
  const navLights: THREE.Object3D[] = [];
  const strobeLights: THREE.Mesh[] = [];
  const landingLightMeshes: THREE.Mesh[] = [];
  const heatPlumes: THREE.Mesh[] = [];
  const wingVapor: THREE.Mesh[] = [];
  const gearGroup = new THREE.Group();
  gearGroup.name = 'landingGear';

  // Characteristic proportions derived strictly from AIRCRAFT_SPECS dimensions
  const L = spec.lengthM;
  const W = spec.wingspanM;
  const H = spec.heightM;

  const isLightProp = familyId === 'light_prop';
  const isTurboprop = familyId === 'regional_turboprop';
  const isPrivateJet = familyId === 'private_jet';
  const isFreighter = familyId === 'freighter';
  const isDoubleDecker = familyId === 'double_decker';
  const isHighWing = isLightProp || isTurboprop;
  const isTTail = isTurboprop || isPrivateJet;

  const fuseRadiusX = isLightProp
    ? 0.68
    : isTurboprop
      ? 1.38
      : isPrivateJet
        ? 1.15
        : familyId === 'regional_jet'
          ? 1.55
          : familyId === 'narrowbody'
            ? 1.98
            : familyId === 'widebody'
              ? 3.05
              : isFreighter
                ? 3.25
                : 3.55; // double_decker

  const fuseRadiusY = isDoubleDecker
    ? fuseRadiusX * 1.18
    : isLightProp
      ? fuseRadiusX * 1.12
      : fuseRadiusX * 1.04;

  const gearHeight = isLightProp
    ? 1.05
    : isTurboprop
      ? 1.45
      : isPrivateJet
        ? 1.35
        : familyId === 'regional_jet'
          ? 1.85
          : familyId === 'narrowbody'
            ? 2.25
            : familyId === 'widebody'
              ? 3.3
              : 3.8;

  const fuseCenterY = gearHeight + fuseRadiusY * 0.88;

  // =========================================================================
  // LOD 0: HIGH DETAIL (< 240m)
  // =========================================================================
  const highGroup = new THREE.Group();

  // 1. Fuselage
  const fuseGeo = buildFuselageGeometry(L, fuseRadiusX, fuseRadiusY, isLightProp);
  const fuselage = new THREE.Mesh(fuseGeo, livery.fuselageMat);
  fuselage.position.y = fuseCenterY;
  fuselage.castShadow = true;
  fuselage.receiveShadow = true;
  highGroup.add(fuselage);

  // Upper deck hump for K-74F Freighter
  if (isFreighter) {
    const humpGeo = buildFuselageGeometry(L * 0.34, fuseRadiusX * 0.72, fuseRadiusY * 0.62, false);
    const hump = new THREE.Mesh(humpGeo, livery.fuselageMat);
    hump.position.set(0, fuseCenterY + fuseRadiusY * 0.56, L * 0.19);
    hump.castShadow = true;
    highGroup.add(hump);
  }

  // Belly wingbox fairing (low-wing jets)
  if (!isHighWing) {
    const fairingGeo = new THREE.BoxGeometry(fuseRadiusX * 2.05, fuseRadiusY * 0.62, L * 0.3);
    const fairing = new THREE.Mesh(fairingGeo, livery.wingMat);
    fairing.position.set(0, fuseCenterY - fuseRadiusY * 0.62, L * 0.02);
    highGroup.add(fairing);
  }

  // Multi-pane glossy dark cockpit windshield
  const cockpitZ = isFreighter ? L * 0.34 : isLightProp ? L * 0.19 : L * 0.42;
  const cockpitY = isFreighter
    ? fuseCenterY + fuseRadiusY * 0.92
    : fuseCenterY + fuseRadiusY * (isLightProp ? 0.56 : 0.38);
  const cockpitW = fuseRadiusX * (isLightProp ? 1.4 : 1.18);
  const cockpitH = fuseRadiusY * (isLightProp ? 0.58 : 0.36);

  const windshieldGroup = new THREE.Group();
  windshieldGroup.position.set(0, cockpitY, cockpitZ);
  for (const side of [-1, 1]) {
    const frontPane = new THREE.Mesh(
      new THREE.BoxGeometry(cockpitW * 0.46, cockpitH, cockpitW * 0.08),
      shared.cockpitGlass,
    );
    frontPane.position.set(side * cockpitW * 0.24, 0, cockpitW * 0.14);
    frontPane.rotation.y = side * -0.34;
    frontPane.rotation.x = -0.32;
    windshieldGroup.add(frontPane);

    const sidePane = new THREE.Mesh(
      new THREE.BoxGeometry(cockpitW * 0.08, cockpitH * 0.85, cockpitW * 0.48),
      shared.cockpitGlass,
    );
    sidePane.position.set(side * cockpitW * 0.52, -cockpitH * 0.04, -cockpitW * 0.14);
    sidePane.rotation.y = side * -0.14;
    windshieldGroup.add(sidePane);
  }
  highGroup.add(windshieldGroup);

  // 2. Main Wings, Winglets, Wing Struts (light_prop), and Movable Flaps
  const halfSpan = W * 0.5;
  const wingRootChord = isLightProp ? L * 0.2 : isTurboprop ? L * 0.13 : L * 0.21;
  const wingTipChord = isLightProp ? wingRootChord * 0.72 : wingRootChord * 0.28;
  const wingSweep = isLightProp ? 0.15 : isTurboprop ? 1.2 : halfSpan * 0.46;
  const wingThick = isLightProp ? 0.2 : Math.max(0.32, fuseRadiusY * 0.28);
  const wingY = isHighWing
    ? fuseCenterY + fuseRadiusY * 0.82
    : fuseCenterY - fuseRadiusY * 0.36;
  const wingZ = isHighWing ? L * 0.06 : L * 0.04;
  const dihedral = isHighWing ? (isLightProp ? 1.5 : -1.0) : 5.2;

  for (const side of [1, -1] as const) {
    const wing = buildSweptWingMesh({
      side,
      halfSpan,
      rootChord: wingRootChord,
      tipChord: wingTipChord,
      sweepBack: wingSweep,
      thickness: wingThick,
      dihedralDeg: dihedral,
      material: livery.wingMat,
    });
    wing.position.set(0, wingY, wingZ);
    highGroup.add(wing);

    const tipX = side * halfSpan;
    const tipY = wingY + Math.sin(THREE.MathUtils.degToRad(dihedral)) * halfSpan;
    const tipZ = wingZ + wingRootChord * 0.5 - wingSweep - wingTipChord * 0.5;

    // Blended Winglets / Sharklets for jetliners & private jets
    if (!isHighWing) {
      const wingletH = Math.max(0.9, halfSpan * 0.085);
      const winglet = new THREE.Mesh(
        new THREE.BoxGeometry(wingThick * 0.24, wingletH, wingTipChord * 0.95),
        livery.accentMat,
      );
      winglet.position.set(tipX, tipY + wingletH * 0.45, tipZ - wingTipChord * 0.1);
      winglet.rotation.z = side * -0.18;
      winglet.rotation.x = -0.22;
      highGroup.add(winglet);
    }

    // Diagonal wing brace struts for light_prop
    if (isLightProp) {
      const strutLen = halfSpan * 0.52;
      const strut = new THREE.Mesh(
        new THREE.CylinderGeometry(0.045, 0.045, strutLen, 6),
        livery.wingMat,
      );
      strut.position.set(side * halfSpan * 0.28, fuseCenterY + 0.1, wingZ);
      strut.rotation.z = side * 0.98;
      highGroup.add(strut);
    }

    // Articulated Trailing-Edge Flaps
    const flapLen = halfSpan * 0.52;
    const flapChord = wingRootChord * 0.24;
    const flapPivot = new THREE.Group();
    const flapMidX = side * (fuseRadiusX + flapLen * 0.45);
    const flapFrac = Math.abs(flapMidX) / halfSpan;
    const flapY = wingY + Math.sin(THREE.MathUtils.degToRad(dihedral)) * Math.abs(flapMidX) - wingThick * 0.25;
    const flapZ = wingZ - wingRootChord * 0.46 - wingSweep * flapFrac * 0.45;
    flapPivot.position.set(flapMidX, flapY, flapZ);
    flapPivot.rotation.y = side * -Math.atan2(wingSweep * 0.5, halfSpan);
    flapPivot.userData.baseZ = flapZ;

    const flapMesh = new THREE.Mesh(
      new THREE.BoxGeometry(flapLen, wingThick * 0.28, flapChord),
      livery.wingMat,
    );
    flapMesh.position.z = -flapChord * 0.4;
    flapPivot.add(flapMesh);
    highGroup.add(flapPivot);
    flapParts.push(flapPivot);

    // Wingtip Navigation Light (Port +X = RED, Starboard -X = GREEN)
    const navSphere = new THREE.Mesh(
      new THREE.SphereGeometry(Math.max(0.14, W * 0.006), 8, 8),
      side > 0 ? shared.redNav : shared.greenNav,
    );
    navSphere.position.set(tipX, tipY, tipZ + wingTipChord * 0.35);
    const navSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        color: side > 0 ? '#ff332b' : '#25ff72',
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    navSprite.scale.setScalar(Math.max(1.2, W * 0.055));
    navSphere.add(navSprite);
    highGroup.add(navSphere);
    navLights.push(navSphere);

    // Wingtip White Strobe Light
    const strobeMesh = new THREE.Mesh(
      new THREE.SphereGeometry(Math.max(0.16, W * 0.007), 8, 8),
      new THREE.MeshBasicMaterial({ color: '#ffffff' }),
    );
    strobeMesh.position.set(tipX, tipY, tipZ - wingTipChord * 0.25);
    const strobeSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        color: '#eef6ff',
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    strobeSprite.scale.setScalar(Math.max(2.4, W * 0.11));
    strobeMesh.add(strobeSprite);
    highGroup.add(strobeMesh);
    strobeLights.push(strobeMesh);

    // Over-wing & wingtip condensation vapor trail
    const vaporMat = new THREE.MeshBasicMaterial({
      color: '#edf5ff',
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const vaporGeo = new THREE.PlaneGeometry(halfSpan * 0.55, wingRootChord * 1.45);
    vaporGeo.rotateX(-Math.PI * 0.5);
    const vaporMesh = new THREE.Mesh(vaporGeo, vaporMat);
    vaporMesh.position.set(side * halfSpan * 0.45, wingY + wingThick * 1.1, wingZ - wingSweep * 0.35);
    vaporMesh.rotation.z = side * THREE.MathUtils.degToRad(dihedral);
    highGroup.add(vaporMesh);
    wingVapor.push(vaporMesh);

    // Wingtip vortex ribbon
    const tipRibbonGeo = new THREE.ConeGeometry(Math.max(0.18, W * 0.008), L * 0.55, 8, 1, true);
    tipRibbonGeo.rotateX(-Math.PI * 0.5);
    tipRibbonGeo.translate(0, 0, -L * 0.28);
    const tipRibbon = new THREE.Mesh(tipRibbonGeo, vaporMat.clone());
    tipRibbon.position.set(tipX, tipY, tipZ - wingTipChord * 0.5);
    highGroup.add(tipRibbon);
    wingVapor.push(tipRibbon);
  }

  // 3. Empennage (Vertical Stabilizer + Horizontal Stabilizers)
  const vTailHeight = Math.max(1.8, H - fuseCenterY - fuseRadiusY * 0.3);
  const vTailRoot = L * (isLightProp ? 0.18 : 0.17);
  const vTailTip = vTailRoot * 0.42;
  const vTailSweep = vTailHeight * (isLightProp ? 0.35 : 0.56);
  const vTail = buildVerticalTailMesh(
    vTailRoot,
    vTailTip,
    vTailHeight,
    vTailSweep,
    Math.max(0.18, fuseRadiusX * 0.18),
    livery.tailMat,
  );
  vTail.position.set(0, fuseCenterY + fuseRadiusY * 0.55, -L * 0.41);
  highGroup.add(vTail);

  // Horizontal Stabilizers (T-tail top mount or conventional fuselage mount)
  const hHalfSpan = W * (isTTail ? 0.18 : 0.2);
  const hRootChord = vTailRoot * 0.62;
  const hTipChord = hRootChord * 0.42;
  const hSweep = hHalfSpan * (isLightProp ? 0.12 : 0.42);
  const hTailY = isTTail
    ? fuseCenterY + fuseRadiusY * 0.55 + vTailHeight * 0.96
    : fuseCenterY + fuseRadiusY * 0.15;
  const hTailZ = isTTail ? -L * 0.41 - vTailSweep * 0.72 : -L * 0.43;

  for (const side of [1, -1] as const) {
    const hStab = buildSweptWingMesh({
      side,
      halfSpan: hHalfSpan,
      rootChord: hRootChord,
      tipChord: hTipChord,
      sweepBack: hSweep,
      thickness: Math.max(0.12, wingThick * 0.5),
      dihedralDeg: isTTail ? -1 : 4,
      material: livery.wingMat,
    });
    hStab.position.set(0, hTailY, hTailZ);
    highGroup.add(hStab);
  }

  // Tail White Navigation Light & Top/Bottom Anti-Collision Red Beacons
  const tailNav = new THREE.Mesh(
    new THREE.SphereGeometry(Math.max(0.14, W * 0.0055), 8, 8),
    shared.whiteNav,
  );
  tailNav.position.set(0, fuseCenterY + fuseRadiusY * 0.1, -L * 0.5);
  highGroup.add(tailNav);
  navLights.push(tailNav);

  const topBeacon = new THREE.Mesh(
    new THREE.SphereGeometry(Math.max(0.14, fuseRadiusX * 0.1), 8, 8),
    shared.beacon.clone(),
  );
  topBeacon.position.set(0, fuseCenterY + fuseRadiusY * 1.08, L * 0.08);
  const topBeaconGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: '#ff3420',
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  topBeaconGlow.scale.setScalar(Math.max(1.8, W * 0.075));
  topBeacon.add(topBeaconGlow);
  highGroup.add(topBeacon);
  navLights.push(topBeacon);

  const bellyBeacon = topBeacon.clone();
  bellyBeacon.position.set(0, fuseCenterY - fuseRadiusY * 1.05, -L * 0.04);
  highGroup.add(bellyBeacon);
  navLights.push(bellyBeacon);

  // 4. Propulsion (Piston Prop / Twin Turboprops / Rear Jets / Twin Underwing / Quad Jets)
  if (spec.engineType === 'piston_prop') {
    const prop = buildPropellerAssembly(1.05, 2);
    prop.position.set(0, fuseCenterY - 0.05, L * 0.51);
    highGroup.add(prop);
    propellers.push(prop);
  } else if (spec.engineType === 'turboprop') {
    for (const side of [1, -1] as const) {
      const ex = side * halfSpan * 0.31;
      const ey = wingY - 0.36;
      const ez = wingZ + 0.9;

      const pod = new THREE.Mesh(
        new THREE.CylinderGeometry(0.46, 0.54, 4.4, 14).rotateX(Math.PI * 0.5),
        livery.nacelleMat,
      );
      pod.position.set(ex, ey, ez);
      pod.castShadow = true;
      highGroup.add(pod);

      const prop = buildPropellerAssembly(1.95, 6);
      prop.position.set(ex, ey, ez + 2.3);
      highGroup.add(prop);
      propellers.push(prop);
    }
  } else if (spec.engineType === 'rear_jet') {
    for (const side of [1, -1] as const) {
      const eng = buildJetEngineAssembly({
        radius: 0.62,
        length: 3.1,
        nacelleMat: livery.nacelleMat,
        pylonLength: 0.75,
        pylonUp: false,
      });
      eng.group.position.set(side * (fuseRadiusX + 0.78), fuseCenterY + fuseRadiusY * 0.25, -L * 0.25);
      highGroup.add(eng.group);
      fanBlades.push(eng.fanHub);
      reverserParts.push(eng.reverserSleeve);
      heatPlumes.push(eng.heatPlume);
    }
  } else {
    // Underwing twin_jet or quad_jet
    const isQuad = spec.engineType === 'quad_jet';
    const spanFractions = isQuad ? [0.34, 0.62] : [0.33];
    const baseEngRadius =
      familyId === 'regional_jet'
        ? 0.85
        : familyId === 'narrowbody'
          ? 1.12
          : familyId === 'widebody'
            ? 1.78
            : isFreighter
              ? 1.56
              : 1.72;
    const baseEngLen = baseEngRadius * 3.15;

    for (const frac of spanFractions) {
      const scaleFactor = isQuad && frac > 0.5 ? 0.94 : 1.0;
      const engR = baseEngRadius * scaleFactor;
      const engL = baseEngLen * scaleFactor;
      for (const side of [1, -1] as const) {
        const ex = side * halfSpan * frac;
        const localWingY = wingY + Math.sin(THREE.MathUtils.degToRad(dihedral)) * Math.abs(ex);
        const ey = localWingY - engR * 1.05;
        const ez = wingZ + wingRootChord * 0.34 - wingSweep * frac * 0.85 + engL * 0.22;

        const eng = buildJetEngineAssembly({
          radius: engR,
          length: engL,
          nacelleMat: livery.nacelleMat,
          pylonLength: engR * 0.65,
          pylonUp: true,
        });
        eng.group.position.set(ex, ey, ez);
        highGroup.add(eng.group);
        fanBlades.push(eng.fanHub);
        reverserParts.push(eng.reverserSleeve);
        heatPlumes.push(eng.heatPlume);
      }
    }
  }

  // 5. Landing Gear (Nose + Main Bogies resting at y = 0)
  const wheelR = isLightProp
    ? 0.24
    : isTurboprop || isPrivateJet
      ? 0.36
      : familyId === 'regional_jet' || familyId === 'narrowbody'
        ? 0.52
        : 0.72;
  const bogieRows = familyId === 'widebody' || isFreighter || isDoubleDecker ? 2 : 1;

  const noseGear = buildLandingGearLeg({
    height: gearHeight,
    wheelRadius: wheelR * 0.76,
    wheelsPerSide: isLightProp ? 1 : 2,
    bogieRows: 1,
  });
  noseGear.position.set(0, gearHeight, L * (isLightProp ? 0.34 : 0.38));
  gearGroup.add(noseGear);

  const mainTrack = Math.max(fuseRadiusX * 1.55, W * 0.14);
  for (const side of [1, -1] as const) {
    const mainGear = buildLandingGearLeg({
      height: gearHeight,
      wheelRadius: wheelR,
      wheelsPerSide: isLightProp ? 1 : 2,
      bogieRows,
    });
    mainGear.position.set(side * mainTrack, gearHeight, -L * 0.04);
    gearGroup.add(mainGear);
  }
  highGroup.add(gearGroup);

  // 6. Landing Lights + Volumetric Light Cones (Wing-Root & Nose)
  const coneLen = Math.max(16, L * 0.55);
  const coneRad = Math.max(2.8, W * 0.11);
  const coneGeo = new THREE.ConeGeometry(coneRad, coneLen, 16, 1, true);
  coneGeo.rotateX(-Math.PI * 0.5);
  coneGeo.translate(0, 0, coneLen * 0.5);

  const landingOffsets: Array<[number, number, number]> = [
    [0, gearHeight * 0.58, L * 0.39],
    [fuseRadiusX * 1.35, wingY - 0.1, wingZ + wingRootChord * 0.44],
    [-fuseRadiusX * 1.35, wingY - 0.1, wingZ + wingRootChord * 0.44],
  ];

  for (const [lx, ly, lz] of landingOffsets) {
    const lamp = new THREE.Mesh(
      new THREE.SphereGeometry(Math.max(0.16, fuseRadiusX * 0.12), 8, 8),
      new THREE.MeshBasicMaterial({ color: '#fff8e2' }),
    );
    lamp.position.set(lx, ly, lz);

    const lampHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        color: '#fff6da',
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    lampHalo.scale.setScalar(Math.max(2.6, W * 0.12));
    lamp.add(lampHalo);

    const coneMat = new THREE.MeshBasicMaterial({
      color: '#fff2cc',
      transparent: true,
      opacity: 0.12,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.rotation.x = 0.08;
    cone.name = 'lightCone';
    lamp.add(cone);

    highGroup.add(lamp);
    landingLightMeshes.push(lamp);
  }

  lod.addLevel(highGroup, 0);

  // =========================================================================
  // LOD 1: MEDIUM DETAIL (240m .. 680m)
  // =========================================================================
  const medGroup = new THREE.Group();
  const medFuse = new THREE.Mesh(
    new THREE.CylinderGeometry(fuseRadiusX * 0.92, fuseRadiusX * 0.92, L * 0.88, 12).rotateX(Math.PI * 0.5),
    livery.fuselageMat,
  );
  medFuse.position.y = fuseCenterY;
  medFuse.scale.set(1, fuseRadiusY / fuseRadiusX, 1);
  medFuse.castShadow = true;
  medGroup.add(medFuse);

  const medNose = new THREE.Mesh(
    new THREE.ConeGeometry(fuseRadiusX * 0.92, L * 0.16, 12).rotateX(Math.PI * 0.5),
    livery.fuselageMat,
  );
  medNose.position.set(0, fuseCenterY, L * 0.52);
  medGroup.add(medNose);

  for (const side of [1, -1] as const) {
    const mWing = buildSweptWingMesh({
      side,
      halfSpan,
      rootChord: wingRootChord,
      tipChord: wingTipChord,
      sweepBack: wingSweep,
      thickness: wingThick,
      dihedralDeg: dihedral,
      material: livery.wingMat,
    });
    mWing.position.set(0, wingY, wingZ);
    medGroup.add(mWing);
  }
  const medTail = buildVerticalTailMesh(
    vTailRoot,
    vTailTip,
    vTailHeight,
    vTailSweep,
    Math.max(0.2, fuseRadiusX * 0.18),
    livery.tailMat,
  );
  medTail.position.set(0, fuseCenterY + fuseRadiusY * 0.5, -L * 0.41);
  medGroup.add(medTail);

  const medHStab = new THREE.Mesh(
    new THREE.BoxGeometry(hHalfSpan * 2, wingThick * 0.4, hRootChord * 0.8),
    livery.wingMat,
  );
  medHStab.position.set(0, hTailY, hTailZ - hSweep * 0.35);
  medGroup.add(medHStab);

  lod.addLevel(medGroup, 240);

  // =========================================================================
  // LOD 2: LOW DETAIL / SILHOUETTE (> 680m)
  // =========================================================================
  const lowGroup = new THREE.Group();
  const lowFuse = new THREE.Mesh(
    new THREE.BoxGeometry(fuseRadiusX * 1.9, fuseRadiusY * 1.8, L),
    livery.fuselageMat,
  );
  lowFuse.position.y = fuseCenterY;
  lowGroup.add(lowFuse);

  const lowWing = new THREE.Mesh(
    new THREE.BoxGeometry(W, wingThick * 0.9, (wingRootChord + wingTipChord) * 0.55),
    livery.wingMat,
  );
  lowWing.position.set(0, wingY, wingZ - wingSweep * 0.3);
  lowGroup.add(lowWing);

  const lowTail = new THREE.Mesh(
    new THREE.BoxGeometry(Math.max(0.3, fuseRadiusX * 0.25), vTailHeight, vTailRoot * 0.8),
    livery.tailMat,
  );
  lowTail.position.set(0, fuseCenterY + vTailHeight * 0.55, -L * 0.42);
  lowGroup.add(lowTail);

  lod.addLevel(lowGroup, 680);

  // =========================================================================
  // Animation Controller
  // =========================================================================
  let beaconPhase = Math.random() * Math.PI * 2;
  let plumePhase = 0;

  const setAnimationState = (params: AircraftAnimationParams): void => {
    const dt = Math.min(0.1, Math.max(0, params.dt));
    const rpm = Math.max(0, Math.min(1, params.rpm));
    const gear = Math.max(0, Math.min(1, params.gearDown));
    const flaps = Math.max(0, Math.min(1, params.flaps));
    const reversers = Math.max(0, Math.min(1, params.reversers));

    // 1. Spin propellers & jet fans proportional to engine RPM
    const propSpinRate = (2.5 + rpm * 38.0) * dt;
    for (const p of propellers) {
      p.rotation.z += propSpinRate;
      const blur = p.getObjectByName('propBlurDisc');
      if (blur instanceof THREE.Mesh && blur.material instanceof THREE.MeshBasicMaterial) {
        blur.material.opacity = Math.min(0.34, rpm * 0.32);
      }
    }
    const fanSpinRate = (3.0 + rpm * 46.0) * dt;
    for (const f of fanBlades) {
      f.rotation.z += fanSpinRate;
    }

    // 2. Retractable landing gear
    gearGroup.visible = gear > 0.03;
    if (gearGroup.visible) {
      gearGroup.scale.set(1, Math.max(0.05, gear), 1);
      gearGroup.position.y = (1 - gear) * gearHeight * 0.85;
    }

    // 3. Flaps deploy down and slightly aft
    for (const fp of flapParts) {
      fp.rotation.x = flaps * 0.56;
      const baseZ = typeof fp.userData.baseZ === 'number' ? fp.userData.baseZ : fp.position.z;
      fp.position.z = baseZ - flaps * 0.65;
    }

    // 4. Thrust reverser sleeves translate aft
    for (const rev of reverserParts) {
      const restZ = typeof rev.userData.restZ === 'number' ? rev.userData.restZ : 0;
      const travelZ = typeof rev.userData.travelZ === 'number' ? rev.userData.travelZ : 0.4;
      rev.position.z = restZ - reversers * travelZ;
    }

    // 5. Anti-collision beacon pulse (approx 1.1 Hz) & wingtip strobes
    beaconPhase += dt * 6.8;
    const beaconPulse = Math.sin(beaconPhase) > 0.72;
    topBeacon.visible = beaconPulse;
    bellyBeacon.visible = beaconPulse;

    for (const strobe of strobeLights) {
      strobe.visible = params.strobeOn;
    }

    // 6. Landing lights & volumetric cones (boosted at dusk/night)
    const coneOpacity = params.landingLightsOn ? (params.isNight ? 0.22 : 0.045) : 0;
    for (const lamp of landingLightMeshes) {
      lamp.visible = params.landingLightsOn;
      const cone = lamp.getObjectByName('lightCone');
      if (cone instanceof THREE.Mesh && cone.material instanceof THREE.MeshBasicMaterial) {
        cone.visible = coneOpacity > 0.01;
        cone.material.opacity = coneOpacity;
      }
    }

    // Cabin window night emissive intensity
    livery.fuselageMat.emissiveIntensity = params.isNight ? 1.15 : 0.12;

    // 7. Jet exhaust heat shimmer plumes
    plumePhase += dt * 24.0;
    const flicker = 0.85 + Math.sin(plumePhase) * 0.15;
    const plumeOpacity = rpm > 0.2 ? Math.min(0.24, (rpm - 0.2) * 0.3) * flicker : 0;
    for (const plume of heatPlumes) {
      plume.visible = plumeOpacity > 0.008;
      if (plume.visible && plume.material instanceof THREE.MeshBasicMaterial) {
        plume.material.opacity = plumeOpacity;
        plume.scale.set(0.9 + rpm * 0.25, 0.9 + rpm * 0.25, 0.55 + rpm * 0.85 * flicker);
      }
    }

    // 8. Wing & wingtip condensation vapor when humidity > 0.65 and speed > 45 m/s
    const vaporStrength =
      params.humidity > 0.65 && params.speed > 45
        ? Math.min(1, ((params.humidity - 0.65) / 0.35) * ((params.speed - 45) / 35))
        : 0;
    for (const v of wingVapor) {
      v.visible = vaporStrength > 0.02;
      if (v.visible && v.material instanceof THREE.MeshBasicMaterial) {
        v.material.opacity = vaporStrength * 0.32;
      }
    }
  };

  // Initialize default visual state
  setAnimationState({
    rpm: 0.25,
    gearDown: 1,
    flaps: 0,
    reversers: 0,
    strobeOn: false,
    landingLightsOn: false,
    isNight: false,
    humidity: 0.4,
    speed: 0,
    dt: 0,
  });

  return {
    root,
    lod,
    propellers,
    fanBlades,
    gearGroup,
    reverserParts,
    flapParts,
    navLights,
    strobeLights,
    landingLightMeshes,
    heatPlumes,
    wingVapor,
    setAnimationState,
  };
}
