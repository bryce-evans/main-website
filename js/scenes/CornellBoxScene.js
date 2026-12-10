import * as THREE from 'three';
import { GLTFLoader } from '../../webgl-portals/modules/three.js/examples/jsm/loaders/GLTFLoader.js';
import { EXRLoader } from '../../webgl-portals/modules/three.js/examples/jsm/loaders/EXRLoader.js';
import { Line2 } from '../../webgl-portals/modules/three.js/examples/jsm/lines/Line2.js';
import { LineGeometry } from '../../webgl-portals/modules/three.js/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from '../../webgl-portals/modules/three.js/examples/jsm/lines/LineMaterial.js';
import { getCornellVariant } from './CornellVariants.js';
import { configureSceneRendering, DEFAULT_RENDER_CONFIG } from '../SceneRenderConfig.js';

const reflectiveRenderConfig = Object.freeze({
  desktop: DEFAULT_RENDER_CONFIG.desktop,
  mobile: Object.freeze({ resolution: 512, antialias: false })
});
const sphereRenderConfig = Object.freeze({
  desktop: DEFAULT_RENDER_CONFIG.desktop,
  mobile: Object.freeze({
    ...reflectiveRenderConfig.mobile,
    sphereSegments: 32,
    sphereRings: 16
  })
});
const mobileSphereSurfaces = new Set([
  'Floating glass sphere',
  'Rear left mirror sphere',
  'Forward right glass sphere'
]);

const cornellAssets = new Map();
const roomRotationY = Math.PI / 2;

async function loadCornellModel(variant) {
  const loader = new GLTFLoader();
  const url = variant.modelUrl;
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

async function loadCornellPaths(variant) {
  // Subsurface studies have no dataset: the surface tracer cannot model a BSSRDF.
  if (!variant.dataUrl) return null;
  const response = await fetch(variant.dataUrl);
  if (!response.ok) throw new Error(`Could not load Cornell light paths: HTTP ${response.status}`);
  const dataset = await response.json();
  if (dataset.version !== 2 || !Array.isArray(dataset.points) || !dataset.points.length ||
    !Number.isInteger(dataset.metadata?.maxBounces) || dataset.metadata.maxBounces < 0) {
    throw new Error('Cornell light paths require the version 2 sampled-point dataset');
  }
  let maxPathVertices = dataset.metadata.maxBounces + 2;
  const points = dataset.points.map(point => ({
    ...point,
    position: new THREE.Vector3().fromArray(point.position),
    normal: new THREE.Vector3().fromArray(point.normal),
    referenceView: point.referenceView ? {
      ...point.referenceView,
      cameraPosition: new THREE.Vector3().fromArray(point.referenceView.cameraPosition)
    } : null,
    paths: point.paths.map(path => {
      maxPathVertices = Math.max(maxPathVertices, path.points.length);
      return { ...path, points: path.points.map(vertex => new THREE.Vector3().fromArray(vertex)) };
    })
  }));
  return { points, metadata: dataset.metadata, maxPathVertices };
}

async function loadCornellEnvironment(variant) {
  // The original baked room intentionally has no reflection environment.
  if (!variant.environmentUrl) return null;
  // Keep the ceiling light above display white: dielectric Fresnel must act on
  // its actual radiance, not on a JPEG highlight already clipped to one.
  const texture = await new EXRLoader().loadAsync(variant.environmentUrl);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.LinearSRGBColorSpace;
  return texture;
}

function disposeCornellModel(model) {
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  const images = new Set();
  model.traverse(object => {
    if (object.geometry) geometries.add(object.geometry);
    if (object.material) {
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        materials.add(material);
      }
    }
  });
  for (const material of materials) {
    for (const value of Object.values(material)) {
      if (value?.isTexture) textures.add(value);
    }
    material.dispose();
  }
  for (const geometry of geometries) geometry.dispose();
  for (const texture of textures) {
    if (typeof ImageBitmap !== 'undefined' && texture.image instanceof ImageBitmap) images.add(texture.image);
    texture.dispose();
  }
  // GLTF image sources are package-owned; cloned textures can share one bitmap.
  for (const image of images) image.close();
}

function discardCornellAssets(asset) {
  if (asset.discarded) return;
  asset.discarded = true;
  // A failed or cancelled request must not evict a newer retry of this variant.
  if (cornellAssets.get(asset.id) === asset) cornellAssets.delete(asset.id);
  if (asset.model) disposeCornellModel(asset.model);
  asset.environment?.dispose();
  asset.model = null;
  asset.environment = null;
  asset.dataset = null;
  asset.data = null;
}

