#!/usr/bin/env python3
"""大乐透冷门模型：用官方公布的「4+1」全国中奖注数，反推每个号码有多少人买，写进 miniprogram/dlt_model.js。

开奖是均匀随机的，模型改变不了中奖概率；它只用来挑「买的人少」的组合：中一二等奖时分奖的人少。
  - 4+1 在旧规（19019–26013）是五等奖、新规（26014 起）是四等奖，只有它在两套规则里单独成一级
  - y = log(实际 4+1 注数 / 按销量均匀购买时的期望注数)，对 35 个前区号 + 12 个后区号做岭回归
  - 前区冷门线：随机前区组合里人气分最低的 SHARE（默认 10%）
  - 后区：按两个号的人气分之和从冷到热排序
滚动验证（每期只用之前的数据训练）的结果会打印出来，也写进模型文件给算法弹窗用。

用法：python3 tools/dlt.py [--data dlt.json]     不给 --data 就从 GitHub 下载
"""
import argparse
import json
import math
import os
import random
import statistics
import urllib.request
from math import comb

from ssq import solve  # 同一个高斯消元

URL = 'https://raw.githubusercontent.com/terry2010/china-lottery-caipiao-data/HEAD/data/dlt.json'
SHARE = 0.20      # 只出人气最低的 20% 前区组合：滚动验证里 5%–30% 效果相近（二等奖约 ×1.5），20% 可选组合多、同批号码好错开
WINDOW = 500      # 用最近 500 期训练
P41 = comb(5, 4) * comb(30, 1) / comb(35, 5) * (comb(2, 1) * comb(10, 1) / comb(12, 2))


def load(path):
    raw = open(path, 'rb').read() if path else urllib.request.urlopen(URL, timeout=60).read()
    rows = []
    for x in sorted(json.loads(raw)['data'], key=lambda d: d['issue']):
        if x['issue'] < '19019' or not x.get('sales'):
            continue
        lv = 5 if x['issue'] < '26014' else 4
        p = {q['level']: q for q in x.get('prizes', [])}
        if not p.get(lv, {}).get('count'):
            continue
        f = sorted(int(v) for v in x['front'])
        b = sorted(int(v) for v in x['back'])
        rows.append({'issue': x['issue'], 'date': x['date'], 'f': f, 'b': b,
                     'x': [float(i in f) for i in range(1, 36)] + [float(i in b) for i in range(1, 13)] + [1.0],
                     'y': math.log((p[lv]['count'] + .5) / (x['sales'] / 2 * P41)),
                     'm2': p.get(2, {}).get('money')})
    return rows


def fit(rows):
    k = len(rows[0]['x'])
    a = [[sum(r['x'][i] * r['x'][j] for r in rows) + (1e-3 if i == j else 0) for j in range(k)] for i in range(k)]
    return solve(a, [sum(r['x'][i] * r['y'] for r in rows) for i in range(k)])


def front_cut(w, share, n=200000):
    s = sorted(sum(w[v - 1] for v in random.sample(range(1, 36), 5)) for _ in range(n))
    return s[int(n * share)]


def validate(rows):
    """滚动验证：每 25 期用之前 WINDOW 期重训，看开奖号的预测人气与二等奖奖金的关系"""
    out = []
    for i in range(WINDOW, len(rows)):
        if (i - WINDOW) % 25 == 0:
            w = fit(rows[i - WINDOW:i])
            cuts = {s: front_cut(w, s, 40000) for s in (0.05, 0.10, 0.20, 0.30)}
        r = rows[i]
        out.append((sum(w[v - 1] for v in r['f']), cuts, r))
    print(f'滚动验证 {out[0][2]["issue"]}~{out[-1][2]["issue"]} 共 {len(out)} 期（每期只用之前的数据）：')
    res = {}
    for s in (0.05, 0.10, 0.20, 0.30):
        cold = [r for sc, c, r in out if sc <= c[s]]
        rest = [r for sc, c, r in out if sc > c[s]]
        mc = statistics.median(r['m2'] for r in cold if r['m2'])
        mr = statistics.median(r['m2'] for r in rest if r['m2'])
        crowd = math.exp(statistics.mean(r['y'] for r in cold) - statistics.mean(r['y'] for r in rest))
        res[s] = round(mc / mr, 2)
        print(f'  前区最冷 {s:.0%}：{len(cold)} 期开奖号落在其中，4+1 中奖人数是其余的 {crowd:.2f} 倍，'
              f'二等奖单注中位 {mc:,.0f} 元 vs 其余 {mr:,.0f} 元（×{mc / mr:.2f}）')
    return res, len(out)


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--data')
    a = ap.parse_args()
    random.seed(7)
    rows = load(a.data)
    res, n = validate(rows)
    w = fit(rows[-WINDOW:])
    out = {'issue': rows[-1]['issue'], 'date': rows[-1]['date'], 'share': SHARE,
           'front': w[:35], 'back': w[35:47], 'cut': front_cut(w, SHARE),
           'study': {'secondPrizeRatio': res[SHARE], 'draws': n}}
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'miniprogram', 'dlt_model.js')
    with open(path, 'w', encoding='utf-8') as f:
        f.write('// 由 tools/dlt.py 生成，勿手改\nmodule.exports = ' + json.dumps(out) + '\n')
    order = sorted(range(35), key=lambda i: w[i])
    print(f'模型：截至 {out["issue"]}；最冷前区 {[i + 1 for i in order[:8]]}，最热 {[i + 1 for i in order[-8:]]}')
    print(f'→ {os.path.normpath(path)}')
