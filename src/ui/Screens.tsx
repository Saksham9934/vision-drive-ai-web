import { useState } from 'react';
import { CARS, QUALITY_LEVELS, TIME_MODES, WEATHER_MODES } from '../config/constants.ts';
import type { Quality } from '../config/constants.ts';
import type { GameHost, HudState } from '../app/GameHost.ts';
import type { WeatherMode } from '../game/weather.ts';
import type { Settings } from '../storage/storage.ts';

const Stat = ({ label, value, max }: { label: string; value: number; max: number }) => (
  <div className="stat">
    <span>{label}</span>
    <div className="bar small"><div className="fill rpm" style={{ width: `${Math.min(100, (value / max) * 100)}%` }} /></div>
  </div>
);

export function MainMenu({ host, hud, onSettings, onControls, onVision }: { host: GameHost; hud: HudState; onSettings: () => void; onControls: () => void; onVision: () => void }) {
  const s = hud.settings;
  const car = CARS[s.carIndex] ?? CARS[0]!;
  const cycle = (d: number) => host.updateSettings({ carIndex: (s.carIndex + d + CARS.length) % CARS.length });
  return (
    <div className="panel menu">
      <h1 className="logo">VISION<span>DRIVE</span> AI</h1>
      <p className="tag">Browser racing simulator · keyboard, touch &amp; webcam AI controls</p>
      <div className="car-select">
        <button className="arrow" onClick={() => cycle(-1)} aria-label="Previous car">‹</button>
        <div className="car-card">
          <div className="car-class">{car.cls}</div>
          <div className="car-title">{car.name}</div>
          <div className="car-desc">{car.desc}</div>
          <div className="car-specs">{car.engine} · {car.hp} HP · {car.kmh} km/h · 0-100 in {car.zero100}s</div>
          <Stat label="TOP SPEED" value={car.top} max={1.2} />
          <Stat label="ACCELERATION" value={car.accel} max={1.3} />
          <Stat label="HANDLING" value={car.handling} max={1.1} />
          <Stat label="BRAKES" value={car.brake} max={1.2} />
        </div>
        <button className="arrow" onClick={() => cycle(1)} aria-label="Next car">›</button>
      </div>
      <div className="chips" role="group" aria-label="Time of day">
        {TIME_MODES.map((t) => (
          <button key={t} className={`chip ${s.timeOfDay === t ? 'on' : ''}`} onClick={() => host.updateSettings({ timeOfDay: t })}>{t === 'CYCLE' ? 'DAY/NIGHT CYCLE' : t}</button>
        ))}
      </div>
      <div className="chips" role="group" aria-label="Weather">
        {WEATHER_MODES.map((w) => (
          <button key={w} className={`chip ${s.weatherMode === w ? 'on' : ''}`} onClick={() => host.updateSettings({ weatherMode: w as WeatherMode })}>{w}</button>
        ))}
      </div>
      <button className="btn primary" onClick={() => void host.start()} disabled={hud.starting} autoFocus>
        {hud.starting ? 'STARTING CAMERA & AI…' : 'START RACE'}
      </button>
      {hud.settings.aiControls && !hud.starting && <p className="tag">AI controls are ON — the camera starts when you press START RACE.</p>}
      <div className="row">
        <button className="btn" onClick={() => host.openGarage()}>GARAGE</button>
        <button className="btn" onClick={onVision}>AI VISION SETUP</button>
        <button className="btn" onClick={onControls}>CONTROLS</button>
        <button className="btn" onClick={onSettings}>SETTINGS</button>
      </div>
      <p className="foot">High score: {hud.highScore.toLocaleString()} · Best distance: {(s.bestDistanceM / 1000).toFixed(2)} km</p>
    </div>
  );
}

export function ControlsHelp({ onBack }: { onBack: () => void }) {
  const rows: [string, string][] = [
    ['W / ↑', 'Accelerate'], ['S / ↓', 'Brake'], ['A D / ← →', 'Steer'], ['Shift / Space', 'Nitro'], ['Esc / P', 'Pause'],
    ['C', 'Calibrate the camera (AI controls)'], ['Camera', 'Hands like on a wheel: tilt to steer, open palm = gas, fist = brake, hands high = nitro'],
    ['Touch', 'Drag the wheel, hold GAS / BRAKE / NITRO'],
  ];
  return (
    <div className="panel">
      <h2>CONTROLS</h2>
      <table className="keys"><tbody>{rows.map(([k, v]) => (<tr key={k}><th>{k}</th><td>{v}</td></tr>))}</tbody></table>
      <p className="foot">Curves push the car outward: steer into them or lift off. Watch the 60 s clock — checkpoints every 1.5 km add 25 s.</p>
      <button className="btn primary" onClick={onBack}>BACK</button>
    </div>
  );
}

const Slider = ({ label, value, min = 0, max = 1, step = 0.05, onChange }: { label: string; value: number; min?: number; max?: number; step?: number; onChange: (v: number) => void }) => (
  <label className="slider">
    <span>{label}</span>
    <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} />
    <output>{Math.round(value * 100)}%</output>
  </label>
);

