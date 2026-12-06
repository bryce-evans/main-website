import * as THREE from 'three';

const waveCount = 8;
const waveSpeed = Math.PI * 0.8;
const waveLifetime = 8;
const pokeInterval = 0.2;
const responseRate = 14;

// A fixed pool of independent, counter-propagating surface impulses.
class TorusRipple {
  constructor(object) {
    this.waves = Array.from({ length: waveCount }, () => new THREE.Vector3());
    // Clockwise speed, counterclockwise speed, and clockwise energy share.
    this.directions = Array.from({ length: waveCount }, () => new THREE.Vector3(1, 1, 0.5));
    this.ages = new Float64Array(waveCount);
    this.strengths = new Float64Array(waveCount);
    this.smoothedStrengths = new Float64Array(waveCount);
    this.strengthVelocities = new Float64Array(waveCount);
    this.nextWave = 0;
    this.sincePoke = pokeInterval;
    this.active = false;
    this.pickDirty = false;
    const geometry = object.geometry;
    const { radius, tube } = geometry.parameters;
    this.tube = tube;
    this.limit = 0.95 * Math.min(tube, radius - tube);

    // Conservative bounds include the shader deformation, including for picking.
    geometry.computeBoundingSphere();
    geometry.boundingSphere.radius += this.limit;
    geometry.computeBoundingBox();
    geometry.boundingBox.expandByScalar(this.limit);
    const uniforms = {
      torusWaves: { value: this.waves },
      torusDirections: { value: this.directions },
      torusLimit: { value: this.limit },
    };
    const prepareMaterial = (source) => {
      const material = source.clone();
      material.flatShading = false;
      material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = `
uniform vec3 torusWaves[${waveCount}];
uniform vec3 torusDirections[${waveCount}];
uniform float torusLimit;
// Return displacement and its derivative with respect to the major-ring angle.
vec2 torusPacket(float angle) {
  float envelope = exp(2.0 * (cos(angle) - 1.0));
  return envelope * vec2(cos(2.0 * angle),
    -2.0 * sin(2.0 * angle) - 2.0 * sin(angle) * cos(2.0 * angle));
}
${shader.vertexShader}
`.replace('#include <beginnormal_vertex>', `
#include <beginnormal_vertex>
vec2 torusRadial = normalize(position.xy);
float torusAngle = atan(position.y, position.x);
vec2 torusWave = vec2(0.0);
for (int i = 0; i < ${waveCount}; i++) {
  vec3 wave = torusWaves[i];
  if (wave.z != 0.0) {
    vec3 direction = torusDirections[i];
    torusWave -= wave.z * (
      direction.z * torusPacket(torusAngle - wave.x - wave.y * direction.x) +
      (1.0 - direction.z) * torusPacket(torusAngle - wave.x + wave.y * direction.y));
  }
}
// Smooth saturation preserves a positive tube radius and an open central hole.
float torusCompression = 1.0 + pow(torusWave.x / torusLimit, 2.0);
float torusDisplacement = torusWave.x / sqrt(torusCompression);
float torusSlope = torusWave.y / pow(torusCompression, 1.5);
vec3 torusTangent = vec3(-torusRadial.y, torusRadial.x, 0.0);
float torusSweepRadius = length(position.xy) +
  torusDisplacement * dot(normal.xy, torusRadial);
objectNormal = normalize(normal * torusSweepRadius - torusTangent * torusSlope);
`).replace('#include <begin_vertex>', `
#include <begin_vertex>
transformed += normal * torusDisplacement;
`);
      };
      return material;
    };
    object.material = Array.isArray(object.material) ?
      object.material.map(prepareMaterial) : prepareMaterial(object.material);

