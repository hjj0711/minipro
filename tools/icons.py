#!/usr/bin/env python3
"""生成底部 tab 图标（81x81 PNG，微信 tabBar 只认位图）。python3 tools/icons.py，需要 numpy。"""
import os
import struct
import zlib

import numpy as np

S, K = 81, 4  # 81px icon, drawn 4x and averaged for anti-aliasing
y, x = (np.mgrid[0:S * K, 0:S * K] + .5) / K
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'miniprogram', 'icons')


def seg(x0, y0, x1, y1, w):  # thick line with round ends
    dx, dy = x1 - x0, y1 - y0
    t = np.clip(((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy), 0, 1)
    return np.hypot(x - x0 - t * dx, y - y0 - t * dy) <= w / 2


def circle(cx, cy, r):
    return np.hypot(x - cx, y - cy) <= r


def poly(pts):  # point-in-polygon (even-odd rule)
    inside = np.zeros_like(x, bool)
    for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]):
        inside ^= ((y0 > y) != (y1 > y)) & (x < (x1 - x0) * (y - y0) / (y1 - y0 + 1e-12) + x0)
    return inside


def rbox(x0, y0, x1, y1, r):  # rounded rectangle
    cx, cy = np.clip(x, x0 + r, x1 - r), np.clip(y, y0 + r, y1 - r)
    return np.hypot(x - cx, y - cy) <= r


STAR = [(40.5 + (34 if i % 2 == 0 else 14) * np.sin(i * np.pi / 5), 44 - (34 if i % 2 == 0 else 14) * np.cos(i * np.pi / 5)) for i in range(10)]
SHAPES = {
    'ssq': circle(25, 46, 17) | (circle(56, 35, 17) & ~circle(25, 46, 21)),  # 双色球：两个球
    'dlt': circle(40.5, 22, 14) | circle(23, 54, 14) | circle(58, 54, 14),  # 大乐透：三个球
    'qxc': poly(STAR),  # 七星彩：星
    'plw': rbox(4, 24, 16, 58, 4) | rbox(19.5, 24, 31.5, 58, 4) | rbox(34.5, 24, 46.5, 58, 4)
           | rbox(49.5, 24, 61.5, 58, 4) | rbox(65, 24, 77, 58, 4),  # 排列5：五个数字格
    'mine': circle(40.5, 25, 13) | ((((x - 40.5) / 27) ** 2 + ((y - 76) / 32) ** 2 <= 1) & (y <= 73)),  # 我的
}
COLORS = {'': (0x9A, 0x8C, 0x76), '-on': (0x1F, 0x1B, 0x16)}


def png(path, alpha, rgb):
    a = (alpha.reshape(S, K, S, K).mean(axis=(1, 3)) * 255).astype(np.uint8)
    px = np.dstack([np.full((S, S), c, np.uint8) for c in rgb] + [a])
    raw = b''.join(b'\0' + row.tobytes() for row in px)

    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    with open(path, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', S, S, 8, 6, 0, 0, 0))
                + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))


os.makedirs(OUT, exist_ok=True)
for name, shape in SHAPES.items():
    for suffix, rgb in COLORS.items():
        png(os.path.join(OUT, f'{name}{suffix}.png'), shape.astype(float), rgb)
print('icons ->', os.path.normpath(OUT))
