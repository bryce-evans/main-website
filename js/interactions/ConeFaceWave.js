import * as THREE from 'three';

const sweepDuration = 2;
const fallDuration = 1.2;
const wireframeHold = 0.3;
const restoreDuration = 3;
const faceFadeDuration = 0.2;
const fallFadeDuration = 0.2;
const restoreStart = sweepDuration + fallDuration + wireframeHold;
const cycleDuration = restoreStart + restoreDuration;
const fallAngle = Math.PI * 2;

class ConeFaceWave {
  constructor(object, scene) {
    this.object = object;
    this.hovered = false;
    this.phase = 'idle';
    this.elapsed = 0;
    const source = object.geometry;
    const { radius, height, radialSegments, thetaStart, thetaLength } = source.parameters;
    this.radialSegments = radialSegments;
    this.thetaStart = thetaStart;
    this.sectorAngle = thetaLength / radialSegments;
    const room = scene.children.find(child => {
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      return materials.some(material => material?.side === THREE.BackSide);
    });
    const roomBounds = new THREE.Box3().setFromObject(room);
    object.updateWorldMatrix(true, false);
    const floorPoint = object.getWorldPosition(new THREE.Vector3());
    floorPoint.y = roomBounds.min.y;
    this.floorY = object.worldToLocal(floorPoint).y;

    // Keep one surface mesh, but give each triangle its own vertices and opacity.
    // Retain the ConeGeometry instance and parameters for scene hover dispatch.
    const geometry = source.clone();
    const expanded = source.index ? source.toNonIndexed() : source.clone();
    geometry.setIndex(null);
    for (const name of Object.keys(expanded.attributes)) {
      geometry.setAttribute(name, expanded.getAttribute(name));
    }
    object.geometry = geometry;
    this.geometry = geometry;
    this.positions = geometry.getAttribute('position');
    this.normals = geometry.getAttribute('normal');
    this.restPositions = this.positions.array.slice();
    this.restNormals = this.normals.array.slice();
    this.opacity = new THREE.BufferAttribute(new Float32Array(this.positions.count).fill(1), 1);
    geometry.setAttribute('coneFaceOpacity', this.opacity);
    this.positions.setUsage(THREE.DynamicDrawUsage);
    this.normals.setUsage(THREE.DynamicDrawUsage);
    this.opacity.setUsage(THREE.DynamicDrawUsage);
    this.faces = [];
    const sectorAngle = thetaLength / radialSegments;
    for (let first = 0; first < this.positions.count; first += 3) {
      let x = 0;
      let y = 0;
      let z = 0;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let vertex = first; vertex < first + 3; vertex++) {
        x += this.positions.getX(vertex);
        y += this.positions.getY(vertex);
        z += this.positions.getZ(vertex);
        minY = Math.min(minY, this.positions.getY(vertex));
        maxY = Math.max(maxY, this.positions.getY(vertex));
      }
      const angle = THREE.MathUtils.euclideanModulo(Math.atan2(x, z) - thetaStart, Math.PI * 2);
      const sector = Math.min(radialSegments - 1, Math.floor(angle / sectorAngle));
      const edgeAngle = thetaStart + sector * sectorAngle;
      const midAngle = edgeAngle + sectorAngle / 2;
      this.faces.push({
        first,
        side: maxY - minY > 1e-6,
        sector,
        delay: 0,
        minY,
        center: new THREE.Vector3(x / 3, y / 3, z / 3),
        outward: new THREE.Vector3(Math.sin(midAngle), 0, Math.cos(midAngle)).multiplyScalar(radius * 0.2),
        axis: new THREE.Vector3(Math.cos(midAngle), 0, -Math.sin(midAngle)),
        restoreDelay: 0
      });
    }
    this.restoreOrder = this.faces.map((_, index) => index);
    this.rotation = new THREE.Quaternion();
    this.vertex = new THREE.Vector3();
    this.normal = new THREE.Vector3();

    const prepareMaterial = sourceMaterial => {
      const material = sourceMaterial.clone();
      material.side = THREE.DoubleSide;
      material.transparent = true;
      material.onBeforeCompile = shader => {
        shader.vertexShader = `attribute float coneFaceOpacity;
varying float vConeFaceOpacity;
${shader.vertexShader}`.replace('#include <begin_vertex>', `
#include <begin_vertex>
vConeFaceOpacity = coneFaceOpacity;
`);
        shader.fragmentShader = `varying float vConeFaceOpacity;
${shader.fragmentShader}`.replace('#include <color_fragment>', `
#include <color_fragment>
diffuseColor.a *= vConeFaceOpacity;
if (diffuseColor.a <= 0.0) discard;
`);
      };
      return material;
    };
    const originalMaterial = object.material;
    const materials = Array.isArray(originalMaterial) ? originalMaterial : [originalMaterial];
    this.materials = materials.map(prepareMaterial);
    object.material = Array.isArray(object.material) ? this.materials : this.materials[0];

    // A line overlay preserves the original cone while its filled faces fall away.
    this.wireframe = new THREE.LineSegments(new THREE.WireframeGeometry(source),
      new THREE.LineBasicMaterial({ color: this.materials[0].color, depthWrite: false }));
    this.wireframe.renderOrder = 1;
    this.wireframe.raycast = () => {};
    object.add(this.wireframe);

