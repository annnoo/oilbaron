export type Speed = 'slow' | 'normal' | 'fast' | 'instant';
export interface Settings {
  speed: Speed;
  motion: 'full' | 'reduced';
  volume: number;
  muted: boolean;
  ambience: boolean;
  showDiscarded: boolean;
  hints: boolean;
  mergerWatch: boolean;
}

const KEY = 'oilbaron_settings';
const prefersReduced = (): boolean =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export const defaultSettings = (): Settings => ({
  speed: 'normal',
  motion: prefersReduced() ? 'reduced' : 'full',
  volume: 0.7,
  muted: false,
  ambience: true,
  showDiscarded: true,
  hints: true,
  mergerWatch: true,
});

export function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
export function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable: the game still works, it just forgets */
  }
}

export const settings: Settings = { ...defaultSettings(), ...(readJson<Partial<Settings>>(KEY) ?? {}) };
const listeners = new Set<() => void>();
export function setSetting<K extends keyof Settings>(k: K, v: Settings[K]): void {
  settings[k] = v;
  writeJson(KEY, settings);
  listeners.forEach((l) => l());
}
export const onSettings = (l: () => void): void => void listeners.add(l);

/** Multiplier for how long things stay on screen. */
export const PACE: Record<Speed, number> = { slow: 1.7, normal: 1, fast: 0.45, instant: 0 };
