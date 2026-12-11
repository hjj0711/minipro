"""对小程序 JS 出的每一批算精确 P(≥1 注中奖)：双色球和理论最优 P*(k) 比，大乐透和模板值比。
用法：node gen_batches.js 100 > /tmp/b.json && python verify_js.py /tmp/b.json"""
import json, sys
import numpy as np
import core
import os
TPL = json.loads(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'miniprogram', 'dlt_templates.js')).read().split('module.exports = ', 1)[1])
d = json.load(open(sys.argv[1]))
pstar = lambda k: 1.0 if k >= 16 else 1 - (16 - k) / 16 * (1 - k * 5428 / 1107568)
res = {}
for k, bs in d['ssq'].items():
    k = int(k)
    ps = np.array([core.p_any('ssq', [(f, b) for f, b in batch]) for batch in bs])
    worst = max(max(len(set(a[0]) & set(b[0])) for i, a in enumerate(batch) for b in batch[:i]) if k > 1 else 0 for batch in bs)
    ok = np.abs(ps - pstar(k)).max() < 1e-12
    res[f'ssq{k}'] = dict(p_mean=ps.mean(), p_min=ps.min(), pstar=pstar(k), all_optimal=bool(ok), max_pair_overlap=worst, ms=d['ms']['ssq'][str(k)])
    print('ssq', k, 'P*=%.6f mean=%.6f min=%.6f all=P*:%s max overlap=%d  %.2f ms' % (pstar(k), ps.mean(), ps.min(), ok, worst, d['ms']['ssq'][str(k)]))
for k, bs in d['dlt'].items():
    ps = np.array([core.p_any('dlt', [(f, b) for f, b in batch]) for batch in bs])
    t = TPL['t'].get(k)
    distinct = len({json.dumps(sorted(map(json.dumps, batch))) for batch in bs})
    ok = t is not None and np.abs(ps - t['p']).max() < 1e-12
    res[f'dlt{k}'] = dict(p_mean=ps.mean(), p_min=ps.min(), tpl=t and t['p'], all_equal=bool(ok), distinct=distinct, n=len(bs), ms=d['ms']['dlt'][k])
    print('dlt', k, 'tpl=%s mean=%.6f min=%.6f all=tpl:%s distinct %d/%d  %.2f ms' % (t and '%.6f' % t['p'], ps.mean(), ps.min(), ok, distinct, len(bs), d['ms']['dlt'][k]))
json.dump(res, open(sys.argv[1] + '.verify.json', 'w'), indent=1)
