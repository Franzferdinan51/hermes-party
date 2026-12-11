#!/usr/bin/env python3
"""HD-2D (Dragon Quest III HD-2D / Octopath style) backgrounds via Nous Portal.

usage: gen_bg.py jobs.json [workers]
job: {"out": path, "prompt": str, "refs": [paths], "model": optional, "aspect": "16:9"}
Reuses the repo's gen_art.run() with the HD-2D style line instead of the chunky one.
"""
import json, os, sys
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.expanduser("~/Desktop/khope/hermes-party/tools/art"))
import gen_art  # noqa: E402

gen_art.STYLE = (
    "Style: HD-2D background art like Dragon Quest III HD-2D Remake and Octopath Traveler: a richly detailed, "
    "hand-crafted high-resolution pixel-art diorama environment with real depth, painterly textures, "
    "atmospheric perspective, volumetric god rays, soft bloom, glowing particles and a gentle tilt-shift "
    "depth of field (foreground and far background slightly blurred). Ancient Greek mythology of Hermes, "
    "the messenger god: marble, bronze, laurel, winged sandals and caduceus motifs in the architecture. "
    "Wide 16:9 game stage seen from a slightly elevated side/three-quarter camera. "
    "NO characters, no people, no animals in focus, no text, no letters, no numbers, no UI, no watermark, no border."
)


def run(job):
    if job.get("model"):
        os.environ["NOUS_IMG_MODEL"] = job["model"]
        gen_art.MODEL = job["model"]
    job.setdefault("aspect", "16:9")
    return gen_art.run(job)


if __name__ == "__main__":
    jobs = json.load(open(sys.argv[1]))
    workers = int(sys.argv[2]) if len(sys.argv) > 2 else 6
    # model is a module global: group by model so threads never race on it
    by_model = {}
    for j in jobs:
        by_model.setdefault(j.get("model") or gen_art.MODEL, []).append(j)
    for model, group in by_model.items():
        gen_art.MODEL = model
        with ThreadPoolExecutor(workers) as ex:
            for r in ex.map(gen_art.run, [dict(j, aspect=j.get("aspect", "16:9")) for j in group]):
                print(r, flush=True)
