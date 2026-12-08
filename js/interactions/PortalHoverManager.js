import * as THREE from 'three';
import { PortalMesh } from '../../webgl-portals/src/PortalMesh.js';

/**
 * Manages hover interactions for objects inside portal scenes.
 */
class PortalHoverManager {
  constructor(renderer, scene, camera, portalCube = null) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.portalCube = portalCube;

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
    this.annotationPath = null;
    this.annotationPoint = new THREE.Vector3();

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
      this.pick();
      if (this.hoveredObject) {
        this.findSceneForObject(this.hoveredObject)?.handleClick?.(this.hoveredObject);
      }
      if (event.pointerType === 'touch') this.clearHover();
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
    window.addEventListener('pointerdown', updateProximity);
    const clearPageHover = () => {
      this.proximityPointerActive = false;
      this.clearHover();
    };
    document.addEventListener('pointerleave', clearPageHover);
    window.addEventListener('blur', clearPageHover);

    canvas.addEventListener('mouseleave', () => {
      this.clearHover();
    });
  }

  cancelPointerGesture() {
    this.press = null;
    this.proximityPointerActive = false;
    this.clearHover();
  }

  onMouseMove(event) {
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
    this.pick();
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
    let intersects = this.raycaster.intersectObjects(this.scene.children, true);

    // Recursive portal raycasting - step through portals
    let maxPortalDepth = 3;
    while (intersects.length && maxPortalDepth > 0) {
      const hitObject = intersects[0].object;

      if (hitObject instanceof PortalMesh) {
        // We hit a portal face - raycast into its internal scene
        this.hoveredPortal = hitObject;

        // Get the portal's internal scene
        const portalScene = hitObject.material.scene;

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

    this.updateSceneHover(this.hoveredPortal?.material.scene);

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
    const nextScene = typeof scene?.updatePointerHover === 'function' ? scene : null;
    if (this.hoveredScene && this.hoveredScene !== nextScene) {
      this.hoveredScene.clearPointerHover();
    }
    this.hoveredScene = nextScene;
    const path = nextScene?.updatePointerHover(this.mousePosition, this.camera, this.hoveredPortal);
    if (!path) {
      if (this.annotation) this.annotation.hidden = true;
      this.annotationPath = null;
      return;
    }

    if (!this.annotation) {
      this.annotation = document.createElement('div');
      this.annotation.className = 'cornell-path-annotation';
      this.annotation.innerHTML = '<span class="cornell-path-swatch"></span><span class="cornell-path-caption"></span>';
      this.swatch = this.annotation.querySelector('.cornell-path-swatch');
      this.caption = this.annotation.querySelector('.cornell-path-caption');
      this.renderer.domElement.parentElement.appendChild(this.annotation);
    }
    this.annotation.hidden = false;
    if (path !== this.annotationPath) {
      this.swatch.style.backgroundColor = path.rgb;
      this.caption.textContent = path.rgb.toUpperCase();
      this.annotation.title = 'Sampled surface color at the final ray hit';
      this.annotationPath = path;
    }
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.annotationPoint.copy(path.points[path.points.length - 1]).project(this.camera);
    const x = rect.left + (this.annotationPoint.x + 1) * rect.width / 2;
    const y = rect.top + (1 - this.annotationPoint.y) * rect.height / 2;
    const width = this.annotation.offsetWidth;
    const height = this.annotation.offsetHeight;
    const left = x + 18 + width < window.innerWidth - 8 ? x + 18 : x - width - 18;
    this.annotation.style.left = `${Math.max(8, Math.min(left, window.innerWidth - width - 8))}px`;
    this.annotation.style.top = `${Math.max(8, Math.min(y - height / 2, window.innerHeight - height - 8))}px`;
  }

  clearHover() {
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
