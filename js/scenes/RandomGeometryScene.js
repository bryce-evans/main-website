import { RandomGeometryScene as GeometryScene } from '../../webgl-portals/examples/js/utils/RandomGeometryScene.js';
import { JiggleHoverBehavior } from '../interactions/JiggleHoverBehavior.js';

// Reuse the library's geometry; interaction policy belongs to the website.
class RandomGeometryScene extends GeometryScene {
  constructor(options = {}) {
    super(options);
    this.jiggleBehavior = new JiggleHoverBehavior(this);
  }

  handleHover(object, mouseMoveAmount, point, mouseSpeed) {
    this.jiggleBehavior.increaseJiggle(object, mouseMoveAmount, point, mouseSpeed);
  }

  updateAnimations(deltaTime) {
    this.jiggleBehavior.updateAnimations(deltaTime);
  }
}

export { RandomGeometryScene };
