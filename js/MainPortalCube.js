import * as THREE from 'three';
import { OrbitControls } from '../webgl-portals/modules/three.js/examples/jsm/controls/OrbitControls.js';
import { CubePortalLayout } from '../webgl-portals/src/layouts/CubePortalLayout.js';
import { PortalHoverManager } from './interactions/PortalHoverManager.js';
import { CubePlaybook } from './CubePlaybook.js';


// Preserve the existing mobile camera framing independently of page layout.
function isMobileDevice() {
        let check = false;
        (function(a) {
          if (/(android|bb\d+|meego).+mobile|avantgo|bada\/|blackberry|blazer|compal|elaine|fennec|hiptop|iemobile|ip(hone|od)|iris|kindle|lge |maemo|midp|mmp|mobile.+firefox|netfront|opera m(ob|in)i|palm( os)?|phone|p(ixi|re)\/|plucker|pocket|psp|series(4|6)0|symbian|treo|up\.(browser|link)|vodafone|wap|windows ce|xda|xiino|android|ipad|playbook|silk/i
            .test(a) ||
            /1207|6310|6590|3gso|4thp|50[1-6]i|770s|802s|a wa|abac|ac(er|oo|s\-)|ai(ko|rn)|al(av|ca|co)|amoi|an(ex|ny|yw)|aptu|ar(ch|go)|as(te|us)|attw|au(di|\-m|r |s )|avan|be(ck|ll|nq)|bi(lb|rd)|bl(ac|az)|br(e|v)w|bumb|bw\-(n|u)|c55\/|capi|ccwa|cdm\-|cell|chtm|cldc|cmd\-|co(mp|nd)|craw|da(it|ll|ng)|dbte|dc\-s|devi|dica|dmob|do(c|p)o|ds(12|\-d)|el(49|ai)|em(l2|ul)|er(ic|k0)|esl8|ez([4-7]0|os|wa|ze)|fetc|fly(\-|_)|g1 u|g560|gene|gf\-5|g\-mo|go(\.w|od)|gr(ad|un)|haie|hcit|hd\-(m|p|t)|hei\-|hi(pt|ta)|hp( i|ip)|hs\-c|ht(c(\-| |_|a|g|p|s|t)|tp)|hu(aw|tc)|i\-(20|go|ma)|i230|iac( |\-|\/)|ibro|idea|ig01|ikom|im1k|inno|ipaq|iris|ja(t|v)a|jbro|jemu|jigs|kddi|keji|kgt( |\/)|klon|kpt |kwc\-|kyo(c|k)|le(no|xi)|lg( g|\/(k|l|u)|50|54|\-[a-w])|libw|lynx|m1\-w|m3ga|m50\/|ma(te|ui|xo)|mc(01|21|ca)|m\-cr|me(rc|ri)|mi(o8|oa|ts)|mmef|mo(01|02|bi|de|do|t(\-| |o|v)|zz)|mt(50|p1|v )|mwbp|mywa|n10[0-2]|n20[2-3]|n30(0|2)|n50(0|2|5)|n7(0(0|1)|10)|ne((c|m)\-|on|tf|wf|wg|wt)|nok(6|i)|nzph|o2im|op(ti|wv)|oran|owg1|p800|pan(a|d|t)|pdxg|pg(13|\-([1-8]|c))|phil|pire|pl(ay|uc)|pn\-2|po(ck|rt|se)|prox|psio|pt\-g|qa\-a|qc(07|12|21|32|60|\-[2-7]|i\-)|qtek|r380|r600|raks|rim9|ro(ve|zo)|s55\/|sa(ge|ma|mm|ms|ny|va)|sc(01|h\-|oo|p\-)|sdk\/|se(c(\-|0|1)|47|mc|nd|ri)|sgh\-|shar|sie(\-|m)|sk\-0|sl(45|id)|sm(al|ar|b3|it|t5)|so(ft|ny)|sp(01|h\-|v\-|v )|sy(01|mb)|t2(18|50)|t6(00|10|18)|ta(gt|lk)|tcl\-|tdg\-|tel(i|m)|tim\-|t\-mo|to(pl|sh)|ts(70|m\-|m3|m5)|tx\-9|up(\.b|g1|si)|utst|v400|v750|veri|vi(rg|te)|vk(40|5[0-3]|\-v)|vm40|voda|vulc|vx(52|53|60|61|70|80|81|83|85|98)|w3c(\-| )|webc|whit|wi(g |nc|nw)|wmlb|wonu|x700|yas\-|your|zeto|zte\-/i
            .test(a.substr(0, 4))) check = true;
        })(navigator.userAgent || navigator.vendor || window.opera);
        return check;
}