    // Raycast a reusable CPU proxy of the same surface. Only update it when a ray
    // reaches the expanded bounds, and evaluate the wave once per ring segment.
    const proxyGeometry = geometry.clone();
    const proxy = new THREE.Mesh(proxyGeometry, object.material);
    const sphere = new THREE.Sphere();
    const positions = geometry.attributes.position;
    const normals = geometry.attributes.normal;
    const pickPositions = proxyGeometry.attributes.position;
    const columns = geometry.parameters.tubularSegments + 1;
    const displacements = new Float64Array(columns);
    object.raycast = (raycaster, intersections) => {
      sphere.copy(geometry.boundingSphere).applyMatrix4(object.matrixWorld);
      if (!raycaster.ray.intersectsSphere(sphere)) return;
      if (this.pickDirty) {
        for (let column = 0; column < columns; column++) {
          const angle = Math.atan2(positions.getY(column), positions.getX(column));
          displacements[column] = this.displacementAt(angle);
        }
        for (let i = 0; i < positions.count; i++) {
          const displacement = displacements[i % columns];
          pickPositions.setXYZ(i,
            positions.getX(i) + normals.getX(i) * displacement,
            positions.getY(i) + normals.getY(i) * displacement,
            positions.getZ(i) + normals.getZ(i) * displacement);
        }
        this.pickDirty = false;
      }
      proxy.matrixWorld.copy(object.matrixWorld);
      const firstHit = intersections.length;
      proxy.raycast(raycaster, intersections);
      for (let i = firstHit; i < intersections.length; i++) {
        intersections[i].object = object;
      }
    };
    // The proxy never reaches the renderer, but shares the rendered geometry's life.
    geometry.addEventListener('dispose', () => proxyGeometry.dispose());
  }

  poke(point, speed) {
    if (speed <= 0) return;
    // Speed is in normalized canvas units/second: 2 is one canvas-width/second.
    // Smoothly approach a bounded impulse rather than imposing a minimum kick.
    const strength = this.tube * 3 * speed / (speed + 2);
    if (this.sincePoke < pokeInterval) {
      // A slow first event after a pause must not swallow the rest of a fast flick.
      const latest = (this.nextWave + waveCount - 1) % waveCount;
      this.strengths[latest] = Math.max(this.strengths[latest], strength);
      return;
    }
    const index = this.nextWave;
    this.nextWave = (index + 1) % waveCount;
    this.waves[index].set(Math.atan2(point.y, point.x), 0, 0);
    // Sample once per poke, never per frame: asymmetry without jitter.
    // Keep a small speed split so a poke cannot accidentally remain symmetric.
    const speedBias = (0.05 + Math.random() * 0.1) * (Math.random() < 0.5 ? -1 : 1);
    this.directions[index].set(
      1 + speedBias,
      1 - speedBias,
      0.4 + Math.random() * 0.2,
    );
    this.ages[index] = 0;
    this.strengths[index] = strength;
    this.smoothedStrengths[index] = 0;
    this.strengthVelocities[index] = 0;
    this.sincePoke = 0;
    this.active = true;
    this.pickDirty = true;
  }

  update(deltaTime) {
    this.sincePoke = Math.min(pokeInterval, this.sincePoke + deltaTime);
    if (!this.active) return;
    this.active = false;
    const damping = Math.exp(-responseRate * deltaTime);
    for (let i = 0; i < waveCount; i++) {
      if (this.strengths[i] === 0) continue;
      const age = this.ages[i] += deltaTime;
      const wave = this.waves[i];
      if (age >= waveLifetime) {
        this.strengths[i] = 0;
        wave.z = 0;
        continue;
      }
      this.active = true;
      wave.y = age * waveSpeed;
      // Exact critically damped response: start at rest and absorb speed changes
      // without jumping in displacement or velocity, independently of frame rate.
      const offset = this.smoothedStrengths[i] - this.strengths[i];
      const step = (this.strengthVelocities[i] + responseRate * offset) * deltaTime;
      this.smoothedStrengths[i] = this.strengths[i] + (offset + step) * damping;
      this.strengthVelocities[i] = (this.strengthVelocities[i] - responseRate * step) * damping;
      const release = Math.min(waveLifetime - age, 1);
      wave.z = this.smoothedStrengths[i] *
        Math.pow(0.5, age / 2) * release;
    }
    this.pickDirty = true;
  }

  displacementAt(angle) {
    let displacement = 0;
    for (let i = 0; i < waveCount; i++) {
      const wave = this.waves[i];
      if (wave.z === 0) continue;
      const direction = this.directions[i];
      const forward = angle - wave.x - wave.y * direction.x;
      const backward = angle - wave.x + wave.y * direction.y;
      displacement -= wave.z * (
        direction.z * Math.cos(2 * forward) * Math.exp(2 * (Math.cos(forward) - 1)) +
        (1 - direction.z) * Math.cos(2 * backward) * Math.exp(2 * (Math.cos(backward) - 1)));
    }
    return displacement / Math.sqrt(1 + Math.pow(displacement / this.limit, 2));
  }
}

export { TorusRipple };
