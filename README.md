# bryce.me

Source for [Bryce Evans's personal website](https://bryce.me): computer vision,
graphics, photography, and an interactive WebGL portal cube.

## Features

- **Interactive cube:** drag to explore; reveal 6 new side scenes within 1.5 seconds
  to advance through colorful geometry, Cornell rooms, and metallic knots.
  First visits show the authored colorful cube. Return visits (including résumé
  navigation, Back, reloads, and reopened tabs) start one stage after the last
  displayed stage, using a 30-day first-party `cube_last_stage` numeric cookie.
  `stageIndex % 3` selects knots (0), colorful geometry (1), or Cornell (2);
  first visits start at index 1. `Math.floor(stageIndex / 3)` selects the cycle,
  so index 5 loads Cornell box 2; Cornell variants wrap after four cycles.
  The full index persists across reloads and changes only when a stage is displayed,
  not during preloading. Switching tabs does not advance. Explicit `?scene=` previews
  neither read nor update this history. Missing, invalid, or old named cookies
  restart at the first-visit opening.
- **Playful geometry:** bouncing cubes, falling cone faces, spiking polyhedra,
  and rippling toruses respond to the pointer. A subtle rear fill keeps their
  back faces readable while preserving the stronger front lighting.
  Each normal colorful-geometry cycle starts with the opening's three authored cube
  configurations and blue lighting on the right, top, and front faces; the other
  three faces start random. Once an authored face turns out of sight, it is replaced
  by prepared random geometry like any other face. Explicit geometry previews retain
  their random or selected-shape behavior.
- **Cornell rooms:** one complete room per visit, cycling **1 → 2 → 3b → 5**.
  Original box 3 and box 4 remain available in direct previews and the comparison viewer.
  Only the next room preloads; retired rooms release their assets. Hover to explore
  illustrated light paths and sampled colors in [Cornell Box Test](cornell-boxes.html).
  Click to lock the receiver's paths across all room faces while orbiting, even
  behind the closed walls; click again or move the mouse off the cube to unlock.
  Touch taps also pin paths while orbiting.
- **Metallic knots:** hover near moving balls to reveal local tube cutouts;
  click or tap a knot to toggle all its balls. Each knot-stage visit and
  [`?scene=knots`](?scene=knots) opens with three `(p=3, q=5)` knots:
  black metal against the light studio on the right, gold against the dark studio on
  the left, and copper against the Venice sunset on top. Each contains six balls:
  warm white on the right, copper on the left, and rose gold on top.
  Knots start with their central axis facing the right cube face, then rotate
  together on a stage-local clock that excludes loading and preparation time.
  Ball travel uses a 5.71-second winding cycle, independent of shell rotation.
  On stage transitions, the first right/top/left installation swaps the entire
  prepared trio together, including visible siblings; subsequent swaps remain
  hidden-only. A missing prepared opening scene defers the whole trio.
  Other faces and all replacements are random. Explicit `p`/`q` preview
  parameters override windings.
- **Gaussian splat experiment:** a local-only preview of a [cactus scan](https://superspl.at/scene/89b4ac95)
  by [Alfredo M](https://superspl.at/user?id=quinszouls),
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), on the transparent paper background.
  Excluded from normal rotation. Supply the local PLY and open `?scene=gsplat`.
- **Smooth exploration:** the opening cube fades in over 300 ms once its first
  rendered frame is ready. Next-stage downloads start immediately, but spare-scene
  construction and GPU warm-up wait until the intro ends or user orbit interrupts it.
  Preparation uses the main thread and shared WebGL context, not a Web Worker.
  CSS reserves the cube/title layout and positions the angled footer before scripts
  or web fonts load, avoiding a startup layout jump.
- **Portfolio content:** résumé, photography and social links, and standalone writing.
- **Broken-link cube:** [404.html](404.html) keeps the opening's
  three lit rooms empty. The large cube jolts 15° clockwise over 120 ms as the
  detached cube starts falling, then stays tilted. The small cube's unchanged bake
  drops quickly, makes softer rebounds, and rolls to rest beside the Home link
  with a short rightward runout.
  The 400px text group is left-aligned;
  the wider artwork canvas sits 60px left of center to bring the landing cube closer.
  Six unlit textures preserve its original lighting and portal color boundaries.
  Motion is an offline Bullet/Ammo bake,
  sampled at 120 Hz; the page only interpolates saved poses, with no live physics.
  Rebuild with `node scripts/bake-broken-cube.cjs`. Reduced motion shows the final
  pose. The original PNG-based artwork is preserved in `404-2D.html`.
  The previous motion is preserved unchanged in `js/data/broken-cube-motion-previous.json`.
  Copy it over `js/data/broken-cube-motion.json` to restore that animation without rebaking.

## Contents

- `index.html`, `js/`, `css/` — homepage, cube, scenes, and interactions.
- `images/`, `icons/`, `fonts/` — visual assets.
- `blender/cornell/` — editable Cornell Blender sources with packed textures.
- `why-zh.html`, `eulogy-for-a-cat.html`, `mycolor.html` — standalone pages.
- `404.html`, `js/BrokenCube.js`, `js/data/broken-cube-motion.json` — animated missing-page artwork and clean-URL fallback.
- `404-2D.html` — archived PNG-based missing-page artwork.
- `resume/` — independent résumé site; Git submodule.
- `webgl-portals/` — Three.js portal framework and runtime dependencies; Git submodule.
- `docs/planning.md` — unpublished content ideas.
- `.do/app.yaml` — DigitalOcean deployment configuration.

## Local preview

Requires Git, Node.js/npm, and Python 3. From the cloned repository:

```sh
git submodule update --init --recursive
npm ci
npm run serve
```

Open **http://127.0.0.1:8000/**. No build step is required.

Open [Knot Shading Comparison](knot-shading.html) for live production/local
previews and synchronized shell-only experiments: current smooth shading, a flat
reference, higher tessellation, and reduced repeated windings. Drag to orbit all
experiments; use `(7, 1)` for density and `(6, 2)` for repeated traversal.
Live previews share winding parameters; rotations and random replacements are not synchronized.

Cornell previews (`?scene=cornell-box`, `?scene=cornell-box1` through
`cornell-box5`, or `?scene=cornell-box3b`) skip the intro turn and start at the
normal cube's resting camera angle. Rooms are rotated 90° around the vertical
axis, placing the open face on the right side of the cube in the starting view.
The comparison page uses the same camera angle, including its `view=cube` layout.
Blender front/side images remain available.

Box **3b** replaces box 3 in normal rotation with baked subsurface lighting: open
`?scene=cornell-box3b` or choose **Box 3b** in [Cornell Box Test](cornell-boxes.html#cornell-box-3b).
The editable `blender/cornell/candidates/cornell-box-3b.blend` uses Cycles
random-walk scattering in both blocks. The browser reproduces its static lighting
with a baked atlas, not real-time SSS. Hover to inspect independently sampled
light paths, including scattering inside both blocks; hidden segments are dashed.
The saved estimator uses homogeneous isotropic RGB media and ideal dielectric
interfaces, not Cycles BSSRDF extraction or an exact match to the rough-surface bake.
Finite surface/volume limits discard remaining energy; the inspector discloses
the material conversion, fixed reference view, numerical offsets, and truncation.
On mobile it uses 512×512 portal targets without antialiasing, matching box 3;
desktop rendering remains 1024×1024 with antialiasing.
Rebuild with `scripts/build-cornell-candidate.py` and
`--spec scripts/cornell-candidates/cornell-box-3b.json --samples 1024 --resolution 1024 --atlas-size 2048`.
For a lightweight preview refresh, use the same spec with `--export-only` in
Blender's background mode. This reuses the packed bake; 3b disables the unused
reflection probe, so export does not run Cycles. Use `--threads 1` and reduced
process priority when working alongside other applications.
Regenerate its rays separately in Blender with `--python-exit-code 1 --python
scripts/trace-cornell-candidate.py -- --source blender/cornell/candidates/cornell-box-3b.blend
--output js/data/cornell-box-3b-paths.json --seed 7320 --samples 512
--target-samples 2048 --receivers 500 --max-bounces 8 --max-subsurface-steps 64`.
The tracer preserves the authored floor/block intersections: buried air-side
receiver proposals are excluded, and internal rays still hit the embedded floor.

For development instructions, debugging, deployment, and detailed feature behavior,
see [AGENTS.md](AGENTS.md).
