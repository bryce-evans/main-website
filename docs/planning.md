# Content planning

These are unpublished ideas, not part of the live landing page. The original
hidden portfolio layouts remain in Git history; this file preserves their useful
copy and references without shipping placeholder cards or obsolete contact links.

## Draft portfolio copy

- **ML Engineering:** Professionally, I train models on camera data for rich 3D
  scene understanding.
- **Photography:** Portrait photography for families, events, and performances.
  Link to [bryce.photo](https://bryce.photo/).
- **Graphics & Art:** In my free time, I enjoy building renderers, game engines,
  and modeling digital 3D art.

## Projects to consider featuring

- **WebGL Portals:** A WebGL portal framework supporting window-like rendering,
  clipping for partially intersecting geometry, and non-planar portals.
- **CritterWorld 3D:** A WebGL front end for a course project I TAed.
  https://github.com/bryce-evans/CritterWorld-3D
- **LobLib: The Lobster Library:** A LaTeX package for filling document whitespace
  with many images of lobsters.

## Possible page structure

1. Current splash and links.
2. Professional work: machine learning, computer vision, graphics.
3. Photography.
4. Background: education, companies, and selected projects.
5. Personal interests and footer links.

An alternative is to alternate colored professional/personal sections with
longer background and project sections. Decide on actual content before restoring
any layout. The résumé is already available at `/resume/`.

## Design references

- [Geometos Neue](https://www.fontspring.com/fonts/graphite/geometos-neue)
- [Layout inspiration](https://codepen.io/enbee81/full/yLyrmyg)
- [Background texture reference](https://images.unsplash.com/photo-1601662528567-526cd06f6582?ixid=MnwxMjA3fDB8MHxwaG90by1wYWdlfHx8fGVufDB8fHx8&ixlib=rb-1.2.1&auto=format&fit=crop&w=3716&q=80)

## Cactus sculpting experiment

Open `/?scene=gsplat` with the local, untracked cactus PLY installed. Each splat
starts near its authored position: random displacement is bounded by 20% of the
model's bounding-cube side in Euclidean distance. Scale varies from 80% to 120% of
its authored value, preserving anisotropy. Color and opacity remain unchanged,
so the cactus's overall shape and color regions are visible but blurred.
Hover over or near the perturbed splats to restore their positions and scales
over 0.45 seconds. Revealed splats stay assembled across all faces and hidden face
replacements. Reload to restart with fresh perturbations.

`js/interactions/SplatSculpt.js` owns the brush and Spark GPU modifier. The brush
is a ray-aligned cylinder, 12% of the model's bounding-cube side in radius, picking
perturbed positions rather than the finished cactus. A shared texture records
each splat's starting position and first brush time; the original scan is never
rewritten or reduced. The animation stops updating once the last stroke settles.
The experiment remains outside normal stage rotation and preload pools.

Press **D**, then **1** for the isolated view, or **0** for the portal cube.
Both views use the same pointer brush and persistent sculpt.
