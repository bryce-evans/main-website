import { MainPortalCube } from './MainPortalCube.js';

$(document).ready(() => {
  const target = document.getElementById('cube-canvas');
  // Preparation errors leave the rest of the page usable, never an empty cube.
  $('#title-name').animate({ opacity: '1' }, 600);
  async function startCube() {
    try {
      const cube = new MainPortalCube(target);
      // Intentional console debugging entry point; page layout does not use it.
      window.cube_scene = cube;
      // History restores otherwise resume the old cube without a new visit.
      window.addEventListener('pageshow', event => {
        if (event.persisted && !cube.playbook.sceneOverride) window.location.reload();
      });
      await cube.ready;
      cube.render();
    } catch (error) {
      console.error('Could not start portal cube:', error);
      target.setAttribute('aria-busy', 'false');
      target.querySelector('canvas')?.remove();
      const message = document.createElement('p');
      message.setAttribute('role', 'status');
      message.textContent = 'Cube failed to load. Reload the page to try again.';
      target.appendChild(message);
      target.style.opacity = '1';
    }
  }
  startCube();
});
