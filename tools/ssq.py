#!/usr/bin/env python3
"""双色球：历史人气模型研究工具。小程序实际策略请用 node tools/backtest.js 回测。

开奖是均匀随机的，任何算法的单注中奖概率都一样。本算法只优化两件可验证的事：
  1. 中奖时分到更多钱：用历史四等奖中奖人数，学出每组红球有多少人买
     （33 个号码 + 与上期重号个数），只出最冷门的 5% 组合；蓝球随机错开。
     参数来自 study.py 的 362 组配置搜索，2010-2019 选出、2020 年后留出数据确认。
  2. 每期至少中一注的概率更高：同一期的多注蓝球互不重复。
回测时每期只用之前的数据训练（每 50 期重训一次），不偷看结果。

用法：
  python3 ssq.py model       训练并写入 ../miniprogram/model.js（小程序用）
  python3 ssq.py backtest [--draws 1000] [--per 10] [--repeat 10] [--seed 1]
  python3 ssq.py gen [-n 10]
  --data ssq.json  用本地数据，不给则从 GitHub 下载
"""
import argparse
import csv
import json
import math
import os
import random
import statistics
import urllib.request
from collections import Counter

URL = 'https://raw.githubusercontent.com/terry2010/china-lottery-caipiao-data/HEAD/data/ssq.json'
LEVEL = {(6, True): 1, (6, False): 2, (5, True): 3, (5, False): 4, (4, True): 4, (4, False): 5, (3, True): 5}
NAMES = {1: '一等', 2: '二等', 3: '三等', 4: '四等', 5: '五等', 6: '六等'}
WINDOW, RETRAIN, COLD_SHARE = 500, 50, 0.05

P_RED = [math.comb(6, k) * math.comb(27, 6 - k) / math.comb(33, 6) for k in range(7)]
P_LEVEL = {1: P_RED[6] / 16, 2: P_RED[6] * 15 / 16, 3: P_RED[5] / 16, 4: P_RED[5] * 15 / 16 + P_RED[4] / 16,
           5: P_RED[4] * 15 / 16 + P_RED[3] / 16, 6: sum(P_RED[:3]) / 16}


def load(path):
    raw = open(path, 'rb').read() if path else urllib.request.urlopen(URL, timeout=60).read()
    rows = sorted(json.loads(raw)['data'], key=lambda d: d['issue'])
    return [{'issue': d['issue'], 'date': d['date'], 'red': sorted(int(x) for x in d['front']), 'blue': int(d['back'][0]),
             'tickets': d['sales'] / 2, 'count': {p['level']: p['count'] for p in d['prizes']},
             'money': {p['level']: p['money'] for p in d['prizes']}} for d in rows]


def level(red, blue, draw):
    hit_blue = blue == draw['blue']
    return LEVEL.get((len(set(red) & set(draw['red'])), hit_blue), 6 if hit_blue else 0)


# ---- 最优算法 ----

def solve(a, b):
    """Gauss-Jordan elimination with partial pivoting."""
    n = len(a)
    m = [row[:] + [v] for row, v in zip(a, b)]
    for c in range(n):
        p = max(range(c, n), key=lambda r: abs(m[r][c]))
        m[c], m[p] = m[p], m[c]
        for r in range(n):
            if r != c:
                f = m[r][c] / m[c][c]
                m[r] = [x - f * y for x, y in zip(m[r], m[c])]
    return [m[i][n] / m[i][i] for i in range(n)]


def train(history):
    """Learns crowd preference from the last WINDOW draws: (red weights, repeat weight, blues coldest first)."""
    pairs = list(zip(history, history[1:]))[-WINDOW:]
    xs = [[int(n in d['red']) for n in range(1, 34)] + [len(set(d['red']) & set(prev['red'])), 1] for prev, d in pairs]
    # Crowded combination = more 四等 winners than uniform picking would give.
    ys = [math.log((d['count'][4] + .5) / (d['tickets'] * P_LEVEL[4])) for _, d in pairs]
    k = len(xs[0])
    # Tiny ridge term: the 33 indicators always sum to 6, so they are collinear with the intercept.
    a = [[sum(x[i] * x[j] for x in xs) + (1e-3 if i == j else 0) for j in range(k)] for i in range(k)]
    w = solve(a, [sum(x[i] * y for x, y in zip(xs, ys)) for i in range(k)])

    blue_logs = {}
    for _, d in pairs:
        blue_logs.setdefault(d['blue'], []).append(math.log((d['count'][6] + .5) / (d['tickets'] * P_LEVEL[6])))
    blues = sorted(range(1, 17), key=lambda b: statistics.mean(blue_logs.get(b, [0])))
    return w[:33], w[33], blues


