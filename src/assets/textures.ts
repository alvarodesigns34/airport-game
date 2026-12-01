import * as THREE from 'three';

export type BiomeType = 'mountain' | 'island' | 'desert' | 'nordic' | 'megacity';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

// ---------------------------------------------------------------------------
// Deterministic Noise & PRNG utilities (pure, zero external dependencies)
// ---------------------------------------------------------------------------

function hash2D(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise2D(x: number, y: number, periodX: number, periodY: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smoothstep(x - ix);
  const fy = smoothstep(y - iy);

  const x0 = ((ix % periodX) + periodX) % periodX;
  const x1 = (x0 + 1) % periodX;
  const y0 = ((iy % periodY) + periodY) % periodY;
  const y1 = (y0 + 1) % periodY;

  const v00 = hash2D(x0, y0, seed);
  const v10 = hash2D(x1, y0, seed);
  const v01 = hash2D(x0, y1, seed);
  const v11 = hash2D(x1, y1, seed);

  const nx0 = v00 + (v10 - v00) * fx;
  const nx1 = v01 + (v11 - v01) * fx;
  return nx0 + (nx1 - nx0) * fy;
}

function fbmTileable(
  u: number,
  v: number,
  baseFreqX: number,
  baseFreqY: number,
  octaves: number,
  seed: number,
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let fx = baseFreqX;
  let fy = baseFreqY;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise2D(u * fx, v * fy, fx, fy, seed + o * 97) * amp;
    norm += amp;
    amp *= 0.5;
    fx *= 2;
    fy *= 2;
  }
  return sum / norm;
}

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// ---------------------------------------------------------------------------
// Canvas & Texture Creation Helpers
// ---------------------------------------------------------------------------

function createCanvas2D(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to acquire 2D canvas context for procedural texture generation');
  }
  return { canvas, ctx };
}

