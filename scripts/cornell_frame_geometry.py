"""Export-only closure of recessed inspection-frame returns behind room walls."""
from collections import Counter, defaultdict
import math

import bpy
from mathutils import Vector


def _normal(triangle):
    normal = (Vector(triangle[1]) - Vector(triangle[0])).cross(
        Vector(triangle[2]) - Vector(triangle[0]))
    if normal.length_squared == 0:
        raise ValueError('Degenerate Cornell frame triangle')
    return tuple(normal.normalized())


def _dot(a, b):
    return sum(x * y for x, y in zip(a, b))


def _area(polygon):
    return abs(sum(p[0] * q[1] - p[1] * q[0]
                   for p, q in zip(polygon, polygon[1:] + polygon[:1]))) / 2


def _coverage(triangle, wall):
    """Return projected coverage and signed gaps against this finite wall triangle."""
    normal = _normal(wall)
    axis = max(range(3), key=lambda k: abs(normal[k]))
    projected_axes = [k for k in range(3) if k != axis]
    polygon = [tuple(p[k] for k in projected_axes) for p in triangle]
    wall_polygon = [tuple(p[k] for k in projected_axes) for p in wall]
    original_area = _area(polygon)
    if not original_area:
        return 0, (), normal

    def orient(a, b, p):
        return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])

    sign = 1 if orient(*wall_polygon) > 0 else -1
    for a, b in zip(wall_polygon, wall_polygon[1:] + wall_polygon[:1]):
        clipped = []
        for p, q in zip(polygon, polygon[1:] + polygon[:1]):
            dp, dq = sign * orient(a, b, p), sign * orient(a, b, q)
            if dp >= 0:
                clipped.append(p)
            if dp < 0 < dq or dq < 0 < dp:
                fraction = dp / (dp - dq)
                clipped.append(tuple(x + fraction * (y - x) for x, y in zip(p, q)))
        polygon = clipped
        if not polygon:
            return 0, (), normal
    covered_area = _area(polygon)
    if not covered_area:
        return 0, (), normal
    triangle_normal = _normal(triangle)
    gaps = []
    for p in polygon:
        point = [0.0, 0.0, 0.0]
        for k, value in zip(projected_axes, p):
            point[k] = value
        point[axis] = triangle[0][axis] - sum(
            triangle_normal[k] * (point[k] - triangle[0][k])
            for k in projected_axes) / triangle_normal[axis]
        gaps.append(_dot(normal, tuple(point[k] - wall[0][k] for k in range(3))))
    return covered_area / original_area, gaps, normal


def _triangles(obj):
    obj.data.calc_loop_triangles()
    positions = [tuple(obj.matrix_world @ vertex.co) for vertex in obj.data.vertices]
    return [(tuple(positions[i] for i in triangle.vertices), triangle.material_index)
            for triangle in obj.data.loop_triangles]


