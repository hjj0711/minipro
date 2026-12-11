"""Simulated annealing on the EXACT objective (#outcomes with >=1 prize, out of 21,425,712) for 大乐透 batches.
Optional constraint: every front must lie in the coldest `share` of all C(35,5) fronts (popularity model
miniprogram/dlt_model.js); colder fronts used as a tiny tie-break (1e-5 in probability per unit of mean quantile).
usage: python dlt_opt.py <k> <share> <seed> <iters>"""
import json, math, os, random, re, sys, time
import numpy as np
import core

N = core.N_DLT
HERE = os.path.dirname(os.path.abspath(__file__))
M = json.loads(re.search(r'module.exports = (.*)\n', open(os.environ.get('DLT_MODEL', os.path.join(HERE, '..', '..', 'miniprogram', 'dlt_model.js'))).read()).group(1))
_W = M['front']
FS = np.array([((((0.0 + _W[a]) + _W[b]) + _W[c]) + _W[d]) + _W[e] for a, b, c, d, e in core.F_IDX.astype(int).tolist()])  # sequential sum, same order as JS reduce
order = np.argsort(FS, kind='stable')
Q = np.empty(len(FS)); Q[order] = np.arange(len(FS)) / len(FS)          # exact popularity quantile of each front
IDX = {int(m): i for i, m in enumerate(core.F_MASK)}

def q_of(front):
    return Q[IDX[int(core.tomask(front))]]

def score(batch, share):
    c = core.dlt_any_count(batch)
    qs = [q_of(f) for f, b in batch]
    return c / N - 1e-5 * float(np.mean(qs)), c

def init(k, share, rng):
    # greedy spread start: fronts from allowed set minimising number reuse; back pairs spread
    allowed = np.nonzero(Q < share)[0]
    used = np.zeros(36); batch = []
    for i in range(k):
        cand = [[int(x) + 1 for x in core.F_IDX[rng.choice(allowed)]] for _ in range(200)]
        f = min(cand, key=lambda f: sum(used[x] for x in f))
        for x in f: used[x] += 1
        batch.append([sorted(f), None])
    usedb = np.zeros(13); pairs = []
    for i in range(k):
        cand = [sorted(rng.sample(range(1, 13), 2)) for _ in range(100)]
        cand = [p for p in cand if p not in pairs] or cand
        p = min(cand, key=lambda p: usedb[p[0]] + usedb[p[1]])
        usedb[p[0]] += 1; usedb[p[1]] += 1; pairs.append(p)
        batch[i][1] = p
    return [(f, b) for f, b in batch]

def neighbour(batch, share, rng):
    b = [(list(f), list(p)) for f, p in batch]
    i = rng.randrange(len(b))
    for _ in range(100):
        if rng.random() < 0.65:
            f = b[i][0][:]
            f.remove(rng.choice(f)); f.append(rng.choice([x for x in range(1, 36) if x not in f])); f.sort()
            if q_of(f) < share:
                b[i] = (f, b[i][1]); return b
        else:
            p = b[i][1][:]
            p.remove(rng.choice(p)); p.append(rng.choice([x for x in range(1, 13) if x not in p])); p.sort()
            b[i] = (b[i][0], p); return b
    return b

def sa(k, share, seed, iters, T0=2e-3, T1=2e-6):
    rng = random.Random(seed)
    cur = init(k, share, rng); cs, cc = score(cur, share)
    best, bs, bc = cur, cs, cc
    t0 = time.time()
    for it in range(iters):
        T = T0 * (T1 / T0) ** (it / iters)
        nb = neighbour(cur, share, rng); ns, nc = score(nb, share)
        if ns >= cs or rng.random() < math.exp((ns - cs) / T):
            cur, cs, cc = nb, ns, nc
            if cs > bs:
                best, bs, bc = cur, cs, cc
    return dict(k=k, share=share, seed=seed, iters=iters, count=int(bc), p_any=bc / N, batch=best,
                q=[float(q_of(f)) for f, b in best], secs=round(time.time() - t0, 1))

if __name__ == '__main__':
    k, share, seed, iters = int(sys.argv[1]), float(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4])
    r = sa(k, share, seed, iters)
    os.makedirs(os.path.join(HERE, 'out', 'sa'), exist_ok=True)
    od = os.environ.get('SA_OUT', os.path.join(HERE, 'out', 'sa')); os.makedirs(od, exist_ok=True)
    json.dump(r, open(os.path.join(od, f'dlt_k{k}_s{share}_seed{seed}.json'), 'w'))
    print(k, share, seed, 'p_any %.6f' % r['p_any'], 'mean q %.3f' % np.mean(r['q']), r['secs'], 's')