function makeCanvasTexture(
  canvas: HTMLCanvasElement,
  options: {
    srgb?: boolean;
    repeatX?: number;
    repeatY?: number;
    clamp?: boolean;
    anisotropy?: number;
  } = {},
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = options.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = options.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = options.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  if (options.repeatX !== undefined || options.repeatY !== undefined) {
    tex.repeat.set(options.repeatX ?? 1, options.repeatY ?? 1);
  }
  tex.anisotropy = options.anisotropy ?? 8;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// Caches
// ---------------------------------------------------------------------------

let cachedRunwayTextures: PbrTextureSet | null = null;
let cachedRunwayMaterial: THREE.MeshStandardMaterial | null = null;
let cachedApronMaterial: THREE.MeshStandardMaterial | null = null;
let cachedTaxiwayMaterial: THREE.MeshStandardMaterial | null = null;
let cachedRoadMaterial: THREE.MeshStandardMaterial | null = null;
let cachedTerminalFacadeTex: THREE.CanvasTexture | null = null;
let cachedTerminalEmissiveTex: THREE.CanvasTexture | null = null;
let cachedTowerGlassTex: THREE.CanvasTexture | null = null;
let cachedGlowSpriteTex: THREE.CanvasTexture | null = null;
const cachedSignTextures = new Map<string, THREE.CanvasTexture>();
const cachedTerrainTextures = new Map<BiomeType, THREE.CanvasTexture>();
const cachedTerrainPbr = new Map<BiomeType, PbrTextureSet>();

// ---------------------------------------------------------------------------
// 1. Runway Asphalt PBR Generator (High-Res 1024 x 2048)
// ---------------------------------------------------------------------------

function buildRunwayPbrTextures(): PbrTextureSet {
  if (cachedRunwayTextures) return cachedRunwayTextures;

  const W = 512;
  const H = 1024;

  const albedo = createCanvas2D(W, H);
  const rough = createCanvas2D(W, H);
  const bump = createCanvas2D(W, H);

  const aImg = albedo.ctx.createImageData(W, H);
  const rImg = rough.ctx.createImageData(W, H);
  const bImg = bump.ctx.createImageData(W, H);
  const aData = aImg.data;
  const rData = rImg.data;
  const bData = bImg.data;

  // Base weathered aggregate asphalt (#2B2E33 - #363A40) with subtle paving lanes & puddle basins
  for (let y = 0; y < H; y++) {
    const v = y / H;
    // Slight wear darkening along central wheel tracks
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const idx = (y * W + x) * 4;

      const macro = fbmTileable(u, v, 6, 12, 4, 11);
      const puddle = fbmTileable(u, v, 5, 10, 3, 29);
      const grain = hash2D(x, y, 47);
      const medGrain = valueNoise2D(u * 96, v * 192, 96, 192, 71);

      // Longitudinal paving lanes (6 lanes across runway width)
      const lanePhase = (u * 6) % 1;
      const laneEdge = Math.min(lanePhase, 1 - lanePhase);
      const seamMask = laneEdge < 0.012 ? 1 - laneEdge / 0.012 : 0;

      // Subtle centerline wear brightening/polishing
      const distCenter = Math.abs(u - 0.5);
      const trackWear = Math.exp(-Math.pow((distCenter - 0.09) / 0.055, 2)) * 0.65;

      // Shoulder darkening near edges
      const shoulderMask = distCenter > 0.44 ? clamp01((distCenter - 0.44) / 0.05) : 0;

      const baseLum =
        44 +
        macro * 13 +
        (medGrain - 0.5) * 9 +
        (grain - 0.5) * 14 -
        seamMask * 14 -
        shoulderMask * 8 -
        trackWear * 5;

      const r = Math.max(18, Math.min(95, Math.round(baseLum * 0.96)));
      const g = Math.max(20, Math.min(98, Math.round(baseLum * 1.0)));
      const b = Math.max(23, Math.min(106, Math.round(baseLum * 1.08)));

      aData[idx] = r;
      aData[idx + 1] = g;
      aData[idx + 2] = b;
      aData[idx + 3] = 255;

      // Roughness encodes base aggregate (~0.78 -> 199) + puddle depression variation
      // Lower roughness values in puddle depressions create realistic glossy streaks when wet
      const puddleFactor = puddle < 0.44 ? (0.44 - puddle) / 0.44 : 0;
      const roughVal = Math.round(
        clamp01(0.79 - puddleFactor * 0.34 - trackWear * 0.08 + (grain - 0.5) * 0.09 - seamMask * 0.14) *
          255,
      );
      rData[idx] = roughVal;
      rData[idx + 1] = roughVal;
      rData[idx + 2] = roughVal;
      rData[idx + 3] = 255;

      // Bump map: aggregate grain + recessed seams
      const bumpVal = Math.round(
        clamp01(0.52 + (grain - 0.5) * 0.34 + (medGrain - 0.5) * 0.22 - seamMask * 0.38) * 255,
      );
      bData[idx] = bumpVal;
      bData[idx + 1] = bumpVal;
      bData[idx + 2] = bumpVal;
      bData[idx + 3] = 255;
    }
  }

  albedo.ctx.putImageData(aImg, 0, 0);
  rough.ctx.putImageData(rImg, 0, 0);
  bump.ctx.putImageData(bImg, 0, 0);

  // Tar-sealed cracks (organic meandering dark bitumen lines)
  const rng = createMulberry32(90210);
  for (let c = 0; c < 46; c++) {
    const cx = (0.08 + rng() * 0.84) * W;
    const cy = rng() * H;
    const steps = 10 + Math.floor(rng() * 18);
    const width = 1.6 + rng() * 2.2;

    const drawCrack = (ctx: CanvasRenderingContext2D, stroke: string, lw: number) => {
      ctx.save();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      let x = cx;
      let y = cy;
      let angle = rng() * Math.PI * 2;
      const localRng = createMulberry32(90210 + c * 131);
      for (let s = 0; s < steps; s++) {
        angle += (localRng() - 0.5) * 1.1;
        x += Math.cos(angle) * (10 + localRng() * 16);
        y += Math.sin(angle) * (12 + localRng() * 20);
        ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    };

    drawCrack(albedo.ctx, 'rgba(18, 19, 22, 0.72)', width);
    drawCrack(rough.ctx, 'rgba(95, 95, 95, 0.75)', width + 1); // bitumen is glossier
    drawCrack(bump.ctx, 'rgba(40, 40, 40, 0.65)', width);
  }

  // Crisp ICAO Runway Markings (Paint White #ECEEE9, roughness ~0.55)
  const paintColor = '#ECEEE9';
  const paintRough = 'rgb(142, 142, 142)';

  const drawMarkings = (ctx: CanvasRenderingContext2D, color: string) => {
    ctx.save();
    ctx.fillStyle = color;

    // 1. Solid outer runway edge stripes
    const edgeMargin = W * 0.075;
    const edgeW = W * 0.014;
    ctx.fillRect(edgeMargin, H * 0.012, edgeW, H * 0.976);
    ctx.fillRect(W - edgeMargin - edgeW, H * 0.012, edgeW, H * 0.976);

    // 2. Threshold Piano Keys (both ends: 12 crisp bars split around center)
    const drawThreshold = (yStart: number, height: number) => {
      const numPerSide = 6;
      const usableHalf = W * 0.37;
      const centerGap = W * 0.04;
      const barSpan = (usableHalf - centerGap) / numPerSide;
      const barW = barSpan * 0.56;
      for (let i = 0; i < numPerSide; i++) {
        const offset = centerGap + i * barSpan + (barSpan - barW) * 0.5;
        ctx.fillRect(W * 0.5 - offset - barW, yStart, barW, height);
        ctx.fillRect(W * 0.5 + offset, yStart, barW, height);
      }
    };
    drawThreshold(H * 0.02, H * 0.052);
    drawThreshold(H * 0.928, H * 0.052);

    // 3. Runway Designation Numbers (ICAO condensed bold style)
    const drawDesignation = (label: string, yCenter: number, upsideDown: boolean) => {
      ctx.save();
      ctx.translate(W * 0.5, yCenter);
      if (upsideDown) ctx.rotate(Math.PI);
      ctx.font = '700 88px "Inter", "Arial Narrow", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.scale(0.86, 1.35);
      ctx.fillText(label, 0, 0);
      ctx.restore();
    };
    drawDesignation('09', H * 0.112, false);
    drawDesignation('27', H * 0.888, true);

    // 4. Touchdown Zone (TDZ) Bars & Bold Aiming Point Rectangles (both ends)
    const drawTdz = (baseY: number, dir: 1 | -1) => {
      // Aiming Point (large bold white rectangles)
      const aimY = baseY + dir * H * 0.135;
      const aimH = H * 0.058;
      const aimW = W * 0.095;
      const aimOffset = W * 0.175;
      ctx.fillRect(W * 0.5 - aimOffset - aimW, aimY - aimH * 0.5, aimW, aimH);
      ctx.fillRect(W * 0.5 + aimOffset, aimY - aimH * 0.5, aimW, aimH);

      // Triple / Double / Single TDZ stripes
      const groups: Array<{ offsetFrac: number; count: number }> = [
        { offsetFrac: 0.068, count: 3 },
        { offsetFrac: 0.215, count: 2 },
        { offsetFrac: 0.268, count: 2 },
        { offsetFrac: 0.320, count: 1 },
      ];
      const stripeH = H * 0.032;
      const stripeW = W * 0.017;
      const stripeGap = W * 0.013;

      for (const g of groups) {
        const cy = baseY + dir * H * g.offsetFrac;
        for (let i = 0; i < g.count; i++) {
          const xOff = W * 0.165 + i * (stripeW + stripeGap);
          ctx.fillRect(W * 0.5 - xOff - stripeW, cy - stripeH * 0.5, stripeW, stripeH);
          ctx.fillRect(W * 0.5 + xOff, cy - stripeH * 0.5, stripeW, stripeH);
        }
      }
    };
    drawTdz(H * 0.12, 1);
    drawTdz(H * 0.88, -1);

    // 5. Centerline dashes between designations
    const dashW = W * 0.018;
    const dashLen = H * 0.028;
    const dashGap = H * 0.024;
    for (let y = H * 0.155; y < H * 0.845 - dashLen; y += dashLen + dashGap) {
      ctx.fillRect(W * 0.5 - dashW * 0.5, y, dashW, dashLen);
    }

    ctx.restore();
  };

  drawMarkings(albedo.ctx, paintColor);
  drawMarkings(rough.ctx, paintRough);

  // Subtle scuffing over markings so they look painted onto asphalt, not floating stickers
  albedo.ctx.save();
  albedo.ctx.globalAlpha = 0.16;
  const scuffRng = createMulberry32(7731);
  for (let i = 0; i < 420; i++) {
    const sx = scuffRng() * W;
    const sy = scuffRng() * H;
    const sw = 2 + scuffRng() * 14;
    const sh = 6 + scuffRng() * 48;
    albedo.ctx.fillStyle = scuffRng() > 0.5 ? '#2B2E33' : '#3B3F46';
    albedo.ctx.fillRect(sx, sy, sw, sh);
  }
  albedo.ctx.restore();

  // Heavy Realistic Rubber Tire Skid Marks concentrated in BOTH Touchdown Zones!
  const drawSkidZone = (yCenter: number, ySpread: number, seedOffset: number) => {
    const sRng = createMulberry32(55100 + seedOffset);
    // Broad darkened rubber deposit cloud along main gear tracks
    for (const side of [-1, 1]) {
      const trackX = W * (0.5 + side * 0.088);
      const grad = albedo.ctx.createRadialGradient(
        trackX,
        yCenter,
        W * 0.01,
        trackX,
        yCenter,
        ySpread * 0.95,
      );
      grad.addColorStop(0, 'rgba(14, 15, 18, 0.72)');
      grad.addColorStop(0.45, 'rgba(18, 19, 23, 0.42)');
      grad.addColorStop(1, 'rgba(20, 21, 25, 0)');
      albedo.ctx.save();
      albedo.ctx.translate(trackX, yCenter);
      albedo.ctx.scale(0.32, 1.0);
      albedo.ctx.translate(-trackX, -yCenter);
      albedo.ctx.fillStyle = grad;
      albedo.ctx.fillRect(trackX - ySpread, yCenter - ySpread, ySpread * 2, ySpread * 2);
      albedo.ctx.restore();
    }

    // Individual multi-wheel skid streaks (varying widebody / narrowbody track widths)
    for (let i = 0; i < 210; i++) {
      const gearHalfTrack = (0.035 + sRng() * 0.115) * W;
      const lateralJitter = (sRng() - 0.5) * 0.055 * W;
      const startY = yCenter + (sRng() - 0.5) * ySpread * 1.45;
      const streakLen = (0.04 + sRng() * 0.13) * H;
      const dir = yCenter < H * 0.5 ? 1 : -1;
      const endY = startY + dir * streakLen;
      const lw = 1.4 + sRng() * 3.8;
      const alpha = 0.14 + sRng() * 0.34;

      for (const side of [-1, 1]) {
        const x = W * 0.5 + side * gearHalfTrack + lateralJitter;
        const gA = albedo.ctx.createLinearGradient(x, startY, x, endY);
        gA.addColorStop(0, `rgba(12, 13, 16, ${alpha * 0.4})`);
        gA.addColorStop(0.22, `rgba(10, 11, 14, ${alpha})`);
        gA.addColorStop(1, 'rgba(14, 15, 18, 0)');

        albedo.ctx.strokeStyle = gA;
        albedo.ctx.lineWidth = lw;
        albedo.ctx.beginPath();
        albedo.ctx.moveTo(x, startY);
        albedo.ctx.lineTo(x + (sRng() - 0.5) * 4, endY);
        albedo.ctx.stroke();

        // Rubber smooths out asphalt roughness slightly
        const gR = rough.ctx.createLinearGradient(x, startY, x, endY);
        gR.addColorStop(0, 'rgba(110, 110, 110, 0)');
        gR.addColorStop(0.25, `rgba(115, 115, 115, ${alpha * 0.7})`);
        gR.addColorStop(1, 'rgba(110, 110, 110, 0)');
        rough.ctx.strokeStyle = gR;
        rough.ctx.lineWidth = lw + 1.5;
        rough.ctx.beginPath();
        rough.ctx.moveTo(x, startY);
        rough.ctx.lineTo(x, endY);
        rough.ctx.stroke();
      }
    }
  };

  drawSkidZone(H * 0.23, H * 0.14, 1);
  drawSkidZone(H * 0.77, H * 0.14, 2);

  cachedRunwayTextures = {
    map: makeCanvasTexture(albedo.canvas, { srgb: true, clamp: true, anisotropy: 12 }),
    roughnessMap: makeCanvasTexture(rough.canvas, { srgb: false, clamp: true, anisotropy: 8 }),
    bumpMap: makeCanvasTexture(bump.canvas, { srgb: false, clamp: true, anisotropy: 8 }),
  };

  return cachedRunwayTextures;
}

const DRY_RUNWAY_TINT = new THREE.Color('#ffffff');
const WET_RUNWAY_TINT = new THREE.Color('#b6c2d0');
const SNOW_TINT = new THREE.Color('#e8eff7');
const SCRATCH_COLOR = new THREE.Color();

function applySurfaceWeatherToMaterial(
  mat: THREE.MeshStandardMaterial,
  wetness: number,
  snow: number,
  baseRoughness: number,
  wetRoughness: number,
  snowBlendStrength: number,
  baseTint: THREE.Color,
): void {
  const w = clamp01(wetness);
  const s = clamp01(snow);

  // Wetness lowers roughness strongly (down to ~0.06 on runway puddles) & boosts env reflections
  const wetR = lerp(baseRoughness, wetRoughness, Math.pow(w, 0.72));
  // Snow restores crystalline matte roughness (~0.62)
  mat.roughness = lerp(wetR, 0.62, s * snowBlendStrength);
  mat.metalness = lerp(0.0, 0.08, w * (1 - s));
  mat.envMapIntensity = lerp(0.75, 2.35, w * (1 - s * 0.8));

  // Wet asphalt darkens slightly; snow lightens toward #E8EFF7
  SCRATCH_COLOR.copy(baseTint).lerp(WET_RUNWAY_TINT, w * 0.42);
  SCRATCH_COLOR.lerp(SNOW_TINT, s * snowBlendStrength);
  mat.color.copy(SCRATCH_COLOR);
}

export function getRunwayAsphaltMaterial(
  wetness = 0,
  snow = 0,
): THREE.MeshStandardMaterial {
  if (!cachedRunwayMaterial) {
    const pbr = buildRunwayPbrTextures();
    cachedRunwayMaterial = new THREE.MeshStandardMaterial({
      map: pbr.map,
      roughnessMap: pbr.roughnessMap,
      bumpMap: pbr.bumpMap,
      bumpScale: 0.035,
      roughness: 0.82,
      metalness: 0.0,
    });
  }
  setRunwaySurfaceState(wetness, snow);
  return cachedRunwayMaterial;
}

export function setRunwaySurfaceState(wetness: number, snow: number): void {
  if (!cachedRunwayMaterial) return;
  applySurfaceWeatherToMaterial(
    cachedRunwayMaterial,
    wetness,
    snow,
    0.84,
    0.06,
    0.72,
    DRY_RUNWAY_TINT,
  );
}

// ---------------------------------------------------------------------------
// 2. Apron Concrete PBR Material (6x6m slabs, joints, variation, oil stains)
// ---------------------------------------------------------------------------

export function getApronConcreteMaterial(): THREE.MeshStandardMaterial {
  if (cachedApronMaterial) return cachedApronMaterial;

  const S = 512;
  const slabsPerTile = 4; // 4x4 slabs of 6x6m = 24m x 24m tile
  const slabPx = S / slabsPerTile;

  const albedo = createCanvas2D(S, S);
  const rough = createCanvas2D(S, S);
  const bump = createCanvas2D(S, S);

  const aImg = albedo.ctx.createImageData(S, S);
  const rImg = rough.ctx.createImageData(S, S);
  const bImg = bump.ctx.createImageData(S, S);

  for (let y = 0; y < S; y++) {
    const v = y / S;
    const sy = Math.floor(y / slabPx);
    const localY = (y % slabPx) / slabPx;
    const edgeY = Math.min(localY, 1 - localY);

    for (let x = 0; x < S; x++) {
      const u = x / S;
      const sx = Math.floor(x / slabPx);
      const localX = (x % slabPx) / slabPx;
      const edgeX = Math.min(localX, 1 - localX);

      const idx = (y * S + x) * 4;

      // Per-slab subtle tonal shift (#8D8B84 - #9E9B92)
      const slabTone = (hash2D(sx, sy, 303) - 0.5) * 18;
      const slabWarm = (hash2D(sx, sy, 317) - 0.5) * 6;
      const macro = fbmTileable(u, v, 8, 8, 4, 401);
      const grain = hash2D(x, y, 419);

      const edgeDist = Math.min(edgeX, edgeY);
      const jointMask = edgeDist < 0.015 ? 1 - edgeDist / 0.015 : 0;
      const bevelShadow = edgeDist >= 0.015 && edgeDist < 0.032 ? (0.032 - edgeDist) / 0.017 : 0;

      const base = 148 + slabTone + (macro - 0.5) * 18 + (grain - 0.5) * 12 - jointMask * 82 - bevelShadow * 12;

      aImg.data[idx] = Math.max(35, Math.min(220, Math.round(base + slabWarm)));
      aImg.data[idx + 1] = Math.max(35, Math.min(218, Math.round(base - 2)));
      aImg.data[idx + 2] = Math.max(35, Math.min(212, Math.round(base - 8 - slabWarm * 0.5)));
      aImg.data[idx + 3] = 255;

      const puddle = fbmTileable(u, v, 4, 4, 3, 433);
      const roughVal = Math.round(
        clamp01(0.74 - (puddle < 0.4 ? (0.4 - puddle) * 0.45 : 0) + (grain - 0.5) * 0.08 - jointMask * 0.25) *
          255,
      );
      rImg.data[idx] = roughVal;
      rImg.data[idx + 1] = roughVal;
      rImg.data[idx + 2] = roughVal;
      rImg.data[idx + 3] = 255;

      const bumpVal = Math.round(
        clamp01(0.56 + (grain - 0.5) * 0.22 + (macro - 0.5) * 0.14 - jointMask * 0.52) * 255,
      );
      bImg.data[idx] = bumpVal;
      bImg.data[idx + 1] = bumpVal;
      bImg.data[idx + 2] = bumpVal;
      bImg.data[idx + 3] = 255;
    }
  }

  albedo.ctx.putImageData(aImg, 0, 0);
  rough.ctx.putImageData(rImg, 0, 0);
  bump.ctx.putImageData(bImg, 0, 0);

  // Subtle hydraulic oil stains & tire scuffs near stand centers
  const rng = createMulberry32(8421);
  for (let i = 0; i < 14; i++) {
    const ox = rng() * S;
    const oy = rng() * S;
    const rad = 18 + rng() * 54;
    const g = albedo.ctx.createRadialGradient(ox, oy, 2, ox, oy, rad);
    g.addColorStop(0, 'rgba(42, 40, 36, 0.28)');
    g.addColorStop(0.55, 'rgba(54, 52, 46, 0.12)');
    g.addColorStop(1, 'rgba(60, 58, 52, 0)');
    albedo.ctx.fillStyle = g;
    albedo.ctx.beginPath();
    albedo.ctx.arc(ox, oy, rad, 0, Math.PI * 2);
    albedo.ctx.fill();

    // Oil stains are glossier
    const gR = rough.ctx.createRadialGradient(ox, oy, 2, ox, oy, rad);
    gR.addColorStop(0, 'rgba(85, 85, 85, 0.55)');
    gR.addColorStop(1, 'rgba(85, 85, 85, 0)');
    rough.ctx.fillStyle = gR;
    rough.ctx.beginPath();
    rough.ctx.arc(ox, oy, rad, 0, Math.PI * 2);
    rough.ctx.fill();
  }

  // Subtle metallic drainage grates at slab corners
  albedo.ctx.fillStyle = '#4B5056';
  for (let gx = 0; gx < slabsPerTile; gx += 2) {
    for (let gy = 0; gy < slabsPerTile; gy += 2) {
      const px = gx * slabPx + slabPx * 0.5 - 8;
      const py = gy * slabPx + 10;
      albedo.ctx.fillRect(px, py, 16, 10);
      albedo.ctx.fillStyle = '#2B2F34';
      for (let s = 2; s < 14; s += 3) {
        albedo.ctx.fillRect(px + s, py + 1, 1.5, 8);
      }
      albedo.ctx.fillStyle = '#4B5056';
    }
  }

  cachedApronMaterial = new THREE.MeshStandardMaterial({
    map: makeCanvasTexture(albedo.canvas, { srgb: true, repeatX: 8, repeatY: 8, anisotropy: 10 }),
    roughnessMap: makeCanvasTexture(rough.canvas, { srgb: false, repeatX: 8, repeatY: 8, anisotropy: 8 }),
    bumpMap: makeCanvasTexture(bump.canvas, { srgb: false, repeatX: 8, repeatY: 8, anisotropy: 8 }),
    bumpScale: 0.028,
    roughness: 0.76,
    metalness: 0.0,
  });

  return cachedApronMaterial;
}

// ---------------------------------------------------------------------------
// 3. Taxiway Asphalt PBR Material (Yellow double-edge + centerline + contrast)
// ---------------------------------------------------------------------------

export function getTaxiwayAsphaltMaterial(): THREE.MeshStandardMaterial {
  if (cachedTaxiwayMaterial) return cachedTaxiwayMaterial;

  const S = 512;
  const albedo = createCanvas2D(S, S);
  const rough = createCanvas2D(S, S);
  const bump = createCanvas2D(S, S);

  const aImg = albedo.ctx.createImageData(S, S);
  const rImg = rough.ctx.createImageData(S, S);
  const bImg = bump.ctx.createImageData(S, S);

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const idx = (y * S + x) * 4;

      const macro = fbmTileable(u, v, 6, 6, 4, 521);
      const puddle = fbmTileable(u, v, 4, 4, 3, 541);
      const grain = hash2D(x, y, 563);

      // Tire wear tracks flanking centerline
      const distC = Math.abs(u - 0.5);
      const wear = Math.exp(-Math.pow((distC - 0.14) / 0.06, 2)) * 0.5;
      const base = 50 + (macro - 0.5) * 14 + (grain - 0.5) * 13 - wear * 6;

      aImg.data[idx] = Math.round(base * 0.96);
      aImg.data[idx + 1] = Math.round(base * 1.0);
      aImg.data[idx + 2] = Math.round(base * 1.07);
      aImg.data[idx + 3] = 255;

      const roughVal = Math.round(
        clamp01(0.78 - (puddle < 0.42 ? (0.42 - puddle) * 0.48 : 0) - wear * 0.08 + (grain - 0.5) * 0.08) *
          255,
      );
      rImg.data[idx] = roughVal;
      rImg.data[idx + 1] = roughVal;
      rImg.data[idx + 2] = roughVal;
      rImg.data[idx + 3] = 255;

      const bumpVal = Math.round(clamp01(0.52 + (grain - 0.5) * 0.3 + (macro - 0.5) * 0.16) * 255);
      bImg.data[idx] = bumpVal;
      bImg.data[idx + 1] = bumpVal;
      bImg.data[idx + 2] = bumpVal;
      bImg.data[idx + 3] = 255;
    }
  }

  albedo.ctx.putImageData(aImg, 0, 0);
  rough.ctx.putImageData(rImg, 0, 0);
  bump.ctx.putImageData(bImg, 0, 0);

  // ICAO Taxiway Markings: double yellow outer edges + crisp black-bordered yellow centerline
  const drawStripe = (
    ctx: CanvasRenderingContext2D,
    xCenter: number,
    width: number,
    color: string,
  ) => {
    ctx.fillStyle = color;
    ctx.fillRect(xCenter - width * 0.5, 0, width, S);
  };

  // Black contrast borders
  drawStripe(albedo.ctx, S * 0.5, S * 0.046, '#1B1E22');
  drawStripe(albedo.ctx, S * 0.095, S * 0.048, '#1B1E22');
  drawStripe(albedo.ctx, S * 0.905, S * 0.048, '#1B1E22');

  // Centerline traffic yellow (#F0B418)
  drawStripe(albedo.ctx, S * 0.5, S * 0.024, '#F0B418');
  drawStripe(rough.ctx, S * 0.5, S * 0.024, 'rgb(142, 142, 142)');

  // Double edge yellow stripes
  for (const edge of [S * 0.095, S * 0.905]) {
    drawStripe(albedo.ctx, edge - S * 0.011, S * 0.012, '#F0B418');
    drawStripe(albedo.ctx, edge + S * 0.011, S * 0.012, '#F0B418');
    drawStripe(rough.ctx, edge - S * 0.011, S * 0.012, 'rgb(142, 142, 142)');
    drawStripe(rough.ctx, edge + S * 0.011, S * 0.012, 'rgb(142, 142, 142)');
  }

  // Subtle grime/tire wear scuffs over stripes
  const rng = createMulberry32(9911);
  albedo.ctx.fillStyle = 'rgba(38, 41, 46, 0.22)';
  for (let i = 0; i < 160; i++) {
    const sx = rng() * S;
    const sy = rng() * S;
    albedo.ctx.fillRect(sx, sy, 3 + rng() * 14, 14 + rng() * 44);
  }

  cachedTaxiwayMaterial = new THREE.MeshStandardMaterial({
    map: makeCanvasTexture(albedo.canvas, { srgb: true, repeatX: 1, repeatY: 1, anisotropy: 10 }),
    roughnessMap: makeCanvasTexture(rough.canvas, { srgb: false, repeatX: 1, repeatY: 1, anisotropy: 8 }),
    bumpMap: makeCanvasTexture(bump.canvas, { srgb: false, repeatX: 1, repeatY: 1, anisotropy: 8 }),
    bumpScale: 0.03,
    roughness: 0.8,
    metalness: 0.0,
  });

  return cachedTaxiwayMaterial;
}

