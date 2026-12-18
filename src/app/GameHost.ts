// Glue between the framework-free game core, the Three.js renderer, input devices and the React UI.
import { AudioManager } from '../audio/AudioManager.ts';
import type { AudioFrame, AudioStatus } from '../audio/AudioManager.ts';
import { SynthClient } from '../audio/SynthClient.ts';
import { KMH, V_BASE } from '../config/constants.ts';
import { autopilot } from '../game/autopilot.ts';
import { GameCore } from '../game/gameCore.ts';
import type { GameEvent, GameResult } from '../game/gameCore.ts';
import type { Controls } from '../game/player.ts';
import { KeyboardInput, TouchInput, combineInputs, mergeControls } from '../input/controls.ts';
import { GRAPHICS, AdaptiveScale, formatDebug, lower, recommendQuality } from '../render/graphics.ts';
import type { DeviceInfo } from '../render/graphics.ts';
import { Renderer3D } from '../render/Renderer3D.ts';
import { SettingsStore } from '../storage/storage.ts';
import type { Settings } from '../storage/storage.ts';
import type { WeatherName } from '../game/weather.ts';
import type { CameraDevice } from '../vision/CameraManager.ts';
import { VisionController } from '../vision/VisionController.ts';
import type { VisionStatus } from '../vision/VisionController.ts';
import type { VisionConfig } from '../vision/VisionEngine.ts';
import type { ViewPreset } from '../render/orbit.ts';
import type { Quality } from '../config/constants.ts';
import { IDLE_VISION } from '../vision/types.ts';
import type { VisionState } from '../vision/types.ts';

export type Screen = 'menu' | 'playing' | 'paused' | 'gameover' | 'garage';
export type NoticeTone = 'good' | 'bad' | 'info';
export interface Notice { id: number; text: string; tone: NoticeTone }

export interface HudState {
  screen: Screen;
  kmh: number;
  rpm: number;
  gear: number;
  nitroPct: number;
  nitroActive: boolean;
  healthPct: number;
  timeLeft: number;
  distanceM: number;
  score: number;
  highScore: number;
  toCheckpoint: number;
  weather: WeatherName;
  carName: string;
  notices: Notice[];
  result: (GameResult & { newHigh: boolean }) | null;
  fps: number;
  settings: Settings;
  // AI vision
  vision: VisionState;
  visionStatus: VisionStatus;
  visionError: string;
  cameras: CameraDevice[];
  aiDriving: boolean; // the camera is currently steering the car
  starting: boolean; // waiting for the camera + models before the race starts
  audioStatus: AudioStatus;
  audioMessage: string;
  quality: Quality; // the preset actually in use
  recommended: Quality;
  debug: string;
  contextLost: boolean;
  clock: string; // in-game time of day, e.g. 17:45
  night: number; // 0 day .. 1 night
  garageView: ViewPreset | null;
  autoRotate: boolean;
}


export class GameHost {
  canvas: HTMLCanvasElement;
  store: SettingsStore;
  core: GameCore;
  renderer: Renderer3D;
  keyboard = new KeyboardInput();
  touch = new TouchInput();
  screen: Screen = 'menu';
  listeners = new Set<() => void>();
  snapshot: HudState;
  notices: Notice[] = [];
  noticeUntil = new Map<number, number>();
  nextNotice = 1;
  result: (GameResult & { newHigh: boolean }) | null = null;
  raf = 0;
  last = 0;
  lastEmit = 0;
  fps = 60;
  adaptive = new AdaptiveScale(0.5);
  autoQ: Quality = 'high';
  contextLost = false;
  showDebug = false;
  detach: Array<() => void> = [];
  disposed = false;
  braking = false;
  vision: VisionController;
  audio: AudioManager;
  lastAlert = 0;
  lastCtrl: Controls = { steer: 0, throttle: 0, brake: 0, nitro: false };
  starting = false;
  resizeObs: ResizeObserver | null = null;
  event: ((e: GameEvent) => void) | null = null; // audio hooks in a later stage