    // Use the original cone as a stable hover volume throughout the full cycle.
    // Falling faces must not synthesize leave/re-entry events under a still mouse.
    const proxy = new THREE.Mesh(source, originalMaterial);
    object.raycast = (raycaster, intersections) => {
      proxy.matrixWorld.copy(object.matrixWorld);
      const firstHit = intersections.length;
      proxy.raycast(raycaster, intersections);
      for (let index = firstHit; index < intersections.length; index++) {
        intersections[index].object = object;
      }
    };
    geometry.computeBoundingBox();
    geometry.boundingBox.expandByScalar(2 * Math.hypot(radius, height));
    geometry.computeBoundingSphere();
    geometry.boundingSphere.radius += 2 * Math.hypot(radius, height);
    geometry.addEventListener('dispose', () => {
      this.wireframe.geometry.dispose();
      this.wireframe.material.dispose();
      this.materials.forEach(material => material.dispose());
    });
  }

  setHovered(hovered, point) {
    if (hovered && !this.hovered && this.phase === 'idle') this.start(point);
    this.hovered = hovered;
  }

  start(point) {
    const angle = THREE.MathUtils.euclideanModulo(Math.atan2(point.x, point.z) - this.thetaStart, Math.PI * 2);
    this.startSector = Math.min(this.radialSegments - 1, Math.floor(angle / this.sectorAngle));
    for (const face of this.faces) {
      // Advance counterclockwise from the first touch, then wrap around once.
      const offset = (face.sector - this.startSector + this.radialSegments) % this.radialSegments;
      face.delay = offset / Math.max(1, this.radialSegments - 1) * sweepDuration;
    }
    // Shuffle without replacement so every face has exactly one 200 ms fade.
    for (let index = this.restoreOrder.length - 1; index > 0; index--) {
      const other = Math.floor(Math.random() * (index + 1));
      const face = this.restoreOrder[index];
      this.restoreOrder[index] = this.restoreOrder[other];
      this.restoreOrder[other] = face;
    }
    this.restoreOrder.forEach((faceIndex, rank) => {
      this.faces[faceIndex].restoreDelay = rank / Math.max(1, this.faces.length - 1) *
        (restoreDuration - faceFadeDuration);
    });
    this.elapsed = 0;
    this.phase = 'falling';
    this.materials.forEach(material => { material.depthWrite = false; });
  }

  update(deltaTime) {
    if (this.phase === 'idle' || deltaTime <= 0) return;
    this.elapsed = Math.min(cycleDuration, this.elapsed + deltaTime);
    if (this.elapsed >= cycleDuration) {
      this.positions.array.set(this.restPositions);
      this.normals.array.set(this.restNormals);
      this.opacity.array.fill(1);
      this.positions.needsUpdate = true;
      this.normals.needsUpdate = true;
      this.opacity.needsUpdate = true;
      this.materials.forEach(material => { material.depthWrite = true; });
      this.phase = 'idle';
      return;
    }
    this.phase = this.elapsed < sweepDuration + fallDuration ? 'falling' :
      this.elapsed < restoreStart ? 'wireframe' : 'restoring';
    for (const face of this.faces) {
      let angle = 0;
      let opacity;
      let fallProgress = 0;
      if (this.elapsed < restoreStart) {
        const progress = THREE.MathUtils.clamp((this.elapsed - face.delay) / fallDuration, 0, 1);
        fallProgress = progress;
        opacity = 1 - THREE.MathUtils.smoothstep(progress, 1 - fallFadeDuration / fallDuration, 1);
        if (face.side) angle = fallAngle * progress;
      } else {
        const progress = (this.elapsed - restoreStart - face.restoreDelay) / faceFadeDuration;
        opacity = THREE.MathUtils.smoothstep(progress, 0, 1);
      }
      this.rotation.setFromAxisAngle(face.axis, angle);
      let minY = Infinity;
      for (let index = face.first; index < face.first + 3; index++) {
        this.vertex.fromArray(this.restPositions, index * 3);
        this.normal.fromArray(this.restNormals, index * 3);
        if (angle !== 0) {
          this.vertex.sub(face.center).applyQuaternion(this.rotation).add(face.center);
          this.normal.applyQuaternion(this.rotation);
        }
        if (face.side) this.vertex.addScaledVector(face.outward, fallProgress);
        minY = Math.min(minY, this.vertex.y);
        this.positions.setXYZ(index, this.vertex.x, this.vertex.y, this.vertex.z);
        this.normals.setXYZ(index, this.normal.x, this.normal.y, this.normal.z);
        this.opacity.setX(index, opacity);
      }
      if (fallProgress > 0) {
        // Quadratic travel accelerates the lowest corner downward from rest.
        // Keep the spinning panel clear of the actual floor until it fades.
        const targetMinY = THREE.MathUtils.lerp(face.minY, this.floorY + 0.08,
          fallProgress * fallProgress);
        const drop = targetMinY - minY;
        for (let index = face.first; index < face.first + 3; index++) {
          this.positions.setY(index, this.positions.getY(index) + drop);
        }
      }
    }
    this.positions.needsUpdate = true;
    this.normals.needsUpdate = true;
    this.opacity.needsUpdate = true;
  }
}

export { ConeFaceWave };
