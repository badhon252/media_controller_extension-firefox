# MediaScope Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Firefox WebExtension that opens any page image/video into a fullscreen dark viewer with zoom, pan, rotate, flip, and filter controls, lifting the real element so streaming video keeps playing.

**Architecture:** MV3 WebExtension. `background.js` (context menu + command plumbing), `content.js` (message bridge + pointer tracking + element resolution), `viewer.js` (overlay build/lift/transform/restore + all input), `viewer.css` (dark theme). Pure math (fit/zoom/transform composition) lives in `viewer-math.js` and is unit-tested with `node:test`; browser/DOM behavior is verified against the spec's manual test matrix.

**Tech Stack:** Firefox WebExtension MV3 APIs, vanilla JS (ES modules + IIFE content scripts), `node:test` for unit tests.

**Reference spec:** `docs/superpowers/specs/2026-06-24-mediascope-design.md`

---

## Testing Strategy (read this first)

- **Unit-testable (TDD, `node:test`):** pure functions in `src/viewer-math.js` — fit-scale calculation, clamp, zoom-toward-cursor pan recompute, transform/filter string composition. These are pure math with no DOM. Honest, fast, deterministic.
- **Not unit-testable honestly:** DOM manipulation, element reparenting, `browser.*` APIs, Firefox-specific behavior. These are verified via the spec's manual test matrix (§11) with exact reproduction steps per task. Mocking `browser.menus` or faking `requestVideoFrameCallback` would be theater, not testing.
- Every code task that adds pure logic ships with a real test. DOM tasks ship with a manual verification checklist item.

---

## File Structure

```
/home/khalid/ZCodeProject/
├── src/
│   ├── manifest.json          # MV3 manifest: permissions, scripts, menu, command
│   ├── background.js          # context menu registration + command relay (IIFE)
│   ├── content.js             # message listener, pointer tracking, element resolution (IIFE)
│   ├── viewer.js              # viewer lifecycle: build/lift/transform/restore + input (IIFE)
│   ├── viewer-math.js         # PURE: fit, clamp, zoomTowardCursor, composeTransform, composeFilter (ES module export)
│   └── viewer.css             # dark theme overlay + toolbar styles
├── test/
│   └── viewer-math.test.js    # node:test unit tests for viewer-math.js
└── package.json               # { "scripts": { "test": "node --test" } }
```

