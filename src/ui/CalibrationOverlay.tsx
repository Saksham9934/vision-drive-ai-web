import type { GameHost, HudState } from '../app/GameHost.ts';
import { CALIB_STEPS } from '../vision/calibration.ts';
import { SteeringWheel } from './VisionPanel.tsx';

const DEMO_STEER = [0, -1, 1];

/** Interactive calibration guide: centre -> full left -> full right, with a live progress bar. */
export function CalibrationOverlay({ host, hud }: { host: GameHost; hud: HudState }) {
  const v = hud.vision;
  if (!v.calibrating) return null;
  const step = CALIB_STEPS[Math.min(v.calibStep, CALIB_STEPS.length - 1)]!;
  const holding = v.calibProgress * step.duration >= step.lead;
  return (
    <div className="calib" role="dialog" aria-label="Calibration">
      <div className="calib-card">
        <div className="calib-steps">
          {CALIB_STEPS.map((s, i) => (
            <span key={s.name} className={`calib-dot ${i === v.calibStep ? 'on' : i < v.calibStep ? 'done' : ''}`}>{i + 1}. {s.name}</span>
          ))}
        </div>
        <SteeringWheel steer={DEMO_STEER[v.calibStep] ?? 0} />
        <div className="calib-msg">{v.calibMessage}</div>
        <div className="bar"><div className={`fill ${holding ? 'health' : 'rpm'}`} style={{ width: `${Math.round(v.calibProgress * 100)}%` }} /></div>
        <div className="calib-sub">{holding ? 'Hold still … recording' : 'Get into position …'} {v.hands < 2 ? '· show BOTH hands to the camera' : ''}</div>
        <button className="btn" onClick={() => host.cancelCalibration()}>CANCEL (Esc)</button>
      </div>
    </div>
  );
}
