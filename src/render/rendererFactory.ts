import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { WebGPURenderer, MeshStandardNodeMaterial } from 'three/webgpu';
import {
  color,
  cos,
  float,
  mix,
  sin,
  smoothstep,
  time,
  uniform,
  uv,
} from 'three/tsl';
import type { GraphicsSettings, PhotoModeState } from '../core/types';

export interface ColorGradingParams {
  warmth: number;
  contrast: number;
  saturation: number;
  rainDarken: number;
  exposure: number;
}

export interface RenderStats {
  drawCalls: number;
  triangles: number;
  textures: number;
  geometries: number;
}

export interface RenderBackend {
  backendType: 'webgpu' | 'webgl2';
  renderer: THREE.WebGLRenderer | unknown;
  domElement: HTMLCanvasElement;
  render(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    photoState: PhotoModeState,
    graphics: GraphicsSettings,
  ): void;
  resize(width: number, height: number): void;
  applyGraphicsSettings(graphics: GraphicsSettings): void;
  setColorGrading(params: ColorGradingParams): void;
  getStats(): RenderStats;
  dispose(): void;
  captureDataUrl(): string;
}

export interface TslWetRunwayHandle {
  material: MeshStandardNodeMaterial;
  setWetness(wetness: number): void;
  setSnow(snow: number): void;
  setWindSpeed(windKt: number): void;
  dispose(): void;
}

export interface TslWetRunwayOptions {
  baseColor?: number;
  wetColor?: number;
  snowColor?: number;
  dryRoughness?: number;
  wetRoughness?: number;
}

/**
 * Creates a physically-based TSL NodeMaterial for wet/snowy asphalt runways when
 * running on the WebGPU backend. Dynamically modulates albedo and roughness with
 * procedural puddles, wind-driven micro-ripples, and snow accumulation.
 */
export function createTslWetRunwayMaterial(
  options: TslWetRunwayOptions = {},
): TslWetRunwayHandle {
  const baseHex = options.baseColor ?? 0x2e3238;
  const wetHex = options.wetColor ?? 0x16191f;
  const snowHex = options.snowColor ?? 0xe8eff7;
  const dryRough = options.dryRoughness ?? 0.78;
  const wetRough = options.wetRoughness ?? 0.06;

  const uWetness = uniform(0.0);
  const uSnow = uniform(0.0);
  const uWind = uniform(0.2);

  const uvCoord = uv();
  // Multi-frequency procedural puddle variation across runway UVs
  const p1 = sin(uvCoord.x.mul(17.3).add(uvCoord.y.mul(9.7)));
  const p2 = cos(uvCoord.x.mul(31.1).sub(uvCoord.y.mul(23.9)));
  const p3 = sin(uvCoord.x.mul(6.4).add(uvCoord.y.mul(14.2)));
  const puddleNoise = p1.mul(0.45).add(p2.mul(0.35)).add(p3.mul(0.2)).mul(0.5).add(0.5);

  const puddleMask = smoothstep(
    float(0.68).sub(uWetness.mul(0.55)),
    float(0.88).sub(uWetness.mul(0.45)),
    puddleNoise,
  ).mul(uWetness);

  // Subtle wind-animated ripple modulation inside puddles
  const ripplePhase = uvCoord.x.mul(180.0).add(uvCoord.y.mul(140.0)).add(time.mul(uWind.mul(4.0).add(1.5)));
  const rippleMod = sin(ripplePhase).mul(0.015).mul(puddleMask);

  const dryCol = color(baseHex);
  const wetCol = color(wetHex);
  const snowCol = color(snowHex);

  const asphaltCol = mix(dryCol, wetCol, uWetness.mul(0.55).add(puddleMask.mul(0.35)));
  const snowMask = smoothstep(float(0.22), float(0.75), uSnow.sub(puddleNoise.mul(0.25)));

  const material = new MeshStandardNodeMaterial();
  material.colorNode = mix(asphaltCol, snowCol, snowMask);
  const baseRoughNode = mix(float(dryRough), float(wetRough), puddleMask.max(uWetness.mul(0.55)));
  material.roughnessNode = mix(baseRoughNode.add(rippleMod), float(0.62), snowMask);
  material.metalnessNode = mix(float(0.02), float(0.14), puddleMask);

  return {
    material,
    setWetness(wetness: number): void {
      uWetness.value = THREE.MathUtils.clamp(wetness, 0, 1);
    },
    setSnow(snow: number): void {
      uSnow.value = THREE.MathUtils.clamp(snow, 0, 1);
    },
    setWindSpeed(windKt: number): void {
      uWind.value = THREE.MathUtils.clamp(windKt / 40, 0, 1.5);
    },
    dispose(): void {
      material.dispose();
    },
  };
}

