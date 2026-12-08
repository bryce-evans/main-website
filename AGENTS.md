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
   cube exit/re-entry, and click/tap overrides with timed closure while orbiting.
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
├── docs/planning.md         # Unpublished content ideas
└── .do/                    # DigitalOcean deployment config
```

### Styles and assets

The landing page loads `base.css` then `home.css`; the Mandarin page loads
`base.css` then `pages/why-zh.css`. The eulogy loads only its own stylesheet to
preserve its separate typography and white background. The small color and 404
pages remain self-contained. Obsolete draft-card, gradient, and animation styles
and the unreferenced `fadein.css`/`skew.css` experiments have been removed.

The active local assets are the four social icons, the blue-white paper texture,
`zhongwen.svg`, Zona and Helvetica Neue fonts, and `Museo_Slab_300.otf`. The homepage
preview image and knot panoramas live under `images/`; the cube also loads the
submodule's Cornell model. Google Fonts and Flickr remain external dependencies.

An HTML/CSS/JS reference audit found no active website references to the other
paper textures, `canvas-alpha.png`, Merriweather, `Museo_Slab_500_2.otf`,
`SplendidB.ttf`, `atwriter.ttf`, or the empty `fonts/verlag` file. They remain
unchanged: absence of a code reference does not establish that a public asset URL
has no external consumers. Font license files and `images/favicon.ico` are also
retained. Asset removal or relocation requires a separate public-URL decision.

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

Open the corresponding `http://127.0.0.1:<port>/` URL. The server binds only to
localhost and serves files without a build step.

### Debug Mode

Press `D` to toggle debug mode, which allows you to view individual portal scenes:
- Press `1-6` to view individual scenes
- Press `0` to view all scenes (normal mode)

### Shape Interactions

Move the pointer across a procedural shape inside a portal to animate it.
Motion stays bounded. Shapes activate on hover entry, except toruses, which require movement:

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

The opening cube turn runs for **1.5 seconds**, using cubic ease-out over a fixed
**5-radian** arc. Its clock starts after the first cube render, so module loading
and initial shader setup do not consume the animation. Without user input, the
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
proxies; caller-supplied box objects remain borrowed. Cornell scenes release only
their own light-path overlays and endpoint marker, not the shared model assets.
A retired Cornell scene cannot attach its model after an asynchronous load.
Knot geometries are cached by `(p, q)` and the environment map stays shared.
The normal playbook samples from the 49 `(p, q)` pairs with both values in `1–7`,
keeping cached GPU geometry bounded during repeated rotations and scene changes.

### Portal scene progression

`CubePlaybook` opens with colored boxes and procedural shapes. Completing this
opening stage advances **directly to Cornell**, not to a second colorful stage.
It then loops through **Cornell boxes → metallic knots → colorful geometry**.
Every stage, including the opening stage, uses the same completion rule:

**Reveal 10 fresh side scenes within any rolling 3-second window.**

A reveal counts only when a loaded scene is actually visible, once per assignment
to a cube face. Generating a hidden scene does not count; neither does keeping a
scene visible across frames or viewing that same assignment again. A fresh
replacement on the same physical face can count again. The automatic intro does
not count. Starting a user orbit cancels the intro immediately and enables reveal
counting; it never forces a drag to wait for the intro to finish.

Reveals older than three seconds expire. There is no time-only deadline or
generated-side cap: slow rotation or waiting alone cannot advance the stage.
After each stage change, a separate **five-second cooldown** blocks another
change. Reveals still count and expire during the cooldown. Completion is checked
against the current rolling window every frame, not latched: ten fresh reveals
must still be within the last three seconds when the cooldown allows a transition.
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
The intro clock starts with the first published frame, not during preparation.

A single background worker alternates between a replenished pool of up to **six
current-stage spares** and the next stage's first **six scenes**, with at most one
scene in flight. Construction never runs in the scene-swap callback. If a spare
is missing, the installed face remains and its replacement stays pending.
Initial-stage spares preserve each face's configured box or procedural scene.
URL-pinned previews replenish their own family without preparing other families.

Preparation awaits all model, saved-path and texture loading, initializes
procedural geometry and interaction materials **before** `compileAsync`, and
warms the actual portal render target. Cornell's normally hidden line/marker
variants are temporarily enabled for preparation and restored before publication.
Separate frame opportunities precede setup, compilation and the warm draw; an
asynchronously polled WebGL fence confirms submitted GPU work has completed.
This does not move JavaScript construction or driver calls off the main thread,
but prevents deferring known setup work until a scene's first visible frame.
Cornell's model and recorded paths stay cached; both knot environment choices
download before any knot scenes are constructed.

