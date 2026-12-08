import { RandomGeometryScene } from './scenes/RandomGeometryScene.js';
import { BoxGeometryScene } from './scenes/BoxGeometryScene.js';
import { CornellBoxScene } from './scenes/CornellBoxScene.js';
import { TorusKnotScene } from './scenes/TorusKnotScene.js';

/**
 * Represents a single act in the scene playbook.
 * An act defines:
 * - What type of scenes to generate
 * - Minimum requirements before moving to next act
 */
class SceneAct {
  constructor(actType, options = {}) {
    this.actType = actType; // 'initial', 'colorful_geo', 'cornell_box', 'knots'

    // Both minimums must pass before either maximum can complete an act.
    this.min_time = 8000; // milliseconds
    this.min_sides = 8; // scene generations, including the initial assignments
    this.max_time = 15000; // elapsed milliseconds from the first loaded display
    this.max_sides = 21;

    // Configuration for scene generation
    this.sceneConfigs = options.sceneConfigs || [];
    this.geometryType = options.geometryType;
    this.knotParameters = options.knotParameters;
  }

  /**
   * Generate a scene for the given side index
   */
  generateScene(sideIndex, generationIndex = 0) {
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

      case 'cornell_box':
        return new CornellBoxScene({ 'size': 5 });

      default:
        return new RandomGeometryScene({ 'size': 5 });
    }
  }
}

/**
 * Generator class that manages the sequence of scene acts for the cube.
 * Progresses once both minimums and either maximum are reached.
 */
class CubePlaybook {
  constructor(params = new URLSearchParams()) {
    const selection = params.get('scene') || '';
    const [sceneType, geometryType, extra] = selection.split('.');
    const validSelection = (sceneType === 'colorful_geo' &&
      (geometryType === undefined || RandomGeometryScene.geometryTypes.includes(geometryType)) &&
      extra === undefined) || selection === 'cornell_box' || selection === 'knots';
    this.sceneOverride = validSelection ? sceneType : null;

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

      // Act 2: Random geometry scenes
      new SceneAct('colorful_geo'),

      // Act 3: Cornell box scenes
      new SceneAct('cornell_box'),

      // Act 4: Only knots, with the same minimums and deadline as every act.
      new SceneAct('knots')

      // Repeat colorful geometry, Cornell, and knots without growing the schedule.
    ];
    if (this.sceneOverride) {
      this.schedule = [new SceneAct(this.sceneOverride, {
        geometryType,
        knotParameters
      })];
    }

    // Current act tracking
    this.currentActIndex = 0;
    this.actStartTime = null; // starts with the first loaded scene displayed

    // Metrics for current act
    this.sidesGenerated = 0;
    this.uniqueSidesSeen = new Set();
    this.sideActIndices = Array(6).fill(-1);
  }

  /**
   * Get the initial scenes for the cube (called once at startup)
   */
  getInitialScenes() {
    return Array.from({ length: 6 }, (_, index) => {
      return this.getSceneForSide(index);
    });
  }

  /**
   * Get a scene for a specific side of the cube
   * @param {number} sideIndex - The index of the cube side (0-5)
   * @returns {THREE.Scene|null} A current-act scene, or null at the side limit
   */
  getSceneForSide(sideIndex) {
    const act = this.getCurrentAct();
    if (!this.sceneOverride && this.sidesGenerated >= act.max_sides) return null;
    const scene = act.generateScene(sideIndex, this.sidesGenerated);
    this.sideActIndices[sideIndex] = this.currentActIndex;
    this.sidesGenerated++;
    return scene;
  }

  recordSideShown(sideIndex, scene) {
    if (this.sideActIndices[sideIndex] === this.currentActIndex && scene.isReady !== false) {
      if (this.actStartTime === null) this.actStartTime = Date.now();
      this.uniqueSidesSeen.add(sideIndex);
    }
  }

  /**
   * Get the current active act
   */
  getCurrentAct() {
    return this.schedule[this.currentActIndex];
  }

  /**
   * Require both minimums, then either the time or generated-side maximum.
   */
  isActComplete(act) {
    if (this.sceneOverride || this.actStartTime === null) return false;
    const timeElapsed = Date.now() - this.actStartTime;

    return timeElapsed >= act.min_time && this.sidesGenerated >= act.min_sides &&
      (timeElapsed >= act.max_time || this.sidesGenerated >= act.max_sides);
  }

  /**
   * Move to the next act in the schedule
   */
  moveToNextAct() {
    this.currentActIndex++;

    if (this.currentActIndex >= this.schedule.length) this.currentActIndex = 1;

    // Reset metrics for new act
    this.actStartTime = null;
    this.sidesGenerated = 0;
    this.uniqueSidesSeen.clear();
    // A timed act can finish with old scenes still installed. Do not let those
    // assignments count as new displays when the schedule loops back.
    this.sideActIndices.fill(-1);

    console.log('Moving to act:', this.currentActIndex, 'Type:', this.getCurrentAct().actType);
  }

  /**
   * Get current act information (for debugging)
   */
  getActInfo() {
    const currentAct = this.getCurrentAct();
    const timeElapsed = this.actStartTime === null ? 0 : Date.now() - this.actStartTime;

    return {
      actIndex: this.currentActIndex,
      actType: currentAct.actType,
      timeElapsed: timeElapsed,
      sidesGenerated: this.sidesGenerated,
      uniqueSides: this.uniqueSidesSeen.size,
      requirements: {
        min_time: currentAct.min_time,
        min_sides: currentAct.min_sides,
        max_time: currentAct.max_time,
        max_sides: currentAct.max_sides
      },
      progress: {
        time: currentAct.min_time > 0 ? (timeElapsed / currentAct.min_time * 100).toFixed(1) + '%' : 'N/A',
        sides: (this.sidesGenerated / currentAct.min_sides * 100).toFixed(1) + '%'
      }
    };
  }
}

export { SceneAct, CubePlaybook };
