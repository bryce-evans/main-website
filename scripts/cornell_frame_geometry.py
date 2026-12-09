"""Validate source-authored Cornell structural frames without changing geometry."""
from collections import Counter

import numpy as np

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


def _pierces(a, b):
    """Detect a segment through a triangle using double-precision coordinates."""
    v0, v1, v2 = np.asarray(b, dtype=np.float64)
    edge1, edge2 = v1 - v0, v2 - v0
    for start, end in zip(a, a[1:] + a[:1]):
        origin = np.asarray(start, dtype=np.float64)
        direction = np.asarray(end, dtype=np.float64) - origin
        cross = np.cross(direction, edge2)
        determinant = float(edge1 @ cross)
        if abs(determinant) < 1e-12:
            continue
        delta = origin - v0
        u = float(delta @ cross) / determinant
        q = np.cross(delta, edge1)
        v = float(direction @ q) / determinant
        t = float(edge2 @ q) / determinant
        if 1e-6 < t < 1 - 1e-6 and u > 1e-6 and v > 1e-6 and u + v < 1 - 1e-6:
            return True
    return False


def _validate_intersections(triangles, walls):
    for index, triangle in enumerate(triangles):
        for other in triangles[:index]:
            if len(set(triangle) & set(other)) >= 2:
                continue
            if _pierces(triangle, other) or _pierces(other, triangle):
                raise ValueError('Cornell frame intersects itself')
            if abs(_dot(_normal(triangle), _normal(other))) > .999999:
                ratio, gaps, _ = _coverage(triangle, other)
                if ratio > 1e-7 and max(map(abs, gaps)) < 1e-7:
                    raise ValueError('Cornell frame has overlapping coplanar faces')
        for wall in walls:
            if _pierces(triangle, wall) or _pierces(wall, triangle):
                raise ValueError('Cornell frame intersects a shell surface')


def _validate_frame(triangles, walls, clearance):
    edges = Counter((t[k], t[(k + 1) % 3]) for t in triangles for k in range(3))
    if any(count != 1 or edges[b, a] != 1 for (a, b), count in edges.items()):
        raise ValueError('Cornell frame is not closed and consistently oriented')
    volume = sum(float(np.dot(t[0], np.cross(t[1], t[2]))) for t in triangles) / 6
    if volume <= 0:
        raise ValueError('Cornell frame must enclose positive volume')
    maximum_gap = -float('inf')
    for triangle in triangles:
        for wall in walls:
            if _dot(_normal(triangle), _normal(wall)) < .95:
                continue
            ratio, gaps, _ = _coverage(triangle, wall)
            if ratio and max(map(abs, gaps)) < .03:
                maximum_gap = max(maximum_gap, max(gaps))
                if max(gaps) > -clearance * .95:
                    raise ValueError('Cornell frame lacks clearance behind a finite wall')
    if maximum_gap == -float('inf'):
        raise ValueError('No neighboring Cornell shell surfaces were checked')
    _validate_intersections(triangles, walls)
    return {'frameTriangles': len(triangles), 'solidVolume': volume,
            'maximumCoveredGap': maximum_gap}


def validate_frame(frame, walls):
    """Reject invalid source geometry; exporting must never repair the mesh."""
    return _validate_frame([triangle for triangle, _ in _triangles(frame)],
                           [triangle for wall in walls for triangle, _ in _triangles(wall)], .002)


if __name__ == '__main__':
    import argparse
    from pathlib import Path
    import sys

    root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description='Check exported Cornell frame topology and shell clearance.')
    parser.add_argument('models', nargs='*', type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    models = args.models or [root / 'webgl-portals/examples/rsc/models/cornell-box.glb'] + [
        root / f'images/cornell/cornell-box-{number}.glb' for number in range(2, 6)]
    for path in models:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(path.resolve()))
        frame = bpy.data.objects['CornellStructuralFrame']
        walls = [obj for obj in bpy.context.scene.objects
                 if obj.name in ('CornellThickWalls', 'left wall', 'right wall', 'back wall', 'floor', 'ceiling')
                 or obj.name.endswith(' exterior')]
        report = _validate_frame([t for t, _ in _triangles(frame)],
                                 [t for wall in walls for t, _ in _triangles(wall)], .002)
        print(f'{path.name}: {report}', flush=True)