function getLandsideRoadMaterial(): THREE.MeshStandardMaterial {
  if (cachedRoadMaterial) return cachedRoadMaterial;
  const S = 512;
  const { canvas, ctx } = createCanvas2D(S, S);
  ctx.fillStyle = '#33373E';
  ctx.fillRect(0, 0, S, S);

  const rng = createMulberry32(31337);
  for (let i = 0; i < 2400; i++) {
    const shade = 44 + Math.floor(rng() * 24);
    ctx.fillStyle = `rgb(${shade}, ${shade + 2}, ${shade + 5})`;
    ctx.fillRect(rng() * S, rng() * S, 2 + rng() * 3, 2 + rng() * 3);
  }
  // White lane borders & dashed center divider
  ctx.fillStyle = '#E5E7E4';
  ctx.fillRect(S * 0.06, 0, S * 0.02, S);
  ctx.fillRect(S * 0.92, 0, S * 0.02, S);
  for (let y = 16; y < S; y += 64) {
    ctx.fillRect(S * 0.49, y, S * 0.02, 34);
  }

  cachedRoadMaterial = new THREE.MeshStandardMaterial({
    map: makeCanvasTexture(canvas, { srgb: true, repeatX: 1, repeatY: 12, anisotropy: 8 }),
    roughness: 0.82,
    metalness: 0.0,
  });
  return cachedRoadMaterial;
}

