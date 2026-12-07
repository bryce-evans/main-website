import { RandomGeometryScene } from './scenes/RandomGeometryScene.js';
import { BoxGeometryScene } from './scenes/BoxGeometryScene.js';
import { CornellBoxScene } from './scenes/CornellBoxScene.js';
import { TorusKnotScene } from './scenes/TorusKnotScene.js';

function randomScene(options, allowKnot = false) {
  // The metallic knot joins the six geometry types only after the Cornell act.
  return allowKnot && Math.random() < 1 / 7 ? new TorusKnotScene(options) : new RandomGeometryScene(options);
}

/**
 * Represents a single act in the scene playbook.
 * An act defines:
 * - What type of scenes to generate
 * - Minimum requirements before moving to next act
 */
class SceneAct {
  constructor(actType, options = {}) {
    this.actType = actType; // 'initial', 'random', 'cornell'

    // Minimum requirements (all must be satisfied to complete act)
    this.min_time = options.min_time || 0; // milliseconds
    this.min_sides = options.min_sides || 0; // number of scene generations
    this.min_unique = options.min_unique || 0; // number of loaded cube sides displayed

    // Configuration for scene generation
    this.sceneConfigs = options.sceneConfigs || [];
    this.allowKnot = options.allowKnot === true;
    this.firstSide = options.firstSide ?? null; // must be displayed before other sides can join
    this.repeatSides = options.repeatSides === true;
  }

  /**
   * Generate a scene for the given side index
   */
  generateScene(sideIndex) {
    switch (this.actType) {
      case 'initial': {
        // Use specific configuration for each side
        const config = this.sceneConfigs[sideIndex];
        if (!config) return randomScene({ 'size': 5 });

        if (config.type === 'box') {
          return new BoxGeometryScene(config.params);
        } else {
          return randomScene(config.params);
        }
      }

      case 'random':
        return randomScene({ 'size': 5 }, this.allowKnot);

      case 'cornell':
        return new CornellBoxScene({ 'size': 5 });

      default:
        return new RandomGeometryScene({ 'size': 5 });
    }
  }
}

/**
 * Generator class that manages the sequence of scene acts for the cube.
 * Progresses when an act's display, generation, and minimum-duration gates all pass.
 */
class CubePlaybook {
  constructor() {
    // Define the schedule of acts
    this.schedule = [
      // Act 1: Initial colored box scenes
      new SceneAct('initial', {
        min_sides: 6,
        min_unique: 6,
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
      new SceneAct('random', {
        min_sides: 6,
        min_unique: 6
      }),

      // Act 3: Cornell box scenes
      new SceneAct('cornell', {
        min_time: 8000,
        min_unique: 4,
        repeatSides: true,
        firstSide: 4 // +Z: the open front of the Cornell room, not an exterior wall
      }),

      // Act 4: No new Cornell scenes until both the time and replacement gates pass.
      new SceneAct('random', {
        min_time: 8000,
        min_sides: 18,
        repeatSides: true,
        allowKnot: true
      })

      // Repeat acts 3 and 4 without growing the schedule.
    ];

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
    return this.schedule[0].sceneConfigs.map((config, index) => {
      return this.getSceneForSide(index);
    });
  }

  /**
   * Get a scene for a specific side of the cube
   * @param {number} sideIndex - The index of the cube side (0-5)
   * @returns {THREE.Scene|null} A replacement, or null while this side waits for the act to finish
   */
  getSceneForSide(sideIndex) {
    // Evaluate the previous displays, never count this request toward completion.
    if (this.isActComplete(this.getCurrentAct())) {
      this.moveToNextAct();
    }
    const act = this.getCurrentAct();
    // Opening acts keep each assignment; timed acts allow repeated replacements.
    if (!act.repeatSides && this.sideActIndices[sideIndex] === this.currentActIndex) return null;
    if (act.firstSide !== null && sideIndex !== act.firstSide &&
      !this.uniqueSidesSeen.has(act.firstSide)) return null;

    const scene = act.generateScene(sideIndex);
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
   * Check if all requirements for the current act are satisfied
   */
  isActComplete(act) {
    const timeElapsed = this.actStartTime === null ? 0 : Date.now() - this.actStartTime;

    const timeComplete = timeElapsed >= act.min_time;
    const sidesComplete = this.sidesGenerated >= act.min_sides;
    const uniqueComplete = this.uniqueSidesSeen.size >= act.min_unique;

    return timeComplete && sidesComplete && uniqueComplete;
  }

  /**
   * Move to the next act in the schedule
   */
  moveToNextAct() {
    this.currentActIndex++;

    if (this.currentActIndex >= this.schedule.length) this.currentActIndex = 2;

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
        min_unique: currentAct.min_unique
      },
      progress: {
        time: currentAct.min_time > 0 ? (timeElapsed / currentAct.min_time * 100).toFixed(1) + '%' : 'N/A',
        sides: currentAct.min_sides > 0 ? (this.sidesGenerated / currentAct.min_sides * 100).toFixed(1) + '%' : 'N/A',
        unique: currentAct.min_unique > 0 ? (this.uniqueSidesSeen.size / currentAct.min_unique * 100).toFixed(1) + '%' : 'N/A'
      }
    };
  }
}

export { SceneAct, CubePlaybook };
