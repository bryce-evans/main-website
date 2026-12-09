"""Trace the existing 500 Cornell receivers using Blender's real mesh BVH.

Run from the repository root (no Cycles internals or texture baking):
  blender --background --python scripts/trace-cornell-light-paths.py -- \
    --source /path/to/cornell-box.blend
The input/output defaults to js/data/cornell-light-paths.json. Both the legacy
array and this script's version-2 output preserve the original receiver data.
"""

import argparse
import hashlib
import json
import math
from pathlib import Path
import random
import sys

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cornell_path_selection import PathCandidates, select_path_counts


MATERIALS = {
    "white": [0.73, 0.73, 0.73],
    "red": [0.65, 0.05, 0.05],
    "green": [0.12, 0.45, 0.15],
}
# Original CornellBox polygon identities, not colors read from its baked atlas.
SURFACES = [
    "green wall", "floor", "back wall", "ceiling", "red wall",
    "tall box side 1", "tall box side 2", "tall box side 3",
    "tall box side 4", "tall box top", "short box side 1",
    "short box side 2", "short box side 3", "short box side 4",
    "short box top", "area emitter",
]
EPSILON = 0.00002


def website_vector(v):
    return Vector((v.x, v.z, -v.y))


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def display_rgb(rgb):
    def channel(value):
        value = value / (1 + value)
        value = 12.92 * value if value <= 0.0031308 else 1.055 * value ** (1 / 2.4) - 0.055
        return math.floor(255 * value + 0.5)
    return "rgb(%d, %d, %d)" % tuple(channel(c) for c in rgb)


def load_receivers(path):
    data = json.loads(path.read_text())
    if isinstance(data, list):
        receivers = [(p["points"][-1], p["rgb"]) for p in data]
    elif data.get("version") == 2:
        receivers = [(p["position"], p["bakedRgb"]) for p in data["points"]]
    else:
        raise ValueError("Input must be the original path array or version-2 point dataset")
    if len(receivers) != 500:
        raise ValueError("Exactly 500 existing receiver points are required")
    return receivers


def build_transport(source):
    bpy.ops.wm.open_mainfile(filepath=str(source))
    obj = bpy.data.objects.get("CornellBox")
    if obj is None or obj.type != "MESH" or len(obj.data.polygons) != 16:
        raise ValueError("Expected the original 16-face CornellBox mesh; refusing an unknown material mapping")
    mesh = obj.data
    mesh.calc_loop_triangles()
    vertices = [website_vector(obj.matrix_world @ v.co) for v in mesh.vertices]
    ceiling_y = sum(vertices[i].y for i in mesh.polygons[3].vertices) / 4
    emitter_vertices = [vertices[i] for i in mesh.polygons[15].vertices]
    emitter = {
        "name": "Reconstructed ceiling area emitter",
        "min": [min(v.x for v in emitter_vertices), ceiling_y - 0.01, min(v.z for v in emitter_vertices)],
        "max": [max(v.x for v in emitter_vertices), ceiling_y - 0.01, max(v.z for v in emitter_vertices)],
        "normal": [0, -1, 0],
        "sourceHeight": emitter_vertices[0].y,
        "placement": "Original patch footprint, moved 0.01 scene units below the opaque ceiling and made downward-emitting. The original baked patch is above the ceiling.",
    }
    emitter["area"] = (emitter["max"][0] - emitter["min"][0]) * (emitter["max"][2] - emitter["min"][2])
    # Move only the source emitter vertices, preserving all opaque wall/box geometry.
    for i in mesh.polygons[15].vertices:
        vertices[i].y = ceiling_y - 0.01
    triangles = [tuple(t.vertices) for t in mesh.loop_triangles]
    face_ids = [t.polygon_index for t in mesh.loop_triangles]
    tree = BVHTree.FromPolygons(vertices, triangles, all_triangles=True)
    source_materials = []
    for material in mesh.materials:
        source_materials.append({
            "name": material.name,
            "nodes": [n.type for n in material.node_tree.nodes] if material.use_nodes else [],
            "links": [f"{l.from_node.type}.{l.from_socket.name} -> {l.to_node.type}.{l.to_socket.name}"
                      for l in material.node_tree.links] if material.use_nodes else [],
        })
    provenance = {
        "file": source.name,
        "sha256": digest(source),
        "object": obj.name,
        "polygons": len(mesh.polygons),
        "triangles": len(triangles),
        "materials": source_materials,
        "finding": "Original appearance is an image-textured Emission shader, not recovered physical reflectance. Baked texels are comparison data only.",
        "coordinateTransform": "Blender world (x,y,z) -> existing GLB/website (x,z,-y); object matrix applied before conversion",
    }
    return tree, face_ids, emitter, provenance


