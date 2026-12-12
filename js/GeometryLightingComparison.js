import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CubePortalLayout } from '../webgl-portals/src/layouts/CubePortalLayout.js';
import { renderPortals } from '../webgl-portals/src/PortalRenderer.js';
import { RandomGeometryScene } from './scenes/RandomGeometryScene.js';
import { createBackgroundGeometryLights } from './scenes/GeometryLighting.js';

const element = id => document.getElementById(id);
const container = element('experiments');
const views = [...container.querySelectorAll('.view')];
const status = element('status');
const shapeSelect = element('shape');
const params = new URLSearchParams(location.search);
for (const shape of RandomGeometryScene.geometryTypes) shapeSelect.add(new Option(shape, shape));
for (const id of ['palette', 'shape', 'view']) {
  const value = params.get(id);
  if ([...element(id).options].some(option => option.value === value)) element(id).value = value;
}
if (/^\d+$/.test(params.get('seed') ?? '') && Number(params.get('seed')) <= 0xffffffff) {
  element('seed').value = params.get('seed');
}

// Local deterministic sampling; never replace Math.random or affect homepage scenes.
function randomSequence(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let value = Math.imul(seed ^ seed >>> 15, 1 | seed);
    value ^= value + Math.imul(value ^ value >>> 7, 61 | value);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}

function hueColor(hue) {
  return new THREE.Color(`hsl(${hue % 360}, 100%, 50%)`);
}

function pointLight(color, intensity, x, y, z) {
  const light = new THREE.PointLight(color, intensity);
  light.position.set(x, y, z);
  return light;
}

function accentRig(hue, restrained, blue = false) {
  // Strong variants match BoxGeometryScene; restrained variants favor one key.
  const rear = blue ? new THREE.Color(0x000fff) : hueColor(hue);
  const front = blue ? new THREE.Color(0x1aa8ff) : hueColor(hue + 330);
  if (restrained) {
    // Mix in linear RGB: every material retains some light in all channels.
    rear.lerp(new THREE.Color(0xffffff), 0.45);
    front.lerp(new THREE.Color(0xffffff), 0.45);
  }
  return [
    pointLight(0xffffff, 500, 15, 3, 0),
    pointLight(0xffffff, restrained ? 180 : 600, -15, 3, 0),
    pointLight(0xffffff, restrained ? 180 : 400, 1, 12, 0),
    pointLight(front, restrained ? 200 : 400, -3, 3, 10),
    pointLight(rear, restrained ? 400 : 1200, -3, 3, -10),
    new THREE.AmbientLight(restrained ? 0xffffff : rear, restrained ? 0.2 : 1)
  ];
}

function randomAccentRig(hue) {
  // Saturated directional accents cannot spike as a surface approaches a light.
  // The white key dominates; low neutral ambient leaves shadow-facing facets dark.
  // For any unit normal and RGB hue, these directions/strengths bound Lambert
  // output below 0.914 linear (including ambient), even on a white material.
  const key = new THREE.DirectionalLight(0xffffff, 2.75);
  key.position.set(15, 10, 3);
  const front = new THREE.DirectionalLight(hueColor(hue), 1.2);
  front.position.set(-10, 3, 8);
  const rear = new THREE.DirectionalLight(hueColor(hue + 330), 0.35);
  rear.position.set(-3, 6, -10);
  return [key, front, rear, new THREE.AmbientLight(0xffffff, 0.12)];
}

function updateLink() {
  const url = new URL(location.href);
  for (const id of ['seed', 'palette', 'shape', 'view']) url.searchParams.set(id, element(id).value);
  history.replaceState(null, '', url);
  element('permalink').href = url.href;
}

