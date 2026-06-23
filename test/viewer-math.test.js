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

test('recomputePanForZoom is symmetric (zoom out reverses)', () => {
  const z2 = recomputePanForZoom({ x: -100, y: 0 }, 100, 0, 2, 1);
  assert.equal(z2.x, 0);
  assert.equal(z2.y, 0);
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
