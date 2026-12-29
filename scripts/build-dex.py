"""Makes public/dex/: one sheet of game sprites and one of artwork per generation.

  python scripts/build-dex.py <folder to keep downloads in>     (needs Pillow)

Pictures come from github.com/PokeAPI/sprites and are The Pokemon Company's.
"""
import io, json, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image

keep, out = Path(sys.argv[1]), Path("public/dex")
out.mkdir(parents=True, exist_ok=True)
ROOT = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon"
KINDS = {"sprite": ("", 96), "picture": ("other/official-artwork/", 160)}
COLS = 12
species = json.load(open("public/data/species.json"))


def get(job):
    kind, dex = job
    path = keep / kind / f"{dex}.png"
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        for n in range(4):
            try:
                path.write_bytes(urllib.request.urlopen(f"{ROOT}/{KINDS[kind][0]}{dex}.png", timeout=20).read())
                break
            except Exception as e:
                if n == 3:
                    return f"{kind} {dex}: {e}"
                time.sleep(1 + n)


with ThreadPoolExecutor(24) as pool:
    failed = [x for x in pool.map(get, [(k, s[0]) for k in KINDS for s in species]) if x]
print(len(failed), "missing", failed[:5])
for kind, (_, size) in KINDS.items():
    for gen in sorted({s[2] for s in species}):
        dexes = [s[0] for s in species if s[2] == gen]
        sheet = Image.new("RGBA", (COLS * size, -(-len(dexes) // COLS) * size))
        for i, dex in enumerate(dexes):
            path = keep / kind / f"{dex}.png"
            if not path.exists():
                continue
            im = Image.open(path).convert("RGBA")
            box = im.getchannel("A").getbbox() or (0, 0, *im.size)
            im = im.crop(box)
            k = (size - 4) / max(im.size)
            if kind == "sprite":
                k = min(1, k)  # whole pixels stay whole
            if k != 1:
                im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
            # sprites stand on the ground, pictures float in the middle
            x, y = (size - im.width) // 2, size - 2 - im.height if kind == "sprite" else (size - im.height) // 2
            sheet.paste(im, (i % COLS * size + x, i // COLS * size + y))
        sheet.save(out / f"{kind}-{gen}.webp", **({"lossless": True} if kind == "sprite" else {"quality": 80, "alpha_quality": 80}))
