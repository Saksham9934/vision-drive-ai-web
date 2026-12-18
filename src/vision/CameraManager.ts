// Webcam access through getUserMedia. Only ever called from an explicit user action (the "Enable camera" button).

export type CameraErrorKind = 'insecure' | 'unsupported' | 'denied' | 'notfound' | 'busy' | 'unknown';
export interface CameraProblem { kind: CameraErrorKind; message: string }

/** Turn a getUserMedia failure into a message a player can act on. Pure, so it is unit-tested. */
export function describeCameraError(e: unknown, secureContext = true): CameraProblem {
  if (!secureContext) return { kind: 'insecure', message: 'The camera only works on https:// pages (or localhost). Open the HTTPS address of the game.' };
  const name = (e as { name?: string } | null)?.name ?? '';
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
    case 'PermissionDeniedError':
      return { kind: 'denied', message: 'Camera permission was denied. Allow camera access for this site in the browser address bar, then try again.' };
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return { kind: 'notfound', message: 'No camera was found (or the selected camera is unavailable). Plug in a webcam or choose another camera.' };
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return { kind: 'busy', message: 'The camera is in use by another app or tab. Close it and try again.' };
    case 'TypeError':
      return { kind: 'unsupported', message: 'This browser does not support camera access.' };
    default:
      return { kind: 'unknown', message: `Could not start the camera${(e as Error | null)?.message ? `: ${(e as Error).message}` : '.'}` };
  }
}

export class CameraError extends Error {
  kind: CameraErrorKind;
  constructor(p: CameraProblem) {
    super(p.message);
    this.name = 'CameraError';
    this.kind = p.kind;
  }
}

export interface CameraDevice { id: string; label: string }

export class CameraManager {
  video: HTMLVideoElement;
  stream: MediaStream | null = null;

  constructor() {
    this.video = document.createElement('video');
    this.video.playsInline = true;
    this.video.muted = true;
    this.video.autoplay = true;
    this.video.setAttribute('playsinline', '');
  }

  static supported(): boolean {
    return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  }

  /** Open the camera (preferably the given device) at ~640x480 and wait for the first frame. */
  async start(deviceId = ''): Promise<void> {
    this.stop();
    if (!window.isSecureContext) throw new CameraError(describeCameraError(null, false));
    if (!CameraManager.supported()) throw new CameraError({ kind: 'unsupported', message: 'This browser does not support camera access.' });
    const video: MediaTrackConstraints = { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 60 } };
    if (deviceId) video.deviceId = { exact: deviceId };
    else video.facingMode = 'user';
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
    } catch (e) {
      if (deviceId && (e as { name?: string }).name === 'OverconstrainedError') return this.start(''); // saved camera unplugged
      throw new CameraError(describeCameraError(e));
    }
    this.video.srcObject = this.stream;
    try {
      await this.video.play();
    } catch (e) {
      this.stop();
      throw new CameraError(describeCameraError(e));
    }
    if (this.video.readyState < 2) {
      await new Promise<void>((resolve) => {
        const done = () => resolve();
        this.video.addEventListener('loadeddata', done, { once: true });
        setTimeout(done, 4000);
      });
    }
    // if the camera disappears (unplugged), stop cleanly
    this.stream.getVideoTracks()[0]?.addEventListener('ended', () => this.stop());
  }

  stop(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  get active(): boolean {
    return !!this.stream && this.stream.getVideoTracks().some((t) => t.readyState === 'live');
  }

  async devices(): Promise<CameraDevice[]> {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      return all.filter((d) => d.kind === 'videoinput').map((d, i) => ({ id: d.deviceId, label: d.label || `Camera ${i + 1}` }));
    } catch {
      return [];
    }
  }
}