function loadCornellAssets(asset, variant) {
  // Each result is owned immediately, including results arriving after another
  // request fails. The aggregate promise never retains the loaded resources.
  return Promise.all([
    loadCornellModel(variant).then(gltf => {
      if (asset.discarded) disposeCornellModel(gltf.scene);
      else asset.model = gltf.scene;
    }),
    loadCornellPaths(variant).then(dataset => {
      if (!asset.discarded) asset.dataset = dataset;
    }),
    loadCornellEnvironment(variant).then(environment => {
      if (asset.discarded) environment?.dispose();
      else asset.environment = environment;
    })
  ]).then(() => {
    if (asset.discarded) return;
    const { model, dataset, environment } = asset;
    // The exported Blender geometry is cubic; browser placement is uniform.
    // Trace data retains its original physical coordinates. The GLB records
    // the geometry correction so receivers, normals and paths stay aligned.
    const bounds = new THREE.Box3().setFromObject(model);
    const size = bounds.getSize(new THREE.Vector3());
    const scale = 10 / size.x;
    const offset = bounds.getCenter(new THREE.Vector3()).multiplyScalar(-scale);
    const placement = new THREE.Matrix4().makeScale(scale, scale, scale);
    placement.setPosition(offset);
    // Put the opening on +X (the camera's right), rotating trace data with it.
    placement.premultiply(new THREE.Matrix4().makeRotationY(roomRotationY));
    model.applyMatrix4(placement);
    const traceScale = new THREE.Vector3().fromArray(model.userData.traceSourceToModelScale);
    const renderTransform = placement.clone().scale(traceScale);
    const normalTransform = new THREE.Matrix3().getNormalMatrix(renderTransform);
    for (const point of dataset?.points ?? []) {
      point.position.applyMatrix4(renderTransform);
      point.normal.applyMatrix3(normalTransform).normalize();
      point.referenceView?.cameraPosition.applyMatrix4(renderTransform);
      for (const path of point.paths) {
        for (const vertex of path.points) vertex.applyMatrix4(renderTransform);
      }
    }
    asset.data = { model, ...dataset, renderTransform, environment };
  }).catch(error => {
    discardCornellAssets(asset);
    throw error;
  });
}

class CornellBoxScene extends THREE.Scene {
  constructor(options = {}) {
    super(options);
    this.size = options.size || 5;
    const variant = getCornellVariant(options.variant);
    this.variant = variant.id;
    configureSceneRendering(this, this.variant === 'cornell-box-2' || this.variant === 'cornell-box-5' ?
      sphereRenderConfig :
      variant.environmentUrl ? reflectiveRenderConfig : DEFAULT_RENDER_CONFIG);
    this.isReady = false;
    this.disposed = false;
    this.points = [];
    this.activePoint = null;
    this.pathLines = [];
    this.model = null;
    this.mobileSphereGeometries = [];
    this.occluderTriangles = [];
    this.projectedPoint = new THREE.Vector3();
    this.endpointRaycaster = new THREE.Raycaster();
    this.portalNormal = new THREE.Vector3();
    this.frontNormal = new THREE.Vector3();
    this.triangleA = new THREE.Vector3();
    this.triangleB = new THREE.Vector3();
    this.triangleC = new THREE.Vector3();
    this.rayHit = new THREE.Vector3();
    this.endpoint = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xffefa0, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
    this.endpoint.renderOrder = 11;
    this.endpoint.visible = false;
    this.endpoint.raycast = () => {};
    this.add(this.endpoint);
    this.assets = CornellBoxScene.retainAssets(this.variant);
    this.ready = this.init();
  }

  static retainAssets(variantId = 'cornell-box') {
    const variant = getCornellVariant(variantId);
    let asset = cornellAssets.get(variant.id);
    if (!asset) {
      asset = {
        id: variant.id,
        owners: 0,
        discarded: false,
        model: null,
        dataset: null,
        environment: null,
        data: null,
        ready: null
      };
      cornellAssets.set(variant.id, asset);
      asset.ready = loadCornellAssets(asset, variant);
    }
    asset.owners++;
    // Pools and scenes each own one lease; release is safe during a pending load.
    return {
      get data() { return asset?.data; },
      ready: asset.ready,
      release() {
        if (!asset) return;
        if (--asset.owners === 0) discardCornellAssets(asset);
        asset = null;
      }
    };
  }