interface GpuAdapterLike {
  isFallbackAdapter?: boolean;
  requestDevice(): Promise<{ destroy?: () => void }>;
}

interface NavigatorGpuLike {
  requestAdapter(options?: { powerPreference?: 'high-performance' | 'low-power' }): Promise<GpuAdapterLike | null>;
}

function getNavigatorGpu(): NavigatorGpuLike | null {
  if (typeof navigator === 'undefined') return null;
  const candidate = (navigator as unknown as { gpu?: NavigatorGpuLike }).gpu;
  return candidate && typeof candidate.requestAdapter === 'function' ? candidate : null;
}

/**
 * Probes for a hardware-capable WebGPU adapter & device before touching the canvas,
 * preventing broken context locks in headless/software environments.
 */
async function hasUsableHardwareWebGpu(): Promise<boolean> {
  const gpu = getNavigatorGpu();
  if (!gpu) return false;
  try {
    const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter || adapter.isFallbackAdapter) {
      return false;
    }
    const device = await adapter.requestDevice();
    if (device && typeof device.destroy === 'function') {
      device.destroy();
    }
    return true;
  } catch {
    return false;
  }
}

const DEFAULT_GRADING: ColorGradingParams = {
  warmth: 0.0,
  contrast: 1.04,
  saturation: 1.03,
  rainDarken: 0.0,
  exposure: 1.05,
};

/**
 * Custom full-screen cinematic grading, subtle vignette, and Photo Mode
 * Tilt-Shift / Depth-of-Field blur pass operating in linear HDR space prior to OutputPass.
 */
