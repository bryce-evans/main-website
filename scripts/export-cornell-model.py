"""Bake the approved thick-wall Cornell Blender preview and export its GLB.

Run with Blender --background --python scripts/export-cornell-model.py --
--source preview.blend --output webgl-portals/examples/rsc/models/cornell-box.glb
--texture /path/to/cornell-shell-baked.png --preview /path/to/cornell-cubic.blend

Interior illumination is preserved from the approved image-textured source.
This is not a rebake from the separately reconstructed Monte Carlo materials.
"""

import argparse
from pathlib import Path
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cornell_frame_geometry import validate_frame


def emission_material(name, image=None, alpha=1.0, double_sided=False, rgba=(1, 1, 1, 1)):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    material.use_backface_culling = not double_sided
    nodes = material.node_tree.nodes
    nodes.clear()
    output = nodes.new('ShaderNodeOutputMaterial')
    if alpha < 1:
        # A standard glTF PBR alpha/emission material, not an unsupported custom
        # transmission shader. Interior backfaces are culled underneath it.
        shader = nodes.new('ShaderNodeBsdfPrincipled')
        shader.inputs['Base Color'].default_value = (0, 0, 0, 1)
        shader.inputs['Roughness'].default_value = 1
        shader.inputs['Emission Strength'].default_value = 1
        shader.inputs['Alpha'].default_value = alpha
        color = shader.inputs['Emission Color']
        material.surface_render_method = 'BLENDED'
    else:
        shader = nodes.new('ShaderNodeEmission')
        color = shader.inputs['Color']
    if image:
        texture = nodes.new('ShaderNodeTexImage')
        texture.image = image
        material.node_tree.links.new(texture.outputs['Color'], color)
    else:
        color.default_value = rgba
    material.node_tree.links.new(shader.outputs[0], output.inputs['Surface'])
    return material


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--texture', type=Path, required=True)
    parser.add_argument('--preview', type=Path, required=True,
                        help='Save the corrected cubic Blender source and a PNG preview before baking')
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    bpy.ops.wm.open_mainfile(filepath=str(args.source.resolve()))
    shell = bpy.data.objects.get('Cornell walls — 5% thick, diagonal corner joins')
    blocks = bpy.data.objects.get('Original interior blocks — unchanged')
    panel = bpy.data.objects.get('Ceiling light — white inside, faded through exterior roof')
    frame = bpy.data.objects.get('CornellStructuralFrame')
    if not all((shell, blocks, panel, frame)) or len(shell.data.polygons) != 10:
        raise ValueError('Expected the repaired Blender source with its authored structural frame')

    # An interior shadow image on a second, lower plane creates parallax ghosts.
    # Use a neutral dark inspection surface instead, leaving the interior image
    # untouched. The real block bottoms, not copied shadows, supply silhouettes.
    bottom = shell.data.materials[shell.data.polygons[6].material_index]
    bottom.name = 'Exterior floor — neutral dark inspection surface'
    nodes = bottom.node_tree.nodes
    nodes.clear()
    output = nodes.new('ShaderNodeOutputMaterial')
    neutral = nodes.new('ShaderNodeEmission')
    neutral.inputs['Color'].default_value = (0.055, 0.055, 0.055, 1)
    transparent = nodes.new('ShaderNodeBsdfTransparent')
    mix = nodes.new('ShaderNodeMixShader')
    bottom.node_tree.links.new(neutral.outputs[0], mix.inputs[1])
    bottom.node_tree.links.new(transparent.outputs[0], mix.inputs[2])
    bottom.node_tree.links.new(mix.outputs[0], output.inputs['Surface'])
    shell['underside_linear_brightness'] = 0.055
    shell['underside_surface'] = 'Neutral dark exterior inspection surface; no copied interior shadows.'
    for obsolete in ('underside_blur_note', 'underside_blur_sigma_pixels', 'preview_only'):
        if obsolete in shell:
            del shell[obsolete]

    # Reduce the remaining transparency by 70%, rather than clamping every
    # non-top surface to opaque. The roof retains its original transparency.
    wall_opacity = 1 - (1 - shell['exterior_opacity']) * 0.3
    shell['wall_exterior_opacity'] = wall_opacity
    shell['exterior_note'] = 'Walls and floor 89.5% opaque; roof 65% opaque; solid structural edges.'
    for index in (5, 6, 7, 9):
        material = shell.data.materials[shell.data.polygons[index].material_index]
        material.name = 'Exterior ' + ('green', 'floor', 'back', 'ceiling', 'red')[index - 5] + ' — 89.5 percent opaque'
        output = next(node for node in material.node_tree.nodes if node.type == 'OUTPUT_MATERIAL')
        mix = output.inputs['Surface'].links[0].from_node
        if mix.type != 'MIX_SHADER':
            raise ValueError('Expected the approved exterior transparency mix')
        mix.inputs[0].default_value = 1 - wall_opacity

    # The original blocks contain only four sides and a top. Close their two
    # bottom boundary loops with real, downward-facing, opaque black polygons;
    # looking through the floor must not reveal the lit insides of hollow boxes.
    black = blocks.data.materials.get('Cornell unlit block bottoms')
    if black is None:
        black = bpy.data.materials.new('Cornell unlit block bottoms')
        blocks.data.materials.append(black)
    # Black Emission is optimized away by glTF export, falling back to white
    # lit PBR. RGB directly into Surface explicitly exports KHR_materials_unlit.
    # Rebuild existing materials as well, so corrected previews remain reusable.
    black.use_nodes = True
    black.use_backface_culling = True
    black.node_tree.nodes.clear()
    black_output = black.node_tree.nodes.new('ShaderNodeOutputMaterial')
    black_rgb = black.node_tree.nodes.new('ShaderNodeRGB')
    black_rgb.outputs['Color'].default_value = (0, 0, 0, 1)
    black.node_tree.links.new(black_rgb.outputs['Color'], black_output.inputs['Surface'])
    black_index = list(blocks.data.materials).index(black)
    mesh = bmesh.new()
    mesh.from_mesh(blocks.data)
    boundaries = [edge for edge in mesh.edges if edge.is_boundary]
    if boundaries:
        if len(boundaries) != 8:
            raise ValueError('Expected two open four-sided block bottoms')
        caps = bmesh.ops.holes_fill(mesh, edges=boundaries, sides=4)['faces']
        if len(caps) != 2:
            raise ValueError('Expected exactly two block bottom caps')
        for face in caps:
            face.normal_update()
            if face.normal.z > 0:
                face.normal_flip()
            if face.normal.z > -0.999:
                raise ValueError('Block bottom must face downward')
            face.material_index = black_index
    mesh.to_mesh(blocks.data)
    mesh.free()
    blocks.data.update()

    # Fix the geometry itself, not its browser projection. The approved shell
    # is 11 x 10.5 x 10.9516: its missing front thickness leaves depth too short.
    # Apply the same affine transform to every mesh, preserving UVs and the room.
    # Record it for the receiver/path data, which stays in original source units.
    objects = (shell, blocks, panel, frame)
    vertices = [obj.matrix_world @ vertex.co for obj in objects for vertex in obj.data.vertices]
    minimum = Vector(tuple(min(v[axis] for v in vertices) for axis in range(3)))
    maximum = Vector(tuple(max(v[axis] for v in vertices) for axis in range(3)))
    dimensions = maximum - minimum
    side = max(dimensions)
    scale = Vector(tuple(side / dimension for dimension in dimensions))
    transform = Matrix.Diagonal((*scale, 1))
    for obj in objects:
        obj.data.transform(obj.matrix_world.inverted() @ transform @ obj.matrix_world)
        obj.data.update()
    scene = bpy.context.scene
    previous_scale = scene.get('traceSourceToModelScale', (1, 1, 1))
    scene['traceSourceToModelScale'] = [
        previous_scale[0] * scale.x, previous_scale[1] * scale.z, previous_scale[2] * scale.y]
    bpy.context.view_layer.update()
    assert max(shell.dimensions) - min(shell.dimensions) < 0.00001, tuple(shell.dimensions)
    print(f'CUBIC SOURCE: outer dimensions {tuple(shell.dimensions)}; trace scale {list(scene["traceSourceToModelScale"])}', flush=True)
    validate_frame(frame, [shell])
    scene.camera = bpy.data.objects['01 — Front, all four diagonal joins']
    scene.render.filepath = str(args.preview.with_suffix('.png').resolve())
    bpy.ops.wm.save_as_mainfile(filepath=str(args.preview.resolve()))
    bpy.ops.render.render(write_still=True)
    preview_camera = scene.camera
    scene.camera = bpy.data.objects['04 — Underside, softened floor texture']
    scene.render.filepath = str(args.preview.with_name(args.preview.stem + '-underside.png').resolve())
    bpy.ops.render.render(write_still=True)
    scene.camera = preview_camera

    # Original images must keep sampling their original UVs while baking into a
    # nonoverlapping atlas. In particular, old rim UVs were degenerate strips.
    original_uv = shell.data.uv_layers.active.name
    for index, material in enumerate(shell.data.materials):
        material = material.copy()
        shell.data.materials[index] = material
        uv = material.node_tree.nodes.new('ShaderNodeUVMap')
        uv.uv_map = original_uv
        for node in material.node_tree.nodes:
            if node.type == 'TEX_IMAGE':
                material.node_tree.links.new(uv.outputs['UV'], node.inputs['Vector'])
    exterior_faces = set(range(5, 10))
    exterior_opacity = shell['exterior_opacity']
    for index in exterior_faces:
        material = shell.data.materials[shell.data.polygons[index].material_index]
        output = next(n for n in material.node_tree.nodes if n.type == 'OUTPUT_MATERIAL')
        mix = output.inputs['Surface'].links[0].from_node
        if mix.type != 'MIX_SHADER':
            raise ValueError('Expected an exterior opaque/transparent shader mix')
        # Bake only the lit opaque component; export opacity independently.
        material.node_tree.links.new(mix.inputs[1].links[0].from_socket, output.inputs['Surface'])

    bpy.ops.object.select_all(action='DESELECT')
    shell.select_set(True)
    bpy.context.view_layer.objects.active = shell
    bake_uv = shell.data.uv_layers.new(name='BakedSurfaceUV')
    shell.data.uv_layers.active = bake_uv
    bake_uv.active_render = True
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.15192, island_margin=0.025)
    bpy.ops.object.mode_set(mode='OBJECT')
    atlas = bpy.data.images.new('Cornell thick-wall baked surface', width=2048, height=2048, alpha=False)
    atlas.colorspace_settings.name = 'sRGB'
    for material in shell.data.materials:
        node = material.node_tree.nodes.new('ShaderNodeTexImage')
        node.image = atlas
        material.node_tree.nodes.active = node
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 128
    scene.render.bake.margin = 12
    scene.render.bake.use_clear = True
    scene.render.bake.use_pass_direct = True
    scene.render.bake.use_pass_indirect = True
    scene.render.bake.use_pass_color = True
    bpy.ops.object.bake(type='COMBINED')
    atlas.filepath_raw = str(args.texture.resolve())
    atlas.file_format = 'PNG'
    atlas.save()

    opaque = emission_material('Cornell baked shell', atlas)
    translucent = emission_material('Cornell translucent walls and bottom', atlas, alpha=wall_opacity)
    roof = emission_material('Cornell translucent top', atlas, alpha=exterior_opacity)
    shell.data.materials.clear()
    shell.data.materials.append(opaque)
    shell.data.materials.append(translucent)
    shell.data.materials.append(roof)
    for polygon in shell.data.polygons:
        polygon.material_index = 2 if polygon.index == 8 else 1 if polygon.index in exterior_faces else 0
    # The atlas is now the sole UV set, ensuring glTF samples the baked mapping.
    for layer in list(shell.data.uv_layers):
        if layer.name != 'BakedSurfaceUV':
            shell.data.uv_layers.remove(layer)
    shell.name = 'CornellThickWalls'
    shell['rendering'] = 'Opaque interior; 89.5% opaque outer walls/bottom, 65% opaque top; neutral dark underside without copied shadows. Original interior lightmap retained.'
    shell['transport'] = 'Use opaque walls for sampled light transport; exterior translucency is visualization only.'
    panel.name = 'CeilingLightUnderside'
    panel.data.materials.clear()
    panel.data.materials.append(emission_material('Cornell white ceiling light', double_sided=True))
    blocks.name = 'CornellInteriorBlocks'
    blocks.data.materials[0].use_backface_culling = True
    bpy.ops.object.select_all(action='DESELECT')
    for obj in (shell, blocks, panel, frame):
        obj.select_set(True)
    bpy.context.view_layer.objects.active = shell
    bpy.ops.export_scene.gltf(filepath=str(args.output.resolve()), export_format='GLB', use_selection=True,
                              export_cameras=False, export_lights=False, export_extras=True,
                              export_yup=True, export_materials='EXPORT')
    print(f'EXPORTED {args.output}: cubic shell, solid structural frame, neutral dark floor, opaque black block bottoms, original interior lightmap; atlas {args.texture}', flush=True)


if __name__ == '__main__':
    main()
