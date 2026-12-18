// Constants ported from the Python desktop game (config/settings.py), converted to metres / seconds.
// Gameplay uses a "normalised x": 0 = road centre, +-1 = road edges (+-ROAD_HALF metres), clamp +-X_LIM (grass).

export const V_BASE = 240 / 3.6; // m/s, the desktop game's MAX_SPEED (240 km/h at top = 1.0)
export const KMH = 3.6;
export const LANES = 4;
export const LANE_W = 3.6; // m
export const ROAD_HALF = (LANES * LANE_W) / 2; // 7.2 m = normalised x of 1
export const X_LIM = 2.4;
export const SEG_M = 4; // road segment length in metres
export const CURVE_K = 0.0006; // heading change (rad) per curve unit per segment (curve 5 => radius ~1.3 km)
export const ELEV_K = 0.18; // metres of climb per (y unit * SEG_M)
export const CHECKPOINT_M = 1500;
export const START_TIME = 60;
export const CHECKPOINT_BONUS = 25;
export const GEAR_KMH = [0, 40, 80, 120, 165, 210, 400];
export const PLAYER_W = 0.3; // normalised
export const PLAYER_LEN = 4.6; // m
export const LANE_X: number[] = Array.from({ length: LANES }, (_, i) => -1 + (2 * i + 1) / LANES);

export interface CarSpec {
  name: string;
  cls: string;
  top: number;
  accel: number;
  handling: number;
  brake: number;
  nitro: number;
  color: number;
  hp: number;
  kmh: number;
  zero100: number;
  engine: string;
  desc: string;
  len: number;
  width: number;
}

export const CARS: CarSpec[] = [
  { name: 'AURORA GT', cls: 'STREET SPORTS', top: 0.96, accel: 0.95, handling: 1.02, brake: 0.95, nitro: 100, color: 0x00dcff,
    hp: 640, kmh: 290, zero100: 3.6, engine: 'V8', desc: 'Front-engine grand tourer. Balanced and forgiving.', len: 4.6, width: 1.9 },
  { name: 'VORTEX SV', cls: 'SUPERCAR', top: 1.06, accel: 1.05, handling: 1.0, brake: 1.05, nitro: 105, color: 0xff4650,
    hp: 820, kmh: 335, zero100: 2.9, engine: 'V10', desc: 'Mid-engine wedge. Razor sharp turn-in.', len: 4.5, width: 1.95 },
  { name: 'APEX ONE', cls: 'HYPERCAR', top: 1.14, accel: 1.22, handling: 0.94, brake: 1.15, nitro: 120, color: 0xbe78ff,
    hp: 1600, kmh: 420, zero100: 2.1, engine: 'HYBRID V8', desc: 'Aero-monster. Brutal speed, demands respect.', len: 4.7, width: 2.0 },
];

export type TrafficKind = 'sedan' | 'sport' | 'truck' | 'police' | 'suv' | 'ambulance';
export const KIND_ORDER: TrafficKind[] = ['sedan', 'sport', 'truck', 'police', 'suv', 'ambulance'];
export const KINDS: Record<TrafficKind, { w: number; len: number; speed: [number, number]; weight: number }> = {
  sedan: { w: 0.3, len: 4.6, speed: [0.28, 0.5], weight: 5 },
  sport: { w: 0.32, len: 4.4, speed: [0.55, 0.85], weight: 2 },
  truck: { w: 0.42, len: 11, speed: [0.18, 0.3], weight: 2 },
  police: { w: 0.3, len: 4.7, speed: [0.5, 0.75], weight: 1 },
  suv: { w: 0.34, len: 4.8, speed: [0.3, 0.52], weight: 3 },
  ambulance: { w: 0.36, len: 6.2, speed: [0.52, 0.7], weight: 1 },
};

export const WEATHER_MODES = ['AUTO', 'SUNNY', 'NIGHT', 'RAIN', 'FOG', 'STORM'] as const;
export const QUALITY_LEVELS = ['low', 'medium', 'high', 'ultra'] as const;
export type Quality = (typeof QUALITY_LEVELS)[number];

export interface Paint { name: string; hex: number; metalness: number; roughness: number; clearcoat: number }
export const PAINTS: Paint[] = [
  { name: 'Cyan Pulse', hex: 0x00c8f0, metalness: 0.7, roughness: 0.28, clearcoat: 1 },
  { name: 'Racing Red', hex: 0xd01a28, metalness: 0.6, roughness: 0.3, clearcoat: 1 },
  { name: 'Violet Storm', hex: 0x7a46f0, metalness: 0.75, roughness: 0.26, clearcoat: 1 },
  { name: 'Pearl White', hex: 0xf1f1ee, metalness: 0.35, roughness: 0.3, clearcoat: 1 },
  { name: 'Midnight Black', hex: 0x0b0c10, metalness: 0.8, roughness: 0.22, clearcoat: 1 },
  { name: 'Solar Orange', hex: 0xff7412, metalness: 0.6, roughness: 0.3, clearcoat: 1 },
  { name: 'Lime Rush', hex: 0x66d000, metalness: 0.6, roughness: 0.3, clearcoat: 1 },
  { name: 'Gunmetal', hex: 0x4a5059, metalness: 0.95, roughness: 0.32, clearcoat: 0.8 },
  { name: 'Candy Pink', hex: 0xff4aa0, metalness: 0.65, roughness: 0.27, clearcoat: 1 },
  { name: 'Matte Olive', hex: 0x59603f, metalness: 0.1, roughness: 0.85, clearcoat: 0 },
];

export type WheelStyle = 'five' | 'mesh' | 'turbine' | 'split' | 'disc';
export interface WheelDef { name: string; style: WheelStyle; color: number }
export const WHEELS: WheelDef[] = [
  { name: 'Titan 5-Spoke', style: 'five', color: 0xc9ced6 },
  { name: 'Mesh GT (black)', style: 'mesh', color: 0x23262c },
  { name: 'Turbine Gold', style: 'turbine', color: 0xd9b25a },
  { name: 'Split-10 Silver', style: 'split', color: 0xe3e6ea },
  { name: 'Aero Disc', style: 'disc', color: 0x15171b },
];

export const TIME_MODES = ['CYCLE', 'DAY', 'DUSK', 'NIGHT'] as const;
export type TimeMode = (typeof TIME_MODES)[number];
