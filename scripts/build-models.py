"""Builds what the browser scanner loads from CardCorpus's published scanner.

  python scripts/build-models.py <weights folder> <pokemon-card-scanner clone>

Writes public/models: the detector and the matcher as ONNX, the English part
of the reference index at 8 bits a number, and the orientation head.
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
full = export(matcher, "matcher-full.onnx", torch.zeros(2, 3, 224, 224), {"x": {0: "n"}, "y": {0: "n"}})

# 8-bit weights, 32-bit arithmetic: a quarter of the download, and the same
# operator runs on WebGPU and on the plain CPU fallback
from onnxruntime.quantization.matmul_nbits_quantizer import MatMulNBitsQuantizer  # noqa: E402

q = MatMulNBitsQuantizer(onnx.load(str(full)), bits=8, block_size=32, is_symmetric=True, accuracy_level=4)
q.process()
q.model.save_model_to_file(str(out / "matcher.onnx"))
full.replace(weights / "matcher-full.onnx")

heads = load_file(str(weights / "models/heads.safetensors"))
np.concatenate([heads["orient_hidden"].numpy().ravel(), heads["orient_probe"].numpy().ravel()]) \
    .astype("<f4").tofile(out / "heads.bin")

catalog = json.loads(Path("public/data/catalog.json").read_text())
at = {f"{catalog['sets'][c[0]][0]}/{c[1]}": i for i, c in enumerate(catalog["cards"])}
index = Index(weights / "index", catalogs=["english"])
# some reprints are listed with the very same picture: each gets a row of its own
shown = {}
for i, c in enumerate(catalog["cards"]):
    shown.setdefault(c[5], []).append(i)
rows, cards = [], []
for r, handle in enumerate(index.handles):
    card = index.cards.get(handle)
    i = at.get(card["print"]) if card and card.get("print") else None
    for i in dict.fromkeys(([i] if i is not None else []) + shown.get(handle, [])):
        rows.append(r)
        cards.append(i)
vectors = index.embeddings[rows]
np.clip(np.round(vectors * 127 * 4), -127, 127) \
    .astype(np.int8).tofile(out / "index-vectors.bin")
np.asarray(cards, dtype="<u2").tofile(out / "index-cards.bin")
print(f"{len(rows)} pictures of {len(set(cards))} of {len(at)} cards")

# known answers, so the browser can tell a graphics chip that computes wrongly
import onnxruntime as ort  # noqa: E402

wave = lambda *shape: np.sin(np.arange(np.prod(shape)) * 0.37).astype("f4").reshape(shape)
answers = [ort.InferenceSession(str(out / f"{m}.onnx"), providers=["CPUExecutionProvider"]).run(None, {"x": x})[0].ravel()
           for m, x in (("matcher", wave(1, 3, 224, 224)), ("detector", wave(1, 3, 96, 96) / 2 + 0.5))]
np.concatenate(answers).astype("<f4").tofile(out / "check.bin")

sizes = {p.name: p.stat().st_size for p in sorted(out.iterdir()) if p.suffix in (".onnx", ".bin")}
(out / "sizes.json").write_text(json.dumps(sizes, indent=1))
print(sizes)
