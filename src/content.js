// src/content.js — message bridge + pointer tracking + element resolution.
// Knows how to find the target element; hands it to viewer.js to present.

(function () {
  let lastPointerTarget = null;

  // Track the most recent element under the pointer (for Alt+F).
  document.addEventListener('pointermove', (e) => {
    lastPointerTarget = e.target;
  }, { passive: true, capture: true });

  // Listen for open requests from the background script.
  browser.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg.type !== 'string') return;
    if (msg.type === 'mediascope-open') {
      const el = resolveById(msg.targetElementId);
      if (el) window.mediascopeOpen(el);
    } else if (msg.type === 'mediascope-open-hovered') {
      const el = resolveFromTarget(lastPointerTarget);
      if (el) window.mediascopeOpen(el);
    } else if (msg.type === 'mediascope-save-md') {
      if (window.mediascopeSaveMd) window.mediascopeSaveMd(msg.url, msg.title);
    }
  });

  /**
   * Resolve a context-menu targetElementId to the actual node (browser.menus API).
   * Falls back to shadow-DOM piercing if needed.
   */
  function resolveById(targetElementId) {
    if (typeof targetElementId !== 'number') return null;
    const el = browser.menus?.getTargetElement?.(targetElementId);
    if (isMedia(el)) return el;
    return pierceForMedia(el) || adapterVideo(location.hostname) || null;
  }

  /**
   * Resolve the element under the pointer to a media node, piercing shadow DOM.
   */
  function resolveFromTarget(target) {
    if (isMedia(target)) return target;
    return pierceForMedia(target) || adapterVideo(location.hostname) || null;
  }

  function isMedia(el) {
    return el instanceof HTMLImageElement || el instanceof HTMLVideoElement;
  }

  /**
   * D2: walk into open shadow roots recursively to find a media element.
   * Searches el itself + descendants + any shadowRoot it contains.
   */
  function pierceForMedia(root) {
    if (!root) return null;
    const stack = [root];
    while (stack.length) {
      const node = stack.pop();
      if (isMedia(node)) return node;
      if (node.shadowRoot) {
        stack.push(node.shadowRoot);
        node.shadowRoot.querySelectorAll('*').forEach((c) => stack.push(c));
      }
      if (node.querySelectorAll) {
        node.querySelectorAll('*').forEach((c) => stack.push(c));
      }
    }
    return null;
  }

  /**
   * §8 site adapters: locate the real <video> on sites that hide it.
   * Returns an HTMLVideoElement or null.
   */
  function adapterVideo(host) {
    // YouTube: the player is a #movie_player containing video.html5-main-video
    if (host && /(^|\.)youtube\.com$/.test(host)) {
      return document.querySelector('video.html5-main-video')
          || document.querySelector('#movie_player video')
          || null;
    }
    return null;
  }
})();
