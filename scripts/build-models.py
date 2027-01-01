"""Builds what the browser scanner loads from CardCorpus's published scanner.

  python scripts/build-models.py <weights folder> <pokemon-card-scanner clone>

Writes public/models: the detector and the matcher as ONNX, the reference
index at 8 bits a number in one pack per language, and the orientation head.
"""
import json
import sys
from pathlib import Path

import numpy as np
import onnx
import torch
from safetensors.torch import load_file

weights, clone = Path(sys.argv[1]), sys.argv[2]
sys.path.insert(0, clone)
from cardcorpus_scanner import detector, tower  # noqa: E402
from cardcorpus_scanner.index import Index  # noqa: E402

import lean_matcher  # noqa: E402

out = Path("public/models")
out.mkdir(parents=True, exist_ok=True)
config = json.loads((weights / "pipeline.json").read_text())


def export(module, name, example, dynamic):
    path = out / name
    with torch.no_grad():
        torch.onnx.export(module.eval(), (example,), str(path), input_names=["x"], output_names=["y"],
                          dynamic_axes=dynamic, opset_version=17, dynamo=False)
    onnx.checker.check_model(str(path))
    return path


class Detector(torch.nn.Module):
    def __init__(self):
        super().__init__()
        self.net = detector.build(config["detector"]["model"])
        self.net.load_state_dict(load_file(str(weights / "models/detector.safetensors")))

    def forward(self, x):
        return detector.export_tensor(*self.net(x))


export(Detector(), "detector.onnx", torch.zeros(1, 3, 960, 736),
       {"x": {2: "h", 3: "w"}, "y": {2: "gh", 3: "gw"}})

matcher = tower.load(weights / "models/matcher.safetensors", config["embedder"])
# *16 is for graphics chips that do 16-bit arithmetic
lean_matcher.write(matcher, out / "matcher.onnx")
lean_matcher.write(matcher, out / "matcher16.onnx", half=True)

from onnxconverter_common import float16  # noqa: E402

whole = onnx.load(str(out / "detector.onnx"))
masks = {n.name for n in whole.graph.node if n.op_type == "Cast"}
half = float16.convert_float_to_float16(whole, keep_io_types=True)
for n in half.graph.node:  # the converter leaves the peak mask in 32 bits
    if n.name in masks:
        n.attribute[0].i = onnx.TensorProto.FLOAT16
onnx.checker.check_model(half)
onnx.save(half, str(out / "detector16.onnx"))

heads = load_file(str(weights / "models/heads.safetensors"))
np.concatenate([heads["orient_hidden"].numpy().ravel(), heads["orient_probe"].numpy().ravel()]) \
    .astype("<f4").tofile(out / "heads.bin")

# every language's cards, and one pack of fingerprints for each
index = Index(weights / "index")
at, shown, packs = {}, {}, {}
for path in sorted(Path("public/data").glob("*.json")):
    if path.stem == "species":
        continue
    catalog = json.loads(path.read_text())
    packs[path.stem] = ([], [])
    for i, c in enumerate(catalog["cards"]):
        at[f"{catalog['sets'][c[0]][0]}/{c[1]}"] = (path.stem, i)
        shown.setdefault(c[5], []).append((path.stem, i))
for r, handle in enumerate(index.handles):
    card = index.cards.get(handle)
    own = at.get(card["print"]) if card and card.get("print") else None
    # some reprints are listed with the very same picture: each gets a row of its own
    for name, i in dict.fromkeys(([own] if own else []) + shown.get(handle, [])):
        packs[name][0].append(r)
        packs[name][1].append(i)
for name, (rows, cards) in packs.items():
    vectors = np.clip(np.round(index.embeddings[rows] * 508), -127, 127).astype(np.int8)
    vectors.tofile(out / f"vectors-{name}.bin")
    np.asarray(cards, dtype="<u2").tofile(out / f"cards-{name}.bin")
    print(f"{name}: {len(rows)} pictures of {len(set(cards))} cards")

# known answers, so the browser can tell a graphics chip that computes wrongly
import onnxruntime as ort  # noqa: E402

wave = lambda *shape: np.sin(np.arange(np.prod(shape)) * 0.37).astype("f4").reshape(shape)
answers = [ort.InferenceSession(str(out / f"{m}.onnx"), providers=["CPUExecutionProvider"]).run(None, {"x": x})[0].ravel()
           for m, x in (("matcher", wave(1, 3, 224, 224)), ("detector", wave(1, 3, 96, 96) / 2 + 0.5))]
np.concatenate(answers).astype("<f4").tofile(out / "check.bin")

sizes = {p.name: p.stat().st_size for p in sorted(out.iterdir()) if p.suffix in (".onnx", ".bin")}
(out / "sizes.json").write_text(json.dumps(sizes, indent=1))
print(sizes)
