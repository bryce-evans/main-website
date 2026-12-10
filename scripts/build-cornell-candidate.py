"""Reconstruct Stanford-inspired Cornell candidates, bake diffuse light, export GLB.

Blender --background --threads 4 --python scripts/build-cornell-candidate.py --
  --spec scripts/cornell-candidates/cornell-box-2.json
Physical sources/previews live in blender/cornell/candidates by default.
The original Cornell source and published assets are never modified.
"""
import argparse
from array import array
import hashlib
import json
import math
from pathlib import Path
import sys
import tempfile

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cornell_frame_geometry import validate_frame


def material(name, spec):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    kind = spec.get('kind', 'diffuse')
    color = spec.get('color', [0.73, 0.73, 0.73])
    roughness = spec.get('roughness', 1)
    mat['transportKind'] = kind
    mat['transportColor'] = color
    mat['transportRoughness'] = roughness
    mat['transportIor'] = spec.get('ior', 1.5)
    nodes = mat.node_tree.nodes
    nodes.clear()
    output = nodes.new('ShaderNodeOutputMaterial')
    if kind == 'diffuse':
        shader = nodes.new('ShaderNodeBsdfDiffuse')
        shader.inputs['Color'].default_value = (*color, 1)
        shader.inputs['Roughness'].default_value = 0
    elif kind == 'subsurface':
        # A rough BSSRDF keeps the scattered exit radiance view-independent,
        # so a surface bake can reproduce it without pretending glTF has SSS.
        shader = nodes.new('ShaderNodeSubsurfaceScattering')
        shader.falloff = 'RANDOM_WALK'
        shader.inputs['Color'].default_value = (*color, 1)
        shader.inputs['Scale'].default_value = spec['subsurfaceScale']
        shader.inputs['Radius'].default_value = spec['subsurfaceRadius']
        shader.inputs['IOR'].default_value = spec.get('ior', 1.4)
        shader.inputs['Roughness'].default_value = roughness
        mat['subsurfaceScale'] = spec['subsurfaceScale']
        mat['subsurfaceRadius'] = spec['subsurfaceRadius']
    else:
        shader = nodes.new('ShaderNodeBsdfPrincipled')
        shader.inputs['Base Color'].default_value = (*color, 1)
        shader.inputs['Roughness'].default_value = roughness
        shader.inputs['Metallic'].default_value = 1 if kind == 'mirror' else 0
        shader.inputs['Transmission Weight'].default_value = 1 if kind == 'glass' else 0
        shader.inputs['IOR'].default_value = spec.get('ior', 1.5)
        if kind == 'glossy' and spec.get('metallic'):
            shader.inputs['Metallic'].default_value = spec['metallic']
    mat.node_tree.links.new(shader.outputs[0], output.inputs['Surface'])
    mat.diffuse_color = (*color, 1)
    return mat


def tag(obj, mat, transport=True):
    obj.data.materials.append(mat)
    obj['transport'] = transport
    obj['surface'] = obj.name
    if obj.type == 'MESH':
        obj.visible_shadow = transport
    return obj


def quad(name, vertices, mat, transport=True):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], [(0, 1, 2, 3)])
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return tag(obj, mat, transport)


def box(name, location, dimensions, mat, rotation=0, transport=True):
    bpy.ops.mesh.primitive_cube_add(size=1, location=location)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = dimensions
    obj.rotation_euler.z = rotation
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return tag(obj, mat, transport)


def camera(name, location, target, lens=36):
    data = bpy.data.cameras.new(name)
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat('-Z', 'Y').to_euler()
    data.lens = lens
    return obj


def unlit(name, color=(1, 1, 1), image=None, alpha=1):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = True
    nodes = mat.node_tree.nodes
    nodes.clear()
    output = nodes.new('ShaderNodeOutputMaterial')
    if alpha < 1:
        shader = nodes.new('ShaderNodeBsdfPrincipled')
        shader.inputs['Base Color'].default_value = (0, 0, 0, 1)
        shader.inputs['Emission Color'].default_value = (*color, 1)
        shader.inputs['Emission Strength'].default_value = 1
        shader.inputs['Alpha'].default_value = alpha
        mat.surface_render_method = 'BLENDED'
        socket = shader.inputs['Emission Color']
    else:
        shader = nodes.new('ShaderNodeEmission')
        shader.inputs['Color'].default_value = (*color, 1)
        socket = shader.inputs['Color']
    if image:
        tex = nodes.new('ShaderNodeTexImage')
        tex.image = image
        mat.node_tree.links.new(tex.outputs['Color'], socket)
    mat.node_tree.links.new(shader.outputs[0], output.inputs['Surface'])
    return mat


