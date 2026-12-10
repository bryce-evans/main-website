const DEFAULT_RENDER_CONFIG = Object.freeze({
  desktop: Object.freeze({ resolution: 1024, antialias: true }),
  mobile: Object.freeze({})
});

function isMobileRenderDevice() {
  return window.matchMedia('(hover: none) and (pointer: coarse)').matches ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
    (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}

function configureSceneRendering(scene, config = DEFAULT_RENDER_CONFIG) {
  scene.renderConfig = config;
  scene.renderSettings = Object.freeze({
    ...DEFAULT_RENDER_CONFIG.desktop,
    ...config.desktop,
    ...(isMobileRenderDevice() ? config.mobile : {})
  });
  const { resolution, antialias } = scene.renderSettings;
  scene.userData.portalRenderTargetOptions = {
    resolution_width: resolution,
    resolution_height: resolution,
    antialias
  };
  // Transmission owns a separate framebuffer; portal MSAA alone cannot disable it.
  if (!antialias) {
    scene.userData.transmissionRenderTargetOptions = {
      width: resolution,
      height: resolution,
      samples: 0
    };
  } else {
    delete scene.userData.transmissionRenderTargetOptions;
  }
}

export { DEFAULT_RENDER_CONFIG, configureSceneRendering };
