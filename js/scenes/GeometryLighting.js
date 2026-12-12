import * as THREE from 'three';

function createBackgroundGeometryLights(roomColor) {
  // Materials are authored in sRGB HSL. Recover that hue, not linear-RGB HSL,
  // so the accents match the palette shown in the lighting comparison.
  const { h } = roomColor.getHSL({}, THREE.SRGBColorSpace);
  const white = new THREE.Color(0xffffff);
  const rear = new THREE.Color().setHSL(h, 1, 0.5, THREE.SRGBColorSpace).lerp(white, 0.45);
  const front = new THREE.Color().setHSL((h + 11 / 12) % 1, 1, 0.5, THREE.SRGBColorSpace).lerp(white, 0.45);
  const points = [
    [white, 500, 15, 3, 0],
    [white, 180, -15, 3, 0],
    [white, 180, 1, 12, 0],
    [front, 200, -3, 3, 10],
    [rear, 400, -3, 3, -10]
  ];
  const lights = points.map(([color, intensity, x, y, z]) => {
    const light = new THREE.PointLight(color, intensity);
    light.position.set(x, y, z);
    return light;
  });
  // Keep ambient neutral and the opposing fill weaker than the main key.
  lights.push(new THREE.AmbientLight(white, 0.2));
  return lights;
}

export { createBackgroundGeometryLights };
