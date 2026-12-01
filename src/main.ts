import './ui/styles.css';
import type {
  BuildingType,
  ControlMode,
  DataOverlayMode,
  PhotoModeState,
  ScenarioId,
  SimCommand,
  SimSnapshot,
  UserSettings,
  WeatherType,
} from './core/types';
import { loadUserSettings, saveUserSettings } from './core/settings';
import { persistSaveSlot, parseSaveJson } from './core/save';
import { createRenderBackend } from './render/rendererFactory';
import { SceneController } from './render/sceneController';
import { AudioEngine } from './audio/audioEngine';
import { UiController } from './ui/uiController';
import SimWorker from './sim/worker?worker';
import type { WorkerOutboundMessage } from './sim/worker';

interface AirsideDebugApi {
  setScenario: (scenarioId: ScenarioId, fullHub?: boolean) => void;
  setTimeAndWeather: (hours: number, weather: WeatherType) => void;
  setCameraPose: (pos: [number, number, number], target: [number, number, number]) => void;
  setOverlay: (mode: DataOverlayMode) => void;
  setControlMode: (mode: ControlMode) => void;
  setMainMenuVisible: (visible: boolean) => void;
  setHideUi: (hide: boolean) => void;
  setCutaway: (cutaway: boolean) => void;
  sendCommand: (cmd: SimCommand) => void;
  getSnapshot: () => SimSnapshot | null;
  getMetrics: () => { fps: number; frameMs: number; drawCalls: number; triangles: number; backendType: string; bootMs: number };
}

declare global {
  interface Window {
    __AIRSIDE_DEBUG__?: AirsideDebugApi;
  }
}

