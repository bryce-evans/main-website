import * as THREE from 'three';
import { RandomGeometryScene as GeometryScene } from '../../webgl-portals/examples/js/utils/RandomGeometryScene.js';
import { JiggleHoverBehavior } from '../interactions/JiggleHoverBehavior.js';
import { ProceduralSceneResources } from './ProceduralSceneResources.js';
import { configureSceneRendering } from '../SceneRenderConfig.js';

// Reuse the library's geometry; interaction policy belongs to the website.
class RandomGeometryScene extends GeometryScene {
  constructor(options = {}) {
    super(options);
    configureSceneRendering(this);
    // Rear fill lifts the unlit faces without flattening the front key light.
    const rearFill = new THREE.PointLight(0xffffff, 200);
    rearFill.position.set(-15, 3, -10);
    this.add(rearFill);
    this.resources = new ProceduralSceneResources(this.children.slice());
    this.children.forEach((object) => {
      if (object.geometry?.type === 'TorusGeometry') {
        // Tilt the ring up and right instead of leaving it axis-aligned.
        object.rotation.set(-Math.PI / 4, Math.PI / 4, 0);
      }
    });
    this.jiggleBehavior = new JiggleHoverBehavior(this);
  }

  dispose() {
    this.resources.dispose();
  }

  handleHover(object, mouseMoveAmount, point, mouseSpeed, faceIndex) {
    this.jiggleBehavior.increaseJiggle(object, mouseMoveAmount, point, mouseSpeed, faceIndex);
  }

  updateAnimations(deltaTime) {
    this.jiggleBehavior.updateAnimations(deltaTime);
  }
}

export { RandomGeometryScene };
