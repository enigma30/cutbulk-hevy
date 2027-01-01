import { CUTBULK_NAMESPACE, type CutBulkAppState } from "@cutbulk/shared";

export interface CutBulkStore {
  readonly backendName: "memory" | "local";
  loadState(): Promise<CutBulkAppState | null>;
  saveState(state: CutBulkAppState): Promise<void>;
  clearState(): Promise<void>;
}

export interface AsyncKeyValueDriver {
  getItem(key: string): Promise<string | null> | string | null;
  setItem(key: string, value: string): Promise<void> | void;
  removeItem?(key: string): Promise<void> | void;
}

export class MemoryCutBulkStore implements CutBulkStore {
  readonly backendName = "memory" as const;
  private snapshot: CutBulkAppState | null = null;

  constructor(initial?: CutBulkAppState) {
    this.snapshot = initial ? structuredClone(initial) : null;
  }

  async loadState(): Promise<CutBulkAppState | null> {
    return this.snapshot ? structuredClone(this.snapshot) : null;
  }

  async saveState(state: CutBulkAppState): Promise<void> {
    this.snapshot = structuredClone(state);
  }

  async clearState(): Promise<void> {
    this.snapshot = null;
  }
}

export class LocalJsonCutBulkStore implements CutBulkStore {
  readonly backendName = "local" as const;
  private readonly key: string;
  private readonly driver: AsyncKeyValueDriver;

  constructor(
    driver: AsyncKeyValueDriver,
    storageKey: string = CUTBULK_NAMESPACE.localStorage.appState
  ) {
    if (!storageKey.startsWith("cutbulk_hevy_")) {
      throw new Error(`Unsafe storage key '${storageKey}': must start with 'cutbulk_hevy_'`);
    }
    this.driver = driver;
    this.key = storageKey;
  }

  async loadState(): Promise<CutBulkAppState | null> {
    const raw = await this.driver.getItem(this.key);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as CutBulkAppState;
    } catch {
      return null;
    }
  }

  async saveState(state: CutBulkAppState): Promise<void> {
    await this.driver.setItem(this.key, JSON.stringify(state));
  }

  async clearState(): Promise<void> {
    await this.driver.removeItem?.(this.key);
  }
}

export function createBrowserCutBulkStore(
  storageKey: string = CUTBULK_NAMESPACE.localStorage.appState
): LocalJsonCutBulkStore {
  const driver: AsyncKeyValueDriver = {
    getItem: (key) => (typeof window !== "undefined" ? window.localStorage.getItem(key) : null),
    setItem: (key, value) => {
      if (typeof window !== "undefined") {
        window.localStorage.setItem(key, value);
      }
    },
    removeItem: (key) => {
      if (typeof window !== "undefined") {
        window.localStorage.removeItem(key);
      }
    },
  };
  return new LocalJsonCutBulkStore(driver, storageKey);
}

/**
 * Strips inline base64 photo data URLs before syncing state to Cloud Run / Firestore `cb_*`
 * so Firestore document sizes remain tiny (<50 KB) and inside the 1 GiB Always-Free tier.
 */
export function stripPhotosForCloudSync(state: CutBulkAppState): CutBulkAppState {
  return {
    ...state,
    utensils: state.utensils.map((u) => ({
      ...u,
      photoDataUrl: undefined,
      calibrationPhotos: undefined,
    })),
    recipes: state.recipes.map((r) => ({
      ...r,
      photoDataUrl: undefined,
    })),
    brands: state.brands.map((b) => ({
      ...b,
      photoDataUrl: undefined,
      labelPhotoDataUrl: undefined,
    })),
    mealLogs: state.mealLogs.map((m) => ({
      ...m,
      photoDataUrl: undefined,
    })),
  };
}

export * from "./mergeState";
