import type { GameHost, HudState } from '../app/GameHost.ts';
import { VisionPanel } from './VisionPanel.tsx';

const GESTURES: [string, string][] = [
  ['Both hands up, like holding a wheel', 'Enables steering'],
  ['Right hand lower / left hand lower', 'Turn right / left (like turning a wheel)'],
  ['Open palms', 'Accelerate (one open hand = light throttle)'],
  ['Fist, or bring both hands together', 'Brake'],
  ['Both hands raised high', 'Nitro'],
  ['Both hands out of view', 'Safety slowdown'],
];

export function VisionSetup({ host, hud, onBack }: { host: GameHost; hud: HudState; onBack: () => void }) {
  const s = hud.settings;
  const running = hud.visionStatus === 'running';
  const starting = hud.visionStatus === 'starting';
  return (
    <div className="panel wide">
      <h2>AI VISION SETUP</h2>
      <p className="foot left">
        Your camera video is processed only inside this browser tab. Nothing is recorded or uploaded. The camera turns on only after you press the button below.
      </p>
      {!running && (
        <>
          <button className="btn primary" disabled={starting} onClick={() => void host.enableVision()}>
            {starting ? 'STARTING CAMERA & AI MODELS…' : 'ENABLE CAMERA & AI CONTROLS'}
          </button>
          {hud.visionError && <div className="vp-err">{hud.visionError}</div>}
          <p className="foot">No webcam? You can always drive with the keyboard or touch controls.</p>
        </>
      )}
      {running && (
        <>
          <VisionPanel host={host} hud={hud} />
          {hud.cameras.length > 1 && (
            <label className="field">
              <span>Camera</span>
              <select value={s.cameraDeviceId} onChange={(e) => void host.switchCamera(e.target.value)}>
                <option value="">Default</option>
                {hud.cameras.map((c) => (<option key={c.id} value={c.id}>{c.label}</option>))}
              </select>
            </label>
          )}
          <label className="slider">
            <span>Steering sensitivity</span>
            <input type="range" min={0.5} max={2} step={0.05} value={s.cameraSensitivity} onChange={(e) => host.updateSettings({ cameraSensitivity: parseFloat(e.target.value) })} />
            <output>{s.cameraSensitivity.toFixed(2)}x</output>
          </label>
          <label className="slider">
            <span>Steering smoothing</span>
            <input type="range" min={0.3} max={2} step={0.05} value={s.steerSmoothing} onChange={(e) => host.updateSettings({ steerSmoothing: parseFloat(e.target.value) })} />
            <output>{s.steerSmoothing.toFixed(2)}x</output>
          </label>
          <div className="row">
            <button className="btn" onClick={() => host.startCalibration()}>{s.calibration ? 'RE-CALIBRATE (C)' : 'CALIBRATE (C)'}</button>
            <button className="btn" onClick={() => host.disableVision()}>TURN OFF AI CONTROLS</button>
          </div>
          {!s.calibration && <p className="foot">Not calibrated yet. Calibrating takes 10 seconds and makes steering and the attention monitor accurate for you.</p>}
        </>
      )}
      <table className="keys"><tbody>{GESTURES.map(([g, a]) => (<tr key={g}><th>{g}</th><td>{a}</td></tr>))}</tbody></table>
      <p className="foot">Tip: sit about an arm&apos;s length from the camera with good light, hands visible. Keyboard keys always override the camera.</p>
      <button className="btn primary" onClick={onBack}>BACK</button>
    </div>
  );
}