def room_template(walls, path):
    """Reuse box 1's source-authored shell and closed mitered frame."""
    existing = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
    imported = set(bpy.context.scene.objects) - existing
    shell = next(obj for obj in imported if obj.name == 'CornellThickWalls')
    frame = next(obj for obj in imported if obj.name == 'CornellStructuralFrame')
    vertices = [shell.matrix_world @ vertex.co for vertex in shell.data.vertices]
    low = Vector(tuple(min(v[axis] for v in vertices) for axis in range(3)))
    high = Vector(tuple(max(v[axis] for v in vertices) for axis in range(3)))
    if max(abs(length - 11) for length in high - low) > 0.00001:
        raise ValueError('Box 1 template must be the approved 11-unit cubic shell')
    # Translation only: preserve the Blender source mesh and its material joins.
    offset = Vector((0, .5, 5)) - (low + high) * .5
    vertices = [vertex + offset for vertex in vertices]

    def side(normal, interior):
        axis = max(range(3), key=lambda index: abs(normal[index]))
        if axis == 0:
            return 'left' if (normal.x > 0) == interior else 'right'
        if axis == 1:
            return 'back'
        return 'floor' if (normal.z > 0) == interior else 'ceiling'

    def subset(name, faces):
        used = sorted({index for face in faces for index in face.vertices})
        remap = {index: local for local, index in enumerate(used)}
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata([vertices[index] for index in used], [],
                         [tuple(remap[index] for index in face.vertices) for face in faces])
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        return obj

    surfaces = []
    inspection = []
    for key in ('left', 'right', 'back', 'floor', 'ceiling'):
        inner = [face for face in shell.data.polygons
                 if face.material_index == 0 and side(face.normal, True) == key]
        outer = [face for face in shell.data.polygons
                 if face.material_index != 0 and side(face.normal, False) == key]
        if len(inner) != 2 or len(outer) != 2:
            raise ValueError('Unexpected box 1 shell triangulation/material partition')
        surfaces.append((subset(key if key in ('floor', 'ceiling') else key + ' wall', inner), key))
        color = [.055, .055, .055] if key == 'floor' else walls[key]
        exterior = subset(key + ' exterior', outer)
        tag(exterior, unlit(key + ' exterior', color, alpha=.65 if key == 'ceiling' else .895), False)
        inspection.append(exterior)
    frame.data.transform(Matrix.Translation(offset) @ frame.matrix_world)
    frame.matrix_world.identity()
    for index, old in enumerate(list(frame.data.materials)):
        key = {'Cornell structural green': 'right', 'Cornell structural red': 'left',
               'Cornell structural floor': 'floor', 'Cornell structural ceiling': 'ceiling'}[old.name]
        frame.data.materials[index] = unlit('Frame ' + key, walls[key])
    inspection.append(frame)
    for obj in inspection:
        obj['inspection'] = True
        obj['transport'] = False
        obj.visible_diffuse = False
        obj.visible_glossy = False
        obj.visible_transmission = False
        obj.visible_shadow = False
    for obj in imported - {frame}:
        bpy.data.objects.remove(obj, do_unlink=True)
    bpy.context.scene['roomGeometrySource'] = str(path.name)
    bpy.context.scene['roomGeometrySha256'] = hashlib.sha256(path.read_bytes()).hexdigest()
    # Importing the template also imports its scene extras. Its affine correction
    # applies to original trace coordinates only; candidates trace this cubic mesh.
    bpy.context.scene['traceSourceToModelScale'] = [1, 1, 1]
    return surfaces


