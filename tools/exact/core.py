"""Exact calculators (enumerate every outcome) for 双色球 / 大乐透 batches, current prize rules.
ssq outcome space: C(33,6)*16 = 17,721,088 ; dlt: C(35,5)*C(12,2) = 21,425,712. All results are integer counts.
Ticket format: (front list 1-based, back list 1-based).
"""
import itertools, math
import numpy as np
from numba import njit

def combos(n, r):
    idx = np.array(list(itertools.combinations(range(n), r)), dtype=np.int8)
    mask = (np.int64(1) << idx.astype(np.int64)).sum(1)
    return idx, mask

def tomask(nums):
    return np.int64(sum(1 << (int(v) - 1) for v in nums))

R_IDX, R_MASK = combos(33, 6)     # 1,107,568
F_IDX, F_MASK = combos(35, 5)     # 324,632
P_IDX, P_MASK = combos(12, 2)     # 66
N_SSQ = len(R_MASK) * 16
N_DLT = len(F_MASK) * 66

# level tables [front hits][back hits] -> tier (0 = none). ssq: 福运奖 not modelled (inactive in data).
SSQ_LV = np.zeros((7, 2), np.int8)
for (a, b), l in {(6, 1): 1, (6, 0): 2, (5, 1): 3, (5, 0): 4, (4, 1): 4, (4, 0): 5, (3, 1): 5, (2, 1): 6, (1, 1): 6, (0, 1): 6}.items():
    SSQ_LV[a, b] = l
DLT_LV = np.zeros((6, 3), np.int8)
for (a, b), l in {(5, 2): 1, (5, 1): 2, (5, 0): 3, (4, 2): 3, (4, 1): 4, (4, 0): 5, (3, 2): 5, (3, 1): 6, (2, 2): 6,
                  (3, 0): 7, (2, 1): 7, (1, 2): 7, (0, 2): 7}.items():
    DLT_LV[a, b] = l
SSQ_FIXED = np.array([0, 0, 0, 3000, 200, 10, 5], float)
DLT_FIXED = np.array([0, 0, 0, 5000, 300, 150, 15, 5], float)

@njit(cache=True)
def _popc(x):
    c = 0
    while x:
        x &= x - 1
        c += 1
    return c

@njit(cache=True)
def _full(fmask_all, bmask_all, tf, tb, lv, ntier):
    """Enumerate all (front, back) outcomes. Returns any-count, #winning-tickets histogram, best-tier histogram,
    tier hit totals (summed over tickets)."""
    k = tf.shape[0]
    nwin = np.zeros(k + 1, np.int64)
    best = np.zeros(ntier + 1, np.int64)
    tiers = np.zeros(ntier + 1, np.int64)
    fh = np.zeros(k, np.int64)
    bh = np.zeros((bmask_all.shape[0], k), np.int64)
    for p in range(bmask_all.shape[0]):
        for i in range(k):
            bh[p, i] = _popc(bmask_all[p] & tb[i])
    for d in range(fmask_all.shape[0]):
        for i in range(k):
            fh[i] = _popc(fmask_all[d] & tf[i])
        for p in range(bmask_all.shape[0]):
            w = 0
            b = ntier + 1
            for i in range(k):
                t = lv[fh[i], bh[p, i]]
                if t > 0:
                    w += 1
                    tiers[t] += 1
                    if t < b:
                        b = t
            nwin[w] += 1
            if w == 0:
                best[0] += 1
            else:
                best[b] += 1
    return nwin, best, tiers

def masks(batch):
    return (np.array([tomask(f) for f, b in batch], np.int64), np.array([tomask(b) for f, b in batch], np.int64))

SSQ_BMASK = np.array([np.int64(1) << i for i in range(16)], np.int64)

def exact(game, batch):
    tf, tb = masks(batch)
    if game == 'ssq':
        nwin, best, tiers = _full(R_MASK, SSQ_BMASK, tf, tb, SSQ_LV, 6); N = N_SSQ; fixed = SSQ_FIXED
    else:
        nwin, best, tiers = _full(F_MASK, P_MASK, tf, tb, DLT_LV, 7); N = N_DLT; fixed = DLT_FIXED
    return dict(N=N, any=int(N - nwin[0]), p_any=(N - nwin[0]) / N, nwin=nwin.tolist(), best=best.tolist(),
                tiers=tiers.tolist(), fixed_ev=float((tiers * fixed).sum()) / N)

