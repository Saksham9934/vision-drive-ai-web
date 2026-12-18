// Copies the MediaPipe WASM runtime out of node_modules and downloads the two model files into public/, so the deployed site
// serves everything itself (no CDN needed at run time). Runs after `npm install`; never fails the install.
// Set SKIP_VISION_ASSETS=1 to skip. Run manually with: npm run setup:vision
import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync, renameSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pub = join(root, 'public');
const MODELS = [
  ['hand_landmarker.task', 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'],
  ['face_landmarker.task', 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'],
];
const MIN_BYTES = 100_000;
const log = (m) => console.log(`[vision-assets] ${m}`);

if (process.env.SKIP_VISION_ASSETS) {
  log('skipped (SKIP_VISION_ASSETS is set)');
  process.exit(0);
}

// 1) WASM runtime (must match the installed @mediapipe/tasks-vision version, so it is copied, never downloaded)
const wasmSrc = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const wasmDst = join(pub, 'mediapipe', 'wasm');
if (existsSync(wasmSrc)) {
  mkdirSync(wasmDst, { recursive: true });
  cpSync(wasmSrc, wasmDst, { recursive: true });
  log(`copied ${readdirSync(wasmDst).length} WASM files to public/mediapipe/wasm`);
} else {
  log('WARNING: node_modules/@mediapipe/tasks-vision/wasm not found - run "npm install" first. AI webcam controls will be unavailable.');
}

// 2) models (downloaded once; ~8 MB total)
mkdirSync(join(pub, 'models'), { recursive: true });
for (const [name, url] of MODELS) {
  const dst = join(pub, 'models', name);
  if (existsSync(dst) && statSync(dst).size > MIN_BYTES) {
    log(`${name}: already present`);
    continue;
  }
  try {
    log(`${name}: downloading ...`);
    const res = await fetch(url, { signal: AbortSignal.timeout(90_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < MIN_BYTES) throw new Error(`file too small (${buf.length} bytes)`);
    const tmp = `${dst}.part`;
    writeFileSync(tmp, buf);
    renameSync(tmp, dst);
    log(`${name}: ok (${(buf.length / 1e6).toFixed(1)} MB)`);
  } catch (e) {
    log(`WARNING: ${name} could not be downloaded (${e instanceof Error ? e.message : e}). The game falls back to Google's model CDN at run time; ` +
      `or download it yourself from ${url} into public/models/.`);
  }
}
process.exit(0);