def pack_linear_atlas(atlas, path):
    # Packing a generated bake directly can create an sRGB-tagged float image;
    # image.save() also writes different channel values than its sampled buffer.
    # Round-trip explicit scene-linear pixels through a real EXR instead.
    pixels = array('f', [0.0]) * len(atlas.pixels)
    atlas.pixels.foreach_get(pixels)
    linear = bpy.data.images.new(atlas.name + ' linear', width=atlas.size[0],
                                 height=atlas.size[1], alpha=False, float_buffer=True)
    linear.colorspace_settings.name = 'Linear Rec.709'
    linear.pixels.foreach_set(pixels)
    settings = bpy.context.scene.render.image_settings
    previous_format, previous_depth = settings.file_format, settings.color_depth
    settings.file_format = 'OPEN_EXR'
    settings.color_depth = '32'
    linear.save_render(str(path), scene=bpy.context.scene)
    settings.file_format = previous_format
    settings.color_depth = previous_depth
    packed = bpy.data.images.load(str(path), check_existing=False)
    packed.pack()
    check = array('f', [0.0]) * len(packed.pixels)
    packed.pixels.foreach_get(check)
    if packed.colorspace_settings.name != 'Linear Rec.709' or any(a != b for a, b in zip(pixels, check)):
        raise ValueError('Linear EXR packing changed baked radiance')
    for mat in bpy.data.materials:
        if mat.use_nodes:
            for node in mat.node_tree.nodes:
                if node.type == 'TEX_IMAGE' and node.image == atlas:
                    node.image = packed
    bpy.data.images.remove(linear)
    bpy.data.images.remove(atlas)
    return packed


def display_inspection_colors(objects):
    """Match flat inspection colors to the display-transformed diffuse atlas."""
    materials = {mat for obj in objects for mat in obj.data.materials}
    sockets = []
    for mat in materials:
        for node in mat.node_tree.nodes:
            if node.type == 'EMISSION':
                sockets.append(node.inputs['Color'])
            elif node.type == 'BSDF_PRINCIPLED':
                sockets.append(node.inputs['Emission Color'])
    scene = bpy.context.scene
    colors = bpy.data.images.new('Inspection scene-linear colors', width=len(sockets),
                                 height=1, alpha=False, float_buffer=True)
    colors.colorspace_settings.name = 'Linear Rec.709'
    colors.pixels.foreach_set(array('f', [value for socket in sockets
                                         for value in socket.default_value]))
    settings = scene.render.image_settings
    previous_format, previous_depth = settings.file_format, settings.color_depth
    display = None
    try:
        # Use Blender's actual view/look/exposure, just as atlas.save_render does.
        # A 16-bit PNG loads as scene-linear floats, suitable for glTF factors;
        # an 8-bit image's pixel buffer would instead contain encoded sRGB.
        settings.file_format = 'PNG'
        settings.color_depth = '16'
        with tempfile.TemporaryDirectory(prefix='cornell-inspection-') as directory:
            path = str(Path(directory) / 'display.png')
            colors.save_render(path, scene=scene)
            display = bpy.data.images.load(path, check_existing=False)
            if not display.is_float:
                raise ValueError('Inspection display conversion requires a float PNG buffer')
            pixels = display.pixels[:]
            for index, socket in enumerate(sockets):
                socket.default_value = (*pixels[index * 4:index * 4 + 3], 1)
    finally:
        settings.file_format, settings.color_depth = previous_format, previous_depth
        if display:
            bpy.data.images.remove(display)
        bpy.data.images.remove(colors)


