import * as THREE from 'three';

let environment;
const knotGeometries = new Map();
const SLICE_COUNT = 4;
const WAVE_SECONDS = 2.8;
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
    const p = options.p ?? 2;
    const q = options.q ?? 3;
    const geometryKey = `${p},${q}`;
    let knotGeometry = knotGeometries.get(geometryKey);
    if (!knotGeometry) {
      knotGeometry = new THREE.TorusKnotGeometry(0.36, 0.12, 192, 32, p, q);
      knotGeometries.set(geometryKey, knotGeometry);
    }

    this.slicePlanes = Array.from({ length: SLICE_COUNT * 2 }, (_, index) =>
      new THREE.Vector4(0, index % 2 === 0 ? 1 : -1, 0, 0));
    this.sliceActive = { value: false };
    this.waveStartTime = null;
    this.knot = new THREE.Mesh(knotGeometry, new THREE.MeshStandardMaterial({
      color: 0xe8e8e8,
      metalness: 1,
      roughness: 0.16,
      envMapIntensity: 1.3,
      side: THREE.DoubleSide
    }));
    // Each pair bounds one removed slab. Three's built-in clipping combines all
    // planes with one Boolean operation; we need a union of four intersections.
    this.knot.material.onBeforeCompile = (shader) => {
      shader.uniforms.knotSlicePlanes = { value: this.slicePlanes };
      shader.uniforms.knotSliceActive = this.sliceActive;
      shader.vertexShader = `
varying vec3 knotWorldPosition;
${shader.vertexShader}
`.replace('#include <project_vertex>', `
#include <project_vertex>
knotWorldPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;
`);
      shader.fragmentShader = `
varying vec3 knotWorldPosition;
uniform vec4 knotSlicePlanes[${SLICE_COUNT * 2}];
uniform bool knotSliceActive;
${shader.fragmentShader}
`.replace('#include <clipping_planes_fragment>', `
#include <clipping_planes_fragment>
if (knotSliceActive) {
  for (int i = 0; i < ${SLICE_COUNT}; i++) {
    vec4 lower = knotSlicePlanes[i * 2];
    vec4 upper = knotSlicePlanes[i * 2 + 1];
    if (dot(lower.xyz, knotWorldPosition) + lower.w >= 0.0 &&
        dot(upper.xyz, knotWorldPosition) + upper.w >= 0.0) discard;
  }
}
`);
    };
    this.knot.scale.setScalar(size * 1.2);
    this.add(this.knot);

    // A rotation-invariant envelope keeps the planes moving strictly downward
    // and guarantees the entire train starts and ends outside the rotating knot.
    if (!knotGeometry.boundingSphere) knotGeometry.computeBoundingSphere();
    this.sliceExtent = (knotGeometry.boundingSphere.radius +
      knotGeometry.boundingSphere.center.length()) * this.knot.scale.x + 0.05;
    this.updateAnimations(0);
  }

  handleClick(object, now = performance.now() / 1000) {
    if (object !== this.knot || this.waveStartTime !== null) return;
    this.waveStartTime = now;
    this.updateAnimations(0, now);
  }

  updateAnimations(deltaTime, now = performance.now() / 1000) {
    this.knot.rotation.set(
      (0.2 + ROTATION_VELOCITY.x * now) % (2 * Math.PI),
      (0.35 + ROTATION_VELOCITY.y * now) % (2 * Math.PI),
      (0.1 + ROTATION_VELOCITY.z * now) % (2 * Math.PI)
    );

    if (this.waveStartTime === null) return;
    const progress = Math.min(1, Math.max(0, (now - this.waveStartTime) / WAVE_SECONDS));
    this.sliceActive.value = progress < 1;
    if (progress === 1) {
      this.waveStartTime = null;
      return;
    }

    const height = this.sliceExtent * 2;
    const width = height * 0.045;
    const spacing = height * 0.2;
    const trainLength = spacing * (SLICE_COUNT - 1);
    const leadingCenter = this.sliceExtent + width / 2 -
      progress * (height + width + trainLength);
    for (let index = 0; index < SLICE_COUNT; index++) {
      const center = leadingCenter + index * spacing;
      this.slicePlanes[index * 2].w = -(center - width / 2);
      this.slicePlanes[index * 2 + 1].w = center + width / 2;
    }
  }

  dispose() {
    this.knot.material.dispose();
  }
}

export { TorusKnotScene };
