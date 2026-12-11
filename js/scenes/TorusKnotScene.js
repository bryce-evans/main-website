import * as THREE from 'three';
import { configureSceneRendering } from '../SceneRenderConfig.js';

const ENVIRONMENTS = {
  'studio-small-09': {
    reflection: new URL('../../images/environments/studio-small-09.jpg', import.meta.url).href,
    background: new URL('../../images/environments/studio-small-09-background.jpg', import.meta.url).href
  },
  'deep-space': {
    reflection: new URL('../../images/environments/deep-space.jpg', import.meta.url).href,
    background: new URL('../../images/environments/deep-space-background.jpg', import.meta.url).href
  },
  'venice-sunset': {
    reflection: new URL('../../images/environments/venice-sunset.jpg', import.meta.url).href,
    background: new URL('../../images/environments/venice-sunset-background.jpg', import.meta.url).href
  }
};
const ENVIRONMENT_NAMES = Object.keys(ENVIRONMENTS);
const environments = new Map();
const knotGeometries = new Map();
const ballGeometry = new THREE.SphereGeometry(0.085, 32, 24);
const backgroundGeometry = new THREE.SphereGeometry(1, 48, 24);
const METAL_COLORS = [0xe8e8e8, 0xffd36a, 0xc9ac62, 0xd88757, 0x737880];
const BALL_CUTOUT_SCALE = 1.35; // Local spherical opening relative to tube radius
const REVEAL_SECONDS = 0.8;
const RESTORE_SECONDS = 1.4;
const BALL_LAP_SECONDS = 4 / 0.7;
const ROTATION_SPEED = 2 * Math.PI / 60;
// Fixed signed axis mix: knots in one stage share the same rotation and phase.
const ROTATION_VELOCITY = new THREE.Vector3(0.37, -0.61, 0.70)
  .normalize().multiplyScalar(ROTATION_SPEED);

function getEnvironment(source) {
  let environment = environments.get(source.reflection);
  if (!environment) {
    const loader = new THREE.TextureLoader();
    let reflection;
    let background;
    const ready = Promise.all([
      new Promise((resolve, reject) => {
        reflection = loader.load(source.reflection, resolve, undefined, reject);
      }),
      new Promise((resolve, reject) => {
        background = loader.load(source.background, resolve, undefined, reject);
      })
    ]).then(() => {
      environment.loaded = true;
    });
    reflection.mapping = THREE.EquirectangularReflectionMapping;
    reflection.colorSpace = THREE.SRGBColorSpace;
    background.colorSpace = THREE.SRGBColorSpace;
    environment = { reflection, background, ready, loaded: false };
    environments.set(source.reflection, environment);
  }
  return environment;
}

class TorusKnotScene extends THREE.Scene {
  static preloadAssets() {
    // All panorama choices are downloaded before any knot pool is prepared.
    return Promise.all(Object.values(ENVIRONMENTS).map(source => getEnvironment(source).ready));
  }

