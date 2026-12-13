import {
  getPresetById,
  PROJECT_PRESETS,
  sanitizeCustomPillars,
} from './presets';
import type { PresetId, PresetPillarRule, QuestionPriority } from './types';

export const PRESET_STORE_KEY = 'briefready:presets:v1';
export const PRESET_STORE_VERSION = 1 as const;

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface StoredPresetRubrics {
  version: typeof PRESET_STORE_VERSION;
  presets: Partial<Record<PresetId, PresetPillarRule[]>>;
  updatedAt: string;
}

export interface LoadPresetStoreResult {
  store: StoredPresetRubrics;
  recovered: boolean;
}

export interface CreateCustomPillarInput {
  label: string;
  description?: string;
  priority: QuestionPriority;
  weight?: number;
  defaultQuestion?: string;
  detectionKeywords?: string[];
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isValidPresetId(value: string): value is PresetId {
  return value in PROJECT_PRESETS;
}

function clonePillarWithDefaults(pillar: PresetPillarRule): PresetPillarRule {
  const rawWeight =
    typeof pillar.weight === 'number' && Number.isFinite(pillar.weight)
      ? pillar.weight
      : 1;
  return {
    key: pillar.key,
    label: pillar.label,
    description: pillar.description,
    priority: pillar.priority,
    categoryLabel: pillar.categoryLabel,
    defaultQuestion: pillar.defaultQuestion,
    detectionKeywords: [...pillar.detectionKeywords],
    weight: Math.max(1, Math.min(5, Math.round(rawWeight))),
    enabled: pillar.enabled !== false,
    isCustom: Boolean(pillar.isCustom),
  };
}

/**
 * Pure, prerender-safe empty preset store (no `new Date()` during SSR/prerender).
 */
export function createEmptyPresetStore(): StoredPresetRubrics {
  return {
    version: PRESET_STORE_VERSION,
    presets: {},
    updatedAt: '',
  };
}

function validateStoredPillars(raw: unknown): PresetPillarRule[] | null {
  const sanitized = sanitizeCustomPillars(raw);
  if (!sanitized || sanitized.length === 0) return null;

  const hasAtLeastOneEnabled = sanitized.some((p) => p.enabled !== false);
  if (!hasAtLeastOneEnabled) return null;

  return sanitized.map(clonePillarWithDefaults);
}

/**
 * Loads versioned custom preset rubrics from localStorage with strict schema
 * validation and automatic recovery from corrupted JSON or malformed payloads.
 */
export function loadPresetStoreWithStatus(
  storageOverride?: StorageLike | null
): LoadPresetStoreResult {
  const storage =
    storageOverride !== undefined ? storageOverride : getDefaultStorage();
  if (!storage) {
    return { store: createEmptyPresetStore(), recovered: false };
  }

  let rawText: string | null = null;
  try {
    rawText = storage.getItem(PRESET_STORE_KEY);
  } catch {
    return { store: createEmptyPresetStore(), recovered: false };
  }

  if (rawText === null || rawText.trim() === '') {
    return { store: createEmptyPresetStore(), recovered: false };
  }

  try {
    const parsed: unknown = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Preset store root must be an object.');
    }

    const record = parsed as Record<string, unknown>;
    if (record.version !== PRESET_STORE_VERSION) {
      throw new Error('Unsupported preset store version.');
    }

    if (
      !record.presets ||
      typeof record.presets !== 'object' ||
      Array.isArray(record.presets)
    ) {
      throw new Error('Invalid presets map.');
    }

    const rawPresets = record.presets as Record<string, unknown>;
    const cleanPresets: Partial<Record<PresetId, PresetPillarRule[]>> = {};
    let hadInvalidEntries = false;

    for (const [presetKey, rawPillars] of Object.entries(rawPresets)) {
      if (!isValidPresetId(presetKey)) {
        hadInvalidEntries = true;
        continue;
      }
      const validPillars = validateStoredPillars(rawPillars);
      if (!validPillars) {
        hadInvalidEntries = true;
        continue;
      }
      cleanPresets[presetKey] = validPillars;
    }

    const cleanStore: StoredPresetRubrics = {
      version: PRESET_STORE_VERSION,
      presets: cleanPresets,
      updatedAt:
        typeof record.updatedAt === 'string' && record.updatedAt.trim()
          ? record.updatedAt
          : '',
    };

    if (hadInvalidEntries) {
      savePresetStore(cleanStore, storage);
    }

    return { store: cleanStore, recovered: hadInvalidEntries };
  } catch {
    // Corrupted JSON or invalid schema: recover cleanly and reset storage key
    try {
      storage.removeItem(PRESET_STORE_KEY);
    } catch {
      // Ignore storage write errors
    }
    return { store: createEmptyPresetStore(), recovered: true };
  }
}

export function loadPresetStore(
  storageOverride?: StorageLike | null
): StoredPresetRubrics {
  return loadPresetStoreWithStatus(storageOverride).store;
}

