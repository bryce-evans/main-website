// Only generated roots belong here; borrowed objects and cached assets do not.
class ProceduralSceneResources {
  constructor(objects) {
    this.objects = objects;
    this.materials = new Set();
    // Helpers may replace materials. Retain the owned originals without making
    // those helpers dispose materials borrowed by other callers.
    for (const object of objects) {
      object.traverse(child => this.collectMaterials(child.material));
    }
  }

  collectMaterials(material) {
    for (const item of Array.isArray(material) ? material : [material]) {
      if (item) this.materials.add(item);
    }
  }

  dispose() {
    const geometries = new Set();
    for (const object of this.objects) {
      object.traverse(child => {
        if (child.geometry) geometries.add(child.geometry);
        this.collectMaterials(child.material);
      });
    }
    this.objects = [];
    // Geometry hooks own hidden picking proxies, not renderable descendants or
    // current materials; the sets here release those exactly once.
    for (const geometry of geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
    this.materials.clear();
  }
}

export { ProceduralSceneResources };
