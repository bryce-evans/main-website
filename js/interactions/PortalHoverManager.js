import * as THREE from 'three';
import { PortalMesh } from '../../webgl-portals/src/PortalMesh.js';

function formatLinearRgb(rgb) {
  return rgb.map(value => Number(value.toPrecision(3)).toString()).join(', ');
}

/**
 * Manages hover interactions for objects inside portal scenes.
 */
class PortalHoverManager {
  constructor(renderer, scene, camera, portalCube = null) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.portalCube = portalCube;
    this.pointerScene = null;

    this.raycaster = new THREE.Raycaster();
    // Initialize mouse off-screen so nothing is highlighted on load
    this.mousePosition = { x: -100000, y: -100000 };
    this.previousMousePosition = { x: -100000, y: -100000 };
    this.mouseHasEntered = false;
    this.previousMouseTime = 0;
    this.proximityMousePosition = { x: -100000, y: -100000 };
    this.proximityPointerActive = false;

    this.hoveredObject = null;
    this.previousHovered = null;
    this.hoveredPortal = null;
    this.hoveredPoint = new THREE.Vector3();
    this.hoveredFaceIndex = null;
    this.hoveredScene = null;
    this.annotation = null;
    this.selectionLock = null;
    this.selectionPoints = null;
    this.selectedScenes = new Set();
    this.annotationSample = null;

    this.clock = new THREE.Clock();
    this.press = null;

