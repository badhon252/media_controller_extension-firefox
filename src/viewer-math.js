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
 * cursorLocalX/Y: cursor position relative to the (untranslated, unzoomed) media center, in px.
 * oldZoom, newZoom: zoom factors before/after.
 * Returns new {x, y} pan offset.
 *
 * Invariant we maintain:  pan + cursorLocal * zoom == constant (cursor screen pos).
 * => newPan = oldPan + cursorLocal * (oldZoom - newZoom)
 */
export function recomputePanForZoom(oldPan, cursorLocalX, cursorLocalY, oldZoom, newZoom) {
  return {
    x: oldPan.x + cursorLocalX * (oldZoom - newZoom),
    y: oldPan.y + cursorLocalY * (oldZoom - newZoom),
  };
}
