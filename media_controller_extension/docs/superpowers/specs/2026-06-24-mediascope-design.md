# MediaScope — Fullscreen Media Viewer (Firefox WebExtension)

**Status:** Design approved
**Date:** 2026-06-24
**Scope:** Personal-use, unsigned Firefox add-on (loaded via `about:debugging`)

## 1. Purpose

A Firefox extension that lets the user open any image or video on a web page into a fullscreen dark viewer, with interactive control over size and appearance: zoom, pan, rotate, flip, and live image filters (brightness / contrast / saturation). It works on plain `<img>`/`<video>` elements **and** attempts to support dynamic/streaming players (e.g. YouTube) by locating and lifting their real `<video>` node.

## 2. Requirements

### Functional
- **R1 — Triggers:** Open the viewer via (a) a right-click context menu entry on images/videos, and (b) a keyboard shortcut (`Alt+F`) that opens the viewer on the media element currently under the pointer.
- **R2 — Close:** Dismiss the viewer via `Esc`, clicking the backdrop outside the media/toolbar, or a `×` button. All three always available.
- **R3 — Zoom:** Mouse wheel zooms toward the cursor (point under cursor stays fixed). Range 0.1×–10×. Double-click resets to the opening fit (auto-fit + remembered zoom multiplier, per R8).
- **R4 — Pan:** Dragging the media moves it freely to any position; no edge constraints.
- **R5 — Rotate:** Buttons rotate in 90° increments (0 → 90 → 180 → 270).
- **R6 — Flip:** Two buttons toggle horizontal and vertical flip independently.
- **R7 — Filters:** Sliders for brightness, contrast, saturation (0–200%, default 100%).
- **R8 — Opening fit:** Each media element auto-fits to the viewport when opened, **then** the last-used zoom multiplier is applied on top. Pan resets to centered on each open.
- **R9 — Zoom memory:** The last-used zoom multiplier persists across images/tabs/pages for the browser session (via `storage.session`). Pan, rotation, and filters reset to defaults per open.
- **R10 — Restore:** On close, the media element is returned to its exact original DOM position, leaving the page unmodified.
- **R11 — Streaming support:** For sites with canvas/custom players, a site adapter locates the real `<video>` node; the viewer lifts that node.

### Non-functional
- **N1 — Theme:** Dark (`#000` backdrop, `#1a1a1a` translucent toolbar, white icons).
- **N2 — Personal use:** Built as an unsigned add-on for local loading; no AMO review required.
- **N3 — Minimal footprint:** Five files, each with a single clear responsibility.

## 3. Architecture

A Firefox WebExtension (MV3) with a strict separation of concerns. Each unit has one job and communicates through well-defined interfaces.

| File | Responsibility | Depends on |
|------|----------------|------------|
| `manifest.json` | Declares permissions, scripts, context menu, command shortcut, theme assets | — |
| `background.js` | Registers context menu on `["image","video"]`; listens for menu clicks and the `Alt+F` command; relays `{type:"open"}` messages to the active tab. Knows nothing about the DOM. | `browser.menus`, `browser.commands` |
| `content.js` | Injected on all pages. Tracks the element under the pointer; receives "open" messages; resolves the target element; drives the viewer lifecycle. | `viewer.js` |
| `viewer.js` | Builds the overlay, lifts/transforms/restores the element, handles all input (zoom/pan/rotate/filters/close). Knows nothing about *how* the viewer was triggered. | — |
| `viewer.css` | Dark theme styling. Injected via manifest (bypasses page CSP). | — |

**Boundary principle:** `background.js` is trigger plumbing with no DOM knowledge. `viewer.js` is pure presentation logic that operates on an element it's handed. `content.js` is the bridge. Each unit is testable and replaceable in isolation.

A small `adapters/` set of site-specific helpers (used by `content.js`) locates the real `<video>` on sites that hide it.

## 4. Data Flow

