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
