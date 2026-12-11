import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TorusKnotScene } from './scenes/TorusKnotScene.js';

const element = id => document.getElementById(id);
const container = element('experiments');
const cards = [...container.querySelectorAll('article')];
const pSelect = element('p');
const qSelect = element('q');
const status = element('status');

for (const select of [pSelect, qSelect]) {
  for (let value = 1; value <= 7; value++) {
    select.add(new Option(String(value), String(value)));
  }
}
pSelect.value = '7';
qSelect.value = '1';

function updateLivePreviews() {
  const query = `?scene=knots&p=${pSelect.value}&q=${qSelect.value}`;
  for (const [id, origin] of [
      ['prod', 'https://bryce.me/'],
      ['local', new URL('./', location.href).href]
    ]) {
    const url = new URL(query, origin).href;
    element(id).src = url;
    element(`${id}-link`).href = url;
  }
}

function gcd(p, q) {
  while (q !== 0)[p, q] = [q, p % q];
  return p;
}

async function start() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.setAttribute('aria-label', 'Four synchronized knot shading comparisons');
  container.prepend(renderer.domElement);
  const camera = new THREE.OrthographicCamera(-3.9, 3.9, 3.9, -3.9, 1, 50);
  camera.position.set(0, 0, 15);
  const controls = new OrbitControls(camera, container);
  controls.enablePan = false;
  controls.minZoom = 0.5;
  controls.maxZoom = 4;
  controls.saveState();
  const loader = new THREE.TextureLoader();
  const environments = new Map();
  let experiments = [];

  function render() {
    const bounds = container.getBoundingClientRect();
    renderer.setScissorTest(false);
    renderer.clear();
    renderer.setScissorTest(true);
    for (const [index, experiment] of experiments.entries()) {
      const view = cards[index].querySelector('.view').getBoundingClientRect();
      const left = view.left - bounds.left;
      const bottom = bounds.bottom - view.bottom;
      const aspect = view.width / view.height;
      camera.left = -3.9 * aspect;
      camera.right = 3.9 * aspect;
      camera.updateProjectionMatrix();
      renderer.setViewport(left, bottom, view.width, view.height);
      renderer.setScissor(left, bottom, view.width, view.height);
      renderer.render(experiment.scene, camera);
    }
  }

  function resize() {
    renderer.setSize(container.clientWidth, container.clientHeight, false);
    render();
  }

  function releaseScenes() {
    for (const experiment of experiments) {
      experiment.scene.dispose();
      // The scene borrows its original cached geometry. Only candidates own replacements.
      experiment.geometry?.dispose();
    }
    experiments = [];
  }

  function rebuild() {
    releaseScenes();
    const p = Number(pSelect.value);
    const q = Number(qSelect.value);
    const divisor = gcd(p, q);
    const reducedP = p / divisor;
    const reducedQ = q / divisor;
    const settings = [
      { p, q, segments: 192, flat: false, replace: false },
      { p, q, segments: 192, flat: true, replace: false },
      { p, q, segments: 192 * Math.max(p, q), flat: false, replace: true },
      { p: reducedP, q: reducedQ, segments: 192 * Math.max(reducedP, reducedQ), flat: false, replace: true }
    ];
    const environment = environments.get(element('environment').value);
    experiments = settings.map((setting, index) => {
      const scene = new TorusKnotScene({ size: 5, p: setting.p, q: setting.q });
      let geometry = null;
      if (setting.replace) {
        geometry = new THREE.TorusKnotGeometry(0.36, 0.12, setting.segments, 32, setting.p, setting.q);
        scene.knot.geometry = geometry;
      }
      scene.environment = environment.reflection;
      scene.backdrop.material.map = environment.background;
      scene.knot.material.color.setHex(0xffd36a);
      scene.knot.material.flatShading = setting.flat;
      scene.knot.material.wireframe = element('wireframe').checked;
      scene.knot.rotation.set(0, 0, 0);
      for (const ball of scene.balls) ball.visible = false;
      const triangles = scene.knot.geometry.index.count / 3;
      cards[index].querySelector('.stats').textContent =
        `p=${setting.p}, q=${setting.q} · ${setting.segments} × 32 · ${triangles.toLocaleString()} triangles · flatShading=${setting.flat}`;
      return { scene, geometry };
    });
    status.textContent = `Ready. Selected p=${p}, q=${q}; GCD=${divisor}. ` +
      (divisor === 1 ? 'A and B are identical for this coprime pair.' : `B traverses the curve once instead of ${divisor} times.`);
    resize();
  }

  await Promise.all([
    TorusKnotScene.preloadAssets(),
    ...['studio-small-09', 'deep-space'].map(async name => {
      const [reflection, background] = await Promise.all([
        loader.loadAsync(new URL(`../images/environments/${name}.jpg`, import.meta.url).href),
        loader.loadAsync(new URL(`../images/environments/${name}-background.jpg`, import.meta.url).href)
      ]);
      reflection.mapping = THREE.EquirectangularReflectionMapping;
      reflection.colorSpace = THREE.SRGBColorSpace;
      background.colorSpace = THREE.SRGBColorSpace;
      environments.set(name, { reflection, background });
    })
  ]);

  function changeWinding() {
    const preset = `${pSelect.value},${qSelect.value}`;
    element('preset').value = preset;
    rebuild();
    updateLivePreviews();
  }

  element('preset').addEventListener('change', event => {
    const [p, q] = event.target.value.split(',');
    pSelect.value = p;
    qSelect.value = q;
    changeWinding();
  });
  pSelect.addEventListener('change', changeWinding);
  qSelect.addEventListener('change', changeWinding);
  element('environment').addEventListener('change', rebuild);
  element('wireframe').addEventListener('change', () => {
    for (const { scene } of experiments) scene.knot.material.wireframe = element('wireframe').checked;
    render();
  });
  for (const id of ['front', 'angled']) {
    element(id).addEventListener('click', () => {
      controls.reset();
      if (id === 'angled') camera.position.set(8.6, 5.3, 12.2);
      controls.update();
      render();
    });
  }
  controls.addEventListener('change', render);
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  window.addEventListener('pagehide', event => {
    if (event.persisted) return;
    observer.disconnect();
    controls.dispose();
    releaseScenes();
    for (const environment of environments.values()) {
      environment.reflection.dispose();
      environment.background.dispose();
    }
    renderer.dispose();
  });
  rebuild();
}

updateLivePreviews();
start().catch(error => {
  status.dataset.error = 'true';
  status.textContent = `Comparison could not load: ${error.message}. Live page links remain available below.`;
  console.error(error);
});
