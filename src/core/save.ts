import type { SaveFileV1 } from './types';

export const CURRENT_SAVE_SCHEMA_VERSION = 1;
const SAVE_PREFIX = 'airside_architect_save_';
const SAVE_INDEX_KEY = 'airside_architect_save_index';

export interface SaveSlotMeta {
  slotId: string;
  label: string;
  savedAtIso: string;
  schemaVersion: number;
  scenarioId: string;
  phase: number;
  day: number;
  cash: number;
}

export function createSavePayload(
  slotId: string,
  label: string,
  rngState: number,
  state: unknown,
): SaveFileV1 {
  return {
    schemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
    savedAtIso: new Date().toISOString(),
    slotId,
    label,
    rngState,
    state,
  };
}

/**
 * Migrates older or partial save files forward to the current schema version.
 */
export function migrateSaveData(raw: unknown): SaveFileV1 {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid save file: expected JSON object');
  }
  const obj = raw as Record<string, unknown>;
  const version = typeof obj.schemaVersion === 'number' ? obj.schemaVersion : 0;

  if (version === 0) {
    // Legacy v0 migration -> v1
    return {
      schemaVersion: 1,
      savedAtIso: typeof obj.savedAtIso === 'string' ? obj.savedAtIso : new Date().toISOString(),
      slotId: typeof obj.slotId === 'string' ? obj.slotId : 'migrated',
      label: typeof obj.label === 'string' ? obj.label : 'Migrated Save',
      rngState: typeof obj.rngState === 'number' ? obj.rngState : 1337,
      state: obj.state ?? obj,
    };
  }

  if (version > CURRENT_SAVE_SCHEMA_VERSION) {
    throw new Error(`Unsupported save schema version: ${version}`);
  }

  if (!obj.state || typeof obj.state !== 'object') {
    throw new Error('Corrupted save file: missing state payload');
  }

  return {
    schemaVersion: 1,
    savedAtIso: typeof obj.savedAtIso === 'string' ? obj.savedAtIso : new Date().toISOString(),
    slotId: typeof obj.slotId === 'string' ? obj.slotId : 'slot_1',
    label: typeof obj.label === 'string' ? obj.label : 'Airport Save',
    rngState: typeof obj.rngState === 'number' ? obj.rngState : 42,
    state: obj.state,
  };
}

export function parseSaveJson(json: string): SaveFileV1 {
  const parsed: unknown = JSON.parse(json);
  return migrateSaveData(parsed);
}

export function listSaveSlots(): SaveSlotMeta[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(SAVE_INDEX_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as SaveSlotMeta[];
    return Array.isArray(list) ? list.sort((a, b) => b.savedAtIso.localeCompare(a.savedAtIso)) : [];
  } catch {
    return [];
  }
}

export function persistSaveSlot(save: SaveFileV1, meta: Omit<SaveSlotMeta, 'slotId' | 'label' | 'savedAtIso' | 'schemaVersion'>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(`${SAVE_PREFIX}${save.slotId}`, JSON.stringify(save));
    const existing = listSaveSlots().filter((s) => s.slotId !== save.slotId);
    existing.unshift({
      slotId: save.slotId,
      label: save.label,
      savedAtIso: save.savedAtIso,
      schemaVersion: save.schemaVersion,
      ...meta,
    });
    localStorage.setItem(SAVE_INDEX_KEY, JSON.stringify(existing.slice(0, 12)));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadSaveSlotJson(slotId: string): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    return localStorage.getItem(`${SAVE_PREFIX}${slotId}`);
  } catch {
    return null;
  }
}

export function deleteSaveSlot(slotId: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(`${SAVE_PREFIX}${slotId}`);
    const remaining = listSaveSlots().filter((s) => s.slotId !== slotId);
    localStorage.setItem(SAVE_INDEX_KEY, JSON.stringify(remaining));
  } catch {
    // Ignore
  }
}
