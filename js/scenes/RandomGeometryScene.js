import * as THREE from 'three';
import { RandomGeometryScene as GeometryScene } from '../../webgl-portals/examples/js/utils/RandomGeometryScene.js';
import { JiggleHoverBehavior } from '../interactions/JiggleHoverBehavior.js';
import { ProceduralSceneResources } from './ProceduralSceneResources.js';
import { configureSceneRendering } from '../SceneRenderConfig.js';
import { createBackgroundGeometryLights } from './GeometryLighting.js';

// Reuse the library's geometry; lighting and interaction policy belong to the website.
class RandomGeometryScene extends GeometryScene {
  constructor(options = {}) {
    super(options);
    configureSceneRendering(this);
    this.resources = new ProceduralSceneResources(this.children.slice());
    this.children.forEach((object) => {
      if (object.geometry?.type === 'TorusGeometry') {
        // Tilt the ring up and right instead of leaving it axis-aligned.
        object.rotation.set(-Math.PI / 4, Math.PI / 4, 0);
      }
    });
    this.jiggleBehavior = new JiggleHoverBehavior(this);
  }

  init() {
    const [roomMaterial, subjectMaterial] = this.randComplementPhongMaterials();
    roomMaterial.side = THREE.BackSide;
    const room = new THREE.Mesh(
      new THREE.BoxGeometry(2 * this.size, 2 * this.size, 2 * this.size),
      roomMaterial
    );
    const subject = new THREE.Mesh(this.randGeometry(), subjectMaterial);
    this.add(...createBackgroundGeometryLights(roomMaterial.color), room, subject);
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
