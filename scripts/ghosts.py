"""Teaches the scanner what a printed placeholder looks like: a silhouette, a
name or a number on white paper, in any light. It is one straight-line test on
the matcher's fingerprint, so it costs nothing extra on the phone. Writes
public/models/ghost.bin (512 weights and a bias).

Usage: python ghosts.py [pictures to test on: crops.npy labels.npy] --cards crops.bin
The pictures to test on are never learned from.
"""
import argparse
import json
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort
import torch
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).parents[1]
MODELS, W, H = ROOT / "public/models", 224, 312
MEAN, STD = np.array([0.485, 0.456, 0.406], "f4"), np.array([0.229, 0.224, 0.225], "f4")
args = argparse.ArgumentParser()
args.add_argument("test", nargs="*")
args.add_argument("--cards", required=True)
args = args.parse_args()
rng = np.random.default_rng(3)
fonts = [f for f in Path("/usr/share/fonts").rglob("*.ttf") if "Sans" in f.name and "Mono" not in f.name]
names = [s[1] for s in json.loads((ROOT / "public/data/species.json").read_text())]
sheets = [Image.open(ROOT / f"public/dex/picture-{g}.webp").convert("RGBA") for g in range(1, 10)]
species = json.loads((ROOT / "public/data/species.json").read_text())