async function bootstrap(): Promise<void> {
  const bootStartMs = performance.now();
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const uiRoot = document.getElementById('ui-root');
  if (!canvas || !uiRoot) {
    throw new Error('Missing #game-canvas or #ui-root mount elements');
  }

  let settings: UserSettings = loadUserSettings();
  let photoState: PhotoModeState = {
    active: false,
    dofEnabled: false,
    dofFocus: 220,
    dofAperture: 0.45,
    tiltShift: 0,
    timeOverride: null,
    weatherOverride: null,
    hideUi: false,
  };

  let latestSnapshot: SimSnapshot | null = null;
  let pendingExportSave = false;

  // 1. Initialize Render Backend (WebGPU + TSL with automatic WebGL2 fallback)
  const backend = await createRenderBackend(canvas, settings.graphics);

  // 2. Initialize 3D Audio Engine
  const audio = new AudioEngine();
  audio.applySettings(settings.audio);
  const unlockAudioOnce = () => {
    audio.unlock();
    window.removeEventListener('pointerdown', unlockAudioOnce);
    window.removeEventListener('keydown', unlockAudioOnce);
  };
  window.addEventListener('pointerdown', unlockAudioOnce);
  window.addEventListener('keydown', unlockAudioOnce);

  // 3. Spawn Deterministic ECS Simulation Web Worker
  const worker = new SimWorker();
  worker.onerror = (err) => {
    console.error('Simulation worker error:', err.message);
  };
  const sendCommand = (cmd: SimCommand): void => {
    worker.postMessage(cmd);
  };

  // 4. Initialize 3D SceneController
  const sceneController = new SceneController(backend, settings.graphics, {
    onPickAircraft: (id) => {
      ui.setSelectedAircraft(id);
      if (id) audio.playUiClick();
    },
    onPlaceBuilding: (type: BuildingType, x: number, z: number) => {
      sendCommand({ type: 'BUILD_STRUCTURE', buildingType: type, x, z });
      audio.playBuildConfirm();
    },
  });

  // 5. Initialize Aviation HUD & UI Controller
  const ui = new UiController(uiRoot, settings, photoState, {
    sendCommand: (cmd) => {
      audio.playUiClick();
      sendCommand(cmd);
    },
    onSelectAircraft: (id) => {
      sceneController.setSelectedAircraft(id);
      audio.playUiClick();
    },
    onFollowAircraft: (id) => {
      sceneController.setFollowingAircraft(id);
      audio.playUiClick();
    },
    onSetControlMode: (mode) => {
      if (mode !== 'build') sceneController.setActiveBuildType(null);
      audio.playUiClick();
    },
    onSetOverlayMode: (mode) => {
      sceneController.setOverlayMode(mode, settings.colorblindMode);
      if (mode !== 'none' && latestSnapshot?.tutorial.active) {
        // Mark Phase 1 tutorial step 5 (Data Overlay) complete visually by updating overlay
      }
      audio.playUiClick();
    },
    onSelectBuildType: (type) => {
      sceneController.setActiveBuildType(type);
    },
    onUpdateSettings: (next) => {
      settings = next;
      saveUserSettings(next);
      sceneController.applyGraphicsSettings(next.graphics);
      audio.applySettings(next.audio);
    },
    onUpdatePhotoMode: (nextPhoto) => {
      photoState = nextPhoto;
      ui.setPhotoState(nextPhoto);
    },
    onCapturePhoto: () => {
      const dataUrl = backend.captureDataUrl();
      const link = document.createElement('a');
      link.download = `airside-architect-${Date.now()}.png`;
      link.href = dataUrl;
      link.click();
    },
    onSaveToSlot: (slotId) => {
      sendCommand({ type: 'REQUEST_SAVE_SERIALIZE', slotId });
    },
    onExportSave: () => {
      pendingExportSave = true;
      sendCommand({ type: 'REQUEST_SAVE_SERIALIZE', slotId: 'export' });
    },
    onImportSave: (json) => {
      try {
        parseSaveJson(json);
        sendCommand({ type: 'LOAD_SAVE', saveJson: json });
      } catch (err) {
        console.error('Failed to import save JSON:', err);
      }
    },
  });

  // Wire worker outbound messages
  worker.onmessage = (e: MessageEvent<WorkerOutboundMessage>) => {
    const msg = e.data;
    if (msg.type === 'SNAPSHOT') {
      const first = latestSnapshot === null;
      latestSnapshot = msg.snapshot;
      sceneController.ingestSnapshot(msg.snapshot);
      if (first) {
        const stats = backend.getStats();
        ui.update(msg.snapshot, {
          fps: 60,
          frameMs: 16.6,
          drawCalls: stats.drawCalls,
          triangles: stats.triangles,
          backendType: backend.backendType,
        });
      }
    } else if (msg.type === 'SAVE_READY') {
      if (pendingExportSave) {
        pendingExportSave = false;
        const blob = new Blob([msg.saveJson], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `airside-architect-${latestSnapshot?.scenarioId ?? 'airport'}-day${latestSnapshot?.day ?? 1}.airside.json`;
        a.click();
        URL.revokeObjectURL(url);
      } else if (latestSnapshot) {
        const parsed = parseSaveJson(msg.saveJson);
        persistSaveSlot(parsed, {
          scenarioId: latestSnapshot.scenarioId,
          phase: latestSnapshot.phase,
          day: latestSnapshot.day,
          cash: Math.round(latestSnapshot.economy.cash),
        });
      }
    }
  };

  // Periodic Autosave every 60 seconds during active gameplay
  setInterval(() => {
    if (latestSnapshot && !ui.isMainMenuOpen()) {
      sendCommand({ type: 'REQUEST_SAVE_SERIALIZE', slotId: 'autosave' });
    }
  }, 60000);

  // Keyboard shortcuts (WASD camera pan + rebindable game hotkeys)
  const pressedKeys = new Set<string>();
  window.addEventListener('keydown', (e) => {
    if (ui.handleKeyCapture(e.code)) {
      e.preventDefault();
      return;
    }
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    pressedKeys.add(e.code);

    const kb = settings.keyBindings;
    if (e.code === kb.pause) {
      e.preventDefault();
      const nextScale = latestSnapshot?.timeScale === 0 ? 1 : 0;
      sendCommand({ type: 'SET_TIME_SCALE', timeScale: nextScale });
    } else if (e.code === kb.speed1) {
      sendCommand({ type: 'SET_TIME_SCALE', timeScale: 1 });
    } else if (e.code === kb.speed3) {
      sendCommand({ type: 'SET_TIME_SCALE', timeScale: 3 });
    } else if (e.code === kb.speed10) {
      sendCommand({ type: 'SET_TIME_SCALE', timeScale: 10 });
    } else if (e.code === kb.towerMode) {
      ui.setControlMode('tower');
    } else if (e.code === kb.rampMode) {
      ui.setControlMode('ramp');
    } else if (e.code === kb.buildMode) {
      ui.setControlMode('build');
    } else if (e.code === kb.photoMode) {
      ui.setControlMode('photo');
    } else if (e.code === kb.cutawayToggle) {
      settings = {
        ...settings,
        graphics: { ...settings.graphics, terminalCutaway: !settings.graphics.terminalCutaway },
      };
      saveUserSettings(settings);
      ui.setSettings(settings);
    } else if (e.code === kb.undo && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      sendCommand({ type: 'UNDO' });
    } else if (e.code === kb.redo && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      sendCommand({ type: 'REDO' });
    } else if (e.code === kb.devMetrics) {
      e.preventDefault();
      settings = {
        ...settings,
        graphics: { ...settings.graphics, showDevMetrics: !settings.graphics.showDevMetrics },
      };
      saveUserSettings(settings);
      ui.setSettings(settings);
    } else if (e.code === 'KeyH' && photoState.active) {
      photoState = { ...photoState, hideUi: !photoState.hideUi };
      ui.setPhotoState(photoState);
    } else if (e.code === 'Escape') {
      ui.setControlMode('overview');
    }
  });

  window.addEventListener('keyup', (e) => {
    pressedKeys.delete(e.code);
  });

  window.addEventListener('resize', () => {
    sceneController.resize(window.innerWidth, window.innerHeight);
  });

  // Main 60+ FPS Render & Interpolation Loop
  let lastFrameMs = performance.now();
  let smoothFps = 60;
  let smoothFrameMs = 16.6;
  const bootMs = Math.round(performance.now() - bootStartMs);

  const frameLoop = (nowMs: number) => {
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
    const rawFrameMs = Math.max(1, nowMs - lastFrameMs);
    lastFrameMs = nowMs;
    smoothFrameMs = smoothFrameMs * 0.9 + rawFrameMs * 0.1;
    smoothFps = 1000 / smoothFrameMs;

    // Smooth WASD / Arrow camera pan
    const panStep = 640 * dt;
    if (pressedKeys.has('KeyW') || pressedKeys.has('ArrowUp')) sceneController.panCamera(0, -panStep);
    if (pressedKeys.has('KeyS') || pressedKeys.has('ArrowDown')) sceneController.panCamera(0, panStep);
    if (pressedKeys.has('KeyA') || pressedKeys.has('ArrowLeft')) sceneController.panCamera(-panStep, 0);
    if (pressedKeys.has('KeyD') || pressedKeys.has('ArrowRight')) sceneController.panCamera(panStep, 0);

    sceneController.updateAndRender(dt, settings.graphics, photoState);

    if (latestSnapshot) {
      const cam = sceneController.getCameraPose();
      audio.updateFromSnapshot(
        latestSnapshot,
        { x: cam.pos[0], y: cam.pos[1], z: cam.pos[2] },
        { x: cam.forward[0], y: cam.forward[1], z: cam.forward[2] },
        { x: cam.up[0], y: cam.up[1], z: cam.up[2] },
        dt,
      );
      const stats = backend.getStats();
      ui.update(latestSnapshot, {
        fps: smoothFps,
        frameMs: smoothFrameMs,
        drawCalls: stats.drawCalls,
        triangles: stats.triangles,
        backendType: backend.backendType,
      });
    }

    requestAnimationFrame(frameLoop);
  };
  setTimeout(() => requestAnimationFrame(frameLoop), 32);

  // Expose deterministic QA & 4-Camera Visual Capture API
  window.__AIRSIDE_DEBUG__ = {
    setScenario: (scenarioId, fullHub = false) => {
      ui.setShowMainMenu(false);
      sendCommand({
        type: 'INIT_GAME',
        scenarioId,
        gameMode: fullHub ? 'sandbox' : 'campaign',
        sandboxAllPhases: fullHub,
      });
    },
    setTimeAndWeather: (hours, weather) => {
      sendCommand({ type: 'SET_TIME_OF_DAY', hours });
      sendCommand({ type: 'SET_WEATHER_OVERRIDE', weather });
    },
    setCameraPose: (pos, target) => {
      sceneController.setCameraPose(pos, target);
    },
    setOverlay: (mode) => {
      sceneController.setOverlayMode(mode, settings.colorblindMode);
    },
    setControlMode: (mode) => {
      ui.setControlMode(mode);
    },
    setMainMenuVisible: (visible) => {
      ui.setShowMainMenu(visible);
    },
    setHideUi: (hide) => {
      photoState = { ...photoState, active: hide, hideUi: hide };
      ui.setPhotoState(photoState);
    },
    setCutaway: (cutaway) => {
      settings = { ...settings, graphics: { ...settings.graphics, terminalCutaway: cutaway } };
      ui.setSettings(settings);
    },
    sendCommand,
    getSnapshot: () => latestSnapshot,
    getMetrics: () => {
      const stats = backend.getStats();
      return {
        fps: Number(smoothFps.toFixed(1)),
        frameMs: Number(smoothFrameMs.toFixed(2)),
        drawCalls: stats.drawCalls,
        triangles: stats.triangles,
        backendType: backend.backendType,
        bootMs,
      };
    },
  };
}

bootstrap().catch((err) => {
  console.error('AIRSIDE ARCHITECT bootstrap error:', err);
});
