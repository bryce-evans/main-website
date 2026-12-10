import * as THREE from 'three';
import { configureSceneRendering } from '../SceneRenderConfig.js';
import { SplatSculpt } from '../interactions/SplatSculpt.js';

const SOURCE_URL = '../../images/splats/cactus/scene.ply';
const renderConfig = Object.freeze({
  desktop: Object.freeze({ resolution: 1024, antialias: false }),
  mobile: Object.freeze({ resolution: 512, antialias: false })
});
let sharedAssets = null;

function discardAssets(asset) {
  if (asset.discarded) return;
  asset.discarded = true;
  if (sharedAssets === asset) sharedAssets = null;
  for (const spark of asset.renderers.values()) {
    spark.removeFromParent();
    spark.dispose();
  }
  asset.renderers.clear();
  asset.sculpt?.dispose();
  for (const mesh of asset.splats.children) mesh.dispose();
  asset.splats.clear();
  asset.splats.removeFromParent();
}

function createAssets() {
  const asset = {
    owners: 0,
    discarded: false,
    splats: new THREE.Group(),
    renderers: new Map(),
    SparkRenderer: null,
    sculpt: null,
    scale: null,
    ready: null
  };
  // PLY capture coordinates use Y-down/Z-forward; keep the cactus upright.
  asset.splats.rotation.x = Math.PI;
  // Load the renderer only when this family enters the preparation window.
  asset.ready = import('../../vendor/spark/2.4.0/spark.module.js').then(async ({ SplatMesh, SparkRenderer, dyno }) => {
    if (asset.discarded) return;
    asset.SparkRenderer = SparkRenderer;
    const mesh = new SplatMesh({
      url: new URL(SOURCE_URL, import.meta.url).href,
      raycastable: false,
      editable: false
    });
    try {
      await mesh.initialized;
      if (asset.discarded) {
        mesh.dispose();
        return;
      }
      // Fit once at load, including Gaussian extents. Orbiting never changes scale.
      const bounds = mesh.getBoundingBox(false);
      const extent = bounds.getSize(new THREE.Vector3());
      mesh.position.copy(bounds.getCenter(new THREE.Vector3())).negate();
      asset.scale = 1.6 / Math.max(extent.x, extent.y, extent.z);
      asset.sculpt = new SplatSculpt(mesh, bounds, dyno);
      asset.splats.add(mesh);
    } catch (error) {
      mesh.dispose();
      throw error;
    }
  }).catch(error => {
    discardAssets(asset);
    throw error;
  });
  return asset;
}

class GaussianSplatScene extends THREE.Scene {
  static retainAssets() {
    const asset = sharedAssets ??= createAssets();
    asset.owners++;
    let released = false;
    return {
      asset,
      ready: asset.ready,
      release() {
        if (released) return;
        released = true;
        if (--asset.owners === 0) discardAssets(asset);
      }
    };
  }

  constructor({ size = 5 } = {}) {
    super();
    this.name = 'Cactus Gaussian splat';
    this.size = size;
    this.isReady = false;
    this.disposed = false;
    configureSceneRendering(this, renderConfig);
    this.lease = GaussianSplatScene.retainAssets();
    this.ready = this.lease.ready.then(() => {
      if (!this.disposed) this.isReady = true;
    });
  }

  attachRenderer(renderer) {
    const asset = this.lease.asset;
    let spark = asset.renderers.get(renderer);
    if (!spark) {
      spark = new asset.SparkRenderer({ renderer, sortRadial: false, enableLod: false });
      // The brush picks perturbed centers, never raycasts the authored capture.
      spark.raycast = () => {};
      asset.renderers.set(renderer, spark);
    }
    // Every assignment shows the same scan. Share its decoded/GPU data and sort
    // worker instead of allocating them again for six faces and six spares.
    // Reparent only: PortalRenderer remains the sole owner of portal draws.
    if (asset.splats.parent !== this) this.add(asset.splats);
    if (spark.parent !== this) this.add(spark);
    asset.splats.scale.setScalar(this.size * asset.scale);
    asset.splats.updateMatrixWorld(true);
    return spark;
  }

  async prepareRenderer(renderer, camera, target) {
    const spark = this.attachRenderer(renderer);
    spark.renderSize.set(target.width, target.height);
    await spark.update({ scene: this, camera });
  }

  onBeforeRender(renderer) {
    if (this.isReady && !this.disposed) this.attachRenderer(renderer);
  }

  updatePointerHover(pointer, camera) {
    if (!this.isReady || this.disposed) return;
    this.lease.asset.sculpt.brush(pointer, camera);
  }

  clearPointerHover() {
    this.lease?.asset.sculpt?.clearPointer();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.isReady = false;
    this.clear();
    this.lease.release();
    this.lease = null;
  }
}

export { GaussianSplatScene };