export function savePresetStore(
  store: StoredPresetRubrics,
  storageOverride?: StorageLike | null
): boolean {
  const storage =
    storageOverride !== undefined ? storageOverride : getDefaultStorage();
  if (!storage) return false;

  try {
    const hasAnyOverrides = Object.keys(store.presets).length > 0;
    if (!hasAnyOverrides) {
      storage.removeItem(PRESET_STORE_KEY);
      return true;
    }
    storage.setItem(PRESET_STORE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns the full editable list of pillars (enabled + disabled) for a preset.
 */
export function getEditablePillarsForPreset(
  presetId: PresetId,
  store: StoredPresetRubrics
): PresetPillarRule[] {
  const override = store.presets[presetId];
  if (override && override.length > 0) {
    return override.map(clonePillarWithDefaults);
  }
  return getPresetById(presetId).pillars.map(clonePillarWithDefaults);
}

/**
 * Returns only enabled pillars for analysis & clarity scoring.
 * Always guarantees at least one enabled pillar by falling back to built-in defaults.
 */
export function getActivePillarsForPreset(
  presetId: PresetId,
  store: StoredPresetRubrics
): PresetPillarRule[] {
  const editable = getEditablePillarsForPreset(presetId, store);
  const enabled = editable.filter((p) => p.enabled !== false);
  if (enabled.length > 0) {
    return enabled;
  }
  return getPresetById(presetId).pillars.map(clonePillarWithDefaults);
}

export function isPresetCustomized(
  presetId: PresetId,
  store: StoredPresetRubrics
): boolean {
  const override = store.presets[presetId];
  if (!override || override.length === 0) return false;

  const defaults = getPresetById(presetId).pillars.map(clonePillarWithDefaults);
  if (override.length !== defaults.length) return true;

  for (let i = 0; i < defaults.length; i++) {
    const a = override[i];
    const b = defaults[i];
    if (
      a.key !== b.key ||
      a.label !== b.label ||
      a.description !== b.description ||
      a.priority !== b.priority ||
      a.defaultQuestion !== b.defaultQuestion ||
      (a.weight ?? 1) !== (b.weight ?? 1) ||
      (a.enabled !== false) !== (b.enabled !== false) ||
      a.detectionKeywords.join('|') !== b.detectionKeywords.join('|')
    ) {
      return true;
    }
  }

  return false;
}

export function savePresetPillars(
  presetId: PresetId,
  pillars: PresetPillarRule[],
  storageOverride?: StorageLike | null
): StoredPresetRubrics {
  const current = loadPresetStore(storageOverride);
  const validated = validateStoredPillars(pillars);

  if (!validated) {
    return current;
  }

  const nextPresets: Partial<Record<PresetId, PresetPillarRule[]>> = {
    ...current.presets,
    [presetId]: validated,
  };

  const nextStore: StoredPresetRubrics = {
    version: PRESET_STORE_VERSION,
    presets: nextPresets,
    updatedAt: new Date().toISOString(),
  };

  if (!isPresetCustomized(presetId, nextStore)) {
    delete nextStore.presets[presetId];
  }

  savePresetStore(nextStore, storageOverride);
  return nextStore;
}

export function resetPresetPillars(
  presetId: PresetId,
  storageOverride?: StorageLike | null
): StoredPresetRubrics {
  const current = loadPresetStore(storageOverride);
  const nextPresets = { ...current.presets };
  delete nextPresets[presetId];

  const nextStore: StoredPresetRubrics = {
    version: PRESET_STORE_VERSION,
    presets: nextPresets,
    updatedAt: new Date().toISOString(),
  };

  savePresetStore(nextStore, storageOverride);
  return nextStore;
}

export function resetAllPresetPillars(
  storageOverride?: StorageLike | null
): StoredPresetRubrics {
  const empty = createEmptyPresetStore();
  savePresetStore(empty, storageOverride);
  return empty;
}

export function createCustomPillar(
  input: CreateCustomPillarInput,
  existingKeys: Iterable<string> = []
): PresetPillarRule {
  const label = input.label.trim().slice(0, 100);
  const baseSlug =
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 36) || 'custom_check';

  const used = new Set(Array.from(existingKeys));
  let key = `custom_${baseSlug}`;
  let suffix = 2;
  while (used.has(key) || key === 'none') {
    key = `custom_${baseSlug}_${suffix++}`;
  }

  const priority = input.priority;
  const categoryLabel =
    priority === 'P1'
      ? 'Scope & Deadline'
      : priority === 'P2'
        ? 'Content & Ownership'
        : 'Design & Polish';

  const weight = Math.max(
    1,
    Math.min(5, Math.round(input.weight ?? (priority === 'P1' ? 2 : 1)))
  );

  const description =
    input.description?.trim().slice(0, 240) ||
    `Verify client requirements for ${label}.`;

  const defaultQuestion =
    input.defaultQuestion?.trim().slice(0, 220) ||
    `Can you confirm your expectations for ${label.toLowerCase()} before we start?`;

  const detectionKeywords = (input.detectionKeywords ?? [])
    .map((kw) => kw.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 15);

  return {
    key,
    label,
    description,
    priority,
    categoryLabel,
    defaultQuestion,
    detectionKeywords,
    weight,
    enabled: true,
    isCustom: true,
  };
}