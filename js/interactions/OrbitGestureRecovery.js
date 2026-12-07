class OrbitGestureRecovery {
  constructor(canvas, recoverCallback) {
    this.canvas = canvas;
    this.recoverCallback = recoverCallback;
    this.activePointers = new Map();
    this.abandonedPointers = new Map();
    this.abortController = new AbortController();

    const document = canvas.ownerDocument;
    const window = document.defaultView;
    const options = { capture: true, signal: this.abortController.signal };
    const handlePointer = event => this.handlePointer(event);

    // Window capture runs before either the old or replacement controls see an event.
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
      window.addEventListener(type, handlePointer, options);
    }
    canvas.addEventListener('lostpointercapture', event => {
      if (this.activePointers.has(event.pointerId)) this.recover();
    }, options);
    window.addEventListener('blur', () => this.recover(), { signal: this.abortController.signal });
    window.addEventListener('pagehide', () => this.recover(), options);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.recover();
    }, options);
  }

  handlePointer(event) {
    const { pointerId, pointerType, type } = event;
    if (type === 'pointerdown') {
      // A new primary touch means any locally retained touches have already ended.
      // Mouse/pen activity and additional fingers do not imply a stale touch gesture.
      if (pointerType === 'touch' && event.isPrimary) {
        for (const activeType of this.activePointers.values()) {
          if (activeType === 'touch') {
            this.recover();
            break;
          }
        }
      }
      if (event.isPrimary) {
        // Earlier pointers of this type cannot still be live. Do not retain IDs
        // forever when a browser interruption omitted their terminal events.
        for (const [id, abandonedType] of this.abandonedPointers) {
          if (abandonedType === pointerType) this.abandonedPointers.delete(id);
        }
      }
      this.abandonedPointers.delete(pointerId);
      if (event.composedPath().includes(this.canvas)) {
        this.activePointers.set(pointerId, pointerType);
      }
      return;
    }

    if (this.abandonedPointers.has(pointerId)) {
      if (type !== 'pointermove') this.abandonedPointers.delete(pointerId);
      // A replacement controller must never receive the tail of a retired gesture.
      event.stopImmediatePropagation();
      return;
    }
    if (type === 'pointermove' || !this.activePointers.has(pointerId)) return;

    if (event.composedPath().includes(this.canvas)) {
      // Retire first: normal up/cancel can release capture during vendor handling.
      this.activePointers.delete(pointerId);
    } else {
      this.recover();
      this.abandonedPointers.delete(pointerId);
      event.stopImmediatePropagation();
    }
  }

  releaseCapture(pointerId) {
    try {
      if (this.canvas.hasPointerCapture(pointerId)) {
        this.canvas.releasePointerCapture(pointerId);
      }
    } catch {
      // The browser may already have retired the native pointer during interruption.
    }
  }

  recover() {
    if (!this.activePointers.size) return;
    const pointers = this.activePointers;
    this.activePointers = new Map();
    for (const [id, type] of pointers) this.abandonedPointers.set(id, type);
    // Clear every active ID before releasing captures: loss notifications may reenter.
    for (const id of pointers.keys()) this.releaseCapture(id);
    this.recoverCallback();
  }

  dispose() {
    this.abortController.abort();
    for (const id of this.activePointers.keys()) this.releaseCapture(id);
    this.activePointers.clear();
    this.abandonedPointers.clear();
  }
}

export { OrbitGestureRecovery };
