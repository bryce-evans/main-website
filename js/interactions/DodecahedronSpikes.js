import * as THREE from 'three';

const riseDuration = 0.1;
const holdDuration = 3;
const retractDuration = 2;

class DodecahedronSpikes {
  constructor(object) {
    this.hoveredFace = null;
    this.faces = [];
    const source = object.geometry;
    const positions = source.getAttribute('position');
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const normal = new THREE.Vector3();
    const edge = new THREE.Vector3();
    const tolerance = source.parameters.radius * 1e-5;
    this.height = source.parameters.radius * 1.5;

    // Merge the original coplanar triangles into twelve pentagonal faces.
    for (let first = 0; first < positions.count; first += 3) {
      a.fromBufferAttribute(positions, first);
      b.fromBufferAttribute(positions, first + 1);
      c.fromBufferAttribute(positions, first + 2);
      normal.subVectors(b, a).cross(edge.subVectors(c, a)).normalize();
      let face = this.faces.find(candidate => candidate.normal.dot(normal) > 1 - 1e-5);
      if (!face) {
        face = {
          normal: normal.clone(),
          corners: [],
          center: new THREE.Vector3(),
          startedAt: -Infinity,
          startHeight: 0,
          height: 0
        };
        this.faces.push(face);
      }
      for (const vertex of [a, b, c]) {
        if (!face.corners.some(corner => corner.distanceToSquared(vertex) < tolerance * tolerance)) {
          face.corners.push(vertex.clone());
        }
      }
    }

    const vertices = [];
    for (const face of this.faces) {
      for (const corner of face.corners) face.center.add(corner);
      face.center.divideScalar(face.corners.length);
      const u = face.corners[0].clone().sub(face.center).normalize();
      const v = new THREE.Vector3().crossVectors(face.normal, u);
      const angle = corner => Math.atan2(edge.subVectors(corner, face.center).dot(v), edge.dot(u));
      face.corners.sort((left, right) => angle(left) - angle(right));
      face.first = vertices.length / 3;
      // Five triangles share a movable center, while all perimeter edges stay fixed.
      for (let index = 0; index < face.corners.length; index++) {
        vertices.push(...face.center.toArray(), ...face.corners[index].toArray(),
          ...face.corners[(index + 1) % face.corners.length].toArray());
      }
    }

    const geometry = source.clone();
    geometry.setIndex(null);
    // These procedural scenes use solid colors, not texture coordinates.
    geometry.deleteAttribute('uv');
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.deleteAttribute('normal');
    geometry.computeVertexNormals();
    geometry.getAttribute('normal').setUsage(THREE.DynamicDrawUsage);
    geometry.computeBoundingBox();
    geometry.boundingBox.expandByScalar(this.height);
    geometry.computeBoundingSphere();
    geometry.boundingSphere.radius += this.height;
    object.geometry = geometry;
    this.geometry = geometry;
    this.positions = geometry.getAttribute('position');

    // Pick the resting pentagons so extrusion cannot change the hovered face or
    // repeatedly restart a spike underneath a stationary pointer.
    const proxy = new THREE.Mesh(source, object.material);
    object.raycast = (raycaster, intersections) => {
      proxy.matrixWorld.copy(object.matrixWorld);
      const firstHit = intersections.length;
      proxy.raycast(raycaster, intersections);
      for (let index = firstHit; index < intersections.length; index++) {
        intersections[index].object = object;
      }
    };
    geometry.addEventListener('dispose', () => source.dispose());
  }

  setHovered(point) {
    let nextFace = null;
    let distance = Infinity;
    if (point) {
      for (const face of this.faces) {
        const candidate = Math.abs(face.normal.dot(point) - face.normal.dot(face.center));
        if (candidate < distance) {
          distance = candidate;
          nextFace = face;
        }
      }
    }
    if (nextFace && nextFace !== this.hoveredFace) {
      nextFace.startedAt = performance.now() / 1000;
      nextFace.startHeight = nextFace.height;
    }
    this.hoveredFace = nextFace;
  }

  setHeight(face, height) {
    face.height = height;
    const x = face.center.x + face.normal.x * height;
    const y = face.center.y + face.normal.y * height;
    const z = face.center.z + face.normal.z * height;
    for (let index = 0; index < face.corners.length; index++) {
      this.positions.setXYZ(face.first + index * 3, x, y, z);
    }
  }

  refreshSurface() {
    this.positions.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }

  update(now = performance.now() / 1000) {
    let changed = false;
    for (const face of this.faces) {
      if (face.startedAt === -Infinity) continue;
      const elapsed = now - face.startedAt;
      let height;
      if (elapsed < riseDuration) {
        const progress = THREE.MathUtils.smoothstep(elapsed, 0, riseDuration);
        height = face.startHeight + (this.height - face.startHeight) * progress;
      } else {
        const progress = THREE.MathUtils.smoothstep(elapsed, riseDuration + holdDuration,
          riseDuration + holdDuration + retractDuration);
        height = this.height * (1 - progress);
      }
      if (elapsed >= riseDuration + holdDuration + retractDuration) face.startedAt = -Infinity;
      if (height !== face.height) {
        this.setHeight(face, height);
        changed = true;
      }
    }
    if (changed) this.refreshSurface();
  }
}

export { DodecahedronSpikes };
