#!/usr/bin/env python3
"""画小程序用的位图：底部 tab 图标（81px）和各彩种头图（360px）。python3 tools/art.py，需要 numpy。

全部自己画（不用网上的图，没有版权问题）。头图主题：
  双色球 红蓝问卦：红蓝太极（双色 = 阴阳）
  大乐透 招财进宝：铜钱
  七星彩 北斗观星：北斗七星（7 个号码 = 七颗星），配深夜底色
  排列5 五行排盘：五行相生圈，5 位数字 = 木火土金水
"""
import os
import struct
import zlib

import numpy as np

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'miniprogram')


def grid(size, k):
    y, x = (np.mgrid[0:size * k, 0:size * k] + .5) / k
    return x, y


def png(path, rgba, size, k):  # rgba: float straight-alpha canvas at size*k; box-filter down to size
    a = rgba[..., 3:]
    pre = np.concatenate([rgba[..., :3] * a, a], axis=2).reshape(size, k, size, k, 4).mean(axis=(1, 3))
    out = np.zeros_like(pre)
    out[..., 3] = pre[..., 3]
    out[..., :3] = np.where(pre[..., 3:] > 0, pre[..., :3] / np.maximum(pre[..., 3:], 1e-9), 0)
    px = (out * 255 + .5).astype(np.uint8)
    raw = b''.join(b'\0' + row.tobytes() for row in px)

    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    with open(path, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0))
                + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))


