import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clamp } from '../src/viewer-math.js';

test('clamp keeps value inside range', () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-3, 0, 10), 0);
  assert.equal(clamp(99, 0, 10), 10);
});

import { computeFitScale, applyRememberedZoom } from '../src/viewer-math.js';

test('computeFitScale fits landscape image into landscape viewport, no upscale beyond 1x', () => {
  // 800x600 image, 1600x900 viewport -> fit = min(2.0, 1.5) = 1.5, but cap at 1x
  assert.equal(computeFitScale(800, 600, 1600, 900), 1);
});

test('computeFitScale scales down large image to fit', () => {
  // 3200x1800 image, 1600x900 viewport -> min(0.5, 0.5) = 0.5
  assert.equal(computeFitScale(3200, 1800, 1600, 900), 0.5);
});

test('computeFitScale fits portrait image into landscape viewport by height', () => {
  // 600x1200 image, 1600x900 viewport -> min(2.66, 0.75) = 0.75
  assert.equal(computeFitScale(600, 1200, 1600, 900), 0.75);
});

test('applyRememberedZoom multiplies fit by remembered zoom', () => {
  assert.equal(applyRememberedZoom(0.5, 2), 1.0);
  assert.equal(applyRememberedZoom(0.75, 1), 0.75);
});

import { clampZoom, recomputePanForZoom } from '../src/viewer-math.js';

test('clampZoom constrains to [0.1, 10]', () => {
  assert.equal(clampZoom(0.05), 0.1);
  assert.equal(clampZoom(5), 5);
  assert.equal(clampZoom(50), 10);
});

test('recomputePanForZoom keeps cursor point fixed when zooming in', () => {
  // Media centered at origin offset pan=(0,0), cursor at image-local (100,0),
  // zoom changes 1 -> 2. After zoom the point at local 100 should still sit under the cursor.
  const result = recomputePanForZoom({ x: 0, y: 0 }, 100, 0, 1, 2);
  // Expected pan.x so that pan + 100*2 == 100 (cursor stays) => pan.x = -100
  assert.equal(result.x, -100);
  assert.equal(result.y, 0);
});

test('recomputePanForZoom keeps cursor fixed when ALREADY zoomed (oldZoom=2)', () => {
  // cursor rendered offset = 100px from center, pan (0,0), zoom 2 -> 3.
  // The point under the cursor in natural coordinates is 100/2 = 50.
  // To keep it fixed: newPan = 0 + 50*(2-3) = -50.
  // (Buggy formula without /oldZoom would give -100.)
  const result = recomputePanForZoom({ x: 0, y: 0 }, 100, 0, 2, 3);
  assert.equal(result.x, -50);
  assert.equal(result.y, 0);
});

test('recomputePanForZoom: tracked point stays at same SCREEN pixel after zoom', () => {
  // Verify the real invariant: the screen position of the cursor point is unchanged.
  // Start: pan=0, oldZoom=2, cursor at rendered offset 100.
  // The natural point under cursor = 100/2 = 50.
  // Screen pos of that point BEFORE = pan + natPt * oldZoom = 0 + 50*2 = 100.
  const natPt = 100 / 2;
  const screenBefore = 0 + natPt * 2;
  // After zoom to 3 with corrected pan:
  const result = recomputePanForZoom({ x: 0, y: 0 }, 100, 0, 2, 3);
  const screenAfter = result.x + natPt * 3;
  assert.equal(screenBefore, screenAfter); // both should be 100
});

import { composeTransform, composeFilter, defaultState } from '../src/viewer-math.js';

test('defaultState has zeroed pan/rotation, no flip, 100% filters', () => {
  assert.deepEqual(defaultState(), {
    panX: 0, panY: 0, zoom: 1, rotation: 0, flipH: false, flipV: false,
    brightness: 100, contrast: 100, saturate: 100,
  });
});

test('composeTransform builds translate scale rotate scaleX scaleY', () => {
  const s = { panX: 10, panY: -5, zoom: 2, rotation: 90, flipH: true, flipV: false };
  assert.equal(
    composeTransform(s),
    'translate(10px, -5px) scale(2) rotate(90deg) scaleX(-1) scaleY(1)'
  );
});

test('composeFilter builds brightness contrast saturate', () => {
  const s = { brightness: 120, contrast: 80, saturate: 100 };
  assert.equal(composeFilter(s), 'brightness(120%) contrast(80%) saturate(100%)');
});

import { nextRotation } from '../src/viewer-math.js';

test('nextRotation cycles 0 -> 90 -> 180 -> 270 -> 0', () => {
  assert.equal(nextRotation(0), 90);
  assert.equal(nextRotation(90), 180);
  assert.equal(nextRotation(180), 270);
  assert.equal(nextRotation(270), 0);
});

// --- Edge case tests ---

test('clamp with equal min/max returns that value', () => {
  assert.equal(clamp(5, 7, 7), 7);
  assert.equal(clamp(-100, 7, 7), 7);
});

test('clampZoom at exact boundaries', () => {
  assert.equal(clampZoom(0.1), 0.1);
  assert.equal(clampZoom(10), 10);
});

test('computeFitScale with very wide panorama (extreme aspect ratio)', () => {
  // 10000x100 image in 1600x900 -> min(1, 0.16, 9.0) = 0.16
  assert.equal(computeFitScale(10000, 100, 1600, 900), 0.16);
});

test('computeFitScale with very tall image (extreme aspect ratio)', () => {
  // 100x10000 image in 1600x900 -> min(1, 16, 0.09) = 0.09
  assert.equal(computeFitScale(100, 10000, 1600, 900), 0.09);
});

test('computeFitScale square image in square viewport = 1 (no upscale)', () => {
  assert.equal(computeFitScale(500, 500, 500, 500), 1);
});

test('composeTransform with zero state produces identity-ish transform', () => {
  const s = { panX: 0, panY: 0, zoom: 1, rotation: 0, flipH: false, flipV: false };
  assert.equal(composeTransform(s), 'translate(0px, 0px) scale(1) rotate(0deg) scaleX(1) scaleY(1)');
});

test('composeTransform with both flips', () => {
  const s = { panX: 0, panY: 0, zoom: 1, rotation: 180, flipH: true, flipV: true };
  assert.equal(composeTransform(s), 'translate(0px, 0px) scale(1) rotate(180deg) scaleX(-1) scaleY(-1)');
});

test('composeFilter at default (100%) is a no-op filter chain', () => {
  const s = { brightness: 100, contrast: 100, saturate: 100 };
  assert.equal(composeFilter(s), 'brightness(100%) contrast(100%) saturate(100%)');
});

test('composeFilter at zero brightness fully blacks out', () => {
  const s = { brightness: 0, contrast: 100, saturate: 100 };
  assert.equal(composeFilter(s), 'brightness(0%) contrast(100%) saturate(100%)');
});

test('defaultState returns a fresh object each call (no shared mutation)', () => {
  const a = defaultState();
  a.zoom = 5;
  a.brightness = 50;
  const b = defaultState();
  assert.equal(b.zoom, 1);
  assert.equal(b.brightness, 100);
});

test('recomputePanForZoom with no zoom change leaves pan untouched', () => {
  const result = recomputePanForZoom({ x: 30, y: -20 }, 100, 50, 2, 2);
  assert.equal(result.x, 30);
  assert.equal(result.y, -20);
});

test('nextRotation wraps at 360 boundary', () => {
  assert.equal(nextRotation(360), 90);   // (360+90)%360 = 90
  assert.equal(nextRotation(450), 180);  // (450+90)%360 = 180
});
