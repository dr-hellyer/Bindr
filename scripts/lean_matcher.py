"""Writes the matcher (a DINOv3 ViT-S with a projection) as ONNX by hand.

A traced export works out its shapes as it runs, which is some 230 steps on the
processor between steps on the graphics chip, every time. Here every shape is
known, turns (RoPE) are one step each, and the layer scales are part of the
weights. Weights are 8 bits a number, as before. half=True does the arithmetic
in 16 bits, which many phones' graphics chips are much faster at; the clamp is
what keeps attention within what 16 bits can hold (see the scanner's tower.py).
"""
import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper

HEADS, WIDTH, TOKENS, PREFIX = 6, 384, 201, 5


def eight_bits(w, block=32):
    rows, cols = w.shape
    w = w.reshape(rows, cols // block, block)
    most = np.take_along_axis(w, np.abs(w).argmax(-1)[..., None], -1)[..., 0]
    scale = most / -128
    scale[scale == 0] = 1
    return np.clip(np.round(w / scale[..., None]) + 128, 0, 255).astype(np.uint8), scale.astype("f4")


def write(tower, path, half=False):
    net = tower.backbone
    attn = net.blocks[0].attn
    assert attn.rotate_half and attn.num_heads == HEADS and net.num_prefix_tokens == PREFIX
    w = {k: v.numpy() for k, v in tower.state_dict().items()}
    kind, weights, nodes = np.float16 if half else np.float32, [], []

    def const(value, name):
        value = np.asarray(value)
        weights.append(numpy_helper.from_array(value.astype(kind) if value.dtype.kind == "f" else value, name))
        return name

    def op(name, inputs, domain="", n=1, **attributes):
        out = [f"t{len(nodes)}_{i}" for i in range(n)]
        nodes.append(helper.make_node(name, inputs, out, name=f"{name}{len(nodes)}", domain=domain, **attributes))
        return out[0] if n == 1 else out

    def linear(x, weight, bias, name):
        q, scale = eight_bits(weight)
        inputs = [x, const(q, name + ".q"), const(scale, name + ".s")]
        if bias is not None:
            inputs += ["", "", const(bias, name + ".b")]
        return op("MatMulNBits", inputs, "com.microsoft", K=weight.shape[1], N=weight.shape[0], bits=8, block_size=32, accuracy_level=4)

    def norm(x, name):
        return op("LayerNormalization", [x, const(w[name + ".weight"], name + ".w"), const(w[name + ".bias"], name + ".b")], axis=-1, epsilon=1e-5)

    ints = lambda *v: np.array(v, np.int64)  # noqa: E731
    turn = net.rope.get_embed((14, 14)).numpy()[..., :].reshape(TOKENS - PREFIX, 2, 64)[:, :, :32]
    const(np.concatenate([np.ones((PREFIX, 32)), turn[:, 1]]), "cos")
    const(np.concatenate([np.zeros((PREFIX, 32)), turn[:, 0]]), "sin")
    const(ints(0), "from"), const(ints(0, 0, HEADS, WIDTH // HEADS), "heads"), const(ints(0, 0, WIDTH), "flat"), const(ints(WIDTH, WIDTH, WIDTH), "three")
    const(np.array(-250.0), "low"), const(np.array(250.0), "high"), const(np.array(256.0), "back")

    x = op("Cast", ["x"], to=TensorProto.FLOAT16) if half else "x"
    x = op("Conv", [x, const(w["backbone.patch_embed.proj.weight"], "patch.w"), const(w["backbone.patch_embed.proj.bias"], "patch.b")],
           strides=[16, 16], kernel_shape=[16, 16])
    x = op("Transpose", [op("Reshape", [x, const(ints(0, WIDTH, -1), "patches")])], perm=[0, 2, 1])
    first = np.zeros((1, TOKENS, WIDTH), "f4")
    first[0, 0], first[0, 1:PREFIX] = w["backbone.cls_token"][0, 0], w["backbone.reg_token"][0]
    x = op("Add", [op("Pad", [x, const(ints(0, PREFIX, 0, 0, 0, 0), "room")]), const(first, "first")])
    for i in range(len(net.blocks)):
        p = f"backbone.blocks.{i}."
        g1, g2 = w[p + "gamma_1"], w[p + "gamma_2"]
        qkv = w[p + "attn.qkv.weight"].copy()
        qkv[:WIDTH] /= 8 * 16  # 1/sqrt(64), and the two sixteenths that `back` undoes after the clamp
        qkv[WIDTH:2 * WIDTH] /= 16
        q, k, v = op("Split", [linear(norm(x, p + "norm1"), qkv, None, p + "qkv"), "three"], n=3, axis=-1)
        q, k = (op("RotaryEmbedding", [t, "from", "cos", "sin"], "com.microsoft", num_heads=HEADS) for t in (q, k))
        q, k, v = (op("Transpose", [op("Reshape", [t, "heads"])], perm=perm) for t, perm in ((q, [0, 2, 1, 3]), (k, [0, 2, 3, 1]), (v, [0, 2, 1, 3])))
        a = op("Softmax", [op("Mul", [op("Clip", [op("MatMul", [q, k]), "low", "high"]), "back"])], axis=-1)
        y = op("Reshape", [op("Transpose", [op("MatMul", [a, v])], perm=[0, 2, 1, 3]), "flat"])
        x = op("Add", [x, linear(y, w[p + "attn.proj.weight"] * g1[:, None], w[p + "attn.proj.bias"] * g1, p + "proj")])
        y = op("Gelu", [linear(norm(x, p + "norm2"), w[p + "mlp.fc1.weight"], w[p + "mlp.fc1.bias"], p + "fc1")], "com.microsoft")
        x = op("Add", [x, linear(y, w[p + "mlp.fc2.weight"] * g2[:, None], w[p + "mlp.fc2.bias"] * g2, p + "fc2")])
    x = op("Slice", [norm(x, "backbone.norm"), const(ints(PREFIX), "begin"), const(ints(TOKENS), "end"), const(ints(1), "axis")])
    x = linear(op("ReduceMean", [x], axes=[1], keepdims=0), w["proj.weight"], None, "out")
    if half:
        op("Cast", [x], to=TensorProto.FLOAT)
    nodes[-1].output[0] = "y"
    size = net.patch_embed.img_size[0]
    graph = helper.make_graph(nodes, "matcher", [helper.make_tensor_value_info("x", TensorProto.FLOAT, ["n", 3, size, size])],
                              [helper.make_tensor_value_info("y", TensorProto.FLOAT, ["n", 512])], weights)
    onnx.save(helper.make_model(graph, opset_imports=[helper.make_opsetid("", 17), helper.make_opsetid("com.microsoft", 1)], ir_version=8), str(path))
