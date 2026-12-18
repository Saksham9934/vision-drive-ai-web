import { useEffect, useRef } from 'react';
import type { GameHost, HudState } from '../app/GameHost.ts';
import { drawVision } from '../vision/draw.ts';
import type { Ctx2D } from '../vision/draw.ts';

/** Camera image (mirrored if enabled) + tracking overlay, drawn on one canvas. The real <video> stays hidden so it keeps running when the panel is collapsed. */
export function VisionCanvas({ host }: { host: GameHost }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    let lastT = -1;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const c = ref.current;
      if (!c) return;
      const video = host.vision.video;
      const eng = host.vision.engine;
      const L = eng.latest;
      if (video.readyState < 2) return;
      if (video.currentTime === lastT && c.width === L.frameW) return; // nothing new to show
      lastT = video.currentTime;
      if (c.width !== L.frameW || c.height !== L.frameH) {
        c.width = L.frameW;
        c.height = L.frameH;
      }
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.save();
      if (host.store.settings.mirrorCamera) {
        ctx.translate(c.width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(video, 0, 0, c.width, c.height);
      ctx.restore();
      drawVision(ctx as unknown as Ctx2D, c.width, c.height, L, eng.state);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [host]);
  return <canvas ref={ref} className="vp-canvas" width={640} height={480} />;
}

export function SteeringWheel({ steer }: { steer: number }) {
  return (
    <svg className="vp-wheel" viewBox="0 0 100 100" aria-label="Virtual steering wheel">
      <g style={{ transform: `rotate(${Math.round(steer * 90)}deg)`, transformOrigin: '50px 50px', transition: 'transform 0.05s linear' }}>
        <circle cx="50" cy="50" r="42" fill="none" stroke="#e9f4ff" strokeWidth="7" />
        <circle cx="50" cy="50" r="9" fill="#19e3ff" />
        <line x1="50" y1="50" x2="12" y2="58" stroke="#e9f4ff" strokeWidth="6" strokeLinecap="round" />
        <line x1="50" y1="50" x2="88" y2="58" stroke="#e9f4ff" strokeWidth="6" strokeLinecap="round" />
        <line x1="50" y1="50" x2="50" y2="84" stroke="#e9f4ff" strokeWidth="6" strokeLinecap="round" />
        <rect x="46" y="6" width="8" height="12" rx="2" fill="#ff3d8b" />
      </g>
    </svg>
  );
}

const Bar = ({ label, value, cls }: { label: string; value: number; cls: string }) => (
  <div className="vp-bar">
    <span>{label}</span>
    <div className="bar small"><div className={`fill ${cls}`} style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%` }} /></div>
  </div>
);

export function VisionPanel({ host, hud, onCollapse }: { host: GameHost; hud: HudState; onCollapse?: () => void }) {
  const v = hud.vision;
  const s = hud.settings;
  const attPct = Math.min(1, v.awayTime / 2);
  return (
    <section className="vpanel" aria-label="AI vision panel">
      <header className="vp-head">
        <b>AI VISION</b>
        <span>{Math.round(v.fps)} FPS · {v.latencyMs.toFixed(0)} ms</span>
        {onCollapse && <button className="vp-x" onClick={onCollapse} aria-label="Collapse vision panel">▸</button>}
      </header>
      <div className="vp-cam">
        <VisionCanvas host={host} />
        {!v.cameraOk && <div className="vp-msg">{hud.visionStatus === 'starting' ? 'Starting camera…' : 'Camera off'}</div>}
        {v.attentionWarning && <div className="vp-warn">EYES ON THE ROAD!</div>}
      </div>
      <div className={`vp-gesture ${v.safety ? 'bad' : ''}`}>{v.gesture}</div>
      <div className="vp-row">
        <SteeringWheel steer={v.steer} />
        <div className="vp-bars">
          <Bar label="GAS" value={v.throttle} cls="rpm" />
          <Bar label="BRAKE" value={v.brake} cls="red" />
          <div className={`vp-nitro ${v.nitro ? 'on' : ''}`}>NITRO {v.nitro ? 'ON' : '—'}</div>
          <div className="vp-angle">{v.rawAngle >= 0 ? '+' : ''}{v.rawAngle.toFixed(0)}° wheel</div>
        </div>
      </div>
      <dl className="vp-grid">
        <dt>Hands</dt><dd>{v.hands} · {Math.round(v.handConf * 100)}%</dd>
        <dt>Head</dt><dd>{v.faceOk ? `yaw ${v.yaw.toFixed(0)}° pitch ${v.pitch.toFixed(0)}°` : '--'}</dd>
        <dt>Eyes</dt><dd>{v.faceOk ? `gaze ${v.gazeX.toFixed(2)}` : '--'}</dd>
        <dt>Attention</dt>
        <dd className={v.attentionWarning ? 'bad' : ''}>{v.lookStatus}
          <div className="bar small"><div className={`fill ${v.attentionWarning ? 'red' : 'rpm'}`} style={{ width: `${attPct * 100}%` }} /></div>
        </dd>
      </dl>
      {hud.visionError && <div className="vp-err">{hud.visionError}</div>}
      {v.status !== 'Tracking OK' && !hud.visionError && <div className="vp-err">{v.status}</div>}
      <div className="vp-actions">
        <button className="chip" onClick={() => host.startCalibration()} title="Shortcut: C">CALIBRATE (C)</button>
        <button className={`chip ${s.mirrorCamera ? 'on' : ''}`} onClick={() => host.updateSettings({ mirrorCamera: !s.mirrorCamera })}>MIRROR</button>
        <button className={`chip ${s.attentionMonitor ? 'on' : ''}`} onClick={() => host.updateSettings({ attentionMonitor: !s.attentionMonitor })}>ATTENTION</button>
      </div>
    </section>
  );
}
