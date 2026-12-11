const CORNELL_VARIANTS = Object.freeze([
  Object.freeze({
    id: 'cornell-box',
    title: 'Original Cornell box',
    modelUrl: new URL('../../webgl-portals/examples/rsc/models/cornell-box.glb', import.meta.url).href,
    dataUrl: new URL('../data/cornell-light-paths.json', import.meta.url).href,
    environmentUrl: null
  }),
  ...[
    ['cornell-box-2', 'Floating glass sphere and tall box'],
    ['cornell-box-3', 'Yellow cube and tall box'],
    ['cornell-box-3b', 'Subsurface yellow cube and ivory block'],
    ['cornell-box-4', 'Glossy floor, blue sphere and cube'],
    ['cornell-box-5', 'Mirror and glass spheres']
  ].map(([id, title]) => Object.freeze({
    id,
    title,
    modelUrl: new URL(`../../images/cornell/${id}.glb`, import.meta.url).href,
    dataUrl: new URL(`../data/${id}-paths.json`, import.meta.url).href,
    environmentUrl: id === 'cornell-box-3b' ? null : new URL(`../../images/cornell/${id}-environment.exr`, import.meta.url).href,
    comparisonNote: id === 'cornell-box-3b' ?
      'Cycles random-walk subsurface bake on opaque browser geometry, not real-time SSS. Saved paths independently sample homogeneous isotropic RGB volume transport in the tagged blocks, with ideal dielectric interfaces instead of rough boundaries; internal vertices are retained. Material approximation and finite-step truncation bias differ from Cycles BSSRDF transport; these are not extracted Cycles paths or an exact match to the bake.' : ''
  }))
]);

function getCornellVariant(id = 'cornell-box') {
  const variant = CORNELL_VARIANTS.find(candidate => candidate.id === id);
  if (!variant) throw new Error(`Unknown Cornell variant: ${id}`);
  return variant;
}

export { CORNELL_VARIANTS, getCornellVariant };