```
[right-click image/video] ──> background.js
                                    │  sends {type:"open", targetElementId}
                                    ▼
[Alt+F key] ──────────────> background.js
                                    │  sends {type:"open-hovered"}
                                    ▼
                              content.js  ◄── tracks pointer element
                                    │  resolves target element (menus.getTargetElement or last pointer target)
                                    ▼
                              viewer.js.open(element)
                                    │  saves DOM position → builds overlay → reparents element → applies auto-fit + remembered zoom
                                    ▼
                              [interactive viewer: wheel/drag/buttons/sliders]
                                    │
                              viewer.js.close()
                                    │  removes transforms → reparents element back → destroys overlay
```

## 5. Viewer Lifecycle

**Open sequence:**
1. Save the element's original DOM location: `originalParent = el.parentNode`, `originalNext = el.nextSibling`.
2. Create the dark overlay (`position:fixed`, full viewport, high `z-index`).
3. Append the media element into the overlay (centered). Playback/state persists because the node is moved, not cloned.
4. Compute auto-fit scale: `min(viewportW/el.naturalW, viewportH/el.naturalH)`, capped at 1× (no upscale beyond natural for images; videos use their `videoWidth/Height`).
5. Apply remembered zoom multiplier from `storage.session` on top of auto-fit.
6. Show the toolbar.

**Transform state (per element, per open):**
```
{ panX, panY, zoom, rotation, flipH, flipV, filters: { brightness, contrast, saturate } }
```
Composed into a single `transform: translate() scale() rotate() scaleX() scaleY()` and a `filter: brightness() contrast() saturate()` string.

**Close sequence:**
1. Clear the element's inline `transform` and `filter`.
2. Re-insert the element at `originalParent` before `originalNext` (restores exact DOM position).
3. Remove the overlay.

## 6. Controls

- **Zoom:** `wheel` → adjust `zoom`; recompute `panX/panY` so the point under the cursor is invariant. Double-click → reset to the opening fit (auto-fit + remembered zoom multiplier).
- **Pan:** `pointerdown` on media → `pointermove` updates `panX/panY` by the delta; no constraints.
- **Rotate:** button → `rotation = (rotation + 90) % 360`.
- **Flip:** two buttons toggle `flipH`, `flipV`.
- **Filters:** three `<input type="range">` sliders, 0–200, default 100.

## 7. Zoom Memory

- On zoom change via wheel, write the new multiplier to `browser.storage.session`.
- On viewer open, read the stored multiplier and apply it after auto-fit.
- Pan, rotation, and filters always reset to defaults on open (centered, 0°, no flip, 100% filters).
- `storage.session` is per-browser-session: values survive across tabs/pages until the browser restarts, then clear. (Matches "per session.")

## 8. Streaming / Dynamic Players — Risk Handling

The context-menu `mediaType:"video"` target is usually a plain `<video>` (works directly). For canvas/custom-player sites (YouTube, social feeds), `content.js` consults a site adapter that returns the real `<video>` node; the lift then reparents that node.

**Known limitation (hard, browser-level):** Reparenting can break DRM/CDM-protected video (e.g., Netflix, some YouTube Premium streams) — the lifted element may render black.

**Mitigation (v1):** After open, sample a few frames; if the element stays persistently black, show a small inline notice ("Couldn't lift this video") instead of a broken viewer, and allow graceful close. Documented as an accepted personal-use limitation — not a blocker for v1.

## 9. Manifest & Permissions

```json
{
  "manifest_version": 3,
  "name": "MediaScope",
  "version": "0.1.0",
  "permissions": ["menus", "storage", "commands"],
  "host_permissions": ["<all_urls>"],
  "background": { "scripts": ["background.js"] },
  "content_scripts": [{
    "matches": ["<all_urls>"],
    "all_frames": true,
    "match_origin_as_fallback": true,
    "js": ["content.js", "viewer.js"],
    "css": ["viewer.css"]
  }],
  "commands": {
    "open-fullscreen": {
      "suggested_key": { "default": "Alt+F" },
      "description": "Open the hovered media in fullscreen viewer"
    }
  }
}
```

