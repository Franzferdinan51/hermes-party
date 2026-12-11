#!/usr/bin/env python3
"""Generate base art via Nous Portal image model (nano-banana-3), in parallel.

usage: gen_art.py jobs.json [workers]
jobs: [{"out": "<abs or workdir-relative png>", "prompt": "...", "refs": [paths], "aspect": "16:9"}]
The key is read from ~/.hermes/profiles/kami/workspace/secrets/nous-key and never printed.
Per-image cost is appended to cost.log next to each output.
"""
import base64, json, os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor

API = "https://inference-api.nousresearch.com/v1/chat/completions"
MODEL = os.environ.get("NOUS_IMG_MODEL", "google/gemini-nano-banana-3")
KEY_PATH = os.path.expanduser("~/.hermes/profiles/kami/workspace/secrets/nous-key")
STYLE = (
    "Style: chunky low-resolution retro pixel art like an early handheld console game, big square pixels "
    "clearly visible, limited palette of deep navy #191930 / #0D0D24, periwinkle #8585F9, electric blue, "
    "marble white and pale lavender; flat colours, at most 3 tones per colour, 1-pixel dark outlines, "
    "no gradients, no anti-aliasing, no text, no letters, no numbers, no watermark, no border, no UI."
)


def data_url(path):
    mime = "image/png" if path.lower().endswith(".png") else "image/jpeg"
    return "data:%s;base64,%s" % (mime, base64.b64encode(open(path, "rb").read()).decode())


def run(job):
    key = open(KEY_PATH).read().strip()
    out = job["out"]
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    content = [{"type": "text", "text": job["prompt"] + "\n\n" + STYLE}]
    for r in job.get("refs", []):
        content.append({"type": "image_url", "image_url": {"url": data_url(r)}})
    body = {"model": MODEL, "modalities": ["image", "text"],
            "messages": [{"role": "user", "content": content}]}
    if job.get("aspect"):
        body["image_config"] = {"aspect_ratio": job["aspect"]}
    req = urllib.request.Request(API, json.dumps(body).encode(),
                                 {"Authorization": "Bearer " + key, "Content-Type": "application/json"})
    t = time.time()
    try:
        d = json.load(urllib.request.urlopen(req, timeout=300))
    except Exception as e:  # report and continue the batch
        return "FAIL %s %s" % (out, str(e)[:200])
    if "error" in d:
        return "ERR %s %s" % (out, json.dumps(d["error"])[:300])
    msg = d["choices"][0]["message"]
    imgs = msg.get("images") or []
    cost = d.get("usage", {}).get("cost")
    with open(os.path.join(os.path.dirname(out) or ".", "cost.log"), "a") as f:
        f.write("%s\t%s\n" % (os.path.basename(out), cost))
    if not imgs:
        return "NOIMG %s %s" % (out, str(msg.get("content"))[:200])
    open(out, "wb").write(base64.b64decode(imgs[0]["image_url"]["url"].split(",", 1)[1]))
    return "OK %s %.0fs cost %s" % (out, time.time() - t, cost)


if __name__ == "__main__":
    jobs = json.load(open(sys.argv[1]))
    workers = int(sys.argv[2]) if len(sys.argv) > 2 else 6
    with ThreadPoolExecutor(workers) as ex:
        for line in ex.map(run, jobs):
            print(line, flush=True)
