import { RandomGeometryScene } from './scenes/RandomGeometryScene.js';
import { BoxGeometryScene } from './scenes/BoxGeometryScene.js';
import { CornellBoxScene } from './scenes/CornellBoxScene.js';
import { TorusKnotScene } from './scenes/TorusKnotScene.js';
import { GaussianSplatScene } from './scenes/GaussianSplatScene.js';
import { getCornellVariant } from './scenes/CornellVariants.js';

const CORNELL_STAGE_ORDER = ['cornell-box', 'cornell-box-2', 'cornell-box-3', 'cornell-box-4', 'cornell-box-5'];

// Keep scene construction and GPU preparation out of the gesture/render call stack.
function waitForIdle() {
  return new Promise(resolve => {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(resolve, { timeout: 500 });
    } else {
      setTimeout(resolve, 0);
    }
  });
}

/**
 * Represents a single act in the scene playbook.
 * An act defines:
 * - What type of scenes to generate
 * - Fresh side reveals required within a rolling time window
 */
class SceneAct {
  constructor(actType, options = {}) {
    this.actType = actType; // 'initial', 'colorful_geo', 'cornell-box', 'knots', 'gsplat'

    // Require a short, fast burst rather than sustained face-to-face browsing.
    this.reveal_count = 6;
    this.reveal_window = 1500; // milliseconds

    // Configuration for scene generation
    this.sceneConfigs = options.sceneConfigs || [];
    this.geometryType = options.geometryType;
    this.knotParameters = options.knotParameters;
  }

  /**
   * Generate a scene for the given side index
   */
  generateScene(sideIndex, generationIndex = 0, variant = 'cornell-box') {
    switch (this.actType) {
      case 'initial': {
        // Use specific configuration for each side
        const config = this.sceneConfigs[sideIndex];
        if (!config) return new RandomGeometryScene({ 'size': 5 });

        if (config.type === 'box') {
          return new BoxGeometryScene(config.params);
        } else {
          return new RandomGeometryScene(config.params);
        }
      }

      case 'colorful_geo':
        return new RandomGeometryScene({ size: 5, geometryType: this.geometryType });

      case 'knots': {
        // Independent squared uniform samples favor low values for both windings.
        const p = this.knotParameters?.p ??
          (generationIndex === 0 ? 2 : 1 + Math.floor(7 * Math.random() ** 2));
        const q = this.knotParameters?.q ??
          (generationIndex === 0 ? 3 : 1 + Math.floor(7 * Math.random() ** 2));
        return new TorusKnotScene({ size: 5, p, q });
      }

      case 'cornell-box':
        return new CornellBoxScene({ size: 5, variant });

      case 'gsplat':
        return new GaussianSplatScene({ size: 5 });

      default:
        return new RandomGeometryScene({ 'size': 5 });
    }
  }
}

/**
 * Generator class that manages the sequence of scene acts for the cube.
 * Progresses when enough fresh side scenes are revealed within the time window.
 */
