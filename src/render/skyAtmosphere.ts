import * as THREE from 'three';
import type { GraphicsPreset, WeatherState } from '../core/types';
import type { ColorGradingParams } from './rendererFactory';
import { DeterministicRng } from '../core/rng';

export interface SkyUpdateParams {
  timeOfDayHours: number;
  weather: WeatherState;
  cameraTarget: THREE.Vector3;
  dt: number;
  cloudsEnabled: boolean;
}

export interface SkyUpdateResult {
  nightFactor: number;
  sunElevationDeg: number;
  grading: ColorGradingParams;
}

interface SkyUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uMoonDir: THREE.IUniform<THREE.Vector3>;
  uZenithColor: THREE.IUniform<THREE.Color>;
  uHorizonColor: THREE.IUniform<THREE.Color>;
  uGroundColor: THREE.IUniform<THREE.Color>;
  uSunColor: THREE.IUniform<THREE.Color>;
  uNightFactor: THREE.IUniform<number>;
  uCloudCover: THREE.IUniform<number>;
  uFogDensity: THREE.IUniform<number>;
  uRainDarken: THREE.IUniform<number>;
  uTime: THREE.IUniform<number>;
}

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uMoonDir;
  uniform vec3 uZenithColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uGroundColor;
  uniform vec3 uSunColor;
  uniform float uNightFactor;
  uniform float uCloudCover;
  uniform float uFogDensity;
  uniform float uRainDarken;
  uniform float uTime;

  varying vec3 vWorldDir;

  float hash31(vec3 p) {
    p = fract(p * vec3(443.8975, 397.2973, 491.1871));
    p += dot(p, p.yxz + 19.19);
    return fract((p.x + p.y) * p.z);
  }

  // Smooth procedural high-altitude cirrus veil
  float valueNoise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
    float b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
    float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
    float d = fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm2(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += a * valueNoise2(p);
      p = rot * p * 2.03 + vec2(17.1, 31.7);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float y = dir.y;
    float upFactor = clamp(y, 0.0, 1.0);

    // Rayleigh-like zenith-to-horizon airmass gradient
    float horizonCurve = pow(1.0 - upFactor, 2.75);
    vec3 skyCol = mix(uZenithColor, uHorizonColor, horizonCurve);

    // Mie forward scattering aureole around the sun
    float sunCos = max(dot(dir, normalize(uSunDir)), 0.0);
    float sunElev = clamp(uSunDir.y, -0.2, 1.0);
    float daylightMask = smoothstep(-0.08, 0.14, sunElev);
    float clearSkyMask = 1.0 - clamp(uCloudCover * 0.72 + uFogDensity * 0.65, 0.0, 0.92);

    float mieWide = pow(sunCos, 6.0) * 0.34 * (1.35 - sunElev * 0.6);
    float mieTight = pow(sunCos, 64.0) * 0.75;
    float sunDisc = smoothstep(0.99935, 0.99978, sunCos) * 4.5;

    skyCol += uSunColor * (mieWide + mieTight + sunDisc) * daylightMask * clearSkyMask;

    // Warm golden horizon scattering band when sun is low
    float goldenFactor = smoothstep(-0.06, 0.08, sunElev) * (1.0 - smoothstep(0.14, 0.42, sunElev));
    float azGlow = pow(sunCos, 2.2) * pow(1.0 - upFactor, 3.6);
    skyCol += vec3(1.0, 0.48, 0.2) * azGlow * goldenFactor * 0.58 * (1.0 - uRainDarken * 0.6);

    // Subtle high-altitude cirrus streaks in the upper dome
    if (y > 0.03) {
      vec2 skyUv = dir.xz / (y + 0.18) * 1.4 + vec2(uTime * 0.004, uTime * 0.0018);
      float cirrus = fbm2(skyUv);
      float cirrusMask = smoothstep(0.52 - uCloudCover * 0.28, 0.85, cirrus) * smoothstep(0.03, 0.25, y);
      vec3 cirrusDay = mix(vec3(0.95, 0.97, 1.0), uSunColor * 1.15, goldenFactor * 0.75);
      vec3 cirrusNight = vec3(0.10, 0.15, 0.24);
      vec3 cirrusCol = mix(cirrusDay, cirrusNight, uNightFactor);
      cirrusCol *= mix(1.0, 0.48, uRainDarken);
      skyCol = mix(skyCol, cirrusCol, cirrusMask * (0.28 + uCloudCover * 0.48));
    }

    // Night sky: twinkling starfield + realistic moon disc & lunar halo
    if (uNightFactor > 0.02 && y > 0.02) {
      float starVis = uNightFactor * (1.0 - clamp(uCloudCover * 0.88 + uFogDensity * 0.8, 0.0, 1.0)) * smoothstep(0.04, 0.28, y);
      if (starVis > 0.01) {
        vec3 starGrid = dir * 320.0;
        vec3 starCell = floor(starGrid);
        vec3 starLocal = fract(starGrid) - 0.5;
        float dotMask = 1.0 - smoothstep(0.08, 0.24, length(starLocal));
        float rnd = hash31(starCell);
        if (rnd > 0.992 && dotMask > 0.01) {
          float twinkle = 0.7 + 0.3 * sin(uTime * 2.4 + rnd * 91.0);
          float brightness = smoothstep(0.992, 0.9995, rnd) * 1.45 * dotMask * twinkle * starVis;
          vec3 starTint = mix(vec3(0.82, 0.9, 1.0), vec3(1.0, 0.93, 0.8), fract(rnd * 37.0));
          skyCol += starTint * brightness;
        }
      }

      // Lunar disc & soft silver corona
      vec3 mDir = normalize(uMoonDir);
      float moonCos = max(dot(dir, mDir), 0.0);
      float moonVis = uNightFactor * smoothstep(-0.05, 0.12, mDir.y) * (1.0 - uCloudCover * 0.75);
      float moonHalo = pow(moonCos, 24.0) * 0.22 + pow(moonCos, 240.0) * 0.55;
      float moonDisc = smoothstep(0.99955, 0.99978, moonCos) * 2.2;
      skyCol += vec3(0.76, 0.84, 0.98) * (moonHalo + moonDisc) * moonVis;

      // Subtle warm airport/city light dome reflected off low clouds on rainy nights
      float bounceGlow = pow(1.0 - upFactor, 3.2) * (0.14 + uCloudCover * 0.36) * uNightFactor;
      skyCol += vec3(0.09, 0.13, 0.22) * bounceGlow;
    }

    // Smooth atmospheric overcast/fog desaturation near horizon
    vec3 hazeCol = mix(uHorizonColor, vec3(dot(uHorizonColor, vec3(0.333))), uCloudCover * 0.35);
    float hazeBlend = smoothstep(0.28, -0.02, y) * clamp(0.18 + uFogDensity * 0.72 + uCloudCover * 0.22, 0.0, 0.96);
    skyCol = mix(skyCol, hazeCol, hazeBlend);

    // Lower hemisphere ground bounce for clean PMREM reflections
    if (y < 0.0) {
      float groundMix = smoothstep(0.0, -0.25, y);
      skyCol = mix(uHorizonColor * 0.82, uGroundColor, groundMix);
    }

    gl_FragColor = vec4(max(skyCol, vec3(0.0)), 1.0);
  }
