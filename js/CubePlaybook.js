import { RandomGeometryScene } from './scenes/RandomGeometryScene.js';
import { BoxGeometryScene } from './scenes/BoxGeometryScene.js';
import { CornellBoxScene } from './scenes/CornellBoxScene.js';
import { TorusKnotScene } from './scenes/TorusKnotScene.js';
import { GaussianSplatScene } from './scenes/GaussianSplatScene.js';
import { getCornellVariant } from './scenes/CornellVariants.js';

const CORNELL_STAGE_ORDER = ['cornell-box', 'cornell-box-2', 'cornell-box-3b', 'cornell-box-5'];
const STAGE_COOKIE = 'cube_last_stage';

function readLastStage() {
  try {
    const value = document.cookie.split('; ').find(cookie => cookie.startsWith(`${STAGE_COOKIE}=`))?.slice(STAGE_COOKIE.length + 1);
    if (!/^\d+$/.test(value ?? '')) return undefined;
    const index = Number(value);
    // Leave room for both the return visit and its upcoming prepared stage.
    return Number.isSafeInteger(index) && index < Number.MAX_SAFE_INTEGER - 1 ? index : undefined;
  } catch {
    // Storage is optional; blocked cookies retain the first-visit opening.
    return undefined;
  }
}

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
    this.actType = actType; // 'colorful_geo', 'cornell-box', 'knots', 'gsplat'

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
  generateScene(sideIndex, generationIndex = 0, variant = 'cornell-box', rotationClock) {
    switch (this.actType) {
      case 'colorful_geo': {
        // Preserve the authored opening; hidden-face replacements stay random.
        const config = generationIndex < 6 ? this.sceneConfigs[sideIndex] : undefined;
        if (!config) return new RandomGeometryScene({ size: 5, geometryType: this.geometryType });

        if (config.type === 'box') {
          return new BoxGeometryScene(config.params);
        } else {
          return new RandomGeometryScene(config.params);
        }
      }

      case 'knots': {
        // Only the first six assignments use the authored trio; spares stay random.
        const config = generationIndex < 6 ? this.sceneConfigs[sideIndex] : undefined;
        // Independent squared uniform samples favor low values for both windings.
        const p = this.knotParameters?.p ??
          (config ? 3 : 1 + Math.floor(7 * Math.random() ** 2));
        const q = this.knotParameters?.q ??
          (config ? 5 : 1 + Math.floor(7 * Math.random() ** 2));
        return new TorusKnotScene({ size: 5, ...config, p, q, rotationClock });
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
      getCornellVariant(cornellNumber ?
        (cornellNumber === '1' ? 'cornell-box' : `cornell-box-${cornellNumber}`) :
        params.get('variant') ?? undefined).id : null;

    let knotParameters;
    if (this.sceneOverride === 'knots' && (params.has('p') || params.has('q'))) {
      const parameter = (name, fallback) => {
        const value = Number(params.get(name));
        return Number.isSafeInteger(value) && value > 0 ? value : fallback;
      };
      knotParameters = { p: parameter('p', 2), q: parameter('q', 3) };
    }
    const geometrySceneConfigs = [
      { type: 'box', params: { 'size': 5, 'room_hue': 137, 'geo_hue': 80 } }, // 0: Right (Green)
      { type: 'random', params: { 'size': 5 } }, // 1: Left
      { type: 'box', params: { 'size': 5, 'room_hue': 350, 'geo_hue': 53 } }, // 2: Top (Red)
      { type: 'random', params: { 'size': 5 } }, // 3: Bottom
      { type: 'box', params: { 'size': 5, 'room_hue': 219, 'geo_hue': 330 } }, // 4: Front (Blue)
      { type: 'random', params: { 'size': 5 } } // 5: Back
    ];
    const knotSceneConfigs = [
      { metalColor: 0x181818, environment: 'studio-small-09', backgroundRotation: [0, Math.PI, 0], ballColors: Array(6).fill(0xe4e1dc) }, // 0: Screen right
      null,
      { metalColor: 0xd88757, environment: 'venice-sunset', backgroundRotation: [0, Math.PI, -0.35], ballColors: Array(6).fill(0xc38b86) }, // 2: Top
      null,
      { metalColor: 0xffd36a, environment: 'studio-small-09', ballColors: Array(6).fill(0xd88757) }, // 4: Screen left, dark studio
      null
    ];
    // Remainders: 0 = knots, 1 = geometry, 2 = Cornell. Start at 1 so the
    // authored opening still leads directly to Cornell, then knots.
    this.schedule = [
      new SceneAct('knots', { sceneConfigs: knotSceneConfigs }),
      new SceneAct('colorful_geo', { sceneConfigs: geometrySceneConfigs }),
      new SceneAct('cornell-box')
    ];
    // Gaussian splats are test-only: explicit URL previews, never normal rotation.
    if (this.sceneOverride) {
      this.schedule = [new SceneAct(this.sceneOverride, {
        sceneConfigs: this.sceneOverride === 'knots' ? knotSceneConfigs : undefined,
        geometryType,
        knotParameters
      })];
    }

    // Keep the full visit index: the remainder selects the stage, while the
    // integer quotient selects its cycle (and therefore its Cornell variant).
    const lastStage = this.sceneOverride ? undefined : readLastStage();
    this.stageIndex = this.sceneOverride ? 0 : lastStage === undefined ? 1 : lastStage + 1;
    this.rememberedStageIndex = null;
    this.stageCooldownUntil = Infinity;
    this.currentPool = this.createPool(this.stageIndex);
    this.nextAct = null;
    this.preparationTask = null;
    this.preparationStarted = false;
    this.disposed = false;

    // Metrics for current act
    this.sidesGenerated = 0;
    this.pendingSideReveals = Array(6).fill(false);
    this.sideStageIndices = Array(6).fill(-1);
    this.revealTimes = [];
  }

  createPool(stageIndex) {
    const act = this.schedule[stageIndex % this.schedule.length];
    const cycleIndex = Math.floor(stageIndex / this.schedule.length);
    // Derive the variant without advancing any state during preloading.
    const variant = act.actType === 'cornell-box' ?
      this.cornellVariantOverride ?? CORNELL_STAGE_ORDER[cycleIndex % CORNELL_STAGE_ORDER.length] : null;
    return {
      stageIndex,
      act,
      variant,
      rotationClock: act.actType === 'knots' ? { startTime: null } : undefined,
      scenes: Array(6).fill(null),
      generated: 0,
      assets: null,
      assetsLoading: null,
      assetsReady: false,
      error: null,
      cancelled: false
    };
  }

  async prepareActAssets(pool) {
    if (pool.cancelled || this.disposed || pool.assetsReady) return;
    const actType = pool.act.actType;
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
      await this.prepareActAssets(this.currentPool);
      requireActive();
      const count = this.sceneOverride === 'cornell-box' ? 1 : 6;
      for (let side = 0; side < count; side++) {
        await waitForIdle();
        requireActive();
        const scene = this.getCurrentAct().generateScene(side, this.currentPool.generated++,
          this.currentPool.variant, this.currentPool.rotationClock);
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
      return scenes;
    } catch (error) {
      for (const scene of new Set(scenes)) scene.dispose?.();
      this.dispose();
      throw error;
    }
  }

  // Called after the first displayed frame, not merely after GPU preparation.
  start(now = performance.now(), preparationReady = null) {
    if (this.preparationStarted || this.disposed) return;
    this.preparationStarted = true;
    this.preparationReady = preparationReady;
    this.stageCooldownUntil = now + 5000;
    this.rememberDisplayedStage();
    this.createNextAct();
    if (this.sceneOverride !== 'cornell-box') this.schedulePreparation();
  }

  rememberDisplayedStage() {
    if (this.sceneOverride || this.rememberedStageIndex === this.stageIndex) return;
    this.rememberedStageIndex = this.stageIndex;
    try {
      document.cookie = `${STAGE_COOKIE}=${this.stageIndex}; Max-Age=2592000; Path=/; SameSite=Lax` +
        (location.protocol === 'https:' ? '; Secure' : '');
    } catch {
      // A storage restriction must not interrupt rendering or progression.
    }
  }

  assignSide(sideIndex) {
    this.pendingSideReveals[sideIndex] = true;
    this.sideStageIndices[sideIndex] = this.stageIndex;
    this.sidesGenerated++;
  }

  /**
   * Transfer prepared replacements together, or leave the whole batch pending.
   * The first authored knot face takes the right/top/left opening as one group.
   * Initial page loads already assigned all six sides, so they skip this path.
   */
  getScenesForSide(sideIndex) {
    const act = this.getCurrentAct();
    const opening = act.actType === 'knots' && act.sceneConfigs[sideIndex] &&
      this.needsSceneForSide(sideIndex);
    const sides = opening ?
      act.sceneConfigs.flatMap((config, side) => config ? [side] : []) : [sideIndex];
    const slots = act.sceneConfigs.length ? sides : [this.currentPool.scenes.findIndex(Boolean)];
    if (slots.some(slot => !this.currentPool.scenes[slot])) return null;

    // A back face may have started animating before the opening trio arrives.
    if (opening) this.currentPool.rotationClock.startTime = null;
    const replacements = sides.map((side, index) => {
      const slot = slots[index];
      const scene = this.currentPool.scenes[slot];
      this.currentPool.scenes[slot] = null;
      this.assignSide(side);
      return { sideIndex: side, scene };
    });
    this.schedulePreparation();
    return replacements;
  }

  needsSceneForSide(sideIndex) {
    return this.sideStageIndices[sideIndex] !== this.stageIndex;
  }

  recordSideShown(sideIndex, scene) {
    if (!this.pendingSideReveals[sideIndex] || scene.isReady === false) return;
    if (this.sideStageIndices[sideIndex] === this.stageIndex) this.rememberDisplayedStage();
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
    return this.schedule[this.stageIndex % this.schedule.length];
  }

  createNextAct() {
    if (this.sceneOverride || this.nextAct) return;
    const pool = this.nextAct = this.createPool(this.stageIndex + 1);
    // Downloads start immediately after publication/promotion, independently of
    // current-stage spare construction. Only the immediately upcoming act loads.
    pool.assetsLoading = this.prepareActAssets(pool).catch(error => {
      if (pool.cancelled || this.disposed) return;
      pool.error = error;
      this.reportPreparationError(pool, error);
    });
  }

  poolNeedsPreparation(pool) {
    return pool && !pool.cancelled && !pool.error && pool.scenes.includes(null);
  }

  schedulePreparation() {
    if (!this.preparationStarted || this.disposed) return;
    if (this.preparationTask) return this.preparationTask;
    // The preparation loop handles individual failures; this final handler also contains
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
    // Downloads may overlap the intro, but scene construction and GPU uploads
    // share its main thread/context and must wait for the animation to finish.
    await this.preparationReady;
    while (!this.disposed) {
      // Round-robin six current spares and six scenes for the next stage only.
      const pools = [this.currentPool, this.nextAct];
      const start = pools.indexOf(this.lastPreparationPool) + 1;
      let pool = null;
      for (let offset = 0; offset < pools.length; offset++) {
        const candidate = pools[(start + offset) % pools.length];
        if (this.poolNeedsPreparation(candidate)) {
          pool = candidate;
          break;
        }
      }
      if (!pool) return;
      this.lastPreparationPool = pool;
      const side = pool.scenes.indexOf(null);
      const isCurrent = () => !this.disposed && !pool.cancelled && !pool.error &&
        (pool === this.currentPool || pool === this.nextAct);
      let scene = null;
      try {
        await waitForIdle();
        if (!isCurrent()) continue;
        await (pool.assetsLoading ?? this.prepareActAssets(pool));
        if (!isCurrent()) continue;
        scene = pool.act.generateScene(side, pool.generated++, pool.variant, pool.rotationClock);
        await scene.ready;
        if (!isCurrent()) continue;
        if (scene.isReady === false) throw new Error(`Could not load ${pool.act.actType}`);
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
    console.error(`Error preparing ${pool.act.actType} cube scenes:`, error);
    this.onPreparationError?.(error, pool.act.actType);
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
    return this.preparationStarted && !this.sceneOverride && now >= this.stageCooldownUntil &&
      this.revealTimes.length >= this.getCurrentAct().reveal_count;
  }

  /**
   * Move to the next act in the schedule
   */
  moveToNextAct() {
    if (!this.isActComplete() || !this.nextAct || this.nextAct.error ||
      !this.nextAct.scenes.every(Boolean)) return false;
    this.discardPool(this.currentPool);
    this.stageIndex = this.nextAct.stageIndex;
    this.currentPool = this.nextAct;
    this.nextAct = null;

    // Reset metrics for new act
    this.stageCooldownUntil = performance.now() + 5000;
    this.sidesGenerated = 0;
    this.revealTimes.length = 0;
    // Old assignments must not count as fresh reveals, even after a full cycle.
    this.pendingSideReveals.fill(false);
    this.sideStageIndices.fill(-1);
    this.createNextAct();
    this.schedulePreparation();

    console.log('Moving to stage:', this.stageIndex, 'Type:', this.getCurrentAct().actType);
    return true;
  }

  getPoolInfo(pool) {
    return pool ? {
      stageIndex: pool.stageIndex,
      stageSlot: pool.stageIndex % this.schedule.length,
      cycleIndex: Math.floor(pool.stageIndex / this.schedule.length),
      actType: pool.act.actType,
      variant: pool.variant,
      status: pool.error ? 'error' : pool.scenes.every(Boolean) ? 'ready' : 'loading',
      scenesPrepared: pool.scenes.filter(Boolean).length,
      error: pool.error?.message ?? null
    } : null;
  }

  /**
   * Get current act information (for debugging)
   */
  getActInfo() {
    const currentAct = this.getCurrentAct();
    this.pruneReveals();

    return {
      stageIndex: this.stageIndex,
      stageCount: this.schedule.length,
      stageSlot: this.stageIndex % this.schedule.length,
      cycleIndex: Math.floor(this.stageIndex / this.schedule.length),
      actType: currentAct.actType,
      variant: this.currentPool.variant,
      sidesGenerated: this.sidesGenerated,
      recentReveals: this.revealTimes.length,
      scenesPrepared: this.currentPool.scenes.filter(Boolean).length,
      preparationError: this.currentPool.error?.message ?? null,
      nextAct: this.getPoolInfo(this.nextAct),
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
