import type { Controls } from '../src/game/player.ts';
export { autopilot } from '../src/game/autopilot.ts';
export const FULL_GAS: Controls = { steer: 0, throttle: 1, brake: 0, nitro: false };
export const COAST: Controls = { steer: 0, throttle: 0, brake: 0, nitro: false };
