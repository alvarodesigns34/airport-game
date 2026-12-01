import type { GraphicsPreset, GraphicsSettings, UserSettings } from './types';

const SETTINGS_STORAGE_KEY = 'airside_architect_settings_v1';

export function graphicsForPreset(preset: GraphicsPreset): GraphicsSettings {
  switch (preset) {
    case 'low':
      return {
        preset: 'low',
        shadows: false,
        bloom: false,
        ao: false,
        clouds: false,
        reflections: false,
        pixelRatioCap: 1.0,
        terminalCutaway: false,
        showDevMetrics: false,
      };
    case 'medium':
      return {
        preset: 'medium',
        shadows: true,
        bloom: true,
        ao: false,
        clouds: true,
        reflections: false,
        pixelRatioCap: 1.25,
        terminalCutaway: true,
        showDevMetrics: false,
      };
    case 'high':
      return {
        preset: 'high',
        shadows: true,
        bloom: true,
        ao: true,
        clouds: true,
        reflections: true,
        pixelRatioCap: 1.5,
        terminalCutaway: true,
        showDevMetrics: false,
      };
    case 'ultra':
      return {
        preset: 'ultra',
        shadows: true,
        bloom: true,
        ao: true,
        clouds: true,
        reflections: true,
        pixelRatioCap: 2.0,
        terminalCutaway: true,
        showDevMetrics: false,
      };
  }
}

export function createDefaultSettings(): UserSettings {
  return {
    language: 'es',
    uiScale: 1.0,
    colorblindMode: 'none',
    graphics: graphicsForPreset('high'),
    audio: {
      masterVolume: 0.72,
      sfxVolume: 0.8,
      radioVolume: 0.85,
      musicVolume: 0.45,
      muted: false,
      subtitlesEnabled: true,
    },
    keyBindings: {
      pause: 'Space',
      speed1: 'Digit1',
      speed3: 'Digit2',
      speed10: 'Digit3',
      towerMode: 'KeyT',
      rampMode: 'KeyR',
      buildMode: 'KeyB',
      photoMode: 'KeyP',
      cutawayToggle: 'KeyC',
      undo: 'KeyZ',
      redo: 'KeyY',
      devMetrics: 'F3',
    },
  };
}

export function loadUserSettings(): UserSettings {
  const defaults = createDefaultSettings();
  if (typeof localStorage === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<UserSettings>;
    return {
      ...defaults,
      ...parsed,
      graphics: { ...defaults.graphics, ...(parsed.graphics ?? {}) },
      audio: { ...defaults.audio, ...(parsed.audio ?? {}) },
      keyBindings: { ...defaults.keyBindings, ...(parsed.keyBindings ?? {}) },
    };
  } catch {
    return defaults;
  }
}

export function saveUserSettings(settings: UserSettings): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage quota exceeded or restricted environment; ignore gracefully.
  }
}
