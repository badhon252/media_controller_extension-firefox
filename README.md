# MediaScope

Firefox extension: open any image or video into a fullscreen viewer with zoom, pan, rotate, flip, and filter controls. Lifts the real element so streaming video keeps playing.

## Install (personal / temporary)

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