def export_unlit(mat):
    """Export an emission carrier without an unintended glTF specular BSDF."""
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    output = next(node for node in nodes if node.type == 'OUTPUT_MATERIAL')
    shader = output.inputs['Surface'].links[0].from_node
    color = shader.inputs['Color' if shader.type == 'EMISSION' else 'Emission Color']
    alpha = shader.inputs['Alpha'].default_value if shader.type == 'BSDF_PRINCIPLED' else 1
    if color.is_linked:
        surface = color.links[0].from_socket
    else:
        rgb = nodes.new('ShaderNodeRGB')
        rgb.outputs['Color'].default_value = color.default_value
        surface = rgb.outputs['Color']
    if alpha < 1:
        transparent = nodes.new('ShaderNodeBsdfTransparent')
        mix = nodes.new('ShaderNodeMixShader')
        mix.inputs[0].default_value = alpha
        if surface.node.type == 'TEX_IMAGE':
            # glTF's unlit extractor requires texture hookups on both sockets.
            # Inspection RGB images have alpha 1; retain the material's opacity.
            opacity = nodes.new('ShaderNodeMath')
            opacity.operation = 'MULTIPLY'
            opacity.inputs[1].default_value = alpha
            links.new(surface.node.outputs['Alpha'], opacity.inputs[0])
            links.new(opacity.outputs[0], mix.inputs[0])
        links.new(transparent.outputs[0], mix.inputs[1])
        links.new(surface, mix.inputs[2])
        surface = mix.outputs[0]
    # RGB directly into Surface is Blender's recognized KHR_materials_unlit
    # pattern; an Emission node instead exports black-base reflective PBR.
    links.new(surface, output.inputs['Surface'])
    nodes.remove(shader)


