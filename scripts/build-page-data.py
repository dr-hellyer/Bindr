"""Makes page-data/ for the claude.ai test page: prices, sample photos, pictures.

  python scripts/build-page-data.py <pokemon-card-scanner>/examples <captured scans.json> <captured binders.json>
"""
import io, json, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image

examples, scans, binders = Path(sys.argv[1]), json.loads(Path(sys.argv[2]).read_text()), json.loads(Path(sys.argv[3]).read_text())
out = Path("page-data")
for d in ("prices", "samples", "pics"):
    (out / d).mkdir(parents=True, exist_ok=True)


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Bindr-prototype/0.1"}), timeout=40).read()


HOST = "https://prices.cardcorpus.com"
(out / "prices/rates.json").write_bytes(get(f"{HOST}/rates.json"))
picture = {}
for lang in ("english", "japanese", "zh-hans"):
    d = json.loads(Path(f"public/data/{lang}.json").read_text())
    for c in d["cards"]:
        picture[f"{d['sets'][c[0]][0]}/{c[1]}"] = c[5]
    ids = [s[0] for s in d["sets"]]
    prices = {}
    for i in range(0, len(ids), 64):
        for sid, cards in json.loads(get(f"{HOST}/sets.json?sets={','.join(ids[i:i + 64])}"))["sets"].items():
            prices[sid] = {c: {v: [p.get("tcgplayer", {}).get("price"), p.get("cardmarket", {}).get("price")]
                               for v, p in vs.items()} for c, vs in cards.items()}
    (out / f"prices/{lang}.json").write_text(json.dumps(prices, separators=(",", ":")))

want = {m["key"] for s in scans for c in s["cards"] for m in c["matches"][:4]}
want |= {s["card"] for b in binders["binders"] for p in b["pages"] for s in p["slots"] if s and s.get("card")}
want = sorted({picture[k] for k in want if picture.get(k)})


def fetch(pid):
    return Image.open(io.BytesIO(get(f"https://img.cardcorpus.com/s1/480/{pid}.avif"))).convert("RGB").resize((480, 670))


with ThreadPoolExecutor(4) as pool:
    images = list(pool.map(fetch, want))
COLS, ROWS = 5, 3  # small sheets: a phone holds only those in view
for k in range(0, len(images), COLS * ROWS):
    sheet = Image.new("RGB", (COLS * 480, ROWS * 670))
    for i, im in enumerate(images[k:k + COLS * ROWS]):
        sheet.paste(im, (i % COLS * 480, i // COLS * 670))
    sheet.save(out / f"pics/sheet-{k // (COLS * ROWS)}.webp", quality=82)
(out / "pics/list.json").write_text(json.dumps({"cols": COLS, "rows": ROWS, "ids": want}))
for s in scans:
    im = Image.open(examples / s["file"]).convert("RGB")
    im.thumbnail((1500, 1500))
    im.save(out / s["photo"], quality=82)
    del s["file"]
(out / "samples/scans.json").write_text(json.dumps(scans, separators=(",", ":")))
(out / "samples/binders.json").write_text(json.dumps(binders, separators=(",", ":")))
print(len(want), "pictures")
