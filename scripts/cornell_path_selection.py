"""Bounded actual-connection selection shared by the offline Cornell tracers."""

import math


def luminance(rgb):
    return max(0.0, sum(value * weight for value, weight in zip(rgb, (0.2126, 0.7152, 0.0722))))


class PathCandidates:
    """Keep four distinct strongest connections per transport category."""

    def __init__(self):
        self._buckets = {}

    def add(self, path):
        score = luminance(path["linearRgb"])
        if score <= 0:
            return
        bucket = path.get("transportKind", path["kind"])
        candidates = self._buckets.setdefault(bucket, [])
        if len(candidates) == 4 and score <= candidates[-1][0]:
            return
        # Repeated deterministic mirror trajectories are not extra connections.
        identity = tuple(tuple(vertex) for vertex in path["points"])
        if any(entry[1] == identity for entry in candidates):
            return
        candidates.append((score, identity, path))
        candidates.sort(key=lambda entry: entry[0], reverse=True)
        del candidates[4:]

    def paths(self):
        buckets = sorted(self._buckets.values(), key=lambda entries: entries[0][0], reverse=True)
        # First show the strongest of each available category, then fill from
        # the remaining genuine connections in descending contribution order.
        first = [entries[0][2] for entries in buckets]
        rest = sorted((entry for entries in buckets for entry in entries[1:]), key=lambda entry: entry[0], reverse=True)
        return (first + [entry[2] for entry in rest])[:12]


def select_path_counts(points):
    """Select 1–4 illustrations without changing any radiance estimator value."""
    positive = sorted(luminance(point["linearRgb"]) for point in points if luminance(point["linearRgb"]) > 0)
    reference = positive[max(0, math.ceil(0.9 * len(positive)) - 1)] if positive else 0.0
    for point in points:
        energy = luminance(point["linearRgb"])
        if energy > 0:
            paths = [path for path in point["paths"] if luminance(path["linearRgb"]) > 0]
            requested = 1 + min(3, math.floor(3 * math.sqrt(energy / reference)))
            if not paths:
                raise ValueError(f"Positive receiver {point['id']} has no actual positive connection")
            point["paths"] = paths[:requested]
        else:
            paths = [path for path in point["paths"] if path.get("kind") == "unlit"]
            if not paths or len(paths[0]["points"]) < 2:
                raise ValueError(f"Zero-energy receiver {point['id']} needs a genuine sampled continuation")
            point["paths"] = paths[:1]
        point["displayPathCount"] = len(point["paths"])
    return {
        "method": "Brightness-dependent count of distinct actual sampled connections; strongest available transport categories first, then strongest remaining contributions",
        "luminance": "0.2126 R + 0.7152 G + 0.0722 B, using traced linearRgb",
        "reference": "Nearest-rank 90th percentile of positive receiver luminance in this dataset",
        "referenceLuminance": reference,
        "requestedCount": "1 + min(3, floor(3 * sqrt(max(0, luminance) / referenceLuminance)))",
        "availableClamp": "Positive receiver count is clamped by available distinct actual positive connections (bounded pool: four per transport category, at most twelve)",
        "zeroEnergy": "One actual sampled zero-energy continuation, kind unlit, terminal-to-receiver; no fabricated emitter connection. Escape endpoint is a finite display extent on the actual sampled direction, not a surface hit",
        "interpretation": "Selection-biased illustrations, not a sum reconstructing radiance. Path count selection changes no estimator, sample count, RGB or standard error",
    }