def drawing(i):
    """One Pokemon's artwork, by its place in its generation's sheet."""
    gen = species[i][2]
    at = i - next(k for k, s in enumerate(species) if s[2] == gen)
    return sheets[gen - 1].crop((at % 12 * 160, at // 12 * 160, at % 12 * 160 + 160, at // 12 * 160 + 160))


def placeholder(i):
    grey = lambda a, b: (int(rng.integers(a, b)),) * 3  # noqa: E731
    im = Image.new("RGB", (W, H), grey(236, 256))
    d = ImageDraw.Draw(im)
    ink = grey(0, 190)
    if rng.random() < 0.75:
        m = int(rng.integers(2, 12))
        d.rounded_rectangle((m, m, W - m, H - m), int(rng.integers(0, 16)), outline=ink, width=int(rng.integers(1, 9)))
    kind = rng.random()
    if kind < 0.85:
        art = drawing(i).resize((int(rng.integers(130, 205)),) * 2)
        at = (W - art.width) // 2, int(rng.integers(60, 100))
        if kind < 0.68:
            im.paste(Image.new("RGB", art.size, ink), at, art.getchannel("A"))
        else:  # a grey drawing
            pale = Image.blend(art.convert("L").convert("RGB"), Image.new("RGB", art.size, "white"), float(rng.uniform(0, 0.6)))
            im.paste(pale, at, art.getchannel("A"))
    font = lambda a, b: ImageFont.truetype(str(rng.choice(fonts)), int(rng.integers(a, b)))  # noqa: E731
    dark = grey(0, 90)
    if kind >= 0.85 or rng.random() < 0.85:
        big = kind >= 0.85
        d.text((W / 2, H / 2) if big else (20, 22) if rng.random() < 0.6 else (W / 2, 24), names[i], dark, font(20, 34) if big else font(11, 22), anchor="mm" if big else "lm")
    if rng.random() < 0.7:
        d.text((18, H - 24) if rng.random() < 0.6 else (W / 2, H - 30), f"#{i + 1:04d}", dark, font(10, 20), anchor="lm")
    if rng.random() < 0.5:
        d.ellipse((W - 32, 16, W - 18, 30), fill=ink)
    return np.asarray(im)


def lit(c, r):
    """The picture as a phone might see it: shadows, glare, warm lamps, sheen, blur, noise, a crooked outline."""
    c = c.astype("f4") / 255
    h, w = c.shape[:2]
    jitter = r.uniform(-0.03, 0.03, (4, 2)) * (w, h)
    at = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
    c = cv2.warpPerspective(c, cv2.getPerspectiveTransform(at, np.float32(at + jitter)), (w, h), borderMode=cv2.BORDER_CONSTANT, borderValue=(0.1, 0.1, 0.1))
    y, x = np.mgrid[0:h, 0:w].astype("f4") / np.array([h, w], "f4")[:, None, None]
    a = r.uniform(0, 2 * np.pi)
    along = (x - 0.5) * np.cos(a) + (y - 0.5) * np.sin(a)
    c = c * np.float32(1 + r.uniform(-0.25, 0.1, 3) * (r.random() < 0.7))
    if r.random() < 0.5:
        c = c * (1 - r.uniform(0.1, 0.8) * (along + 0.5))[..., None].clip(0.1)
    if r.random() < 0.4:
        c = c * (1 - r.uniform(0.2, 0.6) / (1 + np.exp(-(along - r.uniform(-0.3, 0.3)) * r.uniform(15, 200))))[..., None]
    if r.random() < 0.4:
        c = c * 0.8 + r.uniform(0.3, 1) * np.exp(-((x - r.random()) ** 2 + (y - r.random()) ** 2) / r.uniform(0.005, 0.08))[..., None]
    if r.random() < 0.25:
        c = c + r.uniform(0.03, 0.15) * np.stack([np.sin(r.uniform(4, 14) * along + k) for k in (0, 2, 4)], -1)
    c = np.clip(c, 0, 1) * r.uniform(0.25, 1.05)
    c = cv2.GaussianBlur(c, (0, 0), r.uniform(0.3, 2.5))
    return np.clip(c + r.normal(0, r.uniform(0.002, 0.04), c.shape), 0, 1).astype("f4")


session = ort.InferenceSession(str(MODELS / "matcher.onnx"), providers=["CPUExecutionProvider"])


def prints(pictures):  # 0..1, the height of a card or its middle only
    x = np.stack([((p[44:268] if p.shape[0] == H else p) - MEAN) / STD for p in pictures]).transpose(0, 3, 1, 2).astype("f4")
    y = np.concatenate([session.run(None, {"x": x[i:i + 8]})[0] for i in range(0, len(x), 8)])
    return y / np.linalg.norm(y, axis=1, keepdims=True)


cards = np.fromfile(args.cards, "f4").reshape(-1, 3, 224, 224).transpose(0, 2, 3, 1) * STD + MEAN
cards = (cards.clip(0, 1) * 255).astype("u1")
ghosts = prints([lit(placeholder(int(i)), rng) for i in rng.choice(len(species), 1000)])
real = np.concatenate([prints([lit(c, rng) for c in cards]) for _ in range(4)])
which = np.tile(np.arange(len(cards)) // 3, 4)  # three pictures of each card follow one another
known = np.concatenate([np.fromfile(f, "i1").reshape(-1, 512) for f in sorted(MODELS.glob("vectors-*.bin")) if any(k in f.name for k in ("english", "japanese", "zh-hans"))]).astype("f4")
known /= np.linalg.norm(known, axis=1, keepdims=True)
hide_g, hide_r = np.arange(len(ghosts)) % 5 == 0, which % 5 == 0


def learn(g, r):
    some = known[rng.choice(len(known), 30000, replace=False)]
    x = torch.tensor(np.concatenate([g, r, some]))
    y = torch.tensor(np.r_[np.ones(len(g)), np.zeros(len(r) + len(some))]).float()
    share = torch.tensor(np.r_[np.full(len(g), 1 / len(g)), np.full(len(r), 0.5 / len(r)), np.full(len(some), 0.5 / len(some))]).float()
    w = torch.zeros(513, requires_grad=True)
    opt = torch.optim.LBFGS([w], max_iter=300, line_search_fn="strong_wolfe")

    def loss():
        opt.zero_grad()
        v = (torch.nn.functional.binary_cross_entropy_with_logits(x @ w[:512] + w[512], y, reduction="none") * share).sum() + 2e-5 * (w[:512] ** 2).sum()
        v.backward()
        return v

    opt.step(loss)
    return w.detach().numpy()


def say(name, s, want):
    print(f"{name}: {(s > 0).sum()} of {len(s)} called placeholders, want {want}; furthest wrong {s.min() if want else s.max():.1f}; over 3: {(s > 3).sum()}")


w = learn(ghosts[~hide_g], real[~hide_r])
say("made placeholders, not learned from", ghosts[hide_g] @ w[:512] + w[512], "all")
say("real cards, not learned from", real[hide_r] @ w[:512] + w[512], 0)
w = learn(ghosts, real)
say("every reference picture", known @ w[:512] + w[512], 0)
if args.test:
    pics, label = np.load(args.test[0]), np.load(args.test[1])
    r = np.random.default_rng(9)
    for name, which in (("your placeholders", label), ("your cards", ~label)):
        p = prints([lit(c, r) for c in pics[which] for _ in range(12)])
        say(name, p @ w[:512] + w[512], "all" if name == "your placeholders" else 0)
        top = (p @ known.T).max(1)
        print("   best match in the index: lowest, middle, highest", np.quantile(top, [0, 0.5, 1]).round(2))
w.astype("f4").tofile(MODELS / "ghost.bin")