(Final manifest may add a `default_icon` / `browser_specific_settings` for Firefox.)

## 10. Theme (Non-functional N1)

- Backdrop: `#000`, `position:fixed; inset:0; z-index: 2147483647`.
- Toolbar: bottom-center, `rgba(26,26,26,0.85)`, rounded, white SVG icons.
- Aggressive CSS reset on the overlay subtree so pages can't fight it (`all: initial`-style scoping where safe).

## 11. Testing

Load as a temporary add-on via `about:debugging` → "Load Temporary Add-on". Manual test matrix:

| Case | Expected |
|------|----------|
| Plain `<img>` (photo gallery site) | Opens, zoom/pan/rotate/flip/filters work, restores cleanly |
| Plain `<video>` (direct mp4 page) | Opens, playback continues, controls work |
| YouTube video | `<video>` located via adapter, lifts, plays |
| DRM-protected video | Shows "couldn't lift" notice, closes cleanly |
| Close via Esc / backdrop / × | All three restore the element to its original DOM spot |
| Zoom memory across two images | Second image opens with first's zoom multiplier applied |
| Page layout after close | Unmodified — no orphaned nodes, no layout shift |
| **Strict-CSP site (GitHub/banking)** | Viewer opens; CSS/JS load despite CSP |
| **Cross-origin iframe** | Media inside the iframe opens in the viewer |
| **Nested iframe** | Media in a deeply nested frame opens |
| **Open Shadow DOM media** | `<img>`/`<video>` inside a web component's shadow root is found and opens |
| **`blob:`/`data:` media** | Opens correctly |
| **Late-injected media** | Media added after page load is targetable |
| **Hostile overlay-removal page** | Overlay is restored immediately when removed |

## 12. Universal Coverage

**Goal:** Maximal coverage — the viewer must work on every real-world web page. The extension defends against the techniques pages use to block or break injected overlays.

### Hard exceptions (physically impossible — browser security boundaries)

| Page type | Reason | Impact |
|-----------|--------|--------|
| `about:*` pages (`about:config`, `about:preferences`, `about:debugging`) | Firefox forbids content scripts on browser-internal pages | Rarely contain target media |
| `addons.mozilla.org` (AMO) | Mozilla hard-blocks all extensions from operating | Negligible |
| `moz-extension://*` extension pages | Same restriction | Negligible |
| Media inside **closed** Shadow DOM | Encapsulated by web spec; unreachable from outside | Rare |

These four are documented, accepted limitations. Everything else is in scope.

### Defensive requirements

- **D1 — Iframe coverage:** content script runs in every frame, including nested and cross-origin iframes (`all_frames: true`, `match_origin_as_fallback: true`).
- **D2 — Shadow DOM piercing:** locating the target element walks every element's `shadowRoot` recursively, so media inside open shadow roots is found.
- **D3 — CSP bypass:** CSS and JS are injected via the manifest (not inline), which bypasses strict Content-Security-Policy. Runtime styles are set via the DOM `.style` API, which CSP does not block.
- **D4 — Overlay robustness:** the overlay uses `position:fixed; inset:0` with max `z-index` (`2147483647`) and an aggressive CSS reset on its subtree so page styles (`overflow`, `position`, `transform`) cannot fight it.
- **D5 — Overlay re-assertion:** a MutationObserver watches the overlay; if a hostile page removes or re-parents it, the observer restores it immediately.
- **D6 — Dynamic / late-loaded media:** `blob:` and `data:` URL media are matched; a MutationObserver re-scans the document so media added after load is targetable.

## 13. Out of Scope (v1)

- Light theme / theme switching.
- Loading higher-resolution image variants.
- Publishing to AMO.
- Site-specific filters or per-site settings persistence.
- Adjusting native video playback controls (play/pause/seek) beyond what survives the lift.
