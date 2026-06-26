// src/viewer.js — viewer presentation. Operates on an element handed to it;
// knows nothing about HOW it was triggered.

(function () {
  const M = globalThis.mediascopeMath; // pure, unit-tested functions
  const HQ = globalThis.mediascopeHQ;  // high-quality media upgrade logic
  let session = null; // active viewer session, or null
  let openToken = null; // re-entrancy guard for async open()

  /** Open the viewer for a media element. */
  window.mediascopeOpen = async function (el) {
    if (session) closeViewer(); // one at a time
    if (!el) return;

    // Re-entrancy guard: tag this open so a concurrent open can supersede it.
    const myToken = Symbol();
    openToken = myToken;

    // Save original DOM position for exact restore (R10).
    const originalParent = el.parentNode;
    const originalNext = el.nextSibling;

    const state = M.defaultState();
    const overlay = buildOverlay();

    // Lift: move the real element (keeps playback/state alive).
    el.classList.add('mediascope-media');
    overlay.appendChild(el);
    document.body.appendChild(overlay);

    // Wait for natural dimensions if not yet loaded (avoids 0-size div-by-zero).
    await waitForNaturalSize(el);

    // If superseded by another open while awaiting, bail out without touching session.
    if (openToken !== myToken) {
      overlay.remove();
      el.classList.remove('mediascope-media');
      return;
    }

    // Fit + apply remembered zoom, then render.
    const rememberedZoom = await readRememberedZoom();
    if (openToken !== myToken) {
      overlay.remove();
      el.classList.remove('mediascope-media');
      return;
    }
    const fit = M.computeFitScale(naturalW(el), naturalH(el), window.innerWidth, window.innerHeight);
    state.zoom = M.applyRememberedZoom(fit, rememberedZoom);

    session = { overlay, media: el, state, originalParent, originalNext, fitScale: fit, rememberedZoom };
    render(el, state);

    // Attempt to load highest-quality media variant.
    upgradeMedia(el);

    // D5: re-assert overlay if a hostile page removes it.
    const guard = new MutationObserver(() => {
      if (!document.body.contains(overlay)) {
        document.documentElement.appendChild(overlay);
      }
    });
    guard.observe(document.documentElement, { childList: true, subtree: true });
    session.guard = guard;

    wireInput(session);

    // §8: detect DRM/CDM-protected video that renders black after lift.
    if (el instanceof HTMLVideoElement) {
      monitorBlackFrames(el, overlay);
    }
  };

  /** Resolve once an element has non-zero natural dimensions (or after a short timeout). */
  function waitForNaturalSize(el) {
    return new Promise((resolve) => {
      if (naturalW(el) > 0 && naturalH(el) > 0) return resolve();
      const done = () => { el.removeEventListener('loadedmetadata', done); el.removeEventListener('load', done); resolve(); };
      el.addEventListener('loadedmetadata', done); // video
      el.addEventListener('load', done);           // image
      setTimeout(done, 1500);                       // safety: don't hang forever
    });
  }

  function buildOverlay() {
    const ov = document.createElement('div');
    ov.className = 'mediascope-overlay';
    return ov;
  }

  function naturalW(el) {
    return el instanceof HTMLImageElement ? (el.naturalWidth || el.width) : (el.videoWidth || el.width);
  }
  function naturalH(el) {
    return el instanceof HTMLImageElement ? (el.naturalHeight || el.height) : (el.videoHeight || el.height);
  }

  function render(media, state) {
    media.style.transform = M.composeTransform(state);
    media.style.filter = M.composeFilter(state);
  }

  /**
   * Attempt to swap the media element to a higher-quality source.
   * For images: tries data-attributes, strips thumbnails/size params, upgrades CDN segments.
   * For videos: picks highest-bitrate <source>.
   * Non-destructive: if the HQ URL fails to load, the original remains.
   */
  function upgradeMedia(el) {
    if (!HQ) return;
    try {
      if (el instanceof HTMLImageElement) {
        const hqUrl = HQ.upgradeImageUrl(el);
        if (hqUrl && hqUrl !== el.src) {
          const prevSrc = el.src;
          // Try loading; revert on failure.
          el.onerror = () => { if (el.src !== prevSrc) el.src = prevSrc; };
          el.src = hqUrl;
          // Re-fit once the HQ image loads (natural dimensions may change).
          el.onload = () => {
            if (!session || session.media !== el) return;
            const fit = M.computeFitScale(naturalW(el), naturalH(el), window.innerWidth, window.innerHeight);
            session.state.zoom = M.applyRememberedZoom(fit, session.rememberedZoom);
            session.fitScale = fit;
            render(el, session.state);
          };
        }
      } else if (el instanceof HTMLVideoElement) {
        const hqUrl = HQ.upgradeVideoUrl(el);
        if (hqUrl && hqUrl !== el.src) {
          el.src = hqUrl;
        }
        // Also upgrade poster if available (visible before playback starts).
        const hqPoster = HQ.upgradeVideoPoster(el);
        if (hqPoster) el.poster = hqPoster;
      }
    } catch {}
  }

  function closeViewer() {
    if (!session) return;
    const { overlay, media, originalParent, originalNext, guard, onKey } = session;

    // Restore element to exact original position (R10).
    media.style.transform = '';
    media.style.filter = '';
    media.classList.remove('mediascope-media');
    if (originalNext && originalNext.parentNode === originalParent) {
      originalParent.insertBefore(media, originalNext);
    } else if (originalParent) {
      originalParent.appendChild(media);
    }

    // Remove leaked document-level listener (Esc keydown added in wireInput).
    if (onKey) document.removeEventListener('keydown', onKey);
    guard?.disconnect();
    overlay.remove();
    session = null;
  }

  // Expose close for toolbar (Task 12) and as a safety escape hatch.
  window.mediascopeClose = closeViewer;

  // --- input wiring: zoom, pan, rotate, flip, filters, toolbar ---
  function wireInput(sess) {
    const { overlay, media, state } = sess;

    // Build toolbar (N1: bottom-center).
    const toolbar = buildToolbar(state, {
      onRotate: () => { state.rotation = M.nextRotation(state.rotation); render(media, state); },
      onFlipH: () => { state.flipH = !state.flipH; render(media, state); },
      onFlipV: () => { state.flipV = !state.flipV; render(media, state); },
      onFilter: () => render(media, state),
      onClose: closeViewer,
      onFit: () => { // reset to opening fit (auto-fit + remembered zoom, per R3/R8)
        state.zoom = M.applyRememberedZoom(sess.fitScale, sess.rememberedZoom);
        state.panX = 0; state.panY = 0;
        render(media, state);
      },
    });
    overlay.appendChild(toolbar);

    // R2: close on Esc and backdrop click.
    sess.onKey = (e) => { if (e.key === 'Escape') closeViewer(); };
    document.addEventListener('keydown', sess.onKey);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeViewer(); });

    // R3: wheel zoom toward cursor; persist zoom (R9).
    overlay.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = media.getBoundingClientRect();
      const cursorLocalX = (e.clientX - (rect.left + rect.width / 2));
      const cursorLocalY = (e.clientY - (rect.top + rect.height / 2));
      const oldZoom = state.zoom;
      const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      const newZoom = M.clampZoom(state.zoom * factor);
      const pan = M.recomputePanForZoom({ x: state.panX, y: state.panY }, cursorLocalX, cursorLocalY, oldZoom, newZoom);
      state.panX = pan.x; state.panY = pan.y; state.zoom = newZoom;
      render(media, state);
      // Store multiplier over base fit so it applies to differently-sized images.
      const multiplier = newZoom / sess.fitScale;
      window.mediascopeInternal.writeRememberedZoom(multiplier);
    }, { passive: false });

    // R3: double-click resets to opening fit (auto-fit + remembered zoom).
    media.addEventListener('dblclick', () => {
      state.zoom = M.applyRememberedZoom(sess.fitScale, sess.rememberedZoom);
      state.panX = 0; state.panY = 0;
      render(media, state);
    });

    // R4: drag to pan freely (no constraints).
    let dragging = false, startX = 0, startY = 0, startPanX = 0, startPanY = 0;
    media.addEventListener('pointerdown', (e) => {
      dragging = true; startX = e.clientX; startY = e.clientY;
      startPanX = state.panX; startPanY = state.panY;
      media.setPointerCapture(e.pointerId);
      overlay.classList.add('is-dragging');
    });
    media.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      state.panX = startPanX + (e.clientX - startX);
      state.panY = startPanY + (e.clientY - startY);
      render(media, state);
    });
    const endDrag = (e) => {
      dragging = false;
      overlay.classList.remove('is-dragging');
      try { media.releasePointerCapture(e.pointerId); } catch {}
    };
    media.addEventListener('pointerup', endDrag);
    media.addEventListener('pointercancel', endDrag);
  }

  function buildToolbar(state, handlers) {
    const tb = document.createElement('div');
    tb.className = 'mediascope-toolbar';
    tb.addEventListener('click', (e) => e.stopPropagation()); // don't close when clicking controls

    const btn = (label, onClick) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.addEventListener('click', onClick);
      return b;
    };
    const div = () => { const d = document.createElement('div'); d.className = 'mediascope-divider'; return d; };

    tb.appendChild(btn('⟳', handlers.onRotate));
    tb.appendChild(btn('⇄', handlers.onFlipH));
    tb.appendChild(btn('⇅', handlers.onFlipV));
    tb.appendChild(btn('⤢', handlers.onFit));
    tb.appendChild(div());
    ['brightness', 'contrast', 'saturate'].forEach((name) => {
      const wrap = document.createElement('label');
      wrap.textContent = name[0].toUpperCase();
      const r = document.createElement('input');
      r.type = 'range'; r.min = 0; r.max = 200; r.value = state[name];
      r.addEventListener('input', () => { state[name] = Number(r.value); handlers.onFilter(); });
      wrap.appendChild(r);
      tb.appendChild(wrap);
    });
    tb.appendChild(div());
    tb.appendChild(btn('✕', handlers.onClose));
    return tb;
  }

  // --- storage helpers (R9 zoom memory) ---
  async function readRememberedZoom() {
    try {
      const res = await browser.storage.session.get('rememberedZoom');
      return typeof res.rememberedZoom === 'number' ? res.rememberedZoom : 1;
    } catch { return 1; }
  }

  async function writeRememberedZoom(multiplier) {
    try {
      await browser.storage.session.set({ rememberedZoom: M.clampZoom(multiplier) });
    } catch {}
  }

  // Exposed for Task 12 controls to use.
  window.mediascopeInternal = { writeRememberedZoom };

  /**
   * §8: sample a few frames; if the video stays persistently black while playing,
   * show a "couldn't lift" notice. Uses requestVideoFrameCallback when available,
   * else a timeupdate fallback.
   */
  function monitorBlackFrames(video, overlay) {
    let blackHits = 0;
    const SAMPLES = 5;
    const draw = document.createElement('canvas');
    draw.width = 8; draw.height = 8;
    const ctx = draw.getContext('2d', { willReadFrequently: true });

    const check = () => {
      try {
        ctx.drawImage(video, 0, 0, draw.width, draw.height);
        const { data } = ctx.getImageData(0, 0, draw.width, draw.height);
        let sum = 0;
        for (let i = 0; i < data.length; i += 4) sum += data[i] + data[i + 1] + data[i + 2];
        const avg = sum / (data.length / 4);
        if (avg < 5) blackHits++; else blackHits = 0;
      } catch {
        // tainted canvas (cross-origin without CORS) -> can't tell; assume fine.
        return true;
      }
      if (blackHits >= SAMPLES) {
        showNotice(overlay, "Couldn't lift this video (likely DRM-protected).");
        return false;
      }
      return true;
    };

    if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
      const tick = () => {
        if (!session || session.overlay !== overlay) return;
        if (video.currentTime > 0 && !video.paused && check()) {
          video.requestVideoFrameCallback(tick);
        }
      };
      video.requestVideoFrameCallback(tick);
    } else {
      const onTime = () => { if (session && session.overlay === overlay) check(); };
      video.addEventListener('timeupdate', onTime);
    }
  }

  function showNotice(overlay, text) {
    const n = document.createElement('div');
    n.className = 'mediascope-notice';
    n.textContent = text;
    overlay.appendChild(n);
  }
})();
