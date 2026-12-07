import { RandomGeometryScene as GeometryScene } from '../../webgl-portals/examples/js/utils/RandomGeometryScene.js';
import { JiggleHoverBehavior } from '../interactions/JiggleHoverBehavior.js';
import { ProceduralSceneResources } from './ProceduralSceneResources.js';

// Reuse the library's geometry; interaction policy belongs to the website.
class RandomGeometryScene extends GeometryScene {
  constructor(options = {}) {
    super(options);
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