class CubePlaybook {
  constructor(params = new URLSearchParams()) {
    const requestedScene = params.get('scene') || '';
    const cornellNumber = /^cornell-box(3b|[1-5])$/.exec(requestedScene)?.[1];
    const selection = cornellNumber ? 'cornell-box' : requestedScene;
    const [sceneType, geometryType, extra] = selection.split('.');
    const validSelection = (sceneType === 'colorful_geo' &&
      (geometryType === undefined || RandomGeometryScene.geometryTypes.includes(geometryType)) &&
      extra === undefined) || selection === 'cornell-box' || selection === 'knots' || selection === 'gsplat';
    this.sceneOverride = validSelection ? sceneType : null;
    this.cornellVariantOverride = this.sceneOverride === 'cornell-box' ?
      getCornellVariant(cornellNumber === '3b' ? 'cornell-box-3b' :
        cornellNumber ? CORNELL_STAGE_ORDER[Number(cornellNumber) - 1] : params.get('variant') ?? undefined).id : null;
    this.nextCornellIndex = 0;

    let knotParameters;
    if (this.sceneOverride === 'knots' && (params.has('p') || params.has('q'))) {
      const parameter = (name, fallback) => {
        const value = Number(params.get(name));
        return Number.isSafeInteger(value) && value > 0 ? value : fallback;
      };
      knotParameters = { p: parameter('p', 2), q: parameter('q', 3) };
    }
    // Define the schedule of acts
    this.schedule = [
      // Act 1: Initial colored box scenes
      new SceneAct('initial', {
        sceneConfigs: [
          { type: 'box', params: { 'size': 5, 'room_hue': 137, 'geo_hue': 80 } }, // 0: Right (Green)
          { type: 'random', params: { 'size': 5 } }, // 1: Left
          { type: 'box', params: { 'size': 5, 'room_hue': 350, 'geo_hue': 53 } }, // 2: Top (Red)
          { type: 'random', params: { 'size': 5 } }, // 3: Bottom
          { type: 'box', params: { 'size': 5, 'room_hue': 219, 'geo_hue': 330 } }, // 4: Front (Blue)
          { type: 'random', params: { 'size': 5 } } // 5: Back
        ]
      }),

      // The opening geometry stage advances directly to Cornell.
      new SceneAct('cornell-box'),
      new SceneAct('knots'),
      // Later cycles use random geometry instead of the opening face configuration.
      new SceneAct('colorful_geo')
    ];
    // Gaussian splats are test-only: explicit URL previews, never normal rotation.
    if (this.sceneOverride) {
      this.schedule = [new SceneAct(this.sceneOverride, {
        geometryType,
        knotParameters
      })];
    }

    // Current act tracking
    this.currentActIndex = 0;
    this.stageCooldownUntil = 0;
    this.currentPool = this.createPool(0);
    this.nextAct = null;
    this.preparationTask = null;
    this.preparationStarted = false;
    this.disposed = false;

    // Metrics for current act
    this.sidesGenerated = 0;
    this.pendingSideReveals = Array(6).fill(false);
    this.sideActIndices = Array(6).fill(-1);
    this.revealTimes = [];
  }

  createPool(index) {
    let variant = null;
    if (this.schedule[index].actType === 'cornell-box') {
      // Reserve the visit's variant before preload; all faces and spares share it.
      variant = this.cornellVariantOverride ?? CORNELL_STAGE_ORDER[this.nextCornellIndex];
      if (!this.cornellVariantOverride) {
        this.nextCornellIndex = (this.nextCornellIndex + 1) % CORNELL_STAGE_ORDER.length;
      }
    }
    return {
      index,
      variant,
      scenes: Array(6).fill(null),
      generated: 0,
      assets: null,
      assetsReady: false,
      error: null,
      cancelled: false
    };
  }

  async prepareActAssets(pool) {
    if (pool.cancelled || this.disposed || pool.assetsReady) return;
    const actType = this.schedule[pool.index].actType;
    if (actType === 'knots') await TorusKnotScene.preloadAssets();
    if (actType === 'cornell-box' || actType === 'gsplat') {
      const assets = pool.assets ??= actType === 'cornell-box' ?
        CornellBoxScene.retainAssets(pool.variant) : GaussianSplatScene.retainAssets();
      try {
        await assets.ready;
      } catch (error) {
        if (pool.assets === assets) {
          pool.assets = null;
          assets.release();
        }
        throw error;
      }
    }
    if (!pool.cancelled && !this.disposed) pool.assetsReady = true;
  }

