"""对比号码人气模型。输入为后端分页开奖 JSON，训练和验证均不需要用户票据。"""
import argparse
import json
import math
import sys
from pathlib import Path

import numpy as np


def samples(folder, game):
    rows = {}
    for file in folder.glob(game + '-*.json'):
        for d in json.loads(file.read_text())['data']:
            if game == 'dlt' and d['issue'] < '19019':
                continue
            rows[d['issue']] = d
    if len(rows) < 1101:
        raise ValueError(game + ': 需要连续 1101 期数据')
    history = [rows[k] for k in sorted(rows)[-1101:]]
    for prev, d in zip(history, history[1:]):
        if d['issue'][:-3] == prev['issue'][:-3] and int(d['issue']) != int(prev['issue']) + 1:
            raise ValueError('缺失期号：' + prev['issue'])
        count = {p['level']: p['count'] for p in d['prizes']}
        # 双色球四等奖为红球人气的代理变量；大乐透只取 4+1，不混入其他奖级。
        level = 5 if game == 'dlt' and d['issue'] < '26014' else 4
        yield d, prev, math.log((count[level] + .5) * 1e6 / d['sales'])


def features(game, d, prev, extended):
    key = 'redBalls' if game == 'ssq' else 'frontBalls'
    front = sorted(map(int, d[key]))
    top = 33 if game == 'ssq' else 35
    x = [int(i in front) for i in range(1, top + 1)]
    if game == 'dlt':
        back = set(map(int, d['backBalls']))
        x.extend(int(i in back) for i in range(1, 13))
    if game == 'ssq' or extended:
        x.append(len(set(front) & set(map(int, prev[key]))))
    if extended:
        gaps = [b - a for a, b in zip(front, front[1:])]
        x.extend([gaps.count(1), max(gaps), front[-1] - front[0],
                  len(front) - len({v % 10 for v in front}),
                  abs(sum(v % 2 for v in front) - len(front) / 2),
                  abs(sum(front) - len(front) * (top + 1) / 2)])
    return x


def fit(x, y, extended):
    # 标准化参数也只能来自训练集；旧模型保持原工具的 1e-3 岭系数。
    scale = np.maximum(x.std(axis=0), 1e-8) if extended else 1
    centered = (x - x.mean(axis=0)) / scale
    penalty = 20 if extended else .001
    w = np.linalg.solve(centered.T @ centered + penalty * np.eye(x.shape[1]), centered.T @ (y - y.mean())) / scale
    return w, y.mean() - x.mean(axis=0) @ w


def rank(values):
    ordered = np.sort(values)
    return (np.searchsorted(ordered, values, 'left') + np.searchsorted(ordered, values, 'right')) / 2


def rolling(game, rows):
    """For draw i, fit only the 500 observations ending at i - 1."""
    extended = game == 'dlt'
    x, y, models = [], [], []
    for prev, d in zip(rows, rows[1:]):
        if len(x) >= 500:
            weights, _ = fit(np.array(x[-500:], dtype=float), np.array(y[-500:]), extended)
            model = {'issue': prev['issue'], 'weights': weights.round(10).tolist()}
            if not extended:
                model['repeat'] = model['weights'].pop()
            models.append(model)
        x.append(features(game, d, prev, extended))
        level = 5 if extended and d['issue'] < '26014' else 4
        count = next(p['count'] for p in d['prizes'] if p['level'] == level)
        y.append(math.log((count + .5) * 1e6 / d['sales']))
    return models


def compare(folder, game):
    data = list(samples(folder, game))
    y = np.array([target for _, _, target in data])
    predictions = []
    for extended in (False, True):
        x = np.array([features(game, d, prev, extended) for d, prev, _ in data], dtype=float)
        preds = []
        for i in range(500, len(data), 25):
            w, bias = fit(x[i-500:i], y[i-500:i], extended)
            preds.extend(x[i:i+25] @ w + bias)
        predictions.append(np.array(preds))
    passed = True
    for start, end in [(0, 400), (400, 600)]:
        observed = y[500+start:500+end]
        old, new = (np.sqrt(np.mean((p[start:end] - observed) ** 2)) for p in predictions)
        rho = [np.corrcoef(rank(p[start:end]), rank(observed))[0, 1] for p in predictions]
        print(game, data[500+start][0]['issue'], data[499+end][0]['issue'],
              f'log RMSE {old:.5f} -> {new:.5f} ({new/old-1:+.2%})',
              f'Spearman {rho[0]:.4f} -> {rho[1]:.4f}')
        passed &= new < old
    if not passed:
        print(game, '维持原模型')
        return None
    w, _ = fit(x[-500:], y[-500:], True)
    last = data[-1][0]
    return {'issue': last['issue'], 'previous': list(map(int, last['frontBalls' if game == 'dlt' else 'redBalls'])),
            'weights': w.round(10).tolist()}


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('folder', type=Path, nargs='?')
    cli.add_argument('--rolling', choices=['ssq', 'dlt'])
    cli.add_argument('--write-dlt', action='store_true')
    args = cli.parse_args()
    if args.rolling:
        print(json.dumps(rolling(args.rolling, json.load(sys.stdin)), allow_nan=False))
        sys.exit()
    if not args.folder:
        cli.error('需要给出数据目录或使用 --rolling')
    models = {g: compare(args.folder, g) for g in ['ssq', 'dlt']}
    if args.write_dlt:
        if not models['dlt']:
            raise ValueError('大乐透未通过验证，不更新')
        out = Path(__file__).resolve().parents[1] / 'miniprogram' / 'dlt_crowd.js'
        out.write_text('// 由 tools/crowd.py 生成，仅用于人气排序\nmodule.exports = ' + json.dumps(models['dlt']) + '\n')
