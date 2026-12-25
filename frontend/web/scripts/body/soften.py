"""The last step after bake.py: gives the chest one plain rounded shape under the clothing, with no point showing through."""
import struct, sys
import numpy as np

raw = bytearray(open(sys.argv[1], 'rb').read())
nv, nq, nb = struct.unpack('<III', raw[:12])
P = np.frombuffer(raw, '<i2', nv * 3, 12).reshape(-1, 3) / 30000.0
P = P.copy()
kind = np.frombuffer(raw, 'u1', nv, 12 + nv * 6 + nq * 8 + nb * 8 + nv * 3)
curve = lambda d: np.stack([np.ones(len(d)), d[:, 0], d[:, 1], d[:, 0] ** 2, d[:, 1] ** 2, d[:, 0] * d[:, 1], d[:, 0] ** 3, d[:, 1] ** 3, d[:, 0] ** 2 * d[:, 1], d[:, 0] * d[:, 1] ** 2], 1)
for side in (1, -1):
    d = P[:, :2] - [0.103 * side, 0.405]
    r, front = np.hypot(*d.T), (kind == 0) & (P[:, 2] > 0.055)
    ring, inner = front & (r > 0.05) & (r < 0.085), front & (r < 0.075)
    fit = np.linalg.lstsq(curve(d[ring])[:, :6], P[ring, 2], rcond=None)[0]
    t = np.clip((r[inner] - 0.045) / 0.03, 0, 1)
    keep = t * t * (3 - 2 * t)
    want = curve(d[inner])[:, :6] @ fit + 0.021 * np.exp(-((r[inner] / 0.037) ** 2))
    print(side, inner.sum(), 'largest change', np.abs((P[inner, 2] - want) * (1 - keep)).max())
    P[inner, 2] = P[inner, 2] * keep + want * (1 - keep)
raw[12:12 + nv * 6] = np.round(P * 30000).clip(-32767, 32767).astype('<i2').tobytes()
open(sys.argv[2], 'wb').write(raw)
