import * as THREE from 'three';

const PATH_COUNT = 200;
const SURFACE_OFFSET = 0.015;

// The GLB's appearance comes from a baked emissive atlas. Report its original
// sRGB texel at the final hit, not accumulated light or a normalized albedo.
function textureSampler(model) {
  let texture;
  model.traverse(object => {
    if (object.isMesh) texture = object.material.emissiveMap;
  });
  const image = texture.image;
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const uv = new THREE.Vector2();
  return hit => {
    uv.copy(hit.uv);
    texture.transformUv(uv);
    const x = Math.min(canvas.width - 1, Math.max(0, Math.floor(uv.x * canvas.width)));
    const y = Math.min(canvas.height - 1, Math.max(0, Math.floor(uv.y * canvas.height)));
    const offset = (y * canvas.width + x) * 4;
    return `rgb(${pixels[offset]}, ${pixels[offset + 1]}, ${pixels[offset + 2]})`;
  };
}

function generateLightPaths(model) {
  model.updateMatrixWorld(true);
  const sampleColor = textureSampler(model);
  // Fixed seed keeps hover choices stable across scenes and reloads.
  let seed = 7319;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const raycaster = new THREE.Raycaster();
  raycaster.near = SURFACE_OFFSET;
  const normalMatrix = new THREE.Matrix3();
  const normal = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const bitangent = new THREE.Vector3();
  const origin = new THREE.Vector3();
  const hits = [];
  const paths = [];

  // Cosine-weighted diffuse (power 1), or a broad Phong lobe (power 20).
  const sampleLobe = (around, power) => {
    axis.set(Math.abs(around.y) < 0.9 ? 0 : 1, Math.abs(around.y) < 0.9 ? 1 : 0, 0);
    tangent.crossVectors(axis, around).normalize();
    bitangent.crossVectors(around, tangent);
    const cosine = Math.pow(random(), 1 / (power + 1));
    const sine = Math.sqrt(1 - cosine * cosine);
    const angle = random() * Math.PI * 2;
    return direction.copy(around).multiplyScalar(cosine)
      .addScaledVector(tangent, sine * Math.cos(angle))
      .addScaledVector(bitangent, sine * Math.sin(angle)).normalize();
  };

  for (let attempt = 0; paths.length < PATH_COUNT && attempt < 20000; attempt++) {
    // Bounds of the model's square ceiling emitter. Start just below the
    // ceiling (y=4.976), since the baked light quad sits above it at y=5.024.
    origin.set(THREE.MathUtils.lerp(-1.186, 1.204, random()), 4.95,
      THREE.MathUtils.lerp(-1.224, 1.161, random()));
    const points = [origin.clone()];
    let endpointColor;
    const segmentCount = 3 + Math.floor(random() * 3);
    normal.set(0, -1, 0);
    sampleLobe(normal, 1);

    for (let segment = 0; segment < segmentCount; segment++) {
      raycaster.set(origin, direction);
      hits.length = 0;
      raycaster.intersectObject(model, true, hits);
      if (!hits.length) break; // Discard paths escaping through the open front.
      const hit = hits[0];
      normalMatrix.getNormalMatrix(hit.object.matrixWorld);
      normal.copy(hit.face.normal).applyMatrix3(normalMatrix).normalize();
      if (normal.dot(direction) > 0) normal.negate();
      points.push(hit.point.clone());
      if (segment === segmentCount - 1) endpointColor = sampleColor(hit);
      origin.copy(hit.point).addScaledVector(normal, SURFACE_OFFSET);
      if (random() < 0.25) {
        const reflected = direction.clone().reflect(normal);
        sampleLobe(reflected, 20);
        if (direction.dot(normal) <= 0) sampleLobe(normal, 1);
      } else {
        sampleLobe(normal, 1);
      }
    }

    if (points.length === segmentCount + 1) {
      paths.push({ points, rgb: endpointColor });
    }
  }
  if (paths.length !== PATH_COUNT) throw new Error('Could not generate 200 complete Cornell light paths');
  return paths;
}

export { generateLightPaths };