  constructor(options = {}) {
    super();
    configureSceneRendering(this);
    const size = options.size || 5;
    this.rotationClock = options.rotationClock ?? { startTime: null };
    const source = ENVIRONMENTS[options.environment ??
      ENVIRONMENT_NAMES[Math.floor(Math.random() * ENVIRONMENT_NAMES.length)]];
    const environment = getEnvironment(source);
    this.isReady = environment.loaded;
    this.ready = environment.ready.then(() => {
      this.isReady = true;
    });
    this.environment = environment.reflection;
    // Three's unit skybox does not fill an orthographic viewport. Use a large,
    // camera-centered panorama sphere, with blur baked only into its own map.
    this.backdrop = new THREE.Mesh(backgroundGeometry, new THREE.MeshBasicMaterial({
      map: environment.background,
      side: THREE.BackSide,
      depthWrite: false
    }));
    this.backdrop.scale.setScalar(size * 4);
    if (options.backgroundRotation) this.backdrop.rotation.fromArray(options.backgroundRotation);
    this.backdrop.renderOrder = -1;
    this.backdrop.frustumCulled = false;
    this.backdrop.raycast = () => {};
    const cameraRotation = new THREE.Quaternion();
    const cameraPosition = new THREE.Vector3();
    const rotationDelta = new THREE.Quaternion();
    const followRotation = new THREE.Quaternion();
    let previousCameraRotation = null;
    this.backdrop.onBeforeRender = function(renderer, scene, camera) {
      camera.getWorldQuaternion(cameraRotation);
      if (previousCameraRotation) {
        // Follow most of each orbit step, leaving only 20% of the background
        // sweep. Incremental rotations stay continuous across full revolutions.
        rotationDelta.copy(previousCameraRotation).invert().premultiply(cameraRotation);
        followRotation.identity().slerp(rotationDelta, 0.8);
        this.quaternion.premultiply(followRotation);
        previousCameraRotation.copy(cameraRotation);
      } else {
        previousCameraRotation = cameraRotation.clone();
      }
      cameraPosition.setFromMatrixPosition(camera.matrixWorld);
      this.matrixWorld.compose(cameraPosition, this.quaternion, this.scale);
    };
    this.add(this.backdrop);
    const p = options.p ?? 2;
    const q = options.q ?? 3;
    const geometryKey = `${p},${q}`;
    let knotGeometry = knotGeometries.get(geometryKey);
    if (!knotGeometry) {
      knotGeometry = new THREE.TorusKnotGeometry(0.36, 0.12, 192, 32, p, q);
      knotGeometries.set(geometryKey, knotGeometry);
    }

    this.revealAmount = 0;
    this.revealFrom = 0;
    this.revealTarget = 0;
    this.lastClickTime = null;
    this.proximityPointer = { value: new THREE.Vector2() };
    this.proximityAspect = { value: 1 };
    this.proximityRadius = { value: 0 };
    this.knot = new THREE.Mesh(knotGeometry, new THREE.MeshStandardMaterial({
      color: options.metalColor ?? METAL_COLORS[Math.floor(Math.random() * METAL_COLORS.length)],
      side: THREE.DoubleSide,
      metalness: 1,
      roughness: 0.16,
      envMapIntensity: 1.3
    }));
    this.knot.scale.setScalar(size * 1.2);
    this.add(this.knot);

    const ballCount = options.ballColors?.length ?? Math.abs(p - q) + 2;
    this.balls = Array.from({ length: ballCount }, (_, index) => {
      const ball = new THREE.Mesh(ballGeometry, new THREE.MeshStandardMaterial({
        color: options.ballColors?.[index] ?? METAL_COLORS[Math.floor(Math.random() * METAL_COLORS.length)],
        metalness: 1,
        roughness: 0.12,
        envMapIntensity: 1.6
      }));
      // Inherit the shell's scale and rotation to stay inside its tube.
      this.knot.add(ball);
      return ball;
    });

    this.ballPhases = new Float32Array(ballCount);
    this.clickCutoutRadius = { value: 0 };
    const cutoutUniforms = {
      // Positions stay in the shell's local coordinates and update with the balls.
      knotBallCenters: { value: this.balls.map(ball => ball.position) },
      knotBallPhases: { value: this.ballPhases },
      knotPhaseWindow: { value: 0.25 / Math.max(p, q) },
      knotPhasePeriod: { value: 1 },
      knotClickCutoutRadius: this.clickCutoutRadius,
      knotHoverCutoutRadius: { value: knotGeometry.parameters.tube * BALL_CUTOUT_SCALE },
      knotPointer: this.proximityPointer,
      knotPointerAspect: this.proximityAspect,
      knotPointerRadius: this.proximityRadius
    };
    this.knot.material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, cutoutUniforms);
      shader.vertexShader = `
varying vec3 vKnotPosition;
varying float vKnotPhase;
varying vec4 vKnotClipPosition;
${shader.vertexShader}
`.replace('#include <begin_vertex>', `
#include <begin_vertex>
vKnotPosition = transformed;
vKnotPhase = uv.x;
`).replace('#include <project_vertex>', `
#include <project_vertex>
vKnotClipPosition = gl_Position;
`);
      shader.fragmentShader = `
varying vec3 vKnotPosition;
varying float vKnotPhase;
varying vec4 vKnotClipPosition;
uniform float knotBallPhases[${ballCount}];
uniform float knotPhaseWindow;
uniform float knotPhasePeriod;
uniform mat4 modelViewMatrix;
uniform vec3 knotBallCenters[${ballCount}];
uniform float knotClickCutoutRadius;
uniform float knotHoverCutoutRadius;
uniform vec2 knotPointer;
uniform float knotPointerAspect;
uniform float knotPointerRadius;
${shader.fragmentShader}
`.replace('#include <clipping_planes_fragment>', `
#include <clipping_planes_fragment>
// Clip each opening at the pointer circle, never toggle a whole ball.
// Clip coordinates keep the mask independent of portal render-target size.
vec2 pointerOffset = vKnotClipPosition.xy / vKnotClipPosition.w - knotPointer;
pointerOffset.x *= knotPointerAspect;
float cutoutRadius = knotClickCutoutRadius;
if (knotPointerRadius > 0.0 &&
    dot(pointerOffset, pointerOffset) <= knotPointerRadius * knotPointerRadius) {
  cutoutRadius = knotHoverCutoutRadius;
}
// Keep the inner back wall. Only the local, outward-facing wall can open.
if (gl_FrontFacing && cutoutRadius > 0.0) {
  for (int i = 0; i < ${ballCount}; i++) {
    float phaseDistance = abs(mod(vKnotPhase - knotBallPhases[i] +
      0.5 * knotPhasePeriod, knotPhasePeriod) - 0.5 * knotPhasePeriod);
    vec3 offset = vKnotPosition - knotBallCenters[i];
    // UV proximity selects the ball's own tube, not another nearby winding.
    if (phaseDistance < knotPhaseWindow &&
        dot(offset, offset) < cutoutRadius * cutoutRadius) {
      vec3 viewOffset = mat3(modelViewMatrix) * offset;
      vec3 toCamera = isOrthographic ? vec3(0.0, 0.0, 1.0) : vViewPosition;
      if (dot(viewOffset, toCamera) > 0.0) discard;
    }
  }
}
`);
    };
    this.knot.material.customProgramCacheKey = () => `knot-front-wall-cutout-${ballCount}`;

    // Non-coprime windings retrace the same curve. Space balls over one
    // traversal instead of stacking them at equivalent parameter positions.
    let divisor = p;
    let remainder = q;
    while (remainder !== 0) {
      const next = divisor % remainder;
      divisor = remainder;
      remainder = next;
    }
    cutoutUniforms.knotPhasePeriod.value = 1 / divisor;
    this.ballPhaseStep = 1 / (ballCount * divisor);
    this.ballPhase = Math.random();
    this.updateAnimations(0);
  }

  handleClick(object, now = performance.now() / 1000) {
    if (object !== this.knot && !this.balls.includes(object)) return;
    this.updateAnimations(0, now);
    this.revealFrom = this.revealAmount;
    this.revealTarget = 1 - this.revealTarget;
    this.lastClickTime = now;
    this.updateAnimations(0, now);
  }

  updatePointerProximity(pointer, aspect, radius) {
    if (pointer) this.proximityPointer.value.copy(pointer);
    this.proximityAspect.value = aspect;
    this.proximityRadius.value = pointer ? radius : 0;
  }

  updateAnimations(deltaTime, now = performance.now() / 1000) {
    // Warm-up and clicks use zero delta; only installed, animating scenes start
    // the stage clock. Loading time must not rotate the authored opening pose.
    if (deltaTime > 0) this.rotationClock.startTime ??= now;
    const rotationTime = this.rotationClock.startTime === null ? 0 : now - this.rotationClock.startTime;
    this.knot.rotation.set(
      (ROTATION_VELOCITY.x * rotationTime) % (2 * Math.PI),
      (Math.PI / 2 + ROTATION_VELOCITY.y * rotationTime) % (2 * Math.PI),
      (ROTATION_VELOCITY.z * rotationTime) % (2 * Math.PI)
    );

    // Match TorusKnotGeometry's centerline exactly for every p/q winding.
    const { radius, p, q } = this.knot.geometry.parameters;
    const progress = now / BALL_LAP_SECONDS + this.ballPhase;
    for (let index = 0; index < this.balls.length; index++) {
      this.ballPhases[index] = (progress + index * this.ballPhaseStep) % 1;
      const phase = this.ballPhases[index] * Math.PI * 2;
      const radial = radius * (2 + Math.cos(q * phase)) * 0.5;
      this.balls[index].position.set(
        radial * Math.cos(p * phase),
        radial * Math.sin(p * phase),
        radius * Math.sin(q * phase) * 0.5
      );
    }

    if (this.lastClickTime !== null) {
      const elapsed = Math.max(0, now - this.lastClickTime);
      const duration = this.revealTarget ? REVEAL_SECONDS : RESTORE_SECONDS;
      this.revealAmount = THREE.MathUtils.lerp(this.revealFrom, this.revealTarget,
        THREE.MathUtils.smoothstep(elapsed, 0, duration));
      if (elapsed >= duration) this.lastClickTime = null;
    }

    this.clickCutoutRadius.value = this.knot.geometry.parameters.tube *
      BALL_CUTOUT_SCALE * this.revealAmount;
  }

  dispose() {
    this.knot.material.dispose();
    for (const ball of this.balls) ball.material.dispose();
    this.backdrop.material.dispose();
  }
}

export { TorusKnotScene };
