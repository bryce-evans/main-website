import * as THREE from 'three';
import { CubePortalLayout } from '../webgl-portals/src/layouts/CubePortalLayout.js';
import { renderPortals } from '../webgl-portals/src/PortalRenderer.js';
import { BoxGeometryScene } from './scenes/BoxGeometryScene.js';

// Freeze the opening view's portal boundaries into the surface, not just each
// face's base hue: a single inner face can be seen through several outer rooms.
function bakePiece(renderer, rooms, direction) {
  const targetOptions = { depthBuffer: false };
  const samples = rooms.map(() => new THREE.WebGLRenderTarget(256, 256, targetOptions));
  const camera = new THREE.OrthographicCamera(-2.5, 2.5, 2.5, -2.5, 0.1, 20);
  const normal = new THREE.Vector3();
  const up = new THREE.Vector3();
  const right = new THREE.Vector3();
  const composite = new THREE.ShaderMaterial({
    uniforms: {
      green: { value: samples[0].texture },
      red: { value: samples[1].texture },
      blue: { value: samples[2].texture },
      direction: { value: direction },
      normal: { value: normal },
      up: { value: up },
      right: { value: right }
    },
    vertexShader: `
      varying vec2 surfaceUV;
      void main() {
        surfaceUV = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D green, red, blue;
      uniform vec3 direction, normal, up, right;
      varying vec2 surfaceUV;
      void main() {
        vec3 point = 2.5 * normal + 5.0 *
          ((surfaceUV.x - 0.5) * right + (surfaceUV.y - 0.5) * up);
        vec3 exitDistance = (vec3(5.0) - point) / direction;
        if (exitDistance.x <= exitDistance.y && exitDistance.x <= exitDistance.z) {
          gl_FragColor = texture2D(green, surfaceUV);
        } else if (exitDistance.y <= exitDistance.z) {
          gl_FragColor = texture2D(red, surfaceUV);
        } else {
          gl_FragColor = texture2D(blue, surfaceUV);
        }
      }
    `,
    depthTest: false,
    depthWrite: false
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), composite);
  const bakeScene = new THREE.Scene();
  bakeScene.add(quad);
  // BoxGeometry's +X, -X, +Y, -Y, +Z, -Z UV orientations.
  const faces = [
    [1, 0, 0, 0, 1, 0],
    [-1, 0, 0, 0, 1, 0],
    [0, 1, 0, 0, 0, -1],
    [0, -1, 0, 0, 0, 1],
    [0, 0, 1, 0, 1, 0],
    [0, 0, -1, 0, 1, 0]
  ];
  const targets = [];
  const materials = [];
  for (const face of faces) {
    normal.fromArray(face);
    up.fromArray(face, 3);
    right.crossVectors(up, normal);
    camera.position.copy(normal).multiplyScalar(8);
    camera.up.copy(up);
    camera.lookAt(0, 0, 0);
    for (let index = 0; index < rooms.length; index++) {
      renderer.setRenderTarget(samples[index]);
      renderer.render(rooms[index], camera);
    }
    const target = new THREE.WebGLRenderTarget(256, 256, targetOptions);
    renderer.setRenderTarget(target);
    renderer.render(bakeScene, camera);
    targets.push(target);
    // Unlit: rotating the detached object must never relight its baked colors.
    materials.push(new THREE.MeshBasicMaterial({ map: target.texture }));
  }
  renderer.setRenderTarget(null);
  for (const sample of samples) sample.dispose();
  quad.geometry.dispose();
  composite.dispose();
  return { mesh: new THREE.Mesh(new THREE.BoxGeometry(5, 5, 5), materials), targets };
}

