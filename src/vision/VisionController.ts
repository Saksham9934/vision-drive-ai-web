// Browser glue: camera + MediaPipe + VisionEngine. Frames are pulled with requestVideoFrameCallback (one callback per NEW camera frame,
// independent of the render loop); the heavy lifting runs on the GPU delegate where available so the game loop keeps its frame rate.
import { CameraError, CameraManager } from './CameraManager.ts';
import type { CameraDevice } from './CameraManager.ts';
import { loadMediaPipeTrackers } from './mediapipeTrackers.ts';
import { VisionEngine } from './VisionEngine.ts';
import type { Schedule, VisionConfig } from './VisionEngine.ts';
import type { CalibrationData } from './types.ts';

export type VisionStatus = 'off' | 'starting' | 'running' | 'error';

type VideoWithRvfc = HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number; cancelVideoFrameCallback?: (id: number) => void };

export class VisionController {
  camera = new CameraManager();
  engine: VisionEngine;
  status: VisionStatus = 'off';
  error = '';
  devices: CameraDevice[] = [];
  onChange: () => void;

  constructor(getConfig: () => VisionConfig, onCalibrated: (c: CalibrationData) => void, onChange: () => void) {
    this.engine = new VisionEngine(getConfig, onCalibrated, () => performance.now());
    this.onChange = onChange;
  }

  get video(): HTMLVideoElement {
    return this.camera.video;
  }

  /** Must be called from a user gesture (button click): asks for permission, loads the models, starts tracking. */
  async enable(deviceId = ''): Promise<void> {
    if (this.status === 'starting') return;
    this.disable();
    this.status = 'starting';
    this.error = '';
    this.onChange();
    try {
      await this.camera.start(deviceId);
      this.devices = await this.camera.devices();
      const trackers = await loadMediaPipeTrackers();
      if (this.status !== 'starting') {
        trackers.hands?.close();
        trackers.face?.close();
        return; // disabled while loading
      }
      this.engine.attach(trackers);
      this.engine.run(this.camera.video, this.scheduler());
      this.status = 'running';
      if (!trackers.hands) this.error = trackers.errors.join(' | ') || 'Hand tracking could not start.';
    } catch (e) {
      this.camera.stop();
      this.status = 'error';
      this.error = e instanceof CameraError || e instanceof Error ? e.message : String(e);
    }
    this.onChange();
  }

  disable(): void {
    this.engine.stop();
    this.camera.stop();
    this.status = 'off';
    this.error = '';
    this.onChange();
  }

  private scheduler(): Schedule {
    const video = this.camera.video as VideoWithRvfc;
    return (cb) => {
      if (video.requestVideoFrameCallback) {
        const id = video.requestVideoFrameCallback(cb);
        return () => video.cancelVideoFrameCallback?.(id);
      }
      const id = window.setTimeout(cb, 33);
      return () => window.clearTimeout(id);
    };
  }
}
