# main-website

Main website for [bryce.me](https://bryce.me) - a personal portfolio website featuring an interactive WebGL portal cube and information about my work in computer vision, photography, and graphics.

- **Interactive 3D Portal Cube**: Built with Three.js and the custom [webgl-portals](https://github.com/bryce-evans/webgl-portals) framework
- **Hover Interactions**: Cubes bounce; cones twist; polyhedra tumble; toruses wobble with springy squash-and-stretch
- **Responsive Design**: Works on desktop and mobile devices


## Project Structure

```
main-website/
├── index.html             # Main landing page
├── css/
│   ├── base.css           # Shared typography, texture, and angled footer
│   ├── home.css           # Cube, links, and debug UI
│   └── pages/             # Mandarin and independently styled eulogy
├── images/                # Images and icons
│   ├── favicon.ico
│   └── *.jpg, *.png, *.svg
├── js/                       # Browser ES modules
│   ├── main.js               # Page startup and layout
│   ├── MainPortalCube.js     # Renderer, camera, and cube setup
│   ├── CubePlaybook.js       # Scene sequence
│   ├── interactions/        # Pointer picking and shape animation
│   └── scenes/               # Website scene definitions
├── fonts/                    # Custom fonts
├── icons/                    # Social media icons
├── webgl-portals/            # Git submodule (portal framework)
├── why-zh.html
├── eulogy-for-a-cat.html
├── mycolor.html
└── .do/                    # DigitalOcean deployment config
```

### Styles and assets

The landing page loads `base.css` then `home.css`; the Mandarin page loads
`base.css` then `pages/why-zh.css`. The eulogy loads only its own stylesheet to
preserve its separate typography and white background. The small color and 404
pages remain self-contained. Obsolete draft-card, gradient, and animation styles
and the unreferenced `fadein.css`/`skew.css` experiments have been removed.

The active local assets are the four social icons, the blue-white paper texture,
`zhongwen.svg`, Zona and Helvetica Neue fonts, and `Museo_Slab_300.otf`. The cube
also loads the submodule's Cornell model. Google Fonts and Flickr remain external
dependencies.

An HTML/CSS/JS reference audit found no active website references to the other
paper textures, `canvas-alpha.png`, Merriweather, `Museo_Slab_500_2.otf`,
`SplendidB.ttf`, `atwriter.ttf`, or the empty `fonts/verlag` file. They remain
unchanged: absence of a code reference does not establish that a public asset URL
has no external consumers. Font license files and `images/favicon.ico` are also
retained. Asset removal or relocation requires a separate public-URL decision.

## Getting Started

### Prerequisites

- A web server (any static file server will work)
- Git (for cloning submodules)

### Installation

1. Clone the repository:
```bash
git clone https://github.com/bryce-evans/main-website.git
cd main-website
```

2. Initialize and checkout submodules:
```bash
git submodule update --init --recursive
git submodule foreach --recursive git checkout master
```

3. Install development dependencies:
```bash
npm install
```

**Note on Dependencies**: This project uses npm for development tooling (linting, formatting). Dependencies are managed via:
- `package.json` - defines direct dependencies with version ranges
- `package-lock.json` - locks exact versions for reproducible installs across all environments
- Both files are committed to version control, while `node_modules/` is gitignored

The lock file ensures everyone on the team gets identical dependency versions. After a fresh clone, run `npm install` to recreate the `node_modules/` folder with the exact versions specified in `package-lock.json`.

### Development Scripts

```bash
# Format JavaScript files using js-beautify
npm run format
```

### Running Locally

You need to serve the site through a web server (not just opening `index.html` directly) because ES6 modules require proper MIME types and CORS headers.

```bash
# Option 1: Python
python3 -m http.server 8000

# Option 2: Node
npx http-server
```

Then open http://localhost:8000 in your browser.

### Debug Mode

Press `D` to toggle debug mode, which allows you to view individual portal scenes:
- Press `1-6` to view individual scenes
- Press `0` to view all scenes (normal mode)

### Shape Interactions

Move the pointer onto a procedural shape inside a portal to kick off its animation.
Moving across it adds energy, capped so the motion stays bounded:

- **Cubes:** the original breathing bounce.
- **Cones:** a twisting, tipping wobble.
- **Dodecahedra:** a gentle turn with a subtle pulse.
- **Icosahedra:** a multi-axis tumble.
- **Tetrahedra:** a stronger rocking motion with squash-and-stretch.
- **Toruses:** a tilting, rolling wobble.

Animations decay back to each shape's original rotation and scale. Room walls are
excluded, and newly generated procedural scenes use the same interactions.
The combined Cornell-box model is left unchanged rather than animating its walls.

Motion profiles and decay live in `js/interactions/JiggleHoverBehavior.js`;
pointer entry and movement are dispatched by
`js/interactions/PortalHoverManager.js`.

`js/main.js` is the page's only startup module. It owns page layout and events;
`MainPortalCube` owns camera framing and rendering. Scene modules explicitly
import `three` rather than relying on a page-created global. For console
inspection, `window.cube_scene` exposes the running controller.

### Portal dependency boundary

The website owns scene sequencing and hover behavior. Its
`js/scenes/RandomGeometryScene.js` extends the framework's geometry-only example
and adds the same hover hooks as the box scene. The framework never imports
website modules.

Intentional submodule dependencies are `CubePortalLayout`, the generic random
scene, Three.js (including OrbitControls and GLTFLoader), jQuery, and the Cornell
box model in `webgl-portals/examples/rsc/models/`. These example assets are runtime
dependencies, not disposable demos. Keep the single `three` import-map identity.
Commit library changes inside `webgl-portals/` before updating the parent pointer;
publish the library commit before deploying a parent that references it.


## Deployment

Push to `prod` branch for deployment.
See `.do/app.yaml` for the configuration.


### Clean URLs

The `404.html` handler provides clean URL support, automatically redirecting:
- `/why-zh` → `/why-zh.html`
- `/path/` → `/path/index.html`

## Content Planning

Unpublished portfolio copy, layout ideas, and design references live in
[docs/planning.md](docs/planning.md). The landing page contains only live content;
the previous hidden layouts remain available in Git history.