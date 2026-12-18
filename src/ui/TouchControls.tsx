import { useRef } from 'react';
import type { MouseEvent as RMouseEvent, PointerEvent as RPointerEvent } from 'react';
import type { TouchInput } from '../input/controls.ts';

export function TouchControls({ touch }: { touch: TouchInput }) {
  const wheelRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);

  const move = (e: RPointerEvent<HTMLDivElement>) => {
    const el = wheelRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    touch.setWheelFromPointer(r.left + r.width / 2, r.top + r.height / 2, e.clientX, e.clientY);
    if (knobRef.current) knobRef.current.style.transform = `rotate(${touch.wheelDeg}deg)`;
  };
  const release = () => {
    touch.releaseWheel();
    if (knobRef.current) knobRef.current.style.transform = 'rotate(0deg)';
  };
  const hold = (key: 'gas' | 'brakeOn' | 'nitroOn') => ({
    onPointerDown: (e: RPointerEvent<HTMLButtonElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      touch[key] = true;
    },
    onPointerUp: () => { touch[key] = false; },
    onPointerCancel: () => { touch[key] = false; },
    onContextMenu: (e: RMouseEvent) => e.preventDefault(),
  });

  return (
    <div className="touch">
      <div
        className="wheel"
        ref={wheelRef}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); move(e); }}
        onPointerMove={(e) => { if (touch.dragging) move(e); }}
        onPointerUp={release}
        onPointerCancel={release}
      >
        <div className="wheel-knob" ref={knobRef}><i /></div>
      </div>
      <div className="pedals">
        <button className="pedal nitro" {...hold('nitroOn')}>NITRO</button>
        <button className="pedal brake" {...hold('brakeOn')}>BRAKE</button>
        <button className="pedal gas" {...hold('gas')}>GAS</button>
      </div>
    </div>
  );
}
