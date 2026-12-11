"""Sample reconstructed Cornell candidate transport from tagged Blender geometry.

blender --background --python scripts/trace-cornell-candidate.py -- \
  --source /path/to/cornell-box-2.blend --output js/data/cornell-box-2-paths.json

This independent finite-depth estimator is not Cycles path extraction. The source
must retain physical transport tags, even when its render materials use a bake.
"""

import argparse
from array import array
from bisect import bisect_left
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
from cornell_path_selection import PathCandidates, luminance, select_path_counts
from cornell_subsurface import build_solid, receiver_in_air, sample_path as sample_subsurface_path, volume_model


EPSILON = 0.00002
GLOSSY_SPECULAR_PROBABILITY = 0.04


def website_vector(vector):
    return Vector((vector.x, vector.z, -vector.y))


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def display_rgb(rgb):
    def channel(value):
        value = max(0.0, value) / (1 + max(0.0, value))
        value = 12.92 * value if value <= 0.0031308 else 1.055 * value ** (1 / 2.4) - 0.055
        return math.floor(255 * value + 0.5)
    return "rgb(%d, %d, %d)" % tuple(channel(value) for value in rgb)


def rgb(value, label, reflectance=False):
    result = [float(value)] * 3 if isinstance(value, (float, int)) else [float(c) for c in value]
    if len(result) != 3 or any(not math.isfinite(c) or c < 0 or (reflectance and c > 1) for c in result):
        raise ValueError(f"Invalid {label}: {result}")
    return result


def triangle_sample(triangle, rng):
    root = math.sqrt(rng.random())
    weights = (1 - root, root * (1 - rng.random()))
    weights = (*weights, 1 - sum(weights))
    a, b, c = triangle["vertices"]
    return a * weights[0] + b * weights[1] + c * weights[2], weights


def cosine_direction(normal, rng):
    radius = math.sqrt(rng.random())
    phi = 2 * math.pi * rng.random()
    cosine = math.sqrt(max(0.0, 1 - radius * radius))
    axis = Vector((0, 1, 0)) if abs(normal.y) < 0.9 else Vector((1, 0, 0))
    tangent = axis.cross(normal).normalized()
    bitangent = normal.cross(tangent)
    direction = tangent * (radius * math.cos(phi)) + bitangent * (radius * math.sin(phi)) + normal * cosine
    return direction.normalized(), cosine


def reflect(direction, normal):
    return (direction - 2 * direction.dot(normal) * normal).normalized()


def dielectric_scatter(direction, outward_normal, ior, rng):
    entering = direction.dot(outward_normal) < 0
    normal = outward_normal if entering else -outward_normal
    eta_i, eta_t = (1.0, ior) if entering else (ior, 1.0)
    eta = eta_i / eta_t
    cosine_i = min(1.0, max(0.0, -direction.dot(normal)))
    sine_t_squared = eta * eta * max(0.0, 1 - cosine_i * cosine_i)
    if sine_t_squared >= 1:
        return reflect(direction, normal), 1.0, 1.0, "total-internal-reflection", 1.0
    cosine_t = math.sqrt(max(0.0, 1 - sine_t_squared))
    rs = (eta_i * cosine_i - eta_t * cosine_t) / (eta_i * cosine_i + eta_t * cosine_t)
    rp = (eta_t * cosine_i - eta_i * cosine_t) / (eta_t * cosine_i + eta_i * cosine_t)
    fresnel = (rs * rs + rp * rp) / 2
    if rng.random() < fresnel:
        return reflect(direction, normal), 1.0, fresnel, "dielectric-reflection", fresnel
    transmitted = eta * direction + (eta * cosine_i - cosine_t) * normal
    return transmitted.normalized(), eta * eta, 1 - fresnel, "dielectric-transmission", fresnel


