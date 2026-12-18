import type { HudState } from '../app/GameHost.ts';

const fmtTime = (t: number): string => (t >= 10 ? Math.ceil(t).toString() : t.toFixed(1));
const fmtDist = (m: number): string => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`);

export function Hud({ hud }: { hud: HudState }) {
  const rpmPct = Math.min(100, (hud.rpm / 8200) * 100);
  const low = hud.timeLeft < 10;
  return (
    <div className="hud" aria-live="off">
      <div className="hud-top">
        <div className="hud-box">
          <span className="hud-label">SCORE</span>
          <span className="hud-value">{hud.score.toLocaleString()}</span>
          <span className="hud-sub">BEST {Math.max(hud.highScore, hud.score).toLocaleString()}</span>
        </div>
        <div className={`hud-box center ${low ? 'danger' : ''}`}>
          <span className="hud-label">TIME</span>
          <span className="hud-value big">{fmtTime(hud.timeLeft)}</span>
          <span className="hud-sub">CHECKPOINT {fmtDist(hud.toCheckpoint)}</span>
        </div>
        <div className="hud-box right">
          <span className="hud-label">DISTANCE</span>
          <span className="hud-value">{fmtDist(hud.distanceM)}</span>
          <span className="hud-sub">{hud.weather} · {hud.clock} · {hud.fps} FPS{hud.aiDriving ? ' · AI' : ''}</span>
        </div>
      </div>

      {(hud.vision.attentionWarning || hud.vision.safety || hud.vision.resuming) && (
        <div className="hud-alerts">
          {hud.vision.attentionWarning && <div className="alert-banner bad">EYES ON THE ROAD!</div>}
          {hud.vision.safety && <div className="alert-banner warn">HANDS LOST — SAFETY SLOWDOWN</div>}
          {hud.vision.resuming && !hud.vision.safety && <div className="alert-banner info">RESUMING…</div>}
        </div>
      )}
      <div className="hud-notices">
        {hud.notices.map((n) => (
          <div key={n.id} className={`notice ${n.tone}`}>{n.text}</div>
        ))}
      </div>

      <div className="hud-bottom">
        <div className="gauge-left">
          <div className="bar-label">DAMAGE</div>
          <div className="bar"><div className="fill health" style={{ width: `${hud.healthPct}%` }} /></div>
          <div className="bar-label">NITRO</div>
          <div className={`bar ${hud.nitroActive ? 'glow' : ''}`}><div className="fill nitro" style={{ width: `${Math.max(0, Math.min(100, hud.nitroPct))}%` }} /></div>
        </div>
        <div className="speedo">
          <div className="speed">{Math.round(hud.kmh)}<small>km/h</small></div>
          <div className="gear">{hud.gear}</div>
          <div className="rpm"><div className={`fill ${rpmPct > 88 ? 'red' : 'rpm'}`} style={{ width: `${rpmPct}%` }} /></div>
        </div>
        <div className="gauge-right">
          <div className="car-name">{hud.carName}</div>
        </div>
      </div>
    </div>
  );
}
