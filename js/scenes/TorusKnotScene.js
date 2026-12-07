import * as THREE from 'three';

let environment;
let knotGeometry;
const PASS_SECONDS = 1.4;
const ROTATION_SPEED = 2 * Math.PI / 60;
// Fixed signed axis mix: every knot shares the same rotation and phase.
const ROTATION_VELOCITY = new THREE.Vector3(0.37, -0.61, 0.70)
  .normalize().multiplyScalar(ROTATION_SPEED);

class TorusKnotScene extends THREE.Scene {
  constructor(options = {}) {
    super();
    const size = options.size || 5;
    this.background = new THREE.Color(`hsl(${Math.random() * 360}, 100%, 60%)`);

    // Three.js's demo cubemap is shared across scene replacements. The renderer
    // prefilters it for MeshStandardMaterial; the background stays a solid color.
    if (!environment) {
      environment = new THREE.CubeTextureLoader()
        .setPath(new URL('../../webgl-portals/modules/three.js/examples/textures/cube/pisa/', import.meta.url).href)
        .load(['px.png', 'nx.png', 'py.png', 'ny.png', 'pz.png', 'nz.png']);
      environment.colorSpace = THREE.SRGBColorSpace;
    }
    this.environment = environment;
    if (!knotGeometry) knotGeometry = new THREE.TorusKnotGeometry(0.36, 0.12, 192, 32);

    this.clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
    this.knot = new THREE.Mesh(knotGeometry, new THREE.MeshStandardMaterial({
      color: 0xe8e8e8,
      metalness: 1,
      roughness: 0.16,
      envMapIntensity: 1.3,
      side: THREE.DoubleSide,
      clippingPlanes: [this.clipPlane]
    }));
    this.knot.scale.setScalar(size * 1.2);
    this.add(this.knot);

    this.bounds = new THREE.Box3();
    this.clipStep = 0;
    this.clipFraction = 0;
    this.updateAnimations(0);
  }

  handleClick(object) {
    if (object === this.knot) this.clipStep = 1 - this.clipStep;
  }

  updateAnimations(deltaTime, now = performance.now() / 1000) {
    this.knot.rotation.set(
      (0.2 + ROTATION_VELOCITY.x * now) % (2 * Math.PI),
      (0.35 + ROTATION_VELOCITY.y * now) % (2 * Math.PI),
      (0.1 + ROTATION_VELOCITY.z * now) % (2 * Math.PI)
    );

    const target = this.clipStep / 2;
    const distance = target - this.clipFraction;
    this.clipFraction += Math.sign(distance) * Math.min(Math.abs(distance), deltaTime / PASS_SECONDS);

    // Track the rotating bounds so restoring the knot reveals every tilted tip.
    // Box3 transforms the cached geometry box, rather than scanning every vertex.
    this.bounds.setFromObject(this.knot);
    const top = this.bounds.max.y + 0.05;
    const bottom = this.bounds.min.y - 0.05;
    this.clipPlane.constant = THREE.MathUtils.lerp(top, bottom, this.clipFraction);
  }

  dispose() {
    this.knot.material.dispose();
  }
}

export { TorusKnotScene };