def recess_hidden_returns(frame, walls):
    """Recess covered frame patches, retaining the original closed visible perimeter.

    Call only on the export scene, never before physical-source saving or baking.
    Blender's Y axis is the room depth axis. The unchanged finite wall triangles
    determine coverage; the frame remains a closed, independently exported mesh.
    """
    clearance = .002
    original = _triangles(frame)
    wall_triangles = [triangle for wall in walls for triangle, _ in _triangles(wall)]
    selected = set()
    vertex_axes = defaultdict(dict)
    for index, (triangle, _) in enumerate(original):
        normal = _normal(triangle)
        coverage = 0
        constraints = []
        for wall in wall_triangles:
            if _dot(normal, _normal(wall)) < .99:
                continue
            ratio, gaps, wall_normal = _coverage(triangle, wall)
            if not ratio or max(map(abs, gaps)) > .02:
                continue
            coverage += ratio
            axis = max(range(3), key=lambda k: abs(wall_normal[k]))
            constraints.append((axis, 1 if wall_normal[axis] > 0 else -1))
        if coverage < .99:
            continue
        selected.add(index)
        for vertex in triangle:
            for axis, sign in constraints:
                previous = vertex_axes[vertex].setdefault(axis, sign)
                if previous != sign or axis == 1:
                    raise ValueError('Unexpected Cornell return direction')
    if not selected:
        raise ValueError('No covered Cornell frame returns found')

    depth_low = min(p[1] for p in vertex_axes)
    depth_high = max(p[1] for p in vertex_axes)
    depth_center = (depth_low + depth_high) / 2
    depth_scale = 1 - 2 * clearance / (depth_high - depth_low)
    if depth_scale <= 0:
        raise ValueError('Cornell return is too shallow to recess')
    # Retract both depth ends as well as the inward-facing surface. A normal-only
    # displacement would slide the new perimeter over existing front/rear fascia.
    moved = {p: tuple(Vector((p[0] - clearance * axes.get(0, 0),
                              depth_center + (p[1] - depth_center) * depth_scale,
                              p[2] - clearance * axes.get(2, 0))))
             for p, axes in vertex_axes.items()}
    patch_edges = defaultdict(list)
    for index in selected:
        triangle, material = original[index]
        for a, b in zip(triangle, triangle[1:] + triangle[:1]):
            patch_edges[tuple(sorted((a, b)))].append((a, b, material))
    result = [(tuple(moved[p] for p in triangle) if index in selected else triangle, material)
              for index, (triangle, material) in enumerate(original)]
    skirt_count = 0
    for edges in patch_edges.values():
        if len(edges) > 2:
            raise ValueError('Non-manifold Cornell return patch')
        if len(edges) == 1:
            a, b, material = edges[0]
            result.extend((((a, b, moved[b]), material), ((a, moved[b], moved[a]), material)))
            skirt_count += 2

    # Retain stationary local coordinates exactly, even for transformed objects.
    local_by_world = {tuple(frame.matrix_world @ v.co): tuple(v.co) for v in frame.data.vertices}
    inverse = frame.matrix_world.inverted()
    positions = list(dict.fromkeys(p for triangle, _ in result for p in triangle))
    local = [local_by_world[p] if p in local_by_world else tuple(inverse @ Vector(p)) for p in positions]
    world = [tuple(frame.matrix_world @ Vector(p)) for p in local]
    remap = {p: i for i, p in enumerate(positions)}
    faces = [tuple(remap[p] for p in triangle) for triangle, _ in result]
    actual = [tuple(world[i] for i in face) for face in faces]
    edges = Counter((triangle[k], triangle[(k + 1) % 3]) for triangle in actual for k in range(3))
    if any(count != 1 or edges[b, a] != 1 for (a, b), count in edges.items()):
        raise ValueError('Recessed Cornell frame is not closed and consistently oriented')
    for triangle in actual:
        _normal(triangle)
    for boundary in patch_edges.values():
        if len(boundary) == 1:
            a, b, _ = boundary[0]
            if edges[a, b] != 1 or edges[b, a] != 1:
                raise ValueError('Cornell visible perimeter changed')
    bounds = lambda ps: tuple((min(p[k] for p in ps), max(p[k] for p in ps)) for k in range(3))
    if bounds([p for triangle, _ in original for p in triangle]) != bounds(world):
        raise ValueError('Cornell frame outer bounds changed')
    maximum_gap = -math.inf
    for index in selected:
        triangle = actual[index]
        for wall in wall_triangles:
            if _dot(_normal(triangle), _normal(wall)) < .99:
                continue
            ratio, gaps, _ = _coverage(triangle, wall)
            if ratio:
                maximum_gap = max(maximum_gap, max(gaps))
                if max(gaps) >= -clearance * .9:
                    raise ValueError('Recessed Cornell return is not behind the finite wall')

    old_mesh = frame.data
    mesh = bpy.data.meshes.new(old_mesh.name + ' recessed export')
    mesh.from_pydata(local, [], faces)
    for material in old_mesh.materials:
        mesh.materials.append(material)
    for polygon, (_, material) in zip(mesh.polygons, result):
        polygon.material_index = material
    mesh.update()
    frame.data = mesh
    if old_mesh.users == 0:
        bpy.data.meshes.remove(old_mesh)
    return {'selectedTriangles': len(selected), 'movedVertices': len(moved),
            'skirtTriangles': skirt_count, 'frameTriangles': len(faces),
            'maximumCoveredGap': maximum_gap}
