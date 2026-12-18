import test from 'node:test';
import assert from 'node:assert/strict';
import { AdaptiveScale, GRAPHICS, ORDER, cameraFov, formatDebug, lower, recommendQuality } from '../src/render/graphics.ts';

test('presets get monotonically more demanding and stay within sane bounds', () => {
  for (let i = 1; i < ORDER.length; i++) {
    const a = GRAPHICS[ORDER[i - 1]!];
    const b = GRAPHICS[ORDER[i]!];
    assert.ok(b.maxPixelRatio >= a.maxPixelRatio && b.ahead >= a.ahead && b.scenery >= a.scenery && b.rain >= a.rain);
    assert.ok(Number(b.antialias) >= Number(a.antialias) && Number(b.spotlights) >= Number(a.spotlights) && Number(b.beams) >= Number(a.beams));
  }
  assert.equal(GRAPHICS.low.spotlights, false);
  assert.equal(GRAPHICS.low.antialias, false);
  assert.ok(GRAPHICS.ultra.rain <= 5000, 'rain buffer size');
  assert.equal(lower('ultra'), 'high');
  assert.equal(lower('low'), 'low');
});

test('recommendQuality: phones get low / medium, weak laptops medium, normal desktops high, never ultra automatically', () => {
  assert.equal(recommendQuality({ coarse: true, dpr: 3, width: 844, height: 390, memoryGB: 8, cores: 8 }), 'medium', 'modern phone');
  assert.equal(recommendQuality({ coarse: true, dpr: 2, width: 1366, height: 1024, memoryGB: 8, cores: 8 }), 'low', 'very high pixel count (large tablet)');
  assert.equal(recommendQuality({ coarse: true, dpr: 2, width: 800, height: 360, memoryGB: 8, cores: 8 }), 'medium');
  assert.equal(recommendQuality({ coarse: true, dpr: 2, width: 800, height: 360, memoryGB: 2, cores: 8 }), 'low');
  assert.equal(recommendQuality({ coarse: true, dpr: 2, width: 800, height: 360 }), 'low', 'unknown cores default to 4 -> low on touch devices');
  assert.equal(recommendQuality({ coarse: false, dpr: 1, width: 1920, height: 1080, memoryGB: 8, cores: 12 }), 'high');
  assert.equal(recommendQuality({ coarse: false, dpr: 1, width: 1366, height: 768, memoryGB: 4, cores: 4 }), 'medium');
  assert.equal(recommendQuality({ coarse: false, dpr: 1, width: 1366, height: 768, memoryGB: 2, cores: 2 }), 'low');
  assert.equal(recommendQuality({ coarse: false, dpr: 2, width: 2560, height: 1440, memoryGB: 32, cores: 32 }), 'high');
  assert.equal(recommendQuality({ coarse: false, dpr: 1, width: 1920, height: 1080 }), 'medium', 'Safari / Firefox report nothing: assume an average machine');
});

test('adaptive scale: smooth 60 fps never lowers it; sustained slowness steps down to the floor; recovery steps back up', () => {
  const a = new AdaptiveScale(0.5);
  for (let i = 0; i < 600; i++) assert.equal(a.update(1 / 60).scale, 1);
  let last = 1;
  const seen: number[] = [];
  for (let i = 0; i < 20 * 30; i++) {
    const s = a.update(1 / 20).scale;
    if (s !== last) { seen.push(s); last = s; }
  }
  assert.ok(seen.length >= 3 && seen.every((s, i) => i === 0 || s < seen[i - 1]!), `steps ${seen}`);
  assert.equal(a.scale, 0.5, 'floors at minScale');
  for (let i = 0; i < 60 * 40; i++) a.update(1 / 60);
  assert.ok(a.scale > 0.8, `recovered to ${a.scale}`);
  for (let i = 0; i < 60 * 90; i++) a.update(1 / 60);
  assert.equal(a.scale, 1);
});

test('adaptive scale: a single hitch does not change anything; the floor reports a preset downgrade once per ~3 s', () => {
  const a = new AdaptiveScale(0.5);
  for (let i = 0; i < 100; i++) a.update(1 / 60);
  a.update(0.2);
  for (let i = 0; i < 100; i++) a.update(1 / 60);
  assert.equal(a.scale, 1);
  const b = new AdaptiveScale(0.9);
  let downgrades = 0;
  for (let i = 0; i < 15 * 12; i++) if (b.update(1 / 15).downgrade) downgrades++; // 12 s at 15 fps
  assert.ok(downgrades >= 2 && downgrades <= 4, `downgrades ${downgrades}`);
  const c = new AdaptiveScale(0.5);
  c.setMin(0.8);
  assert.equal(c.minScale, 0.8);
  c.reset();
  assert.equal(c.scale, 1);
});

test('cameraFov: unchanged on wide screens, wider on portrait so the road stays visible, capped at 100 degrees', () => {
  assert.equal(cameraFov(62, 16 / 9), 62);
  assert.equal(cameraFov(70, 1.6), 70);
  const portrait = cameraFov(62, 0.5);
  assert.ok(portrait > 62 && portrait <= 100);
  const hfov = (2 * Math.atan(Math.tan((portrait * Math.PI) / 360) * 0.5) * 180) / Math.PI;
  assert.ok(hfov > 55, `horizontal ${hfov}`);
  assert.equal(cameraFov(62, 0.1), 100);
  const square = cameraFov(62, 1);
  assert.ok(square > 62 && square < portrait);
  for (const asp of [0.4, 0.6, 0.8, 1, 1.3, 1.78, 2.4]) assert.ok(cameraFov(62, asp) >= 62);
});

test('debug line is readable', () => {
  assert.equal(formatDebug({ fps: 59, calls: 120, triangles: 154321, pixelRatio: 1.5, quality: 'high', scale: 0.88 }), '59 FPS · 120 draw calls · 154k tris · ×1.50 · high · scale 0.88');
});
