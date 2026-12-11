# Agent development guide

[bryce.me](https://bryce.me) is static HTML/CSS and browser ES modules, with no
application build step. The repository root is the deployment root.
`resume/` and `webgl-portals/` are independent Git submodules.

## Working rules

- Preserve public page and asset URLs, including submodule runtime assets.
  An unused local asset may still have external consumers.
- Keep website policy in `js/`; the portal framework must not import website
  modules. Keep one `three` identity through the page's import map.
- Follow existing resource ownership: scenes dispose their own resources and
  release shared-package leases, never dispose another scene's borrowed assets.
- Initialize submodules at recorded commits. Publish changed nested dependencies
  and submodules before publishing the parent pointers.
- Verify visual changes in the browser, in both the real portal and isolated debug
  view. Lint alone cannot verify depth, picking, render targets, or touch behavior.
- Keep this file a concise navigation guide and list of critical constraints.
  Put implementation detail beside its code; do not accumulate debugging history,
  asset inventories, or duplicated constants here. Keep `README.md` a short human
  overview; unpublished content belongs in `docs/planning.md`.

## Development and verification

```sh
git submodule update --init --recursive
npm ci
npm run serve -- 8766
npm run check
```

- Open `http://127.0.0.1:8766/`. `scripts/serve.py` serves uncached responses and
  the custom 404 page. Restart it after server changes.
- `npm run check` runs correctness lint and non-mutating formatting verification.
  Use `npm run format:js`, `format:html`, or `format:css` for scoped formatting;
  do not format dependencies.
- Press **D** for debug mode, **1–6** for individual scenes, **0** for the cube.
  Inspect console errors and failed network requests as well as the image.
- `window.cube_scene` exposes the controller;
  `window.cube_scene.playbook.getActInfo()` reports progression, reserved variants,
  pool readiness, and preparation errors.
- Exercise the changed scene's preview and normal cube. For progression, test fast
  versus slow rotation, waiting, intro interruption, and hidden-face replacement.
  For input, test mouse, touch, dragging, capture loss, and leaving/re-entering.
  Browser mobile emulation does not prove physical-device memory or performance.

## Feature and file index

Paths below are relative to the repository root.

| Feature / responsibility | Start here |
|---|---|
| Homepage markup, links, social-preview metadata | `index.html` |
| Shared typography/footer; homepage and touch-panel layout | `css/base.css`, `css/home.css` |
| Page startup and history-restoration events | `js/main.js` |
| Camera, renderer, intro turn, scene preparation, debug views | `js/MainPortalCube.js` |
| Stage sequence, reveal tracking, preload pools, URL scene selection | `js/CubePlaybook.js` |
| Desktop/mobile scene render profiles | `js/SceneRenderConfig.js` |
| Portal picking, hover, taps, knot proximity | `js/interactions/PortalHoverManager.js` |
| Interrupted gesture / pointer-capture recovery | `js/interactions/OrbitGestureRecovery.js` |
| Cube bounce, icosahedron tumble, tetrahedron rocking | `js/interactions/JiggleHoverBehavior.js` |
| Independently falling/restoring cone triangles | `js/interactions/ConeFaceWave.js` |
| Independently extending/retracting pentagonal spikes | `js/interactions/DodecahedronSpikes.js` |
| Speed-sensitive torus ripples and deformed picking | `js/interactions/TorusRipple.js` |
| Procedural scene assembly and resource disposal | `js/scenes/BoxGeometryScene.js`, `js/scenes/RandomGeometryScene.js`, `js/scenes/ProceduralSceneResources.js` |
| Metallic knots, moving balls, local cutouts, panoramas | `js/scenes/TorusKnotScene.js`, `images/environments/` |
| Cornell loading, receiver selection, light-path overlays | `js/scenes/CornellBoxScene.js`, `js/scenes/CornellVariants.js`, `js/data/` |
| Cornell comparison viewer / saved-data inspector | `cornell-boxes.html`, `scripts/generate-cornell-light-paths.html` |
| Gaussian splat scene, shared scan, renderer lifetime | `js/scenes/GaussianSplatScene.js`, `vendor/spark/2.4.0/` |
| Active cactus test scan and CC BY 4.0 attribution | `images/splats/cactus/scene.ply`, `images/splats/cactus/license.txt` |
| Generic portal rendering and bundled Three.js | `webgl-portals/src/`, `webgl-portals/modules/three.js/` |
| Standalone pages | `why-zh.html`, `eulogy-for-a-cat.html`, `mycolor.html`, `css/pages/` |
| Résumé and its home navigation | `resume/index.html` |
| Missing-page artwork and clean-URL fallback | `404.html`, `scripts/serve.py` |
| Hosting and deployment | `.do/app.yaml` |

### Scene preview URLs

| Query | Preview |
|---|---|
| `?scene=colorful_geo` | Random procedural shapes |
| `?scene=colorful_geo.cone` | One shape: `box`, `cone`, `dodecahedron`, `icosahedron`, `tetrahedron`, or `torus` |
| `?scene=cornell-box1` through `?scene=cornell-box5` | Pin the corresponding Cornell room; box 1 is the original |
| `?scene=cornell-box3b` | Subsurface room used in normal rotation; baked lighting and independently sampled volume paths |
| `?scene=cornell-box` | Shared original Cornell room, viewed from above and to the right |
| `?scene=cornell-box&variant=cornell-box-2` | Cornell candidate; IDs `cornell-box-2` through `cornell-box-5` |
| `?scene=knots` | Random metallic knots |
| `?scene=knots&p=3&q=5` | Fixed knot winding |
| `?scene=gsplat` | Local cactus test scan (untracked PLY; Spark also supports SPZ) |

Previews pin a scene family instead of advancing stages. Cornell shares one room
across all six faces; other previews still refresh hidden faces. Unknown scene or
shape selectors use the normal playbook; an unknown explicit Cornell variant rejects.
Append `&view=cube` to the Cornell preview for the viewer's cube-only layout.
Numbered Cornell selectors load only that room's package and take precedence over
`variant` when both parameters are supplied. Digits 1–5 and the explicit `3b` study
are valid; other numbered selectors fall back to the normal playbook.
Box 3b also accepts `variant=cornell-box-3b`; it replaces box 3 in normal rotation.
Its Cycles BSSRDF bake is static illumination, not real-time subsurface transport.
Its saved paths retain interior scattering vertices and use an explicitly
approximate homogeneous RGB medium with ideal dielectric boundaries, not Cycles
BSSRDF extraction. Keep that distinction visible in the overlay and inspector.
Box 3b uses the same mobile portal profile as box 3: 512×512 without antialiasing;
desktop remains 1024×1024 with antialiasing.

Gaussian splats are test-only and never enter normal rotation or its preload pools.
For local testing, copy the authorized cactus PLY to
`images/splats/cactus/scene.ply`, then open `?scene=gsplat`. The PLY is intentionally
excluded from Git; its attribution is in the adjacent `license.txt`.

## Critical behavior contracts

### Progression and preparation

- Opening colorful geometry advances directly to Cornell, then loops through
  **Cornell → knots → colorful geometry**.
- First visits use the authored opening; returning visits start one stage after
  the last displayed stage, remembered in a 30-day cookie. History restores count
  as returns; tab visibility changes do not. Previews must not read/write visit
  history. Preloading or hidden-face installation must not update it.
- Advance only after **6 fresh scene reveals within a rolling 1.5 seconds**.
  Waiting and slow rotation never advance. Keep the **5-second minimum** between
  stage changes, starting the opening stage's clock at its first displayed frame.
  The reveal window must still qualify and the next six scenes must be prepared.
- Count loaded scenes once per face assignment, not generation or repeated views.
  The automatic intro does not count; user orbit cancels it immediately.
- Never install an unprepared scene. Replacements are hidden-only except for
  knot-stage entry: installing the first authored right/top/left face installs
  that whole prepared trio together, including visible siblings. This happens
  once per visit; later replacements are random and hidden-only. If any opening
  scene is unavailable, retain the whole old trio until all three are ready.
- `MainPortalCube.ready` gates publication of only the installed opening scenes.
  Preparation includes interaction setup, compilation, a real portal warm draw,
  and a GPU fence—not just asset download. No Cornell or knot assets block the
  first-visit geometry opening; returning visits prepare their selected stage.
- Immediately after the first frame is displayed, download the next stage's assets.
  After the intro finishes or user orbit cancels it, one asynchronous main-thread
  preparation loop fills six current-stage spares and six next-stage scenes.
  Keep construction and GPU warm-up out of the intro; async is not a Web Worker.
  Prepare only one stage ahead; entering Cornell starts knot downloads,
  entering knots prepares colorful geometry, and so on. Promote prepared pools;
  never construct scenes in swaps. Pinned previews prepare only their own family.
  Cancelled work cannot publish; background failures leave the displayed cube usable.
- Each Cornell visit uses one variant, cycling **1 → 2 → 3b → 5**. Original box 3
  and box 4 remain available in explicit previews and the comparison viewer, but
  never normal rotation or its preload pools. Preload only the upcoming visit's package, not
  all variants. Shared packages survive until their final pool/scene lease
  releases. Preserve original preparation errors.

### Interaction and rendering

- Touch taps activate on release within five CSS pixels; dragging, multiple
  fingers, or cancellation suppress taps. Touch must not leave stale hover.
  Gesture recovery preserves camera/target and replaces broken controls only.
- Cones and dodecahedra animate individual touched faces, not whole shapes.
  Torus waves require pointer motion, scale with speed, overlap smoothly, and
  use the deformed surface for picking. Idle pointers do not generate impulses.
- Knot hover opens only the camera-facing wall near each ball, clipped to a
  screen-space pointer circle. Nearer branches still occlude distant balls:
  no X-ray mask, glow, or transparency. The remaining shell stays opaque metal.
  Click/tap toggles all balls persistently; orbiting does not clear the toggle.
- Cornell picking works only through the open front and selects visible receivers.
  Show complete saved paths immediately, solid when visible and dashed when
  occluded; render overlays after transmission. Touch selections remain pinned
  while orbiting. Loading/hovering never generates transport samples.
- The desktop Cornell panel sits beside the cube; touch uses a fixed two-column
  panel above it. Showing/changing the panel must not move the page or canvas.
- Camera framing stays fixed while orbiting; do not fit projected bounds per frame.
  Keep mobile quality choices scene-local in `SceneRenderConfig.js`.
- `renderPortals` owns offscreen rendering, once before the outer render. Scene
  callbacks must not render again. Reuse requires identical scene/camera and
  compatible targets; each material disposes only its own targets.
- Gaussian splats share the existing Three.js/WebGL renderer. All scan chunks
  must decode and finish renderer preparation before readiness. Preserve the
  full scan and source provenance; permission to rehost is not a public license.
  Their empty background must reveal the actual page paper. Portal and debug
  composites preserve premultiplied alpha across color-space conversion without
  blending through to hidden cube faces; opaque scene backgrounds stay opaque.
  Fit scan bounds once when loading, never while orbiting. The cactus PLY is a
  local test input, not a deployed asset.

## Cornell asset workflow

| Task | Source / tool |
|---|---|
| Edit original visualization geometry | `blender/cornell/cornell-thickness-translucent.blend` |
| Export original GLB and preview | `scripts/export-cornell-model.py` |
| Edit/rebuild candidate rooms | `scripts/cornell-candidates/`, `scripts/build-cornell-candidate.py`, `blender/cornell/candidates/` |
| Validate authored frames and exported GLBs | `scripts/cornell_frame_geometry.py` |
| Regenerate original / candidate transport data | `scripts/trace-cornell-light-paths.py`, `scripts/trace-cornell-candidate.py` |
| Approximate 3b volume transport and closed-solid validation | `scripts/cornell_subsurface.py` |
| Select representative sampled trajectories | `scripts/cornell_path_selection.py` |
| Original runtime model / candidate assets | `webgl-portals/examples/rsc/models/cornell-box.glb`, `images/cornell/` |

Use each script's arguments for rebuild options. Geometry belongs in Blender
sources; exporters validate rather than repair it. Preserve closed frames, panel
clearance, cubic bounds, and the trace-to-model transform. Physical source/bake
changes require a full rebuild and retrace; export-only is for export changes.
The original transport source is separate from the thick-wall visualization
source; do not retrace from that preview. Saved paths are independent estimates,
not Cycles internals, and baked comparison colors are not traced radiance.

## Deployment and public URLs

- Deploy by pushing **`prod`**, not just `main`. `.do/app.yaml` initializes recorded
  submodule revisions and publishes the root without an application build.
- Publish changed `webgl-portals/` and `resume/` commits on their
  **`website-deployment`** branches before committing/pushing parent pointers.
  Bundled Three.js changes require `npm run build` in its directory and publishing
  that nested dependency first. Preflight with a clean clone and recursive
  submodule initialization to prove every pinned commit is available remotely.
- Preserve `/`, `/why-zh.html`, `/eulogy-for-a-cat.html`, `/mycolor.html`,
  `/resume/`, and `/resume/index.html`, plus existing asset and inspector URLs.
- When merging résumé upstream, retain `<base href="/resume/">` and the existing
  Home link's `href="/"`. Local serving does not fetch upstream changes.
- `404.html` checks extensionless URLs for corresponding `.html` files (or
  `index.html` for directory paths) and redirects only if they exist. Missing
  assets show the error immediately. The fallback must run after its DOM exists.
- Hosting must serve the custom error document without changing the requested
  URL. Verify production configuration separately; the local server preserves
  HTTP 404 for missing GET/HEAD requests. Smoke-check canonical pages, `/resume`,
  clean aliases, assets, and genuinely missing paths when changing routing.