def build_transport(source):
    bpy.ops.wm.open_mainfile(filepath=str(source))
    depsgraph = bpy.context.evaluated_depsgraph_get()
    reference_camera = website_vector(bpy.data.objects["Front reference"].matrix_world.translation)
    vertices, indices, triangles = [], [], []
    materials, objects, image_cache, solids = {}, [], {}, {}
    emitter_indices, emitter_cdf, receiver_indices, receiver_cdf = [], [], [], []
    emitter_area = receiver_area = 0.0
    for obj in sorted(bpy.context.scene.objects, key=lambda item: item.name):
        if obj.type != "MESH" or not (obj.get("transport", False) or obj.get("emitter", False)):
            continue
        evaluated = obj.evaluated_get(depsgraph)
        mesh = evaluated.to_mesh()
        mesh.calc_loop_triangles()
        transform = evaluated.matrix_world
        uv_layer = mesh.uv_layers.active
        object_triangles = 0
        object_triangle_ids = []
        for face in mesh.loop_triangles:
            material = mesh.materials[face.material_index] if face.material_index < len(mesh.materials) else None
            is_emitter = bool(obj.get("emitter", False))
            if material is None:
                raise ValueError(f"Tagged object {obj.name} has a triangle without material")
            if material.name not in materials:
                kind = material.get("transportKind", "emitter" if is_emitter else None)
                if kind not in ("diffuse", "mirror", "glass", "glossy", "subsurface", "emitter"):
                    raise ValueError(f"Missing/unsupported transportKind on {material.name}: {kind}")
                color = rgb(material.get("transportColor", [1, 1, 1]), material.name, reflectance=True)
                roughness = float(material.get("transportRoughness", 0 if kind in ("glass", "mirror") else 1))
                ior = float(material.get("transportIor", 1.5))
                if not math.isfinite(ior) or ior <= 1 or not math.isfinite(roughness) or not 0 <= roughness <= 1:
                    raise ValueError(f"Invalid IOR/roughness on {material.name}")
                materials[material.name] = {"kind": kind, "linearReflectance": color, "roughness": roughness, "ior": ior}
                if kind == "subsurface":
                    if "subsurfaceScale" not in material or "subsurfaceRadius" not in material:
                        raise ValueError(f"Missing subsurface scale/radius on {material.name}")
                    materials[material.name].update(volume_model(material["subsurfaceScale"], material["subsurfaceRadius"], color))
            model = materials[material.name]
            points = tuple(website_vector(transform @ mesh.vertices[index].co) for index in face.vertices)
            cross = (points[1] - points[0]).cross(points[2] - points[0])
            area = cross.length / 2
            if area <= 1e-12:
                continue
            image_name = None
            if material.use_nodes:
                node = material.node_tree.nodes.get("BakedComparison")
                if node is not None and node.type == "TEX_IMAGE" and node.image is not None and uv_layer is not None:
                    image = node.image
                    if image.name not in image_cache and image.size[0] and image.size[1]:
                        pixels = array("f", [0.0]) * len(image.pixels)
                        image.pixels.foreach_get(pixels)
                        # Byte image buffers expose encoded channel values;
                        # float buffers already hold scene-linear values.
                        if not image.is_float and image.colorspace_settings.name == "sRGB":
                            for pixel in range(0, len(pixels), image.channels):
                                for channel in range(min(3, image.channels)):
                                    value = pixels[pixel + channel]
                                    pixels[pixel + channel] = value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4
                        image_cache[image.name] = (int(image.size[0]), int(image.size[1]), int(image.channels), pixels)
                    if image.name in image_cache:
                        image_name = image.name
            triangle = {
                "vertices": points, "normal": cross.normalized(), "area": area,
                "surface": str(obj.get("surface", obj.name)), "material": material.name,
                "emitter": is_emitter, "image": image_name,
                "uv": [tuple(uv_layer.data[index].uv) for index in face.loops] if image_name else None,
            }
            if model["kind"] == "subsurface":
                triangle["solid"] = obj.name
            if is_emitter:
                radiance = obj.get("transportRadiance", material.get("transportRadiance"))
                if radiance is None:
                    raise ValueError(f"Emitter {obj.name} needs transportRadiance metadata")
                triangle["radiance"] = rgb(radiance, f"emission of {obj.name}")
                emitter_area += area
                emitter_indices.append(len(triangles))
                emitter_cdf.append(emitter_area)
            elif model["kind"] == "diffuse" or (model["kind"] == "subsurface" and
                    triangle["normal"].dot(reference_camera - sum(points, Vector()) / 3) > 0):
                receiver_area += area
                receiver_indices.append(len(triangles))
                receiver_cdf.append(receiver_area)
            offset = len(vertices)
            vertices.extend(points)
            indices.append((offset, offset + 1, offset + 2))
            object_triangle_ids.append(len(triangles))
            triangles.append(triangle)
            object_triangles += 1
        evaluated.to_mesh_clear()
        if any(triangles[index].get("solid") is not None for index in object_triangle_ids):
            if any(triangles[index].get("solid") != obj.name for index in object_triangle_ids):
                raise ValueError(f"Subsurface solid {obj.name} cannot mix volume and surface materials")
            solids[obj.name] = build_solid(obj.name, triangles, object_triangle_ids)
        objects.append({"name": obj.name, "surface": str(obj.get("surface", obj.name)), "triangles": object_triangles})
    if not emitter_indices or not receiver_indices:
        raise ValueError("Source must contain tagged emitter and diffuse receiver triangles")
    return {
        "tree": BVHTree.FromPolygons(vertices, indices, all_triangles=True),
        "triangles": triangles, "materials": materials, "images": image_cache, "solids": solids,
        "emitterIndices": emitter_indices, "emitterCdf": emitter_cdf, "emitterArea": emitter_area,
        "receiverIndices": receiver_indices, "receiverCdf": receiver_cdf, "receiverArea": receiver_area,
        "referenceCamera": reference_camera,
        "source": {"file": source.name, "sha256": digest(source), "objects": objects, "triangles": len(triangles),
                   "coordinateTransform": "Blender world (x,y,z) -> website (x,z,-y), evaluated object matrix applied",
                   "finding": "Reconstructed candidate geometry and physical material tags, not the original Cornell dataset"},
    }


def baked_comparison(triangle, weights, images):
    if triangle["image"] is None:
        return None
    width, height, channels, pixels = images[triangle["image"]]
    if channels < 3:
        return None
    uv = [sum(weights[i] * triangle["uv"][i][axis] for i in range(3)) for axis in range(2)]
    x, y = uv[0] * width - 0.5, uv[1] * height - 0.5
    x0, y0 = math.floor(x), math.floor(y)
    tx, ty = x - x0, y - y0
    result = [0.0, 0.0, 0.0]
    for dx, dy, weight in ((0, 0, (1 - tx) * (1 - ty)), (1, 0, tx * (1 - ty)),
                           (0, 1, (1 - tx) * ty), (1, 1, tx * ty)):
        pixel = (min(height - 1, max(0, y0 + dy)) * width + min(width - 1, max(0, x0 + dx))) * channels
        for channel in range(3):
            result[channel] += weight * pixels[pixel + channel]
    return result


