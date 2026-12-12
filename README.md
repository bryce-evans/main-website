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
  so index 5 loads Cornell box 2; Cornell variants wrap after five cycles.
  The full index persists across reloads and changes only when a stage is displayed,
  not during preloading. Switching tabs does not advance. Explicit `?scene=` previews
  neither read nor update this history. Missing, invalid, or old named cookies
  restart at the first-visit opening.
- **Playful geometry:** bouncing cubes, falling cone faces, spiking polyhedra,
  and rippling toruses respond to the pointer. Random scenes use the selected
  **restrained background + neutral fill** lighting: room-hue accents mixed with
  white, a dominant neutral key, weaker opposing fill, and white ambient.
  Each normal colorful-geometry cycle reuses the opening's three authored cube
  configurations and blue lighting on the right, top, and front faces; the other
  three faces remain random. Explicit geometry previews retain their random or
  selected-shape behavior.
- **Cornell rooms:** one complete room per visit, cycling through boxes 1–5.
  Only the next room preloads; retired rooms release their assets. Hover to explore
  illustrated light paths and sampled colors in [Cornell Box Test](cornell-boxes.html).
  Click to lock the receiver's paths across all room faces while orbiting, even
  behind the closed walls; click again or move the mouse off the cube to unlock.
  Touch taps also pin paths while orbiting.
- **Metallic knots:** hover near moving balls to reveal local tube cutouts;
  click or tap a knot to reveal all its balls for three seconds.
- **Gaussian splat experiment:** a local-only preview of a [cactus scan](https://superspl.at/scene/89b4ac95)
  by [Alfredo M](https://superspl.at/user?id=quinszouls),
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), on the transparent paper background.
  Excluded from normal rotation. Supply the local PLY and open `?scene=gsplat`.
- **Smooth exploration:** the opening cube fades in over 300 ms once its first
  rendered frame is ready. Next-stage downloads start immediately, but spare-scene
  construction and GPU warm-up wait until the intro ends or user orbit interrupts it.
  Preparation uses the main thread and shared WebGL context, not a Web Worker.
- **Portfolio content:** résumé, photography and social links, and standalone writing.
- **Broken-link cube:** [404.html](404.html) keeps the opening's
  three lit rooms empty. The large cube jolts 15° clockwise over 120 ms as the
  detached cube starts falling, then stays tilted. The small cube's unchanged bake
  drops quickly, makes softer rebounds, and rolls to rest beside the Home link
  with a short rightward runout.
  The text group is left-aligned within a centered column capped at 400px that
  shrinks to fit phone screens. The footer follows the dynamic viewport height
  as mobile browser controls expand or collapse.
  The wider artwork canvas sits 60px left of center to bring the landing cube closer.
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

Open [Geometry Lighting Comparison](geometry-lighting.html) to compare the former
random-scene lights, the opening's blue rig, background/random accents, and two
restrained neutral-fill alternatives. A separate contrast-preserving random rig
keeps saturated accents but uses bounded directional lighting and low ambient;
the original random rig remains beside it as a reference. Seeded palettes and
shared geometry keep all cards matched; switch between the real portal cube
and isolated rooms.
The homepage and the selected **restrained background + neutral fill** card share
one lighting implementation; the three authored opening scenes keep their blue
rig. The page URL preserves the seed, palette, shape, and selected room.

Cornell previews (`?scene=cornell-box` or `?scene=cornell-box1` through
`cornell-box5`) skip the intro turn. Rooms are rotated 90° around the vertical
axis, placing the open face on the right side of the cube in the starting view.
The comparison page opens each selected room in its interactive view, resetting
to a front-left angle that favors the opening and shows the ceiling. Blender
front/side images remain available; standalone homepage previews keep their angle.

Box **3b** is a preview-only subsurface study based on #3: open
`?scene=cornell-box3b` or choose **Box 3b** in [Cornell Box Test](cornell-boxes.html#cornell-box-3b).
The editable `blender/cornell/candidates/cornell-box-3b.blend` uses Cycles
random-walk scattering in both blocks. The browser reproduces its static lighting
with a baked atlas, not real-time SSS; this study has no sampled-path overlay.
Rebuild with `scripts/build-cornell-candidate.py` and
`--spec scripts/cornell-candidates/cornell-box-3b.json --samples 1024 --resolution 1024 --atlas-size 2048`.
For a lightweight preview refresh, use the same spec with `--export-only` in
Blender's background mode. This reuses the packed bake; 3b disables the unused
reflection probe, so export does not run Cycles. Use `--threads 1` and reduced
process priority when working alongside other applications.

For development instructions, debugging, deployment, and detailed feature behavior,
see [AGENTS.md](AGENTS.md).
