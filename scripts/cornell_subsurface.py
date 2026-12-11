"""Homogeneous RGB random walks, not Cycles random-walk BSSRDF extraction.

Authored scale * radius defines RGB extinction mean free paths in world units;
color defines single-scattering albedo, not diffuse surface reflectance. The
phase function is isotropic. Tagged IOR defines ideal smooth dielectric
interfaces; authored roughness is recorded but deliberately not reproduced.
Finite surface and internal-step limits discard remaining transport (bias).
"""

import math
from bisect import bisect_left
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def volume_model(scale, radius, color):
    scale = float(scale)
    radius = [float(value) for value in radius]
    if not math.isfinite(scale) or scale <= 0 or len(radius) != 3 or any(not math.isfinite(value) or value <= 0 for value in radius):
        raise ValueError("Subsurface scale and three radii must be finite and positive")
    mean_free_path = [scale * value for value in radius]
    if any(not math.isfinite(value) or value <= 0 for value in mean_free_path):
        raise ValueError("Invalid subsurface extinction mean free path")
    extinction = [1 / value for value in mean_free_path]
    if any(not math.isfinite(value) for value in extinction):
        raise ValueError("Invalid subsurface extinction coefficient")
    return {"subsurfaceScale": scale, "subsurfaceRadius": radius,
            "meanFreePathRgb": mean_free_path, "sigmaTRgb": extinction,
            "sigmaSRgb": [extinction[c] * color[c] for c in range(3)],
            "sigmaARgb": [extinction[c] * (1 - color[c]) for c in range(3)],
            "phaseFunction": "isotropic", "boundaryModel": "ideal-smooth-dielectric"}


def build_solid(name, triangles, triangle_ids):
    """Reject open, inward, disconnected, or mixed-material tagged volumes."""
    materials = {triangles[index]["material"] for index in triangle_ids}
    if len(materials) != 1:
        raise ValueError(f"Subsurface solid {name} must have one homogeneous material")
    vertices, indices, lookup, edges = [], [], {}, {}
    signed_volume = 0.0
    for local_id, index in enumerate(triangle_ids):
        triangle = triangles[index]
        face = []
        for point in triangle["vertices"]:
            key = tuple(point)
            if key not in lookup:
                lookup[key] = len(vertices)
                vertices.append(point)
            face.append(lookup[key])
        indices.append(tuple(face))
        a, b, c = triangle["vertices"]
        signed_volume += a.dot(b.cross(c)) / 6
        for start, end in zip(face, face[1:] + face[:1]):
            edges.setdefault(tuple(sorted((start, end))), []).append((start, end, local_id))
    if not indices or signed_volume <= 0 or any(len(uses) != 2 or uses[0][:2] != tuple(reversed(uses[1][:2])) for uses in edges.values()):
        raise ValueError(f"Subsurface solid {name} must be closed, manifold, and consistently outward oriented")
    neighbors = [set() for _ in indices]
    for uses in edges.values():
        left, right = uses[0][2], uses[1][2]
        neighbors[left].add(right)
        neighbors[right].add(left)
    reached, pending = set(), [0]
    while pending:
        index = pending.pop()
        if index not in reached:
            reached.add(index)
            pending.extend(neighbors[index] - reached)
    if len(reached) != len(indices):
        raise ValueError(f"Subsurface solid {name} must be a single connected boundary")
    return {"tree": BVHTree.FromPolygons(vertices, indices, all_triangles=True),
            "triangleIds": triangle_ids, "material": next(iter(materials)), "volume": signed_volume}


def free_flight(model, distance, collision):
    """Stable RGB transmittance / mixture PDF (implicit absorption)."""
    sigma = model["sigmaTRgb"]
    minimum = min(sigma)
    scaled = [math.exp(-(value - minimum) * distance) for value in sigma]
    denominator = sum((sigma[c] / 3 if collision else 1 / 3) * scaled[c] for c in range(3))
    factor = [scaled[c] * (model["sigmaSRgb"][c] if collision else 1) / denominator for c in range(3)]
    # logPdf remains informative even when the ordinary PDF underflows.
    log_pdf = -minimum * distance + math.log(denominator)
    return factor, log_pdf


def receiver_in_air(triangle_id, position, transport, epsilon):
    """Exclude surface proposals buried inside another authored solid."""
    origin = position + transport["triangles"][triangle_id]["normal"] * epsilon
    direction = Vector((0.817, 0.341, 0.464)).normalized()
    for solid in transport["solids"].values():
        hit, normal, _, _ = solid["tree"].ray_cast(origin, direction)
        if hit is not None and normal.dot(direction) > 0:
            return False
    return True