def targeted_receivers(transport, seed):
    """Locate additional receivers on the actual mesh, using its float bake."""
    triangles, materials = transport["triangles"], transport["materials"]
    camera, tree = transport["referenceCamera"], transport["tree"]
    rng = random.Random(seed ^ 0xCA0571C)
    selected = []

    def visible(position, triangle_id):
        delta = position - camera
        hit = tree.ray_cast(camera, delta.normalized(), delta.length + EPSILON)
        return hit[2] == triangle_id

    def append(candidate, feature, criterion):
        triangle_id, position, weights, baked = candidate
        selected.append((triangle_id, position, weights, {
            "feature": feature, "criterion": criterion,
            "bakedLinearLuminance": luminance(baked) if baked is not None else None,
        }))

    reflective = []
    glass_vertices = []
    for index, triangle in enumerate(triangles):
        kind = materials[triangle["material"]]["kind"]
        if kind == "glass":
            glass_vertices.extend(triangle["vertices"])
        if kind not in ("mirror", "glossy") or "sphere" not in triangle["surface"].lower():
            continue
        position = sum(triangle["vertices"], Vector()) / 3
        if triangle["normal"].dot(camera - position) > 0 and visible(position, index):
            reflective.append((index, position, (1 / 3,) * 3, None))
    if reflective:
        center = sum((candidate[1] for candidate in reflective), Vector()) / len(reflective)
        extent = max((candidate[1] - center).length for candidate in reflective)
        # Center and four separated reference-visible sphere regions.
        for offset in (Vector(), Vector((-.45, 0, 0)), Vector((.45, 0, 0)),
                       Vector((0, .45, 0)), Vector((0, -.45, 0))):
            target = center + offset * extent
            candidate = min(reflective, key=lambda entry: (entry[1] - target).length_squared)
            append(candidate, "reference-view-reflection",
                   "Visible evaluated reflective triangle nearest a center/left/right/upper/lower reference-view region")
            reflective.remove(candidate)

    pool = []
    for _ in range(50000):
        triangle_id = transport["receiverIndices"][bisect_left(transport["receiverCdf"], rng.random() * transport["receiverArea"])]
        triangle = triangles[triangle_id]
        if triangle["image"] is None:
            continue
        position, weights = triangle_sample(triangle, rng)
        baked = baked_comparison(triangle, weights, transport["images"])
        if triangle["normal"].dot(camera - position) <= 0 or not visible(position, triangle_id):
            continue
        if not receiver_in_air(triangle_id, position, transport, EPSILON):
            continue
        pool.append((triangle_id, position, weights, baked))
    if not pool:
        raise ValueError("Targeted receiver selection requires visible actual baked mesh samples")
    # Guarantee visible, actual surface receivers on every tagged volume,
    # independently of the area-weighted base draw and brightness ranking.
    for solid in transport["solids"]:
        candidates = [entry for entry in pool if triangles[entry[0]].get("solid") == solid]
        if not candidates:
            raise ValueError(f"Subsurface receiver targeting requires a visible baked surface on {solid}")
        for feature in ("subsurface-visible-bright", "subsurface-visible-separated"):
            separated = [entry for entry in candidates if all((entry[1] - old[1]).length > .45 for old in selected)]
            if not separated:
                raise ValueError(f"Insufficient separated visible subsurface receivers on {solid}")
            candidate = max(separated, key=lambda entry: luminance(entry[3])) if feature.endswith("bright") else max(
                separated, key=lambda entry: min((entry[1] - old[1]).length for old in selected))
            append(candidate, feature, "Actual visible baked subsurface boundary; fixed Front reference outgoing view")

    if glass_vertices:
        low = Vector(tuple(min(vertex[axis] for vertex in glass_vertices) for axis in range(3)))
        high = Vector(tuple(max(vertex[axis] for vertex in glass_vertices) for axis in range(3)))
        center, radius = (low + high) / 2, max(high.x - low.x, high.z - low.z) / 2
        floor = [entry for entry in pool if "floor" in triangles[entry[0]]["surface"].lower()
                 and (entry[1].x - center.x) ** 2 + (entry[1].z - center.z) ** 2 < (radius * 1.8) ** 2]
        if not floor:
            raise ValueError("Glass caustic targeting requires baked floor samples near the glass footprint")
        peak = max(floor, key=lambda entry: luminance(entry[3]))
        append(peak, "baked-caustic-region-peak",
               "Maximum actual float-bake floor luminance within 1.8 glass footprint radii; candidate caustic region, not a claim that every sampled connection is specular")
        # Sample the measured core and surrounding falloff, not relabeled base points.
        count = 8 if reflective or len(selected) > 1 else 10
        for index in range(count - 1):
            angle = index * 2 * math.pi / (count - 1)
            distance = radius * (.10 if index % 2 == 0 else .24)
            target = peak[1] + Vector((math.cos(angle) * distance, 0, math.sin(angle) * distance))
            candidates = [entry for entry in floor if all((entry[1] - old[1]).length > .025 for old in selected)]
            candidate = min(candidates, key=lambda entry: (entry[1] - target).length_squared)
            append(candidate, "baked-caustic-core" if index % 2 == 0 else "baked-caustic-surround",
                   "Actual baked floor point nearest a 0.10/0.24 glass-radius ring around the measured regional luminance peak")

    def gradient(candidate):
        triangle_id, _, weights, baked = candidate
        adjacent = tuple(.90 * weight + (.10 if axis == 0 else 0) for axis, weight in enumerate(weights))
        return abs(luminance(baked_comparison(triangles[triangle_id], adjacent, transport["images"])) - luminance(baked))

    bright = sorted(pool, key=lambda entry: luminance(entry[3]), reverse=True)
    boundaries = sorted(pool, key=gradient, reverse=True)
    while len(selected) < 15:
        boundary = len(selected) % 2 == 1
        candidates = boundaries if boundary else bright
        candidate = next(entry for entry in candidates if all((entry[1] - old[1]).length > .45 for old in selected))
        append(candidate, "baked-lighting-boundary" if boundary else "baked-bright-peak",
               "Largest actual float-bake local luminance difference under a 10% barycentric step" if boundary else
               "Highest actual float-bake luminance, separated at least 0.45 world units from already targeted points")
    return selected