def albedo(face):
    return MATERIALS["green" if face == 0 else "red" if face == 4 else "white"]


def cosine_direction(normal, rng):
    radius = math.sqrt(rng.random())
    phi = 2 * math.pi * rng.random()
    cosine = math.sqrt(max(0.0, 1 - radius * radius))
    axis = Vector((0, 1, 0)) if abs(normal.y) < 0.9 else Vector((1, 0, 0))
    tangent = axis.cross(normal).normalized()
    bitangent = normal.cross(tangent)
    direction = tangent * (radius * math.cos(phi)) + bitangent * (radius * math.sin(phi)) + normal * cosine
    direction.normalize()
    return direction, max(0.0, normal.dot(direction))


def trace_receiver(point_id, position, baked_rgb, tree, face_ids, emitter, args):
    # BVH coordinates are float32; retain the original double-precision endpoint
    # in the serialized point and path, using the nearest mesh point for tracing.
    receiver, normal, triangle, error = tree.find_nearest(Vector(position))
    if receiver is None or error > 0.0001:
        raise ValueError(f"Receiver {point_id} does not match the source mesh: distance {error}")
    receiver_face = face_ids[triangle]
    if receiver_face == 15:
        raise ValueError(f"Receiver {point_id} is on the emitter, not a diffuse surface")
    receiver_normal = normal.normalized()
    rng = random.Random(args.seed + point_id * 1000003)
    mean = [0.0] * 3
    m2 = [0.0] * 3
    direct_sum = [0.0] * 3
    indirect_sum = [0.0] * 3
    representatives = PathCandidates()
    zero_path = None
    visible = 0
    traced_rays = 0
    escaped = 0
    emitter_hits = 0
    backface_hits = 0
    truncated = 0

    for sample in range(1, args.samples + 1):
        location = receiver.copy()
        normal = receiver_normal.copy()
        face = receiver_face
        throughput = [1.0] * 3
        sample_direct = [0.0] * 3
        sample_indirect = [0.0] * 3
        vertices = [position]
        faces = [face]
        scatter_albedos = []
        continuation_cosines = []
        termination = "max-bounces"
        for bounce in range(args.max_bounces + 1):
            rho = albedo(face)
            light = Vector((
                rng.uniform(emitter["min"][0], emitter["max"][0]),
                emitter["min"][1],
                rng.uniform(emitter["min"][2], emitter["max"][2]),
            ))
            delta = light - location
            distance_squared = delta.length_squared
            direction = delta.normalized()
            cosine_surface = max(0.0, normal.dot(direction))
            cosine_light = max(0.0, direction.y)
            if cosine_surface > 0 and cosine_light > 0:
                # Offset the shadow ray only, not the geometry-term endpoints.
                origin = location + normal * EPSILON
                shadow = light - origin
                shadow_distance = shadow.length
                traced_rays += 1
                blocker = tree.ray_cast(origin, shadow.normalized(), shadow_distance - EPSILON)[0]
                if blocker is None:
                    visible += 1
                    geometry = cosine_surface * cosine_light / distance_squared
                    factor = geometry * emitter["area"] / math.pi
                    contribution = [throughput[c] * rho[c] * args.radiance[c] * factor for c in range(3)]
                    total = sample_direct if bounce == 0 else sample_indirect
                    for c in range(3):
                        total[c] += contribution[c]
                    representatives.add({
                        "points": [list(light)] + list(reversed(vertices)),
                        "linearRgb": contribution,
                        "weightedRgb": [c / args.samples for c in contribution],
                        "bounces": bounce,
                        "sample": sample,
                        "surfaces": ["area emitter"] + [SURFACES[f] for f in reversed(faces)],
                        "kind": "direct" if bounce == 0 else "indirect",
                        "transportKind": "direct" if bounce == 0 else "red-wall" if 4 in faces[1:] else "green-wall" if 0 in faces[1:] else "other-indirect",
                        "throughputRgb": throughput.copy(),
                        "scatterAlbedos": scatter_albedos + [rho],
                        "continuationCosines": continuation_cosines.copy(),
                        "continuationPdfs": [c / math.pi for c in continuation_cosines],
                        "connection": {
                            "distanceSquared": distance_squared,
                            "surfaceCosine": cosine_surface,
                            "emitterCosine": cosine_light,
                            "areaPdf": 1 / emitter["area"],
                            "geometryTerm": geometry,
                        },
                    })
            if bounce == args.max_bounces:
                truncated += 1
                break
            direction, cosine = cosine_direction(normal, rng)
            for c in range(3):
                # Lambertian f*cos/pdf = (rho/pi)*cos/(cos/pi) = rho.
                throughput[c] *= rho[c]
            scatter_albedos.append(rho)
            continuation_cosines.append(cosine)
            traced_rays += 1
            hit, hit_normal, hit_triangle, _ = tree.ray_cast(location + normal * EPSILON, direction)
            if hit is None:
                vertices.append(list(location + normal * EPSILON + direction * 2))
                termination = "escaped-scene"
                escaped += 1
                break
            face = face_ids[hit_triangle]
            vertices.append(list(hit))
            faces.append(face)
            if face == 15:
                # NEE already estimates emitted radiance. Adding emission on
                # BSDF hits without MIS would double-count this same integral.
                emitter_hits += 1
                termination = "emitter-hit-excluded-by-nee"
                break
            if hit_normal.dot(direction) >= 0:
                # Opaque one-sided diffuse faces do not scatter from their back.
                backface_hits += 1
                termination = "opaque-backface"
                break
            location, normal = hit, hit_normal.normalized()
        if zero_path is None and not any(sample_direct + sample_indirect) and len(vertices) >= 2:
            zero_path = {
                "points": list(reversed(vertices)),
                "linearRgb": [0.0, 0.0, 0.0],
                "weightedRgb": [0.0, 0.0, 0.0],
                "bounces": bounce,
                "sample": sample,
                "surfaces": (["escaped scene (display extent)"] if termination == "escaped-scene" else []) + [SURFACES[f] for f in reversed(faces)],
                "kind": "unlit",
                "termination": termination,
                "throughputRgb": throughput.copy(),
                "scatterAlbedos": scatter_albedos.copy(),
                "continuationCosines": continuation_cosines.copy(),
                "continuationPdfs": [c / math.pi for c in continuation_cosines],
            }
        for c in range(3):
            direct_sum[c] += sample_direct[c]
            indirect_sum[c] += sample_indirect[c]
            value = sample_direct[c] + sample_indirect[c]
            delta = value - mean[c]
            mean[c] += delta / sample
            m2[c] += delta * (value - mean[c])

    paths = representatives.paths()
    if not paths and zero_path is not None:
        paths = [zero_path]
    return {
        "id": point_id,
        "position": position,
        "normal": list(receiver_normal),
        "surface": SURFACES[receiver_face],
        "albedo": albedo(receiver_face),
        "bakedRgb": baked_rgb,
        "samples": args.samples,
        "linearRgb": mean,
        "directRgb": [c / args.samples for c in direct_sum],
        "indirectRgb": [c / args.samples for c in indirect_sum],
        "standardErrorRgb": [math.sqrt(max(0.0, c) / (args.samples * (args.samples - 1))) for c in m2],
        "displayRgb": display_rgb(mean),
        "visibleConnections": visible,
        "tracedRays": traced_rays,
        "escapedSamples": escaped,
        "emitterHitSamples": emitter_hits,
        "backfaceHitSamples": backface_hits,
        "truncatedSamples": truncated,
        "sourceSurfaceDistance": error,
        "paths": paths,
    }