export async function mountBrokenCube(container, stage, homeLink) {
  const response = await fetch(new URL('./data/broken-cube-motion.json', import.meta.url));
  if (!response.ok) throw new Error(`Could not load the cube motion: ${response.status}`);
  const motion = await response.json();
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.domElement.setAttribute('aria-hidden', 'true');
  const rooms = [
    new BoxGeometryScene({ size: 5, room_hue: 137, geo_hue: 80 }),
    new BoxGeometryScene({ size: 5, room_hue: 350, geo_hue: 53 }),
    new BoxGeometryScene({ size: 5, room_hue: 219, geo_hue: 330 })
  ];
  const camera = new THREE.OrthographicCamera(-12, 12, 9, -9, 0.1, 100);
  camera.position.set(8.6, 5.3, 12.2);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const direction = camera.position.clone().normalize();
  // Roll only the shell's view; the detached piece keeps its baked camera.
  const shellCamera = camera.clone();
  const { mesh: piece, targets } = bakePiece(renderer, rooms, direction);
  for (const room of rooms) {
    const subject = room.children.find(child => child.isMesh && child.material.side === THREE.FrontSide);
    subject.visible = false;
  }
  const shellScene = new THREE.Scene();
  const portal = new CubePortalLayout(
    [rooms[0], rooms[0], rooms[1], rooms[1], rooms[2], rooms[2]],
    shellCamera, renderer, { size: 10 }
  );
  shellScene.add(portal);
  const pieceScene = new THREE.Scene();
  pieceScene.add(piece);
  const screenRight = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  const screenUp = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
  const viewRotation = camera.quaternion.clone();
  const position = new THREE.Vector3();
  const nextPosition = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const nextRotation = new THREE.Quaternion();
  const rotationMatrix = new THREE.Matrix4();
  // The baked collision response can move toward the viewer. Keep the entire
  // path in the camera's depth range without changing orthographic framing.
  camera.position.multiplyScalar(3);
  const hold = 0.65;
  const duration = hold + (motion.samples.length - 1) / motion.rate;
  const tiltDuration = 0.12;
  const tiltAngle = THREE.MathUtils.degToRad(15);
  let shellTilt = -1;
  let shellNeedsRender = true;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let elapsed = 0;
  let previousTime = null;
  let frame = 0;
  let disposed = false;

  function draw() {
    const sampleTime = reducedMotion.matches ? duration : Math.max(elapsed - hold, 0);
    const sample = Math.min(sampleTime * motion.rate, motion.samples.length - 1);
    const index = Math.floor(sample);
    const start = motion.samples[index];
    const end = motion.samples[Math.min(index + 1, motion.samples.length - 1)];
    const blend = sample - index;
    position.fromArray(start).lerp(nextPosition.fromArray(end), blend);
    rotation.fromArray(start, 3).slerp(nextRotation.fromArray(end, 3), blend);
    rotationMatrix.makeRotationFromQuaternion(rotation);
    const m = rotationMatrix.elements;
    const support = motion.size / 2 * (Math.abs(m[1]) + Math.abs(m[5]) + Math.abs(m[9]));
    // Interpolating between valid contact poses can dip a rotating corner below
    // the plane. Preserve the same non-penetrating floor between baked samples.
    position.y = Math.max(position.y, support);
    piece.position.copy(screenRight).multiplyScalar(position.x)
      .addScaledVector(screenUp, position.y - motion.startHeight)
      .addScaledVector(direction, position.z);
    piece.quaternion.copy(viewRotation).multiply(rotation);
    const tiltProgress = reducedMotion.matches ? 1 : THREE.MathUtils.clamp((elapsed - hold) / tiltDuration, 0, 1);
    const tilt = tiltAngle * (1 - (1 - tiltProgress) ** 3);
    if (tilt !== shellTilt) {
      shellCamera.quaternion.copy(viewRotation);
      shellCamera.rotateZ(tilt);
      shellTilt = tilt;
      shellNeedsRender = true;
    }
    if (shellNeedsRender) {
      renderPortals(shellScene, shellCamera, renderer);
      shellNeedsRender = false;
    }
    renderer.autoClear = true;
    renderer.render(shellScene, shellCamera);
    // The piece is a separate object, not a portal subject. Composite after the
    // shell so the portal's outer depth cannot hide the cube as it falls out.
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(pieceScene, camera);
    renderer.autoClear = true;
  }

  function animate(time) {
    if (previousTime !== null) elapsed += (time - previousTime) / 1000;
    previousTime = time;
    draw();
    if (elapsed < duration) frame = requestAnimationFrame(animate);
  }

  function updateMotion() {
    cancelAnimationFrame(frame);
    previousTime = null;
    if (disposed || document.hidden) return;
    draw();
    if (!reducedMotion.matches && elapsed < duration) frame = requestAnimationFrame(animate);
  }

  function resize() {
    const rect = container.getBoundingClientRect();
    const { width, height } = rect;
    if (!width || !height) return;
    const floor = homeLink.getBoundingClientRect().bottom - rect.top;
    // Fit the full precomputed path, not changing projected bounds each frame.
    // The floor stays at the actual link baseline across fonts and breakpoints.
    // Shorter motion must not enlarge the cubes or move the opening vertically.
    // Retain the previous bake's framing envelope, expanding only if necessary.
    const maxX = Math.max(16.15, motion.bounds.maxX);
    const originX = width / 2;
    const scale = Math.min(
      stage.getBoundingClientRect().width / 24,
      (width - originX - 8) / maxX,
      floor / (motion.startHeight + 8)
    );
    const originY = floor - motion.startHeight * scale;
    renderer.setSize(width, height, false);
    camera.left = -originX / scale;
    camera.right = (width - originX) / scale;
    camera.top = originY / scale;
    camera.bottom = -(height - originY) / scale;
    camera.updateProjectionMatrix();
    shellCamera.copy(camera);
    shellTilt = -1;
    // Refresh portal views only during the short tilt or after a resize.
    shellNeedsRender = true;
    draw();
  }
  container.appendChild(renderer.domElement);
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  observer.observe(stage);
  observer.observe(homeLink);
  resize();
  updateMotion();
  reducedMotion.addEventListener('change', updateMotion);
  document.addEventListener('visibilitychange', updateMotion);
  window.addEventListener('pagehide', event => {
    if (event.persisted) {
      cancelAnimationFrame(frame);
      previousTime = null;
      return;
    }
    disposed = true;
    cancelAnimationFrame(frame);
    observer.disconnect();
    reducedMotion.removeEventListener('change', updateMotion);
    document.removeEventListener('visibilitychange', updateMotion);
    for (const face of portal.children) {
      face.material.dispose();
      face.geometry.dispose();
    }
    for (const room of rooms) room.dispose();
    piece.geometry.dispose();
    for (const material of piece.material) material.dispose();
    for (const target of targets) target.dispose();
    renderer.dispose();
  });
  window.addEventListener('pageshow', updateMotion);
}
