import * as THREE from 'three';
import { OrbitControls } from '../webgl-portals/modules/three.js/examples/jsm/controls/OrbitControls.js';
import { FullScreenQuad } from '../webgl-portals/modules/three.js/examples/jsm/postprocessing/Pass.js';
import { CubePortalLayout } from '../webgl-portals/src/layouts/CubePortalLayout.js';
import { renderPortals } from '../webgl-portals/src/PortalRenderer.js';
import { PortalHoverManager } from './interactions/PortalHoverManager.js';
import { OrbitGestureRecovery } from './interactions/OrbitGestureRecovery.js';
import { CubePlaybook } from './CubePlaybook.js';

const RESTING_CAMERA_AZIMUTH = 0.62;

// Resume after a paint, not in the animation callback's microtask checkpoint.
function waitForPreparationFrame() {
  return new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

// Preserve the existing mobile camera framing independently of page layout.
function isMobileDevice() {
  let check = false;
  (function(a) {
    if (/(android|bb\d+|meego).+mobile|avantgo|bada\/|blackberry|blazer|compal|elaine|fennec|hiptop|iemobile|ip(hone|od)|iris|kindle|lge |maemo|midp|mmp|mobile.+firefox|netfront|opera m(ob|in)i|palm( os)?|phone|p(ixi|re)\/|plucker|pocket|psp|series(4|6)0|symbian|treo|up\.(browser|link)|vodafone|wap|windows ce|xda|xiino|android|ipad|playbook|silk/i
      .test(a) ||
      /1207|6310|6590|3gso|4thp|50[1-6]i|770s|802s|a wa|abac|ac(er|oo|s-)|ai(ko|rn)|al(av|ca|co)|amoi|an(ex|ny|yw)|aptu|ar(ch|go)|as(te|us)|attw|au(di|-m|r |s )|avan|be(ck|ll|nq)|bi(lb|rd)|bl(ac|az)|br(e|v)w|bumb|bw-(n|u)|c55\/|capi|ccwa|cdm-|cell|chtm|cldc|cmd-|co(mp|nd)|craw|da(it|ll|ng)|dbte|dc-s|devi|dica|dmob|do(c|p)o|ds(12|-d)|el(49|ai)|em(l2|ul)|er(ic|k0)|esl8|ez([4-7]0|os|wa|ze)|fetc|fly(-|_)|g1 u|g560|gene|gf-5|g-mo|go(\.w|od)|gr(ad|un)|haie|hcit|hd-(m|p|t)|hei-|hi(pt|ta)|hp( i|ip)|hs-c|ht(c(-| |_|a|g|p|s|t)|tp)|hu(aw|tc)|i-(20|go|ma)|i230|iac( |-|\/)|ibro|idea|ig01|ikom|im1k|inno|ipaq|iris|ja(t|v)a|jbro|jemu|jigs|kddi|keji|kgt( |\/)|klon|kpt |kwc-|kyo(c|k)|le(no|xi)|lg( g|\/(k|l|u)|50|54|-[a-w])|libw|lynx|m1-w|m3ga|m50\/|ma(te|ui|xo)|mc(01|21|ca)|m-cr|me(rc|ri)|mi(o8|oa|ts)|mmef|mo(01|02|bi|de|do|t(-| |o|v)|zz)|mt(50|p1|v )|mwbp|mywa|n10[0-2]|n20[2-3]|n30(0|2)|n50(0|2|5)|n7(0(0|1)|10)|ne((c|m)-|on|tf|wf|wg|wt)|nok(6|i)|nzph|o2im|op(ti|wv)|oran|owg1|p800|pan(a|d|t)|pdxg|pg(13|-([1-8]|c))|phil|pire|pl(ay|uc)|pn-2|po(ck|rt|se)|prox|psio|pt-g|qa-a|qc(07|12|21|32|60|-[2-7]|i-)|qtek|r380|r600|raks|rim9|ro(ve|zo)|s55\/|sa(ge|ma|mm|ms|ny|va)|sc(01|h-|oo|p-)|sdk\/|se(c(-|0|1)|47|mc|nd|ri)|sgh-|shar|sie(-|m)|sk-0|sl(45|id)|sm(al|ar|b3|it|t5)|so(ft|ny)|sp(01|h-|v-|v )|sy(01|mb)|t2(18|50)|t6(00|10|18)|ta(gt|lk)|tcl-|tdg-|tel(i|m)|tim-|t-mo|to(pl|sh)|ts(70|m-|m3|m5)|tx-9|up(\.b|g1|si)|utst|v400|v750|veri|vi(rg|te)|vk(40|5[0-3]|-v)|vm40|voda|vulc|vx(52|53|60|61|70|80|81|83|85|98)|w3c(-| )|webc|whit|wi(g |nc|nw)|wmlb|wonu|x700|yas-|your|zeto|zte-/i
      .test(a.substr(0, 4))) check = true;
  })(navigator.userAgent || navigator.vendor || window.opera);
  return check;
}

class MainPortalCube {
  constructor(target) {
    target = target || document.body;
    const width = target.offsetWidth;
    const height = target.offsetHeight;
    const params = new URLSearchParams(window.location.search);
    this.playbook = new CubePlaybook(params);
    this.cornellDemo = this.playbook.sceneOverride === 'cornell-box';

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(window.devicePixelRatio);
    this.renderer.setSize(width, height);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.localClippingEnabled = true;

    this.renderer.domElement.style.opacity = '0';
    target.setAttribute('aria-busy', 'true');
    target.appendChild(this.renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = null;
    scene.add(new THREE.AmbientLight(0xffffff));
    this.scene = scene;

    const mobile = isMobileDevice();
    // iPad desktop-mode user agents must not impose the desktop pixel-size cap.
    const tablet = window.matchMedia(
      '(hover: none) and (pointer: coarse) and (min-device-width: 600px) and (min-device-height: 600px)'
    ).matches;
    // A fixed view of the cube's bounding sphere clears every orbit angle.
    // Never refit to projected bounds: that changes apparent scale while turning.
    const cam_size = tablet ?
      Math.min(width, height) * 0.98 / (5 * Math.sqrt(3)) :
      (mobile ? 105 : 60) * Math.min(1, width / (mobile ? 940.8 : 537.6));

    // Fixed-distance orbiting and the 20-unit camera-centered knot backdrop fit
    // within 50 units. A 1000-unit range wastes 24-bit orthographic depth precision
    // at Cornell's shallow floor/frame joins, making fitted corners flicker.
    const camera = new THREE.OrthographicCamera(width / -cam_size, width / cam_size, height / cam_size, height / -cam_size, 1, 50);

    // Previews that skip the intro start at the normal cube's resting angle.
    const orbitRadius = Math.hypot(8.6, 12.2);
    camera.position.set(
      Math.cos(RESTING_CAMERA_AZIMUTH) * orbitRadius,
      5.3,
      Math.sin(RESTING_CAMERA_AZIMUTH) * orbitRadius
    );
    camera.lookAt(new THREE.Vector3(0, 0, 0));
    this.camera = camera;

    this.createOrbitControls();

    /*
        POSITIONS OF SCENES ON THE CUBE FROM INITIAL VIEW
                       .
                   .       .
               .               .
        (1) .         2            . (5)
           .   .               .   .
           .       .       .       .
           .           .           .
           .    4      .     0     .
           .           .           .
               .       .       .
                   .   .   .
                       .
                      (3)

         */

    this.debug_mode = false;
    this.debug_scene_index = -1;
    this.isReady = false;
    this.hoverManager = new PortalHoverManager(this.renderer, scene, camera);
    this.orbitRecovery = new OrbitGestureRecovery(this.renderer.domElement, () => {
      this.hoverManager.cancelPointerGesture();
      this.createOrbitControls();
    });
    this.ready = this.initialize(target);
    $(document).keydown(function(event) {
      if (event.which == 32) {
        // space bar: Show debug pane.
        $('#debug_uvs').show();
        this.show_debug_uvs = true;
      }
      // D key: Toggle debug mode
      if (event.which == 68) {
        this.debug_mode = !this.debug_mode;
        this.debug_scene_index = -1;
        console.log('Debug mode:', this.debug_mode ? 'ON' : 'OFF');

        // Show/hide debug indicator
        if (this.debug_mode) {
          $('#debug-indicator').show();
          $('#debug-scene').text('Press 1-6 for scenes, 0 for all');
          console.log('Press 1-6 to view individual portal scenes, 0 to view all');
        } else {
          $('#debug-indicator').hide();
        }
      }
      // Number keys 0-6: Select scene to debug
      if (this.debug_mode && event.which >= 48 && event.which <= 54) {
        this.debug_scene_index = event.which - 48 - 1; // 0 key = -1 (all scenes)
        if (this.debug_scene_index === -1) {
          $('#debug-scene').text('Viewing: Portal cube (all scenes)');
          console.log('Viewing: Portal cube (all scenes)');
        } else {
          const sceneNames = ['Right (Green)', 'Random', 'Top (Red)', 'Random', 'Left (Blue)', 'Random'];
          $('#debug-scene').text('Scene ' + (this.debug_scene_index + 1) + ': ' + sceneNames[this.debug_scene_index]);
          console.log('Viewing scene', this.debug_scene_index, ':', sceneNames[this.debug_scene_index]);
        }
      }
    }.bind(this));
  }

  createOrbitControls() {
    const previous = this.controls;
    previous?.dispose();
    const controls = new OrbitControls(this.camera, this.renderer.domElement);
    if (previous) controls.target.copy(previous.target);
    controls.enableDamping = true;
    controls.dampingFactor = 0.03;
    controls.enableZoom = false;
    controls.enablePan = false;
    controls.addEventListener('start', () => {
      this.userOrbitStarted = true;
    });
    controls.update();
    this.controls = controls;
    window.controls = controls;
  }

  async initialize(target) {
    try {
      await this.playbook.initialize(
        scenes => this.prepareInitialScenes(scenes),
        (scene, side, isCurrent) => this.prepareScene(scene,
          this.portal.children[side].material.getRenderTarget(scene), isCurrent),
        (error, actType) => {
          target.dataset.sceneError = `Could not prepare ${actType}: ${error.message}`;
          target.dispatchEvent(new CustomEvent('cube-scene-error', { detail: { error, actType } }));
        }
      );
      this.isReady = true;
      target.setAttribute('aria-busy', 'false');
    } catch (error) {
      target.setAttribute('aria-busy', 'false');
      this.controls.dispose();
      this.orbitRecovery.dispose();
      this.renderer.dispose();
      throw error;
    }
  }

  async prepareInitialScenes(scenes) {
    await waitForPreparationFrame();
    // Keep the layout private until every target is allocated and each unique
    // scene is prepared. Shared views use the same camera and rendered content.
    const portal = new CubePortalLayout(scenes, this.camera, this.renderer, {
      size: 10,
      debug_height: 256,
      debug_width: 256
    });
    try {
      const prepared = new Set();
      for (let side = 0; side < scenes.length; side++) {
        const target = portal.children[side].material.buffer_texture;
        this.renderer.initRenderTarget(target);
        if (prepared.has(scenes[side])) continue;
        await this.prepareScene(scenes[side], target);
        prepared.add(scenes[side]);
      }
      this.scene.add(portal);
      await waitForPreparationFrame();
      await this.renderer.compileAsync(this.scene, this.camera);
      await waitForPreparationFrame();
      // Warm the outer portal shaders on the real framebuffer, still invisible.
      renderPortals(this.scene, this.camera, this.renderer);
      this.renderer.render(this.scene, this.camera);
      await this.waitForGPU();
      this.portal = portal;
      this.hoverManager.portalCube = portal;
    } catch (error) {
      this.scene.remove(portal);
      for (const face of portal.children) {
        face.material.dispose();
        face.geometry.dispose();
      }
      throw error;
    }
  }

  async waitForGPU(isCurrent = () => true) {
    const gl = this.renderer.getContext();
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!fence) throw new Error('Could not track cube GPU preparation');
    gl.flush();
    try {
      while (isCurrent()) {
        await waitForPreparationFrame();
        const status = gl.clientWaitSync(fence, 0, 0);
        if (status === gl.ALREADY_SIGNALED || status === gl.CONDITION_SATISFIED) return;
        if (status === gl.WAIT_FAILED) throw new Error('Cube GPU preparation failed');
      }
    } finally {
      gl.deleteSync(fence);
    }
  }

  async prepareScene(scene, target, isCurrent = () => true) {
    await scene.ready;
    if (!isCurrent()) return;
    if (scene.isReady === false) throw new Error('Cannot prepare an unloaded cube scene');
    await waitForPreparationFrame();
    if (!isCurrent()) return;
    // Procedural helpers replace geometry/materials; initialize before compiling.
    scene.updateAnimations?.(0, performance.now() / 1000);
    scene.updateMatrixWorld(true);
    const restoreWarmup = scene.beginWarmup?.();
    const renderer = this.renderer;
    try {
      await waitForPreparationFrame();
      if (!isCurrent()) return;
      await scene.prepareRenderer?.(renderer, this.camera, target);
      if (!isCurrent()) return;
      const previous = renderer.getRenderTarget();
      let compiled;
      try {
        renderer.setRenderTarget(target);
        compiled = renderer.compileAsync(scene, this.camera);
      } finally {
        renderer.setRenderTarget(previous);
      }
      await compiled;
      await waitForPreparationFrame();
      if (!isCurrent()) return;
      const previousTarget = renderer.getRenderTarget();
      try {
        renderer.setRenderTarget(target);
        renderer.render(scene, this.camera);
      } finally {
        renderer.setRenderTarget(previousTarget);
      }
      await this.waitForGPU(isCurrent);
    } finally {
      // Hidden interaction variants never leak into an installed scene.
      restoreWarmup?.();
    }
  }

  renderDebugScene(index) {
    const scene = this.portal.scenes[index];
    const renderer = this.renderer;
    if (this.portal.children[index].material.buffer_texture.samples > 0) {
      renderer.render(scene, this.camera);
      return;
    }
    // The canvas context retains native AA for every other scene. Composite the
    // scene's own non-MSAA target instead of drawing it into that context.
    const target = this.portal.children[index].material.buffer_texture;
    // Use the same alpha/color-space composite as the actual portal surface.
    const material = this.portal.children[index].material;
    this.debugQuad ??= new FullScreenQuad(material);
    this.debugQuad.material = material;
    const previous = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(target);
      renderer.render(scene, this.camera);
    } finally {
      renderer.setRenderTarget(previous);
    }
    material.map = target.texture;
    this.debugQuad.render(renderer);
  }

  render() {
    if (!this.isReady) throw new Error('Await cube.ready before rendering');
    if (this.rendering) return;
    this.rendering = true;
    const turn_time = 1500;
    const turn_angle = 5;

    const camera = this.camera;
    const renderer = this.renderer;
    const scene = this.scene;
    const portal = this.portal;
    const self = this;

    // Rotate in prepared scenes only; a missed spare stays pending while hidden.
    this.seen = this.portal.children.map(face => face.isVisible(this.camera));
    this.pendingReplacements = Array(6).fill(false);

    this.swapScenes = function() {
      const advanceAct = this.playbook.isActComplete() && this.playbook.moveToNextAct();
      const visible = this.portal.children.map(face => face.isVisible(this.camera));

      // Collect pending work before installing a batch, so a later sibling
      // cannot be queued again and overwrite its authored opening this frame.
      visible.forEach((isVisible, i) => {
        if (!isVisible && (advanceAct || this.seen[i] || this.playbook.needsSceneForSide(i))) {
          this.pendingReplacements[i] = true;
        }
      });
      visible.forEach((isVisible, i) => {
        if (isVisible || !this.pendingReplacements[i]) return;
        const replacements = this.playbook.getScenesForSide(i);
        if (!replacements) return;
        // Knot entry alone replaces visible siblings too; all later swaps
        // remain hidden-only. Every scene in the batch is already prepared.
        for (const { sideIndex, scene } of replacements) {
          this.pendingReplacements[sideIndex] = false;
          this.portal.scenes[sideIndex].dispose?.();
          this.portal.scenes[sideIndex] = scene;
          this.portal.children[sideIndex].material.scene = scene;
        }
      });
      this.seen = visible;
    }

    // Used to rotate the cube automatically.
    const distance = Math.sqrt(camera.position.x * camera.position.x + camera.position.z * camera.position.z);
    let start_time = null;
    let intro_complete = this.cornellDemo;
    let finishIntro;
    const introFinished = new Promise(resolve => { finishIntro = resolve; });

    function render_loop(time_ms) {
      self.controls.update();
      if (self.userOrbitStarted) intro_complete = true;

      if (!intro_complete) {
        const elapsed = start_time === null ? 0 : Math.max(0, time_ms - start_time);
        const progress = 1 - Math.min(elapsed / turn_time, 1);
        const angle = progress * progress * progress * turn_angle + RESTING_CAMERA_AZIMUTH;
        camera.position.x = Math.cos(angle) * distance;
        camera.position.z = Math.sin(angle) * distance;
        camera.lookAt(0, 0, 0);

        if (elapsed >= turn_time) {
          intro_complete = true;
        }
      }

      // Track every hidden-face transition, including during rapid user rotations.
      if (intro_complete && !self.cornellDemo) self.swapScenes();

      const debugScene = self.debug_mode && self.debug_scene_index >= 0 && self.debug_scene_index < 6;
      self.hoverManager.pointerScene = debugScene ? portal.scenes[self.debug_scene_index] : null;
      self.hoverManager.update();

      if (debugScene) {
        self.renderDebugScene(self.debug_scene_index);
      } else {
        renderPortals(scene, camera, renderer);
        renderer.render(scene, camera);
        if (self.userOrbitStarted && !self.cornellDemo) {
          portal.children.forEach((face, index) => {
            if (face.isVisible(camera)) self.playbook.recordSideShown(index, portal.scenes[index]);
          });
        }
      }

      // The 1.5s intro begins with the first published frame, never preparation.
      if (start_time === null) {
        start_time = time_ms;
        renderer.domElement.style.opacity = '';
        // Let this frame paint before downloading the next stage. Its cooldown
        // starts at publication, not at page load or completion of future pools.
        const displayedAt = performance.now();
        setTimeout(() => self.playbook.start(displayedAt, introFinished), 0);
      }
      if (intro_complete && finishIntro) {
        finishIntro();
        finishIntro = null;
      }
      requestAnimationFrame(render_loop);
    }
    requestAnimationFrame(render_loop);
  }
}

export { MainPortalCube };