  async init() {
    const assets = this.assets;
    // A warmed package installs synchronously; never publish an unloaded face.
    if (!assets.data) await assets.ready;
    if (this.disposed) return;
    const { model, points = [], metadata = null, maxPathVertices, renderTransform, environment } = assets.data;
    this.model = model.clone(true);
    if (this.renderSettings.sphereSegments && this.renderSettings.sphereRings) {
      // Fit each sphere's exported local bounds; mesh transforms remain untouched.
      this.model.traverse(object => {
        if (!object.isMesh || !mobileSphereSurfaces.has(object.userData.surface)) return;
        const bounds = new THREE.Box3().setFromBufferAttribute(object.geometry.getAttribute('position'));
        const center = bounds.getCenter(new THREE.Vector3());
        const radius = bounds.getSize(new THREE.Vector3()).multiplyScalar(0.5);
        const geometry = new THREE.SphereGeometry(1,
          this.renderSettings.sphereSegments, this.renderSettings.sphereRings);
        // One transform avoids rounding twice when the exported center is offset.
        geometry.applyMatrix4(new THREE.Matrix4().makeScale(radius.x, radius.y, radius.z).setPosition(center));
        // Only this clone owns the replacement; cached GLB resources stay borrowed.
        this.mobileSphereGeometries.push(geometry);
        object.geometry = geometry;
      });
    }
    this.add(this.model);
    this.environment = environment;
    this.environmentRotation.y = roomRotationY;
    this.points = points;
    this.metadata = metadata;
    this.renderTransform = renderTransform;
    if (!points.length) {
      this.updateMatrixWorld(true);
      this.isReady = true;
      return;
    }
    for (const color of [0xffefa0, 0x82e6ff, 0xff9ed2, 0xa5f08b]) {
      const geometry = new LineGeometry().setPositions(new Float32Array(maxPathVertices * 3));
      geometry.instanceCount = 0;
      const solid = new Line2(geometry, new LineMaterial({
        color,
        linewidth: 0.045,
        worldUnits: true,
        // Transmission renders after opaque meshes regardless of renderOrder.
        // Draw overlays afterward, against the glass-written surface depth.
        transparent: true,
        depthTest: true,
        depthWrite: false,
        toneMapped: false
      }));
      // Complementary depth tests split each actual path at room/object depth.
      const occluded = new Line2(geometry, solid.material.clone());
      occluded.material.depthFunc = THREE.GreaterDepth;
      occluded.material.dashed = true;
      occluded.material.dashSize = 0.18;
      occluded.material.gapSize = 0.14;
      solid.computeLineDistances();
      for (const line of [solid, occluded]) {
        line.frustumCulled = false;
        line.renderOrder = 10;
        line.visible = false;
        line.raycast = () => {};
        this.add(line);
      }
      this.pathLines.push({ solid, occluded });
    }
    this.updateMatrixWorld(true);
    // Static, opaque model triangles only: exclude all overlay lines and markers.
    // Cache world vertices once so endpoint visibility needs no hit-object allocation.
    this.model.traverse(object => {
      if (!object.isMesh) return;
      const positions = object.geometry.getAttribute('position');
      const indices = object.geometry.index;
      const count = indices ? indices.count : positions.count;
      for (let index = 0; index < count; index++) {
        this.occluderTriangles.push(new THREE.Vector3()
          .fromBufferAttribute(positions, indices ? indices.getX(index) : index)
          .applyMatrix4(object.matrixWorld));
      }
    });
    this.isReady = true;
  }

  acceptsPointerHover(portal) {
    if (!this.isReady || !this.points.length) return false;
    // The isolated debug view has no portal; model depth still gates picking.
    if (!portal) return true;
    const normals = portal.geometry.getAttribute('normal');
    if (!normals) return false;
    this.portalNormal.fromBufferAttribute(normals, 0).transformDirection(portal.matrixWorld);
    this.frontNormal.set(0, 0, 1).transformDirection(this.renderTransform).transformDirection(this.matrixWorld);
    // Portal and scene use the same world camera; only the rotated opening picks.
    return this.portalNormal.dot(this.frontNormal) > 0.999;
  }

  rayHitsPortal(portal) {
    const positions = portal.geometry.getAttribute('position');
    const indices = portal.geometry.index;
    const count = indices ? indices.count : positions.count;
    for (let index = 0; index < count; index += 3) {
      this.triangleA.fromBufferAttribute(positions, indices ? indices.getX(index) : index)
        .applyMatrix4(portal.matrixWorld);
      this.triangleB.fromBufferAttribute(positions, indices ? indices.getX(index + 1) : index + 1)
        .applyMatrix4(portal.matrixWorld);
      this.triangleC.fromBufferAttribute(positions, indices ? indices.getX(index + 2) : index + 2)
        .applyMatrix4(portal.matrixWorld);
      if (this.endpointRaycaster.ray.intersectTriangle(
          this.triangleA, this.triangleB, this.triangleC, true, this.rayHit)) return true;
    }
    return false;
  }

  isEndpointVisible(point) {
    const ray = this.endpointRaycaster.ray;
    if (point.normal.dot(ray.direction) >= -0.00001) return false;
    // Let the endpoint's own surface hit pass, but not a nearer wall or block.
    const endpointDistance = ray.origin.distanceTo(point.position) - 0.002;
    const vertices = this.occluderTriangles;
    for (let index = 0; index < vertices.length; index += 3) {
      if (ray.intersectTriangle(vertices[index], vertices[index + 1], vertices[index + 2], false, this.rayHit) &&
        ray.origin.distanceTo(this.rayHit) < endpointDistance) return false;
    }
    return true;
  }

