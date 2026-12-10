// Rebuild with: node scripts/bake-broken-cube.cjs
// Bullet/Ammo is an offline tool only; the page downloads poses, not physics.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

async function main() {
  const root = path.resolve(__dirname, '..');
  const library = path.join(root, 'webgl-portals/modules/three.js/examples/jsm/libs/ammo.wasm.js');
  const context = {
    module: { exports: {} },
    exports: {},
    require,
    process,
    console,
    __dirname: path.dirname(library),
    __filename: library,
    Buffer,
    WebAssembly,
    TextDecoder,
    setTimeout,
    clearTimeout
  };
  vm.runInNewContext(fs.readFileSync(library, 'utf8'), context, { filename: library });
  const Ammo = await context.module.exports({
    wasmBinary: fs.readFileSync(library.replace(/\.js$/, '.wasm'))
  });
  const THREE = await import(pathToFileURL(path.join(root, 'webgl-portals/modules/three.js/build/three.module.js')));
  const configuration = new Ammo.btDefaultCollisionConfiguration();
  const dispatcher = new Ammo.btCollisionDispatcher(configuration);
  const broadphase = new Ammo.btDbvtBroadphase();
  const solver = new Ammo.btSequentialImpulseConstraintSolver();
  const world = new Ammo.btDiscreteDynamicsWorld(dispatcher, broadphase, solver, configuration);
  world.setGravity(new Ammo.btVector3(0, -260, 0));

  function body(halfExtents, mass, position, rotation) {
    const shape = new Ammo.btBoxShape(new Ammo.btVector3(...halfExtents));
    shape.setMargin(0.01);
    const transform = new Ammo.btTransform();
    transform.setIdentity();
    transform.setOrigin(new Ammo.btVector3(...position));
    transform.setRotation(new Ammo.btQuaternion(...rotation));
    const state = new Ammo.btDefaultMotionState(transform);
    const inertia = new Ammo.btVector3(0, 0, 0);
    shape.calculateLocalInertia(mass, inertia);
    const info = new Ammo.btRigidBodyConstructionInfo(mass, state, shape, inertia);
    const result = new Ammo.btRigidBody(info);
    result.setFriction(0.75);
    result.setRestitution(mass ? 0.525 : 1);
    world.addRigidBody(result);
    return result;
  }

  const size = 5;
  const startHeight = 22;
  const camera = new THREE.OrthographicCamera();
  camera.position.set(8.6, 5.3, 12.2);
  camera.lookAt(0, 0, 0);
  // Simulate in screen coordinates: +X right, +Y up, +Z toward the viewer.
  const initialRotation = camera.quaternion.clone().invert();
  body([200, 1, 200], 0, [0, -1, 0], [0, 0, 0, 1]);
  const cube = body([size / 2, size / 2, size / 2], 1, [0, startHeight, 0], initialRotation.toArray());
  cube.setLinearVelocity(new Ammo.btVector3(20, 0, 0));
  cube.setAngularVelocity(new Ammo.btVector3(0.5, -0.5, -1.6));
  cube.setDamping(0.035, 0.08);
  cube.setSleepingThresholds(0.08, 0.08);

  const rate = 120;
  const dt = 1 / (rate * 2);
  const transform = new Ammo.btTransform();
  const quaternion = new THREE.Quaternion();
  const matrix = new THREE.Matrix4();
  const samples = [];
  const bounds = { minX: Infinity, maxX: -Infinity };
  const impacts = [];
  let quietSteps = 0;
  let previousYVelocity = 0;

  function record() {
    cube.getMotionState().getWorldTransform(transform);
    const p = transform.getOrigin();
    const q = transform.getRotation();
    quaternion.set(q.x(), q.y(), q.z(), q.w()).normalize();
    matrix.makeRotationFromQuaternion(quaternion);
    const m = matrix.elements;
    const supportY = size / 2 * (Math.abs(m[1]) + Math.abs(m[5]) + Math.abs(m[9]));
    const supportX = size / 2 * (Math.abs(m[0]) + Math.abs(m[4]) + Math.abs(m[8]));
    // Bullet allows a tiny contact slop. Bake non-penetrating visible poses.
    samples.push([p.x(), Math.max(p.y(), supportY), p.z(), ...quaternion.toArray()].map(v => Number(v.toFixed(6))));
    bounds.minX = Math.min(bounds.minX, p.x() - supportX);
    bounds.maxX = Math.max(bounds.maxX, p.x() + supportX);
  }
  record();
  for (let step = 1; step <= rate * 2 * 20; step++) {
    world.stepSimulation(dt, 0);
    const velocity = cube.getLinearVelocity();
    const angular = cube.getAngularVelocity();
    if (previousYVelocity < -2 && velocity.y() > 2) impacts.push(Number((step * dt).toFixed(3)));
    previousYVelocity = velocity.y();
    const speed = Math.hypot(velocity.x(), velocity.y(), velocity.z());
    const spin = Math.hypot(angular.x(), angular.y(), angular.z());
    quietSteps = speed < 0.08 && spin < 0.08 ? quietSteps + 1 : 0;
    if (step % 2 === 0) record();
    if (quietSteps >= rate * 2 && step % 2 === 0) break;
  }
  if (quietSteps < rate * 2) throw new Error('Cube did not settle; do not publish a truncated bake');
  const data = { rate, size, startHeight, bounds, samples };
  const destination = path.join(root, 'js/data/broken-cube-motion.json');
  fs.writeFileSync(destination, JSON.stringify(data) + '\n');
  console.log(JSON.stringify({ destination, poses: samples.length, seconds: (samples.length - 1) / rate, impacts, bounds, restingPosition: samples.at(-1).slice(0, 3) }, null, 2));
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