  constructor(canvas: HTMLCanvasElement, store: SettingsStore) {
    this.canvas = canvas;
    this.store = store;
    const s = store.settings;
    this.core = new GameCore({ seed: 1, car: s.carIndex, weather: s.weatherMode === 'AUTO' ? 'SUNNY' : s.weatherMode, timeMode: s.timeOfDay });
    this.core.godMode = true;
    this.autoQ = recommendQuality(this.deviceInfo());
    this.showDebug = typeof location !== 'undefined' && /[?&]debug\b/.test(location.search);
    this.renderer = new Renderer3D(canvas, s.autoQuality ? this.autoQ : s.quality);
    this.adaptive.setMin(GRAPHICS[this.effectiveQuality()].minScale);
    this.reduceMotionQuery();
    this.keyboard.sensitivity = s.steerSensitivity;
    this.audio = new AudioManager({
      createContext: () => {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) throw new Error('Web Audio is not supported in this browser');
        return new AC({ latencyHint: 'interactive' });
      },
      synth: new SynthClient(),
    });
    this.applyAudioVolumes();
    this.vision = new VisionController(() => this.visionConfig(), (c) => this.updateSettings({ calibration: c }), () => this.emit());
    this.snapshot = this.buildSnapshot();
    this.attach();
    this.onResize();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  // ---------------------------------------------------------------- lifecycle
  private attach(): void {
    this.detach.push(this.keyboard.attach(window, () => this.togglePause(), () => this.startCalibration()));
    const rs = () => this.onResize();
    window.addEventListener('resize', rs);
    this.detach.push(() => window.removeEventListener('resize', rs));
    // browsers only allow audio after a user gesture: the first click / key press creates the audio context and starts building the sounds
    const unlock = () => {
      this.audio.unlock();
      void this.audio.loadCar(this.store.settings.carIndex).then(() => this.emit());
      this.emit();
    };
    const once = (n: string) => {
      const f = () => {
        unlock();
        window.removeEventListener(n, f, true);
      };
      window.addEventListener(n, f, true);
      this.detach.push(() => window.removeEventListener(n, f, true));
    };
    once('pointerdown');
    once('keydown');
    const click = (e: Event) => {
      const t = e.target as Element | null;
      if (t?.closest?.('button')) this.audio.playUi('click');
    };
    document.addEventListener('click', click, true);
    this.detach.push(() => document.removeEventListener('click', click, true));
    const f3 = (e: Event) => {
      if ((e as KeyboardEvent).code === 'F3') {
        e.preventDefault();
        this.toggleDebug();
      }
    };
    window.addEventListener('keydown', f3);
    this.detach.push(() => window.removeEventListener('keydown', f3));
    const lost = (e: Event) => {
      e.preventDefault(); // lets the browser restore the context
      this.contextLost = true;
      if (this.screen === 'playing') this.pause();
      this.emit();
    };
    const restored = () => {
      this.contextLost = false;
      this.emit();
    };
    this.canvas.addEventListener('webglcontextlost', lost);
    this.canvas.addEventListener('webglcontextrestored', restored);
    this.detach.push(() => {
      this.canvas.removeEventListener('webglcontextlost', lost);
      this.canvas.removeEventListener('webglcontextrestored', restored);
    });
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('pointercancel', this.onPointerUp);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.detach.push(() => {
      this.canvas.removeEventListener('pointerdown', this.onPointerDown);
      this.canvas.removeEventListener('pointermove', this.onPointerMove);
      this.canvas.removeEventListener('pointerup', this.onPointerUp);
      this.canvas.removeEventListener('pointercancel', this.onPointerUp);
      this.canvas.removeEventListener('wheel', this.onWheel);
    });
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObs = new ResizeObserver(rs); // the canvas also changes size when the vision side panel opens / closes
      this.resizeObs.observe(this.canvas);
      this.detach.push(() => this.resizeObs?.disconnect());
    }
    const vis = () => {
      if (document.hidden && this.screen === 'playing') this.pause();
    };
    document.addEventListener('visibilitychange', vis);
    this.detach.push(() => document.removeEventListener('visibilitychange', vis));
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.vision.disable();
    this.audio.dispose();
    for (const d of this.detach) d();
    this.renderer.dispose();
    this.listeners.clear();
  }

  onResize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.resize(w, h);
  }

  // ---------------------------------------------------------------- store API for React
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getSnapshot = (): HudState => this.snapshot;

  private emit(): void {
    this.snapshot = this.buildSnapshot();
    for (const l of this.listeners) l();
  }

  private buildSnapshot(): HudState {
    const p = this.core.player;
    const now = performance.now();
    this.notices = this.notices.filter((n) => (this.noticeUntil.get(n.id) ?? 0) > now);
    return {
      screen: this.screen,
      kmh: p.speed * KMH,
      rpm: p.rpm,
      gear: p.gear,
      nitroPct: (p.nitro / this.core.car.nitro) * 100,
      nitroActive: p.nitroActive,
      healthPct: Math.max(0, p.health),
      timeLeft: Math.max(0, p.timeLeft),
      distanceM: p.distanceM,
      score: Math.floor(p.score),
      highScore: this.store.settings.highScore,
      toCheckpoint: this.core.toCheckpoint(),
      weather: this.core.weather.name,
      carName: this.core.car.name,
      notices: this.notices.slice(-3),
      result: this.result,
      fps: Math.round(this.fps),
      settings: this.store.settings,
      vision: this.vision ? this.vision.engine.state : IDLE_VISION,
      visionStatus: this.vision ? this.vision.status : 'off',
      visionError: this.vision ? this.vision.error : '',
      cameras: this.vision ? this.vision.devices : [],
      aiDriving: this.aiDriving(),
      starting: this.starting,
      quality: this.effectiveQuality(),
      recommended: this.autoQ,
      debug: this.showDebug ? this.debugLine() : '',
      contextLost: this.contextLost,
      audioStatus: this.audio ? this.audio.status : 'off',
      audioMessage: this.audio ? this.audio.message : '',
      clock: this.core.tod.label,
      night: this.core.environment.night,
      garageView: this.renderer.garage ? this.renderer.garage.orbit.preset : 'three-quarter',
      autoRotate: this.renderer.garage ? this.renderer.garage.orbit.autoRotate : true,
    };
  }

  private notify(text: string, tone: NoticeTone, ms = 1500): void {
    const id = this.nextNotice++;
    this.notices.push({ id, text, tone });
    this.noticeUntil.set(id, performance.now() + ms);
  }

  // ---------------------------------------------------------------- game flow
  /** AI steering is active only when the camera and the hand model are really running. */
  aiDriving(): boolean {
    if (!this.vision) return false;
    const v = this.vision.engine.state;
    return this.store.settings.aiControls && this.vision.status === 'running' && v.cameraOk && v.trackingOk;
  }

  visionConfig(): VisionConfig {
    const s = this.store.settings;
    return { mirror: s.mirrorCamera, attentionMonitor: s.attentionMonitor, cameraSensitivity: s.cameraSensitivity, steerSmoothing: s.steerSmoothing, calibration: s.calibration };
  }

  /** Turn AI controls on. Must be called from a click: this is where the browser asks for camera permission. */
  async enableVision(): Promise<void> {
    this.audio.unlock();
    this.store.update({ aiControls: true });
    this.emit();
    await this.vision.enable(this.store.settings.cameraDeviceId);
    if (this.vision.status === 'error') this.store.update({ aiControls: false });
    this.emit();
  }

  disableVision(): void {
    this.vision.disable();
    this.store.update({ aiControls: false });
    this.emit();
  }

  async switchCamera(id: string): Promise<void> {
    this.store.update({ cameraDeviceId: id });
    if (this.vision.status === 'running') await this.vision.enable(id);
    this.emit();
  }

  startCalibration(): void {
    if (this.vision.status !== 'running' || !this.vision.engine.state.trackingOk) {
      this.notify('Enable AI controls first (menu → AI VISION SETUP)', 'info', 2500);
      return;
    }
    this.keyboard.clear();
    this.vision.engine.startCalibration();
    this.emit();
  }

  cancelCalibration(): void {
    this.vision.engine.cancelCalibration();
    this.emit();
  }

  async start(): Promise<void> {
    if (this.starting) return;
    const s = this.store.settings;
    this.audio.unlock();
    if (s.aiControls && this.vision.status !== 'running') {
      // the player asked for AI controls earlier: bring the camera up now (this click is the user gesture), and wait for it
      this.starting = true;
      this.emit();
      await this.vision.enable(s.cameraDeviceId);
      this.starting = false;
      if (this.vision.status === 'error') this.notify('AI controls unavailable - using keyboard / touch', 'info', 3500);
    }
    this.beginRace();
  }

  private beginRace(): void {
    const s = this.store.settings;
    this.core.godMode = false;
    this.core.reset({ seed: (Math.random() * 2 ** 31) | 0, car: s.carIndex, weather: s.weatherMode, timeMode: s.timeOfDay });
    this.result = null;
    this.notices = [];
    this.keyboard.clear();
    this.screen = 'playing';
    this.audio.startEngine(s.carIndex);
    this.emit();
  }
  restart(): void {
    void this.start();
  }
  pause(): void {
    if (this.screen === 'playing') {
      this.screen = 'paused';
      this.keyboard.clear();
      this.emit();
    }
  }
  resume(): void {
    if (this.screen === 'paused') {
      this.screen = 'playing';
      this.last = performance.now();
      this.emit();
    }
  }
  togglePause(): void {
    if (this.vision.engine.state.calibrating) {
      this.cancelCalibration(); // Esc / P closes the calibration guide first
      return;
    }
    if (this.screen === 'playing') this.pause();
    else if (this.screen === 'paused') this.resume();
  }
  openGarage(): void {
    if (this.screen !== 'menu') return;
    this.screen = 'garage';
    this.emit();
  }

  closeGarage(): void {
    if (this.screen !== 'garage') return;
    this.screen = 'menu';
    this.toMenu(); // rebuild the menu background with the new look
  }

  garageGo(view: ViewPreset): void {
    this.renderer.getGarage().orbit.go(view);
    this.emit();
  }

  garageAutoRotate(on: boolean): void {
    this.renderer.getGarage().orbit.autoRotate = on;
    this.emit();
  }

  // pointer: drag to rotate, wheel / pinch to zoom (garage only)
  pointers = new Map<number, { x: number; y: number }>();
  pinch = 0;
  private onPointerDown = (e: PointerEvent): void => {
    if (this.screen !== 'garage') return;
    this.canvas.setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.pinch = 0;
  };
  private onPointerMove = (e: PointerEvent): void => {
    if (this.screen !== 'garage') return;
    const prev = this.pointers.get(e.pointerId);
    if (!prev) return;
    const orbit = this.renderer.getGarage().orbit;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 1) orbit.drag(e.clientX - prev.x, e.clientY - prev.y);
    else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.pinch > 0) orbit.zoom((this.pinch - d) * 3);
      this.pinch = d;
    }
  };
  private onPointerUp = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
    this.pinch = 0;
  };
  private onWheel = (e: WheelEvent): void => {
    if (this.screen !== 'garage') return;
    e.preventDefault();
    this.renderer.getGarage().orbit.zoom(e.deltaY);
  };

  toMenu(): void {
    const s = this.store.settings;
    this.core.godMode = true;
    this.core.reset({ seed: 1, car: s.carIndex, weather: s.weatherMode === 'AUTO' ? 'SUNNY' : s.weatherMode, timeMode: s.timeOfDay });
    this.screen = 'menu';
    this.result = null;
    this.emit();
  }

  deviceInfo(): DeviceInfo {
    const nav = (typeof navigator !== 'undefined' ? navigator : {}) as { deviceMemory?: number; hardwareConcurrency?: number };
    return {
      coarse: typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true,
      memoryGB: nav.deviceMemory,
      cores: nav.hardwareConcurrency,
      dpr: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
      width: typeof window !== 'undefined' ? window.innerWidth : 1280,
      height: typeof window !== 'undefined' ? window.innerHeight : 720,
    };
  }

  effectiveQuality(): Quality {
    return this.store.settings.autoQuality ? this.autoQ : this.store.settings.quality;
  }

  private applyQuality(): void {
    const q = this.effectiveQuality();
    this.renderer.setQuality(q);
    this.adaptive.setMin(GRAPHICS[q].minScale);
    this.adaptive.reset();
    this.renderer.setScale(1);
    this.emit();
  }

  private debugLine(): string {
    const i = this.renderer.info();
    return formatDebug({ fps: Math.round(this.fps), calls: i.calls, triangles: i.triangles, pixelRatio: i.pixelRatio, quality: this.effectiveQuality(), scale: this.renderer.scale });
  }

  toggleDebug(): void {
    this.showDebug = !this.showDebug;
    this.emit();
  }

  /** Forget all saved data (settings, calibration, high score) and start fresh. */
  resetAllData(): void {
    this.vision.disable();
    this.store.reset();
    this.keyboard.sensitivity = this.store.settings.steerSensitivity;
    this.autoQ = recommendQuality(this.deviceInfo());
    this.applyAudioVolumes();
    this.applyQuality();
    this.toMenu();
  }

  /** prefers-reduced-motion: calmer camera shake and lightning flashes. */
  private reduceMotionQuery(): void {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => { this.renderer.motionScale = mq.matches ? 0.25 : 1; };
    apply();
    mq.addEventListener?.('change', apply);
    this.detach.push(() => mq.removeEventListener?.('change', apply));
  }

  /** Fullscreen (not available on iPhone Safari); locks landscape afterwards where the browser allows it. */
  async toggleFullscreen(): Promise<void> {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else {
        await document.documentElement.requestFullscreen();
        await (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.('landscape').catch(() => undefined);
      }
    } catch {
      /* not allowed here */
    }
  }

  private applyAudioVolumes(): void {
    const s = this.store.settings;
    this.audio.setVolumes({ master: s.masterVolume, engine: s.engineVolume, music: s.musicVolume, sfx: s.sfxVolume });
  }

  updateSettings(patch: Partial<Settings>): void {
    const s = this.store.update(patch);
    this.keyboard.sensitivity = s.steerSensitivity;
    if ('quality' in patch || 'autoQuality' in patch) {
      if ('autoQuality' in patch && s.autoQuality) this.autoQ = recommendQuality(this.deviceInfo());
      this.applyQuality();
    }
    if ('timeOfDay' in patch) this.core.tod.setMode(s.timeOfDay);
    this.applyAudioVolumes();
    if ('carIndex' in patch) void this.audio.loadCar(s.carIndex).then(() => this.emit());
    if (this.screen === 'menu' && ('carIndex' in patch || 'weatherMode' in patch)) {
      this.core.reset({ seed: 1, car: s.carIndex, weather: s.weatherMode === 'AUTO' ? 'SUNNY' : s.weatherMode, timeMode: s.timeOfDay });
    }
    this.emit();
  }

  // ---------------------------------------------------------------- main loop
  private controls(dt: number): Controls {
    const k = this.keyboard.update(dt);
    const t = this.touch.update(dt);
    const manual = mergeControls(k, t);
    let ai: Controls | null = null;
    if (this.aiDriving()) {
      const v = this.vision.engine.state;
      ai = { steer: v.steer, throttle: v.throttle, brake: v.brake, nitro: v.nitro };
    }
    return combineInputs(ai, manual, {
      steer: this.keyboard.steerKeys || this.touch.dragging,
      gas: this.keyboard.gasKey || this.touch.gas,
      brake: this.keyboard.brakeKey || this.touch.brakeOn,
    });
  }

  private handle(events: GameEvent[]): void {
    for (const e of events) {
      this.event?.(e);
      this.audio.onEvent(e, { strikeDistance: this.core.weather.strike.distance });
      switch (e.type) {
        case 'overtake': this.notify(`OVERTAKE +${Math.round(e.bonus)}`, 'good', 900); break;
        case 'nearmiss': this.notify('NEAR MISS +50', 'info', 1200); break;
        case 'collision':
          this.notify(e.emergency ? 'EMERGENCY VEHICLE!  -5s' : 'COLLISION!', 'bad');
          this.renderer.addShake(0.55 + 0.45 * e.speedPct);
          break;
        case 'roadside': this.notify('ROADSIDE CRASH!', 'bad'); this.renderer.addShake(0.6); break;
        case 'pothole': this.renderer.addShake(0.3); break;
        case 'checkpoint': this.notify(`CHECKPOINT!  +${e.bonusTime}s`, 'good', 2500); break;
        case 'weather': this.notify(`WEATHER: ${e.name}`, 'info', 2200); break;
        case 'gameover': {
          const r = this.core.over as GameResult;
          const newHigh = this.store.recordRun(r.score, r.distanceM);
          this.result = { ...r, newHigh };
          this.screen = 'gameover';
          break;
        }
        default: break;
      }
    }
  }

  loop = (now: number): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const dtReal = Math.min(0.1, Math.max(0.0005, (now - this.last) / 1000));
    this.last = now;
    this.fps += (1 / dtReal - this.fps) * 0.05;
    const s = this.store.settings;
    let view: 'chase' | 'hood' | 'orbit' = s.viewMode;
    if (this.screen === 'menu') {
      // attract mode: the car drives itself while the camera circles it
      const ctrl = autopilot(this.core, 1, 0.75);
      this.stepSim(dtReal, ctrl);
      view = 'orbit';
    } else if (this.screen === 'playing') {
      const ctrl = this.controls(dtReal);
      this.lastCtrl = ctrl;
      this.braking = ctrl.brake > 0.1;
      if (this.vision.engine.state.calibrating) this.braking = false; // the race waits while the player calibrates
      else this.stepSim(dtReal, ctrl);
      this.attentionAlert(now);
    } else if (this.screen === 'gameover') {
      view = 'orbit';
    }
    this.audio.update(this.audioFrame(dtReal));
    if (this.contextLost) return;
    if (this.screen === 'garage') {
      const g = this.renderer.getGarage();
      g.setCar(s.carIndex, s.paintIdx[s.carIndex] ?? 0, s.wheelIdx[s.carIndex] ?? 0);
      this.renderer.renderGarage(dtReal);
    } else {
      const look = { paintIdx: s.paintIdx[this.core.carIndex] ?? 0, wheelIdx: s.wheelIdx[this.core.carIndex] ?? 0 };
      this.renderer.render(this.core, this.screen === 'paused' ? 0 : dtReal, view, look, this.braking && this.screen === 'playing');
    }
    this.adaptResolution(dtReal);
    const interval = this.screen === 'playing' ? 66 : this.vision.status === 'running' ? 100 : 250;
    if (now - this.lastEmit > interval) {
      this.lastEmit = now;
      this.emit();
    }
  };

  /** What the audio engine needs to know this frame (silent unless a race is actually running). */
  audioFrame(dt: number): AudioFrame {
    const p = this.core.player;
    const racing = this.screen === 'playing' && !this.vision.engine.state.calibrating;
    const em = racing ? this.core.traffic.nearestEmergencyInfo(p) : null;
    const env = this.core.environment;
    return {
      dt,
      active: racing,
      carIndex: this.core.carIndex,
      rpm: p.rpm,
      throttle: this.lastCtrl.throttle,
      speedPct: p.speed / V_BASE,
      brake: this.lastCtrl.brake,
      skid: p.skid,
      rain: env.rain,
      wet: env.wet,
      nitro: p.nitroActive,
      offroad: p.offroad,
      steerPan: p.steer,
      siren: em ? { dz: em.dz, dx: em.dx } : null,
      traffic: racing ? this.core.traffic.cars.filter((c) => Math.abs(c.z - p.z) < 140).map((c) => ({ id: c.id, dz: c.z - p.z, dx: c.x - p.x, speed: c.speed })) : [],
    };
  }

  /** Repeat the alert sound while the driver keeps looking away. */
  private attentionAlert(now: number): void {
    const v = this.vision.engine.state;
    if (v.attentionWarning && this.store.settings.attentionMonitor && now - this.lastAlert > 1200) {
      this.lastAlert = now;
      this.audio.playUi('alert');
    }
  }

  private stepSim(dt: number, ctrl: Controls): void {
    const steps = Math.max(1, Math.ceil(dt / (1 / 60)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      const ev = this.core.update(h, ctrl);
      if (ev.length) this.handle(ev);
      if (this.core.over && this.screen !== 'gameover') break;
    }
  }

  /** Dynamic resolution; in AUTO mode a persistently slow device also drops a whole graphics preset. */
  private adaptResolution(dt: number): void {
    if (this.contextLost || this.screen === 'paused') return;
    const r = this.adaptive.update(dt);
    if (Math.abs(r.scale - this.renderer.scale) > 1e-6) this.renderer.setScale(r.scale);
    if (r.downgrade && this.store.settings.autoQuality && this.autoQ !== 'low') {
      this.autoQ = lower(this.autoQ);
      this.applyQuality();
      this.notify(`Graphics lowered to ${GRAPHICS[this.autoQ].label.toUpperCase()} for smoother play`, 'info', 3500);
    }
  }
}
