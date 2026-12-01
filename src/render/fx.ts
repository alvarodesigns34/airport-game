import * as THREE from 'three';
import type { WeatherState } from '../core/types';
import { DeterministicRng } from '../core/rng';

const RAIN_COUNT = 1600;
const RAIN_BOX_XZ = 160;
const RAIN_BOX_Y = 76;

const SNOW_COUNT = 1800;
const SNOW_BOX_XZ = 180;
const SNOW_BOX_Y = 82;

const SMOKE_POOL_SIZE = 56;

const PUDDLE_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const PUDDLE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uWetness;
  uniform float uPrecipitation;
  uniform float uNightFactor;
  uniform vec3 uSkyTint;
  uniform float uLightning;

  varying vec3 vWorldPos;
  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      v += a * noise2(p);
      p = p * 2.08 + vec2(13.7, 29.1);
      a *= 0.5;
    }
    return v;
  }

  // Concentric procedural raindrop ripples on puddle surfaces
  float rainRipples(vec2 wp, float t) {
    vec2 cell = floor(wp * 0.42);
    vec2 local = fract(wp * 0.42) - 0.5;
    float rnd = hash21(cell);
    float phase = fract(t * (0.85 + rnd * 0.65) + rnd * 6.28);
    float dist = length(local);
    float ring = sin((dist - phase * 0.48) * 38.0) * exp(-dist * 7.5) * (1.0 - phase);
    return ring * smoothstep(0.45, 0.05, dist);
  }

  void main() {
    if (uWetness <= 0.25) discard;
    float wetStrength = smoothstep(0.25, 0.95, uWetness);

    // Smooth edge fade around the airfield plateau boundary
    vec2 edge = abs(vUv * 2.0 - 1.0);
    float plateauMask = (1.0 - smoothstep(0.84, 1.0, edge.x)) * (1.0 - smoothstep(0.84, 1.0, edge.y));
    if (plateauMask <= 0.01) discard;

    // Multi-scale irregular puddle pools across tarmac and apron
    float n = fbm(vWorldPos.xz * 0.032);
    float puddleMask = smoothstep(0.58 - wetStrength * 0.24, 0.78 - wetStrength * 0.16, n);
    float overallSheen = puddleMask * wetStrength;
    if (overallSheen < 0.04) discard;

    // Raindrop ripple normal perturbation
    float rip1 = rainRipples(vWorldPos.xz, uTime);
    float rip2 = rainRipples(vWorldPos.xz * 1.45 + vec2(19.3, 7.1), uTime * 1.15);
    float ripple = (rip1 + rip2 * 0.7) * clamp(uPrecipitation * 1.4, 0.0, 1.0);
    vec3 normal = normalize(vec3(ripple * 0.18, 1.0, ripple * 0.16));

    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float ndv = max(dot(viewDir, normal), 0.0);
    float fresnel = pow(1.0 - ndv, 3.6) * 0.85 + 0.12;

    // Deep glossy wet sky mirror reflection (dark indigo at night so asphalt stays rich & dark)
    vec3 nightMirror = vec3(0.04, 0.07, 0.13);
    vec3 reflectCol = mix(uSkyTint * 0.55, nightMirror, uNightFactor);

    if (uNightFactor > 0.15) {
      // Crisp specular airfield light reflections shimmering inside wet puddle basins
      float bandX = sin(vWorldPos.x * 0.19 + ripple * 5.0) * 0.5 + 0.5;
      float bandZ = sin(vWorldPos.z * 0.14 - ripple * 4.2) * 0.5 + 0.5;
      float glintPattern = pow(bandX * bandZ, 6.0);
      vec3 apronWarm = vec3(0.95, 0.72, 0.36);
      vec3 edgeCool = vec3(0.35, 0.68, 1.0);
      float zoneMix = smoothstep(-25.0, 75.0, vWorldPos.z);
      vec3 lightReflect = mix(edgeCool, apronWarm, zoneMix);
      reflectCol += lightReflect * (0.06 + glintPattern * 1.1) * uNightFactor * puddleMask;
    }

    // Lightning flash specular mirror boost
    reflectCol += vec3(0.65, 0.82, 1.0) * uLightning * 0.75 * puddleMask;

    float alpha = clamp(overallSheen * fresnel * plateauMask * mix(0.32, 0.42, uNightFactor), 0.0, 0.45);
    gl_FragColor = vec4(reflectCol, alpha);
  }
