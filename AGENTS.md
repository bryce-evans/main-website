# Agent development guide

Development instructions and detailed feature contracts for [bryce.me](https://bryce.me).
The root website is static HTML/CSS and browser ES modules; it has no application
build step. `resume/` and `webgl-portals/` are independent Git submodules.

## Working rules

- Keep [README.md](README.md) a concise human overview readable in under two minutes.
  Put implementation details, behavioral requirements, debugging notes, and
  development instructions here. Update the relevant section when changing behavior.
- Preserve public page and asset URLs. The repository root is the deployment root;
  moving files can break production even if local imports still work.
- Keep website-specific scene policy and interactions in `js/`. Do not make the
  portal framework import website modules or create a second Three.js identity.
- Initialize submodules at their recorded revisions, not branch tips. Publish
  changed submodule commits before publishing the parent pointer.
- Reuse existing resource ownership and disposal patterns. Do not dispose cached
  models, textures, or shared geometry when retiring one scene.
- Verify visual changes in the browser, not just with lint. Check the real portal
  view as well as isolated debug scenes; depth, picking, and render targets differ.
- Treat the feature contracts below as regression constraints. In particular,
  stage changes are speed-only, and ball cutouts are local 3D openings—not X-ray
  masks, billboards, or diffuse glows.

## Quick navigation

- [Project structure](#project-structure): ownership, styles, and public assets.
- [Getting started](#getting-started): setup, commands, local server, and debug keys.
- [Shape interactions](#shape-interactions): animation, picking, and implementation files.
- [Scene progression](#portal-scene-progression): speed trigger, preloading, and diagnostics.
- [URL scene selection](#url-scene-selection): reproducible scene previews.
- [Metallic torus knot](#metallic-torus-knot): cutouts, materials, motion, and environments.
- [Cornell light paths](#cornell-light-paths): model loading and hover visualization.
- [Deployment](#deployment): submodule publishing, public URLs, and routing.

## Verification checklist

1. Run `npm run check` for website-owned code changes; use the scoped formatting
   commands below rather than formatting dependencies.
2. Serve over HTTP with `npm run serve -- 8766`. Inspect the browser console and
   network requests alongside the rendered result.
3. Exercise the changed scene through its `?scene=...` preview, then in the normal
   cube. Use `D`, `1`–`6`, and `0` for isolated scene inspection.
4. For progression changes, verify rapid rotation advances, slow rotation and
   waiting do not, dragging interrupts the intro, and visible faces never pop.
   Check `window.cube_scene.playbook.getActInfo()` and cold-cache asset requests
   to confirm the upcoming set is prepared before its transition.
5. For knot changes, check center/corner proximity, stationary-pointer ball motion,
   cube exit/re-entry, and persistent click/tap toggles while orbiting.
   The shell stays metallic; nearer branches still occlude distant balls.
6. For pointer changes, exercise mouse and touch, interrupted gestures, pointer
   capture loss, and leaving/re-entering shapes. For routing or deployment changes,
   use the route and clean-clone checks in [Deployment](#deployment).


## Project Structure

```
main-website/
├── README.md              # Short human-facing overview
├── AGENTS.md              # Development guide and detailed feature contracts
├── index.html             # Main landing page
├── css/
│   ├── base.css           # Shared typography, texture, and angled footer
│   ├── home.css           # Cube, links, and debug UI
│   └── pages/             # Mandarin and independently styled eulogy
├── images/                # Page imagery, link preview, and knot panoramas
│   ├── favicon.ico
│   ├── environments/      # Shared reflection and background textures
│   └── *.jpg, *.png, *.svg
├── js/                       # Browser ES modules
│   ├── main.js               # Page startup and layout
│   ├── MainPortalCube.js     # Renderer, camera, and cube setup
│   ├── CubePlaybook.js       # Scene sequence
│   ├── interactions/        # Pointer picking and shape animation
│   └── scenes/               # Website scene definitions
├── fonts/                    # Custom fonts
├── icons/                    # Social media icons
├── resume/                  # Git submodule (independent résumé site)
├── webgl-portals/            # Git submodule (portal framework)
├── why-zh.html
├── eulogy-for-a-cat.html
├── mycolor.html
├── blender/cornell/        # Editable Blender sources with packed textures
├── docs/planning.md         # Unpublished content ideas
└── .do/                    # DigitalOcean deployment config
```

### Styles and assets

The landing page loads `base.css` then `home.css`; the Mandarin page loads
`base.css` then `pages/why-zh.css`. The eulogy loads only its own stylesheet to
preserve its separate typography and white background. The small color page
remains self-contained. The 404 page loads `/css/base.css` for the homepage's
paper texture, Zona heading, body typography, orange links and angled blue footer;
its inline CSS controls error-page layout and the ripped-cube illustration.
`images/cube-ripped.png` supplies the transparent torn shell and
`images/cube-ripped-2.png` the detached center, positioned at its lower right.
A CSS checkerboard sits behind the shell, clipped inside its outer silhouette:
it shows through the missing center, while the surrounding page keeps its paper
texture. The composition scales together on narrow screens and remains a static
image, not another WebGL instance. Root-relative stylesheet, favicon and artwork
URLs preserve the page when served for nested missing paths.
Obsolete draft-card, gradient, and animation styles and the unreferenced
`fadein.css`/`skew.css` experiments have been removed.

The active local assets are the four social icons, the blue-white paper texture,
`zhongwen.svg`, Zona and Helvetica Neue fonts, and `Museo_Slab_300.otf`. The homepage
preview image and knot panoramas live under `images/`; the cube also loads the
submodule's Cornell model. Google Fonts and Flickr remain external dependencies.

An HTML/CSS/JS reference audit found no active website references to the other
paper textures, `canvas-alpha.png`, Merriweather, `Museo_Slab_500_2.otf`,
`SplendidB.ttf`, `atwriter.ttf`, or the empty `fonts/verlag` file. They remain
unchanged: absence of a code reference does not establish that a public asset URL
has no external consumers. Font license files are also retained. The homepage
explicitly links `images/favicon.ico` rather than requesting a missing root
`/favicon.ico`. Asset removal or relocation requires a separate public-URL decision.

## Link previews

The homepage declares Open Graph and Twitter large-image card metadata in
`index.html`. Both use `https://bryce.me/images/home-cube-preview.jpg`, a
1200×630 JPEG captured from the live homepage cube on its paper background.
The cube is centered with padding so the complete shape also fits a square
center crop. Crawlers can read the metadata and image without running WebGL.

When replacing the image, preserve its dimensions or update the metadata,
check the framing, and use a new filename to avoid stale image caches.
Existing shared links may retain cached previews until their service refreshes
them. Deployment is configured for `prod` in `.do/app.yaml`; pushing only to
`main` does not deploy the preview.

## Getting Started

### Prerequisites

- Node.js and npm for development tooling
- Python 3 for the local static server
- Git for cloning the repository and its submodules

### Installation

1. Clone the repository:
```bash
git clone https://github.com/bryce-evans/main-website.git
cd main-website
```

2. Initialize submodules at the commits recorded by this repository:
```bash
git submodule update --init --recursive
```

3. Install development dependencies:
```bash
npm ci
```

**Note on Dependencies**: This project uses npm for development tooling (linting, formatting). Dependencies are managed via:
- `package.json` - defines direct dependencies with version ranges
- `package-lock.json` - locks exact versions for reproducible installs across all environments
- Both files are committed to version control, while `node_modules/` is gitignored

Use `npm ci` for reproducible installs. Do not check out a branch inside every
submodule during setup: that can replace the revisions recorded by the parent.
Update dependencies or submodule revisions deliberately in separate commits.

### Development Scripts

```bash
# Serve locally (default http://127.0.0.1:8000)
npm run serve

# Correctness linting and non-mutating formatting verification
npm run check

# Individual checks
npm run lint
npm run format:check

# Apply formatting to website-owned JS, root HTML, and CSS
npm run format
# Or: npm run format:js / format:html / format:css
```

Linting uses ESLint's recommended correctness rules without a second formatting
style guide. Formatting uses the existing js-beautify configuration. JavaScript
and CSS scopes are recursive under `js/` and `css/`; HTML scope is root pages only.
Neither command traverses submodules or archived content. `format:check` exits
nonzero when formatting differs and never writes files. The placeholder test
command is removed; browser smoke checks remain necessary for WebGL behavior and
page layout.

### Running Locally

You need to serve the site through a web server (not just opening `index.html` directly) because ES6 modules require proper MIME types and CORS headers.

```bash
npm run serve

# If port 8000 is already occupied:
npm run serve -- 8766
```

Open the corresponding `http://127.0.0.1:<port>/` URL. `scripts/serve.py` binds only
to localhost and serves the deployment root without a build step. All responses
send `Cache-Control: no-store`: unversioned ES modules must not mix old cached
startup code with newly edited dependencies. This is a development-only policy;
it does not configure production caching.

After switching from the old `python3 -m http.server` command, restart the server
using `npm run serve` and hard-reload once (Chrome on macOS: Cmd+Shift+R) to discard
assets cached before this policy existed. An observed stale `main.js` called
`render()` before `cube.ready`, leaving the canvas transparent even after
preparation finished. Current startup awaits readiness.

For refresh failures, inspect same-origin failed requests and their initiators.
The homepage does not load Sentry, Kudos, Facebook Pixel, Google Analytics, or
DoubleClick scripts. Errors from those scripts can come from browser extensions;
compare with an extension-free browser profile before changing site CORS policy.

### Debug Mode

Press `D` to toggle debug mode, which allows you to view individual portal scenes:
- Press `1-6` to view individual scenes
- Press `0` to view all scenes (normal mode)

### Shape Interactions

Move the pointer across a procedural shape inside a portal to animate it.
Motion stays bounded. Mouse hover entry activates shapes except toruses, which
require movement. Touch users can tap the same shapes instead:

- Cubes, icosahedra, and tetrahedra receive a bounded animation impulse of **2**,
  half the former touch strength of 4. Mouse impulses and decay are unchanged.
- A cone tap drops only the touched triangle; a dodecahedron tap raises only the
  touched pentagon. Their existing restoration timers remain unchanged.
- A torus tap launches a strong ripple at the touched point, equivalent to a
  mouse speed of six normalized canvas units per second. The existing smooth
  ramp, wave spacing, overlap limits, and decay still apply.
- A Cornell tap on the open front selects a visible receiver and leaves its
  representative paths, marker, and RGB annotation visible after release.
  The receiver stays fixed through orbit momentum and subsequent touch drags;
  only another valid canvas tap picks again. Mouse input, loss of focus, or
  retirement of the selected scene clears the selection.
- Knot taps toggle the all-ball reveal on or off, without an inactivity timeout.

Alternatives use the event's `pointerType`, not device detection, so touch and
mouse work independently on hybrid devices. Taps activate on release, only
within the canvas and within five CSS pixels of the press. Crossing that
threshold, adding a second finger, or cancelling the gesture prevents tap
activation; dragging remains an orbit gesture. Touch never leaves persistent
shape hover or knot proximity behind; only Cornell's readable selection persists.

- **Cubes:** the original breathing bounce.
- **Cones:** only the triangle touched by the pointer detaches; there is no automatic
  sweep to neighboring faces. Each piece falls for **1.2 seconds**, remaining opaque
  for the first **one second** and fading during the final **200 ms**, just above
  the room floor. Downward travel is quadratic in elapsed time. Side panels spin
  outward during the fall; base triangles drop straight down.
  The stationary wireframe uses the mesh color at full opacity and is inset by
  **2%** on all axes. Intact faces hide the lines; missing faces reveal them.
  Each touched face independently waits at least **300 ms** after falling, plus
  a random **0–2.8 seconds**, then fades back in over **200 ms**. Groups therefore
  refill in randomized order, not the order they were touched. Untouched faces
  remain intact throughout.
  Picking is two-sided and skips dropped faces, allowing contact with back faces
  through openings. Drops require pointer events: exposing another face under a
  stationary mouse does not knock it out automatically. An active face cannot
  restart until it has refilled; moving onto it again can then drop it again.
  There is no whole-cone rotation, jiggle, translation, or scaling.
- **Dodecahedra:** touching a pentagonal face raises only its center into a spike
  over **100 ms**. It holds at full extension for **three seconds**, then smoothly
  retracts to flat over **two seconds**. Perimeter vertices stay fixed; spike height
  is 1.5 times the shape's radius. Faces animate independently, with no linked
  spike on the opposite side. The original surface remains the hover volume, and
  a stationary pointer does not restart the cycle. Leaving and re-entering a face
  restarts its spike from its current height. There is no whole-shape jiggle or rotation.
- **Icosahedra:** a multi-axis tumble.
- **Tetrahedra:** a stronger rocking motion with squash-and-stretch.
- **Toruses:** a fixed 45° upward tilt and 45° rightward turn keep the ring from
  being aligned with a cube face. Mouse movement indents the ring at the pointer's local hit angle,
  launching a pair of inward/outward ripples in opposite directions (nominally one
  circuit every 2.5 seconds). Each poke randomly makes one direction 5–15% faster
  and the other equally slower, with a 40–60% share of the impulse in either
  direction. Total impulse strength is preserved. These choices stay fixed for the
  wave's lifetime: meeting points drift between laps without frame-to-frame jitter.
  Hover entry alone does not trigger a wave. Impulse strength follows mouse speed,
  measured as normalized canvas distance per second: slow
  strokes make gentle ripples, fast flicks make stronger ones, with a bounded
  maximum and no minimum-strength kick. Event frequency does not affect strength.
  New pokes are spaced at least 200 ms apart; faster movement during that interval
  can smoothly strengthen the latest wave without restarting it.
  Eight reusable wave slots overlap independently; a ninth poke replaces the oldest.
  Strength follows a critically damped ramp over roughly 200 ms, starting with
  zero displacement and velocity instead of snapping to a new pose. Materials are
  prepared before the first render, so first contact does not switch shading.
  Waves decay with a two-second half-life and settle completely after eight seconds.
  Smooth shading and shader-adjusted normals give a soft surface while the object's
  rotation and scale stay fixed. Combined displacement saturates
  below 95% of the smaller of the tube radius and inner-hole radius, preventing
  inversion when waves overlap. Picking follows the deformed surface; an idle
  pointer never generates new pokes, but existing waves continue to decay.

Cubes, icosahedra, and tetrahedra return to their original transforms as motion decays.
Cones and dodecahedra restore each touched face independently.
Room walls are excluded, and newly generated procedural scenes use the same interactions.
The Cornell-box model stays rigid; its light-path interaction is described below.

Motion profiles and decay live in `js/interactions/JiggleHoverBehavior.js`.
`js/interactions/ConeFaceWave.js` owns the cone's independent triangle vertices,
per-face opacity shader, and timed restoration. Faces stay in one surface mesh;
one line overlay supplies the stationary, mesh-colored wireframe.
`js/interactions/DodecahedronSpikes.js` owns the pentagonal triangle fans and
timed extrusion, using elapsed wall time for the 5.1-second cycle.
`js/interactions/TorusRipple.js` owns the fixed wave pool, vertex shader, and
deformed picking surface. `js/interactions/PortalHoverManager.js` dispatches pointer
entry and movement with object-local hit coordinates.

`js/main.js` is the page's only startup module. It owns page layout and events;
`MainPortalCube` owns camera framing and rendering. Scene modules explicitly
import `three` rather than relying on a page-created global. For console
inspection, `window.cube_scene` exposes the running controller.

The canvas footprint is **20% larger on desktop** than the panel-layout baseline:
the central grid column is `min(62.4%, 33.6em)`. Touch layouts use **92%**,
making the mobile canvas about **9.5% wider** than the previous 84% column.
Phone and desktop camera framing remain unchanged. Touch tablets (coarse pointer,
no hover, and a screen short side of at least 600 CSS pixels) use a fixed
orthographic view sized to the 10-unit cube's bounding sphere, with 2% clearance
across the canvas's shorter dimension. The normal portrait view has roughly
**14% page padding per side**; the silhouette naturally widens and narrows as
it turns. This small increase from the former 12% fitted padding preserves full-orbit
clearance without zooming. Never refit projected bounds during rotation: camera
projection, zoom, orbit distance and cube scale remain fixed through the intro
and user orbiting. Detection does not depend on the user agent: iPad's Mac-style
user agent must not impose the desktop pixel-size cap.
Only camera framing changes—canvas, title, links and footer retain their layout.
The angled footer remains bottom-anchored on tall viewports. Its short-screen
minimum top offset is the title block's bottom minus **32 CSS pixels**; the
diagonal's transparent upper area keeps the color below the links.

The opening cube turn runs for **1.5 seconds**, using cubic ease-out over a fixed
**5-radian** arc. Its clock uses the first published animation-frame timestamp,
so module loading and initial shader setup do not consume the animation. Without user input, the
final camera angle is clamped to **0.62 radians**, and scene swapping starts after
the intro. Starting a user orbit cancels the intro and enables swapping and reveal
counting immediately. The `?scene=cornell_box` preview skips the opening turn.

### Mobile gesture recovery and scene lifetime

`OrbitGestureRecovery` tracks gestures independently of OrbitControls. Unexpected
pointer-capture loss, a release outside the canvas, or an interrupted gesture on
window blur/page hide cancels the pending tap and replaces the controls instance,
preserving the camera position and orbit target. Remaining events from the
cancelled gesture are ignored. Normal pointer release and multi-touch completion
do not rebuild controls; the render loop always updates the current instance.
This prevents stale touch IDs from disabling rotation while animation continues.

Scene replacement calls `dispose()` on retired content. Procedural scenes release
their generated geometry/materials, including interaction overlays and picking
proxies; caller-supplied box objects remain borrowed. Each Cornell scene releases
its own overlays and its lease on the shared package. The package remains alive
while any preload pool or installed scene owns it, including visible old-stage
faces. The final release disposes model geometries, materials, textures, decoded
image bitmaps and environment, and drops the hydrated receiver/path data.
A retired Cornell scene cannot attach its model after an asynchronous load.
Knot geometries are cached by `(p, q)` and the environment map stays shared.
The normal playbook samples from the 49 `(p, q)` pairs with both values in `1–7`,
keeping cached GPU geometry bounded during repeated rotations and scene changes.

### Portal scene progression

`CubePlaybook` opens with colored boxes and procedural shapes. Completing this
opening stage advances **directly to Cornell**, not to a second colorful stage.
It then loops through **Cornell boxes → metallic knots → colorful geometry**.
Every stage, including the opening stage, uses the same completion rule:

**Reveal 6 fresh side scenes within any rolling 1.5-second window.**

This targets a short, fast spin rather than moderate face-to-face browsing.
The nominal reveal rate is 4 per second. Reveals are not quarter-turns:
multiple faces can become visible together,
and scene preparation can limit fresh replacements. Tune `SceneAct.reveal_count`
and `SceneAct.reveal_window` together; this is a reveal-rate proxy, not a direct
angular-velocity threshold.

A reveal counts only when a loaded scene is actually visible, once per assignment
to a cube face. Generating a hidden scene does not count; neither does keeping a
scene visible across frames or viewing that same assignment again. A fresh
replacement on the same physical face can count again. The automatic intro does
not count. Starting a user orbit cancels the intro immediately and enables reveal
counting; it never forces a drag to wait for the intro to finish.

Reveals older than 1.5 seconds expire. There is no time-only deadline or
generated-side cap: slow rotation or waiting alone cannot advance the stage.
After each stage change, a separate **five-second cooldown** blocks another
change. Reveals still count and expire during the cooldown. Completion is checked
against the current rolling window every frame, not latched: six fresh reveals
must still be within the last 1.5 seconds when the cooldown allows a transition.
A fast burst early in the cooldown cannot cause a delayed transition after it
expires while the user slows down or stops. A qualifying trigger advances on the
next frame even if background preparation is still running.
The opening stage has no cooldown. The rolling reveal window measures rotation
speed; the cooldown limits how frequently stages can change.

Visible faces are never replaced. On stage completion, only hidden faces receive
fully prepared scenes from the next stage. Remaining faces refresh after turning
away, so new scenes are revealed face by face as you orbit rather than popping
into view together. Hidden-face transitions and stage completion are checked
every animation frame so rapid rotations are not lost between polling intervals.
If the cube stays still, its visible faces remain unchanged.

Every scene must finish preparation before installation, including initial scenes
and URL-pinned previews. `MainPortalCube.ready` gates startup: the canvas stays
transparent until scene preparation and an outer-cube warm render finish.
Normal startup also fills all six opening spares and all six first-Cornell
scenes before publication. Cornell model/data requests start alongside opening
scene preparation, not after the first visible frame. This deliberately extends
the initial transparent interval to keep model parsing, first shader compilation
and GPU uploads out of the intro and immediate first-stage transition.
The intro clock starts with the first published frame, not during preparation.

A single background worker alternates between a replenished pool of up to **six
current-stage spares** and the next stage's first **six scenes**, with at most one
scene in flight. Construction never runs in the scene-swap callback. If a spare
is missing, the installed face remains and its replacement stays pending.
Initial-stage spares preserve each face's configured box or procedural scene.
URL-pinned previews prepare and replenish their own family without preparing
other families; the shared Cornell preview needs no spare pool.

Preparation awaits all model, saved-path and texture loading, initializes
procedural geometry and interaction materials **before** `compileAsync`, and
warms the actual portal render target. Cornell's normally hidden line/marker
variants are temporarily enabled for preparation and restored before publication.
Separate frame opportunities precede setup, compilation and the warm draw; an
asynchronously polled WebGL fence confirms submitted GPU work has completed.
This does not move JavaScript construction or driver calls off the main thread,
but prevents deferring known setup work until a scene's first visible frame.
Cornell assets stay shared only while a pool or live scene retains them; both knot
environment choices download before any knot scenes are constructed.

Only the **immediately upcoming Cornell package** preloads during the opening
geometry or later colorful-geometry stage. The other four Cornell packages are
not fetched. Knots prepare colorful geometry, not the subsequent Cornell visit.
After Cornell, its package is released once its last installed face retires;
later visits load it again. A still-visible old face can temporarily retain its
previous package alongside an upcoming one; it must never be disposed early.

Concurrent Cornell scenes of the same variant share one in-flight model request,
one sampled-data request and, for candidates, one environment request. Pools and
scenes own explicit leases. Cancellation releases pool ownership; partial failures
and late completions dispose unclaimed resources without evicting a newer retry.
All selected assets
must finish before scene readiness. A model connection failure (`TypeError`), HTTP 408/429, or HTTP 5xx
gets one retry; a permanent HTTP error such as 404 does not. A final rejection
clears the shared promise rather than poisoning later loads. `CornellBoxScene.ready`
rejects with the original error, so the preloader reports the actual cause instead
of converting it into a generic "Could not load cornell_box" message. The pinned
Cornell preview handles that rejection explicitly. Preserve the synchronous ready
state when constructing scenes from an already-loaded model.

If a gesture outruns preparation, a still-qualifying trigger advances as soon as
the cooldown allows. Existing
faces stay installed until a prepared scene is available, then refresh while
hidden; no unloaded replacement is installed. Preloading never counts as a reveal.
Unused current-stage spares are disposed on stage changes; cancelled in-flight
work cannot publish a stale scene. Failed background preparation preserves old
faces and exposes the original error through `data-scene-error` and the
`cube-scene-error` event on the canvas container. Startup failure shows a readable
reload message rather than publishing incomplete content.

Reveal history and assignment tracking reset on every stage, so leftover scenes
from an earlier stage or cycle do not count. `getActInfo()` reports generated
sides, `recentReveals` in the rolling window, reveal progress, and the
`reveal_count: 6` and `reveal_window: 1500` requirement. `scenesPrepared` and
`preparationError` describe the current spare pool; `nextAct` exposes the upcoming
type, loading/ready/error status, and number of prepared scenes.

### URL scene selection

Without a `scene` query parameter, the normal playbook runs. These overrides
keep the selected scene family active instead of advancing through the playbook:

| Query | Scene |
| --- | --- |
| `?scene=cornell_box` | One shared Cornell room across all six faces, facing its open front |
| `?scene=colorful_geo` | Random colorful geometry on every face |
| `?scene=colorful_geo.cone` | Only colorful cones |
| `?scene=knots` | Only metallic knots, with varying windings |
| `?scene=knots&p=3&q=5` | Only knots with the specified winding |

Specific colorful shapes are `box`, `cone`, `dodecahedron`, `icosahedron`,
`tetrahedron`, and `torus`. Colorful and knot previews still replace hidden faces
as you orbit; the Cornell preview keeps its shared room. Unknown scene or shape
selectors fall back to the normal playbook. Explicit `p` and `q` are positive
safe integers; missing or invalid values default to `2` and `3`, respectively.


### Metallic torus knot

The post-Cornell act contains only `js/scenes/TorusKnotScene.js`. The first knot
generated in each knot act uses the original **p = 2, q = 3** trefoil. Subsequent
knots independently sample integers **p and q from 1 through 7**, both biased
toward `1`: `p = 1 + floor(7 * U²)` and `q = 1 + floor(7 * V²)`, where `U` and
`V` are independent uniform samples in `[0, 1)`. Each winding has about a **38%**
chance of being `1`. Squaring favors lower values; taking a cube root would
instead favor higher values. Repeated and non-coprime pairs are allowed so
sampling does not distort these distributions. Values of `1` can produce
unknotted loops.
Explicit URL winding parameters pin the preview instead of randomizing it.
Opening faces and colorful-geometry acts never contain knots.
Each knot scene randomly selects one of two locally bundled, **people-free**
panoramas, with equal probability (50% each):

- **Studio:** [Studio Small 09](https://polyhaven.com/a/studio_small_09), Poly Haven,
  [CC0](https://polyhaven.com/license).
- **Space:** [Deep Star Maps 2020](https://svs.gsfc.nasa.gov/4851/), NASA's Scientific
  Visualization Studio / Ernie Wright, [public domain](https://svs.gsfc.nasa.gov/help/).
  `deep-space.jpg` uses the 4K galactic-coordinate EXR: linear-light downsampling,
  +3 EV exposure, Reinhard tone mapping, then sRGB encoding. The Milky Way crosses
  the horizon; the background blur runs in linear light to retain star brightness.

Deep ocean is excluded from selection and preloading; its existing JPEG URLs
remain available. Retained asset attribution: [Ocean HDRI/skybox](https://opengameart.org/content/ocean-hdriskybox),
credited as sirsnowy7 (genderfreak/ursacascadia), listed as CC0. Its underlying
[photo by Ali Abdul Rahman](https://unsplash.com/photos/Xva-TYqwHhA) uses the
[Unsplash license](https://unsplash.com/license). `deep-ocean.jpg` grades the full
underwater panorama to deep blue with a navy lower hemisphere and pale cyan
upper caustics.

Venice Sunset is excluded from selection and preloading because it contains people.
Its existing JPEG URLs remain available, but the cube never loads them. Keep future
environment choices free of people throughout the complete panorama, not just its
initial view.

All active JPEGs are **2048×1024** in `images/environments/`. Separate
`-background.jpg` copies have a **3-pixel Gaussian blur**, wrapping horizontally
at the panorama seam.
A camera-centered sphere with radius **4× scene size** displays a wide panorama
under the orthographic camera. It follows **80% of each camera rotation**, leaving only 20% of the
background sweep during orbiting, continuously across full revolutions.
Reflections remain world-oriented and use the **unblurred** source panorama.
Textures are cached across scenes.

Each knot independently picks a silver, gold, brass, copper, or iron albedo;
all five use the same metallic settings. The knot is scaled 20% larger and
rotates slowly on all three axes using the hardcoded signed direction
**(X: 0.37, Y: −0.61, Z: 0.70)**, normalized to a rate-vector magnitude of one
revolution per minute. Every knot uses the same page clock and initial rotation
**(0.2, 0.35, 0.1) radians**, so even newly created scenes rotate in lockstep.

The knot starts as solid metal with no cutouts. Local cutouts open only at pixels
within **half a cube side length** of the mouse pointer in screen space, including
when the pointer is outside the cube or canvas. The fragment shader clips each opening
to this circle; it does not switch a whole ball on when its center crosses the
boundary. A ball crossing the circle is progressively uncovered pixel by pixel,
while the shell outside the circle remains intact. The radius uses the
camera-facing projected side length, not a foreshortened face edge; horizontal
and vertical distances use the same CSS-pixel scale. Proximity applies across
portal faces and updates every frame, including under a stationary pointer.
Pointer coordinates remain unclamped across the page, so entering or leaving the
cube does not toggle the openings; the circle progressively uncovers or covers
each pixel as it approaches or retreats. Leaving the document or losing window
focus clears proximity. Touch gestures do not leave a persistent hover position.

Each revealed ball opens only the **camera-facing wall of its own tube**, within
a local sphere of **1.35× the tube radius** (animated for click reveals).
The shell is double-sided: its inner back wall remains visible behind the ball,
rather than cutting a hole through both sides of the tube.
Only outward-facing fragments on the camera side of the ball can be discarded.
The mask also checks distance along the tube's UV parameter, within a quarter
turn of the faster winding, so nearby unrelated branches are not opened.
Parameter distance wraps at the seam and at repeated non-coprime traversals.
Other branches in front still occlude the ball; the mask never extends down the
camera ray. Balls remain ordinary depth-tested 3D spheres.
There is no dither, glow, or transparency blend in the local cutout. This changes
fragment visibility, not mesh geometry. Hover clips the full local openings to
the screen-space circle; the animated click radius applies outside it as well.

Clicking or tapping a knot toggles **all its balls** open over **0.8 seconds**.
They stay open indefinitely until another click or tap toggles them closed over
**1.4 seconds**, except for opening pixels still within mouse-hover range.
Toggling during either animation reverses smoothly from the current opening size.
The remaining shell stays fully opaque metal: color, metalness, roughness, and
reflections do not change during the reveal. There is no glass or transmission.
Leaving the cube does not cancel the toggle; replacing that scene resets it.

Inside each tube, **`Math.abs(p - q) + 2`** smooth metallic balls continuously
follow the exact `TorusKnotGeometry` centerline. The original **four-second**
parameter cycle and randomized starting phase are retained. Balls have evenly
spaced parameter offsets over one traversal; for non-coprime `p` and `q`, the
offsets account for the repeated curve so balls do not stack at equivalent
positions. Each inherits the knot's rotation and scale and is smaller than the
tube, so the moving cutouts reveal them through the otherwise metallic shell.
Each ball independently picks a silver, gold, brass, copper, or iron albedo
from the same palette as the shell and reflects the same environment.
Clicks do not reset their motion. Geometry and environment textures are shared;
scene replacement disposes the knot, every ball, and backdrop materials.
Dragging more than five CSS pixels remains an orbit gesture.

### Cornell candidate experiment

[`cornell-boxes.html`](cornell-boxes.html) is the minimal **Cornell Box Test** viewer:
the original room plus four Stanford-inspired reconstructions, selected by
**Box 1** through **Box 5**. **Blender front**, **Blender side**, and **Interactive**
switch between offline renders and the live portal. The interactive iframe uses
`?scene=cornell_box&variant=...&view=cube`: only the centered cube and its light-path
interaction appear on the shared paper texture, with no homepage title, links,
footer or debug UI. Normal homepage and scene-preview URLs retain their layout.
The viewer has no descriptive copy, captions, evaluation notes or package details.
Only the active interactive iframe loads; switching to either Blender image
unloads it. Box tabs preserve hash deep links and arrow/Home/End keyboard
navigation. Image-only browsing does not fetch transport datasets.
The original interior model and radiance estimates are unchanged; its representative-path
selection uses the same brightness-dependent count as the candidates. References are Henrik Wann Jensen's
[Cornell images](https://graphics.stanford.edu/~henrik/images/cbox.html), not
downloadable source geometry; reconstructed dimensions/materials are estimates.

`js/scenes/CornellVariants.js` registers five complete packages:

|Variant|Contents|
|---|---|
|`cornell-box`|Original red/green room and two blocks|
|`cornell-box-2`|Image 3: floating glass sphere and tall box|
|`cornell-box-3`|Image 2: red/blue room, yellow cube and tall neutral box|
|`cornell-box-4`|Image 1: glossy floor, neutral cube and blue sphere|
|`cornell-box-5`|Image 4: rear mirror sphere and forward glass sphere|

A Cornell pool chooses **one variant once**, before its assets preload. Every
face and spare in that stage visit uses the same model/data/environment package.
No per-face randomization or loading of all candidates is allowed. After knots
and colorful geometry, successive Cornell visits loop through **1 → 2 → 3 → 4 → 5**,
starting with box 1 on each page load. URL-pinned previews do not advance this cycle.
`getActInfo().variant` and `nextAct.variant` expose the reserved choices. Reveal thresholds, cooldowns and hidden-face
replacement rules are unchanged. Independent face instances borrow shared cached
assets but retain their own interaction overlays.

`?scene=cornell_box` still previews the original. Append
`&variant=cornell-box-2` (through `-5`) for a candidate; an unknown explicit
variant rejects rather than silently showing a different scene. The inspector
supports `scripts/generate-cornell-light-paths.html?variant=cornell-box-2`.
Model, dataset and environment loading finish before scene readiness; caches and
in-flight requests are keyed by variant, with failed packages cleared for retry.

Rebuild each candidate from its checked-in specification:

```sh
"/Applications/Blender.app/Contents/MacOS/Blender" --background --threads 4 \
  --python scripts/build-cornell-candidate.py -- \
  --spec scripts/cornell-candidates/cornell-box-2.json --samples 1024
"/Applications/Blender.app/Contents/MacOS/Blender" --background --threads 4 \
  --python scripts/trace-cornell-candidate.py -- \
  --source blender/cornell/candidates/cornell-box-2.blend \
  --output js/data/cornell-box-2-paths.json --samples 512 --receivers 500 --max-bounces 8
```

Repeat with IDs 3–5. Sources default to `blender/cornell/candidates/`:
`ID.blend` retains editable physical materials and a packed HDR comparison atlas;
`ID-thickness-preview.blend` contains the exported inspection materials and shell.
All ten checked-in Blender files have packed image dependencies and no linked
libraries, so they can be opened after cloning without a Downloads directory.
Generated front/angled PNGs, EXR atlases and Blender backup files are ignored.
The builder publishes GLBs, room environments and report JPEGs under
`images/cornell/`; sampled datasets live under `js/data/`. `--export-only` reuses
the physical source/atlas for environment and GLB regeneration. Source changes
require a full build and retrace, not export-only.

The builder defaults to **1,024 Cycles samples** for the diffuse bake, physical
front/inspection renders and HDR reflection probe (formerly 128, or 256 for
the floating-glass candidate, now box 2). Adaptive sampling is disabled so this is an actual sample count,
not merely a maximum; reference-render denoising remains enabled. This does not
change atlas dimensions, materials or transport-estimator sample counts.
`metadata.sourceCyclesSamples` reports the source's bake setting separately
from the saved path samples.

Physical candidates start with **all 164 shell/frame triangles from box 1's GLB**,
translated without changing the cubic shape, wall planes or visible diagonal
miters. The saved Blender frame is exported directly, without a fitting pass.
Colors adapt to each candidate. The shells remain cubic (11 units per axis),
with 0.5-unit nominal wall thickness, 89.5%-opaque outside walls/bottom and
65%-opaque top. Interior objects meet the reused sloping floor. Both the original
and candidate exporters validate the authored frame without modifying it. The physical source records the template hash.
The exported white ceiling light is double-sided, matching the baseline: it
remains white from inside and shows through the translucent roof from above.
This export-only setting changes neither the physical bake nor sampled transport.
Blender camera rays see through exterior wall backfaces for inspection, but
transport uses opaque inward-facing walls. Export records an identity
`traceSourceToModelScale`; browser placement remains uniform. Importing box 1
also imports its scene extras, so `room_template` explicitly restores identity
after import. Reusing the original trace-only affine correction displaced
candidate receivers beneath the sphere surface and made picking reject them.

The fixed-orbit orthographic camera uses **near 1, far 50**, not far 1000.
Actual portal targets use 24-bit depth: the shorter range improves linear depth
steps from about `0.0000595` to `0.00000292` world units. This precision improvement
alone did **not** resolve the zero-clearance front-return overlaps. The 50-unit
range covers the fixed orbit and the knot's 20-unit camera-centered panorama
sphere; revisit it if scene size or camera distance becomes configurable.

The Blender source files own the structural geometry. Each frame is a newly
constructed, closed twelve-beam mesh with **64 vertices and 144 triangles**.
Beam boundaries come from intersections of the inner/outer wall planes, including
the sloping floor; adjacent beams share vertices and diagonal material miters.
The **0.002-source-unit** panel clearance is part of those boundaries, not an
export-time displacement. There are no recessed-center fans or connecting skirts.

The repaired meshes are saved under `blender/cornell/` in both original visualization
sources (`cornell-thickness-translucent.blend` and `cornell-thickness-corner-fit.blend`)
and under its `candidates/` directory in each physical `.blend` and
`-thickness-preview.blend`.
The original four flat rim faces are removed from the translucent source when
the closed frame replaces them. Non-frame geometry, UVs, materials, bakes and
transport data are otherwise preserved. All five GLBs contain Blender's native
frame export; their other mesh and embedded-image payloads are unchanged.

The procedural frame reconstruction and corrective fitting pass have been
removed from the exporters. `scripts/cornell_frame_geometry.py` now only validates:
closed orientation, positive volume, finite-wall clearance, self-intersections,
coplanar overlaps and shell crossings. Invalid sources reject export instead of
being silently repaired. Geometry edits belong in the Blender source.

Check the actual exported assets, not only pre-export coordinates:

```sh
"/Applications/Blender.app/Contents/MacOS/Blender" --background \
  --python-exit-code 1 --python scripts/cornell_frame_geometry.py
```

Optional GLB paths after `--` restrict the check. All five source-authored exports
pass. Also orbit above, below and across the open front in both the real portal
and the isolated debug scene.

Diffuse illumination is baked into a float linear EXR before applying AgX to
the exported atlas, matching the physical preview's display transform without
clipping the transport comparison data. The browser retains `NoToneMapping`.
`pack_linear_atlas` copies the sampled buffer into an explicitly linear float
image, writes a 32-bit EXR with `save_render`, then reloads and packs that file.
It asserts exact pixel preservation. Directly packing a generated bake produced
an sRGB-tagged float image, while `image.save()` wrote different EXR channel
values; merely relabeling that packed image changed radiance. Preserve values,
not just the colorspace label.

The translucent **left, right and back exteriors carry their matching interior
baked lighting**, including object shadows. `exterior_wall_lighting` projects
through wall thickness in world-space wall coordinates. It extends the nearest
interior-edge lighting over the outer overhang instead of stretching the inner
image to the larger outer bounds, which would displace shadows.
Three 512-pixel tiles with four-pixel gutters share one 1024×1024 display atlas
and one unlit material at **89.5% opacity**. Save this already AgX-transformed
image directly, without applying another display transform. The glTF unlit
texture hookup includes image alpha multiplied by material opacity; omitting the
alpha texture hookup makes Blender's exporter silently omit the color texture.
The bottom stays neutral and the roof stays 65% opaque with its double-sided
light. This is the baseline-style inspection effect, not recomputed transport
through physically translucent walls.

The frame and flat exterior roof/bottom use emission-only source materials. Their
exported color factors also pass through the source's AgX view/look/
exposure, via a temporary 16-bit display PNG read back as scene-linear values.
Otherwise the atlas is display-transformed but adjacent supports bypass AgX,
making them too bright and saturated in the browser. The conversion changes
neither geometry, alpha, physical-source lighting nor sampled transport.
The frame remains an intentionally flat inspection surface, not newly lit geometry.
Export converts emission-only carriers (frame, exteriors, baked diffuse surfaces
and ceiling emitter) to explicit **`KHR_materials_unlit`**, using color/texture
directly into Surface and a transparent mix where needed. Emission shaders alone
exported as black-base PBR carriers; their grazing response and exterior Fresnel
added unwanted HDR lighting as the camera moved. Corrected carriers are invariant
to environment intensity. Preserve alpha modes and maps; glossy floor, mirror and
glass retain their physical shaders. This conversion happens after the physical
source and bake are saved, so it does not change offline transport.
Live PBR reflections retain raw HDR radiance; this mixed display-baked/PBR renderer
is still an approximation of the fully AgX-transformed physical render.

Mirror/glass/blue-sphere materials stay view-dependent; glass exports transmission
and volume thickness. A room-centered **linear HDR EXR** environment excludes
interior objects to avoid self-reflections. The panorama camera faces Blender +X,
aligning Three.js's equirectangular axes: red/left at −X, right wall at +X,
back wall at −Z and black opening at +Z. Preserve emitter radiance above one
before dielectric Fresnel; the former display-range JPEG clipped away strong
glass highlights. It does **not** reproduce parallax-correct or mutual-object
reflections. Baked caustics do not update with view; real-time transmission is not
the offline Cycles solution. The reference glossy floor uses Ward anisotropy;
candidate 4 uses isotropic GGX.

`trace-cornell-candidate.py` creates **500 area-weighted diffuse receivers plus
15 targeted receivers** on each candidate's actual tagged mesh; it never reuses
the original room's points. Base points use **512 independent samples** each;
targeted points use **2,048**, totaling **286,720 transport samples** per candidate.
Targets use actual packed float-bake values: bright peaks and local lighting
boundaries, plus a regional floor maximum under glass and nearby core/surround
points. Boxes 4 and 5 include ten and eight caustic-region targets, respectively.
These are measured lightmap features, not randomly placed points with new labels.

Boxes 2 and 5 also include five visible points on the glossy or mirror sphere.
Their first scattering direction comes from the saved **Front reference camera**,
recorded in `referenceView`; later events use normal transport continuation.
The panel labels these “Reference-view reflection.” Orbiting does not recompute
their radiance or paths. Tracing uses evaluated triangle geometric normals,
whereas rendering smooths the sphere normals, so reflection directions can
differ slightly. Glass itself is not a receiver surface. Missing sphere bake
swatches remain unavailable, not copies of the estimate.

Version-2 transport uses diffuse next-event estimation, ideal mirror reflection,
Fresnel dielectric reflection/refraction and total internal reflection. Emitter
hits after specular events contribute without double-counting diffuse NEE.
Glossy transport is explicitly approximated by 96% Lambertian plus 4% ideal
mirror, not the physical rough GGX render. Eight intermediate bounces truncate
transport; caustics can have high variance even with extra targeted samples.
These are independent sampled paths, **not Cycles internals**.
Packed linear bake samples provide the comparison swatch through the same
Reinhard/sRGB mapping used for estimates; physical report images use AgX instead.
Absent bake samples display “unavailable,” never a copied estimate.

### Cornell light paths

Hover the **open front (+Z) portal only** to select the nearest **visible receiver**
in screen space. Candidates must project inside the viewport and portal, face the
camera, and have no nearer room or block triangle blocking them. Looking through
the translucent exterior does not enable side/back picking. The endpoint marker
and one to four colored representative paths share this selection. Visible path
sections are solid; occluded sections are dashed with complementary depth tests.
Both passes remain clipped to the portal. Leaving clears the overlay; touch
selection follows the persistent-tap behavior described above.

Selecting a receiver displays its complete representative paths, marker and
annotation immediately. There is no tracing animation or click/tap replay.
Solid and occluded dashed passes share reusable geometry, preserving depth
clipping and dash spacing. Lines and the endpoint marker render in the transparent
queue **after transmission**, with line depth writes disabled. Glass writes its
surface depth first, so paths behind or inside it receive the dashed pass.
Opaque-queue lines rendered before the glass were overwritten even with a high
`renderOrder`; ordering must cross the transmission pass, not just opaque meshes.

One compact black panel sits **right of the cube** in `#cube-stage` on desktop.
The panel is vertically centered beside the canvas, shifted 12 CSS pixels toward
it, and 16 CSS pixels wider than its grid column. Its intrinsic content width is
a minimum so unwrapped values cannot run beyond the panel background.
Its 32×32 screen-pixel baked-color swatch sits beside the **Point ID**, with the
original RGB in smaller gray text beneath the ID; there is no “Final color” heading.
Each statistic stays on one line, with a bold white label and smaller gray value.
Samples and Rays share one line, followed by Estimate, Direct, and Indirect RGB
rows. Standard error remains in the dataset/inspector but is not shown in the panel.
Each selected sample appears as **#ID** beside a regular-weight gray **(N bounces)**
caption, followed by its RGB contribution. The ID gets a fixed six-character column
so digit-count changes cannot shift the bounce caption. A narrow, 5-screen-pixel
color strip spans each sample's text height.
There are no bottom explanatory notes or horizontal dividers.
The full data inspector provides sample-count weighting and surface routes.
The baked swatch is comparison data, not the traced estimate.

On touch devices, the complete panel is horizontally centered and shrinks to its
content. Each of its two columns uses its own content width, rather than stretching
to equal halves. Its maximum width leaves **1rem of clearance at the left and
right**, with the same top inset, scaled to remain 16 screen pixels on the site's
wide mobile layout. It is fixed above the canvas and may overlap it; there
is no headroom height cap or internal scrolling that hides sample information.
Two columns keep it wide rather than tall: the point ID, baked swatch/RGB, sample
and ray counts, and estimate/direct/indirect values are on the left; all selected
sample IDs, bounce captions and RGB contributions are on the right.
Samples and Rays use separate rows on touch layouts. Long RGB values and captions
wrap within their columns rather than overflowing or being truncated.
Viewport-scaled text retains the existing compact phone font size.
The two semantic groups flatten into the existing single-column panel on desktop.
Creating, changing and hiding the fixed touch panel cannot move the canvas,
title or footer. Desktop retains its right-side column. Page centering ignores
desktop panel overflow; a resize observer updates layout and footer clearance.
Touch selection stays pinned to the receiver while the camera moves, not to the
last screen coordinate.

`js/data/cornell-light-paths.json` is a **version-2 dataset with 500 preserved
receivers**, not 500 individual paths. The current dataset uses **1,024 independent
samples per receiver**, a **five-intermediate-bounce cap** (excluding the receiver),
**512,000 samples**, **3,392,835 traced rays**, and **1,207 representative trajectories**
(including three actual zero-energy continuations).
Loading or hovering never generates transport samples. Regenerate offline from
the repository root with the original downloaded source, not the thick-wall
visualization preview:

```sh
"/Applications/Blender.app/Contents/MacOS/Blender" --background \
  --python scripts/trace-cornell-light-paths.py -- \
  --source "/Users/bryceevans/Downloads/cornell-box.blend" \
  --samples 1024 --max-bounces 5 --seed 7319
```

Adjust executable/source paths for another machine. `--input` and `--output`
default to the saved JSON; both legacy input and version-2 reruns preserve the
500 receiver positions and baked RGB strings. `--radiance R G B` sets linear
emitter radiance (default 8, 8, 8); at least 512 samples per receiver are required.
The source, Blender version and seed/arguments determine reproducibility.
`/scripts/generate-cornell-light-paths.html` remains the existing **data inspector
URL**, with regeneration instructions, per-point values, routes and full metadata;
it is no longer a browser baker.

The generator uses Blender's mesh **BVH**, reconstructed **Lambertian reflectances**,
cosine-weighted diffuse continuation and uniform-area **next-event estimation**
at each vertex. It does **not** extract Cycles internal samples or recover original
physical materials: the downloaded scene supplies baked emission textures.
Reflectances and source radiance are explicit reconstruction assumptions. Opaque
walls govern transport, with a black environment, no Russian roulette, and zero
extra emission on continuation hits of the emitter to avoid double counting NEE.
Escape and opaque backface hits terminate the sample. The finite bounce cap and
numerical origin offsets introduce bias.

Each receiver stores total/direct/indirect **linear scene-relative RGB** (not
measured watts), sample/ray and termination counts, and per-channel standard
error. Welford accumulation treats each independent sample's complete sum,
including zeros, as one observation; `sqrt(M2 / (N * (N - 1)))` does not measure
finite-bounce bias. Display RGB uses the same per-channel Reinhard `x/(1+x)`,
then sRGB transfer and 8-bit rounding everywhere, with no per-point normalization.
Original `bakedRgb` strings are preserved only for comparison, never used as
reflectance or traced output.

One to four distinct sampled trajectories illustrate each receiver. Both tracers
use `scripts/cornell_path_selection.py`: compute traced linear luminance
`L = 0.2126 R + 0.7152 G + 0.0722 B`, then request
`1 + min(3, floor(3 * sqrt(L / P90)))`, where `P90` is the scene's nearest-rank
90th percentile of positive luminance. Dark receivers request fewer examples;
bright receivers request more. Counts are capped by available distinct actual
connections, not padded with copied rays. Keep strong examples from different
transport categories before filling remaining slots by contribution.

A receiver with zero estimated energy shows one **actual sampled zero-energy
trajectory**, labeled “Unlit ray,” with its termination reason. It runs from
the sampled terminal point to the receiver, not from an invented emitter hit.
An escaping ray has a finite display extent along its actual sampled direction;
that endpoint is not a surface hit. Continuation emitter hits excluded by the
next-event estimator remain explicitly zero-energy, not extra light contributions.

These are selection-biased examples, **not** the full estimator or a sum that
reconstructs it. A successful path's `linearRgb` is one connection estimate;
`weightedRgb` divides it by the receiver's actual sample count. Successful
points/routes run emitter-to-receiver; scattering albedos and continuation
cosines/PDFs run receiver-to-emitter. Changing display counts changes neither
radiance estimates nor sample/ray counts.

Model and hydrated data share cached/in-flight loading across scenes. Each scene
borrows those assets and owns four reusable wide-line slots plus its marker.
Each slot's solid/dashed passes share one geometry; buffers are sized from the
dataset's bounce cap and actual path lengths, then updated only on selection
changes. Disposal releases owned overlays and the package lease. Shared
model/textures/data survive until their final owner releases them; a retired scene
cannot attach an asynchronously loaded model or retain its old asset references.

The approved thick-wall visualization source is checked in at
`blender/cornell/cornell-thickness-translucent.blend`. It is distinct from the
original transport source in Downloads. Export from the repository root with:

```sh
"/Applications/Blender.app/Contents/MacOS/Blender" --background \
  --python scripts/export-cornell-model.py -- \
  --source blender/cornell/cornell-thickness-translucent.blend \
  --output webgl-portals/examples/rsc/models/cornell-box.glb \
  --texture blender/cornell/cornell-corner-fit-baked.png \
  --preview blender/cornell/cornell-thickness-corner-fit.blend
```

The exporter preserves the approved interior bake and updates the **2048×2048
shell atlas**. Exterior side walls, back, and bottom are **89.5% opaque**: a 70%
reduction of the former 35% transparency. The top remains **65% opaque**.
The bottom uses a dark neutral inspection surface, not a copy of the interior
floor image. Reusing that image on the outer floor displaced its shadows by
about **0.5022 model units** from the actual block bottoms, creating detached
silhouettes during orbiting. The original interior floor shadows remain intact.

Both blocks have real downward-facing, opaque black bottom polygons. Their
material exports explicit black `baseColorFactor` and `KHR_materials_unlit`;
black emission alone can be optimized away into a default white PBR material.
The silhouettes seen through the bottom therefore belong to the actual geometry,
not a second painted shadow. The source floor slopes slightly; measured block
bottoms penetrate it by **0.0125–0.1138 model units**, rather than floating above
it. Preserve those original vertices and traced coordinates instead of shifting
the blocks to compensate for a misplaced exterior texture.

`CornellStructuralFrame` is a connected, closed opaque solid along all twelve
cube edges, inside the existing wall volume. Its return faces keep the supports
visible through the panels while orbiting; four flat front rim quads alone cannot.
The frame has uniform clearance from both opaque interior walls and translucent
exterior panels. Bottom returns follow the original sloped, skewed floor rather
than its axis-aligned bounding box. The source mesh defines the front fascia
and adjoining returns with shared vertices and clearance through their endpoints.
They must not taper back to exact wall contact. The shell and floor are never moved to cover
a frame defect. Side walls are warped quads: both triangle planes constrain
nearby frame vertices. A merely closed mesh is insufficient—self-intersections
and wall crossings must also be rejected.
Color boundaries use world-fixed diagonal, three-way beam miters on front/back,
top/bottom, and return faces—not just the front rim. These are mesh triangles
with separate material assignments, not view-dependent masks or flat overlays.
The main front stays open, and the white ceiling-light underside remains visible.
The exporter saves front and `-underside.png` previews alongside the corrected
Blender source. Exterior translucency and framing are visualization choices,
not changes to the sampled opaque-wall transport model.
Wall thickness is nominally **5% of the original box side** (0.5 source units),
with wall-colored diagonal joins around the opening. The outer eight corners
are planarized because the original floor and walls are slightly skewed.
The original thick shell measured **11 × 10.5 × 10.9516** Blender units: its
depth was short because the open front adds no outward wall thickness. The
exporter applies one affine correction to all three meshes, making the actual
geometry **11 × 11 × 11** before saving the corrected `.blend`, rendering its
PNG preview, and baking/exporting. UVs and the interior baked appearance are
preserved. Do not hide a non-cubic source behind a browser-only stretch.

Stored trace coordinates and radiance remain in **original source space**.
The GLB scene's `traceSourceToModelScale` records the geometry correction in
website axes. The renderer places the already-cubic model with **uniform**
scale at portal bounds `[-5, 5]³`; receivers and path vertices additionally
receive the recorded correction, with inverse-transpose normal transformation.
This visualization transform is not a claim of physical radiance invariance
and does not recompute the stored transport.

For an immediate local demo, run `npm run serve -- 8766` and open
**http://127.0.0.1:8766/?scene=cornell_box**. This view shares one Cornell scene across
all six faces, starts facing the room, and disables automatic scene replacement.
Hover to explore paths; drag to orbit. The URL without `?scene=cornell_box` retains the
normal playbook, with the same hover interaction when Cornell scenes appear.

### Portal dependency boundary

The website owns scene sequencing and hover behavior. Its
`js/scenes/RandomGeometryScene.js` extends the framework's geometry-only example
and adds the same hover hooks as the box scene. The framework never imports
website modules.
The framework's random scene uses ambient intensity `0.2`, passed to
`new THREE.AmbientLight(color, intensity)`. `Object3D.add()` accepts objects only;
passing the intensity as a second `add()` argument produces a console error.

`renderPortals(scene, camera, renderer)` is the sole owner of offscreen portal
rendering. Call it once before the outer `renderer.render`; mesh, layout and
material callbacks must never render their scenes again. It skips back-facing,
out-of-frustum and explicitly hidden portals, accounting for world transforms,
camera layers and material sidedness. Visibility is conservative, not an
occlusion query.

The outer canvas uses native antialiasing. Portal render targets independently
enable **4× MSAA**, capped by `renderer.capabilities.maxSamples`; canvas antialiasing
alone cannot smooth geometry inside a portal texture. `PortalMaterial` defaults
`antialias` to true and honors an explicit false. Both texture filters are linear
to avoid nearest-neighbor stair steps when magnified. Keep this configuration
before target allocation and warm rendering; target sample counts remain part of
the shared-render compatibility check.

Visible portals sharing the **same scene and camera objects** and compatible
targets reuse one rendered texture for that pass. The Cornell preview therefore
uses one room render plus one cube composite, even with three faces visible.
A normal three-face view with distinct scenes uses three room renders plus one
composite, rather than the former 19 render calls. Separate scene instances are
not merged merely because they share model assets; their interactions may differ.
Each pass refreshes the reuse cache, so camera motion, animation and scene
replacement cannot reuse stale imagery.

Each portal material still owns its `buffer_texture`; its `map` may borrow a
peer's texture. Disposing a material releases only its owned target, never the
borrowed map or shared scene assets. Startup allocates all face targets but
prepares each shared scene only once. One-time offscreen preparation remains
intentional; hidden installed scenes are not redrawn every frame.
Portal UV previews lazily copy prepared pixels into 2D canvases rather than
creating extra WebGL contexts or rendering scenes again. Their synchronous
readback cost applies only when debug previews are enabled.

Intentional submodule dependencies are `CubePortalLayout`, the generic random
scene, Three.js (including OrbitControls, GLTFLoader, and wide-line helpers), jQuery,
the Cornell box model in `webgl-portals/examples/rsc/models/`, and the Pisa cubemap
in `webgl-portals/modules/three.js/examples/textures/cube/pisa/`. These example
assets are runtime dependencies, not disposable demos. Keep the single `three`
import-map identity.
Commit library changes inside `webgl-portals/` before updating the parent pointer;
publish the library commit before deploying a parent that references it.


## Deployment

Push to `prod` for deployment; `.do/app.yaml` publishes the repository root after
initializing the recorded submodule commits. There is no application build step.
Publish submodule commits before the parent commit that references them.

Before advancing `prod`, publish each changed submodule's pinned commit. The
website-specific framework and resume commits are published on their respective
`website-deployment` branches. A parent push does not publish submodule commits.
Commit updated submodule pointers in this repository, then push the parent.

For a deployment preflight, clone the intended parent revision into a temporary
directory and run `git submodule update --init --recursive` there. This checks
that GitHub can supply every pinned commit, including nested dependencies.
An unpublished framework commit caused the December 2026 deployment failure;
rebuilding or clearing a cache cannot make a local-only commit available.

### Public URL contract

Keep these entry points at their current paths:

| Public path | Source |
| --- | --- |
| `/` | `index.html` |
| `/why-zh.html` | `why-zh.html` |
| `/eulogy-for-a-cat.html` | `eulogy-for-a-cat.html` |
| `/mycolor.html` | `mycolor.html` |
| `/resume/` and `/resume/index.html` | Independent `resume/` submodule |

The static server redirects `/resume` to `/resume/`. Asset directories and
`webgl-portals/` also retain their URLs. Do not move root pages into a source or
publish directory merely to tidy the tree. A future dedicated publish directory
must explicitly include runtime submodule assets and preserve these URLs through
copying or host redirects; it is a separate deployment migration.

The homepage Resume link stays in the current tab because it is on-site.
GitHub, LinkedIn, and Photography open new tabs because they leave the domain.

The resume's `website-deployment` branch integrates updates from `origin/main` and
`origin/master`. Preserve its website-specific `<base href="/resume/">` and the existing
`.home-link` anchor's `href="/"` when merging upstream changes; upstream's `href="./"`
would return to the resume rather than the website root. Keep the upstream
`<span>Home</span>` markup for its animated harpoon underline. The Home link returns
to this site's root on both localhost and production, without relying on browser
history or a referrer. Upstream styles hide it in print.

Local serving reads the current `resume/` working tree; it never fetches upstream
updates. To refresh it, fetch `origin` inside the submodule and merge `origin/main`
into `website-deployment`, preserving the navigation overrides above. Publish
that branch before committing the updated parent submodule pointer.
The resume supports `/resume/?gpa=true&contact=false` to show GPAs and replace
phone/email controls with LinkedIn. Without those parameters, GPAs stay hidden
and normal contact controls remain visible.

### Clean URL fallback

When the host serves `404.html` for an unknown extensionless URL, it checks for
the corresponding HTML file and redirects:

- `/why-zh` → `/why-zh.html`
- `/eulogy-for-a-cat` → `/eulogy-for-a-cat.html`
- `/mycolor` → `/mycolor.html`
- `/path/` → `/path/index.html`, if that file exists

This is a redirect, not a rewrite or SPA fallback. The host must serve the custom
error document without first changing the requested URL. `npm run serve` now
serves the root `404.html` for missing GET requests, retaining HTTP **404** and
the requested URL. Missing HEAD requests return the same headers and status but
no body, so the page's HTML-candidate check cannot mistake an error for a match.
Other error statuses retain Python's normal handling. Restart an already-running
server after this change; plain `python3 -m http.server` still uses its built-in
error page. The app spec does not explicitly configure a production error document;
verify the host's error-document setting separately when deploying.

The fallback script runs after its loading and not-found elements have parsed.
Missing URLs with file extensions show the 404 message immediately; extensionless
URLs first check their HTML candidate. Running this script in the document head
without waiting for the DOM throws on the missing elements and leaves “Loading…”
visible indefinitely.

For route smoke checks, load the canonical pages, follow `/resume`, check local
asset responses, and exercise the extensionless aliases with the host's custom
404 behavior enabled. Also check a missing extensionless path displays the
not-found message instead of redirecting repeatedly.

## Content Planning

Unpublished portfolio copy, layout ideas, and design references live in
[docs/planning.md](docs/planning.md). The landing page contains only live content;
the previous hidden layouts remain available in Git history.