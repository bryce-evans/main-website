import { MainPortalCube } from './MainPortalCube.js';

// Keep the angled footer below the title, including on short viewports.
function layoutPage() {
  const footerHeight = $('.footer').height() * 2 - 9;
  const title = $('.title.section-content');
  const top = Math.max(32, ($('.title.section').height() - footerHeight) / 2 - title.height() / 2);
  title.css('top', top + 'px');
  $('.footer').css('top', Math.max($(window).height() - footerHeight - 18, title.height()));
}

$(document).ready(() => {
  $(window).on('resize', layoutPage);

  const cube = new MainPortalCube(document.getElementById('cube-canvas'));
  layoutPage();
  document.fonts.ready.then(layoutPage);
  // Intentional console debugging entry point; page layout does not use it.
  window.cube_scene = cube;
  $('#title-name').animate({ opacity: '1' }, 600);
  cube.render();
  $('#cube-canvas').animate({ opacity: '1' }, 1000);
});