export function SettingsPanel({ host, s, hud, onBack }: { host: GameHost; s: Settings; hud: HudState; onBack: () => void }) {
  const set = (p: Partial<Settings>) => host.updateSettings(p);
  return (
    <div className="panel">
      <h2>SETTINGS</h2>
      <Slider label="Master volume" value={s.masterVolume} onChange={(v) => set({ masterVolume: v })} />
      <Slider label="Engine volume" value={s.engineVolume} onChange={(v) => set({ engineVolume: v })} />
      <Slider label="Music volume (not available yet)" value={s.musicVolume} onChange={(v) => set({ musicVolume: v })} />
      <Slider label="Effects volume" value={s.sfxVolume} onChange={(v) => set({ sfxVolume: v })} />
      <Slider label="Steering sensitivity" value={s.steerSensitivity} min={0.3} max={1.5} onChange={(v) => set({ steerSensitivity: v })} />
      <div className="field">
        <span>Graphics</span>
        <div className="chips">
          <button className={`chip ${s.autoQuality ? 'on' : ''}`} onClick={() => set({ autoQuality: true })}>AUTO</button>
          {QUALITY_LEVELS.map((q) => (<button key={q} className={`chip ${!s.autoQuality && s.quality === q ? 'on' : ''}`} onClick={() => set({ quality: q as Quality, autoQuality: false })}>{q.toUpperCase()}</button>))}
        </div>
        <small className="foot left">
          In use: <b>{hud.quality.toUpperCase()}</b>{s.autoQuality ? ' (AUTO picked this for your device and lowers it if the frame rate stays poor)' : ''}.
          Low = fewest effects for phones / weak laptops; Ultra = longest view distance and densest rain. Press F3 in the game for an FPS / draw-call readout.
        </small>
      </div>
      <div className="field">
        <span>Time of day</span>
        <div className="chips">
          {TIME_MODES.map((t) => (<button key={t} className={`chip ${s.timeOfDay === t ? 'on' : ''}`} onClick={() => set({ timeOfDay: t })}>{t}</button>))}
        </div>
      </div>
      <div className="field">
        <span>Camera</span>
        <div className="chips">
          {(['chase', 'hood'] as const).map((v) => (<button key={v} className={`chip ${s.viewMode === v ? 'on' : ''}`} onClick={() => set({ viewMode: v })}>{v.toUpperCase()}</button>))}
        </div>
      </div>
      <div className="field">
        <span>Touch controls</span>
        <div className="chips">
          {(['auto', 'on', 'off'] as const).map((v) => (<button key={v} className={`chip ${s.showTouchControls === v ? 'on' : ''}`} onClick={() => set({ showTouchControls: v })}>{v.toUpperCase()}</button>))}
        </div>
      </div>
      <div className="field">
        <span>Attention monitor (camera)</span>
        <div className="chips">
          {([true, false] as const).map((v) => (<button key={String(v)} className={`chip ${s.attentionMonitor === v ? 'on' : ''}`} onClick={() => set({ attentionMonitor: v })}>{v ? 'ON' : 'OFF'}</button>))}
        </div>
      </div>
      <div className="field">
        <span>Vision panel during the race</span>
        <div className="chips">
          {([true, false] as const).map((v) => (<button key={String(v)} className={`chip ${s.showVisionPanel === v ? 'on' : ''}`} onClick={() => set({ showVisionPanel: v })}>{v ? 'SHOW' : 'HIDE'}</button>))}
        </div>
      </div>
      <p className="foot">Audio: {hud.audioMessage || 'starts after your first click'}. Master, engine and effects volumes apply instantly; there is no music yet. Settings are stored in this browser only.</p>
      <ResetButton host={host} />
      <button className="btn primary" onClick={onBack}>BACK</button>
    </div>
  );
}

function ResetButton({ host }: { host: GameHost }) {
  const [armed, setArmed] = useState(false);
  return (
    <button className={`btn ${armed ? 'danger' : ''}`} onClick={() => { if (armed) { host.resetAllData(); setArmed(false); } else setArmed(true); }} onBlur={() => setArmed(false)}>
      {armed ? 'CLICK AGAIN TO ERASE ALL SAVED DATA' : 'RESET ALL SAVED DATA'}
    </button>
  );
}

export function PauseMenu({ host }: { host: GameHost }) {
  return (
    <div className="panel small">
      <h2>PAUSED</h2>
      <button className="btn primary" onClick={() => host.resume()} autoFocus>RESUME</button>
      <button className="btn" onClick={() => host.restart()}>RESTART</button>
      <button className="btn" onClick={() => host.toMenu()}>MAIN MENU</button>
    </div>
  );
}

export function GameOver({ host, hud }: { host: GameHost; hud: HudState }) {
  const r = hud.result;
  if (!r) return null;
  return (
    <div className="panel small">
      <h2>{r.reason.toUpperCase()}</h2>
      {r.newHigh && <div className="newhigh">NEW HIGH SCORE!</div>}
      <table className="keys"><tbody>
        <tr><th>Score</th><td>{r.score.toLocaleString()}</td></tr>
        <tr><th>Distance</th><td>{(r.distanceM / 1000).toFixed(2)} km</td></tr>
        <tr><th>Top speed</th><td>{Math.round(r.maxKmh)} km/h</td></tr>
        <tr><th>Cars overtaken</th><td>{r.overtaken}</td></tr>
        <tr><th>High score</th><td>{hud.highScore.toLocaleString()}</td></tr>
      </tbody></table>
      <button className="btn primary" onClick={() => host.restart()} autoFocus>RACE AGAIN</button>
      <button className="btn" onClick={() => host.toMenu()}>MAIN MENU</button>
    </div>
  );
}