`;

function createSoftCircleTexture(innerAlpha: number, softPower: number): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = size * 0.5;
    const img = ctx.createImageData(size, size);
    const data = img.data;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (x + 0.5 - half) / half;
        const dy = (y + 0.5 - half) / half;
        const r = Math.min(1, Math.hypot(dx, dy));
        const a = Math.pow(1 - r, softPower) * innerAlpha;
        const idx = (y * size + x) * 4;
        data[idx] = 255;
        data[idx + 1] = 255;
        data[idx + 2] = 255;
        data[idx + 3] = Math.floor(THREE.MathUtils.clamp(a, 0, 1) * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSmokePuffTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    // Overlapping radial puffs create an organic volumetric tire-smoke cloud
    const lobes: Array<[number, number, number, number]> = [
      [64, 64, 52, 0.52],
      [48, 58, 36, 0.42],
      [78, 60, 38, 0.42],
      [62, 48, 34, 0.36],
      [66, 76, 36, 0.34],
    ];
    for (const [cx, cy, radius, alpha] of lobes) {
      const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, radius);
      grad.addColorStop(0.0, `rgba(242, 245, 248, ${alpha})`);
      grad.addColorStop(0.55, `rgba(220, 225, 232, ${alpha * 0.48})`);
      grad.addColorStop(1.0, 'rgba(200, 206, 214, 0.0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface SmokeParticle {
  sprite: THREE.Sprite;
  active: boolean;
  age: number;
  lifetime: number;
  vx: number;
  vy: number;
  vz: number;
  startScale: number;
  endScale: number;
  peakOpacity: number;
}

export class WeatherAndAirfieldFx {
  private readonly scene: THREE.Scene;
  private readonly root: THREE.Group;

  // Rain streak line system
  private readonly rainLines: THREE.LineSegments;
  private readonly rainMaterial: THREE.LineBasicMaterial;
  private readonly rainPositions: Float32Array;
  private readonly rainLocal: Float32Array; // [x, y, z, speedMul] per streak

  // Snow particle system
  private readonly snowPoints: THREE.Points;
  private readonly snowMaterial: THREE.PointsMaterial;
  private readonly snowPositions: Float32Array;
  private readonly snowLocal: Float32Array; // [x, y, z, phase] per flake

  // Touchdown smoke pool
  private readonly smokePool: SmokeParticle[] = [];
  private smokeCursor = 0;

  // Lightning flash light
  private readonly lightningLight: THREE.DirectionalLight;

  // Wetness puddle shimmer overlay plane
  private readonly puddleMesh: THREE.Mesh;
  private readonly puddleMaterial: THREE.ShaderMaterial;

  private readonly rng = new DeterministicRng(55217);
  private readonly disposables: Array<{ dispose(): void }> = [];
  private elapsedSec = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.name = 'WeatherAndAirfieldFxRoot';
    this.scene.add(this.root);

    // 1. Dynamic 3D Rain streaks (LineSegments)
    this.rainPositions = new Float32Array(RAIN_COUNT * 6);
    this.rainLocal = new Float32Array(RAIN_COUNT * 4);
    for (let i = 0; i < RAIN_COUNT; i++) {
      this.rainLocal[i * 4] = this.rng.range(-RAIN_BOX_XZ * 0.5, RAIN_BOX_XZ * 0.5);
      this.rainLocal[i * 4 + 1] = this.rng.range(0, RAIN_BOX_Y);
      this.rainLocal[i * 4 + 2] = this.rng.range(-RAIN_BOX_XZ * 0.5, RAIN_BOX_XZ * 0.5);
      this.rainLocal[i * 4 + 3] = this.rng.range(0.85, 1.3);
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainMaterial = new THREE.LineBasicMaterial({
      color: 0xc8dcf0,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, this.rainMaterial);
    this.rainLines.name = 'RainStreaks';
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.rainLines.renderOrder = 30;
    this.root.add(this.rainLines);
    this.disposables.push(rainGeo, this.rainMaterial);

    // 2. Dynamic 3D Snowflake particles (Points)
    this.snowPositions = new Float32Array(SNOW_COUNT * 3);
    this.snowLocal = new Float32Array(SNOW_COUNT * 4);
    for (let i = 0; i < SNOW_COUNT; i++) {
      this.snowLocal[i * 4] = this.rng.range(-SNOW_BOX_XZ * 0.5, SNOW_BOX_XZ * 0.5);
      this.snowLocal[i * 4 + 1] = this.rng.range(0, SNOW_BOX_Y);
      this.snowLocal[i * 4 + 2] = this.rng.range(-SNOW_BOX_XZ * 0.5, SNOW_BOX_XZ * 0.5);
      this.snowLocal[i * 4 + 3] = this.rng.range(0, Math.PI * 2);
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPositions, 3));
    const snowTex = createSoftCircleTexture(0.95, 1.8);
    this.snowMaterial = new THREE.PointsMaterial({
      color: 0xf0f6ff,
      map: snowTex,
      size: 1.15,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    });
    this.snowPoints = new THREE.Points(snowGeo, this.snowMaterial);
    this.snowPoints.name = 'SnowParticles';
    this.snowPoints.frustumCulled = false;
    this.snowPoints.visible = false;
    this.snowPoints.renderOrder = 31;
    this.root.add(this.snowPoints);
    this.disposables.push(snowGeo, snowTex, this.snowMaterial);

    // 3. Touchdown tire smoke puff sprite pool
    const smokeTex = createSmokePuffTexture();
    this.disposables.push(smokeTex);
    for (let i = 0; i < SMOKE_POOL_SIZE; i++) {
      const mat = new THREE.SpriteMaterial({
        map: smokeTex,
        color: 0xe8edf2,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 26;
      this.root.add(sprite);
      this.disposables.push(mat);

      this.smokePool.push({
        sprite,
        active: false,
        age: 0,
        lifetime: 2.0,
        vx: 0,
        vy: 0,
        vz: 0,
        startScale: 2.0,
        endScale: 9.0,
        peakOpacity: 0.65,
      });
    }

    // 4. Lightning flash storm light
    this.lightningLight = new THREE.DirectionalLight(0xd0e6ff, 0);
    this.lightningLight.position.set(160, 420, -120);
    this.lightningLight.castShadow = false;
    this.root.add(this.lightningLight);

    // 5. Wetness puddle reflection shimmer plane across airfield plateau
    const puddleGeo = new THREE.PlaneGeometry(510, 420);
    puddleGeo.rotateX(-Math.PI / 2);
    this.puddleMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uWetness: { value: 0 },
        uPrecipitation: { value: 0 },
        uNightFactor: { value: 0 },
        uSkyTint: { value: new THREE.Color(0x9ec0e0) },
        uLightning: { value: 0 },
      },
      vertexShader: PUDDLE_VERTEX_SHADER,
      fragmentShader: PUDDLE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.puddleMesh = new THREE.Mesh(puddleGeo, this.puddleMaterial);
    this.puddleMesh.name = 'WetRunwayPuddleSheen';
    this.puddleMesh.position.set(0, 0.055, 0);
    this.puddleMesh.visible = false;
    this.puddleMesh.renderOrder = 8;
    this.root.add(this.puddleMesh);
    this.disposables.push(puddleGeo, this.puddleMaterial);
  }

  /** Spawns an expanding cluster of tire-touchdown rubber smoke puffs on the runway */
  public spawnTouchdownSmoke(x: number, y: number, z: number): void {
    const puffCount = 6;
    for (let i = 0; i < puffCount; i++) {
      const p = this.smokePool[this.smokeCursor]!;
      this.smokeCursor = (this.smokeCursor + 1) % SMOKE_POOL_SIZE;

      p.active = true;
      p.age = 0;
      p.lifetime = this.rng.range(1.6, 2.5);
      p.startScale = this.rng.range(2.2, 3.6);
      p.endScale = this.rng.range(10.5, 16.5);
      p.peakOpacity = this.rng.range(0.46, 0.68);
      p.vx = this.rng.range(-2.4, 2.4);
      p.vy = this.rng.range(1.2, 2.8);
      p.vz = this.rng.range(-2.4, 2.4);

      p.sprite.position.set(
        x + this.rng.range(-2.6, 2.6),
        y + 0.55 + this.rng.range(0, 0.6),
        z + this.rng.range(-2.6, 2.6),
      );
      p.sprite.scale.set(p.startScale, p.startScale, 1);
      p.sprite.material.opacity = 0;
      p.sprite.visible = true;
    }
  }

  public update(
    dt: number,
    cameraPos: THREE.Vector3,
    weather: WeatherState,
    nightFactor: number,
  ): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.15);
    this.elapsedSec += safeDt;

    // Wind vector (wind blows FROM windDirDeg, particles travel downwind)
    const windToRad = THREE.MathUtils.degToRad((weather.windDirDeg + 180) % 360);
    const windMs = weather.windSpeedKt * 0.5144;
    const windVx = Math.sin(windToRad) * windMs;
    const windVz = Math.cos(windToRad) * windMs;

    const isSnow =
      weather.type === 'snow' || (weather.temperatureC <= 1.0 && weather.precipitation > 0.08);
    const isRain =
      !isSnow &&
      (weather.type === 'rain' || weather.type === 'storm' || weather.precipitation > 0.08);

    this.updateRain(safeDt, cameraPos, weather, nightFactor, isRain, windVx, windVz);
    this.updateSnow(safeDt, cameraPos, weather, nightFactor, isSnow, windVx, windVz);
    this.updateTouchdownSmoke(safeDt, windVx, windVz, nightFactor);

    // Lightning flash pulse during thunderstorms
    let flashIntensity = 0;
    if (weather.lightningFlash > 0.01) {
      const flicker = 0.72 + 0.28 * Math.sin(this.elapsedSec * 52.0);
      flashIntensity = THREE.MathUtils.clamp(weather.lightningFlash * flicker, 0, 1);
    }
    this.lightningLight.intensity = flashIntensity * 4.8;

    // Wetness puddle reflection shimmer plane
    const showWet = weather.runwayWetness > 0.25;
    this.puddleMesh.visible = showWet;
    if (showWet) {
      const u = this.puddleMaterial.uniforms;
      if (u.uTime) u.uTime.value = this.elapsedSec;
      if (u.uWetness) u.uWetness.value = weather.runwayWetness;
      if (u.uPrecipitation) u.uPrecipitation.value = isRain ? weather.precipitation : 0;
      if (u.uNightFactor) u.uNightFactor.value = nightFactor;
      if (u.uLightning) u.uLightning.value = flashIntensity;
      if (u.uSkyTint) {
        const daySky = new THREE.Color(weather.type === 'storm' ? 0x5c6d82 : 0x9fc4e6);
        const nightSky = new THREE.Color(0x284060);
        (u.uSkyTint.value as THREE.Color).copy(daySky).lerp(nightSky, nightFactor);
      }
    }
  }

  private updateRain(
    dt: number,
    cameraPos: THREE.Vector3,
    weather: WeatherState,
    nightFactor: number,
    active: boolean,
    windVx: number,
    windVz: number,
  ): void {
    this.rainLines.visible = active;
    if (!active) return;

    const intensity = THREE.MathUtils.clamp(
      Math.max(weather.precipitation, weather.type === 'storm' ? 0.85 : 0.45),
      0.15,
      1.0,
    );
    const activeCount = Math.floor(RAIN_COUNT * (0.35 + intensity * 0.65));
    const halfXZ = RAIN_BOX_XZ * 0.5;
    const baseFallSpeed = 34.0 + intensity * 14.0;
    const streakTime = 0.048 + intensity * 0.025;

    // Anchor volume ahead/around camera and wrap each droplet cleanly
    const originX = cameraPos.x;
    const originY = Math.max(0, cameraPos.y - RAIN_BOX_Y * 0.55);
    const originZ = cameraPos.z;

    const local = this.rainLocal;
    const pos = this.rainPositions;

    for (let i = 0; i < activeCount; i++) {
      const li = i * 4;
      const speedMul = local[li + 3]!;
      const fallVy = -baseFallSpeed * speedMul;
      const vx = windVx * 0.72 * speedMul;
      const vz = windVz * 0.72 * speedMul;

      let lx = local[li]! + vx * dt;
      let ly = local[li + 1]! + fallVy * dt;
      let lz = local[li + 2]! + vz * dt;

      if (ly < 0) ly += RAIN_BOX_Y;
      if (lx > halfXZ) lx -= RAIN_BOX_XZ;
      else if (lx < -halfXZ) lx += RAIN_BOX_XZ;
      if (lz > halfXZ) lz -= RAIN_BOX_XZ;
      else if (lz < -halfXZ) lz += RAIN_BOX_XZ;

      local[li] = lx;
      local[li + 1] = ly;
      local[li + 2] = lz;

      const wx = originX + lx;
      const wy = originY + ly;
      const wz = originZ + lz;

      const pi = i * 6;
      pos[pi] = wx;
      pos[pi + 1] = wy;
      pos[pi + 2] = wz;
      pos[pi + 3] = wx - vx * streakTime;
      pos[pi + 4] = wy - fallVy * streakTime;
      pos[pi + 5] = wz - vz * streakTime;
    }

    const geo = this.rainLines.geometry;
    geo.setDrawRange(0, activeCount * 2);
    const attr = geo.getAttribute('position') as THREE.BufferAttribute;
    attr.needsUpdate = true;

    // Rain streaks gleam crisply under airfield floodlights at night
    this.rainMaterial.opacity = THREE.MathUtils.lerp(0.14, 0.30, intensity) * THREE.MathUtils.lerp(0.85, 1.05, nightFactor);
    this.rainMaterial.color.setHex(nightFactor > 0.45 ? 0x9ec0e6 : 0xbdd0e2);
  }

  private updateSnow(
    dt: number,
    cameraPos: THREE.Vector3,
    weather: WeatherState,
    nightFactor: number,
    active: boolean,
    windVx: number,
    windVz: number,
  ): void {
    this.snowPoints.visible = active;
    if (!active) return;

    const intensity = THREE.MathUtils.clamp(Math.max(weather.precipitation, 0.4), 0.2, 1.0);
    const activeCount = Math.floor(SNOW_COUNT * (0.35 + intensity * 0.65));
    const halfXZ = SNOW_BOX_XZ * 0.5;

    const originX = cameraPos.x;
    const originY = Math.max(0, cameraPos.y - SNOW_BOX_Y * 0.52);
    const originZ = cameraPos.z;

    const local = this.snowLocal;
    const pos = this.snowPositions;
    const t = this.elapsedSec;

    for (let i = 0; i < activeCount; i++) {
      const li = i * 4;
      const phase = local[li + 3]!;
      const swirlX = Math.sin(t * 1.4 + phase) * 2.2;
      const swirlZ = Math.cos(t * 1.2 + phase * 1.3) * 2.2;
      const fallVy = -(4.8 + (phase / (Math.PI * 2)) * 2.6);

      let lx = local[li]! + (windVx * 0.48 + swirlX) * dt;
      let ly = local[li + 1]! + fallVy * dt;
      let lz = local[li + 2]! + (windVz * 0.48 + swirlZ) * dt;

      if (ly < 0) ly += SNOW_BOX_Y;
      if (lx > halfXZ) lx -= SNOW_BOX_XZ;
      else if (lx < -halfXZ) lx += SNOW_BOX_XZ;
      if (lz > halfXZ) lz -= SNOW_BOX_XZ;
      else if (lz < -halfXZ) lz += SNOW_BOX_XZ;

      local[li] = lx;
      local[li + 1] = ly;
      local[li + 2] = lz;

      const pi = i * 3;
      pos[pi] = originX + lx;
      pos[pi + 1] = originY + ly;
      pos[pi + 2] = originZ + lz;
    }

    const geo = this.snowPoints.geometry;
    geo.setDrawRange(0, activeCount);
    const attr = geo.getAttribute('position') as THREE.BufferAttribute;
    attr.needsUpdate = true;

    this.snowMaterial.opacity = THREE.MathUtils.lerp(0.55, 0.9, intensity);
    this.snowMaterial.color.setHex(nightFactor > 0.5 ? 0xc2d4ec : 0xf4f8ff);
  }

  private updateTouchdownSmoke(
    dt: number,
    windVx: number,
    windVz: number,
    nightFactor: number,
  ): void {
    const shade = THREE.MathUtils.lerp(0.94, 0.52, nightFactor);

    for (let i = 0; i < this.smokePool.length; i++) {
      const p = this.smokePool[i]!;
      if (!p.active) continue;

      p.age += dt;
      if (p.age >= p.lifetime) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }

      const t = p.age / p.lifetime;
      // Smooth velocity drag + gentle wind carry
      const drag = Math.exp(-dt * 1.4);
      p.vx *= drag;
      p.vy *= drag;
      p.vz *= drag;

      p.sprite.position.x += (p.vx + windVx * 0.35) * dt;
      p.sprite.position.y += p.vy * dt;
      p.sprite.position.z += (p.vz + windVz * 0.35) * dt;

      const scale = THREE.MathUtils.lerp(p.startScale, p.endScale, Math.pow(t, 0.62));
      p.sprite.scale.set(scale, scale * 0.85, 1);

      // Quick fade-in over first 12% of life, smooth dissipation afterward
      const fadeIn = THREE.MathUtils.clamp(t / 0.12, 0, 1);
      const fadeOut = Math.pow(1.0 - t, 1.5);
      p.sprite.material.opacity = p.peakOpacity * fadeIn * fadeOut;
      p.sprite.material.color.setRGB(shade, shade * 1.01, shade * 1.03);
    }
  }

  public dispose(): void {
    this.scene.remove(this.root);
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
    this.smokePool.length = 0;
  }
}
