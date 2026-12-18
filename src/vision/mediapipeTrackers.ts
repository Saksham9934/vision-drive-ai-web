// MediaPipe Tasks Vision (JavaScript) loaders. WASM + models are served from this site (see scripts/setup-vision-assets.mjs),
// with the official model CDN as a fallback for the two .task files. The page never needs a server beyond static hosting.
import type { Landmark } from './types.ts';
import type { FaceDetector, HandDetector, RawFace, RawHand, Trackers } from './VisionEngine.ts';

const MODEL_FALLBACK = {
  hand: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
  face: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
};

const baseUrl = (): string => new URL('./', document.baseURI).href;

/** A URL is usable when it answers with a real file (static hosts / SPA rewrites often answer 200 + HTML for missing files). */
async function usable(url: string, minBytes: number): Promise<boolean> {
  try {
    const r = await fetch(url, { method: 'HEAD' });
    if (!r.ok) return false;
    if ((r.headers.get('content-type') ?? '').includes('text/html')) return false;
    const len = Number(r.headers.get('content-length') ?? '0');
    return len === 0 || len >= minBytes;
  } catch {
    return false;
  }
}

async function modelUrl(local: string, fallback: string): Promise<string> {
  const url = baseUrl() + local;
  return (await usable(url, 100_000)) ? url : fallback;
}

async function withDelegate<T>(make: (delegate: 'GPU' | 'CPU') => Promise<T>): Promise<T> {
  try {
    return await make('GPU');
  } catch {
    return make('CPU'); // some browsers / drivers cannot run the GPU delegate
  }
}

export async function loadMediaPipeTrackers(): Promise<Trackers> {
  const errors: string[] = [];
  let mp: typeof import('@mediapipe/tasks-vision');
  try {
    mp = await import('@mediapipe/tasks-vision');
  } catch (e) {
    return { hands: null, face: null, errors: [`MediaPipe could not be loaded: ${e instanceof Error ? e.message : String(e)}`] };
  }
  const wasm = baseUrl() + 'mediapipe/wasm';
  if (!(await usable(`${wasm}/vision_wasm_internal.wasm`, 100_000))) {
    return { hands: null, face: null, errors: ['MediaPipe WASM files are missing from the site (run "npm run setup:vision" and rebuild).'] };
  }
  let fileset: Awaited<ReturnType<typeof mp.FilesetResolver.forVisionTasks>>;
  try {
    fileset = await mp.FilesetResolver.forVisionTasks(wasm);
  } catch (e) {
    return { hands: null, face: null, errors: [`MediaPipe runtime failed to start: ${e instanceof Error ? e.message : String(e)}`] };
  }

  let hands: HandDetector | null = null;
  let face: FaceDetector | null = null;
  try {
    const modelAssetPath = await modelUrl('models/hand_landmarker.task', MODEL_FALLBACK.hand);
    const lm = await withDelegate((delegate) => mp.HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath, delegate }, runningMode: 'VIDEO', numHands: 2,
      minHandDetectionConfidence: 0.55, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5,
    }));
    hands = {
      detect(video: unknown, tsMs: number): RawHand[] {
        const res = lm.detectForVideo(video as HTMLVideoElement, tsMs);
        return (res.landmarks ?? []).map((l, i) => ({
          landmarks: l.map((p) => ({ x: p.x, y: p.y, z: p.z }) as Landmark),
          score: res.handedness?.[i]?.[0]?.score ?? 0,
        }));
      },
      close: () => lm.close(),
    };
  } catch (e) {
    errors.push(`hand model failed to load: ${e instanceof Error ? e.message : String(e)}`);
  }
  try {
    const modelAssetPath = await modelUrl('models/face_landmarker.task', MODEL_FALLBACK.face);
    const lm = await withDelegate((delegate) => mp.FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath, delegate }, runningMode: 'VIDEO', numFaces: 1,
      minFaceDetectionConfidence: 0.5, minFacePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
    }));
    face = {
      detect(video: unknown, tsMs: number): RawFace | null {
        const res = lm.detectForVideo(video as HTMLVideoElement, tsMs);
        const f = res.faceLandmarks?.[0];
        return f ? { landmarks: f.map((p) => ({ x: p.x, y: p.y, z: p.z }) as Landmark) } : null;
      },
      close: () => lm.close(),
    };
  } catch (e) {
    errors.push(`face model failed to load: ${e instanceof Error ? e.message : String(e)}`);
  }
  return { hands, face, errors };
}
