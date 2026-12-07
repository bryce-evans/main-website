import * as THREE from 'three';
import { TorusRipple } from './TorusRipple.js';
import { ConeFaceWave } from './ConeFaceWave.js';
import { DodecahedronSpikes } from './DodecahedronSpikes.js';

// Rotation amplitudes and squash/stretch for each procedural shape.
const shapeMotions = {
  IcosahedronGeometry: { x: 2.5, y: 2, z: 1.5, stretch: 0.35 },
  TetrahedronGeometry: { x: 2, y: 1, z: 3, stretch: 0.7 },
};

/**
 * Helper class that provides jiggle hover behavior for scenes.
 * Scenes can instantiate this and delegate hover/animation calls to it.
 */
class JiggleHoverBehavior {
  constructor(scene, options = {}) {
    this.scene = scene;

    // Animation parameters
    this.jiggleDecayHalfLife = options.jiggleDecayHalfLife || 0.5;
    this.jiggleIncreaseAmount = options.jiggleIncreaseAmount || 0.25;
    this.maxJiggle = options.maxJiggle || 3.5;
    this.cyclesPerSecond = options.cyclesPerSecond || 2.5;

    this.rotationOffset = new THREE.Euler();
    this.rotationQuaternion = new THREE.Quaternion();
  }

  isInnerGeometry(object) {
    // Filter out room/background objects (they use BackSide material)
    if (!object.material) return false;

    const materials = Array.isArray(object.material) ?
      object.material : [object.material];

    // Room objects use BackSide rendering
    return !materials.some(mat => mat.side === THREE.BackSide);
  }

  initializeJiggle(object) {
    if (!object._jiggle) {
      object._jiggle = 1.0;
      object._jigglePhase = 0.0;
      object._originalScale = object.scale.clone();
      object._originalQuaternion = object.quaternion.clone();
    }
  }

  increaseJiggle(object, amount, point, mouseSpeed = 0, faceIndex = null) {
    if (!this.isInnerGeometry(object)) return;
    if (object.geometry.type === 'DodecahedronGeometry') {
      if (!object._dodecahedronSpikes) object._dodecahedronSpikes = new DodecahedronSpikes(object);
      object._dodecahedronSpikes.setHovered(point);
      return;
    }
    if (object.geometry.type === 'ConeGeometry') {
      if (!object._coneFaceWave) object._coneFaceWave = new ConeFaceWave(object, this.scene);
      object._coneFaceWave.setHovered(faceIndex);
      return;
    }
    if (object.geometry.type === 'TorusGeometry') {
      if (!point || mouseSpeed <= 0) return;
      if (!object._torusRipple) object._torusRipple = new TorusRipple(object);
      object._torusRipple.poke(point, mouseSpeed);
      return;
    }

    this.initializeJiggle(object);

    // Non-linear growth: easy to start, hard to max out
    const progressToMax = (object._jiggle - 1.0) / (this.maxJiggle - 1.0);
    const scalingFactor = Math.pow(1 - progressToMax, 3);

    // Apply scaled increase
    object._jiggle += amount * this.jiggleIncreaseAmount * scalingFactor;

    // Cap at max value
    object._jiggle = Math.min(object._jiggle, this.maxJiggle);

  }

  updateAnimations(deltaTime) {
    this.scene.traverse((obj) => {
      if (!obj._dodecahedronSpikes && obj.geometry?.type === 'DodecahedronGeometry' && this.isInnerGeometry(obj)) {
        obj._dodecahedronSpikes = new DodecahedronSpikes(obj);
      }
      // Prepare per-face opacity before the cone's first render.
      if (!obj._coneFaceWave && obj.geometry?.type === 'ConeGeometry' && this.isInnerGeometry(obj)) {
        obj._coneFaceWave = new ConeFaceWave(obj, this.scene);
      }
      // Prepare torus shading before its first render, not on first contact.
      if (!obj._torusRipple && obj.geometry?.type === 'TorusGeometry' && this.isInnerGeometry(obj)) {
        obj._torusRipple = new TorusRipple(obj);
      }
      if (obj._dodecahedronSpikes) {
        obj._dodecahedronSpikes.update();
      } else if (obj._coneFaceWave) {
        obj._coneFaceWave.update(deltaTime);
      } else if (obj._torusRipple) {
        obj._torusRipple.update(deltaTime);
      } else if (obj._jiggle !== undefined) {
        this.applyJiggleAnimation(obj, deltaTime);
      }
    });
  }

  applyJiggleAnimation(object, deltaTime) {
    if (!object._originalScale) return;

    // Exponential decay using half-life
    const decayFactor = Math.pow(0.5, deltaTime / this.jiggleDecayHalfLife);
    object._jiggle = 1.0 + (object._jiggle - 1.0) * decayFactor;

    // Update phase
    object._jigglePhase += deltaTime * Math.PI * 2 * this.cyclesPerSecond;
    object._jigglePhase = object._jigglePhase % (Math.PI * 4);

    // Oscillation from -1 to +1
    const oscillation = Math.sin(object._jigglePhase);

    // Exponential scale
    const logJiggle = Math.log2(object._jiggle);

    const motion = shapeMotions[object.geometry.type];
    if (motion) {
      const energy = logJiggle;
      const phase = object._jigglePhase;
      const sway = oscillation;
      const twist = Math.sin(phase * 0.5);
      this.rotationOffset.set(
        energy * motion.x * sway,
        energy * motion.y * twist,
        energy * motion.z * sway,
      );
      this.rotationQuaternion.setFromEuler(this.rotationOffset);
      object.quaternion.copy(object._originalQuaternion).multiply(this.rotationQuaternion);

      // Reciprocal radial stretch keeps the shape's volume while it springs.
      const stretch = Math.exp(energy * motion.stretch * sway);
      const radial = 1 / Math.sqrt(stretch);
      object.scale.set(
        object._originalScale.x * radial,
        object._originalScale.y * stretch,
        object._originalScale.z * radial,
      );
    } else {
      // Keep the original breathing bounce for cubes.
      const scaleMultiplier = Math.pow(2, logJiggle * oscillation);
      object.scale.copy(object._originalScale).multiplyScalar(scaleMultiplier);
    }

    // Clean up when jiggle is very close to baseline
    if (object._jiggle <= 1.001) {
      object.scale.copy(object._originalScale);
      object.quaternion.copy(object._originalQuaternion);
      delete object._jiggle;
      delete object._jigglePhase;
      delete object._originalScale;
      delete object._originalQuaternion;
    }
  }
}

export { JiggleHoverBehavior };