  /**
   * Own initial scenes until all loading, interaction setup and GPU preparation
   * succeeds. The callback builds the private portal; nothing may render yet.
   */
  async initialize(prepareInitialScenes, prepareScene, onPreparationError) {
    this.prepareScene = prepareScene;
    this.onPreparationError = onPreparationError;
    const scenes = [];
    const requireActive = () => {
      if (this.disposed) throw new Error('Cube scene preparation was cancelled');
    };
    try {
      requireActive();
      // Fetch the upcoming family while opening geometry is being prepared.
      this.createNextAct();
      const nextAssets = this.nextAct && this.prepareActAssets(this.nextAct).catch(error => {
        this.nextAct.error = error;
        this.reportPreparationError(this.nextAct, error);
      });
      await this.prepareActAssets(this.currentPool);
      requireActive();
      const count = this.sceneOverride === 'cornell-box' ? 1 : 6;
      for (let side = 0; side < count; side++) {
        await waitForIdle();
        requireActive();
        const scene = this.getCurrentAct().generateScene(side, this.currentPool.generated++, this.currentPool.variant);
        scenes.push(scene);
        await scene.ready;
        requireActive();
        if (scene.isReady === false) throw new Error(`Could not load ${this.getCurrentAct().actType}`);
      }
      // The Cornell preview is one room viewed through six faces, not six rooms.
      if (count === 1)
        while (scenes.length < 6) scenes.push(scenes[0]);
      await prepareInitialScenes(scenes);
      requireActive();
      for (let side = 0; side < 6; side++) this.assignSide(side);
      await nextAssets;
      requireActive();
      // No first-use model/shader work may compete with the opening turn or
      // an immediate drag into Cornell. Fill both pools before publication.
      if (this.sceneOverride !== 'cornell-box') {
        this.preparationStarted = true;
        await this.schedulePreparation();
      }
      requireActive();
      return scenes;
    } catch (error) {
      for (const scene of new Set(scenes)) scene.dispose?.();
      this.dispose();
      throw error;
    }
  }

  assignSide(sideIndex) {
    this.pendingSideReveals[sideIndex] = true;
    this.sideActIndices[sideIndex] = this.currentActIndex;
    this.sidesGenerated++;
  }

  /**
   * Transfer ownership of a fully prepared scene, or keep the installed face.
   * Per-side slots preserve the initial act's face-specific configurations.
   */
  getSceneForSide(sideIndex) {
    const slot = this.getCurrentAct().actType === 'initial' ? sideIndex :
      this.currentPool.scenes.findIndex(Boolean);
    const scene = this.currentPool.scenes[slot];
    if (!scene) return null;
    this.currentPool.scenes[slot] = null;
    this.assignSide(sideIndex);
    this.schedulePreparation();
    return scene;
  }

  needsSceneForSide(sideIndex) {
    return this.sideActIndices[sideIndex] !== this.currentActIndex;
  }

  recordSideShown(sideIndex, scene) {
    if (!this.pendingSideReveals[sideIndex] || scene.isReady === false) return;
    this.pendingSideReveals[sideIndex] = false;
    const now = performance.now();
    this.pruneReveals(now);
    this.revealTimes.push(now);
    // Only the most recent required reveals can affect completion.
    if (this.revealTimes.length > this.getCurrentAct().reveal_count) this.revealTimes.shift();
  }

  /**
   * Get the current active act
   */
  getCurrentAct() {
    return this.schedule[this.currentActIndex];
  }

  createNextAct() {
    if (this.sceneOverride || this.nextAct) return;
    const index = this.currentActIndex + 1 < this.schedule.length ? this.currentActIndex + 1 : 1;
    this.nextAct = this.createPool(index);
  }

  poolNeedsPreparation(pool) {
    return pool && !pool.cancelled && !pool.error && pool.scenes.includes(null);
  }

  schedulePreparation() {
    if (!this.preparationStarted || this.disposed) return;
    if (this.preparationTask) return this.preparationTask;
    // The worker handles individual failures; this final handler also contains
    // unexpected scheduler errors instead of creating an unhandled rejection.
    this.preparationTask = this.replenishScenes().catch(error => {
      this.currentPool.error = error;
      this.reportPreparationError(this.currentPool, error);
    }).finally(() => {
      this.preparationTask = null;
    });
    return this.preparationTask;
  }

