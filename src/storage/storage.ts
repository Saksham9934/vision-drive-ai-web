// Settings + high scores persisted in localStorage (injectable so it can be tested and survive private mode).
import { CARS, PAINTS, QUALITY_LEVELS, TIME_MODES, WEATHER_MODES, WHEELS } from '../config/constants.ts';
import type { Quality, TimeMode } from '../config/constants.ts';
import type { WeatherMode } from '../game/weather.ts';
import { sanitizeCalibration } from '../vision/calibration.ts';
import type { CalibrationData } from '../vision/types.ts';

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export class MemoryStorage implements KeyValueStorage {
  data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.has(key) ? (this.data.get(key) as string) : null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

export interface Settings {
  version: 1;
  masterVolume: number;
  engineVolume: number;
  musicVolume: number;
  sfxVolume: number;
  steerSensitivity: number;
  quality: Quality;
  autoQuality: boolean; // pick the graphics preset from the device and lower it when the frame rate stays poor
  weatherMode: WeatherMode;
  timeOfDay: TimeMode;
  carIndex: number;
  paintIdx: number[];
  wheelIdx: number[];
  viewMode: 'chase' | 'hood';
  showTouchControls: 'auto' | 'on' | 'off';
  highScore: number;
  bestDistanceM: number;
  // AI vision (Stage 2). The camera is only ever opened after the player turns AI controls on.
  aiControls: boolean;
  mirrorCamera: boolean;
  attentionMonitor: boolean;
  cameraSensitivity: number;
  steerSmoothing: number;
  cameraDeviceId: string;
  showVisionPanel: boolean;
  calibration: CalibrationData | null;
}

export const DEFAULT_SETTINGS: Settings = {
  version: 1, masterVolume: 0.7, engineVolume: 0.8, musicVolume: 0.5, sfxVolume: 0.8, steerSensitivity: 1,
  quality: 'high', autoQuality: true, weatherMode: 'AUTO', timeOfDay: 'CYCLE', carIndex: 0, paintIdx: [0, 1, 2], wheelIdx: [0, 1, 2], viewMode: 'chase',
  showTouchControls: 'auto', highScore: 0, bestDistanceM: 0,
  aiControls: false, mirrorCamera: true, attentionMonitor: true, cameraSensitivity: 1, steerSmoothing: 1, cameraDeviceId: '', showVisionPanel: true,
  calibration: null,
};

const KEY = 'vdai.settings.v1';
const num = (v: unknown, lo: number, hi: number, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d;
const intArr = (v: unknown, d: number[], max: number): number[] =>
  Array.isArray(v) && v.length === d.length && v.every((x) => Number.isInteger(x) && x >= 0 && x < max) ? (v as number[]) : [...d];

/** Validate arbitrary stored data into a full Settings object (unknown / broken fields fall back to defaults). */
export function sanitize(raw: unknown): Settings {
  const d = DEFAULT_SETTINGS;
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    version: 1,
    masterVolume: num(r.masterVolume, 0, 1, d.masterVolume),
    engineVolume: num(r.engineVolume, 0, 1, d.engineVolume),
    musicVolume: num(r.musicVolume, 0, 1, d.musicVolume),
    sfxVolume: num(r.sfxVolume, 0, 1, d.sfxVolume),
    steerSensitivity: num(r.steerSensitivity, 0.3, 1.5, d.steerSensitivity),
    quality: (QUALITY_LEVELS as readonly unknown[]).includes(r.quality) ? (r.quality as Quality) : d.quality,
    autoQuality: r.autoQuality !== false,
    weatherMode: (WEATHER_MODES as readonly unknown[]).includes(r.weatherMode) ? (r.weatherMode as WeatherMode) : d.weatherMode,
    timeOfDay: (TIME_MODES as readonly unknown[]).includes(r.timeOfDay) ? (r.timeOfDay as TimeMode) : d.timeOfDay,
    carIndex: Math.round(num(r.carIndex, 0, CARS.length - 1, d.carIndex)),
    paintIdx: intArr(r.paintIdx, d.paintIdx, PAINTS.length),
    wheelIdx: intArr(r.wheelIdx, d.wheelIdx, WHEELS.length),
    viewMode: r.viewMode === 'hood' ? 'hood' : 'chase',
    showTouchControls: r.showTouchControls === 'on' || r.showTouchControls === 'off' ? r.showTouchControls : 'auto',
    highScore: Math.floor(num(r.highScore, 0, 1e12, 0)),
    bestDistanceM: num(r.bestDistanceM, 0, 1e9, 0),
    aiControls: r.aiControls === true,
    mirrorCamera: r.mirrorCamera !== false,
    attentionMonitor: r.attentionMonitor !== false,
    cameraSensitivity: num(r.cameraSensitivity, 0.5, 2, d.cameraSensitivity),
    steerSmoothing: num(r.steerSmoothing, 0.3, 2, d.steerSmoothing),
    cameraDeviceId: typeof r.cameraDeviceId === 'string' ? r.cameraDeviceId.slice(0, 256) : '',
    showVisionPanel: r.showVisionPanel !== false,
    calibration: sanitizeCalibration(r.calibration),
  };
}

export class SettingsStore {
  storage: KeyValueStorage | null;
  settings: Settings;
  constructor(storage: KeyValueStorage | null) {
    this.storage = storage;
    this.settings = this.load();
  }
  load(): Settings {
    try {
      const txt = this.storage?.getItem(KEY);
      return sanitize(txt ? JSON.parse(txt) : null);
    } catch {
      return sanitize(null);
    }
  }
  save(): boolean {
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.settings));
      return this.storage !== null;
    } catch {
      return false; // quota exceeded / private mode: keep playing, just do not persist
    }
  }
  update(patch: Partial<Settings>): Settings {
    this.settings = sanitize({ ...this.settings, ...patch });
    this.save();
    return this.settings;
  }
  /** Forget everything that was saved and go back to the defaults. */
  reset(): Settings {
    try {
      this.storage?.removeItem(KEY);
    } catch {
      /* ignore */
    }
    this.settings = sanitize(null);
    return this.settings;
  }
  /** Record a finished run. Returns whether it is a new high score. */
  recordRun(score: number, distanceM: number): boolean {
    const isHigh = Math.floor(score) > this.settings.highScore;
    this.update({
      highScore: Math.max(this.settings.highScore, Math.floor(score)),
      bestDistanceM: Math.max(this.settings.bestDistanceM, distanceM),
    });
    return isHigh;
  }
}