def sample_path(position, triangle_id, incoming, transport, args, rng, counters,
                record, sample, sample_triangle, sample_cosine, scatter_dielectric, reflect, epsilon):
    """One backward radiance sample, including zero/terminated samples."""
    triangles, materials, tree = transport["triangles"], transport["materials"], transport["tree"]
    solids = transport["solids"]
    location, face_id = position.copy(), triangle_id
    vertices, surfaces, events = [position], [triangles[triangle_id]["surface"]], []
    throughput, direct, indirect = [1.0] * 3, [0.0] * 3, [0.0] * 3
    medium, collision = None, False
    surface_steps, internal_steps = 0, 0
    termination = None
    # Surface events and volume collisions each have independent finite bounds.
    while True:
        triangle = triangles[solids[medium]["triangleIds"][0] if collision else face_id]
        model = materials[triangle["material"]]
        normal, rho, kind = triangle["normal"], model["linearReflectance"], model["kind"]
        if collision:
            if internal_steps >= args.max_subsurface_steps:
                counters["subsurfaceStepLimitSamples"] += 1
                counters["truncatedSamples"] += 1
                termination = "subsurface-step-limit"
                break
            internal_steps += 1
            counters["subsurfaceScatters"] += 1
            z, phi = 1 - 2 * rng.random(), 2 * math.pi * rng.random()
            radius = math.sqrt(max(0.0, 1 - z * z))
            direction = Vector((radius * math.cos(phi), radius * math.sin(phi), z))
            factor = [1.0] * 3
            event = {"kind": "subsurface-scatter", "delta": False,
                     "selectionProbability": 1.0, "solidAnglePdf": 1 / (4 * math.pi),
                     "solid": medium, "sigmaTRgb": model["sigmaTRgb"], "sigmaSRgb": model["sigmaSRgb"]}
        else:
            if surface_steps > args.max_bounces:
                counters["truncatedSamples"] += 1
                termination = "bounce-limit"
                break
            diffuse_weight = 1.0 if kind == "diffuse" else .96 if kind == "glossy" else 0.0
            if diffuse_weight and medium is None:
                light_id = transport["emitterIndices"][bisect_left(transport["emitterCdf"], rng.random() * transport["emitterArea"])]
                light_triangle = triangles[light_id]
                light, _ = sample_triangle(light_triangle, rng)
                delta = light - location
                distance_squared = delta.length_squared
                direction = delta.normalized()
                cosine_surface = max(0.0, normal.dot(direction))
                cosine_light = max(0.0, -light_triangle["normal"].dot(direction))
                if distance_squared > epsilon * epsilon and cosine_surface > 0 and cosine_light > 0:
                    shadow = light - (location + normal * epsilon)
                    counters["tracedRays"] += 1
                    if tree.ray_cast(location + normal * epsilon, shadow.normalized(), max(0, shadow.length - epsilon))[0] is None:
                        counters["visibleConnections"] += 1
                        geometry = cosine_surface * cosine_light / distance_squared
                        contribution = [throughput[c] * rho[c] * light_triangle["radiance"][c] * diffuse_weight * geometry * transport["emitterArea"] / math.pi for c in range(3)]
                        total = direct if len(vertices) == 1 else indirect
                        for c in range(3):
                            total[c] += contribution[c]
                        record(contribution, light, vertices, surfaces, events, sample, len(vertices) - 1, throughput, {
                            "method": "diffuse-next-event", "emitterSurface": light_triangle["surface"],
                            "distanceSquared": distance_squared, "surfaceCosine": cosine_surface,
                            "emitterCosine": cosine_light, "areaPdf": 1 / transport["emitterArea"],
                            "geometryTerm": geometry, "diffuseWeight": diffuse_weight, "albedo": rho})
            if surface_steps == args.max_bounces and kind == "diffuse":
                counters["truncatedSamples"] += 1
                termination = "bounce-limit"
                break
            surface_steps += 1
            if kind in ("glass", "subsurface"):
                solid = triangle.get("solid")
                if kind == "subsurface":
                    entering = incoming.dot(normal) < 0
                    if (entering and medium is not None) or (not entering and medium != solid):
                        raise ValueError(
                            f"Inconsistent subsurface boundary at {triangle['surface']}: "
                            f"receiver={triangle_id}, sample={sample}, medium={medium}, solid={solid}, "
                            f"incomingDotNormal={incoming.dot(normal)}, location={tuple(location)}, "
                            f"vertices={[tuple(vertex) for vertex in vertices]}, events={events}")
                direction, eta_factor, probability, event_kind, fresnel = scatter_dielectric(incoming, normal, model["ior"], rng)
                transmission = event_kind == "dielectric-transmission"
                factor = [eta_factor * (rho[c] if kind == "glass" else 1) for c in range(3)] if transmission else [1.0] * 3
                event = {"kind": event_kind, "delta": True, "selectionProbability": probability,
                         "solidAnglePdf": None, "fresnel": fresnel, "radianceEtaSquared": eta_factor}
                if event_kind == "total-internal-reflection":
                    counters["totalInternalReflections"] += 1
                if kind == "subsurface":
                    event["kind"] = "subsurface-entry" if transmission and entering else "subsurface-exit" if transmission else "subsurface-reflection"
                    event["boundaryEvent"] = event_kind
                    event["solid"] = solid
                    counters["subsurfaceEntries" if transmission and entering else "subsurfaceExits" if transmission else "subsurfaceReflections"] += 1
                    if transmission:
                        medium = solid if entering else None
                else:
                    counters["glassTransmissions" if transmission else "glassReflections"] += 1
            elif kind == "mirror" or (kind == "glossy" and rng.random() < .04):
                direction, factor = reflect(incoming, normal), rho if kind == "mirror" else [1.0] * 3
                counters["mirrorReflections"] += 1
                event = {"kind": "mirror" if kind == "mirror" else "glossy-delta-approximation", "delta": True,
                         "selectionProbability": 1.0 if kind == "mirror" else .04, "solidAnglePdf": None}
            else:
                direction, cosine = sample_cosine(normal, rng)
                factor = rho
                event = {"kind": "diffuse", "delta": False, "selectionProbability": diffuse_weight,
                         "solidAnglePdf": diffuse_weight * cosine / math.pi, "cosine": cosine}
        event.update(surface=triangle["surface"], material=triangle["material"], receiverPointIndex=len(vertices) - 1,
                     throughputFactorRgb=list(factor))
        if medium is not None:
            event["medium"] = medium
        events.append(event)
        for c in range(3):
            throughput[c] *= factor[c]
        if not any(throughput):
            counters["absorbedSamples"] += 1
            termination = "absorbed"
            break
        # Normal-sided offsets keep grazing rays on the sampled side even at
        # float32 mesh precision. The omitted sub-epsilon flight is a documented
        # numerical bias; volume collisions themselves need no surface offset.
        origin = location if collision else location + normal * (epsilon if direction.dot(normal) > 0 else -epsilon)
        counters["tracedRays"] += 1
        if medium is not None:
            solid = solids[medium]
            medium_model = materials[solid["material"]]
            hit, _, local_id, ray_distance = solid["tree"].ray_cast(origin, direction)
            if hit is None:
                raise ValueError(f"Internal ray escaped closed subsurface solid {medium}")
            hit_id = solid["triangleIds"][local_id]
            if triangles[hit_id]["normal"].dot(direction) <= 0:
                raise ValueError(f"Internal ray encountered inward boundary in {medium}")
            # The authored floor intersects the block bottoms. Its real opaque
            # boundary competes with the dielectric boundary, not with vacuum.
            scene_hit, _, scene_id, scene_distance = tree.ray_cast(origin, direction, ray_distance + epsilon)
            if scene_hit is not None and scene_distance < ray_distance:
                hit, hit_id, ray_distance = scene_hit, scene_id, scene_distance
                other = triangles[hit_id].get("solid")
                if other is not None and other != medium:
                    raise ValueError(f"Overlapping dielectric solids {medium} and {other} are unsupported")
            boundary_distance = ray_distance
            channel = min(2, int(rng.random() * 3))
            flight_distance = -math.log1p(-rng.random()) / medium_model["sigmaTRgb"][channel]
            collision = flight_distance < boundary_distance
            distance = flight_distance if collision else boundary_distance
            flight_factor, log_pdf = free_flight(medium_model, distance, collision)
            event["freeFlight"] = {"origin": list(origin), "distance": distance, "collision": collision,
                                   "samplingChannel": channel, "channelProbability": 1 / 3,
                                   "logPdf": log_pdf, "pdf": math.exp(log_pdf),
                                   "pdfMeasure": "distance" if collision else "boundary-survival-probability",
                                   "throughputFactorRgb": flight_factor}
            for c in range(3):
                throughput[c] *= flight_factor[c]
            if collision:
                location = origin + direction * distance
                vertices.append(location)
                surfaces.append(triangle["surface"] + " (subsurface interior)")
                incoming = direction
                continue
        else:
            hit, _, hit_id, _ = tree.ray_cast(origin, direction)
            collision = False
            if hit is None:
                counters["escapedSamples"] += 1
                vertices.append(location + direction * 12)
                surfaces.append("escaped scene (display extent, not a surface)")
                termination = "escaped-scene"
                break
        hit_triangle = triangles[hit_id]
        if hit_triangle["emitter"]:
            counters["emitterHitSamples"] += 1
            termination = "emitter-hit-excluded-by-nee" if not event["delta"] else "emitter-backface"
            if event["delta"] and hit_triangle["normal"].dot(direction) < 0:
                counters["specularEmitterConnections"] += 1
                contribution = [throughput[c] * hit_triangle["radiance"][c] for c in range(3)]
                for c in range(3):
                    indirect[c] += contribution[c]
                record(contribution, hit, vertices, surfaces, events, sample, len(vertices) - 1, throughput,
                       {"method": "delta-emitter-hit", "emitterSurface": hit_triangle["surface"], "areaPdf": None, "geometryTerm": None})
                termination = "emitter-hit"
            vertices.append(hit)
            surfaces.append(hit_triangle["surface"])
            break
        if materials[hit_triangle["material"]]["kind"] not in ("glass", "subsurface") and hit_triangle["normal"].dot(direction) >= 0:
            counters["backfaceHitSamples"] += 1
            vertices.append(hit)
            surfaces.append(hit_triangle["surface"])
            termination = "backface-hit"
            break
        location, face_id, incoming = hit, hit_id, direction
        vertices.append(hit)
        surfaces.append(hit_triangle["surface"])
    return direct, indirect, vertices, surfaces, events, throughput, termination