  async replenishScenes() {
    while (!this.disposed) {
      // At most six current spares, six next-act spares and one in-flight scene.
      const current = this.poolNeedsPreparation(this.currentPool) ? this.currentPool : null;
      const next = this.poolNeedsPreparation(this.nextAct) ? this.nextAct : null;
      // Share turns so rapid replacement cannot starve next-act preparation.
      const pool = current && (this.lastPreparationPool !== current || !next) ? current : next;
      if (!pool) return;
      this.lastPreparationPool = pool;
      const side = pool.scenes.indexOf(null);
      const isCurrent = () => !this.disposed && !pool.cancelled &&
        (pool === this.currentPool || pool === this.nextAct);
      let scene = null;
      try {
        await waitForIdle();
        if (!isCurrent()) continue;
        await this.prepareActAssets(pool);
        if (!isCurrent()) continue;
        scene = this.schedule[pool.index].generateScene(side, pool.generated++, pool.variant);
        await scene.ready;
        if (!isCurrent()) continue;
        if (scene.isReady === false) throw new Error(`Could not load ${this.schedule[pool.index].actType}`);
        await this.prepareScene(scene, side, isCurrent);
        if (!isCurrent()) continue;
        pool.scenes[side] = scene;
        scene = null;
      } catch (error) {
        if (isCurrent()) {
          pool.error = error;
          this.reportPreparationError(pool, error);
        }
      } finally {
        scene?.dispose?.();
      }
    }
  }

  reportPreparationError(pool, error) {
    console.error(`Error preparing ${this.schedule[pool.index].actType} cube scenes:`, error);
    this.onPreparationError?.(error, this.schedule[pool.index].actType);
  }

  discardPool(pool) {
    if (!pool) return;
    pool.cancelled = true;
    for (const scene of pool.scenes) scene?.dispose?.();
    pool.scenes.fill(null);
    pool.assets?.release();
    pool.assets = null;
    pool.assetsReady = false;
  }

  dispose() {
    this.disposed = true;
    this.discardPool(this.currentPool);
    this.discardPool(this.nextAct);
  }

  /**
   * Discard reveals outside the rolling window, including while the cube is idle.
   */
  pruneReveals(now = performance.now()) {
    const cutoff = now - this.getCurrentAct().reveal_window;
    while (this.revealTimes.length && this.revealTimes[0] < cutoff) this.revealTimes.shift();
  }

  /**
   * Require fresh, loaded side scenes shown within the rolling time window.
   */
  isActComplete() {
    const now = performance.now();
    this.pruneReveals(now);
    return !this.sceneOverride && now >= this.stageCooldownUntil &&
      this.revealTimes.length >= this.getCurrentAct().reveal_count;
  }

  /**
   * Move to the next act in the schedule
   */
  moveToNextAct() {
    if (!this.isActComplete() || !this.nextAct || this.nextAct.error) return false;
    this.discardPool(this.currentPool);
    this.currentActIndex = this.nextAct.index;
    this.currentPool = this.nextAct;
    this.nextAct = null;

    // Reset metrics for new act
    this.stageCooldownUntil = performance.now() + 5000;
    this.sidesGenerated = 0;
    this.revealTimes.length = 0;
    // Old assignments must not count as fresh reveals, even after a full cycle.
    this.pendingSideReveals.fill(false);
    this.sideActIndices.fill(-1);
    this.createNextAct();
    this.schedulePreparation();

    console.log('Moving to act:', this.currentActIndex, 'Type:', this.getCurrentAct().actType);
    return true;
  }

  /**
   * Get current act information (for debugging)
   */
  getActInfo() {
    const currentAct = this.getCurrentAct();
    this.pruneReveals();

    return {
      actIndex: this.currentActIndex,
      actType: currentAct.actType,
      variant: this.currentPool.variant,
      sidesGenerated: this.sidesGenerated,
      recentReveals: this.revealTimes.length,
      scenesPrepared: this.currentPool.scenes.filter(Boolean).length,
      preparationError: this.currentPool.error?.message ?? null,
      nextAct: this.nextAct ? {
        actType: this.schedule[this.nextAct.index].actType,
        variant: this.nextAct.variant,
        status: this.nextAct.error ? 'error' : this.nextAct.scenes.every(Boolean) ? 'ready' : 'loading',
        scenesPrepared: this.nextAct.scenes.filter(Boolean).length,
        error: this.nextAct.error?.message ?? null
      } : null,
      requirements: {
        reveal_count: currentAct.reveal_count,
        reveal_window: currentAct.reveal_window
      },
      progress: {
        reveals: (this.revealTimes.length / currentAct.reveal_count * 100).toFixed(1) + '%'
      }
    };
  }
}

export { SceneAct, CubePlaybook };