def exterior_wall_lighting(surfaces, shell, display_atlas, output_dir, identifier):
    """Project interior lightmaps through wall thickness without stretching shadows."""
    tile_size, padding = 512, 4
    size = tile_size * 2
    source_pixels = np.empty(len(display_atlas.pixels), dtype=np.float32)
    display_atlas.pixels.foreach_get(source_pixels)
    width, height = display_atlas.size
    source_pixels = source_pixels.reshape(height, width, 4)
    pixels = np.ones((size, size, 4), dtype=np.float32)
    grid = np.stack(np.meshgrid(np.arange(tile_size), np.arange(tile_size)), axis=-1)
    grid = (grid.reshape(-1, 2) - padding + .5) / (tile_size - 2 * padding)
    mapped = []
    for index, key in enumerate(('left', 'right', 'back')):
        interior = next(obj for obj in surfaces if obj.name == key + ' wall')
        exterior = next(obj for obj in shell if obj.name == key + ' exterior')
        axes = (0, 2) if key == 'back' else (1, 2)
        inner = np.array([tuple(interior.matrix_world @ vertex.co)
                          for vertex in interior.data.vertices])[:, axes]
        outer = np.array([tuple(exterior.matrix_world @ vertex.co)
                          for vertex in exterior.data.vertices])[:, axes]
        low, high = outer.min(axis=0), outer.max(axis=0)
        points = low + grid * (high - low)
        closest = np.full(len(points), np.inf)
        coordinates = np.empty_like(points)
        interior.data.calc_loop_triangles()
        uv = interior.data.uv_layers.active.data
        for triangle in interior.data.loop_triangles:
            positions = inner[list(triangle.vertices)]
            texture = np.array([tuple(uv[loop].uv) for loop in triangle.loops])
            basis = np.stack((positions[1] - positions[0], positions[2] - positions[0]), axis=1)
            weights = (points - positions[0]) @ np.linalg.inv(basis).T
            weights = np.column_stack((1 - weights.sum(axis=1), weights))
            inside = (weights >= 0).all(axis=1) & (closest > 0)
            coordinates[inside] = weights[inside] @ texture
            closest[inside] = 0
            # Outside the interior footprint, extend the nearest edge's lighting.
            # A corner-to-corner UV stretch would displace the actual shadows.
            for first, second in ((0, 1), (1, 2), (2, 0)):
                edge = positions[second] - positions[first]
                fraction = np.clip((points - positions[first]) @ edge / (edge @ edge), 0, 1)
                projected = positions[first] + fraction[:, None] * edge
                distance = ((points - projected) ** 2).sum(axis=1)
                nearer = distance < closest
                coordinates[nearer] = texture[first] + fraction[nearer, None] * (texture[second] - texture[first])
                closest[nearer] = distance[nearer]
        sample = np.clip(coordinates * (width, height) - .5, (0, 0), (width - 1, height - 1))
        lower = np.floor(sample).astype(int)
        upper = np.minimum(lower + 1, (width - 1, height - 1))
        fraction = (sample - lower).astype(np.float32)
        x, y = lower.T
        right, top = upper.T
        horizontal = fraction[:, 0, None]
        vertical = fraction[:, 1, None]
        colors = ((source_pixels[y, x] * (1 - horizontal) + source_pixels[y, right] * horizontal) * (1 - vertical) +
                  (source_pixels[top, x] * (1 - horizontal) + source_pixels[top, right] * horizontal) * vertical)
        tile = np.array((index % 2, index // 2)) * tile_size
        pixels[tile[1]:tile[1] + tile_size, tile[0]:tile[0] + tile_size] = colors.reshape(tile_size, tile_size, 4)
        layer = exterior.data.uv_layers.active or exterior.data.uv_layers.new(name='Exterior lighting')
        for loop in exterior.data.loops:
            coordinate = (outer[loop.vertex_index] - low) / (high - low)
            layer.data[loop.index].uv = (tile + padding + coordinate * (tile_size - 2 * padding)) / size
        mapped.append(exterior)
    image = bpy.data.images.new(identifier + ' exterior lighting', width=size, height=size, alpha=False)
    image.colorspace_settings.name = display_atlas.colorspace_settings.name
    image.pixels.foreach_set(pixels.ravel())
    image.filepath_raw = str(output_dir / (identifier + '-exterior-display.png'))
    image.file_format = 'PNG'
    # Already display-transformed: save, not save_render (which would apply AgX twice).
    image.save()
    image.pack()
    material = unlit('Baked exterior walls', image=image, alpha=.895)
    for exterior in mapped:
        exterior.data.materials.clear()
        exterior.data.materials.append(material)


def export_candidate(args, spec, assets):
    scene = bpy.context.scene
    identifier = spec['id']
    walls = spec['walls']
    front = bpy.data.objects['Front reference']
    emitter = bpy.data.objects['area emitter']
    surfaces = [obj for obj in scene.objects if obj.get('transport') and not obj.get('emitter')]
    interior_objects = [bpy.data.objects[entry['name']] for entry in spec['objects']]
    baked = [obj for obj in surfaces if obj.data.materials[0].node_tree.nodes.get('BakedComparison')]
    atlas = baked[0].data.materials[0].node_tree.nodes['BakedComparison'].image
    if spec.get('reflectionProbe', True):
        # A room-specific probe supplies view-dependent runtime reflections.
        # Fully baked studies can omit it; their runtime materials never use it.
        # Objects are excluded to prevent self-reflections. Physical Blender
        # renders still include mutual reflections.
        # Three's equirectangular u=.5 direction is +X; image-right is website +Z
        # (Blender -Y). Facing Blender +X aligns the probe without a rotation.
        probe = camera('Room reflection probe', [0,0,4], [1,0,4])
        probe.data.type = 'PANO'
        probe.data.panorama_type = 'EQUIRECTANGULAR'
        scene.camera = probe
        scene.render.resolution_x = 1024
        scene.render.resolution_y = 512
        for obj in interior_objects:
            obj.hide_render = True
        # Preserve full radiance for dielectric highlights, rather than a
        # display-range image that clips the ceiling light before Fresnel.
        scene.render.image_settings.file_format = 'OPEN_EXR'
        scene.render.image_settings.color_depth = '16'
        scene.render.filepath = str(assets / (identifier + '-environment.exr'))
        bpy.ops.render.render(write_still=True)
        for obj in interior_objects:
            obj.hide_render = False
    # Preserve HDR transport in the editable source, but apply the same AgX view
    # as the reference render to the browser atlas (renderer uses NoToneMapping).
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_depth = '8'
    atlas_path = args.output_dir / (identifier + '-baked-display.png')
    atlas.save_render(str(atlas_path), scene=scene)
    display_atlas = bpy.data.images.load(str(atlas_path))
    display_atlas.pack()
    for obj in baked:
        physical = obj.data.materials[0]
        if physical.get('transportKind') == 'glossy':
            mat = physical.copy()
            nodes = mat.node_tree.nodes
            shader = next(node for node in nodes if node.type == 'BSDF_PRINCIPLED')
            shader.inputs['Base Color'].default_value = (0,0,0,1)
            shader.inputs['Emission Strength'].default_value = 1
            tex = nodes['BakedComparison']
            tex.image = display_atlas
            mat.node_tree.links.new(tex.outputs['Color'], shader.inputs['Emission Color'])
            output = next(node for node in nodes if node.type == 'OUTPUT_MATERIAL')
            mat.node_tree.links.new(shader.outputs[0], output.inputs['Surface'])
        else:
            mat = unlit(obj.name + ' baked diffuse', image=display_atlas)
            export_unlit(mat)
        mat.use_backface_culling = True
        obj.data.materials.clear()
        obj.data.materials.append(mat)
    # Use glTF volume thickness to refract a solid sphere rather than a thin sheet.
    for obj in interior_objects:
        mat = obj.data.materials[0]
        if mat.get('transportKind') == 'glass':
            nodes = mat.node_tree.nodes
            group = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
            group.interface.new_socket(name='Thickness', in_out='INPUT', socket_type='NodeSocketFloat')
            output = nodes.new('ShaderNodeGroup')
            output.node_tree = group
            output.inputs['Thickness'].default_value = max(obj.dimensions)
    emitter.data.materials.clear()
    emitter.data.materials.append(unlit('White ceiling light'))
    # Match the baseline: the white panel shows through the translucent roof too.
    emitter.data.materials[0].use_backface_culling = False
    shell = [obj for obj in scene.objects if obj.get('inspection')]
    if not shell:
        raise ValueError('Rebuild the physical source with the box 1 room template before exporting')
    # These camera-only surfaces deliberately stay flat/unlit, but their colors
    # must pass through the same display transform as the room lightmap. Exporting
    # raw reflectance here made the frame brighter and more saturated in-browser.
    display_inspection_colors(shell)
    exterior_wall_lighting(surfaces, shell, display_atlas, args.output_dir, identifier)
    for mat in {mat for obj in shell + [emitter] for mat in obj.data.materials}:
        export_unlit(mat)
    validate_frame(bpy.data.objects['CornellStructuralFrame'],
                   [obj for obj in surfaces + shell if obj.name in
                    ('left wall', 'right wall', 'back wall', 'floor', 'ceiling')
                    or obj.name.endswith(' exterior')])
    scene.camera = front
    bpy.ops.object.select_all(action='DESELECT')
    for obj in surfaces + [emitter] + shell:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = surfaces[0]
    bpy.ops.export_scene.gltf(filepath=str(assets / (identifier + '.glb')), export_format='GLB', use_selection=True,
                              export_cameras=False, export_lights=False, export_extras=True,
                              export_yup=True, export_materials='EXPORT')
    # Separate inspection file retains the thick shell and baked runtime materials.
    bpy.ops.wm.save_as_mainfile(filepath=str(args.output_dir / (identifier + '-thickness-preview.blend')))
    print('CANDIDATE COMPLETE ' + identifier, flush=True)


def main():
    root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--spec', type=Path, required=True)
    parser.add_argument('--output-dir', type=Path, default=root / 'blender/cornell/candidates')
    parser.add_argument('--samples', type=int, default=1024,
                        help='Cycles samples for the diffuse bake, reference renders and HDR probe')
    parser.add_argument('--resolution', type=int, default=768)
    parser.add_argument('--atlas-size', type=int, default=1024)
    parser.add_argument('--export-only', action='store_true', help='Reuse the saved physical source and bake; regenerate probe and GLB only')
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
    spec = json.loads(args.spec.read_text())
    identifier = spec['id']
    args.output_dir.mkdir(parents=True, exist_ok=True)
    assets = root / 'images/cornell'
    assets.mkdir(parents=True, exist_ok=True)
    if args.export_only:
        bpy.ops.wm.open_mainfile(filepath=str(args.output_dir / (identifier + '.blend')))
        export_candidate(args, spec, assets)
        return
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = args.samples
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 12
    scene.cycles.transmission_bounces = 12
    scene.cycles.glossy_bounces = 8
    scene.cycles.diffuse_bounces = 8
    scene.cycles.caustics_reflective = True
    scene.cycles.caustics_refractive = True
    scene.cycles.seed = spec.get('seed', 7319)
    scene.render.resolution_x = args.resolution
    scene.render.resolution_y = args.resolution * 3 // 4
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.world = bpy.data.worlds.new('Black environment')
    scene.world.use_nodes = True
    scene.world.node_tree.nodes['Background'].inputs['Color'].default_value = (0,0,0,1)
    scene.view_settings.view_transform = 'AgX'
    scene['traceSourceToModelScale'] = [1,1,1]
    scene['candidateId'] = identifier
    scene['reference'] = spec['reference']
    scene['reconstructionNotes'] = json.dumps(spec.get('notes', []))
    walls = spec['walls']
    template = root / 'webgl-portals/examples/rsc/models/cornell-box.glb'
    wall_objects = room_template(walls, template)
    floor = next(obj for obj, key in wall_objects if key == 'floor')
    floor_point = floor.data.vertices[floor.data.polygons[0].vertices[0]].co
    floor_normal = floor.data.polygons[0].normal

    def floor_height(x, y):
        return floor_point.z - (floor_normal.x * (x - floor_point.x) +
                                floor_normal.y * (y - floor_point.y)) / floor_normal.z

    surfaces = []
    for obj, key in wall_objects:
        name = obj.name
        roughness = spec.get('floorRoughness', 1) if key == 'floor' else 1
        mat = material(name, {'kind': 'glossy' if roughness < 1 else 'diffuse', 'color': walls[key], 'roughness': roughness})
        # Inspection cameras see through exterior backfaces; transport rays still
        # encounter the opaque interior. The offline BVH also uses opaque walls.
        nodes = mat.node_tree.nodes
        links = mat.node_tree.links
        output = next(node for node in nodes if node.type == 'OUTPUT_MATERIAL')
        surface = output.inputs['Surface'].links[0].from_socket
        geometry = nodes.new('ShaderNodeNewGeometry')
        ray = nodes.new('ShaderNodeLightPath')
        product = nodes.new('ShaderNodeMath')
        product.operation = 'MULTIPLY'
        links.new(geometry.outputs['Backfacing'], product.inputs[0])
        links.new(ray.outputs['Is Camera Ray'], product.inputs[1])
        transparent = nodes.new('ShaderNodeBsdfTransparent')
        mix = nodes.new('ShaderNodeMixShader')
        links.new(product.outputs[0], mix.inputs[0])
        links.new(surface, mix.inputs[1])
        links.new(transparent.outputs[0], mix.inputs[2])
        links.new(mix.outputs[0], output.inputs['Surface'])
        tag(obj, mat)
        surfaces.append(obj)
    interior_objects = []
    for entry in spec['objects']:
        mat = material(entry['name'], entry['material'])
        if entry['shape'] == 'box':
            obj = box(entry['name'], entry['location'], entry['dimensions'], mat, entry.get('rotation', 0))
        elif entry['shape'] == 'sphere':
            bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=entry['radius'], location=entry['location'])
            obj = bpy.context.object
            obj.name = entry['name']
            for face in obj.data.polygons:
                face.use_smooth = True
            tag(obj, mat)
        else:
            raise ValueError(f"Unsupported shape {entry['shape']}")
        interior_objects.append(obj)
        # Respect the reused source's slightly sloped floor. Solid box bottoms
        # meet its lowest footprint corner; suspended spheres keep their gap.
        if entry['shape'] == 'box':
            bpy.context.view_layer.update()
            bottom = [obj.matrix_world @ vertex.co for vertex in obj.data.vertices if vertex.co.z < 0]
            obj.location.z += min(floor_height(vertex.x, vertex.y) for vertex in bottom)
        else:
            obj.location.z += floor_height(obj.location.x, obj.location.y)
        surfaces.append(obj)
    light = spec['light']
    x,y,z = light['center']
    w,h = (v / 2 for v in light['size'])
    emitter_mat = unlit('Physical ceiling emitter', (light['radiance'],)*3)
    emitter = quad('area emitter', [(x-w,y+h,z),(x+w,y+h,z),(x+w,y-h,z),(x-w,y-h,z)], emitter_mat)
    emitter['emitter'] = True
    emitter['transportRadiance'] = [light['radiance']]*3
    # The area light supplies illumination; the coincident mesh is camera-only,
    # avoiding doubled emission while retaining a real tracer emitter triangle.
    emitter.visible_diffuse = False
    emitter.visible_glossy = False
    emitter.visible_transmission = False
    emitter.visible_shadow = False
    lamp = bpy.data.lights.new('Ceiling area illumination', 'AREA')
    lamp.energy = light['radiance'] * (2*w) * (2*h) * math.pi
    lamp.shape = 'RECTANGLE'
    lamp.size = 2*w
    lamp.size_y = 2*h
    lamp.cycles.is_caustics_light = True
    lamp_obj = bpy.data.objects.new(lamp.name, lamp)
    bpy.context.collection.objects.link(lamp_obj)
    lamp_obj.location = (x,y,z-.001)
    for obj in surfaces:
        obj.cycles.is_caustics_caster = obj.data.materials[0].get('transportKind') == 'glass'
        obj.cycles.is_caustics_receiver = obj.data.materials[0].get('transportKind') in ('diffuse', 'glossy')
    settings = spec.get('camera', {})
    front = camera('Front reference', settings.get('location',[0,-19,5.2]), settings.get('target',[0,0,5]), settings.get('lens',36))
    angled = camera('Angled inspection', [14,-23,15], [0,0,4.5], 43)
    scene.camera = front
    # Pack the atlas across all diffuse receivers in one shared UV layout.
    baked = [obj for obj in surfaces
             if obj.data.materials[0].get('transportKind') in ('diffuse', 'subsurface') or
             (obj.name == 'floor' and obj.data.materials[0].get('transportKind') == 'glossy')]
    bpy.ops.object.select_all(action='DESELECT')
    for obj in baked:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = baked[0]
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.15192, island_margin=.025)
    bpy.ops.object.mode_set(mode='OBJECT')
    atlas = bpy.data.images.new(identifier + ' diffuse lighting', width=args.atlas_size, height=args.atlas_size, alpha=False, float_buffer=True)
    atlas.colorspace_settings.name = 'Linear Rec.709'
    for obj in baked:
        mat = obj.data.materials[0]
        node = mat.node_tree.nodes.new('ShaderNodeTexImage')
        node.name = 'BakedComparison'
        node.image = atlas
        mat.node_tree.nodes.active = node
    scene.render.bake.margin = 8
    scene.render.bake.use_pass_direct = True
    scene.render.bake.use_pass_indirect = True
    scene.render.bake.use_pass_color = True
    if any(obj.data.materials[0].get('transportKind') == 'subsurface' for obj in baked):
        # Combined includes the BSSRDF contribution and its indirect light on
        # the room. Exclude view-dependent lobes; existing candidates stay on
        # their original diffuse-only bake path.
        scene.render.bake.use_pass_diffuse = True
        scene.render.bake.use_pass_glossy = False
        scene.render.bake.use_pass_transmission = False
        scene.render.bake.use_pass_emit = False
        bpy.ops.object.bake(type='COMBINED')
    else:
        bpy.ops.object.bake(type='DIFFUSE')
    atlas = pack_linear_atlas(atlas, args.output_dir / (identifier + '-baked.exr'))
    # Save a genuine editable physical source, with unconnected baked comparison.
    bpy.ops.wm.save_as_mainfile(filepath=str(args.output_dir / (identifier + '.blend')))
    for view, cam in [('front',front), ('angled',angled)]:
        scene.camera = cam
        scene.render.filepath = str(args.output_dir / (identifier + '-' + view + '.png'))
        bpy.ops.render.render(write_still=True)
        # Publish the already display-transformed pixels without a second view
        # transform, so the tabbed report always follows a regenerated source.
        preview = bpy.data.images.load(scene.render.filepath)
        # Decode before changing the path: Blender loads file images lazily.
        preview.pack()
        preview.filepath_raw = str(assets / (identifier + '-' + view + '.jpg'))
        preview.file_format = 'JPEG'
        preview.save()
        bpy.data.images.remove(preview)
    export_candidate(args, spec, assets)


if __name__ == '__main__':
    main()
