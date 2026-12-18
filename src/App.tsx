import { Component, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { GameHost } from './app/GameHost.ts';
import type { HudState } from './app/GameHost.ts';
import { DEFAULT_SETTINGS, SettingsStore } from './storage/storage.ts';
import type { KeyValueStorage } from './storage/storage.ts';
import { IDLE_VISION } from './vision/types.ts';
import { CalibrationOverlay } from './ui/CalibrationOverlay.tsx';
import { Garage } from './ui/Garage.tsx';
import { Hud } from './ui/Hud.tsx';
import { ControlsHelp, GameOver, MainMenu, PauseMenu, SettingsPanel } from './ui/Screens.tsx';
import { TouchControls } from './ui/TouchControls.tsx';
import { VisionPanel } from './ui/VisionPanel.tsx';
import { VisionSetup } from './ui/VisionSetup.tsx';

const noopSubscribe = () => () => {};
const EMPTY: HudState = {
  screen: 'menu', kmh: 0, rpm: 900, gear: 1, nitroPct: 100, nitroActive: false, healthPct: 100, timeLeft: 60, distanceM: 0, score: 0, highScore: 0,
  toCheckpoint: 1500, weather: 'SUNNY', carName: '', notices: [], result: null, fps: 60, settings: DEFAULT_SETTINGS,
  vision: IDLE_VISION, visionStatus: 'off', visionError: '', cameras: [], aiDriving: false, starting: false,
  quality: 'high', recommended: 'high', debug: '', contextLost: false,
  audioStatus: 'off', audioMessage: '', clock: '12:30', night: 0, garageView: 'three-quarter', autoRotate: true,
};

function safeStorage(): KeyValueStorage | null {
  try {
    const s = window.localStorage;
    s.setItem('vdai.probe', '1');
    s.removeItem('vdai.probe');
    return s;
  } catch {
    return null; // blocked (private mode / embedded frame): the game still runs, it just cannot save
  }
}

const isCoarse = (): boolean => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true;

function useMedia(query: string): boolean {
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(query).matches === true);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return undefined;
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    on();
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return m;
}

/** Last line of defence: a crash in the UI shows a recovery screen instead of a blank page. */
class ErrorBoundary extends Component<{ children: ReactNode }, { error: string }> {
  state = { error: '' };
  static getDerivedStateFromError(e: unknown): { error: string } {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div className="fatal">
        <div className="panel small" style={{ position: 'static', transform: 'none' }}>
          <h2>SOMETHING WENT WRONG</h2>
          <p className="foot">{this.state.error}</p>
          <button className="btn primary" onClick={() => window.location.reload()}>RELOAD</button>
        </div>
      </div>
    );
  }
}

export default function App() {
  return (
    <ErrorBoundary>
      <Game />
    </ErrorBoundary>
  );
}

function Game() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const camHostRef = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState<GameHost | null>(null);
  const [overlay, setOverlay] = useState<'none' | 'settings' | 'controls' | 'vision'>('none');
  const [collapsed, setCollapsed] = useState(false);
  const [error, setError] = useState('');
  const wide = useMedia('(min-width: 1000px)');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    let h: GameHost | null = null;
    try {
      h = new GameHost(canvas, new SettingsStore(safeStorage()));
      // The camera <video> lives here permanently (hidden), so tracking keeps running even when the panel is collapsed.
      camHostRef.current?.appendChild(h.vision.video);
      setHost(h);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    return () => h?.dispose();
  }, []);

  const hud = useSyncExternalStore(host ? host.subscribe : noopSubscribe, host ? host.getSnapshot : () => EMPTY);

  const fullscreen = () => void host?.toggleFullscreen();

  const touchOn = hud.settings.showTouchControls === 'on' || (hud.settings.showTouchControls === 'auto' && isCoarse());
  const racing = hud.screen === 'playing' || hud.screen === 'paused';
  const visionLive = hud.visionStatus === 'running' && hud.settings.showVisionPanel && racing;
  const side = visionLive && wide && !collapsed;
  const pip = visionLive && !wide && !collapsed;

  return (
    <div className={`app ${side ? 'with-side' : ''}`}>
      <div className="cam-host" ref={camHostRef} aria-hidden="true" />
      <div className="stage">
        <canvas ref={canvasRef} className="game-canvas" />
        {error && (
          <div className="panel small">
            <h2>WebGL not available</h2>
            <p>{error}</p>
            <p className="foot">Try Chrome, Edge or Firefox with hardware acceleration enabled.</p>
          </div>
        )}
        {host && (
          <>
            <button className="fs-btn" onClick={fullscreen} title="Fullscreen" aria-label="Toggle fullscreen">⛶</button>
            {hud.debug && <div className="debug">{hud.debug}</div>}
            {hud.contextLost && (
              <div className="panel small">
                <h2>GRAPHICS PAUSED</h2>
                <p className="foot">The browser reset the graphics card. The game resumes automatically; if it does not, reload the page.</p>
                <button className="btn" onClick={() => window.location.reload()}>RELOAD</button>
              </div>
            )}
            {racing && <Hud hud={hud} />}
            {hud.screen === 'playing' && touchOn && <TouchControls touch={host.touch} />}
            {hud.screen === 'playing' && <button className="pause-btn" onClick={() => host.pause()} aria-label="Pause">❚❚</button>}
            {visionLive && collapsed && <button className="vp-tab" onClick={() => setCollapsed(false)} aria-label="Show vision panel">AI ◂</button>}
            {pip && <div className="vp-pip"><VisionPanel host={host} hud={hud} onCollapse={() => setCollapsed(true)} /></div>}
            {hud.screen === 'menu' && overlay === 'none' && (
              <MainMenu host={host} hud={hud} onSettings={() => setOverlay('settings')} onControls={() => setOverlay('controls')} onVision={() => setOverlay('vision')} />
            )}
            {hud.screen === 'menu' && overlay === 'settings' && <SettingsPanel host={host} s={hud.settings} hud={hud} onBack={() => setOverlay('none')} />}
            {hud.screen === 'menu' && overlay === 'controls' && <ControlsHelp onBack={() => setOverlay('none')} />}
            {hud.screen === 'menu' && overlay === 'vision' && <VisionSetup host={host} hud={hud} onBack={() => setOverlay('none')} />}
            {hud.screen === 'garage' && <Garage host={host} hud={hud} />}
            {hud.screen === 'paused' && <PauseMenu host={host} />}
            {hud.screen === 'gameover' && <GameOver host={host} hud={hud} />}
            <CalibrationOverlay host={host} hud={hud} />
          </>
        )}
      </div>
      {host && side && (
        <aside className="side">
          <VisionPanel host={host} hud={hud} onCollapse={() => setCollapsed(true)} />
        </aside>
      )}
    </div>
  );
}
