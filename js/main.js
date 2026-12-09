import { MainPortalCube } from './MainPortalCube.js';

// Keep the angled footer below the title, including on short viewports.
function layoutPage() {
  const footerHeight = $('.footer').height() * 2 - 9;
  const title = $('.title.section-content');
  // Ignore any desktop panel overflow when centering the canvas.
  const panelHeight = Math.max(0, $('#cube-stage').height() - $('#cube-canvas').height());
  const top = Math.max(32, ($('.title.section').height() - footerHeight) / 2 - (title.height() - panelHeight) / 2);
  title.css('top', top + 'px');
  // The touch card may use only the existing blank area above the canvas.
  document.getElementById('cube-stage').style.setProperty('--cornell-headroom', Math.max(0, top - 16) + 'px');
  const contentBottom = document.getElementById('title-name').getBoundingClientRect().bottom + window.scrollY;
  // The diagonal's transparent upper area permits a tighter short-screen floor.
  $('.footer').css('top', Math.max($(window).height() - footerHeight - 18, contentBottom - 32));
}

$(document).ready(() => {
  $(window).on('resize', layoutPage);

  const target = document.getElementById('cube-canvas');
  layoutPage();
  document.fonts.ready.then(layoutPage);
  new ResizeObserver(layoutPage).observe(document.querySelector('.title.section-content'));
  // Preparation errors leave the rest of the page usable, never an empty cube.
  $('#title-name').animate({ opacity: '1' }, 600);
  async function startCube() {
    try {
      const cube = new MainPortalCube(target);
      // Intentional console debugging entry point; page layout does not use it.
      window.cube_scene = cube;
      await cube.ready;
      cube.render();
      $('#cube-canvas').animate({ opacity: '1' }, 1000);
    } catch (error) {
      console.error('Could not start portal cube:', error);
      target.setAttribute('aria-busy', 'false');
      target.querySelector('canvas')?.remove();
      const message = document.createElement('p');
      message.setAttribute('role', 'status');
      message.textContent = 'The interactive cube could not load. Reload the page to try again.';
      target.appendChild(message);
      target.style.opacity = '1';
    }
  }
  startCube();
});
