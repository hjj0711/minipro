"""把 SA 结果（out/tpl/dlt_k{k}_s0.3_seed*.json）里每个 k 最好的一组写成 miniprogram/dlt_templates.js。
每组模板：全部前区都在人气最低 30%（按 miniprogram/dlt_model.js），精确 P(≥1 注中奖) 由 core.dlt_any_count 全枚举算出。
用法：DLT_MODEL=../../miniprogram/dlt_model.js python gen_dlt_templates.py <SA 结果目录>
SA：DLT_MODEL=... SA_OUT=<目录> python dlt_opt.py <k> 0.3 <seed> <iters>"""
import glob, json, math, os, sys
import numpy as np
import core, dlt_opt

HERE = os.path.dirname(os.path.abspath(__file__))
src = sys.argv[1]
W = dlt_opt.M['front']
srt = np.sort(dlt_opt.FS)
SHARE = 0.3
cut = float(srt[math.ceil(SHARE * len(srt)) - 1])  # score <= cut  <=>  最冷 30%
seq = lambda f: ((((0.0 + W[f[0] - 1]) + W[f[1] - 1]) + W[f[2] - 1]) + W[f[3] - 1]) + W[f[4] - 1]
T = {}
for k in range(1, 21):
    runs = [json.load(open(f)) for f in glob.glob(os.path.join(src, f'dlt_k{k}_s{SHARE}_seed*.json'))]
    if not runs: continue
    best = max(runs, key=lambda d: (d['count'], -np.mean(d['q'])))
    batch = [(sorted(map(int, f)), sorted(map(int, b))) for f, b in best['batch']]
    cnt = core.dlt_any_count(batch)  # 重新精确计算
    assert all(seq(f) <= cut for f, _ in batch), k
    assert len({tuple(f) for f, _ in batch}) == k
    T[k] = dict(p=cnt / core.N_DLT, n=cnt, f=[f for f, _ in batch], b=[b for _, b in batch])
    print(k, cnt, '%.6f' % (cnt / core.N_DLT), 'runs', len(runs), 'distinct back pairs', len({tuple(b) for _, b in batch}))
out = dict(issue=dlt_opt.M['issue'], share=SHARE, cut=cut, N=core.N_DLT, t=T)
js = '// 由 tools/exact/gen_dlt_templates.py 生成，勿手改。大乐透 k 注最优模板（精确枚举 21,425,712 种开奖）\n' \
     '// p = 这 k 注至少中一注的精确概率；任意重标号（前区 35 个号互换、后区 12 个号互换）p 不变\n' \
     'module.exports = ' + json.dumps(out, separators=(',', ':')) + '\n'
open(os.path.join(HERE, '..', '..', 'miniprogram', 'dlt_templates.js'), 'w').write(js)
