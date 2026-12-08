// Development-only baker, used by scripts/generate-cornell-light-paths.html.
// Website scenes load the saved JSON instead of importing this module.
import * as THREE from 'three';

const PATH_COUNT = 500;
const GENERAL_PATH_COUNT = 300;
const COLOR_BLEED_PATH_COUNT = 40;
const COVERAGE_CANDIDATES = 32;
const MAX_BOUNCES = 2;
const INDIRECT_MAX_BOUNCES = 3;
const CONTINUATION_PROBABILITY = 0.45;
const SPECULAR_PROBABILITY = 0.85;
const REFLECTION_POWER = 80;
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
  const sample = new Uint8Array(3);
  return hit => {
    uv.copy(hit.uv);
    texture.transformUv(uv);
    const x = Math.min(canvas.width - 1, Math.max(0, Math.floor(uv.x * canvas.width)));
    const y = Math.min(canvas.height - 1, Math.max(0, Math.floor(uv.y * canvas.height)));
    const offset = (y * canvas.width + x) * 4;
    sample[0] = pixels[offset];
    sample[1] = pixels[offset + 1];
    sample[2] = pixels[offset + 2];
    return sample;
  };
}

function generateLightPaths(model) {
  model.updateMatrixWorld(true);
  const sampleColor = textureSampler(model);
  const roomBounds = new THREE.Box3().setFromObject(model);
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
  const reflected = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const bitangent = new THREE.Vector3();
  const origin = new THREE.Vector3();
  const hits = [];
  const paths = [];
  let coverageCandidate = null;
  let coverageDistance = -1;
  let coverageSamples = 0;

  // Cosine-weighted emission/diffuse scattering, or a rough mirror lobe.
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

  for (let attempt = 0; paths.length < PATH_COUNT && attempt < 200000; attempt++) {
    const indirect = paths.length >= GENERAL_PATH_COUNT;
    // Keep a small red/green reserve, then fill gaps across the whole room.
    const targeted = indirect && paths.length < GENERAL_PATH_COUNT + COLOR_BLEED_PATH_COUNT;
    const wallSide = paths.length % 2;
    let reflectedFromWall = false;
    let matchingEndpoint = !targeted;
    // Bounds of the model's square ceiling emitter. Start just below the
    // ceiling (y=4.976), since the baked light quad sits above it at y=5.024.
    origin.set(THREE.MathUtils.lerp(-1.186, 1.204, random()), 4.95,
      THREE.MathUtils.lerp(-1.224, 1.161, random()));
    const points = [origin.clone()];
    let endpointColor;
    // Preserve the original short paths; additions require at least one bounce
    // and permit one extra reflection before terminating.
    const maxBounces = indirect ? INDIRECT_MAX_BOUNCES : MAX_BOUNCES;
    let segmentCount = indirect ? 2 : 1;
    while (segmentCount <= maxBounces && random() < CONTINUATION_PROBABILITY) segmentCount++;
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
      if (segment === segmentCount - 1) {
        const rgb = sampleColor(hit);
        endpointColor = `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
        if (targeted) {
          // The GLB combines room and blocks in one mesh. Interior hits exclude
          // the six room boundary planes; baked chroma identifies color bleed.
          const point = hit.point;
          const onBlock = point.x > roomBounds.min.x + 0.1 && point.x < roomBounds.max.x - 0.1 &&
            point.y > roomBounds.min.y + 0.1 && point.y < roomBounds.max.y - 0.1 &&
            point.z > roomBounds.min.z + 0.1 && point.z < roomBounds.max.z - 0.1;
          const tint = rgb[wallSide];
          matchingEndpoint = reflectedFromWall && onBlock &&
            tint > rgb[1 - wallSide] * 1.05 + 3 && tint > rgb[2] * 1.05 + 3;
        }
        break;
      }
      if (targeted) {
        const wallX = wallSide === 0 ? roomBounds.min.x : roomBounds.max.x;
        if (Math.abs(hit.point.x - wallX) < 0.1 && Math.abs(normal.x) > 0.99) reflectedFromWall = true;
      }
      origin.copy(hit.point).addScaledVector(normal, SURFACE_OFFSET);
      if (random() < SPECULAR_PROBABILITY) {
        reflected.copy(direction).reflect(normal);
        // Reject below-surface samples without changing scattering models at
        // grazing angles. The lobe stays centered on the mirror direction.
        do {
          sampleLobe(reflected, REFLECTION_POWER);
        } while (direction.dot(normal) <= 0);
      } else {
        sampleLobe(normal, 1);
      }
    }

    if (points.length === segmentCount + 1 && matchingEndpoint) {
      const path = { points, rgb: endpointColor };
      if (indirect && !targeted) {
        // Best-candidate sampling spreads endpoints without altering ray physics.
        // Recompute against all accepted points, including the color-bleed reserve.
        const endpoint = points[points.length - 1];
        let distance = Infinity;
        for (const existing of paths) {
          distance = Math.min(distance, endpoint.distanceToSquared(existing.points[existing.points.length - 1]));
        }
        if (distance > coverageDistance) {
          coverageCandidate = path;
          coverageDistance = distance;
        }
        if (++coverageSamples < COVERAGE_CANDIDATES) continue;
        paths.push(coverageCandidate);
        coverageCandidate = null;
        coverageDistance = -1;
        coverageSamples = 0;
      } else {
        paths.push(path);
      }
    }
  }
  if (paths.length !== PATH_COUNT) throw new Error(`Could not generate ${PATH_COUNT} complete Cornell light paths`);
  return paths;
}

export { generateLightPaths };