`;

const CLOUD_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aOffset;
  attribute vec3 aScale;
  attribute float aPhase;

  uniform float uTime;
  uniform vec2 uWindDrift;
  uniform vec2 uWrapOrigin;
  uniform float uWrapSize;

  varying vec2 vUv;
  varying float vPhase;
  varying float vEdgeFade;
  varying vec3 vWorldPos;

  void main() {
    vUv = uv;
    vPhase = aPhase;

    // Wrap cloud centers smoothly around the camera focus target so the sky deck is endless
    vec2 shifted = aOffset.xz + uWindDrift;
    vec2 rel = mod(shifted - uWrapOrigin + uWrapSize * 0.5, uWrapSize) - uWrapSize * 0.5;
    vec3 center = vec3(uWrapOrigin.x + rel.x, aOffset.y, uWrapOrigin.y + rel.y);

    // Distance fade near outer sky boundary to prevent popping
    float distFrac = length(rel) / (uWrapSize * 0.5);
    vEdgeFade = 1.0 - smoothstep(0.68, 0.98, distFrac);

    // Soft sculpted horizontal-tilted volumetric puff billboard
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 up = normalize(mix(vec3(0.0, 1.0, 0.0), camUp, 0.45));

    vec3 worldPos = center + right * (position.x * aScale.x) + up * (position.y * aScale.y);
    vWorldPos = worldPos;

    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`;

