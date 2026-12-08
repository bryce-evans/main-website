# main-website

Main website for [bryce.me](https://bryce.me) - a personal portfolio website featuring an interactive WebGL portal cube and information about my work in computer vision, photography, and graphics.

- **Interactive 3D Portal Cube**: Built with Three.js and the custom [webgl-portals](https://github.com/bryce-evans/webgl-portals) framework
- **Hover Interactions**: Cubes bounce; touched cone faces fall and refill independently; polyhedra tumble; toruses ripple around their ring with a vertex shader
- **Responsive Design**: Works on desktop and mobile devices


## Project Structure

```
main-website/
├── index.html             # Main landing page
├── css/
│   ├── base.css           # Shared typography, texture, and angled footer
│   ├── home.css           # Cube, links, and debug UI
│   └── pages/             # Mandarin and independently styled eulogy
├── images/                # Images and icons
│   ├── favicon.ico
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
`zhongwen.svg`, Zona and Helvetica Neue fonts, and `Museo_Slab_300.otf`. The cube
also loads the submodule's Cornell model. Google Fonts and Flickr remain external
dependencies.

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
  The stationary wireframe always uses the mesh color at full opacity.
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
and initial shader setup do not consume the animation. The final camera angle is
clamped to **0.62 radians**, and scene swapping starts only after the intro ends.
The `?scene=cornell_box` preview skips the opening turn.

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

`CubePlaybook` opens with colored boxes and procedural shapes, then loops through
**colorful geometry → Cornell boxes → metallic knots → colorful geometry**.
Every stage, including the opening stage, uses the same completion rule:

**Both minimums must be met: 8 seconds AND 8 generated sides. Then either
maximum completes the stage: 15 seconds OR 21 generated sides.**

Equivalently: `time >= 8s && sides >= 8 && (time >= 15s || sides >= 21)`.
Minimums take precedence: reaching 15 seconds with fewer than eight generated
sides waits for more sides instead of skipping the stage. At 21 sides, generation
pauses until the eight-second minimum is met; existing scenes stay installed.

Time is elapsed wall time from the first loaded scene displayed, not accumulated
visible time. The opening stage's six initial assignments count toward its side
totals; repeated replacements of the same face also count. This is not a
distinct-face requirement or a count of faces actually viewed.

Visible faces are never replaced. On stage completion, only hidden faces are
prepared with the next stage's scenes. Remaining faces refresh after turning
away, so new scenes are revealed face by face as you orbit rather than popping
into view together. Completion is checked every animation frame: passing the
stage gates advances the schedule, not the visible contents of the cube. If the
cube stays still, its visible faces remain unchanged and the next stage's timer
waits until one of its loaded scenes is actually revealed.

Timers, counts, and assignment tracking reset on every stage, so leftover scenes
from an earlier cycle do not count as new displays. `getActInfo()` reports elapsed
time, generated sides, distinct ready faces shown, and the
`min_time: 8000`, `min_sides: 8`, `max_time: 15000`, and `max_sides: 21` thresholds.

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
Its solid background uses the geometry palette's random hue, **100% saturation,
60% lightness**. A smooth, fully metallic `MeshStandardMaterial` reflects the
bundled Three.js Pisa cubemap, shared across knot scenes. The knot is scaled 20%
larger and rotates slowly on all three axes using the hardcoded signed direction
**(X: 0.37, Y: −0.61, Z: 0.70)**, normalized to a rate-vector magnitude of one
revolution per minute. Every knot uses the same page clock and initial rotation
**(0.2, 0.35, 0.1) radians**, so even newly created scenes rotate in lockstep.

The knot starts fully visible. One click or tap launches a **2.8-second downward
wave** of four thin cutout bands, bounded by **eight horizontal planes**. Each
pair removes only the slab between its planes, preserving the metal layers
between bands. The complete train enters above the knot, passes through it, and
exits below; the knot is fully restored automatically, with no second click.

Band width is 4.5% of the rotation-invariant bounding diameter; center spacing is
20%. The fixed envelope keeps the planes moving downward while the knot rotates,
without reversing or jumping as its silhouette changes. Further clicks during a
wave are ignored; a click after completion starts a fresh wave. The metallic
material uses a shader cutout because ordinary multi-plane clipping cannot
express four separate removed slabs.
Dragging more than five CSS pixels remains an orbit gesture.

### Cornell light paths

Hover a Cornell portal to reveal the precomputed path whose final point is closest
to the pointer in screen space. A pale-yellow line shows 2–4 bounces (3–5 segments),
with a final-point marker and a side annotation containing a **16×16 CSS-pixel**
color swatch and RGB values in white text on black. The swatch samples the baked
texture at the final ray hit, without accumulated bounce tint or brightness
normalization. Leaving the portal clears the overlay. Visible path sections are
solid; sections occluded by room geometry are dashed using complementary depth
tests. Both passes remain clipped to the Cornell portal face.

`js/interactions/CornellLightPaths.js` generates **200 paths** once after the model
loads, shared across Cornell scenes. Each begins at a different point within the
square ceiling light. Rays intersect the actual walls and blocks; paths escaping
the open front before completion are discarded. Sampling mixes cosine-weighted
diffuse directions with broad Phong-style reflection lobes. The model has a baked
emissive atlas, not separate Phong materials: the bounce directions are illustrative,
while the annotation reports the endpoint's original sRGB texture sample.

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