Concurrent Cornell scenes share one in-flight model request and one saved-path
request, then cache the resolved model and hydrated path data. Both must finish
before the scene is ready. A model connection failure (`TypeError`), HTTP 408/429, or HTTP 5xx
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
`reveal_count: 10` and `reveal_window: 3000` requirement. `scenesPrepared` and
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
Each knot scene randomly selects one of two locally bundled Poly Haven panoramas:
[Studio Small 09](https://polyhaven.com/a/studio_small_09) or
[Venice Sunset](https://polyhaven.com/a/venice_sunset), both
[CC0](https://polyhaven.com/license). Their tone-mapped JPEGs are resized to
**2048×1024** in `images/environments/`. Separate `-background.jpg` copies have
a **3-pixel Gaussian blur**, wrapping horizontally at the panorama seam.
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

Clicking or tapping a knot still opens **all its balls** over **0.8 seconds**.
The remaining shell stays fully opaque metal: color, metalness, roughness, and
reflections do not change during the reveal. There is no glass or transmission.
After **three seconds without another click**, the local ball cutouts close over
**1.4 seconds**, except for opening pixels still within hover range. Further clicks reset
that inactivity deadline, including smoothly reversing a closure already in
progress. Leaving the cube does not cancel this mobile-friendly click override.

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

### Cornell light paths

Hover a Cornell portal to reveal the precomputed path whose final point is closest
to the pointer in screen space. A pale-yellow line shows 0–3 bounces (1–4 segments),
with a final-point marker and a side annotation containing a **16×16 CSS-pixel**
color swatch and RGB values in white text on black. The swatch samples the baked
texture at the final ray hit, without accumulated bounce tint or brightness
normalization. Leaving the portal clears the overlay. Visible path sections are
solid; sections occluded by room geometry are dashed using complementary depth
tests. Both passes remain clipped to the Cornell portal face.

`js/data/cornell-light-paths.json` contains **500 pre-recorded paths**, shared across
Cornell scenes. Loading the page never generates or raytraces these paths.
The development-only `js/interactions/CornellLightPaths.js` baker uses a fixed seed.
Serve the repository and open `/scripts/generate-cornell-light-paths.html` to
regenerate from the pristine Cornell GLB; download the result and replace the
saved JSON when the model, texture atlas, or sampling algorithm changes. The
baker verifies exact JSON round-tripping of coordinates and RGB values.
Each path begins at a
different point within the square ceiling light, with cosine-weighted downward
emission. Rays intersect the actual walls and blocks; paths escaping the open
front before completion are discarded. The original **300 general paths** remain
unchanged: **45% continuation probability**, capped at **two bounces**.

The additional **200 indirect paths** reserve **20 each** for red and green
color bleed on the blocks. Each reserved path must reflect off the corresponding
colored wall and end on an interior block surface with matching baked texture
tint, rather than ending on the colored wall itself. Room boundary planes are
excluded from these reserved endpoints because the GLB combines walls and blocks
in one mesh.

The remaining **160 paths** fill sparse endpoint regions across the whole room.
For each addition, generate **32 complete candidates** and retain the one whose
endpoint has the greatest distance to its nearest already-accepted endpoint in
3D. This includes the original paths, the color-bleed reserve, and earlier gap
fillers, so new paths spread out instead of clustering on the blocks' sides.
All 200 additions require at least **one bounce**, use the same 45% continuation
probability, and allow at most **three bounces**. Candidates use the same
reflection sampling below; selecting paths changes coverage without bending rays.

At each bounce, **85%** of directions sample a narrow Phong-style lobe (power
**80**) centered on the mirror reflection of the incoming ray; the remaining
**15%** use cosine-weighted diffuse scattering. Below-surface reflection samples
are resampled within the same lobe, not replaced by diffuse directions at grazing
angles. This favors equal incident/reflected angles without making every surface
a perfect mirror. The model has only a baked emissive atlas, not measured surface
materials: these are illustrative, absorption-biased paths, not a radiometric
simulation. The annotation still reports the endpoint's original sRGB texel.

`CornellBoxScene` adds a white, downward-facing panel just below the ceiling,
matching the existing exterior emitter's footprint. This makes the light source
visible from inside the room without changing the baked illumination, original
top-side square, or precomputed hover paths.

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

### Clean URL fallback

When the host serves `404.html` for an unknown extensionless URL, it checks for
the corresponding HTML file and redirects:

- `/why-zh` → `/why-zh.html`
- `/eulogy-for-a-cat` → `/eulogy-for-a-cat.html`
- `/mycolor` → `/mycolor.html`
- `/path/` → `/path/index.html`, if that file exists

This is a redirect, not a rewrite or SPA fallback. The host must serve the custom
error document without first changing the requested URL. The Python development
server does **not** install that fallback, and the app spec does not explicitly
configure an error document; verify the host's error-document setting when
deploying. No routing setting is changed by the organizational cleanup.

For route smoke checks, load the canonical pages, follow `/resume`, check local
asset responses, and exercise the extensionless aliases with the host's custom
404 behavior enabled. Also check a missing extensionless path displays the
not-found message instead of redirecting repeatedly.

## Content Planning

Unpublished portfolio copy, layout ideas, and design references live in
[docs/planning.md](docs/planning.md). The landing page contains only live content;
the previous hidden layouts remain available in Git history.