  updatePointerHover(mouse, camera, portal) {
    if (!this.acceptsPointerHover(portal)) {
      this.clearPointerHover();
      return null;
    }
    let nearest = null;
    let distance = Infinity;
    for (let index = 0; index < this.points.length; index++) {
      const point = this.points[index];
      this.projectedPoint.copy(point.position).project(camera);
      if (this.projectedPoint.z < -1 || this.projectedPoint.z > 1 ||
        Math.abs(this.projectedPoint.x) > 1 || Math.abs(this.projectedPoint.y) > 1) continue;
      const dx = (this.projectedPoint.x - mouse.x) * (camera.right - camera.left);
      const dy = (this.projectedPoint.y - mouse.y) * (camera.top - camera.bottom);
      const candidateDistance = dx * dx + dy * dy;
      if (candidateDistance >= distance) continue;
      this.endpointRaycaster.setFromCamera(this.projectedPoint, camera);
      if ((portal && !this.rayHitsPortal(portal)) || !this.isEndpointVisible(point)) continue;
      distance = candidateDistance;
      nearest = point;
    }
    if (!nearest) {
      this.clearPointerHover();
      return null;
    }
    return this.showPoint(nearest);
  }

  showPoint(point) {
    if (point !== this.activePoint) {
      for (let slot = 0; slot < this.pathLines.length; slot++) {
        const { solid, occluded } = this.pathLines[slot];
        const path = point.paths[slot];
        solid.visible = occluded.visible = !!path;
        const geometry = solid.geometry;
        geometry.instanceCount = path ? path.points.length - 1 : 0;
        if (!path) continue;
        const start = geometry.getAttribute('instanceStart');
        const end = geometry.getAttribute('instanceEnd');
        const distanceStart = geometry.getAttribute('instanceDistanceStart');
        const distanceEnd = geometry.getAttribute('instanceDistanceEnd');
        let distance = 0;
        for (let index = 0; index < path.points.length - 1; index++) {
          const a = path.points[index];
          const b = path.points[index + 1];
          start.setXYZ(index, a.x, a.y, a.z);
          end.setXYZ(index, b.x, b.y, b.z);
          distanceStart.setX(index, distance);
          distance += a.distanceTo(b);
          distanceEnd.setX(index, distance);
        }
        start.data.needsUpdate = true;
        distanceStart.data.needsUpdate = true;
      }
      this.endpoint.position.copy(point.position);
      this.activePoint = point;
    }
    this.endpoint.visible = true;
    return point;
  }

  beginWarmup() {
    // Baked-only studies have no receiver overlays to compile.
    if (!this.points.length) return;
    const activePoint = this.activePoint;
    const endpointVisible = this.endpoint.visible;
    const state = this.pathLines.map(({ solid, occluded }) => [solid.visible, occluded.visible, solid.geometry.instanceCount]);
    let sample = this.points[0];
    for (const point of this.points) {
      if (point.paths.length > sample.paths.length) sample = point;
    }
    this.showPoint(sample);
    // Compile both depth passes of every slot, even if this sample has no paths.
    for (const { solid, occluded } of this.pathLines) solid.visible = occluded.visible = true;
    return () => {
      if (activePoint) this.showPoint(activePoint);
      else this.clearPointerHover();
      this.pathLines.forEach(({ solid, occluded }, index) => {
        solid.visible = state[index][0];
        occluded.visible = state[index][1];
        solid.geometry.instanceCount = state[index][2];
      });
      this.endpoint.visible = endpointVisible;
    };
  }

  clearPointerHover() {
    for (let index = 0; index < this.pathLines.length; index++) {
      this.pathLines[index].solid.visible = false;
      this.pathLines[index].occluded.visible = false;
    }
    this.endpoint.visible = false;
    this.activePoint = null;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.isReady = false;
    this.clearPointerHover();
    this.points = [];
    this.occluderTriangles.length = 0;
    // Overlays are private; model resources stay borrowed until the final owner.
    for (const { solid, occluded } of this.pathLines) {
      solid.geometry.dispose();
      solid.material.dispose();
      occluded.material.dispose();
    }
    this.pathLines.length = 0;
    this.endpoint.geometry.dispose();
    this.endpoint.material.dispose();
    for (const geometry of this.mobileSphereGeometries) geometry.dispose();
    this.mobileSphereGeometries.length = 0;
    this.clear();
    this.model = null;
    this.environment = null;
    this.metadata = null;
    this.renderTransform = null;
    this.assets.release();
    this.assets = null;
  }
}

export { CornellBoxScene };