function start() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.setAttribute('aria-label', 'Synchronized geometry lighting experiments');
  container.prepend(renderer.domElement);
  const camera = new THREE.OrthographicCamera(-9, 9, 9, -9, 0.1, 100);
  camera.position.set(8.6, 5.3, 12.2);
  const controls = new OrbitControls(camera, container);
  controls.enablePan = false;
  controls.minZoom = 0.5;
  controls.maxZoom = 3;
  controls.update();
  const outerScene = new THREE.Scene();
  let specimens = [];
  let cube = null;
  let disposed = false;

  function releaseScenes() {
    if (cube) {
      outerScene.remove(cube);
      for (const face of cube.children) {
        face.material.dispose();
        face.geometry.dispose();
      }
      cube = null;
    }
    for (const { scene } of specimens) scene.dispose();
    specimens = [];
  }

  function render() {
    if (disposed || !cube) return;
    const bounds = container.getBoundingClientRect();
    renderer.setScissorTest(false);
    renderer.clear();
    const selected = element('view').value;
    for (const [mode, view] of views.entries()) {
      const rect = view.getBoundingClientRect();
      // One set of geometry, materials, and targets is reused by every card.
      // Only the lights change, so a lucky random draw cannot favor one rig.
      for (const specimen of specimens) {
        for (const light of specimen.activeLights) specimen.scene.remove(light);
        specimen.activeLights = specimen.rigs[mode];
        specimen.scene.add(...specimen.activeLights);
      }
      const halfHeight = selected === 'cube' ? 9 : 7;
      camera.left = -halfHeight * rect.width / rect.height;
      camera.right = -camera.left;
      camera.top = halfHeight;
      camera.bottom = -halfHeight;
      camera.updateProjectionMatrix();
      renderer.setScissorTest(false);
      if (selected === 'cube') renderPortals(outerScene, camera, renderer);
      renderer.setViewport(rect.left - bounds.left, bounds.bottom - rect.bottom, rect.width, rect.height);
      renderer.setScissor(rect.left - bounds.left, bounds.bottom - rect.bottom, rect.width, rect.height);
      renderer.setScissorTest(true);
      renderer.render(selected === 'cube' ? outerScene : specimens[Number(selected)].scene, camera);
    }
    renderer.setScissorTest(false);
  }

  function resize() {
    renderer.setSize(container.clientWidth, container.clientHeight, false);
    render();
  }

  function rebuild() {
    if (!element('seed').reportValidity()) return;
    releaseScenes();
    const seed = Number(element('seed').value) >>> 0;
    element('seed').value = String(seed);
    const random = randomSequence(seed);
    const shapes = [...RandomGeometryScene.geometryTypes];
    for (let i = shapes.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [shapes[i], shapes[j]] = [shapes[j], shapes[i]];
    }
    const palette = element('palette').value;
    const opening = [
      [137, 80],
      [350, 53],
      [219, 330]
    ];
    const descriptions = [];
    for (let index = 0; index < 6; index++) {
      let roomHue = Math.floor(random() * 360);
      let subjectHue = (roomHue + 120 + Math.floor(random() * 60)) % 360;
      const accentHue = Math.floor(random() * 360);
      if (palette === 'sweep') {
        roomHue = (index * 60 + seed % 60) % 360;
        subjectHue = (roomHue + 180) % 360;
      } else if (palette === 'opening') {
        [roomHue, subjectHue] = opening[index % opening.length];
      }
      const geometryType = shapeSelect.value === 'mixed' ? shapes[index] : shapeSelect.value;
      const scene = new RandomGeometryScene({ size: 5, geometryType });
      const room = scene.children.find(child => child.isMesh && child.material.side === THREE.BackSide);
      const subject = scene.children.find(child => child.isMesh && child.material.side === THREE.FrontSide);
      room.material.color.setStyle(`hsl(${roomHue}, 100%, 60%)`);
      subject.material.color.setStyle(`hsl(${subjectHue}, 100%, 60%)`);
      scene.userData.portalRenderTargetOptions = {
        resolution_width: 512,
        resolution_height: 512,
        antialias: false
      };
      const activeLights = scene.children.filter(child => child.isLight);
      // Preserve the old white-light reference after the homepage cutover.
      const baseline = [
        pointLight(0xffffff, 600, 15, 3, 0),
        pointLight(0x000fff, 30, 1, 12, 0),
        new THREE.AmbientLight(0xffffff, 0.2),
        pointLight(0xffffff, 200, -15, 3, -10)
      ];
      specimens.push({
        scene,
        activeLights,
        rigs: [baseline, accentRig(240, false, true), accentRig(roomHue, false),
          accentRig(accentHue, false), randomAccentRig(accentHue),
          accentRig(240, true, true), createBackgroundGeometryLights(room.material.color)
        ]
      });
      const item = document.createElement('li');
      item.append(`${geometryType}: `);
      for (const [label, hue] of [
          ['room', roomHue],
          ['shape', subjectHue],
          ['random light', accentHue]
        ]) {
        const swatch = document.createElement('span');
        swatch.className = 'swatch';
        swatch.style.backgroundColor = `hsl(${hue}, 100%, 60%)`;
        item.append(swatch, `${label} ${hue}° `);
      }
      descriptions.push(item);
    }
    element('palettes').replaceChildren(...descriptions);
    cube = new CubePortalLayout(specimens.map(specimen => specimen.scene), camera, renderer, { size: 10 });
    outerScene.add(cube);
    updateLink();
    status.textContent = `Seed ${seed} · six matched scenes · drag to compare every angle. Homepage uses restrained background + neutral fill.`;
    resize();
  }

  for (const id of ['seed', 'palette', 'shape']) element(id).addEventListener('change', rebuild);
  element('reroll').addEventListener('click', () => {
    element('seed').value = String((Number(element('seed').value) + 1) >>> 0);
    rebuild();
  });
  element('view').addEventListener('change', () => {
    updateLink();
    render();
  });
  for (const id of ['front', 'angled']) {
    element(id).addEventListener('click', () => {
      camera.position.set(...(id === 'front' ? [0, 0, 17] : [8.6, 5.3, 12.2]));
      camera.zoom = 1;
      controls.target.set(0, 0, 0);
      controls.update();
      render();
    });
  }
  controls.addEventListener('change', render);
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  window.addEventListener('pagehide', event => {
    if (event.persisted) return;
    disposed = true;
    observer.disconnect();
    controls.dispose();
    releaseScenes();
    renderer.dispose();
  });
  rebuild();
}

try {
  start();
} catch (error) {
  status.dataset.error = 'true';
  status.textContent = `Comparison could not load: ${error.message}`;
  console.error(error);
}