// ---------------------------------------------------------------------------
// 4. Terminal Facade, Tower Glass & Authentic ICAO Signage Textures
// ---------------------------------------------------------------------------

export function getTerminalFacadeTexture(): THREE.CanvasTexture {
  if (cachedTerminalFacadeTex) return cachedTerminalFacadeTex;

  const W = 512;
  const H = 512;
  const { canvas, ctx } = createCanvas2D(W, H);

  // Cool architectural curtain wall glass (#5D8299 base with sky reflection gradient)
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#6E95AD');
  bg.addColorStop(0.45, '#4A6E85');
  bg.addColorStop(0.55, '#3E5E73');
  bg.addColorStop(1, '#2D4557');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle floor slab shadow bands & interior depth hints
  const floors = 4;
  const bays = 8;
  const floorH = H / floors;
  const bayW = W / bays;
  const rng = createMulberry32(6042);

  for (let f = 0; f < floors; f++) {
    const fy = f * floorH;
    // Spandrel glass / concrete floor slab edge
    ctx.fillStyle = '#39424D';
    ctx.fillRect(0, fy, W, floorH * 0.16);

    for (let b = 0; b < bays; b++) {
      const bx = b * bayW;
      // Subtle per-pane reflection tint
      const tint = rng();
      ctx.fillStyle =
        tint > 0.65
          ? 'rgba(155, 198, 224, 0.16)'
          : tint > 0.3
            ? 'rgba(65, 95, 118, 0.14)'
            : 'rgba(240, 200, 145, 0.08)';
      ctx.fillRect(bx + 4, fy + floorH * 0.18, bayW - 8, floorH * 0.78);

      // Diagonal glass specular sheen
      ctx.fillStyle = 'rgba(220, 238, 250, 0.09)';
      ctx.beginPath();
      ctx.moveTo(bx + 4, fy + floorH * 0.18);
      ctx.lineTo(bx + bayW * 0.55, fy + floorH * 0.18);
      ctx.lineTo(bx + 4, fy + floorH * 0.62);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Anodized aluminum mullions (#464E58)
  ctx.fillStyle = '#464E58';
  for (let b = 0; b <= bays; b++) {
    ctx.fillRect(b * bayW - 3, 0, 6, H);
  }
  for (let f = 0; f <= floors; f++) {
    ctx.fillRect(0, f * floorH - 3, W, 6);
    ctx.fillStyle = '#596370';
    ctx.fillRect(0, f * floorH + floorH * 0.16, W, 3);
    ctx.fillStyle = '#464E58';
  }

  cachedTerminalFacadeTex = makeCanvasTexture(canvas, {
    srgb: true,
    repeatX: 2,
    repeatY: 1,
    anisotropy: 8,
  });
  return cachedTerminalFacadeTex;
}

export function getTerminalFacadeEmissiveTexture(): THREE.CanvasTexture {
  if (cachedTerminalEmissiveTex) return cachedTerminalEmissiveTex;

  const W = 512;
  const H = 512;
  const { canvas, ctx } = createCanvas2D(W, H);
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, W, H);

  const floors = 4;
  const bays = 8;
  const floorH = H / floors;
  const bayW = W / bays;
  const rng = createMulberry32(7109);

  for (let f = 0; f < floors; f++) {
    const fy = f * floorH;
    for (let b = 0; b < bays; b++) {
      const bx = b * bayW;
      const lit = rng();
      if (lit < 0.12) continue;
      // Warm 3200K terminal interior glow + occasional cool LED retail zone
      const warm = lit > 0.25;
      const g = ctx.createLinearGradient(0, fy + floorH * 0.18, 0, fy + floorH * 0.96);
      if (warm) {
        g.addColorStop(0, 'rgba(255, 214, 152, 0.92)');
        g.addColorStop(0.65, 'rgba(242, 184, 108, 0.72)');
        g.addColorStop(1, 'rgba(186, 130, 72, 0.45)');
      } else {
        g.addColorStop(0, 'rgba(218, 236, 255, 0.85)');
        g.addColorStop(1, 'rgba(150, 188, 224, 0.45)');
      }
      ctx.fillStyle = g;
      ctx.fillRect(bx + 5, fy + floorH * 0.2, bayW - 10, floorH * 0.74);
    }
  }

  cachedTerminalEmissiveTex = makeCanvasTexture(canvas, {
    srgb: true,
    repeatX: 2,
    repeatY: 1,
    anisotropy: 4,
  });
  return cachedTerminalEmissiveTex;
}

export function getTowerGlassTexture(): THREE.CanvasTexture {
  if (cachedTowerGlassTex) return cachedTowerGlassTex;

  const W = 512;
  const H = 256;
  const { canvas, ctx } = createCanvas2D(W, H);

  // Authentic green-tinted anti-glare ATC cab glazing (#4D7C72)
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#3C6A62');
  grad.addColorStop(0.45, '#548A7E');
  grad.addColorStop(0.85, '#335B54');
  grad.addColorStop(1, '#263F3B');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle radar console glow strip at lower cab interior
  const glow = ctx.createLinearGradient(0, H * 0.6, 0, H * 0.94);
  glow.addColorStop(0, 'rgba(56, 198, 214, 0)');
  glow.addColorStop(0.6, 'rgba(56, 198, 214, 0.24)');
  glow.addColorStop(1, 'rgba(229, 162, 53, 0.22)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, H * 0.6, W, H * 0.34);

  // Panoramic window mullions
  const panes = 8;
  const paneW = W / panes;
  ctx.fillStyle = '#38404A';
  ctx.fillRect(0, 0, W, 14);
  ctx.fillRect(0, H - 18, W, 18);
  for (let i = 0; i <= panes; i++) {
    ctx.fillRect(i * paneW - 4, 0, 8, H);
  }

  // Diagonal reflections across glazing
  ctx.fillStyle = 'rgba(215, 248, 240, 0.14)';
  for (let i = 0; i < panes; i++) {
    const x = i * paneW + 6;
    ctx.beginPath();
    ctx.moveTo(x, 16);
    ctx.lineTo(x + paneW * 0.42, 16);
    ctx.lineTo(x + paneW * 0.14, H - 20);
    ctx.lineTo(x, H - 20);
    ctx.closePath();
    ctx.fill();
  }

  cachedTowerGlassTex = makeCanvasTexture(canvas, { srgb: true, repeatX: 1, repeatY: 1, anisotropy: 8 });
  return cachedTowerGlassTex;
}

export function getSignageTexture(
  text: string,
  bg = '#F0B418',
  fg = '#15181C',
): THREE.CanvasTexture {
  const key = `${text}|${bg}|${fg}`;
  const existing = cachedSignTextures.get(key);
  if (existing) return existing;

  const W = 512;
  const H = 192;
  const { canvas, ctx } = createCanvas2D(W, H);

  // Outer anodized aluminum housing frame
  ctx.fillStyle = '#1E232A';
  ctx.fillRect(0, 0, W, H);

  // Retroreflective sign face
  ctx.fillStyle = bg;
  ctx.fillRect(10, 10, W - 20, H - 20);

  // Authentic ICAO inset border
  ctx.strokeStyle = fg;
  ctx.lineWidth = 8;
  ctx.strokeRect(20, 20, W - 40, H - 40);

  // Crisp aviation sign typography
  ctx.fillStyle = fg;
  const fontSize = text.length > 7 ? 74 : text.length > 4 ? 92 : 108;
  ctx.font = `800 ${fontSize}px "Inter", "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, W * 0.5, H * 0.52);

  // Subtle internal illumination sheen
  const sheen = ctx.createLinearGradient(0, 10, 0, H - 10);
  sheen.addColorStop(0, 'rgba(255,255,255,0.14)');
  sheen.addColorStop(0.5, 'rgba(255,255,255,0.0)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.14)');
  ctx.fillStyle = sheen;
  ctx.fillRect(10, 10, W - 20, H - 20);

  const tex = makeCanvasTexture(canvas, { srgb: true, clamp: true, anisotropy: 8 });
  cachedSignTextures.set(key, tex);
  return tex;
}

export function getGlowSpriteTexture(): THREE.CanvasTexture {
  if (cachedGlowSpriteTex) return cachedGlowSpriteTex;

  const S = 128;
  const { canvas, ctx } = createCanvas2D(S, S);
  const cx = S * 0.5;
  const g = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
  g.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
  g.addColorStop(0.18, 'rgba(255, 255, 255, 0.85)');
  g.addColorStop(0.45, 'rgba(255, 255, 255, 0.28)');
  g.addColorStop(0.75, 'rgba(255, 255, 255, 0.06)');
  g.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);

  cachedGlowSpriteTex = makeCanvasTexture(canvas, { srgb: true, clamp: true, anisotropy: 2 });
  return cachedGlowSpriteTex;
}

// ---------------------------------------------------------------------------
// 5. Biome Terrain Textures (Non-repeating multi-octave fBm for all 5 biomes)
// ---------------------------------------------------------------------------

interface BiomePalette {
  baseA: [number, number, number];
  baseB: [number, number, number];
  accent: [number, number, number];
  roughBase: number;
  seed: number;
}

const BIOME_PALETTES: Record<BiomeType, BiomePalette> = {
  mountain: {
    baseA: [84, 104, 72], // alpine meadow green (controlled saturation)
    baseB: [106, 114, 92], // dry highland grass
    accent: [122, 126, 128], // granite scree outcrops
    roughBase: 0.9,
    seed: 1001,
  },
  island: {
    baseA: [112, 124, 82], // Mediterranean coastal scrub
    baseB: [164, 154, 126], // sun-baked limestone / dry earth
    accent: [198, 186, 152], // coastal sand & limestone shelf
    roughBase: 0.86,
    seed: 2002,
  },
  desert: {
    baseA: [176, 134, 98], // ochre red-mesa sandstone
    baseB: [196, 156, 116], // warm arid plateau dust
    accent: [142, 98, 72], // canyon iron-oxide strata
    roughBase: 0.92,
    seed: 3003,
  },
  nordic: {
    baseA: [86, 98, 92], // boreal moss & slate turf
    baseB: [112, 122, 126], // wet granite coastal rock
    accent: [204, 214, 224], // persistent frost / snow patches
    roughBase: 0.84,
    seed: 4004,
  },
  megacity: {
    baseA: [94, 108, 86], // maintained urban airfield grass
    baseB: [108, 112, 114], // urban concrete/service verge
    accent: [82, 88, 96], // dense coastal asphalt/gravel verge
    roughBase: 0.88,
    seed: 5005,
  },
};

export function getGrassTerrainPbr(biome: BiomeType): PbrTextureSet {
  const cached = cachedTerrainPbr.get(biome);
  if (cached) return cached;

  const pal = BIOME_PALETTES[biome];
  const S = 512;
  const albedo = createCanvas2D(S, S);
  const rough = createCanvas2D(S, S);
  const bump = createCanvas2D(S, S);

  const aImg = albedo.ctx.createImageData(S, S);
  const rImg = rough.ctx.createImageData(S, S);
  const bImg = bump.ctx.createImageData(S, S);

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const idx = (y * S + x) * 4;

      // Domain-warped fBm prevents any visible grid repetition
      const warpX = fbmTileable(u, v, 4, 4, 3, pal.seed + 13) * 0.14;
      const warpY = fbmTileable(u, v, 4, 4, 3, pal.seed + 27) * 0.14;
      const macro = fbmTileable(u + warpX, v + warpY, 5, 5, 4, pal.seed);
      const detail = fbmTileable(u, v, 24, 24, 3, pal.seed + 61);
      const micro = hash2D(x, y, pal.seed + 91);

      let r = lerp(pal.baseA[0], pal.baseB[0], macro);
      let g = lerp(pal.baseA[1], pal.baseB[1], macro);
      let b = lerp(pal.baseA[2], pal.baseB[2], macro);

      // Accent patches (rock strata / frost / scrub / urban mowing stripes)
      let accentWeight = clamp01((detail - 0.56) * 2.4);
      if (biome === 'desert') {
        // Horizontal sedimentary stratification
        const strata = Math.sin((v * 26 + warpX * 14) * Math.PI * 2) * 0.5 + 0.5;
        accentWeight = clamp01(accentWeight * 0.6 + strata * 0.35);
      } else if (biome === 'megacity') {
        // Subtle airfield lawn mowing lanes
        const mow = Math.sin(u * 28 * Math.PI * 2) > 0 ? 5 : -5;
        r += mow;
        g += mow * 1.1;
        b += mow * 0.8;
      }

      r = lerp(r, pal.accent[0], accentWeight) + (micro - 0.5) * 14;
      g = lerp(g, pal.accent[1], accentWeight) + (micro - 0.5) * 14;
      b = lerp(b, pal.accent[2], accentWeight) + (micro - 0.5) * 12;

      aImg.data[idx] = Math.max(20, Math.min(242, Math.round(r)));
      aImg.data[idx + 1] = Math.max(20, Math.min(244, Math.round(g)));
      aImg.data[idx + 2] = Math.max(20, Math.min(248, Math.round(b)));
      aImg.data[idx + 3] = 255;

      const rv = Math.round(clamp01(pal.roughBase + (detail - 0.5) * 0.14 + (micro - 0.5) * 0.08) * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      const bv = Math.round(clamp01(0.5 + (detail - 0.5) * 0.36 + (micro - 0.5) * 0.24) * 255);
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
    }
  }

  albedo.ctx.putImageData(aImg, 0, 0);
  rough.ctx.putImageData(rImg, 0, 0);
  bump.ctx.putImageData(bImg, 0, 0);

  const pbr: PbrTextureSet = {
    map: makeCanvasTexture(albedo.canvas, { srgb: true, repeatX: 16, repeatY: 16, anisotropy: 8 }),
    roughnessMap: makeCanvasTexture(rough.canvas, { srgb: false, repeatX: 16, repeatY: 16, anisotropy: 4 }),
    bumpMap: makeCanvasTexture(bump.canvas, { srgb: false, repeatX: 16, repeatY: 16, anisotropy: 4 }),
  };

  cachedTerrainPbr.set(biome, pbr);
  cachedTerrainTextures.set(biome, pbr.map);
  return pbr;
}

export function getGrassTerrainTexture(biome: BiomeType): THREE.CanvasTexture {
  const existing = cachedTerrainTextures.get(biome);
  if (existing) return existing;
  return getGrassTerrainPbr(biome).map;
}

// ---------------------------------------------------------------------------
// 6. SurfaceMaterialManager — Unified Weather/Day-Night PBR Material Control
// ---------------------------------------------------------------------------

export class SurfaceMaterialManager {
  public readonly runwayMaterial: THREE.MeshStandardMaterial;
  public readonly runwayReinforcedMaterial: THREE.MeshStandardMaterial;
  public readonly apronMaterial: THREE.MeshStandardMaterial;
  public readonly taxiwayMaterial: THREE.MeshStandardMaterial;
  public readonly roadMaterial: THREE.MeshStandardMaterial;
  public readonly terminalGlassMaterial: THREE.MeshStandardMaterial;
  public readonly towerGlassMaterial: THREE.MeshStandardMaterial;

  private readonly terrainMaterials = new Map<BiomeType, THREE.MeshStandardMaterial>();
  private readonly reinforcedTint = new THREE.Color('#ebeef2');
  private readonly apronBaseTint = new THREE.Color('#ffffff');
  private readonly taxiwayBaseTint = new THREE.Color('#ffffff');
  private readonly roadBaseTint = new THREE.Color('#ffffff');
  private readonly terrainBaseTint = new THREE.Color('#ffffff');

  private lastWetness = -1;
  private lastSnow = -1;
  private lastNight = -1;

  constructor() {
    this.runwayMaterial = getRunwayAsphaltMaterial(0, 0);

    const runwayPbr = buildRunwayPbrTextures();
    this.runwayReinforcedMaterial = new THREE.MeshStandardMaterial({
      map: runwayPbr.map,
      roughnessMap: runwayPbr.roughnessMap,
      bumpMap: runwayPbr.bumpMap,
      bumpScale: 0.04,
      color: this.reinforcedTint.clone(),
      roughness: 0.78,
      metalness: 0.0,
    });

    this.apronMaterial = getApronConcreteMaterial();
    this.taxiwayMaterial = getTaxiwayAsphaltMaterial();
    this.roadMaterial = getLandsideRoadMaterial();

    this.terminalGlassMaterial = new THREE.MeshStandardMaterial({
      map: getTerminalFacadeTexture(),
      emissiveMap: getTerminalFacadeEmissiveTexture(),
      emissive: new THREE.Color('#ffd49b'),
      emissiveIntensity: 0.08,
      roughness: 0.09,
      metalness: 0.14,
      envMapIntensity: 1.65,
    });

    this.towerGlassMaterial = new THREE.MeshStandardMaterial({
      map: getTowerGlassTexture(),
      emissive: new THREE.Color('#47c8cf'),
      emissiveIntensity: 0.12,
      roughness: 0.08,
      metalness: 0.16,
      envMapIntensity: 1.8,
      transparent: true,
      opacity: 0.86,
    });

    this.updateWeather(0, 0, 0);
  }

  public getRunwayMaterial(reinforced = false): THREE.MeshStandardMaterial {
    return reinforced ? this.runwayReinforcedMaterial : this.runwayMaterial;
  }

  public getApronMaterial(): THREE.MeshStandardMaterial {
    return this.apronMaterial;
  }

  public getTaxiwayMaterial(): THREE.MeshStandardMaterial {
    return this.taxiwayMaterial;
  }

  public getRoadMaterial(): THREE.MeshStandardMaterial {
    return this.roadMaterial;
  }

  public getTerminalGlassMaterial(): THREE.MeshStandardMaterial {
    return this.terminalGlassMaterial;
  }

  public getTowerGlassMaterial(): THREE.MeshStandardMaterial {
    return this.towerGlassMaterial;
  }

  public getTerrainMaterial(biome: BiomeType): THREE.MeshStandardMaterial {
    const existing = this.terrainMaterials.get(biome);
    if (existing) return existing;

    const pbr = getGrassTerrainPbr(biome);
    const mat = new THREE.MeshStandardMaterial({
      map: pbr.map,
      roughnessMap: pbr.roughnessMap,
      bumpMap: pbr.bumpMap,
      bumpScale: 0.08,
      roughness: 0.9,
      metalness: 0.0,
    });
    this.terrainMaterials.set(biome, mat);
    if (this.lastWetness >= 0) {
      applySurfaceWeatherToMaterial(mat, this.lastWetness, this.lastSnow, 0.9, 0.36, 0.86, this.terrainBaseTint);
    }
    return mat;
  }

  /**
   * Smoothly updates PBR roughness, specular puddle reflectivity, snow accumulation tint,
   * and interior glass emissive brightness in real time.
   */
  public updateWeather(wetness: number, snow: number, nightFactor: number): void {
    const w = clamp01(wetness);
    const s = clamp01(snow);
    const n = clamp01(nightFactor);

    if (
      Math.abs(w - this.lastWetness) < 0.002 &&
      Math.abs(s - this.lastSnow) < 0.002 &&
      Math.abs(n - this.lastNight) < 0.002
    ) {
      return;
    }

    this.lastWetness = w;
    this.lastSnow = s;
    this.lastNight = n;

    // Runway & reinforced runway: rain plunges puddles down to roughness ~0.06
    setRunwaySurfaceState(w, s);
    applySurfaceWeatherToMaterial(
      this.runwayReinforcedMaterial,
      w,
      s,
      0.8,
      0.06,
      0.68,
      this.reinforcedTint,
    );

    // Taxiway & apron concrete: reflective puddles + plowed/trafficked snow resistance
    applySurfaceWeatherToMaterial(this.taxiwayMaterial, w, s, 0.8, 0.08, 0.64, this.taxiwayBaseTint);
    applySurfaceWeatherToMaterial(this.apronMaterial, w, s, 0.74, 0.1, 0.58, this.apronBaseTint);
    applySurfaceWeatherToMaterial(this.roadMaterial, w, s, 0.82, 0.1, 0.62, this.roadBaseTint);

    // Terrain accumulates snow more heavily than swept airside surfaces
    for (const mat of this.terrainMaterials.values()) {
      applySurfaceWeatherToMaterial(mat, w, s, 0.9, 0.36, 0.88, this.terrainBaseTint);
    }

    // Architectural glass glows warmly at dusk/night (3200K interior warmth)
    this.terminalGlassMaterial.emissiveIntensity = lerp(0.06, 1.35, Math.pow(n, 0.75));
    this.terminalGlassMaterial.roughness = lerp(0.09, 0.05, w);
    this.towerGlassMaterial.emissiveIntensity = lerp(0.1, 0.95, Math.pow(n, 0.8));
    this.towerGlassMaterial.roughness = lerp(0.08, 0.04, w);
  }

  public dispose(): void {
    this.runwayReinforcedMaterial.dispose();
    this.terminalGlassMaterial.dispose();
    this.towerGlassMaterial.dispose();
    for (const mat of this.terrainMaterials.values()) {
      mat.dispose();
    }
    this.terrainMaterials.clear();
  }
}
