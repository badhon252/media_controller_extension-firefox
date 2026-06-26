// src/viewer-math.js — PURE math, no DOM. Imported by viewer.js and by unit tests.

/** Clamp v to [min, max]. */
export function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

/**
 * Compute the auto-fit scale so a media element of (natW x natH) fits inside
 * a viewport of (vpW x vpH), capped at 1x (never upscale the fit beyond natural).
 * Returns the smaller of width-fit and height-fit.
 */
export function computeFitScale(natW, natH, vpW, vpH) {
  const fitW = vpW / natW;
  const fitH = vpH / natH;
  return Math.min(1, fitW, fitH);
}

/**
 * Apply the last-used zoom multiplier on top of the fit scale.
 * fitScale from computeFitScale, rememberedZoom from storage.session (default 1).
 */
export function applyRememberedZoom(fitScale, rememberedZoom) {
  return fitScale * rememberedZoom;
}

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 10;

/** Clamp a zoom factor to the allowed range. */
export function clampZoom(z) {
  return clamp(z, MIN_ZOOM, MAX_ZOOM);
}

/**
 * Recompute pan offset so the point under the cursor stays fixed across a zoom change.
 * cursorLocalX/Y: cursor position relative to the RENDERED media center, in px
 *                 (i.e. from getBoundingClientRect(), so already scaled by oldZoom).
 * oldZoom, newZoom: zoom factors before/after.
 * Returns new {x, y} pan offset.
 *
 * The point under the cursor in natural (unzoomed) coords is cursorLocal / oldZoom.
 * To keep its screen position invariant: newPan = oldPan + (cursorLocal/oldZoom) * (oldZoom - newZoom).
 */
export function recomputePanForZoom(oldPan, cursorLocalX, cursorLocalY, oldZoom, newZoom) {
  const naturalX = cursorLocalX / oldZoom;
  const naturalY = cursorLocalY / oldZoom;
  return {
    x: oldPan.x + naturalX * (oldZoom - newZoom),
    y: oldPan.y + naturalY * (oldZoom - newZoom),
  };
}

/** Fresh per-open transform/filter state (R8: pan/rotation/filters reset each open). */
export function defaultState() {
  return {
    panX: 0, panY: 0, zoom: 1, rotation: 0, flipH: false, flipV: false,
    brightness: 100, contrast: 100, saturate: 100,
  };
}

/**
 * Compose the CSS transform string from state.
 * Order: translate, scale, rotate, flip. (Pan happens in screen space.)
 */
export function composeTransform(s) {
  const flipX = s.flipH ? -1 : 1;
  const flipY = s.flipV ? -1 : 1;
  return `translate(${s.panX}px, ${s.panY}px) scale(${s.zoom}) rotate(${s.rotation}deg) scaleX(${flipX}) scaleY(${flipY})`;
}

/** Compose the CSS filter string from state. */
export function composeFilter(s) {
  return `brightness(${s.brightness}%) contrast(${s.contrast}%) saturate(${s.saturate}%)`;
}

/** Cycle rotation by 90deg, wrapping at 360. */
export function nextRotation(current) {
  return (current + 90) % 360;
}

// --- In-page bridge (content scripts are classic, not ES modules) ---
// In a browser content-script context `export` is a no-op for sharing; expose on a
// global so viewer.js can use the SAME tested functions. Guarded so Node imports
// (which use the `export` above) are unaffected.
if (typeof globalThis !== 'undefined' && typeof window !== 'undefined') {
  globalThis.mediascopeMath = {
    clamp, clampZoom, computeFitScale, applyRememberedZoom,
    recomputePanForZoom, composeTransform, composeFilter,
    defaultState, nextRotation, MIN_ZOOM, MAX_ZOOM,
  };
}
