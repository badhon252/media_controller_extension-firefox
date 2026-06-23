// src/hq-media.js — Attempts to load the highest-quality variant of an image or video.
// Pure URL logic, no DOM side effects. Called by viewer.js after lift.

(function () {
  'use strict';

  /**
   * Try to upgrade an image's src to the highest-quality version.
   * Returns the URL to try, or null if no upgrade candidate found.
   *
   * Strategies (applied in order, first match wins):
   *  1. data-src / data-full / data-original / data-hires (lazy-load / gallery attributes)
   *  2. Strip common thumbnail suffixes (_small, _thumb, _large, _medium, etc.)
   *  3. Remove known size-limiting query params (w=, width=, s=, size=, fit=crop)
   *  4. If the URL has a known CDN quality segment (e.g. /w600/), try a higher one
   *
   * Returns a URL string or null (no upgrade possible).
   */
  function upgradeImageUrl(el) {
    if (!(el instanceof HTMLImageElement)) return null;

    // Strategy 1: check data attributes for full-res variants.
    for (const attr of ['data-src', 'data-full', 'data-original', 'data-hires', 'data-large', 'data-lazy-src']) {
      const val = el.getAttribute(attr);
      if (val && val.startsWith('http')) return val;
    }
    // Also check parent (many gallery sites put the full URL on the wrapper).
    for (const attr of ['data-full', 'data-original', 'data-hires', 'data-hq']) {
      const val = el.closest('a, figure, [data-full], [data-original], [data-hires]')?.getAttribute(attr);
      if (val && val.startsWith('http')) return val;
    }

    let src = el.src;
    if (!src || src.startsWith('data:') || src.startsWith('blob:')) return null;

    // Strategy 2: strip thumbnail suffixes before the extension.
    const thumbSuffixes = /[-_]?(small|thumb|thumbnail|tn|lowres|lo|md|sm|xs|sq|t|preview)[-_]?\d*$/i;
    let cleaned = src.replace(thumbSuffixes, '');
    // If the cleaning changed the path (not just an empty match), return the cleaned URL.
    if (cleaned !== src && cleaned.match(/\.\w{2,5}$/)) return cleaned;

    // Strategy 3: remove size-limiting query params.
    let upgraded = removeSizeParams(src);
    if (upgraded !== src) return upgraded;

    // Strategy 4: CDN quality segment upgrade.
    upgraded = upgradeCdnSegment(src);
    if (upgraded !== src) return upgraded;

    return null; // no upgrade found
  }

  /**
   * Remove common query params that limit image quality.
   */
  function removeSizeParams(url) {
    try {
      const u = new URL(url);
      const sizeParams = ['w', 'width', 'h', 'height', 's', 'size', 'fit', 'crop', 'quality', 'q', 'maxwidth', 'maxw'];
      let changed = false;
      for (const p of sizeParams) {
        if (u.searchParams.has(p)) {
          // Only remove if it's limiting (small number). Keep quality/max params that are high.
          const val = Number(u.searchParams.get(p));
          if (!isNaN(val) && val < 4000) {
            u.searchParams.delete(p);
            changed = true;
          }
        }
      }
      // Set quality to max if present.
      if (u.searchParams.has('quality') || u.searchParams.has('q')) {
        u.searchParams.set('quality', '100');
      }
      return changed ? u.toString() : url;
    } catch {
      return url;
    }
  }

  /**
   * Upgrade CDN quality segments (e.g. /w600/ -> /w3840/, /s800/ -> /s2048/).
   */
  function upgradeCdnSegment(url) {
    try {
      // Common pattern: /w{number}/ or /s{number}/ in the path (Flickr, Instagram, Imgur, etc.)
      const segMatch = url.match(/\/(w|s)(\d+)\//);
      if (segMatch) {
        const prefix = segMatch[1];
        const current = Number(segMatch[2]);
        // Try a high-quality width — pick a common large size.
        const candidates = [3840, 2560, 2048, 1920, 1600, 1280, 1080];
        // Pick the first candidate >= current (or just use the max available).
        const best = candidates.find(c => c >= current) || candidates[candidates.length - 1];
        if (best > current) {
          return url.replace(segMatch[0], `/${prefix}${best}/`);
        }
      }
      return url;
    } catch {
      return url;
    }
  }

  /**
   * Try to upgrade a video to its highest quality.
   * Checks <source> children for the highest bitrate/resolution variant.
   * Returns a URL string or null.
   */
  function upgradeVideoUrl(videoEl) {
    if (!(videoEl instanceof HTMLVideoElement)) return null;

    const sources = videoEl.querySelectorAll('source');
    if (!sources.length) return null;

    // Pick the source with the highest bandwidth hint or highest resolution label.
    let best = null;
    let bestScore = -1;
    for (const s of sources) {
      let score = 0;
      const bw = Number(s.getAttribute('bandwidth') || s.getAttribute('bitrate') || 0);
      const res = Number(s.getAttribute('res') || s.getAttribute('height') || 0);
      const label = (s.getAttribute('label') || s.getAttribute('quality') || '').toLowerCase();
      score = bw + res * 1000;
      if (label.includes('4k') || label.includes('2160')) score += 4000000;
      else if (label.includes('1080') || label.includes('hd')) score += 2000000;
      else if (label.includes('720') || label.includes('sd')) score += 1000000;
      if (score > bestScore && s.src) {
        bestScore = score;
        best = s.src;
      }
    }
    return best;
  }

  /**
   * For a video, also try to get a high-quality poster/thumbnail.
   * Some sites have poster images much higher res than the initial frame.
   */
  function upgradeVideoPoster(videoEl) {
    if (!(videoEl instanceof HTMLVideoElement)) return null;
    const poster = videoEl.poster;
    if (!poster || poster.startsWith('data:')) return null;
    // Apply image upgrade logic to the poster URL.
    return removeSizeParams(poster) !== poster ? removeSizeParams(poster) : null;
  }

  // Expose on global for viewer.js to use.
  globalThis.mediascopeHQ = {
    upgradeImageUrl,
    upgradeVideoUrl,
    upgradeVideoPoster,
  };
})();