    this.setupEventListeners();
  }

  setupEventListeners() {
    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      this.press = { id: event.pointerId, x: event.clientX, y: event.clientY, dragged: false };
    });
    canvas.addEventListener('pointermove', (event) => {
      if (this.press?.id !== event.pointerId) return;
      if (Math.hypot(event.clientX - this.press.x, event.clientY - this.press.y) > 5) this.press.dragged = true;
    });
    canvas.addEventListener('pointercancel', () => { this.cancelPointerGesture(); });
    canvas.addEventListener('pointerup', (event) => {
      if (this.press?.id !== event.pointerId) return;
      const clicked = !this.press.dragged && Math.hypot(event.clientX - this.press.x, event.clientY - this.press.y) <= 5;
      this.press = null;
      if (!clicked) return;
      const rect = canvas.getBoundingClientRect();
      this.mousePosition.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      this.mousePosition.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) {
        this.clearHover();
        return;
      }
      const isTouch = event.pointerType === 'touch';
      const wasLocked = !!this.selectionLock;
      this.selectionLock = null;
      // Lock the displayed receiver, not a new sample picked on pointer release.
      if (!wasLocked && this.annotationSample) {
        this.selectionLock = isTouch ? 'touch' : 'mouse';
      }
      this.pick();
      if (!wasLocked && this.annotationSample) {
        this.selectionLock = isTouch ? 'touch' : 'mouse';
      }
      if (this.hoveredObject) {
        const objectScene = this.findSceneForObject(this.hoveredObject);
        objectScene?.handleClick?.(this.hoveredObject);
        // Gentler tap impulse; torus strength uses the unchanged speed of 6.
        if (isTouch) {
          objectScene?.handleHover?.(this.hoveredObject, 2, this.hoveredPoint, 6, this.hoveredFaceIndex);
        }
      }
      if (isTouch) {
        if (!this.selectionLock) this.clearHover();
      }
    });

    canvas.addEventListener('pointermove', (e) => {
      if (e.isPrimary && e.pointerType !== 'touch') this.onMouseMove(e);
    });

    // Knot cutouts use page-wide proximity, independently of canvas picking.
    // Keep off-canvas coordinates unclamped so the shader circle moves naturally.
    const updateProximity = (event) => {
      if (!event.isPrimary) return;
      this.proximityPointerActive = event.pointerType !== 'touch';
      if (!this.proximityPointerActive) return;
      const rect = canvas.getBoundingClientRect();
      this.proximityMousePosition.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      this.proximityMousePosition.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    };
    window.addEventListener('pointermove', updateProximity);
    window.addEventListener('pointerdown', (event) => {
      // A second finger invalidates the entire tap, even without movement.
      if (!event.isPrimary) this.press = null;
      if ((event.pointerType === 'touch' && !this.selectionLock) ||
        (event.pointerType !== 'touch' && this.selectionLock === 'touch')) this.clearHover();
      updateProximity(event);
    });
    const clearPageHover = () => {
      this.proximityPointerActive = false;
      this.clearHover();
    };
    document.addEventListener('pointerleave', (event) => {
      if (event.pointerType !== 'touch') clearPageHover();
    });
    window.addEventListener('blur', clearPageHover);

    canvas.addEventListener('pointerleave', (event) => {
      if (event.pointerType !== 'touch') this.clearHover();
    });
  }

  cancelPointerGesture() {
    this.press = null;
    this.proximityPointerActive = false;
    if (!this.selectionLock) this.clearHover();
  }

  onMouseMove(event) {
    if (this.selectionLock === 'touch') this.clearHover();
    const rect = this.renderer.domElement.getBoundingClientRect();

    const hadMousePosition = this.mouseHasEntered;
    const elapsed = (event.timeStamp - this.previousMouseTime) / 1000;
    this.previousMouseTime = event.timeStamp;
    this.mouseHasEntered = true;

    // Store previous position
    this.previousMousePosition.x = this.mousePosition.x;
    this.previousMousePosition.y = this.mousePosition.y;

    // Convert to normalized device coordinates (-1 to +1)
    this.mousePosition.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.mousePosition.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

    // Calculate mouse movement (only if mouse was already on canvas)
    const dx = this.mousePosition.x - this.previousMousePosition.x;
    const dy = this.mousePosition.y - this.previousMousePosition.y;
    const mouseMoveAmount = Math.sqrt(dx * dx + dy * dy);
    // Normalize by event time, not frame rate or the number of mouse events.
    const mouseSpeed = hadMousePosition && elapsed > 0 ? mouseMoveAmount / elapsed : 0;

    // Pick at the new pointer position, not the object from the previous frame.
    this.pick(true);

    // Delegate hover handling to the object's scene if it has handleHover method
    const isTorus = this.hoveredObject?.geometry?.type === 'TorusGeometry';
    const hasMovement = isTorus ? mouseSpeed > 0 :
      mouseMoveAmount > 0.001 && mouseMoveAmount < 100;
    if (this.hoveredObject && (isTorus || this.hoveredObject === this.previousHovered) && hasMovement) {
      const objectScene = this.findSceneForObject(this.hoveredObject);
      if (objectScene && typeof objectScene.handleHover === 'function') {
        objectScene.handleHover(this.hoveredObject, mouseMoveAmount, this.hoveredPoint, mouseSpeed, this.hoveredFaceIndex);
      }
    }
  }

  update() {
    if (this.selectionLock === 'touch') {
      // Touch has no hover/leave boundary; keep the receiver while orbiting.
      this.updateSceneHover(this.hoveredScene);
    } else {
      this.pick();
    }
    this.updateJiggleAnimations();
  }

  findSceneForObject(object) {
    // Check if object is in main scene
    if (this.scene.getObjectById(object.id)) {
      return this.scene;
    }

    // Check portal scenes
    if (this.portalCube && this.portalCube.scenes) {
      for (const portalScene of this.portalCube.scenes) {
        if (portalScene && portalScene.getObjectById && portalScene.getObjectById(object.id)) {
          return portalScene;
        }
      }
    }

    return null;
  }

  updateJiggleAnimations() {
    const deltaTime = Math.min(this.clock.getDelta(), 0.05);
    const now = performance.now() / 1000;
    const canvas = this.renderer.domElement;
    const aspect = canvas.clientWidth / canvas.clientHeight;
    // The orthographic camera projects a camera-facing cube side into NDC.
    // Use that length, not a foreshortened edge, so orbiting preserves the radius.
    const proximityRadius = (this.portalCube?.size ?? 0) * 0.5 *
      this.camera.projectionMatrix.elements[5];
    const proximityPointer = this.proximityPointerActive ? this.proximityMousePosition : null;

    // Delegate animation updates to main scene if it has the method
    if (typeof this.scene.updateAnimations === 'function') {
      this.scene.updateAnimations(deltaTime, now);
    }

    // Delegate animation updates to portal scenes if they have the method
    if (this.portalCube && this.portalCube.scenes) {
      this.portalCube.scenes.forEach(portalScene => {
        portalScene?.updatePointerProximity?.(proximityPointer, aspect, proximityRadius);
        if (portalScene && typeof portalScene.updateAnimations === 'function') {
          portalScene.updateAnimations(deltaTime, now);
        }
      });
    }
  }

  pick(notifyEntry = false) {
    this.previousHovered = this.hoveredObject;
    this.hoveredObject = null;
    this.hoveredPortal = null;
    this.hoveredFaceIndex = null;

    // Raycast from camera through mouse position
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(this.mousePosition, this.camera);
    const pickScene = this.pointerScene ?? this.scene;
    let intersects = this.raycaster.intersectObjects(pickScene.children, true);
    if (this.selectionLock) {
      // Only actual mouse motion off the cube releases a mouse lock. Camera
      // motion and losing the open front must not change the selected receiver.
      if (notifyEntry && !intersects.length) this.clearHover();
      else this.updateSceneHover(this.hoveredScene);
      return;
    }

    // Recursive portal raycasting - step through portals
    let maxPortalDepth = 3;
    while (intersects.length && maxPortalDepth > 0) {
      const hitObject = intersects[0].object;

      if (hitObject instanceof PortalMesh) {
        // We hit a portal face - raycast into its internal scene
        this.hoveredPortal = hitObject;

        // Get the portal's internal scene
        const portalScene = hitObject.material.scene;
        if (portalScene.acceptsPointerHover && !portalScene.acceptsPointerHover(hitObject)) break;

        // Raycast into the portal's scene
        intersects = this.raycaster.intersectObjects(portalScene.children, true);
        maxPortalDepth--;
      } else {
        // Found a non-portal object (object inside portal or in main scene)
        this.hoveredObject = hitObject;
        this.hoveredFaceIndex = intersects[0].faceIndex;
        this.hoveredPoint.copy(intersects[0].point);
        hitObject.worldToLocal(this.hoveredPoint);
        break;
      }
    }
    if (this.previousHovered !== this.hoveredObject) {
      this.previousHovered?._coneFaceWave?.setHovered(null);
      this.previousHovered?._dodecahedronSpikes?.setHovered(null);
    }

    this.updateSceneHover(this.pointerScene ?? this.hoveredPortal?.material.scene);

    // Cones react only to pointer events: a newly exposed back face must not
    // fall automatically under a stationary pointer. Pentagons track each frame.
    const isFaceAnimation = this.hoveredObject?.geometry?.type === 'DodecahedronGeometry' ||
      (notifyEntry && this.hoveredObject?.geometry?.type === 'ConeGeometry');
    if (this.hoveredObject &&
      (isFaceAnimation || (notifyEntry && this.hoveredObject !== this.previousHovered)) &&
      this.hoveredObject.geometry?.type !== 'TorusGeometry') {
      const objectScene = this.findSceneForObject(this.hoveredObject);
      if (objectScene && typeof objectScene.handleHover === 'function') {
        objectScene.handleHover(this.hoveredObject, 0.8, this.hoveredPoint, 0, this.hoveredFaceIndex);
      }
    }
  }

  updateSceneHover(scene) {
    const nextScene = this.selectionLock ? this.hoveredScene :
      typeof scene?.updatePointerHover === 'function' &&
      (!scene.acceptsPointerHover || scene.acceptsPointerHover(this.hoveredPortal)) ? scene : null;
    if (this.hoveredScene && this.hoveredScene !== nextScene) {
      this.hoveredScene.clearPointerHover();
    }
    this.hoveredScene = nextScene;
    let point = this.selectionLock ? this.annotationSample :
      nextScene?.updatePointerHover(this.mousePosition, this.camera, this.hoveredPortal);
    if (!this.selectionLock) this.selectionPoints = point ? nextScene.points : null;
    if (!this.updateSelectedScenes(point)) {
      point = null;
      this.selectionLock = null;
      this.selectionPoints = null;
    }
    if (!point) {
      if (this.annotation) this.annotation.hidden = true;
      this.annotationSample = null;
      return;
    }

    if (!this.annotation) this.createCornellAnnotation();
    this.annotation.hidden = false;
    if (point !== this.annotationSample) {
      this.annotationHeading.textContent = `Point ${point.id}`;
      this.bakedRgb.textContent = point.bakedRgb ?? 'Baked comparison unavailable';
      this.bakedSwatch.hidden = point.bakedRgb == null;
      this.bakedSwatch.style.backgroundColor = point.bakedRgb ?? '';
      this.referenceViewLabel.hidden = !point.referenceView;
      this.referenceViewLabel.title = point.referenceView?.description ?? '';
      this.referenceViewLabel.textContent = point.receiverKind === 'subsurface' ?
        'Reference-view subsurface transport' : 'Reference-view reflection';
      this.sampleCount.textContent = point.samples.toLocaleString();
      this.rayCount.textContent = point.tracedRays.toLocaleString();
      this.estimateValues[0].textContent = `(${formatLinearRgb(point.linearRgb)})`;
      this.estimateValues[1].textContent = `(${formatLinearRgb(point.directRgb)})`;
      this.estimateValues[2].textContent = `(${formatLinearRgb(point.indirectRgb)})`;
      for (let index = 0; index < this.pathRows.length; index++) {
        const row = this.pathRows[index];
        const path = point.paths[index];
        row.element.hidden = !path;
        if (!path) continue;
        row.sample.textContent = `#${path.sample}`;
        const volumeScatters = (path.scatteringEvents ?? []).filter(event => event.kind === 'subsurface-scatter').length;
        const subsurface = (path.scatteringEvents ?? []).some(event => event.kind.startsWith('subsurface-'));
        const bounceLabel = path.kind === 'unlit' ? 'Unlit ray' :
          `(${path.bounces} ${path.bounces === 1 ? 'bounce' : 'bounces'})`;
        row.bounces.textContent = subsurface ?
          `${path.kind === 'unlit' ? 'Unlit · ' : ''}${path.bounces} intermediate ${path.bounces === 1 ? 'vertex' : 'vertices'} · ${volumeScatters} volume ${volumeScatters === 1 ? 'scatter' : 'scatters'}` : bounceLabel;
        row.rgb.textContent = `(${formatLinearRgb(path.linearRgb)})`;
        row.element.title = path.kind === 'unlit' ?
          `No-energy sampled continuation; termination: ${path.termination}. Geometry runs from the termination to the receiver, not from an emitter. Route: ${path.surfaces.join(' → ')}` :
          `One sampled connection before division by ${point.samples}. Contribution to the mean: (${formatLinearRgb(path.weightedRgb)}). Route: ${path.surfaces.join(' → ')}`;
        if (subsurface) {
          row.element.title += ` Independent approximate subsurface transport, not Cycles sample extraction. ` +
            `${volumeScatters} internal scattering vertices are retained in the full saved path. ` +
            'Solid segments are visible; dashed segments are occluded. Material approximation and finite-step truncation bias can differ from the Cycles bake.';
        }
      }
      this.emptyPaths.hidden = point.paths.length !== 0;
      this.annotationSample = point;
    }
    const viewport = window.visualViewport;
    // Preserve readable screen-size text on the site's wide mobile layout.
    const scale = Math.max(1, 1 / (viewport?.scale || 1));
    const screenWidth = (viewport?.width || window.innerWidth) / scale;
    this.annotation.classList.toggle('cornell-compact', screenWidth < 480);
    this.annotation.style.setProperty('--cornell-scale', scale);
  }

  updateSelectedScenes(point) {
    const scenes = this.portalCube?.scenes;
    for (const scene of this.selectedScenes) {
      if (!point || scene.disposed || scene.points !== this.selectionPoints ||
        (scene !== this.pointerScene && !scenes?.includes(scene))) {
        scene.clearPointerHover();
        this.selectedScenes.delete(scene);
      }
    }
    if (point) {
      // Normal progression owns separate room instances; previews share one.
      // Each room owns its lines/depth passes, all displaying the same receiver.
      const show = scene => {
        if (!scene?.disposed && scene?.points === this.selectionPoints) {
          scene.showPoint(point);
          this.selectedScenes.add(scene);
        }
      };
      if (scenes)
        for (const scene of scenes) show(scene);
      if (this.pointerScene) show(this.pointerScene);
    }
    return this.selectedScenes.size > 0;
  }

  createCornellAnnotation() {
    this.annotation = document.createElement('div');
    this.annotation.className = 'cornell-path-annotation';
    this.annotation.setAttribute('role', 'status');
    this.annotation.title = 'RGB estimates and sample contributions use linear scene-relative values. Shown paths are representative, not the full sum; each sample contribution is divided by the sample count in the mean. Full material assumptions and sampling metadata are in the Cornell data inspector.';
    this.annotation.innerHTML = `
      <section class="cornell-panel" aria-label="Cornell color and sample paths">
        <div class="cornell-point-details">
          <div class="cornell-point-heading">
            <span class="cornell-path-swatch cornell-baked-swatch"></span>
            <div>
              <div class="cornell-path-heading cornell-point-id"></div>
              <div class="cornell-baked-rgb"></div>
              <div class="cornell-reference-view" hidden>Reference-view reflection</div>
            </div>
          </div>
          <dl class="cornell-stat-table cornell-paired-stats">
            <dt>Samples</dt><dd class="cornell-sample-count"></dd>
            <dt>Rays</dt><dd class="cornell-ray-count"></dd>
          </dl>
          <dl class="cornell-stat-table cornell-estimate-table">
            <dt>Estimate</dt><dd></dd>
            <dt>Direct</dt><dd></dd>
            <dt>Indirect</dt><dd></dd>
          </dl>
        </div>
        <div class="cornell-sample-details">
          <div class="cornell-path-heading">Sample paths</div>
          <div class="cornell-path-list"></div>
          <div class="cornell-empty-paths">No contributing paths</div>
        </div>
      </section>`;
    this.annotationHeading = this.annotation.querySelector('.cornell-point-id');
    this.bakedRgb = this.annotation.querySelector('.cornell-baked-rgb');
    this.bakedSwatch = this.annotation.querySelector('.cornell-baked-swatch');
    this.referenceViewLabel = this.annotation.querySelector('.cornell-reference-view');
    this.sampleCount = this.annotation.querySelector('.cornell-sample-count');
    this.rayCount = this.annotation.querySelector('.cornell-ray-count');
    this.estimateValues = this.annotation.querySelectorAll('.cornell-estimate-table dd');
    this.emptyPaths = this.annotation.querySelector('.cornell-empty-paths');
    const list = this.annotation.querySelector('.cornell-path-list');
    this.pathRows = [];
    for (let index = 0; index < 4; index++) {
      const element = document.createElement('div');
      element.className = `cornell-contribution cornell-contribution-${index + 1}`;
      element.innerHTML = '<span class="cornell-path-swatch"></span><div><div class="cornell-contribution-heading"><span class="cornell-path-heading cornell-contribution-sample"></span><span class="cornell-contribution-bounces"></span></div><dl class="cornell-stat-table"><dt>RGB</dt><dd class="cornell-contribution-rgb"></dd></dl></div>';
      list.appendChild(element);
      this.pathRows.push({
        element,
        sample: element.querySelector('.cornell-contribution-sample'),
        bounces: element.querySelector('.cornell-contribution-bounces'),
        rgb: element.querySelector('.cornell-contribution-rgb')
      });
    }
    document.getElementById('cube-stage').appendChild(this.annotation);
  }

  clearHover() {
    this.selectionLock = null;
    // Move mouse position off-screen
    this.mousePosition.x = -100000;
    this.mousePosition.y = -100000;
    this.mouseHasEntered = false;
    this.hoveredObject?._coneFaceWave?.setHovered(null);
    this.hoveredObject?._dodecahedronSpikes?.setHovered(null);

    this.hoveredObject = null;
    this.previousHovered = null;
    this.hoveredPortal = null;
    this.hoveredFaceIndex = null;
    this.updateSceneHover(null);
  }

  getHoveredObject() {
    return this.hoveredObject;
  }

  getHoveredPortal() {
    return this.hoveredPortal;
  }
}

export { PortalHoverManager };
