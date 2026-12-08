import * as THREE from 'three';

const fallDuration = 1.2;
const wireframeHold = 0.3;
const faceFadeDuration = 0.2;
const fallFadeDuration = 0.2;
const restoreWindow = 3;
const fallAngle = Math.PI * 2;

class ConeFaceWave {
  constructor(object, scene) {
    this.object = object;
    this.hoveredFace = null;
    this.activeFaces = 0;
    const source = object.geometry;
    const { radius, height, radialSegments, thetaStart, thetaLength } = source.parameters;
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
        elapsed: null,
        restoreAt: 0,
        minY,
        center: new THREE.Vector3(x / 3, y / 3, z / 3),
        outward: new THREE.Vector3(Math.sin(midAngle), 0, Math.cos(midAngle)).multiplyScalar(radius * 0.2),
        axis: new THREE.Vector3(Math.cos(midAngle), 0, -Math.sin(midAngle))
      });
    }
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

    // Inset the stationary wireframe so intact faces hide it until they fall away.
    this.wireframe = new THREE.LineSegments(new THREE.WireframeGeometry(source),
      new THREE.LineBasicMaterial({ color: this.materials[0].color, depthWrite: false }));
    this.wireframe.scale.setScalar(0.98);
    this.wireframe.renderOrder = 1;
    this.wireframe.raycast = () => {};
    object.add(this.wireframe);

    // Two-sided picking reaches the interior faces through dropped triangles.
    // Keep the original surface as the target, but remove active faces from it.
    const proxy = new THREE.Mesh(source, object.material);
    object.raycast = (raycaster, intersections) => {
      proxy.matrixWorld.copy(object.matrixWorld);
      const firstHit = intersections.length;
      proxy.raycast(raycaster, intersections);
      let writeIndex = firstHit;
      for (let index = firstHit; index < intersections.length; index++) {
        const hit = intersections[index];
        if (this.faces[hit.faceIndex].elapsed !== null) continue;
        hit.object = object;
        intersections[writeIndex++] = hit;
      }
      intersections.length = writeIndex;
    };
    geometry.computeBoundingBox();
    geometry.boundingBox.expandByScalar(2 * Math.hypot(radius, height));
    geometry.computeBoundingSphere();
    geometry.boundingSphere.radius += 2 * Math.hypot(radius, height);
    // The scene owns current materials and the overlay. Only the hidden source
    // used by the picking proxy follows the replacement geometry's lifetime.
    geometry.addEventListener('dispose', () => source.dispose());
  }

  setHovered(faceIndex = null) {
    const face = this.faces[faceIndex] || null;
    if (face === this.hoveredFace) return;
    this.hoveredFace = face;
    if (!face || face.elapsed !== null) return;
    face.elapsed = 0;
    face.restoreAt = fallDuration + wireframeHold + Math.random() * (restoreWindow - faceFadeDuration);
    this.activeFaces++;
    this.materials.forEach(material => { material.depthWrite = false; });
  }

  update(deltaTime) {
    if (!this.activeFaces || deltaTime <= 0) return;
    for (const face of this.faces) {
      if (face.elapsed === null) continue;
      const cycleDuration = face.restoreAt + faceFadeDuration;
      face.elapsed = Math.min(cycleDuration, face.elapsed + deltaTime);
      let angle = 0;
      let opacity;
      let fallProgress = 0;
      if (face.elapsed < face.restoreAt) {
        const progress = THREE.MathUtils.clamp(face.elapsed / fallDuration, 0, 1);
        fallProgress = progress;
        opacity = 1 - THREE.MathUtils.smoothstep(progress, 1 - fallFadeDuration / fallDuration, 1);
        if (face.side) angle = fallAngle * progress;
      } else {
        const progress = (face.elapsed - face.restoreAt) / faceFadeDuration;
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
      if (face.elapsed >= cycleDuration) {
        face.elapsed = null;
        this.activeFaces--;
      }
    }
    this.positions.needsUpdate = true;
    this.normals.needsUpdate = true;
    this.opacity.needsUpdate = true;
    if (!this.activeFaces) this.materials.forEach(material => { material.depthWrite = true; });
  }
}

export { ConeFaceWave };
