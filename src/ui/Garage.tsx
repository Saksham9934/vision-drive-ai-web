import { CARS, PAINTS, WHEELS } from '../config/constants.ts';
import type { GameHost, HudState } from '../app/GameHost.ts';
import type { ViewPreset } from '../render/orbit.ts';

const VIEWS: [ViewPreset, string][] = [['three-quarter', '3/4'], ['front', 'FRONT'], ['side', 'SIDE'], ['rear', 'REAR'], ['top', 'TOP'], ['wheel', 'WHEEL']];

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

const Stat = ({ label, value, max }: { label: string; value: number; max: number }) => (
  <div className="stat">
    <span>{label}</span>
    <div className="bar small"><div className="fill rpm" style={{ width: `${Math.min(100, (value / max) * 100)}%` }} /></div>
  </div>
);

export function Garage({ host, hud }: { host: GameHost; hud: HudState }) {
  const s = hud.settings;
  const ci = s.carIndex;
  const car = CARS[ci] ?? CARS[0]!;
  const paintIdx = s.paintIdx[ci] ?? 0;
  const wheelIdx = s.wheelIdx[ci] ?? 0;
  const setAt = (arr: number[], v: number) => arr.map((x, k) => (k === ci ? v : x));
  const cycle = (d: number) => host.updateSettings({ carIndex: (ci + d + CARS.length) % CARS.length });
  return (
    <div className="garage">
      <aside className="g-panel g-left">
        <h2>GARAGE</h2>
        <div className="car-select">
          <button className="arrow" onClick={() => cycle(-1)} aria-label="Previous car">‹</button>
          <div className="car-card">
            <div className="car-class">{car.cls}</div>
            <div className="car-title">{car.name}</div>
            <div className="car-specs">{car.engine} · {car.hp} HP</div>
          </div>
          <button className="arrow" onClick={() => cycle(1)} aria-label="Next car">›</button>
        </div>
        <div className="car-desc">{car.desc}</div>
        <div className="spec-grid">
          <span>Top speed</span><b>{car.kmh} km/h</b>
          <span>0 – 100 km/h</span><b>{car.zero100} s</b>
          <span>Power</span><b>{car.hp} HP</b>
          <span>Engine</span><b>{car.engine}</b>
        </div>
        <Stat label="TOP SPEED" value={car.top} max={1.2} />
        <Stat label="ACCELERATION" value={car.accel} max={1.3} />
        <Stat label="HANDLING" value={car.handling} max={1.1} />
        <Stat label="BRAKES" value={car.brake} max={1.2} />
        <Stat label="NITRO" value={car.nitro} max={125} />
        <p className="foot left">Drag to rotate · scroll or pinch to zoom</p>
      </aside>
      <aside className="g-panel g-right">
        <h3>PAINT · {PAINTS[paintIdx]?.name}</h3>
        <div className="swatches" role="group" aria-label="Paint">
          {PAINTS.map((p, i) => (
            <button key={p.name} className={`swatch ${i === paintIdx ? 'on' : ''}`} style={{ background: hex(p.hex) }} title={p.name} aria-label={p.name}
              onClick={() => host.updateSettings({ paintIdx: setAt(s.paintIdx, i) })} />
          ))}
        </div>
        <h3>WHEELS · {WHEELS[wheelIdx]?.name}</h3>
        <div className="wheel-list" role="group" aria-label="Wheels">
          {WHEELS.map((w, i) => (
            <button key={w.name} className={`chip ${i === wheelIdx ? 'on' : ''}`} onClick={() => host.updateSettings({ wheelIdx: setAt(s.wheelIdx, i) })}>
              <i style={{ background: hex(w.color) }} /> {w.name}
            </button>
          ))}
        </div>
        <h3>VIEW</h3>
        <div className="chips">
          {VIEWS.map(([v, label]) => (
            <button key={v} className={`chip ${hud.garageView === v ? 'on' : ''}`} onClick={() => host.garageGo(v)}>{label}</button>
          ))}
          <button className={`chip ${hud.autoRotate ? 'on' : ''}`} onClick={() => host.garageAutoRotate(!hud.autoRotate)}>AUTO-ROTATE</button>
        </div>
        <button className="btn primary" onClick={() => host.closeGarage()}>SAVE &amp; BACK</button>
      </aside>
    </div>
  );
}
