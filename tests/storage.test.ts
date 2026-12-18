import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, MemoryStorage, SettingsStore, sanitize } from '../src/storage/storage.ts';

test('defaults when nothing is stored', () => {
  const s = new SettingsStore(new MemoryStorage());
  assert.deepEqual(s.settings, DEFAULT_SETTINGS);
});

test('settings persist across store instances', () => {
  const mem = new MemoryStorage();
  const a = new SettingsStore(mem);
  a.update({ quality: 'ultra', carIndex: 2, masterVolume: 0.25, weatherMode: 'STORM', viewMode: 'hood' });
  const b = new SettingsStore(mem);
  assert.equal(b.settings.quality, 'ultra');
  assert.equal(b.settings.carIndex, 2);
  assert.equal(b.settings.masterVolume, 0.25);
  assert.equal(b.settings.weatherMode, 'STORM');
  assert.equal(b.settings.viewMode, 'hood');
});

test('corrupt, hostile or out-of-range data falls back to safe values', () => {
  const mem = new MemoryStorage();
  mem.setItem('vdai.settings.v1', '{not json');
  assert.deepEqual(new SettingsStore(mem).settings, DEFAULT_SETTINGS);
  const s = sanitize({ masterVolume: 9, engineVolume: -3, quality: 'insane', weatherMode: 'HAIL', carIndex: 99, paintIdx: [1, 'x'], highScore: -5,
    steerSensitivity: NaN, __proto__: { polluted: true } });
  assert.equal(s.masterVolume, 1);
  assert.equal(s.engineVolume, 0);
  assert.equal(s.quality, 'high');
  assert.equal(s.weatherMode, 'AUTO');
  assert.equal(s.carIndex, 2);
  assert.deepEqual(s.paintIdx, DEFAULT_SETTINGS.paintIdx);
  assert.equal(s.highScore, 0);
  assert.equal(s.steerSensitivity, 1);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

test('high score + best distance only ever go up', () => {
  const s = new SettingsStore(new MemoryStorage());
  assert.equal(s.recordRun(1500.7, 3000), true);
  assert.equal(s.recordRun(900, 5000), false);
  assert.equal(s.settings.highScore, 1500);
  assert.equal(s.settings.bestDistanceM, 5000);
});

test('storage failures (private mode / quota) never throw and the game keeps its in-memory settings', () => {
  const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('quota'); }, removeItem: () => {} };
  const s = new SettingsStore(broken);
  assert.deepEqual(s.settings, DEFAULT_SETTINGS);
  assert.doesNotThrow(() => s.update({ quality: 'low' }));
  assert.equal(s.settings.quality, 'low');
  assert.equal(new SettingsStore(null).save(), false);
});

test('vision settings: defaults are privacy-first (camera off), values are validated, calibration round-trips', () => {
  const d = new SettingsStore(new MemoryStorage()).settings;
  assert.equal(d.aiControls, false);
  assert.equal(d.mirrorCamera, true);
  assert.equal(d.attentionMonitor, true);
  assert.equal(d.calibration, null);
  const mem = new MemoryStorage();
  const a = new SettingsStore(mem);
  a.update({ aiControls: true, mirrorCamera: false, attentionMonitor: false, cameraSensitivity: 1.4, steerSmoothing: 0.6, cameraDeviceId: 'abc',
    calibration: { angle0: 4, angleRange: 33, yaw0: 2, pitch0: -1, gaze0: 0.51 } });
  const b = new SettingsStore(mem).settings;
  assert.equal(b.aiControls, true);
  assert.equal(b.mirrorCamera, false);
  assert.equal(b.attentionMonitor, false);
  assert.equal(b.cameraSensitivity, 1.4);
  assert.equal(b.cameraDeviceId, 'abc');
  assert.deepEqual(b.calibration, { angle0: 4, angleRange: 33, yaw0: 2, pitch0: -1, gaze0: 0.51 });
  const bad = sanitize({ aiControls: 'yes', cameraSensitivity: 99, steerSmoothing: -1, cameraDeviceId: 42, calibration: { angleRange: 1e9, yaw0: 'x' } });
  assert.equal(bad.aiControls, false);
  assert.equal(bad.cameraSensitivity, 2);
  assert.equal(bad.steerSmoothing, 0.3);
  assert.equal(bad.cameraDeviceId, '');
  assert.equal(bad.calibration?.angleRange, 75);
  assert.equal(bad.calibration?.yaw0, 0);
});

test('garage + time-of-day settings: paint / wheel indices and time mode are validated and persisted', () => {
  const mem = new MemoryStorage();
  new SettingsStore(mem).update({ paintIdx: [3, 9, 5], wheelIdx: [4, 0, 2], timeOfDay: 'NIGHT' });
  const s = new SettingsStore(mem).settings;
  assert.deepEqual(s.paintIdx, [3, 9, 5]);
  assert.deepEqual(s.wheelIdx, [4, 0, 2]);
  assert.equal(s.timeOfDay, 'NIGHT');
  const bad = sanitize({ paintIdx: [0, 1, 10], wheelIdx: [0, 5, 1], timeOfDay: 'MIDDAY' });
  assert.deepEqual(bad.paintIdx, DEFAULT_SETTINGS.paintIdx);
  assert.deepEqual(bad.wheelIdx, DEFAULT_SETTINGS.wheelIdx);
  assert.equal(bad.timeOfDay, 'CYCLE');
});

test('autoQuality defaults to on, persists, and reset() restores every default', () => {
  const mem = new MemoryStorage();
  const a = new SettingsStore(mem);
  assert.equal(a.settings.autoQuality, true);
  a.update({ autoQuality: false, quality: 'low', highScore: 500 });
  assert.equal(new SettingsStore(mem).settings.autoQuality, false);
  a.reset();
  assert.deepEqual(a.settings, DEFAULT_SETTINGS);
  assert.equal(mem.getItem('vdai.settings.v1'), null);
  assert.deepEqual(new SettingsStore(mem).settings, DEFAULT_SETTINGS);
});
