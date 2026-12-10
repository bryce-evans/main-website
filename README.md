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
  and rippling toruses respond to the pointer. A subtle rear fill keeps their
  back faces readable while preserving the stronger front lighting.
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

## Contents

- `index.html`, `js/`, `css/` — homepage, cube, scenes, and interactions.
- `images/`, `icons/`, `fonts/` — visual assets.
- `blender/cornell/` — editable Cornell Blender sources with packed textures.
- `why-zh.html`, `eulogy-for-a-cat.html`, `mycolor.html` — standalone pages.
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

Cornell previews (`?scene=cornell-box` or `?scene=cornell-box1` through
`cornell-box5`) skip the intro turn. Rooms are rotated 90° around the vertical
axis, placing the open face on the right side of the cube in the starting view.

For development instructions, debugging, deployment, and detailed feature behavior,
see [AGENTS.md](AGENTS.md).