def main():
    root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True, help="Original downloaded cornell-box.blend")
    parser.add_argument("--input", type=Path, default=root / "js/data/cornell-light-paths.json")
    parser.add_argument("--output", type=Path, default=root / "js/data/cornell-light-paths.json")
    parser.add_argument("--samples", type=int, default=1024, help="Independent paths per receiver, at least 512")
    parser.add_argument("--max-bounces", type=int, default=5, help="Maximum intermediate diffuse reflections, excluding receiver")
    parser.add_argument("--seed", type=int, default=7319)
    parser.add_argument("--radiance", type=float, nargs=3, default=[8.0, 8.0, 8.0], metavar=("R", "G", "B"))
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    if args.samples < 512 or args.max_bounces < 0 or any(not math.isfinite(c) or c <= 0 for c in args.radiance):
        parser.error("Require samples >= 512, max-bounces >= 0 and finite positive emitter radiance")
    receivers = load_receivers(args.input)
    tree, face_ids, emitter, provenance = build_transport(args.source.resolve())
    emitter["linearRadiance"] = args.radiance
    points = []
    for point_id, (position, baked_rgb) in enumerate(receivers):
        points.append(trace_receiver(point_id, position, baked_rgb, tree, face_ids, emitter, args))
        if (point_id + 1) % 50 == 0:
            print(f"Traced {point_id + 1}/500 receivers at {args.samples} samples each", flush=True)
    path_count_policy = select_path_counts(points)
    metadata = {
        "generator": "scripts/trace-cornell-light-paths.py",
        "generatorSha256": digest(Path(__file__)),
        "blenderVersion": bpy.app.version_string,
        "seed": args.seed,
        "randomSequence": "Python random.Random(seed + pointId * 1000003); sample numbers are 1-based",
        "samplesPerPoint": args.samples,
        "maxBounces": args.max_bounces,
        "pathCountPolicy": path_count_policy,
        "receiverSampling": {
            "baseCount": len(receivers),
            "targetCount": 0,
            "method": "The original 500 receiver positions and baked comparison RGB strings are preserved exactly; no additional receivers.",
        },
        "materialModel": "Reconstructed Lambertian diffuse reflectances; NOT recovered original materials",
        "materials": {name: {"linearReflectance": rgb} for name, rgb in MATERIALS.items()},
        "materialAssignment": {SURFACES[i]: "green" if i == 0 else "red" if i == 4 else "white" for i in range(15)},
        "emitter": emitter,
        "source": provenance,
        "transportGeometry": "Opaque original interior wall/box triangles, plus an opaque downward-emitting ceiling panel. See-through outer surfaces in separate Blender previews are inspection treatments, not transparent transport materials. Receivers on the ceiling behind the emitter can have zero sampled radiance.",
        "estimator": {
            "method": "Blender mathutils.bvhtree.BVHTree mesh intersections; cosine-weighted diffuse continuation and uniform-area next-event estimation at every vertex. Not Cycles sample extraction.",
            "contribution": "throughputRgb * (currentAlbedo / pi) * emitter.linearRadiance * surfaceCosine * emitterCosine / (distanceSquared * areaPdf), provided the shadow ray is unoccluded",
            "continuation": "pdf = cos(theta)/pi; throughput *= (albedo/pi)*cos(theta)/pdf = albedo. No Russian roulette.",
            "emitterHits": "Continuation rays hitting the emitter terminate with zero extra emission, avoiding double counting the NEE integral; opaque backface hits and exterior escape also terminate with zero.",
            "standardError": "sqrt(M2 / (N*(N-1))), Welford accumulation over independent per-sample sums of ALL direct and indirect connections, including zero samples. Does not measure finite-bounce bias.",
            "bias": "Transport is truncated after maxBounces intermediate reflections (plus receiver). Missing higher-order energy and a small numerical ray-origin offset introduce bias.",
            "pathMetadata": "scatterAlbedos and continuationCosines/Pdfs are receiver-to-terminal; successful points and surfaces are emitter-to-receiver. Unlit points/surfaces are actual zero-energy terminal-to-receiver trajectories; escaped endpoints are two scene units along the sampled direction, not surface hits. linearRgb is one connection estimate; weightedRgb = linearRgb / samplesPerPoint.",
            "representatives": "One to four distinct actual sampled paths selected by traced luminance relative to the positive p90. Candidates preserve direct and colored-wall indirect diversity. A zero-energy receiver shows one actual sampled unlit continuation. Illustrative, selection-biased examples; never sum these to reconstruct the full estimate.",
            "rayEpsilon": EPSILON,
            "environmentRadiance": [0, 0, 0],
        },
        "colorSpace": "Linear scene-relative RGB radiance, not measured watts; reflectances and emission interpreted as linear RGB",
        "displayTransform": "Per channel Reinhard x/(1+x), then IEC sRGB transfer, round to 8-bit. One fixed transform for every point; no per-point normalization.",
        "bakedRgb": "Original legacy RGB strings preserved verbatim for comparison only; not used as reflectance or traced output",
    }
    data = {"version": 2, "metadata": metadata, "points": points}
    # Write only after all 500 receivers succeed; reruns can use their own output.
    args.output.write_text(json.dumps(data, separators=(",", ":"), allow_nan=False) + "\n")
    print(json.dumps({
        "output": str(args.output), "points": len(points),
        "samples": sum(p["samples"] for p in points),
        "tracedRays": sum(p["tracedRays"] for p in points),
        "visibleConnections": sum(p["visibleConnections"] for p in points),
        "representativePaths": sum(len(p["paths"]) for p in points),
        "zeroContributionPoints": sum(not any(p["linearRgb"]) for p in points),
        "maximumSurfaceDistance": max(p["sourceSurfaceDistance"] for p in points),
    }, indent=2), flush=True)


if __name__ == "__main__":
    main()
