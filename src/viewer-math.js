// src/viewer-math.js — PURE math, no DOM. Imported by viewer.js and by unit tests.

/** Clamp v to [min, max]. */
export function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}