def paint(c, mask, color, alpha=1.0):  # "over" compositing of a solid color through a coverage mask
    m = np.asarray(mask, float) * alpha
    rgb = np.array([int(color[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    out_a = m + c[..., 3] * (1 - m)
    safe = np.maximum(out_a, 1e-9)[..., None]
    c[..., :3] = (rgb * m[..., None] + c[..., :3] * (c[..., 3] * (1 - m))[..., None]) / safe
    c[..., 3] = out_a


class Pen:  # shape masks on one grid
    def __init__(self, size, k):
        self.x, self.y = grid(size, k)

    def circle(self, cx, cy, r):
        return np.hypot(self.x - cx, self.y - cy) <= r

    def seg(self, x0, y0, x1, y1, w):
        x, y = self.x, self.y
        dx, dy = x1 - x0, y1 - y0
        t = np.clip(((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy), 0, 1)
        return np.hypot(x - x0 - t * dx, y - y0 - t * dy) <= w / 2

    def poly(self, pts):  # even-odd point-in-polygon
        x, y = self.x, self.y
        inside = np.zeros_like(x, bool)
        for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]):
            inside ^= ((y0 > y) != (y1 > y)) & (x < (x1 - x0) * (y - y0) / (y1 - y0 + 1e-12) + x0)
        return inside

    def rbox(self, x0, y0, x1, y1, r):
        cx, cy = np.clip(self.x, x0 + r, x1 - r), np.clip(self.y, y0 + r, y1 - r)
        return np.hypot(self.x - cx, self.y - cy) <= r

    def ring(self, cx, cy, r, w):
        d = np.hypot(self.x - cx, self.y - cy)
        return (d <= r + w / 2) & (d >= r - w / 2)

    def glow(self, cx, cy, r):  # soft radial falloff
        return np.clip(1 - np.hypot(self.x - cx, self.y - cy) / r, 0, 1) ** 2

    def star(self, cx, cy, ro, ri, n=5, rot=0):
        return self.poly([(cx + (ro if i % 2 == 0 else ri) * np.sin(rot + i * np.pi / n),
                           cy - (ro if i % 2 == 0 else ri) * np.cos(rot + i * np.pi / n)) for i in range(2 * n)])


# ---- 底部 tab 图标 ----
def icons():
    S, K = 81, 4
    p = Pen(S, K)
    shapes = {
        'ssq': p.circle(25, 46, 17) | (p.circle(56, 35, 17) & ~p.circle(25, 46, 21)),  # 两个球
        'dlt': p.circle(40.5, 22, 14) | p.circle(23, 54, 14) | p.circle(58, 54, 14),  # 三个球
        'qxc': p.star(40.5, 44, 34, 14),  # 星
        'plw': p.rbox(4, 24, 16, 58, 4) | p.rbox(19.5, 24, 31.5, 58, 4) | p.rbox(34.5, 24, 46.5, 58, 4)
               | p.rbox(49.5, 24, 61.5, 58, 4) | p.rbox(65, 24, 77, 58, 4),  # 五个数字格
        'mine': p.circle(40.5, 25, 13) | ((((p.x - 40.5) / 27) ** 2 + ((p.y - 76) / 32) ** 2 <= 1) & (p.y <= 73)),
    }
    os.makedirs(os.path.join(OUT, 'icons'), exist_ok=True)
    for name, shape in shapes.items():
        for suffix, color in (('', '#A39885'), ('-on', '#FFFFFF')):  # 选中的是白色图标，放在彩色胶囊上
            c = np.zeros(shape.shape + (4,))
            paint(c, shape, color)
            png(os.path.join(OUT, 'icons', f'{name}{suffix}.png'), c, S, K)


# ---- 「算法」按钮图标：八卦（中间太极，外圈八个卦象，会在页面上慢慢转） ----
TRIGRAMS = ['111', '011', '101', '001', '110', '010', '100', '000']  # 乾兑离震巽坎艮坤，1 = 阳爻（整条），0 = 阴爻（断开）


def algo_icon():
    S, K = 96, 4
    p = Pen(S, K)
    c = np.zeros((S * K, S * K, 4))
    cx = cy = 48.0
    R = 15
    up, down = p.circle(cx, cy - R / 2, R / 2), p.circle(cx, cy + R / 2, R / 2)
    paint(c, p.circle(cx, cy, R), '#1F1B16')
    paint(c, p.circle(cx, cy, R) & (((p.x >= cx) & ~up) | down), '#C9A227')
    paint(c, p.circle(cx, cy - R / 2, R / 6), '#C9A227')
    paint(c, p.circle(cx, cy + R / 2, R / 6), '#1F1B16')
    for k, tri in enumerate(TRIGRAMS):  # 每个卦三条爻，内到外，垂直于半径
        a = np.radians(k * 45)
        ux, uy = np.sin(a), -np.cos(a)  # 半径方向
        vx, vy = -uy, ux  # 爻的方向
        for n, yao in enumerate(tri):
            r = 26 + n * 7
            mx, my = cx + ux * r, cy + uy * r
            half = 7.5
            if yao == '1':
                paint(c, p.seg(mx - vx * half, my - vy * half, mx + vx * half, my + vy * half, 3.6), '#1F1B16')
            else:
                for sgn in (-1, 1):
                    paint(c, p.seg(mx + sgn * vx * 2.8, my + sgn * vy * 2.8, mx + sgn * vx * half, my + sgn * vy * half, 3.6), '#1F1B16')
    png(os.path.join(OUT, 'icons', 'algo.png'), c, S, K)


# ---- 头图 ----
WUXING = ['#1F6F5C', '#B91C1C', '#8A5A00', '#F7F1E1', '#111827']  # 木青 火赤 土黄 金白 水黑（与 app.wxss 排列5 数字色一致）


def hero(name):
    S, K = 360, 3
    p = Pen(S, K)
    c = np.zeros((S * K, S * K, 4))
    cx = cy = 180.0
    if name == 'ssq':  # 红蓝太极
        R = 160
        big = p.circle(cx, cy, R)
        up, down = p.circle(cx, cy - R / 2, R / 2), p.circle(cx, cy + R / 2, R / 2)
        paint(c, big, '#1E40AF')
        paint(c, big & (((p.x >= cx) & ~up) | down), '#D7362B')
        paint(c, p.circle(cx, cy - R / 2, R / 6), '#D7362B')
        paint(c, p.circle(cx, cy + R / 2, R / 6), '#1E40AF')
    elif name == 'dlt':  # 铜钱
        for (x0, y0, r) in ((228, 140, 112), (108, 250, 82), (296, 296, 58)):
            hole = (np.abs(p.x - x0) <= r * .2) & (np.abs(p.y - y0) <= r * .2)
            paint(c, p.circle(x0, y0, r) & ~hole, '#B7791F')
            paint(c, p.circle(x0, y0, r * .86) & ~hole, '#E0A930')
            paint(c, p.ring(x0, y0, r * .62, r * .05) & ~hole, '#B7791F', .8)
            frame = (np.abs(p.x - x0) <= r * .27) & (np.abs(p.y - y0) <= r * .27) & ~hole
            paint(c, frame, '#B7791F')
        for (x0, y0, r) in ((70, 70, 20), (330, 40, 14), (40, 170, 11)):  # 闪光
            paint(c, p.star(x0, y0, r, r * .22, n=4), '#E0A930')
    elif name == 'qxc':  # 北斗七星
        rng = np.random.default_rng(7)
        for _ in range(70):
            x0, y0 = rng.uniform(0, S, 2)
            paint(c, p.circle(x0, y0, rng.uniform(.6, 1.6)), '#E0E7FF', rng.uniform(.3, .8))
        dipper = [(318, 62), (320, 150), (226, 172), (214, 98), (150, 84), (92, 100), (34, 150)]  # 天枢 天璇 天玑 天权 玉衡 开阳 摇光
        for a, b in ((0, 1), (1, 2), (2, 3), (3, 0), (3, 4), (4, 5), (5, 6)):
            paint(c, p.seg(*dipper[a], *dipper[b], 2.2), '#FDE68A', .55)
        for x0, y0 in dipper:
            paint(c, p.glow(x0, y0, 30), '#FBBF24', .55)
            paint(c, p.star(x0, y0, 13, 3.2, n=4), '#FEF3C7')
            paint(c, p.circle(x0, y0, 3.5), '#FFFFFF')
    elif name == 'plw':  # 五行相生圈 + 相克五角线
        R, r = 118, 44
        pts = [(cx + R * np.sin(np.radians(i * 72)), cy - R * np.cos(np.radians(i * 72))) for i in range(5)]
        paint(c, p.ring(cx, cy, R, 5), '#6B5E4B', .45)
        for i in range(5):
            paint(c, p.seg(*pts[i], *pts[(i + 2) % 5], 3), '#6B5E4B', .3)
        for (x0, y0), col in zip(pts, WUXING):
            paint(c, p.circle(x0, y0, r), col)
            if col == '#F7F1E1':
                paint(c, p.ring(x0, y0, r - 3, 6), '#C9A227')
    os.makedirs(os.path.join(OUT, 'images'), exist_ok=True)
    png(os.path.join(OUT, 'images', f'{name}.png'), c, S, K)


if __name__ == '__main__':
    icons()
    algo_icon()
    for g in ('ssq', 'dlt', 'qxc', 'plw'):
        hero(g)
    print('icons + images ->', os.path.normpath(OUT))