def trace_receiver(point_id, triangle_id, position, weights, transport, args, targeting=None):
    tree, triangles, materials = transport["tree"], transport["triangles"], transport["materials"]
    receiver = triangles[triangle_id]
    receiver_normal = receiver["normal"]
    rng = random.Random(args.seed + point_id * 1000003)
    mean, m2, direct_sum, indirect_sum = ([0.0] * 3 for _ in range(4))
    representatives = PathCandidates()
    unlit = None
    samples = args.target_samples if targeting is not None else args.samples
    receiver_kind = materials[receiver["material"]]["kind"]
    reference_incoming = (position - transport["referenceCamera"]).normalized() if receiver_kind in ("mirror", "glossy", "subsurface") else None
    counters = dict(visibleConnections=0, tracedRays=0, escapedSamples=0, emitterHitSamples=0,
                    backfaceHitSamples=0, truncatedSamples=0, specularEmitterConnections=0,
                    glassReflections=0, glassTransmissions=0, totalInternalReflections=0, mirrorReflections=0)
    if transport["solids"]:
        counters.update(subsurfaceScatters=0, subsurfaceEntries=0, subsurfaceExits=0, subsurfaceReflections=0,
                        subsurfaceStepLimitSamples=0, absorbedSamples=0)
    terminations = {}

    def record(contribution, light, vertices, surfaces, events, sample, bounce, throughput, connection):
        if not any(contribution):
            return
        specular = any(event["delta"] for event in events)
        bucket = "specular" if specular else "direct" if bounce == 0 else "indirect"
        representatives.add({
            "points": [list(light)] + [list(vertex) for vertex in reversed(vertices)],
            "linearRgb": contribution, "weightedRgb": [value / samples for value in contribution],
            "bounces": bounce, "sample": sample, "surfaces": [connection["emitterSurface"]] + list(reversed(surfaces)),
            "kind": "direct" if bucket == "direct" else "indirect", "transportKind": bucket,
            "throughputRgb": throughput.copy(), "scatteringEvents": [
                {**event, "pointIndex": len(vertices) - event["receiverPointIndex"]}
                if "receiverPointIndex" in event else dict(event) for event in events],
            "connection": connection,
        })

    for sample in range(1, samples + 1):
        location, face_id, incoming = position.copy(), triangle_id, reference_incoming
        termination = None
        throughput = [1.0] * 3
        sample_direct, sample_indirect = [0.0] * 3, [0.0] * 3
        vertices, surfaces, events = [position], [receiver["surface"]], []
        if transport["solids"]:
            sample_direct, sample_indirect, vertices, surfaces, events, throughput, termination = sample_subsurface_path(
                position, triangle_id, incoming, transport, args, rng, counters, record, sample,
                triangle_sample, cosine_direction, dielectric_scatter, reflect, EPSILON)
        for bounce in (() if transport["solids"] else range(args.max_bounces + 1)):
            triangle = triangles[face_id]
            model = materials[triangle["material"]]
            normal, rho, kind = triangle["normal"], model["linearReflectance"], model["kind"]
            diffuse_weight = 1.0 if kind == "diffuse" else 1 - GLOSSY_SPECULAR_PROBABILITY if kind == "glossy" else 0.0
            if diffuse_weight:
                light_id = transport["emitterIndices"][bisect_left(transport["emitterCdf"], rng.random() * transport["emitterArea"])]
                light_triangle = triangles[light_id]
                light, _ = triangle_sample(light_triangle, rng)
                delta = light - location
                distance_squared = delta.length_squared
                direction = delta.normalized()
                cosine_surface = max(0.0, normal.dot(direction))
                cosine_light = max(0.0, -light_triangle["normal"].dot(direction))
                if distance_squared > EPSILON * EPSILON and cosine_surface > 0 and cosine_light > 0:
                    origin = location + normal * EPSILON
                    shadow = light - origin
                    counters["tracedRays"] += 1
                    blocker = tree.ray_cast(origin, shadow.normalized(), max(0, shadow.length - EPSILON))[0]
                    if blocker is None:
                        counters["visibleConnections"] += 1
                        geometry = cosine_surface * cosine_light / distance_squared
                        factor = diffuse_weight * geometry * transport["emitterArea"] / math.pi
                        contribution = [throughput[c] * rho[c] * light_triangle["radiance"][c] * factor for c in range(3)]
                        total = sample_direct if bounce == 0 else sample_indirect
                        for channel in range(3):
                            total[channel] += contribution[channel]
                        record(contribution, light, vertices, surfaces, events, sample, bounce, throughput, {
                            "method": "diffuse-next-event", "emitterSurface": light_triangle["surface"],
                            "distanceSquared": distance_squared, "surfaceCosine": cosine_surface,
                            "emitterCosine": cosine_light, "areaPdf": 1 / transport["emitterArea"],
                            "geometryTerm": geometry, "diffuseWeight": diffuse_weight, "albedo": rho,
                        })
            if bounce == args.max_bounces and kind == "diffuse":
                counters["truncatedSamples"] += 1
                termination = "bounce-limit"
                break
            if kind == "glass":
                direction, eta_factor, probability, event_kind, fresnel = dielectric_scatter(incoming, normal, model["ior"], rng)
                factor = [eta_factor * c for c in rho] if event_kind == "dielectric-transmission" else [1.0] * 3
                counters["glassTransmissions" if event_kind == "dielectric-transmission" else "glassReflections"] += 1
                if event_kind == "total-internal-reflection":
                    counters["totalInternalReflections"] += 1
                event = {"kind": event_kind, "delta": True, "selectionProbability": probability,
                         "solidAnglePdf": None, "fresnel": fresnel, "radianceEtaSquared": eta_factor}
            elif kind == "mirror" or (kind == "glossy" and rng.random() < GLOSSY_SPECULAR_PROBABILITY):
                direction = reflect(incoming, normal)
                factor = rho if kind == "mirror" else [1.0] * 3
                counters["mirrorReflections"] += 1
                event = {"kind": "mirror" if kind == "mirror" else "glossy-delta-approximation", "delta": True,
                         "selectionProbability": 1.0 if kind == "mirror" else GLOSSY_SPECULAR_PROBABILITY,
                         "solidAnglePdf": None}
            else:
                direction, cosine = cosine_direction(normal, rng)
                factor = rho
                event = {"kind": "diffuse", "delta": False, "selectionProbability": diffuse_weight,
                         "solidAnglePdf": diffuse_weight * cosine / math.pi, "cosine": cosine}
            event["surface"] = triangle["surface"]
            event["throughputFactorRgb"] = list(factor)
            events.append(event)
            for channel in range(3):
                throughput[channel] *= factor[channel]
            counters["tracedRays"] += 1
            offset_normal = normal if direction.dot(normal) > 0 else -normal
            hit, _, hit_id, _ = tree.ray_cast(location + offset_normal * EPSILON, direction)
            if hit is None:
                counters["escapedSamples"] += 1
                vertices.append(location + direction * 12)
                surfaces.append("escaped scene (display extent, not a surface)")
                termination = "escaped-scene"
                break
            hit_triangle = triangles[hit_id]
            if hit_triangle["emitter"]:
                termination = "emitter-hit-excluded-by-nee" if not event["delta"] else "emitter-backface"
                counters["emitterHitSamples"] += 1
                # NEE covers emission after a non-delta event. Only delta chains
                # add BSDF-hit emission; their light paths are absent from NEE.
                if event["delta"] and hit_triangle["normal"].dot(direction) < 0:
                    counters["specularEmitterConnections"] += 1
                    contribution = [throughput[c] * hit_triangle["radiance"][c] for c in range(3)]
                    for channel in range(3):
                        sample_indirect[channel] += contribution[channel]
                    record(contribution, hit, vertices, surfaces, events, sample, bounce, throughput, {
                        "method": "delta-emitter-hit", "emitterSurface": hit_triangle["surface"],
                        "areaPdf": None, "geometryTerm": None,
                    })
                    termination = "emitter-hit"
                vertices.append(hit)
                surfaces.append(hit_triangle["surface"])
                break
            if bounce == args.max_bounces:
                counters["truncatedSamples"] += 1
                vertices.append(hit)
                surfaces.append(hit_triangle["surface"])
                termination = "bounce-limit"
                break
            if materials[hit_triangle["material"]]["kind"] != "glass" and hit_triangle["normal"].dot(direction) >= 0:
                counters["backfaceHitSamples"] += 1
                vertices.append(hit)
                surfaces.append(hit_triangle["surface"])
                termination = "backface-hit"
                break
            location, face_id, incoming = hit, hit_id, direction
            vertices.append(hit)
            surfaces.append(hit_triangle["surface"])
        if unlit is None and not any(sample_direct) and not any(sample_indirect) and len(vertices) >= 2:
            unlit = {
                "points": [list(vertex) for vertex in reversed(vertices)],
                "surfaces": list(reversed(surfaces)), "linearRgb": [0.0] * 3, "weightedRgb": [0.0] * 3,
                "kind": "unlit", "transportKind": "unlit", "termination": termination,
                "sample": sample, "bounces": max(0, len(events) - 1),
                "scatteringEvents": [
                    {**event, "pointIndex": len(vertices) - 1 - event["receiverPointIndex"]}
                    if "receiverPointIndex" in event else dict(event) for event in events], "throughputRgb": throughput.copy(),
                "connection": None,
            }
        terminations[termination] = terminations.get(termination, 0) + 1
        for channel in range(3):
            direct_sum[channel] += sample_direct[channel]
            indirect_sum[channel] += sample_indirect[channel]
            value = sample_direct[channel] + sample_indirect[channel]
            if transport["solids"] and (not math.isfinite(value) or value < 0):
                raise ValueError(f"Invalid subsurface sample estimate at receiver {point_id}, sample {sample}")
            delta = value - mean[channel]
            mean[channel] += delta / sample
            m2[channel] += delta * (value - mean[channel])
            if transport["solids"] and not math.isfinite(m2[channel]):
                raise ValueError(f"Nonfinite subsurface variance at receiver {point_id}, sample {sample}")
    baked = baked_comparison(receiver, weights, transport["images"])
    result = {
        "id": point_id, "position": list(position), "normal": list(receiver_normal),
        "surface": receiver["surface"], "albedo": materials[receiver["material"]]["linearReflectance"],
        "bakedRgb": display_rgb(baked) if baked is not None else None, "bakedLinearRgb": baked,
        "samples": samples, "linearRgb": mean,
        "directRgb": [value / samples for value in direct_sum],
        "indirectRgb": [value / samples for value in indirect_sum],
        "standardErrorRgb": [math.sqrt(max(0.0, value) / (samples * (samples - 1))) for value in m2],
        "displayRgb": display_rgb(mean), **counters,
        "sourceSurfaceDistance": tree.find_nearest(position)[3],
        "paths": representatives.paths() or ([unlit] if unlit is not None else []),
        "receiverKind": receiver_kind,
        "terminationCounts": terminations,
    }
    if targeting is not None:
        result["targeting"] = targeting
    if reference_incoming is not None:
        result["referenceView"] = {
            "cameraPosition": list(transport["referenceCamera"]), "incomingDirection": list(reference_incoming),
            "description": "Fixed Front reference camera view; not recomputed for the current orbit camera",
            "normalModel": ("Evaluated outward geometric normal and ideal smooth dielectric interface; source roughness is not reproduced."
                            if receiver_kind == "subsurface" else
                            "Evaluated triangle geometric normal; render sphere uses smooth shading, so reflection directions differ slightly. Geometric normals and outward ray offsets avoid smooth-normal triangle self-blocking."),
        }
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--samples", type=int, default=512)
    parser.add_argument("--target-samples", type=int, default=2048)
    parser.add_argument("--receivers", type=int, default=500)
    parser.add_argument("--max-bounces", type=int, default=8,
                        help="Maximum intermediate surface scattering vertices, excluding receiver; volume scatterings have a separate cap")
    parser.add_argument("--seed", type=int, default=7319)
    parser.add_argument("--max-subsurface-steps", type=int, default=64,
                        help="Maximum volume scattering events per sample (1..256); independent of surface bounce cap")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    if args.samples < 2 or args.target_samples < 2 or args.receivers < 1 or args.max_bounces < 1:
        parser.error("Require samples and target-samples >= 2, receivers >= 1, and max-bounces >= 1")
    if not 1 <= args.max_subsurface_steps <= 256:
        parser.error("Require max-subsurface-steps in 1..256")
    if args.output.resolve().name == "cornell-light-paths.json":
        parser.error("Candidate transport must not overwrite the original Cornell dataset")
    transport = build_transport(args.source.resolve())
    receiver_rng = random.Random(args.seed ^ 0xC011E11)
    points = []
    rejected_receivers = 0
    for point_id in range(args.receivers):
        for _ in range(100000):
            triangle_id = transport["receiverIndices"][bisect_left(transport["receiverCdf"], receiver_rng.random() * transport["receiverArea"])]
            position, weights = triangle_sample(transport["triangles"][triangle_id], receiver_rng)
            if receiver_in_air(triangle_id, position, transport, EPSILON):
                break
            rejected_receivers += 1
        else:
            raise ValueError("Cannot find an air-side receiver outside the subsurface solids")
        points.append(trace_receiver(point_id, triangle_id, position, weights, transport, args))
        if (point_id + 1) % 50 == 0:
            print(f"Traced {point_id + 1}/{args.receivers} receivers at {args.samples} samples each", flush=True)
    targets = targeted_receivers(transport, args.seed)
    for triangle_id, position, weights, targeting in targets:
        points.append(trace_receiver(len(points), triangle_id, position, weights, transport, args, targeting))
    path_policy = select_path_counts(points)
    emitters = [{"surface": transport["triangles"][index]["surface"],
                 "vertices": [list(vertex) for vertex in transport["triangles"][index]["vertices"]],
                 "normal": list(transport["triangles"][index]["normal"]),
                 "area": transport["triangles"][index]["area"],
                 "linearRadiance": transport["triangles"][index]["radiance"]} for index in transport["emitterIndices"]]
    metadata = {
        "generator": "scripts/trace-cornell-candidate.py", "generatorSha256": digest(Path(__file__)),
        "blenderVersion": bpy.app.version_string, "seed": args.seed,
        "sourceCyclesSamples": bpy.context.scene.cycles.samples,
        "randomSequence": "Receivers: random.Random(seed XOR 0xC011E11). Transport: random.Random(seed + pointId * 1000003); 1-based sample IDs",
        "samplesPerPoint": args.samples, "targetSamplesPerPoint": args.target_samples, "maxBounces": args.max_bounces,
        "pathCountPolicy": path_policy, "pathSelectionSha256": digest(Path(__file__).with_name("cornell_path_selection.py")),
        "receiverSampling": {
            "count": len(points), "baseCount": args.receivers, "targetCount": len(targets),
            "method": "Unchanged deterministic uniform-area diffuse base receivers plus exactly 15 explicitly targeted actual mesh receivers",
            "area": transport["receiverArea"],
            "targeting": "50,000 deterministic area-weighted candidate locations filtered by Front reference camera visibility; actual packed float bake chooses regional peaks, local lighting boundaries, and glass-footprint peak/core/surround; five visible reflective triangle regions when a mirror/glossy object exists",
            "targetPoints": [{"id": point["id"], **point["targeting"]} for point in points if "targeting" in point],
            "reflectiveReceivers": "Fixed Front reference outgoing view, geometric triangle normals; not orbit-dependent. Glass itself omitted; glass caustic floor regions included.",
        },
        "materialModel": "Tagged reconstructed Lambertian, ideal mirror and ideal dielectric materials; glossy material approximation explicitly described below",
        "materials": transport["materials"], "source": transport["source"],
        "emitter": {"area": transport["emitterArea"], "triangles": emitters},
        "transportGeometry": "Only tagged transport/emitter evaluated meshes. Exterior inspection panels are excluded. Glass interfaces refract and reflect; they are not treated as opaque diffuse continuations. Shadow connections are blocked by glass: specular transmission is sampled by continuation instead.",
        "estimator": {
            "method": "Blender BVH intersections, uniform-area emitter NEE at diffuse components, cosine-weighted diffuse continuation, ideal mirror and exact unpolarized dielectric Fresnel reflection/refraction with TIR",
            "contribution": "NEE: throughput * diffuseWeight * albedo/pi * emission * cosSurface * cosEmitter / (distanceSquared * areaPdf). Delta emitter hit: throughput * emission",
            "continuation": "Diffuse f*cos/pdf cancels to albedo. Glossy is 0.96 Lambertian + 0.04 ideal untinted mirror; sample mixture with those probabilities. Mirror throughput multiplies tagged reflectance. Dielectric event sampled by Fresnel probability; reflection factor 1, transmission factor color*(etaIncident/etaTransmitted)^2 (radiance transport). No Russian roulette",
            "emitterHits": "BSDF-hit emission added only immediately after delta events; diffuse BSDF emitter hits terminate without emission because NEE already estimates them. No duplicate NEE/BSDF contribution",
            "standardError": "sqrt(M2 / (N*(N-1))), Welford accumulation over independent full per-sample sums, including zero samples; not an estimate of finite-depth or material-approximation bias",
            "bias": "Finite maxBounces (counting every glass interface and mirror bounce), numerical origin offsets, piecewise-flat evaluated mesh normals and black environment. Glass assumes non-overlapping air/dielectric solids, without volume absorption or dispersion. Sparse caustic samples can miss important energy and underestimate uncertainty",
            "glossyApproximation": "Tagged rough glossy materials use a 96% Lambertian + 4% ideal mirror mixture instead of the source rough microfacet BRDF. Tagged roughness is recorded but not used to broaden reflection. Mirror/glass are ideal interfaces; these are disclosed approximations, not a match to Cycles",
            "pathMetadata": "Successful points/surfaces run emitter-to-receiver; unlit paths run actual termination-to-receiver and have zero energy, never fabricated emitter hits. scatteringEvents run receiver-to-emitter; selectionProbability is discrete lobe/event probability, solidAnglePdf is null for delta events. throughputFactorRgb includes event-probability cancellation. linearRgb is one connection estimate, weightedRgb is divided by that receiver's samples",
            "representatives": path_policy["method"] + ". Selection-biased illustrations, not a sum reconstructing the estimate",
            "rayEpsilon": EPSILON, "environmentRadiance": [0, 0, 0],
        },
        "colorSpace": "Linear scene-relative RGB radiance; reconstructed reflectances/emission are linear RGB, not measured physical units",
        "displayTransform": "Per-channel Reinhard x/(1+x), then IEC sRGB transfer and nearest 8-bit integer; fixed across traced and baked comparison values",
        "bakedRgb": "Bilinear samples of actual BakedComparison image pixels at each receiver's active UV, using the stated display transform; byte sRGB images are decoded to linear before filtering, float image buffers are already linear. Byte PNG bakes clip HDR energy. Null when no comparison bake exists; never inferred from traced output",
        "bakedComparisonAvailablePoints": sum(point["bakedRgb"] is not None for point in points),
    }
    if transport["solids"]:
        metadata["subsurfaceHelperSha256"] = digest(Path(__file__).with_name("cornell_subsurface.py"))
        metadata["maxSubsurfaceSteps"] = args.max_subsurface_steps
        metadata["materialModel"] += "; homogeneous RGB isotropic participating subsurface solids with ideal dielectric boundaries"
        metadata["receiverSampling"]["method"] = "Deterministic uniform-area diffuse and reference-front-facing subsurface base receivers plus 15 targeted actual mesh receivers, including two visible receivers per subsurface solid"
        metadata["receiverSampling"]["subsurfaceReceivers"] = "Fixed Front reference outgoing view on actual geometric boundaries, not orbit-dependent"
        metadata["estimator"]["subsurfaceApproximation"] = (
            "Independent homogeneous RGB volume, NOT Cycles BSSRDF path extraction or agreement with its bake. "
            "Authored scale*radius gives per-channel extinction mean free path in evaluated world units; "
            "sigmaT=1/(scale*radius), sigmaS=transportColor*sigmaT, sigmaA=(1-transportColor)*sigmaT. "
            "transportColor is single-scattering albedo, not the resulting diffuse reflectance. "
            "Isotropic phase 1/(4*pi). Tagged IOR sets exact unpolarized Fresnel ideal smooth interfaces, "
            "transmission throughput (etaIncident/etaTransmitted)^2; no additional surface color multiplication. "
            "Tagged roughness is recorded but NOT modeled; no rough-interface or Cycles BSSRDF equivalence. "
            "Non-overlapping homogeneous closed outward-oriented dielectric solids; no nested dielectric media. "
            "Embedded opaque room surfaces remain real scattering boundaries inside the active medium.")
        metadata["estimator"]["subsurfaceSampling"] = (
            "At every internal flight choose an RGB extinction channel uniformly, then exponential distance. "
            "Collision PDF=sum(sigmaT[c]*exp(-sigmaT[c]*d))/3; throughput factor=sigmaS[c]*exp(-sigmaT[c]*d)/PDF. "
            "Boundary survival probability=sum(exp(-sigmaT[c]*d))/3; throughput factor=exp(-sigmaT[c]*d)/probability. "
            "Implicit absorption; isotropic phase sampling cancels phase/PDF. No Russian roulette. "
            "Internal rays query their owning solid BVH and the scene BVH, retaining the nearest real boundary, "
            "including opaque floor surfaces embedded in a block. Reflection at embedded diffuse surfaces retains "
            "the current medium and its coefficients; emitter NEE is disabled there. All collisions and boundaries are retained. "
            "No straight-line volume emitter NEE through refractive interfaces: continuation samples interfaces, "
            "then delta emitter hits or subsequent exterior diffuse NEE. This avoids double counting.")
        metadata["estimator"]["bias"] += (
            " Subsurface surface events count toward maxBounces independently of maxSubsurfaceSteps internal scatterings; "
            "both discard remaining energy, producing finite-depth/step bias. All samples, including truncated and zero samples, "
            "enter means/standard errors; terminationCounts exhausts samples. Ray offsets neglect sub-epsilon geometry. "
            "RGB volume conversion and smooth boundary differ from the authored rough Cycles random-walk BSSRDF.")
        metadata["estimator"]["pathMetadata"] += (
            " Subsurface event.pointIndex indexes saved emitter-to-receiver points (termination-to-receiver for unlit). "
            "receiverPointIndex indexes the reverse tracing order. freeFlight stores the following segment's "
            "distance, collision flag, mixture logPdf/pdf and additional RGB throughput factor. "
            "bounces counts ALL intermediate vertices, including internal collisions; subsurfaceScatters counts sampled phase events.")
        metadata["receiverSampling"]["rejectedEnclosedBaseDraws"] = rejected_receivers
        metadata["receiverSampling"]["subsurfaceOverlapHandling"] = (
            "Uniform-area proposals reject receiver locations whose outward-offset side lies inside a tagged solid; "
            "thus floor points buried by the authored block/floor intersection are not air-side receivers. "
            "Area is proposal area before rejection. Internal transport still intersects the real embedded floor.")
        metadata["source"]["subsurfaceSolids"] = [
            {"name": name, "material": solid["material"], "volume": solid["volume"], "triangles": len(solid["triangleIds"])}
            for name, solid in transport["solids"].items()]
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps({"version": 2, "metadata": metadata, "points": points}, separators=(",", ":"), allow_nan=False) + "\n")
    print(json.dumps({
        "output": str(args.output), "points": len(points), "samples": sum(point["samples"] for point in points),
        "tracedRays": sum(point["tracedRays"] for point in points),
        "visibleConnections": sum(point["visibleConnections"] for point in points),
        "specularEmitterConnections": sum(point["specularEmitterConnections"] for point in points),
        "glassTransmissions": sum(point["glassTransmissions"] for point in points),
        "glassReflections": sum(point["glassReflections"] for point in points),
        "totalInternalReflections": sum(point["totalInternalReflections"] for point in points),
        "mirrorReflections": sum(point["mirrorReflections"] for point in points),
        **({key: sum(point[key] for point in points) for key in (
            "subsurfaceScatters", "subsurfaceEntries", "subsurfaceExits", "subsurfaceReflections",
            "subsurfaceStepLimitSamples", "absorbedSamples", "truncatedSamples")} if transport["solids"] else {}),
        "representativePaths": sum(len(point["paths"]) for point in points),
        "zeroContributionPoints": sum(not any(point["linearRgb"]) for point in points),
        "maximumSurfaceDistance": max(point["sourceSurfaceDistance"] for point in points),
        "bakedComparisonAvailablePoints": metadata["bakedComparisonAvailablePoints"],
    }, indent=2), flush=True)


if __name__ == "__main__":
    main()
