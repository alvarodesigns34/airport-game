import * as THREE from 'three';
import type { ScenarioId, WeatherState } from '../core/types';
import { DeterministicRng } from '../core/rng';

const PLATEAU_HALF_X = 260;
const PLATEAU_HALF_Z = 220;
const PLATEAU_Y = -0.06;

const WATER_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uWaveScale;
  varying vec3 vWorldPos;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float w1 = sin(wp.x * 0.032 + uTime * 1.15) * cos(wp.z * 0.028 - uTime * 0.85);
    float w2 = sin((wp.x - wp.z) * 0.055 + uTime * 1.6);
    wp.y += (w1 * 0.38 + w2 * 0.16) * uWaveScale;
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const WATER_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uShallowColor;
  uniform vec3 uDeepColor;
  uniform vec3 uSkyReflectColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform float uNightFactor;
  uniform float uShallowRadius;
  uniform vec2 uShallowCenter;
  uniform float uWindFactor;

  varying vec3 vWorldPos;
  varying vec2 vUv;

  void main() {
    vec2 p = vWorldPos.xz;
    float t = uTime * (0.8 + uWindFactor * 0.9);

    // Dual-layer procedural wave normal perturbation
    float nx = cos(p.x * 0.085 + t * 1.3) * 0.09 + cos((p.x + p.y) * 0.19 - t * 1.8) * 0.06;
    float nz = sin(p.y * 0.092 - t * 1.1) * 0.09 + sin((p.x - p.y) * 0.21 + t * 1.6) * 0.06;
    vec3 normal = normalize(vec3(nx, 1.0, nz));

    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 3.6);
    fresnel = clamp(fresnel * 0.88 + 0.08, 0.0, 0.95);

    // Coastal turquoise shallow gradient around island/shoreline
    float distToShore = length(p - uShallowCenter);
    float shallowMask = 1.0 - smoothstep(uShallowRadius * 0.65, uShallowRadius * 1.38, distToShore);
    vec3 waterCol = mix(uDeepColor, uShallowColor, shallowMask);

    // Subtle shoreline foam shimmer
    float foamBand = smoothstep(uShallowRadius * 0.94, uShallowRadius * 0.72, distToShore)
                   * (1.0 - smoothstep(uShallowRadius * 0.68, uShallowRadius * 0.56, distToShore));
    float foamWave = 0.55 + 0.45 * sin(distToShore * 0.35 - t * 2.4 + p.x * 0.04);
    waterCol = mix(waterCol, vec3(0.86, 0.92, 0.96), foamBand * foamWave * 0.38 * (1.0 - uNightFactor * 0.65));

    // Sky reflection + sun/moon specular glitter
    vec3 reflectCol = uSkyReflectColor * mix(1.0, 0.28, uNightFactor);
    vec3 col = mix(waterCol * mix(1.0, 0.32, uNightFactor), reflectCol, fresnel);

    vec3 halfVec = normalize(normalize(uSunDir) + viewDir);
    float specBroad = pow(max(dot(normal, halfVec), 0.0), 48.0) * 0.35;
    float specGlint = pow(max(dot(normal, halfVec), 0.0), 260.0) * 1.85;
    col += uSunColor * (specBroad + specGlint) * (1.0 - uNightFactor * 0.72);

    // Distance atmospheric blend into horizon
    float camDist = length(cameraPosition.xz - vWorldPos.xz);
    float fogAmt = 1.0 - exp(-pow(camDist * 0.00046, 2.0));
    col = mix(col, uSkyReflectColor * mix(0.95, 0.2, uNightFactor), clamp(fogAmt, 0.0, 0.88));

    gl_FragColor = vec4(col, 0.96);
  }
