# bryce.me

Source for [Bryce Evans's personal website](https://bryce.me): computer vision,
graphics, photography, and an interactive WebGL portal cube.

## Features

- **Interactive cube:** drag to explore; reveal 6 new side scenes within 1.5 seconds
  to advance through colorful geometry, Cornell rooms, and metallic knots.
- **Playful geometry:** bouncing cubes, falling cone faces, spiking polyhedra,
  and rippling toruses respond to the pointer. A subtle rear fill keeps their
  back faces readable while preserving the stronger front lighting.
- **Cornell rooms:** one complete room per visit, cycling through boxes 1–5.
  Only the next room preloads; retired rooms release their assets. Hover to explore
  illustrated light paths and sampled colors in [Cornell Box Test](cornell-boxes.html).
- **Metallic knots:** hover near moving balls to reveal local tube cutouts;
  click or tap a knot to reveal all its balls for three seconds.
- **Gaussian splat experiment:** a local-only preview of a [cactus scan](https://superspl.at/scene/89b4ac95)
  by [Alfredo M](https://superspl.at/user?id=quinszouls),
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), on the transparent paper background.
  Excluded from normal rotation. Supply the local PLY and open `?scene=gsplat`.
- **Smooth exploration:** upcoming scene sets preload in the background, with
  mouse and touch controls on desktop and mobile.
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
`cornell-box5`) start from an elevated front-right angle, without the intro turn.

For development instructions, debugging, deployment, and detailed feature behavior,
see [AGENTS.md](AGENTS.md).