const CLOUD_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uCloudLitColor;
  uniform vec3 uCloudShadowColor;
  uniform vec3 uCloudNightGlow;
  uniform float uCloudOpacity;
  uniform float uNightFactor;
  uniform float uTime;

  varying vec2 vUv;
  varying float vPhase;
  varying float vEdgeFade;
  varying vec3 vWorldPos;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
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
    for (int i = 0; i < 4; i++) {
      v += a * noise2(p);
      p = p * 2.05 + vec2(11.3, 7.7);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 centered = vUv * 2.0 - 1.0;
    // Slightly flattened cumulus base, rounded billowing top
    vec2 shaped = vec2(centered.x, centered.y * (centered.y < 0.0 ? 1.35 : 0.95));
    float radial = 1.0 - dot(shaped, shaped);
    if (radial <= 0.0) discard;

    float n = fbm(vUv * 3.4 + vec2(vPhase * 5.7, vPhase * 3.1 + uTime * 0.012));
    float density = smoothstep(0.18, 0.72, radial * 0.85 + (n - 0.35) * 0.55);
    float alpha = density * uCloudOpacity * vEdgeFade;
    if (alpha < 0.01) discard;

    // Height-based self-shadowing (bright tops, darker brooding undersides)
    float topShade = clamp(vUv.y * 0.78 + n * 0.32, 0.0, 1.0);

    // Henyey-Greenstein-inspired backlit sun silver-lining
    vec3 viewDir = normalize(vWorldPos - cameraPosition);
    float forwardScatter = pow(max(dot(viewDir, normalize(uSunDir)), 0.0), 5.0);
    float rimThinness = (1.0 - density * 0.65) * smoothstep(0.05, 0.45, density);
    float silverLining = forwardScatter * rimThinness * (1.0 - uNightFactor);

    vec3 baseCol = mix(uCloudShadowColor, uCloudLitColor, topShade);
    baseCol += uSunColor * silverLining * 0.95;

    // Subtle warm airport bounce glow illuminating cloud bottoms at night
    float undersideMask = 1.0 - smoothstep(0.1, 0.75, vUv.y);
    baseCol += uCloudNightGlow * undersideMask * uNightFactor;

    gl_FragColor = vec4(baseCol, alpha * 0.82);
  }
