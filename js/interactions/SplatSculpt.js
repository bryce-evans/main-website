import * as THREE from 'three';

const textureWidth = 256;
const settleSeconds = 0.45;
const brushFraction = 0.12;
const displacementFraction = 0.2;

// One shared sculpt per decoded scan, not per portal face. The source splats stay
// untouched: xyz stores each perturbed position, w the time it was first brushed.
class SplatSculpt {
  constructor(mesh, bounds, dyno) {
    this.mesh = mesh;
    this.startedAt = performance.now() / 1000;
    this.animateUntil = -1;
    this.revealedCount = 0;
    this.raycaster = new THREE.Raycaster();
    this.localRay = new THREE.Ray();
    this.previousRay = new THREE.Ray();
    this.hasPreviousRay = false;
    this.inverse = new THREE.Matrix4();
    this.point = new THREE.Vector3();
    const extent = bounds.getSize(new THREE.Vector3());
    this.side = Math.max(extent.x, extent.y, extent.z);
    this.radius = this.side * brushFraction;
    const height = Math.ceil(mesh.numSplats / textureWidth);
    this.data = new Float32Array(textureWidth * height * 4);
    mesh.forEachSplat((i, center) => {
      // Uniformly sample a ball around the authored center. The Euclidean offset
      // is at most 20% of the model's bounding-cube side, not 20% on each axis.
      const z = Math.random() * 2 - 1;
      const angle = Math.random() * Math.PI * 2;
      const radius = Math.cbrt(Math.random()) * this.side * displacementFraction;
      const radial = Math.sqrt(1 - z * z) * radius;
      const offset = i * 4;
      this.data[offset] = center.x + Math.cos(angle) * radial;
      this.data[offset + 1] = center.y + Math.sin(angle) * radial;
      this.data[offset + 2] = center.z + z * radius;
      this.data[offset + 3] = -1;
    });
    this.texture = new THREE.DataTexture(this.data, textureWidth, height, THREE.RGBAFormat, THREE.FloatType);
    this.texture.needsUpdate = true;
    this.time = dyno.dynoFloat(0);
    const state = dyno.dynoSampler2D(this.texture);
    mesh.objectModifier = dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat }, ({ gsplat }) => {
      return new dyno.Dyno({
        inTypes: { gsplat: dyno.Gsplat, state: 'sampler2D', time: 'float' },
        outTypes: { gsplat: dyno.Gsplat },
        inputs: { gsplat, state, time: this.time },
        statements: ({ inputs, outputs }) => `
          ${outputs.gsplat} = ${inputs.gsplat};
          ivec2 coord = ivec2(${inputs.gsplat}.index % ${textureWidth}, ${inputs.gsplat}.index / ${textureWidth});
          vec4 perturbed = texelFetch(${inputs.state}, coord, 0);
          float progress = perturbed.w < 0.0 ? 0.0 : clamp((${inputs.time} - perturbed.w) / ${settleSeconds}, 0.0, 1.0);
          float blend = progress * progress * (3.0 - 2.0 * progress);
          float randomScale = fract(dot(perturbed.xyz, vec3(127.1, 311.7, 74.7)));
          float scaleFactor = mix(mix(0.8, 1.2, randomScale), 1.0, blend);
          ${outputs.gsplat}.center = mix(perturbed.xyz, ${inputs.gsplat}.center, blend);
          ${outputs.gsplat}.scales = ${inputs.gsplat}.scales * scaleFactor;
        `.trim().split('\n')
      }).outputs;
    });
    mesh.updateGenerator();
    mesh.onFrame = () => {
      const now = performance.now() / 1000 - this.startedAt;
      if (this.time.value <= this.animateUntil) {
        this.time.value = now;
        mesh.needsUpdate = true;
      }
    };
  }

  brush(pointer, camera) {
    if (this.revealedCount === this.mesh.numSplats) return;
    this.mesh.updateWorldMatrix(true, false);
    this.inverse.copy(this.mesh.matrixWorld).invert();
    this.raycaster.setFromCamera(pointer, camera);
    this.localRay.copy(this.raycaster.ray).applyMatrix4(this.inverse);
    // A stationary brush has already captured every unassembled splat in reach.
    if (this.hasPreviousRay && this.localRay.equals(this.previousRay)) return;
    this.previousRay.copy(this.localRay);
    this.hasPreviousRay = true;
    const now = performance.now() / 1000 - this.startedAt;
    const radiusSq = this.radius * this.radius;
    let changed = false;
    for (let i = 0; i < this.mesh.numSplats; i++) {
      const offset = i * 4;
      if (this.data[offset + 3] >= 0) continue;
      this.point.fromArray(this.data, offset);
      const distanceSq = this.localRay.distanceSqToPoint(this.point);
      if (distanceSq > radiusSq) continue;
      this.data[offset + 3] = now;
      this.revealedCount++;
      changed = true;
    }
    if (changed) {
      this.texture.needsUpdate = true;
      this.time.value = now;
      this.animateUntil = now + settleSeconds;
      this.mesh.needsUpdate = true;
    }
  }

  clearPointer() {
    this.hasPreviousRay = false;
  }

  dispose() {
    this.mesh.onFrame = undefined;
    this.mesh.objectModifier = undefined;
    this.texture.dispose();
  }
}

export { SplatSculpt };
