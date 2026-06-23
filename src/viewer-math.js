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