const CinematicGradeAndPhotoShader = {
  name: 'CinematicGradeAndPhotoShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uWarmth: { value: 0.0 },
    uContrast: { value: 1.04 },
    uSaturation: { value: 1.03 },
    uRainDarken: { value: 0.0 },
    uVignette: { value: 0.24 },
    uDofEnabled: { value: 0.0 },
    uFocusBand: { value: 0.5 },
    uAperture: { value: 0.0 },
    uTiltShift: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uWarmth;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uRainDarken;
    uniform float uVignette;
    uniform float uDofEnabled;
    uniform float uFocusBand;
    uniform float uAperture;
    uniform float uTiltShift;

    varying vec2 vUv;

    vec3 sampleBokeh(vec2 uv, float radiusPx) {
      vec2 texel = radiusPx / max(uResolution, vec2(1.0));
      vec3 acc = texture2D(tDiffuse, uv).rgb * 0.16;
      // 12-tap dual-ring circular bokeh kernel
      const float ANG_STEP = 1.04719755; // 60 deg
      for (int i = 0; i < 6; i++) {
        float a = float(i) * ANG_STEP;
        vec2 dir1 = vec2(cos(a), sin(a)) * 0.55;
        vec2 dir2 = vec2(cos(a + 0.52359877), sin(a + 0.52359877));
        acc += texture2D(tDiffuse, clamp(uv + dir1 * texel, 0.001, 0.999)).rgb * 0.08;
        acc += texture2D(tDiffuse, clamp(uv + dir2 * texel, 0.001, 0.999)).rgb * 0.06;
      }
      return acc;
    }

    void main() {
      vec4 baseSample = texture2D(tDiffuse, vUv);
      vec3 col = baseSample.rgb;

      // Photo Mode Depth-of-Field / Tilt-Shift optical focus band
      if (uDofEnabled > 0.5) {
        float focusY = clamp(uFocusBand, 0.15, 0.85);
        float verticalDist = abs(vUv.y - focusY);
        float radialDist = length((vUv - vec2(0.5, focusY)) * vec2(0.65, 1.0));
        float cocDist = mix(radialDist, verticalDist, clamp(uTiltShift, 0.0, 1.0));
        float blurFactor = smoothstep(0.08, 0.44, cocDist) * clamp(uAperture, 0.0, 1.0);
        if (blurFactor > 0.01) {
          float radiusPx = blurFactor * 9.5;
          col = sampleBokeh(vUv, radiusPx);
        }
      }

      // Atmospheric rain darkening with slight cool slate cast
      col *= mix(1.0, 0.84, clamp(uRainDarken, 0.0, 1.0));
      col = mix(col, col * vec3(0.92, 0.96, 1.06), clamp(uRainDarken * 0.5, 0.0, 0.5));

      // Split-tone cinematic warmth (golden highlights, subtle cool shadows)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 warmTint = vec3(1.0 + uWarmth * 0.16, 1.0 + uWarmth * 0.04, 1.0 - uWarmth * 0.14);
      vec3 shadowTint = vec3(1.0 - uWarmth * 0.06, 1.0, 1.0 + uWarmth * 0.08);
      col *= mix(shadowTint, warmTint, smoothstep(0.08, 0.75, luma));

      // Filmic saturation
      float postLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(postLuma), col, uSaturation);

      // Gentle S-curve contrast around mid-grey in linear space
      col = max(col, vec3(0.0));
      col = pow(col / 0.18, vec3(uContrast)) * 0.18;

      // Subtle optical lens vignette
      vec2 centered = vUv * 2.0 - 1.0;
      float vig = 1.0 - dot(centered, centered) * uVignette;
      col *= clamp(vig, 0.62, 1.0);

      gl_FragColor = vec4(max(col, vec3(0.0)), baseSample.a);
    }
  `,
};

function createWebGl2Backend(
  canvas: HTMLCanvasElement,
  initialGraphics: GraphicsSettings,
): RenderBackend {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });

  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = DEFAULT_GRADING.exposure;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = initialGraphics.shadows;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  let currentWidth = Math.max(1, canvas.clientWidth || window.innerWidth || 1280);
  let currentHeight = Math.max(1, canvas.clientHeight || window.innerHeight || 720);
  let currentGraphics: GraphicsSettings = { ...initialGraphics };
  let currentGrading: ColorGradingParams = { ...DEFAULT_GRADING };

  const applyPixelRatio = (cap: number): void => {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    renderer.setPixelRatio(Math.min(dpr, Math.max(0.5, cap)));
  };

  applyPixelRatio(currentGraphics.pixelRatioCap);
  renderer.setSize(currentWidth, currentHeight, false);

  let composer: EffectComposer | null = null;
  let renderPass: RenderPass | null = null;
  let gtaoPass: GTAOPass | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let gradePass: ShaderPass | null = null;
  let outputPass: OutputPass | null = null;
  let composerTarget: THREE.WebGLRenderTarget | null = null;

  const syncPassToggles = (): void => {
    if (!composer || !bloomPass || !gtaoPass) return;
    const allowAo =
      currentGraphics.ao &&
      (currentGraphics.preset === 'high' || currentGraphics.preset === 'ultra');
    gtaoPass.enabled = allowAo;
    bloomPass.enabled = currentGraphics.bloom;
  };

  const syncGradeUniforms = (): void => {
    renderer.toneMappingExposure = currentGrading.exposure;
    if (!gradePass) return;
    const u = gradePass.uniforms;
    if (u.uWarmth) u.uWarmth.value = currentGrading.warmth;
    if (u.uContrast) u.uContrast.value = currentGrading.contrast;
    if (u.uSaturation) u.uSaturation.value = currentGrading.saturation;
    if (u.uRainDarken) u.uRainDarken.value = currentGrading.rainDarken;
  };

  const glCtx = renderer.getContext();
  const debugExt = glCtx.getExtension('WEBGL_debug_renderer_info');
  const glRendererStr = String(
    (debugExt ? glCtx.getParameter(debugExt.UNMASKED_RENDERER_WEBGL) : glCtx.getParameter(glCtx.RENDERER)) ?? '',
  );
  const isSoftwareRasterizer = /swiftshader|llvmpipe|software|mesa offscreen/i.test(glRendererStr);

  const ensureComposer = (scene: THREE.Scene, camera: THREE.PerspectiveCamera): void => {
    if (composer && renderPass) {
      renderPass.scene = scene;
      renderPass.camera = camera;
      if (gtaoPass) {
        gtaoPass.scene = scene;
        gtaoPass.camera = camera;
      }
      return;
    }

    const pr = isSoftwareRasterizer ? 1.0 : renderer.getPixelRatio();
    if (isSoftwareRasterizer) renderer.setPixelRatio(1.0);
    const rtWidth = Math.max(1, Math.floor(currentWidth * pr));
    const rtHeight = Math.max(1, Math.floor(currentHeight * pr));

    composerTarget = new THREE.WebGLRenderTarget(rtWidth, rtHeight, {
      type: THREE.HalfFloatType,
      samples: currentGraphics.preset === 'low' || isSoftwareRasterizer ? 0 : 2,
    });

    composer = new EffectComposer(renderer, composerTarget);
    composer.setPixelRatio(pr);
    composer.setSize(currentWidth, currentHeight);

    renderPass = new RenderPass(scene, camera);
    composer.addPass(renderPass);

    if (!isSoftwareRasterizer) {
      gtaoPass = new GTAOPass(scene, camera, currentWidth, currentHeight);
      gtaoPass.output = GTAOPass.OUTPUT.Default;
      gtaoPass.blendIntensity = 0.48;
      gtaoPass.updateGtaoMaterial({
        radius: 0.9,
        distanceExponent: 1.8,
        thickness: 2.2,
        scale: 1.0,
        samples: 12,
        distanceFallOff: 0.9,
      });
      gtaoPass.updatePdMaterial({
        lumaPhi: 8,
        depthPhi: 2,
        normalPhi: 3,
        radius: 3,
        radiusExponent: 1,
        rings: 2,
        samples: 8,
      });
      composer.addPass(gtaoPass);
    }

    // Delicate bloom threshold so runway/apron lights and sun glints glow without washing out tarmac or roofs
    const bloomRes = isSoftwareRasterizer
      ? new THREE.Vector2(Math.floor(currentWidth * 0.5), Math.floor(currentHeight * 0.5))
      : new THREE.Vector2(currentWidth, currentHeight);
    bloomPass = new UnrealBloomPass(
      bloomRes,
      0.25,
      0.38,
      1.12,
    );
    composer.addPass(bloomPass);

    gradePass = new ShaderPass(CinematicGradeAndPhotoShader);
    if (gradePass.uniforms.uResolution) {
      (gradePass.uniforms.uResolution.value as THREE.Vector2).set(rtWidth, rtHeight);
    }
    composer.addPass(gradePass);

    outputPass = new OutputPass();
    composer.addPass(outputPass);

    syncPassToggles();
    syncGradeUniforms();
  };

  return {
    backendType: 'webgl2',
    renderer,
    domElement: renderer.domElement,

    render(
      scene: THREE.Scene,
      camera: THREE.PerspectiveCamera,
      photoState: PhotoModeState,
      graphics: GraphicsSettings,
    ): void {
      if (
        graphics.preset !== currentGraphics.preset ||
        graphics.shadows !== currentGraphics.shadows ||
        graphics.bloom !== currentGraphics.bloom ||
        graphics.ao !== currentGraphics.ao ||
        graphics.pixelRatioCap !== currentGraphics.pixelRatioCap
      ) {
        this.applyGraphicsSettings(graphics);
      }

      renderer.info.autoReset = false;
      renderer.info.reset();

      // Fast direct path on Low preset when no post effects or photo DoF are active
      const photoDofActive = photoState.active && photoState.dofEnabled;
      if (
        currentGraphics.preset === 'low' &&
        !currentGraphics.bloom &&
        !currentGraphics.ao &&
        !photoDofActive
      ) {
        renderer.toneMappingExposure = currentGrading.exposure;
        renderer.render(scene, camera);
        return;
      }

      ensureComposer(scene, camera);

      if (gradePass) {
        const u = gradePass.uniforms;
        if (u.uDofEnabled) u.uDofEnabled.value = photoDofActive ? 1.0 : 0.0;
        if (u.uFocusBand) {
          // Map photoState.dofFocus (typically 0..1 or distance meters) cleanly into [0.2, 0.8]
          const normalizedFocus =
            photoState.dofFocus > 1.0
              ? THREE.MathUtils.clamp((photoState.dofFocus - 30) / 350, 0.2, 0.8)
              : THREE.MathUtils.clamp(photoState.dofFocus, 0.2, 0.8);
          u.uFocusBand.value = normalizedFocus;
        }
        if (u.uAperture) {
          u.uAperture.value = THREE.MathUtils.clamp(photoState.dofAperture, 0.0, 1.0);
        }
        if (u.uTiltShift) {
          u.uTiltShift.value = THREE.MathUtils.clamp(photoState.tiltShift, 0.0, 1.0);
        }
        if (u.uVignette) {
          u.uVignette.value = photoState.active ? 0.34 : 0.22;
        }
      }

      composer!.render();
    },

    resize(width: number, height: number): void {
      currentWidth = Math.max(1, Math.floor(width));
      currentHeight = Math.max(1, Math.floor(height));
      renderer.setSize(currentWidth, currentHeight, false);
      if (composer) {
        const pr = renderer.getPixelRatio();
        composer.setPixelRatio(pr);
        composer.setSize(currentWidth, currentHeight);
        if (gradePass && gradePass.uniforms.uResolution) {
          (gradePass.uniforms.uResolution.value as THREE.Vector2).set(
            Math.max(1, Math.floor(currentWidth * pr)),
            Math.max(1, Math.floor(currentHeight * pr)),
          );
        }
      }
    },

    applyGraphicsSettings(graphics: GraphicsSettings): void {
      currentGraphics = { ...graphics };
      renderer.shadowMap.enabled = graphics.shadows;
      renderer.shadowMap.needsUpdate = true;
      applyPixelRatio(graphics.pixelRatioCap);
      renderer.setSize(currentWidth, currentHeight, false);
      if (composer) {
        const pr = renderer.getPixelRatio();
        composer.setPixelRatio(pr);
        composer.setSize(currentWidth, currentHeight);
        if (gradePass && gradePass.uniforms.uResolution) {
          (gradePass.uniforms.uResolution.value as THREE.Vector2).set(
            Math.max(1, Math.floor(currentWidth * pr)),
            Math.max(1, Math.floor(currentHeight * pr)),
          );
        }
      }
      syncPassToggles();
    },

    setColorGrading(params: ColorGradingParams): void {
      currentGrading = { ...params };
      syncGradeUniforms();
    },

    getStats(): RenderStats {
      return {
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        textures: renderer.info.memory.textures,
        geometries: renderer.info.memory.geometries,
      };
    },

    dispose(): void {
      gtaoPass?.dispose();
      bloomPass?.dispose();
      outputPass?.dispose();
      composer?.dispose();
      composerTarget?.dispose();
      renderer.dispose();
    },

    captureDataUrl(): string {
      try {
        return renderer.domElement.toDataURL('image/png');
      } catch {
        return '';
      }
    },
  };
}

async function tryCreateWebGpuBackend(
  canvas: HTMLCanvasElement,
  initialGraphics: GraphicsSettings,
): Promise<RenderBackend | null> {
  const usable = await hasUsableHardwareWebGpu();
  if (!usable) return null;

  let webgpuRenderer: WebGPURenderer | null = null;
  try {
    webgpuRenderer = new WebGPURenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });

    await webgpuRenderer.init();

    // Ensure WebGPU actually initialized its native WebGPU backend (not an internal fallback)
    const backendObj = webgpuRenderer.backend as { isWebGPUBackend?: boolean } | undefined;
    if (!backendObj?.isWebGPUBackend) {
      await webgpuRenderer.dispose();
      return null;
    }

    webgpuRenderer.toneMapping = THREE.AgXToneMapping;
    webgpuRenderer.toneMappingExposure = DEFAULT_GRADING.exposure;
    webgpuRenderer.outputColorSpace = THREE.SRGBColorSpace;
    webgpuRenderer.shadowMap.enabled = initialGraphics.shadows;

    let currentWidth = Math.max(1, canvas.clientWidth || window.innerWidth || 1280);
    let currentHeight = Math.max(1, canvas.clientHeight || window.innerHeight || 720);
    let currentGrading: ColorGradingParams = { ...DEFAULT_GRADING };

    const applyPixelRatio = (cap: number): void => {
      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      webgpuRenderer!.setPixelRatio(Math.min(dpr, Math.max(0.5, cap)));
    };

    applyPixelRatio(initialGraphics.pixelRatioCap);
    webgpuRenderer.setSize(currentWidth, currentHeight, false);

    const activeRenderer = webgpuRenderer;

    return {
      backendType: 'webgpu',
      renderer: activeRenderer,
      domElement: activeRenderer.domElement,

      render(
        scene: THREE.Scene,
        camera: THREE.PerspectiveCamera,
        _photoState: PhotoModeState,
        graphics: GraphicsSettings,
      ): void {
        activeRenderer.shadowMap.enabled = graphics.shadows;
        activeRenderer.toneMappingExposure =
          currentGrading.exposure * THREE.MathUtils.lerp(1.0, 0.86, currentGrading.rainDarken);
        activeRenderer.render(scene, camera);
      },

      resize(width: number, height: number): void {
        currentWidth = Math.max(1, Math.floor(width));
        currentHeight = Math.max(1, Math.floor(height));
        activeRenderer.setSize(currentWidth, currentHeight, false);
      },

      applyGraphicsSettings(graphics: GraphicsSettings): void {
        activeRenderer.shadowMap.enabled = graphics.shadows;
        applyPixelRatio(graphics.pixelRatioCap);
        activeRenderer.setSize(currentWidth, currentHeight, false);
      },

      setColorGrading(params: ColorGradingParams): void {
        currentGrading = { ...params };
        activeRenderer.toneMappingExposure = params.exposure;
      },

      getStats(): RenderStats {
        return {
          drawCalls: activeRenderer.info.render.drawCalls,
          triangles: activeRenderer.info.render.triangles,
          textures: activeRenderer.info.memory.textures,
          geometries: activeRenderer.info.memory.geometries,
        };
      },

      dispose(): void {
        void activeRenderer.dispose();
      },

      captureDataUrl(): string {
        try {
          return activeRenderer.domElement.toDataURL('image/png');
        } catch {
          return '';
        }
      },
    };
  } catch {
    if (webgpuRenderer) {
      try {
        await webgpuRenderer.dispose();
      } catch {
        // Ignore cleanup failure during fallback
      }
    }
    return null;
  }
}

/**
 * Initializes the rendering backend, preferring hardware WebGPU + TSL when available
 * and automatically falling back to the full WebGL2 + AgX + EffectComposer pipeline.
 * Never throws on missing WebGPU support.
 */
export async function createRenderBackend(
  canvas: HTMLCanvasElement,
  graphics: GraphicsSettings,
): Promise<RenderBackend> {
  const webgpu = await tryCreateWebGpuBackend(canvas, graphics);
  if (webgpu) {
    return webgpu;
  }
  return createWebGl2Backend(canvas, graphics);
}