**Boundary rationale:** `viewer-math.js` is an ES module with pure exports so Node can import it for tests AND `viewer.js` can import it in-page via a bundled/copied IIFE fallback (content scripts can't use ES module imports; see Task 8 for the bridge). This keeps the math single-sourced and tested.

**Note on spec D6 (late-loaded media):** the spec lists a MutationObserver to re-scan for late-injected media. Our trigger design already covers this implicitly — `pointermove` is tracked live (so any media under the pointer at trigger time is found, whenever it was added), and the context-menu target element id is always fresh at click time. A separate re-scan observer would add complexity for no functional gain, so it is intentionally omitted (YAGNI). Task 15 still verifies late-loaded media works via the manual matrix.

---

## Task 1: Project scaffold + math module skeleton

**Files:**
- Create: `package.json`
- Create: `src/viewer-math.js`
- Create: `test/viewer-math.test.js`

- [ ] **Step 1: Create `package.json`**

```json
{
  "name": "mediascope",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "node --test"
  }
}
```

- [ ] **Step 2: Write the failing test for `clamp`**

Create `test/viewer-math.test.js`:

```javascript
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clamp } from '../src/viewer-math.js';

test('clamp keeps value inside range', () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-3, 0, 10), 0);
  assert.equal(clamp(99, 0, 10), 10);
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `node --test`
Expected: FAIL with "Cannot find module ... viewer-math.js" or "clamp is not a function".

- [ ] **Step 4: Create `src/viewer-math.js` with `clamp`**

```javascript
// src/viewer-math.js — PURE math, no DOM. Imported by viewer.js and by unit tests.

/** Clamp v to [min, max]. */
export function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `node --test`
Expected: PASS (1 test).

- [ ] **Step 6: Commit**

```bash
git add package.json src/viewer-math.js test/viewer-math.test.js
git commit -m "feat: scaffold project + clamp utility with tests"
```

---

## Task 2: Fit-scale calculation (auto-fit + zoom memory rule)

Implements R8 + R9 opening behavior: auto-fit to viewport, then apply remembered zoom multiplier, capped at 1× for the fit portion (no upscale of the fit beyond natural size for images).

**Files:**
- Modify: `src/viewer-math.js`
- Modify: `test/viewer-math.test.js`

- [ ] **Step 1: Write failing tests for `computeFitScale` and `applyRememberedZoom`**

Append to `test/viewer-math.test.js`:

```javascript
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test`
Expected: FAIL (functions not defined).

- [ ] **Step 3: Implement in `src/viewer-math.js`**

Add to the file:

```javascript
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
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add src/viewer-math.js test/viewer-math.test.js
git commit -m "feat: computeFitScale + applyRememberedZoom with tests"
```

---

## Task 3: Zoom-range clamp + zoom-toward-cursor pan recompute

Implements R3: zoom clamped 0.1×–10×, and the point under the cursor stays fixed when zoom changes.

**Files:**
- Modify: `src/viewer-math.js`
- Modify: `test/viewer-math.test.js`

- [ ] **Step 1: Write failing tests**

Append to `test/viewer-math.test.js`:

```javascript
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test`
Expected: FAIL (functions not defined).

- [ ] **Step 3: Implement**

Add to `src/viewer-math.js`:

```javascript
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
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test`
Expected: PASS (8 tests).

- [ ] **Step 5: Commit**

```bash
git add src/viewer-math.js test/viewer-math.test.js
git commit -m "feat: clampZoom + recomputePanForZoom (zoom-toward-cursor) with tests"
```

---

## Task 4: Transform + filter string composition

Implements R5 (rotate), R6 (flip), R7 (filters): compose one `transform` string and one `filter` string from state.

**Files:**
- Modify: `src/viewer-math.js`
- Modify: `test/viewer-math.test.js`

- [ ] **Step 1: Write failing tests**

Append to `test/viewer-math.test.js`:

```javascript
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test`
Expected: FAIL.

- [ ] **Step 3: Implement**

Add to `src/viewer-math.js`:

```javascript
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
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test`
Expected: PASS (11 tests).

- [ ] **Step 5: Commit**

```bash
git add src/viewer-math.js test/viewer-math.test.js
git commit -m "feat: defaultState + composeTransform + composeFilter with tests"
```

---

## Task 5: rotate cycle helper

Implements R5 rotation cycling 0→90→180→270.

**Files:**
- Modify: `src/viewer-math.js`
- Modify: `test/viewer-math.test.js`

- [ ] **Step 1: Write failing test**

Append to `test/viewer-math.test.js`:

```javascript
import { nextRotation } from '../src/viewer-math.js';

test('nextRotation cycles 0 -> 90 -> 180 -> 270 -> 0', () => {
  assert.equal(nextRotation(0), 90);
  assert.equal(nextRotation(90), 180);
  assert.equal(nextRotation(180), 270);
  assert.equal(nextRotation(270), 0);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test`
Expected: FAIL.

- [ ] **Step 3: Implement**

Add to `src/viewer-math.js`:

```javascript
/** Cycle rotation by 90deg, wrapping at 360. */
export function nextRotation(current) {
  return (current + 90) % 360;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test`
Expected: PASS (12 tests).

- [ ] **Step 5: Commit**

```bash
git add src/viewer-math.js test/viewer-math.test.js
git commit -m "feat: nextRotation helper with tests"
```

---

## Task 6: Manifest

Implements §9 of the spec. Lays the foundation for scripts, menu, command, and universal coverage (D1).

**Files:**
- Create: `src/manifest.json`

- [ ] **Step 1: Create `src/manifest.json`**

```json
{
  "manifest_version": 3,
  "name": "MediaScope",
  "version": "0.1.0",
  "description": "Open any image or video into a fullscreen viewer with zoom, pan, rotate, flip, and filter controls.",
  "permissions": ["menus", "storage", "commands"],
  "host_permissions": ["<all_urls>"],
  "background": { "scripts": ["background.js"] },
  "content_scripts": [
    {
      "matches": ["<all_urls>"],
      "all_frames": true,
      "match_origin_as_fallback": true,
      "js": ["viewer-math.js", "content.js", "viewer.js"],
      "css": ["viewer.css"]
    }
  ],
  "commands": {
    "open-fullscreen": {
      "suggested_key": { "default": "Alt+F" },
      "description": "Open the hovered media in fullscreen viewer"
    }
  }
}
```

Note: content scripts can't use ES module `import`/`export`, so `viewer-math.js` is loaded as a plain script. See Task 8 Step 3 for the bridge that exposes the pure functions to `viewer.js` without breaking the Node test imports.

- [ ] **Step 2: Commit**

```bash
git add src/manifest.json
git commit -m "feat: MV3 manifest with menus/storage/commands + universal frame coverage"
```

---

## Task 7: Background script (context menu + command relay)

Implements R1 triggers: registers the context menu, listens for clicks and the `Alt+F` command, relays messages to the active tab.

**Files:**
- Create: `src/background.js`

- [ ] **Step 1: Create `src/background.js`**

```javascript
// src/background.js — trigger plumbing only. No DOM knowledge.
// Registers context menu, relays menu clicks + keyboard command to the active tab.

(function () {
  const MENU_ID = 'mediascope-open';

  // Register once on install/startup.
  browser.runtime.onInstalled.addListener(() => {
    browser.menus.create({
      id: MENU_ID,
      title: 'Open in MediaScope (fullscreen)',
      contexts: ['image', 'video'],
    });
  });

  // R1(a): right-click on image/video -> send open with the element id.
  browser.menus.onClicked.addListener((info, tab) => {
    if (info.menuItemId !== MENU_ID || !tab?.id) return;
    browser.tabs.sendMessage(tab.id, {
      type: 'mediascope-open',
      targetElementId: info.targetElementId,
    }).catch(() => { /* tab may have no content script (about: page) — ignore */ });
  });

  // R1(b): Alt+F -> send open-hovered to the active tab.
  browser.commands.onCommand.addListener((cmd) => {
    if (cmd !== 'open-fullscreen') return;
    browser.tabs.query({ active: true, currentWindow: true }).then((tabs) => {
      const tab = tabs[0];
      if (!tab?.id) return;
      browser.tabs.sendMessage(tab.id, { type: 'mediascope-open-hovered' })
        .catch(() => { /* ignore pages without a content script */ });
    });
  });
})();
```

- [ ] **Step 2: Manual verification checklist**

Load as temporary add-on (see Task 10 for full procedure):
- [ ] Right-click an `<img>` → "Open in MediaScope (fullscreen)" item appears
- [ ] Right-click a `<video>` → same item appears
- [ ] Right-click text/links → item does NOT appear

- [ ] **Step 3: Commit**

```bash
git add src/background.js
git commit -m "feat: background context menu + command relay"
```

---

## Task 8: Bridge pure math to content-script context (no ES modules in-page)

Content scripts load as classic scripts, so `export`/`import` won't work. We keep `viewer-math.js` as an ES module for Node tests AND expose the same functions on a global for in-page use, using a guard so both work.

**Files:**
- Modify: `src/viewer-math.js`

- [ ] **Step 1: Add global bridge at the end of `src/viewer-math.js`**

Append (after all exports):

```javascript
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
```

- [ ] **Step 2: Run tests to verify nothing broke**

Run: `node --test`
Expected: PASS (12 tests, unchanged — the guard's `window` is undefined in Node).

- [ ] **Step 3: Commit**

```bash
git add src/viewer-math.js
git commit -m "feat: expose math on globalThis for content-script use (Node imports unaffected)"
```

---

## Task 9: CSS — dark theme overlay + toolbar

Implements N1 (theme) + D4 (overlay robustness: fixed, max z-index, aggressive reset).

**Files:**
- Create: `src/viewer.css`

- [ ] **Step 1: Create `src/viewer.css`**

```css
/* src/viewer.css — dark theme + hostile-page-resistant overlay. */

.mediascope-overlay {
  /* D4: survive z-index wars, position traps, and overflow clipping */
  position: fixed !important;
  inset: 0 !important;
  z-index: 2147483647 !important;
  margin: 0 !important;
  padding: 0 !important;
  background: #000 !important;
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
  overflow: hidden !important;
  /* reset inherited transforms that would skew our coordinate space */
  transform: none !important;
  filter: none !important;
  cursor: grab;
}

.mediascope-overlay.is-dragging {
  cursor: grabbing;
}

/* The lifted media lives centered; viewer.js sets transform/filter inline. */
.mediascope-media {
  max-width: none !important;
  max-height: none !important;
  position: relative;
  transform-origin: center center;
  user-select: none;
  -webkit-user-drag: none;
  pointer-events: auto;
}

/* Bottom-center media-player-style toolbar (N1). */
.mediascope-toolbar {
  position: fixed !important;
  left: 50% !important;
  bottom: 24px !important;
  transform: translateX(-50%) !important;
  z-index: 2147483647 !important;
  display: flex !important;
  align-items: center !important;
  gap: 8px !important;
  padding: 8px 12px !important;
  background: rgba(26, 26, 26, 0.85) !important;
  border-radius: 10px !important;
  color: #fff !important;
  font-family: system-ui, sans-serif !important;
  font-size: 13px !important;
  box-shadow: 0 4px 16px rgba(0,0,0,0.6) !important;
}

.mediascope-toolbar button {
  background: transparent !important;
  border: 0 !important;
  color: #fff !important;
  width: 36px !important;
  height: 36px !important;
  border-radius: 8px !important;
  cursor: pointer !important;
  font-size: 16px !important;
}
.mediascope-toolbar button:hover { background: rgba(255,255,255,0.12) !important; }

.mediascope-toolbar input[type='range'] {
  width: 90px !important;
  accent-color: #fff !important;
}

.mediascope-toolbar label {
  display: inline-flex !important;
  align-items: center !important;
  gap: 4px !important;
  opacity: 0.85 !important;
}

.mediascope-divider {
  width: 1px !important;
  height: 24px !important;
  background: rgba(255,255,255,0.2) !important;
  margin: 0 4px !important;
}

.mediascope-notice {
  position: fixed !important;
  top: 24px !important;
  left: 50% !important;
  transform: translateX(-50%) !important;
  z-index: 2147483647 !important;
  background: rgba(26,26,26,0.92) !important;
  color: #fff !important;
  padding: 10px 16px !important;
  border-radius: 8px !important;
  font-family: system-ui, sans-serif !important;
  font-size: 13px !important;
}
```

- [ ] **Step 2: Commit**

```bash
git add src/viewer.css
git commit -m "feat: dark theme overlay + toolbar CSS (z-index/overflow hardened)"
```

---

## Task 10: Content script — message bridge + pointer tracking + element resolution

Implements R1 element resolution, D1/D2 (frame + shadow DOM coverage). Tracks the element under the pointer for the keyboard shortcut, and resolves the right-click target element id into the actual DOM node (piercing shadow DOM).

**Files:**
- Create: `src/content.js`

- [ ] **Step 1: Create `src/content.js`**

```javascript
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
    return pierceForMedia(el) || null;
  }

  /**
   * Resolve the element under the pointer to a media node, piercing shadow DOM.
   */
  function resolveFromTarget(target) {
    if (isMedia(target)) return target;
    return pierceForMedia(target) || null;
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
})();
```

- [ ] **Step 2: Manual verification checklist**

(Requires viewer.js from Task 11 to fully open; here verify resolution logic loads without error.)
- [ ] Extension loads with no console errors on a normal page
- [ ] On a page with an `<img>` inside an open shadow root, `resolveFromTarget` finds it (verify in devtools: the pointer-move handler sets `lastPointerTarget`)

- [ ] **Step 3: Commit**

```bash
git add src/content.js
git commit -m "feat: content script message bridge + pointer/shadow-DOM element resolution"
```

---

## Task 11: Viewer lifecycle — build overlay, lift element, restore on close

Implements the core lift (§5): save DOM position, build overlay, reparent media, restore exactly on close. R2 (close via Esc/backdrop/×) and R10 (restore). This task wires up `window.mediascopeOpen` and the close handlers, plus D5 (overlay re-assertion).

**Files:**
- Create: `src/viewer.js`

- [ ] **Step 1: Create `src/viewer.js` with build/lift/restore + close**

```javascript
// src/viewer.js — viewer presentation. Operates on an element handed to it;
// knows nothing about HOW it was triggered.

(function () {
  const M = globalThis.mediascopeMath; // pure, unit-tested functions
  let session = null; // active viewer session, or null

  /** Open the viewer for a media element. */
  window.mediascopeOpen = async function (el) {
    if (session) closeViewer(); // one at a time
    if (!el) return;

    // Save original DOM position for exact restore (R10).
    const originalParent = el.parentNode;
    const originalNext = el.nextSibling;

    const state = M.defaultState();
    const overlay = buildOverlay();
    const media = el;

    // Lift: move the real element (keeps playback/state alive).
    media.classList.add('mediascope-media');
    overlay.appendChild(media);

    // Fit + apply remembered zoom, then render.
    const rememberedZoom = await readRememberedZoom();
    const fit = M.computeFitScale(naturalW(media), naturalH(media), window.innerWidth, window.innerHeight);
    state.zoom = M.applyRememberedZoom(fit, rememberedZoom);
    render(media, state);

    session = { overlay, media, state, originalParent, originalNext, rememberedZoom: fit };

    // D5: re-assert overlay if a hostile page removes it.
    const guard = new MutationObserver(() => {
      if (!document.body.contains(overlay)) {
        document.documentElement.appendChild(overlay);
      }
    });
    guard.observe(document.documentElement, { childList: true, subtree: true });
    session.guard = guard;

    wireInput(session);
    document.body.appendChild(overlay);
  };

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

  function closeViewer() {
    if (!session) return;
    const { overlay, media, originalParent, originalNext, guard } = session;

    // Restore element to exact original position (R10).
    media.style.transform = '';
    media.style.filter = '';
    media.classList.remove('mediascope-media');
    if (originalNext && originalNext.parentNode === originalParent) {
      originalParent.insertBefore(media, originalNext);
    } else if (originalParent) {
      originalParent.appendChild(media);
    }

    guard?.disconnect();
    overlay.remove();
    session = null;
  }

  // Expose close for the input wiring (Task 12) and as a safety escape hatch.
  window.mediascopeClose = closeViewer;

  // --- input wiring + controls live in Task 12, attached via wireInput() ---
  function wireInput(sess) {
    // Placeholder until Task 12; Esc always works as a baseline.
    sess.onKey = (e) => { if (e.key === 'Escape') closeViewer(); };
    document.addEventListener('keydown', sess.onKey);
    sess.overlay.addEventListener('click', (e) => {
      // R2: click on backdrop (not media/toolbar) closes.
      if (e.target === sess.overlay) closeViewer();
    });
  }

  // --- storage helpers (R9 zoom memory) ---
  async function readRememberedZoom() {
    try {
      const res = await browser.storage.session.get('rememberedZoom');
      return typeof res.rememberedZoom === 'number' ? res.rememberedZoom : 1;
    } catch { return 1; }
  }
})();
```

- [ ] **Step 2: Manual verification checklist (load + basic open/close)**

Load procedure: Firefox → `about:debugging` → "This Firefox" → "Load Temporary Add-on" → select `src/manifest.json`.
- [ ] Open a page with a plain `<img>` → right-click → "Open in MediaScope" → image appears centered on black
- [ ] Press Esc → image returns to its original spot, page layout unchanged
- [ ] Open again → click the black backdrop → closes and restores
- [ ] Open a `<video>` → it keeps playing after lift

- [ ] **Step 3: Commit**

```bash
git add src/viewer.js
git commit -m "feat: viewer build/lift/restore + close (Esc/backdrop) + overlay re-assertion"
```

---

## Task 12: Viewer controls — zoom, pan, rotate, flip, filters, toolbar UI

Implements R3 (wheel zoom + double-click reset), R4 (pan drag), R5/R6 (rotate/flip buttons), R7 (filter sliders), and the bottom-center toolbar (N1). Replaces the placeholder `wireInput` from Task 11.

**Files:**
- Modify: `src/viewer.js`

- [ ] **Step 1: Replace the placeholder `wireInput` with the full control wiring**

In `src/viewer.js`, replace the existing `wireInput` function with:

```javascript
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
        const fit = M.computeFitScale(naturalW(media), naturalH(media), window.innerWidth, window.innerHeight);
        state.zoom = M.applyRememberedZoom(fit, sess.rememberedZoom);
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
      writeRememberedZoom(newZoom / sess.fitScale); // store as multiplier-over-fit
    }, { passive: false });

    // R3: double-click resets to opening fit (auto-fit + remembered zoom, per R3/R8).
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
    const endDrag = (e) => { dragging = false; overlay.classList.remove('is-dragging'); try { media.releasePointerCapture(e.pointerId); } catch {} };
    media.addEventListener('pointerup', endDrag);
    media.addEventListener('pointercancel', endDrag);
  }

  async function writeRememberedZoom(multiplier) {
    try {
      await browser.storage.session.set({ rememberedZoom: M.clampZoom(multiplier) });
    } catch {}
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
```

- [ ] **Step 2: Reconcile `sess` shape with Task 11**

Task 11's session object must expose `fitScale` and `rememberedZoom`. In Task 11's `mediascopeOpen`, the session assignment line currently reads:

```javascript
    session = { overlay, media, state, originalParent, originalNext, rememberedZoom: fit };
```

Change it to:

```javascript
    session = { overlay, media, state, originalParent, originalNext, fitScale: fit, rememberedZoom };
```

(`fitScale` is the un-multiplied auto-fit; `rememberedZoom` is the multiplier read from storage. Both needed by the controls.)

- [ ] **Step 3: Manual verification checklist (full controls)**

- [ ] Open an image → scroll wheel up/down → zooms toward cursor, point under cursor stays put
- [ ] Zoom past 10x → stops at 10x; zoom below 0.1x → stops at 0.1x
- [ ] Double-click → resets to opening fit
- [ ] Drag the image → moves freely anywhere
- [ ] ⟳ button → rotates 90° each click (0→90→180→270→0)
- [ ] ⇄ and ⇅ buttons → flip H / flip V
- [ ] ⤢ button → resets zoom/pan to opening fit
- [ ] Brightness/contrast/saturate sliders → live filter change, 0–200%
- [ ] ✕ button → closes and restores
- [ ] Open image B after zooming image A → B opens auto-fit then A's zoom multiplier applied

- [ ] **Step 4: Commit**

```bash
git add src/viewer.js
git commit -m "feat: full viewer controls (zoom/pan/rotate/flip/filters) + toolbar UI"
```

---

## Task 13: DRM/streaming black-frame detection + graceful notice

Implements §8 mitigation: after open, detect persistent-black `<video>` and show a notice instead of a broken viewer.

**Files:**
- Modify: `src/viewer.js`

- [ ] **Step 1: Add black-frame detection after the media is appended**

In `src/viewer.js` `mediascopeOpen`, after `document.body.appendChild(overlay);` add:

```javascript
    // §8: detect DRM/CDM-protected video that renders black after lift.
    if (media instanceof HTMLVideoElement) {
      monitorBlackFrames(media, overlay);
    }
```

- [ ] **Step 2: Add the `monitorBlackFrames` helper**

Add inside the IIFE in `src/viewer.js`:

```javascript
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
        if (avg < 5) blackHits++; else blackHits = 0; // near-pure-black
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
```

- [ ] **Step 3: Manual verification checklist**

- [ ] On a DRM-protected video (e.g. a Netflix trailer): opening shows the notice after a moment
- [ ] On a normal video: no notice appears; playback fine
- [ ] Cross-origin video without CORS: no false notice (taint path bails out)

- [ ] **Step 4: Commit**

```bash
git add src/viewer.js
git commit -m "feat: DRM black-frame detection with graceful notice"
```

---

## Task 14: Site adapter for YouTube (locating the real `<video>`)

Implements §8 site-adapter pattern for the most common dynamic player. Used by `content.js` when the context-menu target isn't directly a `<video>`.

**Files:**
- Modify: `src/content.js`

- [ ] **Step 1: Add a YouTube adapter and wire it into resolution**

In `src/content.js`, add after `pierceForMedia`:

```javascript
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
```

And modify `resolveById` and `resolveFromTarget` to consult the adapter as a fallback. Replace those two functions with:

```javascript
  function resolveById(targetElementId) {
    if (typeof targetElementId !== 'number') return null;
    const el = browser.menus?.getTargetElement?.(targetElementId);
    if (isMedia(el)) return el;
    return pierceForMedia(el) || adapterVideo(location.hostname) || null;
  }

  function resolveFromTarget(target) {
    if (isMedia(target)) return target;
    return pierceForMedia(target) || adapterVideo(location.hostname) || null;
  }
```

- [ ] **Step 2: Manual verification checklist**

- [ ] On youtube.com: hover a video thumbnail area, press Alt+F → the main video lifts into the viewer and keeps playing
- [ ] On youtube.com: right-click the video → "Open in MediaScope" → lifts correctly

- [ ] **Step 3: Commit**

```bash
git add src/content.js
git commit -m "feat: YouTube site adapter for locating the real video element"
```

---

## Task 15: Full manual test matrix pass + README

Runs the entire spec §11 test matrix against the loaded extension and documents load/test instructions.

**Files:**
- Create: `README.md`

- [ ] **Step 1: Create `README.md`**

````markdown
# MediaScope

Firefox extension: open any image or video into a fullscreen viewer with zoom, pan, rotate, flip, and filter controls. Lifts the real element so streaming video keeps playing.

## Install (personal/temporary)

1. Firefox → `about:debugging` → "This Firefox"
2. "Load Temporary Add-on"
3. Select `src/manifest.json`

## Use

- **Right-click** an image/video → "Open in MediaScope (fullscreen)"
- **Alt+F** → open the media under the pointer
- **Close:** Esc, click the backdrop, or the ✕ button

## Controls

- Scroll = zoom toward cursor (0.1×–10×). Double-click = reset to fit.
- Drag = pan freely. ⟳ = rotate 90°. ⇄/⇅ = flip. ⤢ = reset zoom/pan.
- Sliders = brightness / contrast / saturation (0–200%).

Zoom level is remembered across images for the browser session.

## Develop

```bash
node --test        # run unit tests for viewer-math.js
```

## Known limitations

- DRM/CDM-protected video (Netflix, some YouTube Premium) may render black; a notice is shown.
- `about:*` pages, `addons.mozilla.org`, and closed Shadow DOM media are unreachable (browser security).
````

- [ ] **Step 2: Run the full spec §11 test matrix**

Load the extension and verify each row:
- [ ] Plain `<img>` — opens, all controls work, restores cleanly
- [ ] Plain `<video>` — opens, playback continues, controls work
- [ ] YouTube video — located via adapter, lifts, plays
- [ ] DRM-protected video — shows "couldn't lift" notice, closes cleanly
- [ ] Close via Esc / backdrop / × — all three restore the element
- [ ] Zoom memory across two images — second opens with first's multiplier
- [ ] Page layout after close — unmodified
- [ ] Strict-CSP site (github.com) — viewer opens despite CSP
- [ ] Cross-origin iframe — media inside opens
- [ ] Nested iframe — media in deep frame opens
- [ ] Open Shadow DOM media — found and opens
- [ ] `blob:`/`data:` media — opens correctly
- [ ] Late-injected media — targetable after load
- [ ] Hostile overlay-removal — overlay restored when removed

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "docs: README + final test matrix pass"
```

---

## Notes for the implementer

- **`viewer-math.js` is the single source of truth for all math.** Both Node tests and `viewer.js` use the same functions. If you change a formula, change it there and the tests will catch regressions.
- **Content scripts can't use ES `import`.** Task 8's global bridge is how `viewer.js` reaches the math. Don't be tempted to "just inline the math" — that duplicates and un-tests it.
- **Don't mock `browser.*` in tests.** If you feel the urge, that behavior belongs in the manual checklist, not a fake test.
- **One viewer at a time.** `mediascopeOpen` closes any existing session first.
- **`git` is configured locally** (`user.email`/`user.name` via `-c` flags) since this is a fresh repo; adjust if you push elsewhere.
