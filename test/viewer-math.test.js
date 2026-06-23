import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clamp } from '../src/viewer-math.js';

test('clamp keeps value inside range', () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-3, 0, 10), 0);
  assert.equal(clamp(99, 0, 10), 10);
});
