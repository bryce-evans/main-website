import * as THREE from 'three';
import { GLTFLoader } from '../../webgl-portals/modules/three.js/examples/jsm/loaders/GLTFLoader.js';
import { Line2 } from '../../webgl-portals/modules/three.js/examples/jsm/lines/Line2.js';
import { LineGeometry } from '../../webgl-portals/modules/three.js/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from '../../webgl-portals/modules/three.js/examples/jsm/lines/LineMaterial.js';

let cornellAsset;
let cornellData;

async function loadCornellModel() {
  const loader = new GLTFLoader();
  const url = new URL('../../webgl-portals/examples/rsc/models/cornell-box.glb', import.meta.url).href;
  try {
    return await loader.loadAsync(url);
  } catch (error) {
    const status = error.response?.status;
    // A dropped connection or temporary server failure must not poison the
    // shared model cache. Retry once; permanent HTTP/parse errors still surface.
    if (!(error instanceof TypeError) && status !== 408 && status !== 429 && !(status >= 500)) throw error;
    return loader.loadAsync(url);
  }
}

async function loadCornellPaths() {
  const url = new URL('../data/cornell-light-paths.json', import.meta.url);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load Cornell light paths: HTTP ${response.status}`);
  const paths = await response.json();
  return paths.map(({ points, rgb }) => ({
    points: points.map(point => new THREE.Vector3().fromArray(point)),
    rgb
  }));
}

class CornellBoxScene extends THREE.Scene {
  constructor(options = {}) {
    super(options);
    this.size = options.size || 5;
    this.isReady = false;
    this.disposed = false;
    this.paths = [];
    this.activePath = null;
    this.projectedPoint = new THREE.Vector3();
    this.endpointRaycaster = new THREE.Raycaster();
    this.portalHits = [];

    const geometry = new LineGeometry().setPositions(new Float32Array(15));
    geometry.instanceCount = 0;
    this.pathLine = new Line2(geometry, new LineMaterial({
      color: 0xffefa0,
      linewidth: 0.06,
      worldUnits: true,
      depthTest: true,
      depthWrite: false,
      toneMapped: false
    }));
    // Complementary depth tests split the same path at the actual room depth.
    this.occludedPathLine = new Line2(geometry, this.pathLine.material.clone());
    this.occludedPathLine.material.depthFunc = THREE.GreaterDepth;
    this.occludedPathLine.material.dashed = true;
    this.occludedPathLine.material.dashSize = 0.18;
    this.occludedPathLine.material.gapSize = 0.14;
    this.pathLine.computeLineDistances();
    for (const line of [this.pathLine, this.occludedPathLine]) {
      line.frustumCulled = false;
      line.renderOrder = 10;
      line.visible = false;
      line.raycast = () => {};
    }
    this.endpoint = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xffefa0, depthTest: false, depthWrite: false, toneMapped: false }));
    this.endpoint.renderOrder = 11;
    this.endpoint.visible = false;
    this.endpoint.raycast = () => {};
    this.add(this.pathLine, this.occludedPathLine, this.endpoint);

    this.ready = this.init();
  }

  async init() {
    // Share the immutable model geometry, texture, and light paths across faces.
    if (!cornellAsset) {
      cornellAsset = Promise.all([loadCornellModel(), loadCornellPaths()]).then(([gltf, paths]) => {
        const model = gltf.scene;
        // The GLB's emitter is above its opaque ceiling. Match its footprint
        // on the room-facing underside, leaving the exterior and baked paths intact.
        const emitter = new THREE.Mesh(
          new THREE.PlaneGeometry(2.39, 2.385),
          new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })
        );
        emitter.name = 'CeilingLightUnderside';
        emitter.rotation.x = Math.PI / 2;
        emitter.position.set(0.009, 4.966, -0.0315);
        model.add(emitter);
        cornellData = { model, paths };
        return cornellData;
      }).catch(error => {
        cornellAsset = null;
        throw error;
      });
    }
    const { model, paths } = cornellData || await cornellAsset;
    if (this.disposed) return;
    this.add(model.clone(true));
    this.paths = paths;
    this.updateMatrixWorld(true);
    this.isReady = true;
  }

  updatePointerHover(mouse, camera, portal) {
    let nearest = null;
    let distance = Infinity;
    for (const path of this.paths) {
      this.projectedPoint.copy(path.points[path.points.length - 1]).project(camera);
      if (this.projectedPoint.z < -1 || this.projectedPoint.z > 1) continue;
      const dx = (this.projectedPoint.x - mouse.x) * (camera.right - camera.left);
      const dy = (this.projectedPoint.y - mouse.y) * (camera.top - camera.bottom);
      const candidateDistance = dx * dx + dy * dy;
      if (candidateDistance >= distance) continue;
      // Keep the endpoint inside the hovered face, not clipped by its edge.
      this.endpointRaycaster.setFromCamera(this.projectedPoint, camera);
      this.portalHits.length = 0;
      this.endpointRaycaster.intersectObject(portal, false, this.portalHits);
      if (!this.portalHits.length) continue;
      distance = candidateDistance;
      nearest = path;
    }
    if (!nearest) {
      this.clearPointerHover();
      return null;
    }
    return this.showPath(nearest);
  }

  showPath(nearest) {
    if (nearest !== this.activePath) {
      const geometry = this.pathLine.geometry;
      const start = geometry.getAttribute('instanceStart');
      const end = geometry.getAttribute('instanceEnd');
      const distanceStart = geometry.getAttribute('instanceDistanceStart');
      const distanceEnd = geometry.getAttribute('instanceDistanceEnd');
      let distance = 0;
      for (let index = 0; index < nearest.points.length - 1; index++) {
        const a = nearest.points[index];
        const b = nearest.points[index + 1];
        start.setXYZ(index, a.x, a.y, a.z);
        end.setXYZ(index, b.x, b.y, b.z);
        distanceStart.setX(index, distance);
        distance += a.distanceTo(b);
        distanceEnd.setX(index, distance);
      }
      start.data.needsUpdate = true;
      distanceStart.data.needsUpdate = true;
      geometry.instanceCount = nearest.points.length - 1;
      this.endpoint.position.copy(nearest.points[nearest.points.length - 1]);
      this.activePath = nearest;
    }
    this.pathLine.visible = true;
    this.occludedPathLine.visible = true;
    this.endpoint.visible = true;
    return nearest;
  }

  beginWarmup() {
    const activePath = this.activePath;
    const pathVisible = this.pathLine.visible;
    const occludedVisible = this.occludedPathLine.visible;
    const endpointVisible = this.endpoint.visible;
    const instanceCount = this.pathLine.geometry.instanceCount;
    this.showPath(this.paths[0]);
    return () => {
      if (activePath) this.showPath(activePath);
      else this.clearPointerHover();
      this.pathLine.geometry.instanceCount = instanceCount;
      this.pathLine.visible = pathVisible;
      this.occludedPathLine.visible = occludedVisible;
      this.endpoint.visible = endpointVisible;
    };
  }

  clearPointerHover() {
    this.pathLine.visible = false;
    this.occludedPathLine.visible = false;
    this.endpoint.visible = false;
    this.activePath = null;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.isReady = false;
    this.clearPointerHover();
    this.paths = [];
    this.portalHits.length = 0;
    // Both lines share one geometry; the cached model and paths are borrowed.
    this.pathLine.geometry.dispose();
    this.pathLine.material.dispose();
    this.occludedPathLine.material.dispose();
    this.endpoint.geometry.dispose();
    this.endpoint.material.dispose();
  }
}

export { CornellBoxScene };