# ---------- fast P(>=1) objectives ----------
@njit(cache=True)
def _ssq_red_uncovered(rmask, tf):
    """#red outcomes D with |D ∩ T_i| <= 3 for all i."""
    c = 0
    for d in range(rmask.shape[0]):
        ok = True
        for i in range(tf.shape[0]):
            if _popc(rmask[d] & tf[i]) >= 4:
                ok = False
                break
        if ok:
            c += 1
    return c

def ssq_any_count(batch):
    """Exact #outcomes with >=1 prize via the decomposition P(no) = (16-|blues|)/16 * P_red(all <=3)."""
    tf, tb = masks(batch)
    nb = len(set(int(x) for x in tb))
    unc = _ssq_red_uncovered(R_MASK, tf)
    return N_SSQ - (16 - nb) * unc

@njit(cache=True)
def _dlt_cover_counts(fmask, tf, pmask, tb):
    """For each back pair P: #fronts D such that some ticket wins. Returns array (66,)."""
    k = tf.shape[0]
    npairs = pmask.shape[0]
    s1 = np.zeros(npairs, np.int64)  # tickets sharing exactly one back number with P (need >=2 front hits)
    s0 = np.zeros(npairs, np.int64)  # sharing none (need >=3)
    full = np.zeros(npairs, np.bool_)
    for p in range(npairs):
        for i in range(k):
            c = _popc(pmask[p] & tb[i])
            if c == 2:
                full[p] = True
            elif c == 1:
                s1[p] |= np.int64(1) << i
            else:
                s0[p] |= np.int64(1) << i
    cov = np.zeros(npairs, np.int64)
    for d in range(fmask.shape[0]):
        h2 = np.int64(0); h3 = np.int64(0)
        for i in range(k):
            c = _popc(fmask[d] & tf[i])
            if c >= 2:
                h2 |= np.int64(1) << i
                if c >= 3:
                    h3 |= np.int64(1) << i
        if h2 == 0:
            continue
        for p in range(npairs):
            if (h2 & s1[p]) != 0 or (h3 & s0[p]) != 0:
                cov[p] += 1
    nf = fmask.shape[0]
    for p in range(npairs):
        if full[p]:
            cov[p] = nf
    return cov

def dlt_any_count(batch):
    tf, tb = masks(batch)
    return int(_dlt_cover_counts(F_MASK, tf, P_MASK, tb).sum())

def p_any(game, batch):
    return ssq_any_count(batch) / N_SSQ if game == 'ssq' else dlt_any_count(batch) / N_DLT

# ---------- exact random baselines (independent uniform tickets: given the draw each ticket wins w.p. p) ----------
def tier_probs(game):
    c = math.comb
    lv = SSQ_LV if game == 'ssq' else DLT_LV
    p = np.zeros(lv.max() + 1)
    for a in range(lv.shape[0]):
        for b in range(lv.shape[1]):
            if lv[a, b] == 0:
                continue
            if game == 'ssq':
                pf = c(6, a) * c(27, 6 - a) / c(33, 6); pb = 1 / 16 if b else 15 / 16
            else:
                pf = c(5, a) * c(30, 5 - a) / c(35, 5); pb = c(2, b) * c(10, 2 - b) / c(12, 2)
            p[lv[a, b]] += pf * pb
    p[0] = 1 - p[1:].sum()
    return p

def random_exact(game, k):
    p = tier_probs(game); w = 1 - p[0]
    nwin = [math.comb(k, j) * w ** j * (1 - w) ** (k - j) for j in range(k + 1)]
    cum = np.cumsum(p[1:])  # P(ticket tier <= l)
    best = [(1 - w) ** k] + [(1 - (cum[l - 2] if l > 1 else 0)) ** k - (1 - cum[l - 1]) ** k for l in range(1, len(p))]
    fixed = SSQ_FIXED if game == 'ssq' else DLT_FIXED
    return dict(p_any=1 - (1 - w) ** k, nwin=nwin, best=best, fixed_ev=k * float((p * fixed[:len(p)]).sum()))