class MainPortalCube {
    constructor(target) {
        target = target || document.body;
        const width = target.offsetWidth;
        const height = target.offsetHeight;

        this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        this.renderer.setClearColor(0xffffff, 0);
        this.renderer.setPixelRatio(window.devicePixelRatio);
        this.renderer.setSize(width, height);
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.toneMapping = THREE.NoToneMapping;

        target.appendChild(this.renderer.domElement);

        const scene = new THREE.Scene();
        scene.background = null;
        scene.add(new THREE.AmbientLight(0xffffff));
        this.scene = scene;

        const cam_size = isMobileDevice() ? 75 : 50;

        const camera = new THREE.OrthographicCamera(width / -cam_size, width / cam_size, height / cam_size, height / -cam_size, 1, 1000);

        // Compensate for initial turn
        camera.position.set(8.6, 5.3, 12.2);
        camera.lookAt(new THREE.Vector3(0, 0, 0));
        this.camera = camera;

        this.controls = new OrbitControls(camera, this.renderer.domElement);
        this.controls.enableDamping = true;
        this.controls.dampingFactor = 0.03;
        this.controls.enableZoom = false;
        this.controls.enablePan = false;
        window.controls = this.controls;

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

        // Create scene playbook to manage scene progression
        this.playbook = new CubePlaybook();

        // Get initial scenes from playbook
        const cube_scenes = this.playbook.getInitialScenes();

        const portal_render_resolution = 1024 * window.devicePixelRatio;
        const portal_cube = new CubePortalLayout(cube_scenes, camera, this.renderer, { size: 10, resolution_width: portal_render_resolution, resolution_height: portal_render_resolution, debug_height: 256, debug_width: 256 });
        scene.add(portal_cube);
        // scene.add(portal_cube.wireGeometry());
        this.portal = portal_cube;

        const debug_window = $('#debug_uvs');
        const show_uv_debug = false;
        if (show_uv_debug) {
            this.portal.renderDebugUVs(true, debug_window);
        }

        this.debug_mode = false;
        this.debug_scene_index = -1;

        this.hoverManager = new PortalHoverManager(this.renderer, scene, camera, portal_cube);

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
    render() {
        const turn_time = 1500;
        const turn_angle = 5;

        const camera = this.camera;
        const renderer = this.renderer;
        const controls = this.controls;
        const scene = this.scene;
        const portal = this.portal;
        const self = this;

        // Rotate in new scenes as the cube moves around.
        this.seen = this.portal.children.map(face => face.isVisible(this.camera));

        // Track which scenes have ever been seen (initialized to false)
        this.sceneSeen = [false, false, false, false, false, false];

        this.swapScenes = function() {
            // Mark scenes as seen when they become visible
            // Only swap scenes that have been seen
            let visible = this.portal.children.map(face => face.isVisible(this.camera));
            visible.forEach((isVisible, i) => { if (isVisible) this.sceneSeen[i] = true; });

            const swapIfNeeded = (isVisible, i) => {
                if (!isVisible && this.seen[i] && this.sceneSeen[i]) {
                    // Get scene for this specific side from playbook
                    let new_scene = this.playbook.getSceneForSide(i);
                    this.portal.scenes[i] = new_scene;
                    this.portal.children[i].material.scene = new_scene;
                }
            };
            visible.forEach(swapIfNeeded);
            this.seen = visible;
        }

        // Delay scene swapping until after initial rotation animation
        setTimeout(() => {
            setInterval(this.swapScenes.bind(this), 500);
        }, turn_time);

        // Used to rotate the cube automatically.
        const distance = Math.sqrt(camera.position.x * camera.position.x + camera.position.z * camera.position.z);
        let rotation = Math.atan(camera.position.x / camera.position.z);

        let first_frame = true;
        let last_frame = false;
        var start_time = 0.0;

        function render_loop(time_ms) {

            // if (first_frame && time_ms) {
            //   // Set the start time the first time this runs.
            //   start_time = time_ms;
            //   first_frame = false;
            //   console.log("started. start time:", start_time);
            // } else if (!last_frame && time_ms - start_time >= turn_time) {
            //   last_frame = true;
            // }
            controls.update();
            self.hoverManager.update();

            requestAnimationFrame(render_loop);

            // const turn_speed = 0.007;
            // portal.rotation.y -= turn_speed;
            // for(const p of portal.scenes){
            //   p.rotation.y -= turn_speed;
            // }

            if (self.debug_mode && self.debug_scene_index >= 0 && self.debug_scene_index < 6) {
                renderer.render(portal.scenes[self.debug_scene_index], camera);
            } else {
                portal.onBeforeRender();
                renderer.render(scene, camera);
            }


            if (time_ms - start_time < turn_time) {
                console.log(time_ms);
                time_ms = Math.max(0, time_ms - start_time);


                var delta = Math.sqrt(1 - time_ms / turn_time) * 0.014;
                rotation += delta;
                console.log(rotation);

                var new_x = Math.sin(rotation) * distance;
                var new_z = Math.cos(rotation) * distance;

                camera.position.x = new_x;
                camera.position.z = new_z;

                // Runs from 1-0, decellerating
                let progress = 1 - time_ms / turn_time;
                // cubic looks better  ¯\_(ツ)_/¯
                let deccel = progress * progress * progress;
                let end_angle = deccel * turn_angle + 0.62;
                camera.position.x = Math.cos(end_angle) * distance;
                camera.position.z = Math.sin(end_angle) * distance;

                camera.lookAt(new THREE.Vector3(0, 0, 0));
            }

            if (!self.debug_mode || self.debug_scene_index === -1) {
                renderer.render(scene, camera);
            }
        }
        render_loop();
    }
}

export { MainPortalCube };