`;

/** Deterministic 2D hash-based value noise for terrain heightfields */
function hash2(ix: number, iz: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function noise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);

  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm2D(x: number, z: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2D(x * freq, z * freq, seed + i * 97);
    norm += amp;
    amp *= 0.5;
    freq *= 2.04;
  }
  return sum / norm;
}

function ridged2D(x: number, z: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = noise2D(x * freq, z * freq, seed + i * 131);
    const ridge = 1.0 - Math.abs(n * 2.0 - 1.0);
    sum += amp * ridge * ridge;
    norm += amp;
    amp *= 0.48;
    freq *= 2.08;
  }
  return sum / norm;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Smooth 0 inside the flat airport plateau (-260..260 X, -220..220 Z), rising to 1 outside margin */
function plateauBlendFactor(x: number, z: number, margin = 150): number {
  const dx = Math.max(0, Math.abs(x) - PLATEAU_HALF_X);
  const dz = Math.max(0, Math.abs(z) - PLATEAU_HALF_Z);
  const dist = Math.hypot(dx, dz);
  return smoothstep(0, margin, dist);
}

/** Generates a seamless procedural micro-detail texture for terrain ground */
function createTerrainDetailTexture(scenarioId: ScenarioId): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const rng = new DeterministicRng(scenarioId.length * 4099 + 19);
    ctx.fillStyle = '#dcdcdc';
    ctx.fillRect(0, 0, size, size);

    // Granular organic speckles + fine stratified streaks
    for (let i = 0; i < 4200; i++) {
      const px = Math.floor(rng.next() * size);
      const py = Math.floor(rng.next() * size);
      const v = Math.floor(rng.range(188, 250));
      const w = scenarioId === 'solis_mesa' ? rng.int(2, 9) : rng.int(1, 3);
      const h = rng.int(1, 3);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(px, py, w, h);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(64, 64);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Generates illuminated skyscraper facade albedo + emissive textures for Puerto Metrópoli */
function createCityWindowTextures(): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture } {
  const w = 128;
  const h = 256;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = w;
  albedoCanvas.height = h;
  const aCtx = albedoCanvas.getContext('2d');

  const emissiveCanvas = document.createElement('canvas');
  emissiveCanvas.width = w;
  emissiveCanvas.height = h;
  const eCtx = emissiveCanvas.getContext('2d');

  const rng = new DeterministicRng(88421);

  if (aCtx && eCtx) {
    aCtx.fillStyle = '#485463';
    aCtx.fillRect(0, 0, w, h);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, w, h);

    const cols = 10;
    const rows = 28;
    const padX = 3;
    const padY = 3;
    const cellW = w / cols;
    const cellH = h / rows;

    for (let r = 0; r < rows; r++) {
      const floorLitBias = rng.range(0.10, 0.36);
      for (let c = 0; c < cols; c++) {
        const x = c * cellW + padX * 0.5;
        const y = r * cellH + padY * 0.5;
        const ww = cellW - padX;
        const wh = cellH - padY;

        // Sleek dark architectural glass curtain wall
        const glassShade = rng.int(44, 76);
        aCtx.fillStyle = `rgb(${glassShade - 8}, ${glassShade}, ${glassShade + 16})`;
        aCtx.fillRect(x, y, ww, wh);

        // Warm office tungsten & cool fluorescent window glow at dusk/night
        if (rng.next() < floorLitBias) {
          const isWarm = rng.next() < 0.62;
          if (isWarm) {
            const lum = rng.int(165, 240);
            eCtx.fillStyle = `rgb(${lum}, ${Math.floor(lum * 0.78)}, ${Math.floor(lum * 0.48)})`;
          } else {
            const lum = rng.int(145, 220);
            eCtx.fillStyle = `rgb(${Math.floor(lum * 0.7)}, ${Math.floor(lum * 0.86)}, ${lum})`;
          }
          eCtx.fillRect(x, y, ww, wh);
        }
      }
    }
  }

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;

  const emissiveMap = new THREE.CanvasTexture(emissiveCanvas);
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  return { map, emissiveMap };
}

interface WindsockRig {
  root: THREE.Group;
  swivel: THREE.Group;
  segments: THREE.Mesh[];
}

interface TrafficCarData {
  laneX: number;
  z: number;
  speed: number;
  dir: 1 | -1;
}

export class TerrainEnvironment {
  private readonly scene: THREE.Scene;
  private readonly root: THREE.Group;
  private scenarioId: ScenarioId;

  private terrainMesh: THREE.Mesh | null = null;
  private terrainBaseColors: Float32Array | null = null;
  private terrainHeights: Float32Array | null = null;
  private lastSnowTint = -1;

  private waterMaterial: THREE.ShaderMaterial | null = null;
  private cityMaterial: THREE.MeshStandardMaterial | null = null;
  private cityBeaconMaterial: THREE.MeshBasicMaterial | null = null;
  private lighthouseBeam: THREE.Group | null = null;
  private windsock: WindsockRig | null = null;

  private highwayCarsMesh: THREE.InstancedMesh | null = null;
  private highwayCars: TrafficCarData[] = [];
  private readonly carDummy = new THREE.Object3D();

  private readonly disposables: Array<{ dispose(): void }> = [];

  constructor(scene: THREE.Scene, scenarioId: ScenarioId) {
    this.scene = scene;
    this.scenarioId = scenarioId;
    this.root = new THREE.Group();
    this.root.name = `TerrainEnvironment_${scenarioId}`;
    this.scene.add(this.root);

    this.buildScenario(scenarioId);
  }

  public rebuild(scenarioId: ScenarioId): void {
    if (scenarioId === this.scenarioId && this.terrainMesh) return;
    this.clearCurrent();
    this.scenarioId = scenarioId;
    this.root.name = `TerrainEnvironment_${scenarioId}`;
    this.buildScenario(scenarioId);
  }

  private sampleHeight(x: number, z: number, scenario: ScenarioId): number {
    const blend = plateauBlendFactor(x, z, scenario === 'isla_brisa' ? 120 : 160);
    if (blend <= 0.0001) return PLATEAU_Y;

    const r = Math.hypot(x, z);
    // Keep east-west runway approach corridors clear of tall mountains (|z| < 165)
    const approachClear = smoothstep(95, 290, Math.abs(z));

    switch (scenario) {
      case 'valcumbres': {
        const ridge = ridged2D(x * 0.00145 + 3.1, z * 0.00145 - 1.7, 101, 4);
        const detail = fbm2D(x * 0.0045, z * 0.0045, 202, 3);
        const valleyWall = smoothstep(230, 1150, Math.abs(z)) * 220;
        const westAmphitheater = smoothstep(520, 1550, -x) * 165 * approachClear;
        const peakMask = Math.max(valleyWall, westAmphitheater) + smoothstep(450, 1650, r) * 85 * approachClear;
        // River channel trough along z ≈ -395
        const riverCurve = -395 + Math.sin(x * 0.0038) * 58;
        const riverCut = (1.0 - smoothstep(22, 78, Math.abs(z - riverCurve))) * 26;
        const rawH = (ridge * 0.72 + detail * 0.28) * peakMask + detail * 14 - riverCut;
        return THREE.MathUtils.lerp(PLATEAU_Y, Math.max(-7.5, rawH), blend);
      }

      case 'isla_brisa': {
        const coastNoise = fbm2D(x * 0.0024, z * 0.0024, 303, 3) * 185;
        const islandDist = Math.hypot(x * 0.86, z * 1.05) + coastNoise - 85;
        // Elevated limestone island plateau that drops sharply off coastal cliffs into ocean
        const coastDrop = smoothstep(375, 595, islandDist);
        const hills = fbm2D(x * 0.0032, z * 0.0032, 317, 4) * 52 * approachClear * (1.0 - coastDrop);
        const promontory =
          (1.0 - smoothstep(45, 165, Math.hypot(x + 345, z + 265))) * 22;
        const landH = 3.5 + hills + promontory;
        const seabedH = -22.0;
        const finalH = THREE.MathUtils.lerp(landH, seabedH, coastDrop);
        return THREE.MathUtils.lerp(PLATEAU_Y, finalH, blend);
      }

      case 'solis_mesa': {
        const macro = fbm2D(x * 0.0014, z * 0.0014, 409, 4);
        const canyon = ridged2D(x * 0.0022 + 5.4, z * 0.0022 - 2.1, 419, 3);
        const edgeRise = smoothstep(320, 1280, r) * approachClear;
        // Stratified sandstone terrace quantization
        const rawMesa = macro * 135 * edgeRise;
        const stepSize = 24;
        const quantized = Math.floor(rawMesa / stepSize) * stepSize;
        const frac = (rawMesa - quantized) / stepSize;
        const terraced = quantized + smoothstep(0.55, 0.85, frac) * stepSize;
        const canyonCarve = (1.0 - canyon) * 20 * smoothstep(380, 900, r);
        const finalH = terraced + (macro - 0.5) * 10 - canyonCarve * 0.35;
        return THREE.MathUtils.lerp(PLATEAU_Y, Math.max(-6, finalH), blend);
      }

      case 'fjordvik': {
        const crag = ridged2D(x * 0.0021, z * 0.0021, 509, 4);
        const undul = fbm2D(x * 0.0038, z * 0.0038, 521, 3);
        // Deep fjord inlet cutting along north/east side (z < -280 or x > 380)
        const fjordLine = -295 + Math.sin(x * 0.004) * 75 - Math.max(0, x - 290) * 0.45;
        const fjordMask = smoothstep(fjordLine + 85, fjordLine - 135, z);
        const mountainRise = smoothstep(260, 1180, r) * (1.0 - fjordMask) * approachClear;
        const landH = (crag * 0.65 + undul * 0.35) * (155 * mountainRise + 18);
        const finalH = THREE.MathUtils.lerp(landH, -24, fjordMask);
        return THREE.MathUtils.lerp(PLATEAU_Y, finalH, blend);
      }

      case 'puerto_metropoli': {
        // Coastal harbor bay on south/east side (z > 275 + curve), flat coastal metropolis on north/west
        const shoreline = 278 + Math.sin(x * 0.0032) * 52 - Math.max(0, x - 310) * 0.35;
        const bayMask = smoothstep(shoreline - 32, shoreline + 78, z);
        // Across-the-bay skyline peninsula at z > 780
        const farPeninsula = smoothstep(760, 885, z) * smoothstep(-1350, -900, -Math.abs(x));
        const subtleUrbanHills = fbm2D(x * 0.002, z * 0.002, 613, 3) * 18 * smoothstep(420, 1150, -z);
        const coastH = 1.2 + subtleUrbanHills;
        const bayH = -16.0;
        const hWithBay = THREE.MathUtils.lerp(coastH, bayH, bayMask);
        const finalH = THREE.MathUtils.lerp(hWithBay, 3.2, farPeninsula);
        return THREE.MathUtils.lerp(PLATEAU_Y, finalH, blend);
      }
    }
  }

  private sampleBaseColor(
    x: number,
    y: number,
    z: number,
    scenario: ScenarioId,
    out: THREE.Color,
  ): void {
    const noise = fbm2D(x * 0.009, z * 0.009, 911, 3);
    const inAirfield = plateauBlendFactor(x, z, 36) < 0.25;

    switch (scenario) {
      case 'valcumbres': {
        if (inAirfield) {
          out.setHex(0x4c623d).offsetHSL(0, 0, (noise - 0.5) * 0.05);
          return;
        }
        const meadow = new THREE.Color(0x4a633c);
        const pineFloor = new THREE.Color(0x364930);
        const granite = new THREE.Color(0x6c7076);
        const snowCap = new THREE.Color(0xe6edf5);

        out.copy(meadow).lerp(pineFloor, smoothstep(12, 48, y));
        out.lerp(granite, smoothstep(48, 108, y + (noise - 0.5) * 26));
        out.lerp(snowCap, smoothstep(106, 152, y + (noise - 0.5) * 24));
        return;
      }

      case 'isla_brisa': {
        if (inAirfield) {
          out.setHex(0x6b744a).offsetHSL(0, 0, (noise - 0.5) * 0.05);
          return;
        }
        const sand = new THREE.Color(0xd2c29d);
        const limestone = new THREE.Color(0xcbc4b4);
        const scrub = new THREE.Color(0x637146);
        const oliveHill = new THREE.Color(0x4d5d39);

        if (y < -4.5) {
          out.copy(sand).multiplyScalar(0.75);
        } else if (y < 2.8) {
          out.copy(sand).lerp(limestone, smoothstep(-3.0, 2.5, y));
        } else {
          out.copy(limestone).lerp(scrub, smoothstep(3.0, 12.0, y + (noise - 0.5) * 6));
          out.lerp(oliveHill, smoothstep(14.0, 42.0, y));
        }
        return;
      }

      case 'solis_mesa': {
        if (inAirfield) {
          out.setHex(0xa8845c).offsetHSL(0, 0, (noise - 0.5) * 0.04);
          return;
        }
        const desertFloor = new THREE.Color(0xb68d60);
        const ochre = new THREE.Color(0xa66541);
        const terracotta = new THREE.Color(0x8e4a30);
        const paleStrata = new THREE.Color(0xc79e72);

        const strataWave = Math.sin(y * 0.24 + noise * 3.0) * 0.5 + 0.5;
        out.copy(desertFloor).lerp(ochre, smoothstep(4, 34, y));
        out.lerp(terracotta, smoothstep(30, 88, y) * 0.72);
        out.lerp(paleStrata, strataWave * 0.22);
        return;
      }

      case 'fjordvik': {
        if (inAirfield) {
          out.setHex(0x525d56).offsetHSL(0, 0, (noise - 0.5) * 0.04);
          return;
        }
        const wetSlate = new THREE.Color(0x464e57);
        const borealMoss = new THREE.Color(0x47574c);
        const frostSnow = new THREE.Color(0xdde6f0);

        out.copy(wetSlate).lerp(borealMoss, smoothstep(0, 22, y));
        out.lerp(wetSlate, smoothstep(36, 78, y));
        out.lerp(frostSnow, smoothstep(26, 92, y + (noise - 0.5) * 28));
        return;
      }

      case 'puerto_metropoli': {
        if (inAirfield) {
          out.setHex(0x546248).offsetHSL(0, 0, (noise - 0.5) * 0.04);
          return;
        }
        const concreteUrban = new THREE.Color(0x585e66);
        const parkGreen = new THREE.Color(0x4b6043);
        const seawall = new THREE.Color(0x73787e);

        if (y < -1.0) {
          out.copy(seawall).multiplyScalar(0.65);
        } else {
          out.copy(concreteUrban).lerp(parkGreen, smoothstep(0.55, 0.78, noise) * 0.55);
        }
        return;
      }
    }
  }

  private buildScenario(scenario: ScenarioId): void {
    this.buildHeightfieldMesh(scenario);
    this.buildPerimeterFence();
    this.buildWindsock();

    switch (scenario) {
      case 'valcumbres':
        this.buildValcumbresDetails();
        break;
      case 'isla_brisa':
        this.buildIslaBrisaDetails();
        break;
      case 'solis_mesa':
        this.buildSolisMesaDetails();
        break;
      case 'fjordvik':
        this.buildFjordvikDetails();
        break;
      case 'puerto_metropoli':
        this.buildPuertoMetropoliDetails();
        break;
    }
  }

  private buildHeightfieldMesh(scenario: ScenarioId): void {
    const size = 3600;
    const segments = 160;
    const geo = new THREE.PlaneGeometry(size, size, segments, segments);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    if (!pos) return;
    const count = pos.count;
    const colors = new Float32Array(count * 3);
    const baseColors = new Float32Array(count * 3);
    const heights = new Float32Array(count);
    const tmpCol = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      const vy = this.sampleHeight(vx, vz, scenario);
      pos.setY(i, vy);
      heights[i] = vy;

      this.sampleBaseColor(vx, vy, vz, scenario, tmpCol);
      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;

      baseColors[i * 3] = tmpCol.r;
      baseColors[i * 3 + 1] = tmpCol.g;
      baseColors[i * 3 + 2] = tmpCol.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const detailTex = createTerrainDetailTexture(scenario);
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: detailTex,
      roughness: scenario === 'solis_mesa' ? 0.94 : 0.88,
      metalness: 0.0,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'TerrainHeightfield';
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    this.root.add(mesh);

    this.terrainMesh = mesh;
    this.terrainBaseColors = baseColors;
    this.terrainHeights = heights;
    this.lastSnowTint = -1;
    this.disposables.push(geo, detailTex, mat);
  }

  private createWaterPlane(options: {
    y: number;
    shallowColor: number;
    deepColor: number;
    shallowRadius: number;
    shallowCenter: THREE.Vector2;
    waveScale: number;
  }): THREE.Mesh {
    const geo = new THREE.PlaneGeometry(5200, 5200, 96, 96);
    geo.rotateX(-Math.PI / 2);

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uWaveScale: { value: options.waveScale },
        uShallowColor: { value: new THREE.Color(options.shallowColor) },
        uDeepColor: { value: new THREE.Color(options.deepColor) },
        uSkyReflectColor: { value: new THREE.Color(0x9ec4e6) },
        uSunColor: { value: new THREE.Color(0xfff4de) },
        uSunDir: { value: new THREE.Vector3(0.45, 0.65, 0.5) },
        uNightFactor: { value: 0.0 },
        uShallowRadius: { value: options.shallowRadius },
        uShallowCenter: { value: options.shallowCenter },
        uWindFactor: { value: 0.35 },
      },
      vertexShader: WATER_VERTEX_SHADER,
      fragmentShader: WATER_FRAGMENT_SHADER,
      transparent: true,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'ScenarioWaterSurface';
    mesh.position.y = options.y;
    this.root.add(mesh);

    this.waterMaterial = mat;
    this.disposables.push(geo, mat);
    return mesh;
  }

  private buildConiferForest(
    scenario: ScenarioId,
    count: number,
    foliageHex: number,
    snowDusted: boolean,
  ): void {
    const rng = new DeterministicRng(scenario === 'valcumbres' ? 11401 : 44903);
    const placements: Array<{ x: number; y: number; z: number; s: number; rot: number }> = [];

    for (let attempt = 0; attempt < count * 5 && placements.length < count; attempt++) {
      const x = rng.range(-1250, 1250);
      const z = rng.range(-1150, 1150);
      // Keep well clear of flat airfield & approach corridors
      if (Math.abs(x) < PLATEAU_HALF_X + 32 && Math.abs(z) < PLATEAU_HALF_Z + 32) continue;
      if (Math.abs(z) < 110 && Math.abs(x) < 720) continue;

      const y = this.sampleHeight(x, z, scenario);
      if (y < 2.0 || y > (scenario === 'valcumbres' ? 92 : 68)) continue;

      placements.push({
        x,
        y: y - 0.5,
        z,
        s: rng.range(0.72, 1.58),
        rot: rng.range(0, Math.PI * 2),
      });
    }

    if (placements.length === 0) return;

    const trunkGeo = new THREE.CylinderGeometry(0.42, 0.68, 4.4, 5);
    trunkGeo.translate(0, 2.2, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4c3a2b, roughness: 0.95 });

    const lowerConeGeo = new THREE.ConeGeometry(4.2, 10.5, 6);
    lowerConeGeo.translate(0, 8.2, 0);
    const upperConeGeo = new THREE.ConeGeometry(2.9, 8.2, 6);
    upperConeGeo.translate(0, 13.8, 0);

    const foliageMat = new THREE.MeshStandardMaterial({
      color: foliageHex,
      roughness: 0.88,
      metalness: 0.0,
    });
    const capMat = new THREE.MeshStandardMaterial({
      color: snowDusted ? 0xcfdce8 : foliageHex,
      roughness: snowDusted ? 0.7 : 0.86,
    });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, placements.length);
    const lowers = new THREE.InstancedMesh(lowerConeGeo, foliageMat, placements.length);
    const uppers = new THREE.InstancedMesh(upperConeGeo, capMat, placements.length);
    lowers.castShadow = true;
    lowers.receiveShadow = true;
    uppers.castShadow = true;

    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    for (let i = 0; i < placements.length; i++) {
      const p = placements[i]!;
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.set(p.s, p.s * rng.range(0.9, 1.2), p.s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      lowers.setMatrixAt(i, dummy.matrix);
      uppers.setMatrixAt(i, dummy.matrix);

      tint.setHex(foliageHex).offsetHSL(0, rng.range(-0.04, 0.04), rng.range(-0.05, 0.05));
      lowers.setColorAt(i, tint);
    }
    trunks.instanceMatrix.needsUpdate = true;
    lowers.instanceMatrix.needsUpdate = true;
    uppers.instanceMatrix.needsUpdate = true;
    if (lowers.instanceColor) lowers.instanceColor.needsUpdate = true;

    this.root.add(trunks, lowers, uppers);
    this.disposables.push(trunkGeo, trunkMat, lowerConeGeo, upperConeGeo, foliageMat, capMat);
  }

  private buildValcumbresDetails(): void {
    this.buildConiferForest('valcumbres', 880, 0x26412b, false);

    // Winding reflective alpine river gleaming along the valley floor
    const riverPoints: THREE.Vector3[] = [];
    for (let x = -1500; x <= 1500; x += 120) {
      const z = -395 + Math.sin(x * 0.0038) * 58;
      riverPoints.push(new THREE.Vector3(x, -3.2, z));
    }
    const curve = new THREE.CatmullRomCurve3(riverPoints);
    const tubeGeo = new THREE.TubeGeometry(curve, 64, 18, 6, false);
    tubeGeo.scale(1, 0.04, 1);
    const riverMat = new THREE.MeshStandardMaterial({
      color: 0x3b6f8c,
      roughness: 0.14,
      metalness: 0.18,
    });
    const riverMesh = new THREE.Mesh(tubeGeo, riverMat);
    riverMesh.name = 'AlpineValleyRiver';
    this.root.add(riverMesh);
    this.disposables.push(tubeGeo, riverMat);
  }

  private buildIslaBrisaDetails(): void {
    // 360-degree animated turquoise-to-sapphire Mediterranean sea
    this.createWaterPlane({
      y: -6.2,
      shallowColor: 0x2ea6a8,
      deepColor: 0x0c3d6b,
      shallowRadius: 560,
      shallowCenter: new THREE.Vector2(0, 0),
      waveScale: 1.0,
    });

    // Mediterranean olive groves & cypress trees on limestone hills
    const rng = new DeterministicRng(29311);
    const oliveSpots: Array<{ x: number; y: number; z: number; s: number }> = [];
    const cypressSpots: Array<{ x: number; y: number; z: number; s: number }> = [];

    for (let i = 0; i < 1600 && oliveSpots.length < 320; i++) {
      const x = rng.range(-680, 680);
      const z = rng.range(-620, 620);
      if (Math.abs(x) < PLATEAU_HALF_X + 26 && Math.abs(z) < PLATEAU_HALF_Z + 26) continue;
      if (Math.abs(z) < 95 && Math.abs(x) < 520) continue;
      const y = this.sampleHeight(x, z, 'isla_brisa');
      if (y < 2.2 || y > 48) continue;
      if (rng.next() < 0.72) {
        oliveSpots.push({ x, y, z, s: rng.range(0.8, 1.55) });
      } else {
        cypressSpots.push({ x, y, z, s: rng.range(0.9, 1.5) });
      }
    }

    const dummy = new THREE.Object3D();
    if (oliveSpots.length > 0) {
      const canopyGeo = new THREE.DodecahedronGeometry(4.4, 1);
      canopyGeo.scale(1.25, 0.72, 1.25);
      canopyGeo.translate(0, 5.2, 0);
      const canopyMat = new THREE.MeshStandardMaterial({ color: 0x5c7344, roughness: 0.88 });
      const olives = new THREE.InstancedMesh(canopyGeo, canopyMat, oliveSpots.length);
      olives.castShadow = true;
      for (let i = 0; i < oliveSpots.length; i++) {
        const p = oliveSpots[i]!;
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(0, rng.range(0, Math.PI * 2), 0);
        dummy.scale.setScalar(p.s);
        dummy.updateMatrix();
        olives.setMatrixAt(i, dummy.matrix);
      }
      olives.instanceMatrix.needsUpdate = true;
      this.root.add(olives);
      this.disposables.push(canopyGeo, canopyMat);
    }

    if (cypressSpots.length > 0) {
      const cypGeo = new THREE.ConeGeometry(1.7, 13.5, 6);
      cypGeo.translate(0, 6.75, 0);
      const cypMat = new THREE.MeshStandardMaterial({ color: 0x2e4c32, roughness: 0.9 });
      const cypresses = new THREE.InstancedMesh(cypGeo, cypMat, cypressSpots.length);
      cypresses.castShadow = true;
      for (let i = 0; i < cypressSpots.length; i++) {
        const p = cypressSpots[i]!;
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(p.s);
        dummy.updateMatrix();
        cypresses.setMatrixAt(i, dummy.matrix);
      }
      cypresses.instanceMatrix.needsUpdate = true;
      this.root.add(cypresses);
      this.disposables.push(cypGeo, cypMat);
    }

    // Coastal lighthouse landmark on rocky western promontory
    const lhX = -345;
    const lhZ = -265;
    const lhY = this.sampleHeight(lhX, lhZ, 'isla_brisa');
    const lhGroup = new THREE.Group();
    lhGroup.name = 'CoastalLighthouse';
    lhGroup.position.set(lhX, lhY - 0.5, lhZ);

    const towerWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf0ede6, roughness: 0.65 });
    const towerRedMat = new THREE.MeshStandardMaterial({ color: 0xc23b2b, roughness: 0.6 });
    const lanternMat = new THREE.MeshStandardMaterial({
      color: 0xffe49e,
      emissive: 0xffc14a,
      emissiveIntensity: 2.2,
      roughness: 0.2,
    });

    const baseGeo = new THREE.CylinderGeometry(3.4, 4.6, 12, 12);
    const baseMesh = new THREE.Mesh(baseGeo, towerWhiteMat);
    baseMesh.position.y = 6;
    baseMesh.castShadow = true;

    const bandGeo = new THREE.CylinderGeometry(2.8, 3.4, 8, 12);
    const bandMesh = new THREE.Mesh(bandGeo, towerRedMat);
    bandMesh.position.y = 16;
    bandMesh.castShadow = true;

    const topGeo = new THREE.CylinderGeometry(2.5, 2.8, 6, 12);
    const topMesh = new THREE.Mesh(topGeo, towerWhiteMat);
    topMesh.position.y = 23;

    const lampGeo = new THREE.CylinderGeometry(1.9, 1.9, 3.2, 10);
    const lampMesh = new THREE.Mesh(lampGeo, lanternMat);
    lampMesh.position.y = 27.6;

    const roofGeo = new THREE.ConeGeometry(2.6, 3.0, 10);
    const roofMesh = new THREE.Mesh(roofGeo, towerRedMat);
    roofMesh.position.y = 30.7;

    // Rotating translucent lighthouse light beams
    const beamRig = new THREE.Group();
    beamRig.position.y = 27.6;
    const beamGeo = new THREE.ConeGeometry(9.5, 95, 12, 1, true);
    beamGeo.translate(0, -47.5, 0);
    beamGeo.rotateX(Math.PI / 2);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xffe29a,
      transparent: true,
      opacity: 0.2,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beam1 = new THREE.Mesh(beamGeo, beamMat);
    const beam2 = new THREE.Mesh(beamGeo, beamMat);
    beam2.rotation.y = Math.PI;
    beamRig.add(beam1, beam2);
    this.lighthouseBeam = beamRig;

    lhGroup.add(baseMesh, bandMesh, topMesh, lampMesh, roofMesh, beamRig);
    this.root.add(lhGroup);
    this.disposables.push(
      baseGeo,
      bandGeo,
      topGeo,
      lampGeo,
      roofGeo,
      beamGeo,
      towerWhiteMat,
      towerRedMat,
      lanternMat,
      beamMat,
    );
  }

  private buildSolisMesaDetails(): void {
    const rng = new DeterministicRng(51203);
    const dummy = new THREE.Object3D();

    // Scattered desert scrub bushes
    const scrubGeo = new THREE.DodecahedronGeometry(2.2, 0);
    scrubGeo.scale(1.3, 0.65, 1.3);
    scrubGeo.translate(0, 1.1, 0);
    const scrubMat = new THREE.MeshStandardMaterial({ color: 0x6f7349, roughness: 0.94 });

    const scrubSpots: Array<{ x: number; y: number; z: number; s: number }> = [];
    for (let i = 0; i < 1200 && scrubSpots.length < 420; i++) {
      const x = rng.range(-1050, 1050);
      const z = rng.range(-950, 950);
      if (Math.abs(x) < PLATEAU_HALF_X + 24 && Math.abs(z) < PLATEAU_HALF_Z + 24) continue;
      const y = this.sampleHeight(x, z, 'solis_mesa');
      if (y > 26) continue;
      scrubSpots.push({ x, y, z, s: rng.range(0.65, 1.65) });
    }

    if (scrubSpots.length > 0) {
      const scrubs = new THREE.InstancedMesh(scrubGeo, scrubMat, scrubSpots.length);
      for (let i = 0; i < scrubSpots.length; i++) {
        const p = scrubSpots[i]!;
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(0, rng.range(0, Math.PI * 2), 0);
        dummy.scale.setScalar(p.s);
        dummy.updateMatrix();
        scrubs.setMatrixAt(i, dummy.matrix);
      }
      scrubs.instanceMatrix.needsUpdate = true;
      this.root.add(scrubs);
    }

    // Distant iconic flat-topped sandstone mesa buttes framing the horizon
    const mesaGeo = new THREE.CylinderGeometry(42, 74, 58, 9);
    mesaGeo.translate(0, 29, 0);
    const mesaMat = new THREE.MeshStandardMaterial({ color: 0x9c5738, roughness: 0.92 });
    const mesaCoords: Array<[number, number, number, number]> = [
      [-920, -680, 1.9, 1.4],
      [-480, -860, 1.5, 1.1],
      [620, -790, 2.2, 1.5],
      [1040, -540, 1.6, 1.2],
      [-860, 690, 2.0, 1.3],
      [340, 860, 1.8, 1.4],
      [960, 640, 1.5, 1.1],
    ];
    const mesas = new THREE.InstancedMesh(mesaGeo, mesaMat, mesaCoords.length);
    mesas.castShadow = true;
    mesas.receiveShadow = true;
    for (let i = 0; i < mesaCoords.length; i++) {
      const [mx, mz, sx, sy] = mesaCoords[i]!;
      const my = this.sampleHeight(mx, mz, 'solis_mesa');
      dummy.position.set(mx, my - 4, mz);
      dummy.rotation.set(0, i * 0.9, 0);
      dummy.scale.set(sx, sy, sx * 0.82);
      dummy.updateMatrix();
      mesas.setMatrixAt(i, dummy.matrix);
    }
    mesas.instanceMatrix.needsUpdate = true;
    this.root.add(mesas);
    this.disposables.push(scrubGeo, scrubMat, mesaGeo, mesaMat);
  }

  private buildFjordvikDetails(): void {
    // Icy steel-blue fjord inlet water
    this.createWaterPlane({
      y: -6.8,
      shallowColor: 0x355b72,
      deepColor: 0x12263a,
      shallowRadius: 520,
      shallowCenter: new THREE.Vector2(0, 60),
      waveScale: 0.72,
    });

    this.buildConiferForest('fjordvik', 760, 0x243b34, true);

    // Floating angular sea-ice floes inside the northern fjord inlet
    const rng = new DeterministicRng(66201);
    const floeGeo = new THREE.CylinderGeometry(8, 10, 1.2, 6);
    const floeMat = new THREE.MeshStandardMaterial({
      color: 0xdce8f4,
      roughness: 0.45,
      metalness: 0.05,
    });
    const floeCount = 46;
    const floes = new THREE.InstancedMesh(floeGeo, floeMat, floeCount);
    const dummy = new THREE.Object3D();
    let placed = 0;
    for (let i = 0; i < 400 && placed < floeCount; i++) {
      const fx = rng.range(-1000, 1050);
      const fz = rng.range(-1050, -340);
      if (this.sampleHeight(fx, fz, 'fjordvik') > -8.5) continue;
      dummy.position.set(fx, -6.5, fz);
      dummy.rotation.set(0, rng.range(0, Math.PI * 2), 0);
      const sc = rng.range(0.6, 2.4);
      dummy.scale.set(sc, 1, sc * rng.range(0.65, 1.35));
      dummy.updateMatrix();
      floes.setMatrixAt(placed++, dummy.matrix);
    }
    floes.count = placed;
    floes.instanceMatrix.needsUpdate = true;
    this.root.add(floes);
    this.disposables.push(floeGeo, floeMat);
  }

  private buildPuertoMetropoliDetails(): void {
    // Harbor bay water along south/east side
    this.createWaterPlane({
      y: -5.2,
      shallowColor: 0x26566e,
      deepColor: 0x102940,
      shallowRadius: 480,
      shallowCenter: new THREE.Vector2(-80, -40),
      waveScale: 0.65,
    });

    // Illuminated metropolitan skyscraper skyline across the bay & landside grid
    const rng = new DeterministicRng(90421);
    const { map, emissiveMap } = createCityWindowTextures();
    const cityMat = new THREE.MeshStandardMaterial({
      map,
      emissiveMap,
      emissive: new THREE.Color(0xffdfa8),
      emissiveIntensity: 0.15,
      roughness: 0.42,
      metalness: 0.25,
    });
    this.cityMaterial = cityMat;

    const buildingGeo = new THREE.BoxGeometry(1, 1, 1);
    buildingGeo.translate(0, 0.5, 0);

    const towers: Array<{ x: number; y: number; z: number; w: number; h: number; d: number }> = [];

    // 1. Dramatic downtown skyline across the bay (z = 830..1260)
    for (let i = 0; i < 155; i++) {
      const x = rng.range(-980, 960);
      const z = rng.range(835, 1280);
      const distCenter = Math.abs(x) / 680;
      const maxH = Math.max(32, (1.0 - distCenter * 0.72) * 195);
      const h = rng.range(24, maxH);
      const w = rng.range(18, 42);
      const d = rng.range(18, 42);
      towers.push({ x, y: 2.5, z, w, h, d });
    }

    // 2. Mid-rise coastal urban blocks north/west of the airport (clear of approach paths)
    for (let i = 0; i < 140; i++) {
      const x = rng.range(-1050, 720);
      const z = rng.range(-960, -310);
      const y = this.sampleHeight(x, z, 'puerto_metropoli');
      if (y < 0) continue;
      const h = rng.range(14, 58);
      const w = rng.range(18, 38);
      const d = rng.range(16, 36);
      towers.push({ x, y: y - 1, z, w, h, d });
    }

    const skyline = new THREE.InstancedMesh(buildingGeo, cityMat, towers.length);
    skyline.name = 'MetropolisSkyline';
    skyline.castShadow = true;
    skyline.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    const tallRoofs: THREE.Vector3[] = [];

    for (let i = 0; i < towers.length; i++) {
      const t = towers[i]!;
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(t.w, t.h, t.d);
      dummy.updateMatrix();
      skyline.setMatrixAt(i, dummy.matrix);

      const shade = rng.range(0.76, 1.12);
      tint.setRGB(shade * 0.94, shade * 0.97, shade * 1.04);
      skyline.setColorAt(i, tint);

      if (t.h > 95) {
        tallRoofs.push(new THREE.Vector3(t.x, t.y + t.h + 1.4, t.z));
      }
    }
    skyline.instanceMatrix.needsUpdate = true;
    if (skyline.instanceColor) skyline.instanceColor.needsUpdate = true;
    this.root.add(skyline);

    // Aviation red rooftop obstruction beacons on tallest downtown towers
    if (tallRoofs.length > 0) {
      const beaconGeo = new THREE.SphereGeometry(1.45, 6, 6);
      const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff3b2f });
      this.cityBeaconMaterial = beaconMat;
      const beacons = new THREE.InstancedMesh(beaconGeo, beaconMat, tallRoofs.length);
      for (let i = 0; i < tallRoofs.length; i++) {
        const p = tallRoofs[i]!;
        dummy.position.copy(p);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        beacons.setMatrixAt(i, dummy.matrix);
      }
      beacons.instanceMatrix.needsUpdate = true;
      this.root.add(beacons);
      this.disposables.push(beaconGeo, beaconMat);
    }

    // Coastal highway embankment + elevated commuter rail viaduct parallel to landside (z ≈ -255)
    const highwayGeo = new THREE.BoxGeometry(1950, 2.2, 22);
    const highwayMat = new THREE.MeshStandardMaterial({ color: 0x35393f, roughness: 0.85 });
    const highway = new THREE.Mesh(highwayGeo, highwayMat);
    highway.position.set(-40, 0.9, -252);
    highway.receiveShadow = true;

    const viaductDeckGeo = new THREE.BoxGeometry(1950, 1.8, 9.5);
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x8f9499, roughness: 0.78 });
    const viaductDeck = new THREE.Mesh(viaductDeckGeo, concreteMat);
    viaductDeck.position.set(-40, 10.5, -276);
    viaductDeck.castShadow = true;

    const pillarGeo = new THREE.BoxGeometry(2.6, 10.5, 4.2);
    const pillarCount = 46;
    const pillars = new THREE.InstancedMesh(pillarGeo, concreteMat, pillarCount);
    for (let i = 0; i < pillarCount; i++) {
      dummy.position.set(-960 + i * 42, 5.2, -276);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      pillars.setMatrixAt(i, dummy.matrix);
    }
    pillars.instanceMatrix.needsUpdate = true;

    // Animated highway traffic headlight/taillight streaks
    const carGeo = new THREE.BoxGeometry(4.2, 1.3, 2.0);
    const carMat = new THREE.MeshStandardMaterial({
      color: 0xd8dee6,
      emissive: 0xffd28a,
      emissiveIntensity: 0.6,
      roughness: 0.35,
    });
    const carCount = 34;
    const carsMesh = new THREE.InstancedMesh(carGeo, carMat, carCount);
    this.highwayCars = [];
    for (let i = 0; i < carCount; i++) {
      const dir: 1 | -1 = i % 2 === 0 ? 1 : -1;
      this.highwayCars.push({
        laneX: rng.range(-920, 880),
        z: dir === 1 ? -247 : -257,
        speed: rng.range(24, 38),
        dir,
      });
    }
    this.highwayCarsMesh = carsMesh;

    this.root.add(highway, viaductDeck, pillars, carsMesh);
    this.disposables.push(
      map,
      emissiveMap,
      cityMat,
      buildingGeo,
      highwayGeo,
      highwayMat,
      viaductDeckGeo,
      concreteMat,
      pillarGeo,
      carGeo,
      carMat,
    );
  }

  private buildPerimeterFence(): void {
    const halfX = 256;
    const halfZ = 216;
    const postSpacing = 16;

    const postCoords: Array<{ x: number; z: number }> = [];
    for (let x = -halfX; x <= halfX; x += postSpacing) {
      postCoords.push({ x, z: -halfZ }, { x, z: halfZ });
    }
    for (let z = -halfZ + postSpacing; z < halfZ; z += postSpacing) {
      postCoords.push({ x: -halfX, z }, { x: halfX, z });
    }

    const postGeo = new THREE.CylinderGeometry(0.12, 0.14, 2.8, 5);
    postGeo.translate(0, 1.4, 0);
    const fenceMat = new THREE.MeshStandardMaterial({
      color: 0x6f7782,
      roughness: 0.6,
      metalness: 0.55,
    });

    const posts = new THREE.InstancedMesh(postGeo, fenceMat, postCoords.length);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < postCoords.length; i++) {
      const p = postCoords[i]!;
      dummy.position.set(p.x, PLATEAU_Y, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      posts.setMatrixAt(i, dummy.matrix);
    }
    posts.instanceMatrix.needsUpdate = true;

    // Continuous perimeter steel security rail frames
    const railXGeo = new THREE.BoxGeometry(halfX * 2, 0.14, 0.14);
    const railZGeo = new THREE.BoxGeometry(0.14, 0.14, halfZ * 2);

    const northRail = new THREE.Mesh(railXGeo, fenceMat);
    northRail.position.set(0, 2.55, -halfZ);
    const southRail = new THREE.Mesh(railXGeo, fenceMat);
    southRail.position.set(0, 2.55, halfZ);
    const westRail = new THREE.Mesh(railZGeo, fenceMat);
    westRail.position.set(-halfX, 2.55, 0);
    const eastRail = new THREE.Mesh(railZGeo, fenceMat);
    eastRail.position.set(halfX, 2.55, 0);

    this.root.add(posts, northRail, southRail, westRail, eastRail);
    this.disposables.push(postGeo, railXGeo, railZGeo, fenceMat);
  }

  private buildWindsock(): void {
    const group = new THREE.Group();
    group.name = 'AirfieldWindsock';
    // Positioned cleanly beside the main runway apron edge for high visibility
    group.position.set(-42, 0, 68);

    const mastGeo = new THREE.CylinderGeometry(0.14, 0.22, 8.6, 8);
    mastGeo.translate(0, 4.3, 0);
    const mastMat = new THREE.MeshStandardMaterial({ color: 0xe6e8ec, roughness: 0.55, metalness: 0.35 });
    const mast = new THREE.Mesh(mastGeo, mastMat);
    mast.castShadow = true;
    group.add(mast);

    // Concrete segmented circle marker pad around base of windsock
    const padGeo = new THREE.RingGeometry(2.2, 3.0, 20);
    padGeo.rotateX(-Math.PI / 2);
    const padMat = new THREE.MeshStandardMaterial({ color: 0xebeae4, roughness: 0.82 });
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.y = 0.04;
    group.add(pad);

    const swivel = new THREE.Group();
    swivel.position.y = 8.45;
    group.add(swivel);

    const orangeMat = new THREE.MeshStandardMaterial({
      color: 0xf25c19,
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    const whiteMat = new THREE.MeshStandardMaterial({
      color: 0xf4f5f7,
      roughness: 0.72,
      side: THREE.DoubleSide,
    });

    // 5-band articulated orange/white windsock cone
    const segments: THREE.Mesh[] = [];
    const segLen = 0.85;
    for (let i = 0; i < 5; i++) {
      const rNear = THREE.MathUtils.lerp(0.68, 0.24, i / 5);
      const rFar = THREE.MathUtils.lerp(0.68, 0.24, (i + 1) / 5);
      const segGeo = new THREE.CylinderGeometry(rFar, rNear, segLen, 10, 1, true);
      // Orient open mouth at local origin pointing along +Z
      segGeo.rotateX(Math.PI / 2);
      segGeo.translate(0, 0, segLen * 0.5);
      const segMesh = new THREE.Mesh(segGeo, i % 2 === 0 ? orangeMat : whiteMat);
      segMesh.castShadow = true;
      if (i === 0) {
        swivel.add(segMesh);
      } else {
        segMesh.position.z = segLen;
        segments[i - 1]!.add(segMesh);
      }
      segments.push(segMesh);
      this.disposables.push(segGeo);
    }

    this.root.add(group);
    this.windsock = { root: group, swivel, segments };
    this.disposables.push(mastGeo, mastMat, padGeo, padMat, orangeMat, whiteMat);
  }

  public update(timeSec: number, nightFactor: number, weather: WeatherState): void {
    // 1. Animate ocean / fjord water shader
    if (this.waterMaterial) {
      const u = this.waterMaterial.uniforms;
      if (u.uTime) u.uTime.value = timeSec;
      if (u.uNightFactor) u.uNightFactor.value = nightFactor;
      if (u.uWindFactor) u.uWindFactor.value = THREE.MathUtils.clamp(weather.windSpeedKt / 30, 0.1, 1.5);
      if (u.uSkyReflectColor) {
        const daySky = new THREE.Color(weather.type === 'storm' ? 0x455365 : 0x9ec6e8);
        const nightSky = new THREE.Color(0x101c2e);
        (u.uSkyReflectColor.value as THREE.Color).copy(daySky).lerp(nightSky, nightFactor);
      }
    }

    // 2. Animate windsock heading, inflation droop, and gust flutter
    if (this.windsock) {
      // Wind blows FROM windDirDeg -> windsock points downwind (+180 deg)
      const downwindRad = THREE.MathUtils.degToRad((weather.windDirDeg + 180) % 360);
      const flutterYaw = Math.sin(timeSec * (4.2 + weather.windSpeedKt * 0.22)) * 0.09;
      this.windsock.swivel.rotation.y = downwindRad + flutterYaw;

      const effectiveWind = weather.windSpeedKt + weather.gustKt * 0.35;
      const inflation = THREE.MathUtils.clamp(effectiveWind / 18, 0.08, 1.0);
      // Droop downward when calm (~65°), extend horizontal when >= 15 kt
      const totalDroop = THREE.MathUtils.lerp(1.12, 0.06, inflation);

      for (let i = 0; i < this.windsock.segments.length; i++) {
        const seg = this.windsock.segments[i]!;
        const wave = Math.sin(timeSec * (7.5 + inflation * 6.0) - i * 0.95) * (0.04 + inflation * 0.06);
        seg.rotation.x = totalDroop * (i === 0 ? 0.35 : 0.18) + wave;
        seg.rotation.y = Math.cos(timeSec * 5.8 - i * 0.7) * 0.05 * inflation;
      }
    }

    // 3. Rotate coastal lighthouse beam (Isla Brisa)
    if (this.lighthouseBeam) {
      this.lighthouseBeam.rotation.y = timeSec * 0.85;
      this.lighthouseBeam.visible = nightFactor > 0.15 || weather.type === 'fog' || weather.type === 'storm';
    }

    // 4. Ramp city skyline window emissive glow & rooftop beacons at dusk/night (Puerto Metrópoli)
    if (this.cityMaterial) {
      this.cityMaterial.emissiveIntensity = THREE.MathUtils.lerp(0.08, 1.45, nightFactor);
    }
    if (this.cityBeaconMaterial) {
      const pulse = Math.sin(timeSec * 3.1) > -0.15 ? 1.0 : 0.2;
      this.cityBeaconMaterial.color.setRGB(1.0 * pulse, 0.18 * pulse, 0.12 * pulse);
    }

    // 5. Animate coastal highway traffic pips
    if (this.highwayCarsMesh && this.highwayCars.length > 0) {
      for (let i = 0; i < this.highwayCars.length; i++) {
        const car = this.highwayCars[i]!;
        car.laneX += car.dir * car.speed * 0.016;
        if (car.laneX > 920) car.laneX = -960;
        if (car.laneX < -960) car.laneX = 920;
        this.carDummy.position.set(car.laneX, 2.65, car.z);
        this.carDummy.rotation.set(0, car.dir === 1 ? 0 : Math.PI, 0);
        this.carDummy.scale.setScalar(1);
        this.carDummy.updateMatrix();
        this.highwayCarsMesh.setMatrixAt(i, this.carDummy.matrix);
      }
      this.highwayCarsMesh.instanceMatrix.needsUpdate = true;
    }

    // 6. Dynamic snow blanket tinting on terrain slopes when snowAccumulation changes noticeably
    const snowAmt = THREE.MathUtils.clamp(weather.snowAccumulation, 0, 1);
    if (
      this.terrainMesh &&
      this.terrainBaseColors &&
      this.terrainHeights &&
      Math.abs(snowAmt - this.lastSnowTint) >= 0.03
    ) {
      const colAttr = this.terrainMesh.geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
      if (colAttr) {
        const arr = colAttr.array as Float32Array;
        const base = this.terrainBaseColors;
        const heights = this.terrainHeights;
        const snowR = 0.91;
        const snowG = 0.94;
        const snowB = 0.97;
        for (let i = 0; i < heights.length; i++) {
          const h = heights[i]!;
          // Underwater terrain stays unaffected; higher hills accumulate faster
          const elevBoost = h < -1.5 ? 0 : THREE.MathUtils.clamp(0.55 + h / 95, 0.55, 1.0);
          const blend = THREE.MathUtils.clamp(snowAmt * elevBoost * 0.88, 0, 0.92);
          const idx = i * 3;
          arr[idx] = base[idx]! + (snowR - base[idx]!) * blend;
          arr[idx + 1] = base[idx + 1]! + (snowG - base[idx + 1]!) * blend;
          arr[idx + 2] = base[idx + 2]! + (snowB - base[idx + 2]!) * blend;
        }
        colAttr.needsUpdate = true;
        this.lastSnowTint = snowAmt;
      }
    }
  }

  private clearCurrent(): void {
    while (this.root.children.length > 0) {
      const child = this.root.children[0]!;
      this.root.remove(child);
    }
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
    this.terrainMesh = null;
    this.terrainBaseColors = null;
    this.terrainHeights = null;
    this.waterMaterial = null;
    this.cityMaterial = null;
    this.cityBeaconMaterial = null;
    this.lighthouseBeam = null;
    this.windsock = null;
    this.highwayCarsMesh = null;
    this.highwayCars = [];
  }

  public dispose(): void {
    this.clearCurrent();
    this.scene.remove(this.root);
  }
}