def scorer(model, prev_red, samples=5000):
    """Popularity score of a red set, and the cut below which a set is in the coldest COLD_SHARE."""
    weights, w_repeat, _ = model
    prev = set(prev_red)
    score = lambda red: sum(weights[n - 1] for n in red) + w_repeat * len(prev & set(red))  # noqa: E731
    cut = sorted(score(random.sample(range(1, 34), 6)) for _ in range(samples))[int(samples * COLD_SHARE)]
    return score, cut


def picker(model, prev_red):
    blues = model[2]
    score, cut = scorer(model, prev_red)

    def pick_set(k):
        reds = []
        while len(reds) < k:
            red = sorted(random.sample(range(1, 34), 6))
            if score(red) <= cut:
                reds.append(red)
        order = random.sample(blues, len(blues))
        return list(zip(reds, (order * (k // 16 + 1))[:k]))
    return pick_set


def optimal_makers(draws, n):
    out = []
    for i in range(len(draws) - n, len(draws)):
        if (i - len(draws) + n) % RETRAIN == 0:
            model = train(draws[:i])
        out.append(picker(model, draws[i - 1]['red']))
    return out


# ---- 对照：纯随机 ----

def random_set(k):
    out = {}
    while len(out) < k:
        red, blue = sorted(random.sample(range(1, 34), 6)), random.randint(1, 16)
        out[(*red, blue)] = (red, blue)
    return list(out.values())


# ---- 回测 ----

def play(makers, targets, per):
    return [(d, red, blue, level(red, blue, d)) for make, d in zip(makers, targets) for red, blue in make(per)]


def summarize(rows, per):
    levels = Counter(lv for *_, lv in rows if lv)
    money = sum(d['money'][lv] for d, *_, lv in rows if lv)
    hits = statistics.mean(len(set(red) & set(d['red'])) for d, red, _, _ in rows)
    draw_hit = statistics.mean(any(r[3] for r in rows[i:i + per]) for i in range(0, len(rows), per))
    return levels, money, hits, draw_hit


def fmt(red, blue):
    return ' '.join(f'{n:02d}' for n in red) + f' + {blue:02d}'


def backtest(draws, n, per, repeat, out):
    targets = draws[-n:]
    strategies = {'最优版': optimal_makers(draws, n), '纯随机': [random_set] * n}
    cost = 2 * n * per

    rows = play(strategies['最优版'], targets, per)
    levels, money, hits, draw_hit = summarize(rows, per)
    print(f'回测 {targets[0]["issue"]} ~ {targets[-1]["issue"]}，每期 {per} 注，共 {n * per} 注，成本 {cost} 元')
    print('本次最优版出码：' + '  '.join(f'{NAMES[lv]} {levels[lv]}' for lv in NAMES)
          + f'  | 奖金 {money} 元，回报率 {money / cost:.0%}，每期至少中一注 {draw_hit:.0%}')
    for d, red, blue, lv in rows:
        if 0 < lv <= 4:
            print(f'  {NAMES[lv]}奖 {d["issue"]}：出码 {fmt(red, blue)}  开奖 {fmt(d["red"], d["blue"])}  奖金 {d["money"][lv]:,}')
    with open(out, 'w', newline='', encoding='utf-8-sig') as f:
        w = csv.writer(f)
        w.writerow(['期号', '出码', '开奖号码', '中红', '中蓝', '奖级', '奖金'])
        for d, red, blue, lv in rows:
            w.writerow([d['issue'], fmt(red, blue), fmt(d['red'], d['blue']), len(set(red) & set(d['red'])),
                        int(blue == d['blue']), NAMES.get(lv, ''), d['money'][lv] if lv else 0])
    print(f'{n * per} 注明细已写入 {out}')

    k = n * per * repeat
    big_red = P_RED[4] + P_RED[5] + P_RED[6]
    print(f'\n各重复 {repeat} 次（每种共 {k:,} 注）：')
    print('          红球均中  每期至少中一注' + ''.join(f'{NAMES[lv]:>8}' for lv in NAMES) + '   回报率(含运气)')
    print(f'  理论     1.0909  随机{1 - (1 - sum(P_LEVEL.values())) ** per:.1%}/最优'
          f'{min(per, 16) / 16 + (1 - min(per, 16) / 16) * (1 - (1 - big_red) ** per):.1%}'
          + ''.join(f'{k * P_LEVEL[lv]:10.1f}' for lv in NAMES))
    for name, makers in strategies.items():
        runs = [play(makers, targets, per) for _ in range(repeat)]
        stats = [summarize(r, per) for r in runs]
        total = sum((s[0] for s in stats), Counter())
        print(f'  {name}   {statistics.mean(s[2] for s in stats):.4f}  {statistics.mean(s[3] for s in stats):>13.1%}'
              + ''.join(f'{total[lv]:10d}' for lv in NAMES)
              + f'   {statistics.mean(s[1] for s in stats) / cost:.0%}')
    print('一、二等奖太稀有，回测奖金主要看运气；长期回报率请看 study.py 的估算。')


def check():
    d = {'red': [1, 2, 3, 4, 5, 6], 'blue': 7}
    cases = [([1, 2, 3, 4, 5, 6], 7, 1), ([1, 2, 3, 4, 5, 6], 8, 2), ([1, 2, 3, 4, 5, 9], 7, 3),
             ([1, 2, 3, 4, 5, 9], 8, 4), ([1, 2, 3, 4, 9, 10], 7, 4), ([1, 2, 3, 4, 9, 10], 8, 5),
             ([1, 2, 3, 9, 10, 11], 7, 5), ([9, 10, 11, 12, 13, 14], 7, 6), ([1, 2, 3, 9, 10, 11], 8, 0)]
    for red, blue, want in cases:
        assert level(red, blue, d) == want, (red, blue, want)
    assert [round(v, 6) for v in solve([[2, 1], [1, 3]], [3, 5])] == [0.8, 1.4]
    tickets = picker(([0] * 33, 0, list(range(16, 0, -1))), [1, 2, 3, 4, 5, 6])(10)
    assert len({b for _, b in tickets}) == 10 and all(1 <= b <= 16 for _, b in tickets)


if __name__ == '__main__':
    check()
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['backtest', 'gen', 'model'])
    ap.add_argument('--data')
    ap.add_argument('--seed', type=int)
    ap.add_argument('-n', type=int, default=10, help='gen: 出几注')
    ap.add_argument('--draws', type=int, default=1000)
    ap.add_argument('--per', type=int, default=10)
    ap.add_argument('--repeat', type=int, default=10)
    ap.add_argument('--out', default='ssq_backtest.csv')
    a = ap.parse_args()
    random.seed(a.seed)
    draws = load(a.data)
    if a.cmd == 'model':
        model = train(draws)
        _, cut = scorer(model, draws[-1]['red'], samples=200000)
        out = {'issue': draws[-1]['issue'], 'date': draws[-1]['date'], 'weights': model[0],
               'repeat': model[1], 'blues': model[2], 'prevRed': draws[-1]['red'], 'cut': cut, 'share': COLD_SHARE}
        path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'miniprogram', 'model.js')
        with open(path, 'w', encoding='utf-8') as f:
            f.write('// 由 tools/ssq.py model 生成，勿手改\nmodule.exports = ' + json.dumps(out) + '\n')
        print(f'模型已更新：截至 {out["issue"]} 期（{out["date"]}）→ {os.path.normpath(path)}')
    elif a.cmd == 'gen':
        print(f'基于截至 {draws[-1]["issue"]} 期的数据，为下一期出 {a.n} 注（最冷门 5% 组合、蓝球随机错开）：')
        for red, blue in picker(train(draws), draws[-1]['red'])(a.n):
            print(' ', fmt(red, blue))
    else:
        backtest(draws, a.draws, a.per, a.repeat, a.out)