`;

export class SkyAtmosphereSystem {
  private readonly scene: THREE.Scene;
  private renderer: THREE.WebGLRenderer | null = null;
  private pmremGenerator: THREE.PMREMGenerator | null = null;
  private pmremTarget: THREE.WebGLRenderTarget | null = null;
  private readonly pmremScene: THREE.Scene;
  private readonly pmremDome: THREE.Mesh;

  private readonly skyDome: THREE.Mesh;
  private readonly skyMaterial: THREE.ShaderMaterial;
  private readonly skyUniforms: SkyUniforms;

  private readonly sunLight: THREE.DirectionalLight;
  private readonly fillLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly fog: THREE.FogExp2;

  private readonly cloudMesh: THREE.Mesh;
  private readonly cloudMaterial: THREE.ShaderMaterial;
  private readonly cloudWindDrift = new THREE.Vector2(0, 0);

  private readonly tmpSunDir = new THREE.Vector3();
  private readonly tmpMoonDir = new THREE.Vector3();
  private readonly tmpLightSpace = new THREE.Vector3();
  private readonly tmpLightQuat = new THREE.Quaternion();
  private readonly tmpLightInvQuat = new THREE.Quaternion();
  private readonly tmpForward = new THREE.Vector3(0, 0, -1);
  private readonly tmpZenith = new THREE.Color();
  private readonly tmpHorizon = new THREE.Color();
  private readonly tmpGround = new THREE.Color();
  private readonly tmpSunColor = new THREE.Color();
  private readonly tmpFogColor = new THREE.Color();

  private elapsedSec = 0;
  private lastPmremElev = Number.NaN;
  private lastPmremCloud = Number.NaN;
  private lastPmremRain = Number.NaN;
  private pmremCooldown = 0;
  private shadowFrustumHalf = 285;
  private shadowMapSize = 2048;

  constructor(scene: THREE.Scene, renderer?: THREE.WebGLRenderer | unknown) {
    this.scene = scene;

    // Primary sky shader uniforms
    this.skyUniforms = {
      uSunDir: { value: new THREE.Vector3(0.5, 0.5, 0.5) },
      uMoonDir: { value: new THREE.Vector3(-0.5, 0.5, -0.5) },
      uZenithColor: { value: new THREE.Color(0x1f5ca8) },
      uHorizonColor: { value: new THREE.Color(0xb8d6ee) },
      uGroundColor: { value: new THREE.Color(0x3a424c) },
      uSunColor: { value: new THREE.Color(0xfff4de) },
      uNightFactor: { value: 0.0 },
      uCloudCover: { value: 0.25 },
      uFogDensity: { value: 0.0 },
      uRainDarken: { value: 0.0 },
      uTime: { value: 0.0 },
    };

    this.skyMaterial = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });

    const domeGeo = new THREE.SphereGeometry(2800, 48, 32);
    this.skyDome = new THREE.Mesh(domeGeo, this.skyMaterial);
    this.skyDome.name = 'SkyAtmosphereDome';
    this.skyDome.frustumCulled = false;
    this.skyDome.renderOrder = -100;
    this.scene.add(this.skyDome);

    // Lightweight mirror scene for dynamic PMREM environment baking
    this.pmremScene = new THREE.Scene();
    const pmremGeo = new THREE.SphereGeometry(40, 24, 16);
    this.pmremDome = new THREE.Mesh(pmremGeo, this.skyMaterial);
    this.pmremScene.add(this.pmremDome);

    // Primary directional sun/moon light with high-res shadow frustum
    this.sunLight = new THREE.DirectionalLight(0xfff6e8, 2.8);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(this.shadowMapSize, this.shadowMapSize);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 1400;
    this.sunLight.shadow.camera.left = -this.shadowFrustumHalf;
    this.sunLight.shadow.camera.right = this.shadowFrustumHalf;
    this.sunLight.shadow.camera.top = this.shadowFrustumHalf;
    this.sunLight.shadow.camera.bottom = -this.shadowFrustumHalf;
    this.sunLight.shadow.bias = -0.00035;
    this.sunLight.shadow.normalBias = 0.04;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Cool sky / warm ground Hemisphere bounce
    this.hemiLight = new THREE.HemisphereLight(0x8bb6e6, 0x3b4148, 0.72);
    this.scene.add(this.hemiLight);

    // Soft opposite fill light so shadowed sides of aircraft & terminals keep readable form
    this.fillLight = new THREE.DirectionalLight(0x9ec0e8, 0.42);
    this.fillLight.castShadow = false;
    this.scene.add(this.fillLight);

    // Atmospheric distance fog
    this.fog = new THREE.FogExp2(0xc4d8e8, 0.00032);
    this.scene.fog = this.fog;

    // Volumetric layered instanced cloud deck
    const { mesh, material } = this.buildVolumetricCloudDeck();
    this.cloudMesh = mesh;
    this.cloudMaterial = material;
    this.scene.add(this.cloudMesh);

    if (renderer) {
      this.setRenderer(renderer);
    }
  }

  public setRenderer(renderer: THREE.WebGLRenderer | unknown): void {
    if (renderer instanceof THREE.WebGLRenderer) {
      this.renderer = renderer;
      this.pmremGenerator?.dispose();
      this.pmremGenerator = new THREE.PMREMGenerator(renderer);
      this.pmremGenerator.compileEquirectangularShader();
      // Force initial PMREM bake on next update
      this.lastPmremElev = Number.NaN;
    }
  }

  public setShadowQuality(preset: GraphicsPreset, shadowsEnabled: boolean): void {
    this.sunLight.castShadow = shadowsEnabled;
    const nextSize = preset === 'ultra' ? 4096 : preset === 'high' ? 2048 : 1024;
    if (nextSize !== this.shadowMapSize) {
      this.shadowMapSize = nextSize;
      this.sunLight.shadow.mapSize.set(nextSize, nextSize);
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
    }
  }

  private buildVolumetricCloudDeck(): { mesh: THREE.Mesh; material: THREE.ShaderMaterial } {
    const rng = new DeterministicRng(73109);
    const puffCount = 110;

    const basePlane = new THREE.PlaneGeometry(1, 1);
    const instGeo = new THREE.InstancedBufferGeometry();
    instGeo.index = basePlane.index;
    const posAttr = basePlane.getAttribute('position');
    const uvAttr = basePlane.getAttribute('uv');
    if (posAttr) instGeo.setAttribute('position', posAttr);
    if (uvAttr) instGeo.setAttribute('uv', uvAttr);
    instGeo.instanceCount = puffCount;

    const offsets = new Float32Array(puffCount * 3);
    const scales = new Float32Array(puffCount * 3);
    const phases = new Float32Array(puffCount);

    const wrapSize = 2600;
    // Cluster clouds into multi-puff volumetric formations across lower cumulus & upper altocumulus decks
    const clusterCount = 26;
    let idx = 0;
    for (let c = 0; c < clusterCount && idx < puffCount; c++) {
      const cx = rng.range(-wrapSize * 0.5, wrapSize * 0.5);
      const cz = rng.range(-wrapSize * 0.5, wrapSize * 0.5);
      const isUpperDeck = c >= 18;
      const baseAlt = isUpperDeck ? rng.range(380, 470) : rng.range(220, 325);
      const puffsInCluster = isUpperDeck ? 3 : 5;

      for (let p = 0; p < puffsInCluster && idx < puffCount; p++) {
        const px = cx + rng.range(-120, 120);
        const py = baseAlt + rng.range(-18, 28);
        const pz = cz + rng.range(-120, 120);

        offsets[idx * 3] = px;
        offsets[idx * 3 + 1] = py;
        offsets[idx * 3 + 2] = pz;

        const width = isUpperDeck ? rng.range(260, 440) : rng.range(180, 340);
        const height = width * rng.range(0.36, 0.56);
        scales[idx * 3] = width;
        scales[idx * 3 + 1] = height;
        scales[idx * 3 + 2] = 1;

        phases[idx] = rng.next() * 10.0;
        idx++;
      }
    }

    instGeo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 3));
    instGeo.setAttribute('aScale', new THREE.InstancedBufferAttribute(scales, 3));
    instGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uWindDrift: { value: new THREE.Vector2(0, 0) },
        uWrapOrigin: { value: new THREE.Vector2(0, 0) },
        uWrapSize: { value: wrapSize },
        uSunDir: { value: new THREE.Vector3(0.5, 0.5, 0.5) },
        uSunColor: { value: new THREE.Color(0xfff4de) },
        uCloudLitColor: { value: new THREE.Color(0xffffff) },
        uCloudShadowColor: { value: new THREE.Color(0x889cb4) },
        uCloudNightGlow: { value: new THREE.Color(0x27354c) },
        uCloudOpacity: { value: 0.45 },
        uNightFactor: { value: 0.0 },
      },
      vertexShader: CLOUD_VERTEX_SHADER,
      fragmentShader: CLOUD_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      fog: false,
    });

    const mesh = new THREE.Mesh(instGeo, material);
    mesh.name = 'VolumetricCloudDeck';
    mesh.frustumCulled = false;
    mesh.renderOrder = -40;
    return { mesh, material };
  }

  public update(params: SkyUpdateParams): SkyUpdateResult {
    const { timeOfDayHours, weather, cameraTarget, dt, cloudsEnabled } = params;
    const safeDt = Math.min(Math.max(dt, 0), 0.25);
    this.elapsedSec += safeDt;

    // Normalize 0..24 hour cycle
    const hour = ((timeOfDayHours % 24) + 24) % 24;

    // Solar geometry calibrated to Art Bible reference times:
    // 06:15 -> ~11° dawn, 13:00 -> ~62° noon, 18:45 -> ~8° sunset, 22:30 -> -29° night
    const solarAngleRad = ((hour - 12.45) / 24) * Math.PI * 2;
    const sunElevationDeg = 13.5 + 49.0 * Math.cos(solarAngleRad);
    const sunElevRad = THREE.MathUtils.degToRad(sunElevationDeg);
    // East (+X) at sunrise -> South (+Z) at noon -> West (-X) at sunset
    const sunAzimuthRad = Math.PI * 0.5 + solarAngleRad;

    const cosElev = Math.cos(sunElevRad);
    this.tmpSunDir
      .set(
        Math.cos(sunAzimuthRad) * cosElev,
        Math.sin(sunElevRad),
        Math.sin(sunAzimuthRad) * cosElev,
      )
      .normalize();

    // Moon trails roughly opposite the sun, slightly tilted so it rides cleanly across night sky
    this.tmpMoonDir
      .set(-this.tmpSunDir.x * 0.85, Math.max(-this.tmpSunDir.y * 0.85, -0.35), -this.tmpSunDir.z * 0.7 + 0.25)
      .normalize();

    const nightFactor = THREE.MathUtils.clamp(
      THREE.MathUtils.smoothstep(-sunElevationDeg, -2.5, 11.5),
      0,
      1,
    );
    const goldenFactor =
      THREE.MathUtils.smoothstep(sunElevationDeg, -5, 5) *
      (1.0 - THREE.MathUtils.smoothstep(sunElevationDeg, 12, 32));
    const dayFactor = THREE.MathUtils.smoothstep(sunElevationDeg, 10, 34);
    const isMorning = hour < 12.5;

    const rainIntensity =
      weather.type === 'rain' || weather.type === 'storm'
        ? Math.max(0.45, weather.precipitation)
        : weather.type === 'snow'
          ? Math.max(0.25, weather.precipitation * 0.7)
          : weather.precipitation * 0.5;

    const stormFactor = weather.type === 'storm' ? 1.0 : 0.0;
    const fogFactor =
      weather.type === 'fog'
        ? 0.92
        : THREE.MathUtils.clamp(1.0 - (weather.visibilityM - 400) / 8000, 0, 0.75);
    const rainDarken = THREE.MathUtils.clamp(
      rainIntensity * 0.65 + stormFactor * 0.28 + weather.cloudCover * 0.16,
      0,
      0.95,
    );

    // Sky palette blending across Dawn / Midday / Golden Sunset / Deep Night
    const zenithNight = new THREE.Color(0x050a14);
    const zenithDawn = new THREE.Color(0x3a6496);
    const zenithSunset = new THREE.Color(0x213a68);
    const zenithDay = new THREE.Color(0x1b58a6);

    const horizonNight = new THREE.Color(0x0d182b);
    const horizonDawn = new THREE.Color(0xf0a46c);
    const horizonSunset = new THREE.Color(0xff843d);
    const horizonDay = new THREE.Color(0xb9d7ef);

    const twilightZenith = isMorning ? zenithDawn : zenithSunset;
    const twilightHorizon = isMorning ? horizonDawn : horizonSunset;

    this.tmpZenith
      .copy(zenithNight)
      .lerp(twilightZenith, Math.max(goldenFactor, dayFactor))
      .lerp(zenithDay, dayFactor);

    this.tmpHorizon
      .copy(horizonNight)
      .lerp(twilightHorizon, Math.max(goldenFactor, dayFactor))
      .lerp(horizonDay, dayFactor);

    // Desaturate/darken sky under heavy cloud cover, rain, storm, or fog
    const overcastDay = new THREE.Color(weather.type === 'storm' ? 0x2b3645 : 0x798796);
    const overcastNight = new THREE.Color(0x0b1220);
    const overcastTarget = overcastDay.clone().lerp(overcastNight, nightFactor);
    const overcastMix = THREE.MathUtils.clamp(
      weather.cloudCover * 0.45 + rainIntensity * 0.35 + stormFactor * 0.25,
      0,
      0.88,
    );
    this.tmpZenith.lerp(overcastTarget, overcastMix);
    this.tmpHorizon.lerp(overcastTarget.clone().multiplyScalar(1.18), overcastMix * 0.85);

    if (weather.type === 'fog') {
      const fogTint = new THREE.Color(0xbac4ce).lerp(new THREE.Color(0x182334), nightFactor);
      this.tmpHorizon.lerp(fogTint, 0.72);
      this.tmpZenith.lerp(fogTint, 0.42);
    }

    this.tmpGround.setHex(0x2e353d).lerp(new THREE.Color(0x080c14), nightFactor);

    // Sun color from fiery sunset / peach dawn to crisp midday white
    const sunDawn = new THREE.Color(0xffad66);
    const sunSunset = new THREE.Color(0xff8a42);
    const sunNoon = new THREE.Color(0xfff8ee);
    this.tmpSunColor
      .copy(isMorning ? sunDawn : sunSunset)
      .lerp(sunNoon, dayFactor);

    // Update sky dome uniforms
    this.skyUniforms.uSunDir.value.copy(this.tmpSunDir);
    this.skyUniforms.uMoonDir.value.copy(this.tmpMoonDir);
    this.skyUniforms.uZenithColor.value.copy(this.tmpZenith);
    this.skyUniforms.uHorizonColor.value.copy(this.tmpHorizon);
    this.skyUniforms.uGroundColor.value.copy(this.tmpGround);
    this.skyUniforms.uSunColor.value.copy(this.tmpSunColor);
    this.skyUniforms.uNightFactor.value = nightFactor;
    this.skyUniforms.uCloudCover.value = weather.cloudCover;
    this.skyUniforms.uFogDensity.value = fogFactor;
    this.skyUniforms.uRainDarken.value = rainDarken;
    this.skyUniforms.uTime.value = this.elapsedSec;

    // Keep sky dome centered on camera target so horizon never shifts
    this.skyDome.position.set(cameraTarget.x, 0, cameraTarget.z);

    // Update primary directional light (Sun by day, Moon by night) with texel-snapped shadow stabilization
    const usingMoon = sunElevationDeg < -3.0;
    const activeDir = usingMoon ? this.tmpMoonDir : this.tmpSunDir;
    const clampedDirY = Math.max(activeDir.y, 0.14);
    const lightDir = new THREE.Vector3(activeDir.x, clampedDirY, activeDir.z).normalize();

    this.applyTexelSnappedShadowLight(lightDir, cameraTarget);

    if (usingMoon) {
      this.sunLight.color.setHex(0x7aa0d8);
      const moonStrength = THREE.MathUtils.clamp(0.42 * (1.0 - rainDarken * 0.45), 0.16, 0.48);
      this.sunLight.intensity = moonStrength;
    } else {
      this.sunLight.color.copy(this.tmpSunColor);
      const elevAtten = THREE.MathUtils.smoothstep(sunElevationDeg, -3, 18);
      const weatherAtten = 1.0 - weather.cloudCover * 0.42 - rainIntensity * 0.38 - stormFactor * 0.18;
      const baseSunIntensity = THREE.MathUtils.lerp(1.75, 3.15, dayFactor);
      this.sunLight.intensity = Math.max(0.22, baseSunIntensity * elevAtten * Math.max(0.22, weatherAtten));
    }

    // Secondary hemisphere & fill bounce lights
    const hemiSky = this.tmpZenith.clone().lerp(this.tmpHorizon, 0.45);
    const hemiGround = new THREE.Color(0x4c4842).lerp(new THREE.Color(0x111824), nightFactor);
    this.hemiLight.color.copy(hemiSky);
    this.hemiLight.groundColor.copy(hemiGround);
    this.hemiLight.intensity = THREE.MathUtils.lerp(0.82, 0.34, nightFactor) * (1.0 - stormFactor * 0.25);

    this.fillLight.position.set(
      cameraTarget.x - lightDir.x * 240,
      150,
      cameraTarget.z - lightDir.z * 240,
    );
    this.fillLight.color.copy(this.tmpHorizon).lerp(new THREE.Color(0x44689c), nightFactor * 0.7);
    this.fillLight.intensity = THREE.MathUtils.lerp(0.42, 0.18, nightFactor);

    // Dynamic exponential atmospheric fog matched to horizon
    this.tmpFogColor.copy(this.tmpHorizon);
    if (isMorning && goldenFactor > 0.2 && weather.type === 'clear') {
      this.tmpFogColor.lerp(new THREE.Color(0xe8c6a8), 0.35);
    }
    this.fog.color.copy(this.tmpFogColor);

    let targetFogDensity = 0.00024;
    if (weather.type === 'partly_cloudy') targetFogDensity = 0.00032;
    else if (weather.type === 'overcast') targetFogDensity = 0.00046;
    else if (weather.type === 'rain') targetFogDensity = 0.00072 + weather.precipitation * 0.0003;
    else if (weather.type === 'storm') targetFogDensity = 0.00095 + weather.precipitation * 0.00035;
    else if (weather.type === 'snow') targetFogDensity = 0.00088 + weather.precipitation * 0.00035;
    else if (weather.type === 'fog') {
      const visScale = THREE.MathUtils.clamp(1.0 - (weather.visibilityM - 150) / 2500, 0.25, 1.0);
      targetFogDensity = 0.0014 + visScale * 0.0014;
    }
    if (isMorning && goldenFactor > 0.3) {
      targetFogDensity += 0.00014;
    }
    this.fog.density = targetFogDensity;

    // Volumetric clouds drift + lighting
    this.updateClouds(safeDt, weather, cameraTarget, cloudsEnabled, nightFactor, goldenFactor, rainDarken);

    // Dynamic PMREM environment map rebake at key elevation / weather deltas
    this.maybeUpdatePmrem(safeDt, sunElevationDeg, weather.cloudCover, rainDarken);

    // Compute cinematic color grading parameters for post-processing
    const warmth = THREE.MathUtils.clamp(
      goldenFactor * (isMorning ? 0.52 : 0.78) - nightFactor * 0.28 - rainDarken * 0.22,
      -0.45,
      0.85,
    );
    const contrast = THREE.MathUtils.lerp(1.04, 1.08, goldenFactor) + nightFactor * 0.03;
    const saturation = THREE.MathUtils.clamp(
      1.04 + goldenFactor * 0.1 - rainDarken * 0.16 - fogFactor * 0.12,
      0.78,
      1.16,
    );
    const exposure = THREE.MathUtils.lerp(1.06, 0.94, nightFactor) * (1.0 - stormFactor * 0.08);

    return {
      nightFactor,
      sunElevationDeg,
      grading: {
        warmth,
        contrast,
        saturation,
        rainDarken,
        exposure,
      },
    };
  }

  private applyTexelSnappedShadowLight(lightDir: THREE.Vector3, target: THREE.Vector3): void {
    const dist = 560;
    const frustumWorldWidth = this.shadowFrustumHalf * 2;
    const texelSize = frustumWorldWidth / Math.max(1, this.shadowMapSize);

    // Build orientation aligning -Z with light direction (toward target)
    const lookDir = lightDir.clone().negate();
    this.tmpLightQuat.setFromUnitVectors(this.tmpForward, lookDir);
    this.tmpLightInvQuat.copy(this.tmpLightQuat).invert();

    // Transform target into light space, snap X/Y to exact shadow-map texel increments
    this.tmpLightSpace.set(target.x, 0, target.z).applyQuaternion(this.tmpLightInvQuat);
    this.tmpLightSpace.x = Math.floor(this.tmpLightSpace.x / texelSize) * texelSize;
    this.tmpLightSpace.y = Math.floor(this.tmpLightSpace.y / texelSize) * texelSize;
    this.tmpLightSpace.applyQuaternion(this.tmpLightQuat);

    this.sunLight.target.position.copy(this.tmpLightSpace);
    this.sunLight.position
      .copy(this.tmpLightSpace)
      .addScaledVector(lightDir, dist);
    this.sunLight.target.updateMatrixWorld();
  }

  private updateClouds(
    dt: number,
    weather: WeatherState,
    cameraTarget: THREE.Vector3,
    cloudsEnabled: boolean,
    nightFactor: number,
    goldenFactor: number,
    rainDarken: number,
  ): void {
    const effectiveCover = cloudsEnabled ? weather.cloudCover : 0;
    this.cloudMesh.visible = cloudsEnabled && effectiveCover > 0.04;
    if (!this.cloudMesh.visible) return;

    // Wind blows FROM windDirDeg, so clouds drift in the opposite vector
    const windToRad = THREE.MathUtils.degToRad((weather.windDirDeg + 180) % 360);
    const windMs = Math.max(2.5, weather.windSpeedKt * 0.5144);
    this.cloudWindDrift.x += Math.sin(windToRad) * windMs * dt * 1.15;
    this.cloudWindDrift.y += Math.cos(windToRad) * windMs * dt * 1.15;

    const u = this.cloudMaterial.uniforms;
    if (u.uTime) u.uTime.value = this.elapsedSec;
    if (u.uWindDrift) (u.uWindDrift.value as THREE.Vector2).copy(this.cloudWindDrift);
    if (u.uWrapOrigin) (u.uWrapOrigin.value as THREE.Vector2).set(cameraTarget.x, cameraTarget.z);
    if (u.uSunDir) (u.uSunDir.value as THREE.Vector3).copy(this.tmpSunDir);
    if (u.uSunColor) (u.uSunColor.value as THREE.Color).copy(this.tmpSunColor);

    const litDay = new THREE.Color(0xf8fbff)
      .lerp(new THREE.Color(0xffbe88), goldenFactor * 0.72)
      .lerp(new THREE.Color(0x525d6d), rainDarken * 0.78);
    const litNight = new THREE.Color(0x1b2638);
    const shadowDay = new THREE.Color(0x7c93b0)
      .lerp(new THREE.Color(0x6b4c5e), goldenFactor * 0.65)
      .lerp(new THREE.Color(0x27303d), rainDarken * 0.82);
    const shadowNight = new THREE.Color(0x0a101b);

    if (u.uCloudLitColor) {
      (u.uCloudLitColor.value as THREE.Color).copy(litDay).lerp(litNight, nightFactor);
    }
    if (u.uCloudShadowColor) {
      (u.uCloudShadowColor.value as THREE.Color).copy(shadowDay).lerp(shadowNight, nightFactor);
    }
    if (u.uCloudNightGlow) {
      (u.uCloudNightGlow.value as THREE.Color).setHex(rainDarken > 0.3 ? 0x2f3b52 : 0x1c283d);
    }
    if (u.uCloudOpacity) {
      u.uCloudOpacity.value = THREE.MathUtils.clamp(effectiveCover * 0.92, 0.08, 0.92);
    }
    if (u.uNightFactor) {
      u.uNightFactor.value = nightFactor;
    }
  }

  private maybeUpdatePmrem(
    dt: number,
    sunElevationDeg: number,
    cloudCover: number,
    rainDarken: number,
  ): void {
    if (!this.pmremGenerator || !this.renderer) return;
    this.pmremCooldown = Math.max(0, this.pmremCooldown - dt);

    const needsInitial = Number.isNaN(this.lastPmremElev);
    const elevDelta = needsInitial ? 999 : Math.abs(sunElevationDeg - this.lastPmremElev);
    const cloudDelta = needsInitial ? 999 : Math.abs(cloudCover - this.lastPmremCloud);
    const rainDelta = needsInitial ? 999 : Math.abs(rainDarken - this.lastPmremRain);

    if (needsInitial || (this.pmremCooldown <= 0 && (elevDelta >= 3.2 || cloudDelta >= 0.16 || rainDelta >= 0.16))) {
      const nextTarget = this.pmremGenerator.fromScene(this.pmremScene, 0.02);
      if (this.pmremTarget) {
        this.pmremTarget.dispose();
      }
      this.pmremTarget = nextTarget;
      this.scene.environment = nextTarget.texture;
      this.lastPmremElev = sunElevationDeg;
      this.lastPmremCloud = cloudCover;
      this.lastPmremRain = rainDarken;
      this.pmremCooldown = 0.4;
    }
  }

  public dispose(): void {
    this.scene.remove(this.skyDome);
    this.scene.remove(this.cloudMesh);
    this.scene.remove(this.sunLight);
    this.scene.remove(this.sunLight.target);
    this.scene.remove(this.fillLight);
    this.scene.remove(this.hemiLight);

    if (this.scene.fog === this.fog) {
      this.scene.fog = null;
    }
    if (this.pmremTarget) {
      if (this.scene.environment === this.pmremTarget.texture) {
        this.scene.environment = null;
      }
      this.pmremTarget.dispose();
      this.pmremTarget = null;
    }

    this.skyDome.geometry.dispose();
    this.pmremDome.geometry.dispose();
    this.skyMaterial.dispose();
    this.cloudMesh.geometry.dispose();
    this.cloudMaterial.dispose();
    this.sunLight.shadow.map?.dispose();
    this.pmremGenerator?.dispose();
  }
}
