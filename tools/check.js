// node tools/check.js — 小程序逻辑自检（第 3 部分会联网拉真实开奖数据）
const assert = require('assert')
const { pick, score, sample6, withPrev, model } = require('../miniprogram/ssq.js')
const G = require('../miniprogram/games.js')
const D = require('../miniprogram/draws.js')

// 1. 双色球冷门算法：JS 打分必须和 Python 训练时一致，随机组合里约 5% 落在 cut 以下
const coldShare = m => { let k = 0; for (let i = 0; i < 100000; i++) k += score(sample6(), m) <= m.cut; return k / 1e5 }
assert(Math.abs(coldShare(model) - 0.05) < 0.004, '冷门比例')
const live = withPrev([1, 2, 3, 4, 5, 6])
assert(live.cut !== model.cut && Math.abs(coldShare(live) - 0.05) < 0.004, '换上期号后重算的冷门线')
const t16 = pick(16)
assert.deepStrictEqual(t16.map(x => x.blue), model.blues) // 16 注覆盖全部蓝球，冷门优先
for (const { red } of t16) assert(red.length === 6 && red.every((n, i) => n >= 1 && n <= 33 && (!i || n > red[i - 1])))

// 1b. 双色球「两两交集 ≤1」：k ≤ 16 时每批任意两注红球最多共用 1 个号、蓝球不重复 → 至少中一注的概率 = 理论最大 P*(k)
//     （精确值由 tools/exact/verify_js.py 全枚举验证）；红球冷门：先在最冷 5%，不够才逐级放宽
{
  const { cuts } = require('../miniprogram/ssq.js')
  const cut = cuts(model)
  assert(cut.length === 5 && cut[0] === model.cut && cut[1] <= cut[2] && cut[2] <= cut[3] && cut[4] === Infinity, '冷门线逐级放宽')
  const overlap = (a, b) => a.filter(x => b.indexOf(x) >= 0).length
  const lvl = [0, 0, 0, 0, 0]
  let n = 0
  for (let k = 1; k <= 16; k++) {
    for (let r = 0; r < 40; r++) {
      const ts = pick(k)
      assert.strictEqual(ts.length, k)
      assert.strictEqual(new Set(ts.map(t => t.blue)).size, k, '双色球蓝球不重复 k=' + k)
      assert.strictEqual(new Set(ts.map(t => t.red.join())).size, k, '双色球红球组合不重复 k=' + k)
      for (let i = 0; i < k; i++) for (let j = 0; j < i; j++) assert(overlap(ts[i].red, ts[j].red) <= 1, `双色球 k=${k} 两注共用 ≥2 个红球：${ts[i].red} / ${ts[j].red}`)
      if (k === 10) ts.forEach(t => { n++; lvl[cut.findIndex(c => score(t.red, model) <= c)]++ })
    }
  }
  assert(lvl[0] / n > 0.3 && (lvl[0] + lvl[1] + lvl[2]) / n > 0.6, '10 注里大部分仍在最冷 20%：' + lvl)
  console.log('双色球 10 注冷门级别分布（≤5% / ≤10% / ≤20% / ≤40% / 其余）：', lvl.map(x => (x / n * 100).toFixed(1) + '%').join(' / '))
  // P*(k) 公式本身：k=5 → 0.329347，k=10 → 0.643378，k=16 → 1
  const pstar = k => (k >= 16 ? 1 : 1 - (16 - k) / 16 * (1 - k * 5428 / 1107568))
  assert(Math.abs(pstar(5) - 0.329347) < 1e-6 && Math.abs(pstar(10) - 0.643378) < 1e-6 && pstar(16) === 1)
  // 末位分布：k=10 时每注最大的红球（末位）是 32 / 33 的比例
  const last = {}
  let tk = 0
  for (let r = 0; r < 500; r++) pick(10).forEach(t => { tk++; const x = t.red[5]; last[x] = (last[x] || 0) + 1 })
  console.log('双色球 10 注末位：32 占 ' + ((last[32] || 0) / tk * 100).toFixed(1) + '%，33 占 ' + ((last[33] || 0) / tk * 100).toFixed(1) + '%')
  // 纯随机 6 个号末位是 32/33 的概率 = 1 − C(31,6)/C(33,6) ≈ 33.5%；冷门号本身偏 32/33，所以会高一些，但不能扎堆（旧算法约 76%、main 约 85%）
  assert(((last[32] || 0) + (last[33] || 0)) / tk < 0.7, '末位不能大多是 32/33')
  // 速度
  for (const k of [5, 10, 16]) {
    const t0 = Date.now()
    for (let r = 0; r < 50; r++) pick(k)
    const ms = (Date.now() - t0) / 50
    console.log(`双色球 pick(${k})：${ms.toFixed(2)} ms`)
    assert(ms < 40, `双色球 pick(${k}) 太慢：${ms}ms`)
  }
}

// 各彩种出码：号码格式、同批不重复
for (const id of G.IDS) {
  const g = G.GAMES[id]
  const ts = g.pick(16, null)
  assert.strictEqual(ts.length, 16, id)
  for (const t of ts) {
    assert(t.red.length === g.front && t.blue.length === g.back, id + ' 注长度')
    const nums = t.red.concat(t.blue)
    if (g.kind === 'balls') assert(t.red.every((n, i) => /^\d\d$/.test(n) && +n >= 1 && +n <= g.pool[0] && (!i || n > t.red[i - 1])), id + ' 前区 ' + t.red)
    else assert(t.red.every(n => /^\d$/.test(n)) && t.blue.every(n => +n >= 0 && +n < 15), id + ' 数字 ' + nums)
  }
  if (g.back) assert.strictEqual(new Set(ts.map(t => t.blue.join())).size, Math.min(16, id === 'qxc' ? 15 : 16), id + ' 同批后区不重复')
}

// 奖级表：条件覆盖规则表里每个奖级、金额用当期公告、没公布用规则金额 / 浮动
{
  for (const id of G.IDS) {
    const g = G.GAMES[id]
    const t = G.prizeTable(id, { prizes: [] })
    const lv = [...new Set(Object.values(g.levels))].sort((a, b) => a - b)
    assert.deepStrictEqual(t.rows.map(r => r.level), lv, id + ' 奖级齐全')
    const conds = t.rows.flatMap(r => (id === 'plw' ? ['5+0'] : r.cond.split('、')))
    assert.deepStrictEqual(conds.sort(), Object.keys(g.levels).sort(), id + ' 中奖条件一条不漏、不重复')
    assert(!t.published && t.rows.every(r => r.count === '—'))
  }
  const ssqT = G.prizeTable('ssq', { prizes: [{ level: 1, money: 6003455, count: 15 }, { level: 4, money: 200, count: 137625 }, { level: 7, money: 5, count: 9 }] })
  assert.deepStrictEqual(ssqT.rows.map(r => [r.name, r.money, r.count]), [
    ['一等奖', '6,003,455 元', '15'], ['二等奖', '浮动', '—'], ['三等奖', '3,000 元', '—'], ['四等奖', '200 元', '137,625'],
    ['五等奖', '10 元', '—'], ['六等奖', '5 元', '—'], ['福运奖', '5 元', '9']])
  assert.strictEqual(ssqT.rows[6].cond, '按当期公告', '规则表里没有的奖级（福运奖）')
  assert.strictEqual(G.prizeTable('qxc', { prizes: [{ level: 1, money: 0, count: 0 }] }).rows[0].money, '本期无人中')
  assert.strictEqual(G.prizeTable('dlt', { prizes: [{ level: 3, money: 6666, count: 2322 }] }).rows[2].money, '6,666 元', '大乐透上调期用公告金额')
  assert.strictEqual(G.prizeTable('dlt', { old: true, prizes: [] }).rows.length, 9, '旧规 9 级')
}

// 大乐透：1–20 注用最优模板 + 随机换号。每注前区在最冷 30%；同批前区、后区组合不重复；
// 换号保持结构：两两前区交集、后区对交集的分布和模板一模一样（→ 精确概率 = 模板 p，由 tools/exact/verify_js.py 全枚举验证）；每次出的不一样
{
  const DLT = require('../miniprogram/dlt_model.js')
  const TPL = require('../miniprogram/dlt_templates.js')
  const sc = f => f.reduce((a, n) => a + DLT.front[+n - 1], 0)
  const inter = (a, b) => a.filter(x => b.indexOf(x) >= 0).length
  const sig = (fs, bs) => { const o = []; for (let i = 0; i < fs.length; i++) for (let j = 0; j < i; j++) o.push(inter(fs[i], fs[j]) + ':' + inter(bs[i], bs[j])); return o.sort().join() }
  for (let k = 1; k <= 20; k++) {
    const T = TPL.t[k]
    assert(T && T.f.length === k && T.b.length === k && T.p > 0 && T.p < 1, '模板 k=' + k)
    if (k > 1) assert(T.p > TPL.t[k - 1].p, '模板概率随 k 递增')
    assert(T.f.every(f => sc(f) <= TPL.cut + 1e-9), '模板前区都在最冷 30% k=' + k)
    const want = sig(T.f, T.b)
    const seen = new Set()
    for (let r = 0; r < 30; r++) {
      const ts = G.GAMES.dlt.pick(k)
      assert.strictEqual(ts.length, k)
      assert(ts.every(t => t.red.length === 5 && t.blue.length === 2 && t.red.every((x, i) => /^\d\d$/.test(x) && +x >= 1 && +x <= 35 && (!i || +x > +t.red[i - 1])) && t.blue.every((x, i) => +x >= 1 && +x <= 12 && (!i || +x > +t.blue[i - 1]))), '大乐透格式')
      assert.strictEqual(new Set(ts.map(t => t.red.join())).size, k, '大乐透前区组合不重复 k=' + k)
      assert.strictEqual(new Set(ts.map(t => t.blue.join())).size, k, '大乐透后区组合不重复 k=' + k)
      assert(ts.every(t => sc(t.red) <= TPL.cut + 1e-9), '大乐透前区最冷 30% k=' + k)
      assert.strictEqual(sig(ts.map(t => t.red), ts.map(t => t.blue)), want, '换号后结构和模板一致 k=' + k)
      seen.add(ts.map(t => t.red.join() + '+' + t.blue.join()).sort().join('|'))
    }
    assert(seen.size >= 28, `大乐透 k=${k} 每次出的要不一样：30 次里 ${seen.size} 种`)
  }
  console.log('大乐透模板精确概率 k=5/10/16/20：' + [5, 10, 16, 20].map(k => TPL.t[k].p.toFixed(6)).join(' / '))
  // 21 注以上：结构随机（前区两两交集 ≤1 尽量满足、冷门 30%、组合不重复）
  for (const k of [21, 30]) {
    const ts = G.GAMES.dlt.pick(k)
    assert.strictEqual(ts.length, k)
    assert.strictEqual(new Set(ts.map(t => t.red.join())).size, k, '结构随机前区不重复')
    assert.strictEqual(new Set(ts.map(t => t.blue.join())).size, k, '结构随机后区组合不重复')
  }
  assert.deepStrictEqual(G.GAMES.dlt.pick(0), [])
  for (const k of [5, 10, 16, 20, 25]) {
    const t0 = Date.now()
    for (let r = 0; r < 50; r++) G.GAMES.dlt.pick(k)
    const ms = (Date.now() - t0) / 50
    console.log(`大乐透 pick(${k})：${ms.toFixed(2)} ms`)
    assert(ms < 40, `大乐透 pick(${k}) 太慢：${ms}ms`)
  }
  // 条件出码仍用 dlt_model.js 的 20% 冷门线：确实是随机前区组合里最低的约 20%
  let below = 0
  for (let i = 0; i < 50000; i++) { const f = G.range(35, 1).sort(() => Math.random() - 0.5).slice(0, 5); below += f.reduce((a, x) => a + DLT.front[x - 1], 0) <= DLT.cut }
  assert(Math.abs(below / 50000 - DLT.share) < 0.01, '冷门线占比 ' + below / 50000)
}

// 同批去重 + 冷门 + 错开（双色球 / 大乐透前区 / 七星彩整注 / 排列5）
{
  const DLT = require('../miniprogram/dlt_model.js')
  let ssqNum = 0, ssqMax = 0, with3233 = 0, tk = 0
  for (let r = 0; r < 500; r++) {
    const ts = pick(16)
    assert.strictEqual(new Set(ts.map(t => t.red.join())).size, 16, '双色球 16 注红球组合不重复')
    const c = {}
    pick(10).forEach(t => { tk++; with3233 += t.red.indexOf(32) >= 0 || t.red.indexOf(33) >= 0; t.red.forEach(x => { c[x] = (c[x] || 0) + 1 }) })
    ssqNum += Object.keys(c).length; ssqMax += Math.max(...Object.values(c))
  }
  // 纯冷门随机时 10 注里同一个号平均出现约 7 次、平均 23 个不同号；错开之后要明显好于这个水平
  assert(ssqMax / 500 < 6 && ssqNum / 500 > 25, `双色球 10 注错开：同号最多平均 ${(ssqMax / 500).toFixed(2)} 次，平均 ${(ssqNum / 500).toFixed(1)} 个不同号`)
  for (let r = 0; r < 200; r++) {
    const ts = G.GAMES.dlt.pick(16)
    assert.strictEqual(new Set(ts.map(t => t.red.join())).size, 16, '大乐透 16 注前区组合不重复')
    assert(ts.every(t => t.red.reduce((a, n) => a + DLT.front[+n - 1], 0) <= require('../miniprogram/dlt_templates.js').cut + 1e-9), '大乐透每注前区冷门（最冷 30%）')
  }
  for (let r = 0; r < 300; r++) {
    const ts = G.GAMES.qxc.pick(16)
    assert.strictEqual(new Set(ts.map(t => t.red.join('') + '+' + t.blue[0])).size, 16, '七星彩整注不重复')
    assert.strictEqual(new Set(ts.slice(0, 15).map(t => t.blue[0])).size, 15, '七星彩 15 注后区盖满')
  }
  // 七星彩拉丁覆盖：k≤10 时每位数字互不相同；两两前区汉明距离 = 6；速度
  {
    for (let k = 1; k <= 10; k++) {
      for (let r = 0; r < 30; r++) {
        const ts = G.GAMES.qxc.pick(k)
        assert.strictEqual(ts.length, k)
        assert.strictEqual(new Set(ts.map(t => t.blue[0])).size, k, '七星彩后区不重复 k=' + k)
        for (let p = 0; p < 6; p++) {
          const col = ts.map(t => t.red[p])
          assert.strictEqual(new Set(col).size, k, `七星彩 k=${k} 第 ${p + 1} 位数字应互不相同：` + col)
        }
        for (let i = 0; i < k; i++) for (let j = 0; j < i; j++) {
          let d = 0
          for (let p = 0; p < 6; p++) if (ts[i].red[p] !== ts[j].red[p]) d++
          assert.strictEqual(d, 6, `七星彩两注前区应全位不同：${ts[i].red} / ${ts[j].red}`)
        }
      }
    }
    const t0 = Date.now()
    for (let r = 0; r < 100; r++) G.GAMES.qxc.pick(10)
    const ms = (Date.now() - t0) / 100
    console.log(`七星彩 pick(10)：${ms.toFixed(2)} ms`)
    assert(ms < 5, '七星彩 pick(10) 太慢：' + ms + 'ms')
    // 精确 P 表（与 pages/game/game.js 的 QXC_P 一致）：k=10 → 0.7192
    assert(Math.abs(0.7192 - (1 - 5 / 15 * (1 - 157600 / 1e6))) < 1e-12, '七星彩 k=10 精确 P')
    // k=11–14：均衡模板 + 每位随机换数字 + 随机换位；每位数字出现次数均衡（1 或 2 次），两两最多同一位相同；后区不重复
    for (let k = 11; k <= 14; k++) for (let r = 0; r < 30; r++) {
      const ts = G.GAMES.qxc.pick(k)
      assert.strictEqual(new Set(ts.map(t => t.blue[0])).size, k, '七星彩后区不重复 k=' + k)
      const f = ts.map(t => t.red.map(Number))
      for (let p = 0; p < 6; p++) {
        const cnt = new Array(10).fill(0); f.forEach(v => cnt[v[p]]++)
        assert(Math.max(...cnt) - Math.min(...cnt) <= 1 && Math.min(...cnt) >= 1, `七星彩 k=${k} 第 ${p + 1} 位数字次数应均衡：` + cnt)
      }
      for (let i = 0; i < k; i++) for (let j = 0; j < i; j++) {
        let a = 0
        for (let p = 0; p < 6; p++) if (f[i][p] === f[j][p]) a++
        assert(a <= 1, `七星彩 k=${k} 两注前区最多同一位相同：${f[i]} / ${f[j]}`)
      }
    }
    // 大批量不死循环、不重复（k>15 时后区循环使用）
    for (const k of [16, 31, 200]) assert.strictEqual(new Set(G.GAMES.qxc.pick(k).map(t => t.red.join('') + '+' + t.blue[0])).size, k, '七星彩 ' + k + ' 注不重复')
  }
  // 七星彩条件出码：只有杀号时直接做拉丁覆盖；形态条件时候选 + 按位错开；都要满足条件、不重复
  {
    const FL = require('../miniprogram/filters.js')
    for (const raw of [{ killF: '0 1 2' }, { killB: '0 1 2 3' }, { dan: '7' }, { sumMin: '30' }, { odd: 3 }]) {
      const c = FL.normalize(G.GAMES.qxc, raw).cond
      for (const k of [5, 10, 13]) {
        const ts = G.pickWith('qxc', k, null, c)
        assert.strictEqual(ts.length, k)
        assert.strictEqual(new Set(ts.map(t => t.red.join('') + '+' + t.blue[0])).size, k, '七星彩条件出码不重复 ' + JSON.stringify(raw))
        assert(ts.every(t => FL.frontOK(G.GAMES.qxc, t.red.map(Number), c) && !c.killB.includes(+t.blue[0])), '七星彩条件出码满足条件 ' + JSON.stringify(raw))
        if (raw.killF && k <= 5) for (let p = 0; p < 6; p++) assert.strictEqual(new Set(ts.map(t => t.red[p])).size, k, '七星彩只杀号时按位错开')
      }
    }
    const t0 = Date.now()
    for (let r = 0; r < 10; r++) G.pickWith('qxc', 10, null, FL.normalize(G.GAMES.qxc, { dan: '7' }).cond)
    const ms = (Date.now() - t0) / 10
    console.log(`七星彩条件出码 pickWith(10)：${ms.toFixed(1)} ms`)
    assert(ms < 400, '七星彩条件出码太慢：' + ms + 'ms')
  }
  // 数字类复式 + 必含：整张复式里要出现必含数字
  {
    const FL = require('../miniprogram/filters.js')
    for (const id of ['plw', 'qxc']) for (const dan of ['7', '3 8']) {
      const c = FL.normalize(G.GAMES[id], { dan }).cond
      for (let r = 0; r < 50; r++) {
        const t = G.pickMultiWith(id, 2, id === 'qxc' ? 2 : 0, null, 1, c)
        assert(c.dan.every(d => t.red.some(s => s.includes(String(d)))), id + ' 复式应含必含数字 ' + dan + '：' + JSON.stringify(t.red))
      }
    }
  }
  // batch：组合用完后才允许重复，且不再 O(k²)
  const b = G.GAMES.plw.pick(3000)
  assert.strictEqual(new Set(b.map(t => t.red.join(''))).size, 3000, '排列5 3000 注不重复')
  const t0 = Date.now(); G.GAMES.plw.pick(20000); assert(Date.now() - t0 < 500, '排列5 2 万注要很快：' + (Date.now() - t0) + 'ms')
  // 排列5：任意不重复 k 注 P=k/1e5，结构无增益；只保证去重与速度
}
// 带条件出码的抽样（水塘抽样，只枚举一遍）：每个满足条件的组合入选概率相同
{
  const FL = require('../miniprogram/filters.js')
  const g = G.GAMES.plw
  const c = FL.normalize(g, { killF: '0 1 2 3 4 5 6 7', sumMin: '0' }).cond // 剩 8、9：5 位 2^5 = 32 种
  assert.strictEqual(FL.count(g, c), 32)
  const hits = {}
  const T = 32000
  for (let i = 0; i < T; i++) FL.sample(g, c, 1).forEach(v => { const k = v.join(''); hits[k] = (hits[k] || 0) + 1 })
  assert.strictEqual(Object.keys(hits).length, 32)
  assert(Object.values(hits).every(h => h > 800 && h < 1200), '1000 ± 20%：' + JSON.stringify(Object.values(hits)))
  assert.strictEqual(FL.sample(g, c, 100).length, 32, '组合不够 k 个就全给')
  assert.strictEqual(new Set(FL.sample(g, c, 10).map(v => v.join(''))).size, 10, '不放回')
}

// 奖池金额格式
assert.deepStrictEqual([1174551972, 720239183.45, 34600000, 5000].map(G.yuan), ['11.75 亿', '7.20 亿', '3460 万', '5000 元'])

// 回测数据（tools/backtest.js 生成，算法弹窗用）：结构齐全
const ST = require('../miniprogram/stats.js')
for (const id of G.IDS) {
  const x = ST.games[id]
  assert(x && x.draws > 500 && x.algo.tickets > 0 && x.random.tickets > 0 && x.theory.jackpot > 0 && x.verify.bets > 0, id + ' stats')
  for (const k of ['drawWin', 'fixedReturn', 'avgHits']) assert(typeof x.algo[k] === 'number' && typeof x.random[k] === 'number', id + ' stats ' + k)
}
assert(ST.games.ssq.study && ST.games.ssq.coldMulti.length, 'ssq study')

// 8. 出码条件（filters.js）：与一套独立写的判断逻辑对拍
{
  const FL = require('../miniprogram/filters.js')
  const rnd = n => Math.floor(Math.random() * n)
  // 独立实现：判断一注前区是否满足条件（不复用 filters.js）
  const ok = (g, v, c) => {
    const bigFrom = g.kind === 'digits' ? 5 : g.pool[0] === 33 ? 17 : 18
    const odd = v.filter(x => x % 2 === 1).length
    const big = v.filter(x => x >= bigFrom).length
    const sum = v.reduce((a, b) => a + b, 0)
    const span = Math.max(...v) - Math.min(...v)
    const sorted = v.slice().sort((a, b) => a - b)
    const lian = sorted.some((x, i) => i > 0 && x === sorted[i - 1] + 1)
    return v.every(x => !c.killF.includes(x)) && c.dan.every(d => v.includes(d)) &&
      (c.odd == null || odd === c.odd) && (c.big == null || big === c.big) &&
      (c.sum[0] == null || sum >= c.sum[0]) && (c.sum[1] == null || sum <= c.sum[1]) &&
      (c.span[0] == null || span >= c.span[0]) && (c.span[1] == null || span <= c.span[1]) &&
      (c.lian == null || (c.lian === 'some') === lian)
  }
  // 独立实现：笨办法数全部组合
  const brute = (g, c) => {
    let n = 0
    if (g.kind === 'balls') {
      const N = g.pool[0], f = g.front, idx = G.range(f, 0)
      for (;;) {
        if (ok(g, idx.map(i => i + 1), c)) n++
        let i = f - 1
        while (i >= 0 && idx[i] === N - f + i) i--
        if (i < 0) break
        idx[i]++
        for (let j = i + 1; j < f; j++) idx[j] = idx[j - 1] + 1
      }
    } else {
      const v = new Array(g.front).fill(0)
      for (let t = 0; t < Math.pow(10, g.front); t++) {
        let x = t
        for (let i = g.front - 1; i >= 0; i--) { v[i] = x % 10; x = Math.floor(x / 10) }
        if (ok(g, v, c)) n++
      }
    }
    return n
  }
  const randomRaw = (g, light) => { // 随机条件；light = 条件少一点，免得常常 0 种
    const vals = FL.frontValues(g), bvals = FL.backValues(g), f = g.front, bd = FL.bounds(g)
    const fmt = x => (g.kind === 'balls' ? G.pad(x) : String(x))
    const some = (arr, k) => arr.slice().sort(() => Math.random() - 0.5).slice(0, k).map(fmt).join(' ')
    const raw = {}
    if (Math.random() < 0.5) raw.killF = some(vals, rnd(light ? 4 : 8))
    if (Math.random() < 0.4) raw.dan = some(vals.filter(x => !(raw.killF || '').split(' ').includes(fmt(x))), rnd(g.kind === 'balls' ? 3 : 2))
    if (Math.random() < 0.5) raw.odd = String(rnd(f + 1))
    if (Math.random() < 0.4) raw.big = String(rnd(f + 1))
    if (Math.random() < 0.4) { const a = bd.sum[0] + rnd(bd.sum[1] - bd.sum[0]); raw.sumMin = a; raw.sumMax = a + rnd(light ? 60 : 30) }
    if (Math.random() < 0.3) { const a = rnd(bd.span[1]); raw.spanMin = a; raw.spanMax = a + rnd(6) }
    if (g.kind === 'balls' && Math.random() < 0.4) raw.lian = Math.random() < 0.5 ? 'none' : 'some'
    if (g.back && Math.random() < 0.4) raw.killB = some(bvals, rnd(bvals.length - g.back + 1))
    return raw
  }
  const t0 = Date.now()
  // 8a 输入解析
  assert.deepStrictEqual(FL.parse(G.GAMES.ssq, '07, 1、33 07 34 x', 'front'), { list: [1, 7, 33], bad: ['34', 'x'] })
  assert.deepStrictEqual(FL.parse(G.GAMES.plw, '47 9', 'front'), { list: [4, 7, 9], bad: [] }, '数字类连写拆开')
  assert.deepStrictEqual(FL.parse(G.GAMES.qxc, '12 0 15', 'back'), { list: [0, 12], bad: ['15'] }, '七星彩后区 0–14')
  assert.deepStrictEqual(FL.normalize(G.GAMES.dlt, { dan: '36' }).errors, ['胆码里「36」不是有效号码'])
  // 8b 组合数对拍：大乐透 / 排列5 多组，双色球 / 七星彩各几组（每组要扫 100 万个）
  let pairs = 0
  for (const [id, times] of [['dlt', 40], ['plw', 60], ['ssq', 4], ['qxc', 3]]) {
    const g = G.GAMES[id]
    for (let i = 0; i < times; i++) {
      const c = FL.normalize(g, randomRaw(g, false)).cond
      assert.strictEqual(FL.count(g, c), brute(g, c), id + ' 组合数 ' + JSON.stringify(c))
      pairs++
    }
  }
  // 8c 出码：每注都满足条件、后区不含杀号、同批不重复、注数 = min(要的, 总数)
  for (const id of G.IDS) {
    const g = G.GAMES[id]
    for (let i = 0; i < 25; i++) {
      const c = FL.normalize(g, randomRaw(g, true)).cond
      const r = FL.check(g, c, 'single')
      const k = 1 + rnd(16)
      const ts = G.pickWith(id, k, null, c)
      if (!r.ok) { assert.strictEqual(ts.length, 0, id + ' 不可行就不出'); continue }
      assert.strictEqual(ts.length, Math.min(k, r.total), id + ' 注数 ' + JSON.stringify(c))
      assert.strictEqual(new Set(ts.map(t => G.text(id, t))).size, ts.length, id + ' 同批不重复')
      for (const t of ts) {
        assert(ok(g, t.red.map(Number), c), id + ' 前区不满足 ' + G.text(id, t) + ' ' + JSON.stringify(c))
        assert(t.red.length === g.front && t.blue.length === g.back && t.blue.every(b => !c.killB.includes(+b)), id + ' 后区 ' + G.text(id, t))
        if (g.kind === 'balls') assert(t.red.every((x, j) => !j || +x > +t.red[j - 1]), id + ' 升序不重复')
      }
    }
  }
  // 8d 公平：只剩 6 种组合（排列5 杀到剩 2 个奇数 + 3 位偶数… 用大乐透杀到 6 个号 → C(6,5)=6 种），抽 1.2 万次各占约 1/6
  {
    const g = G.GAMES.dlt
    const c = FL.normalize(g, { killF: G.range(29, 7).map(G.pad).join(' ') }).cond // 只留 01–06
    assert.strictEqual(FL.count(g, c), 6)
    const hit = {}
    for (let i = 0; i < 12000; i++) { const k = FL.sample(g, c, 1)[0].join(); hit[k] = (hit[k] || 0) + 1 }
    assert.strictEqual(Object.keys(hit).length, 6)
    assert(Object.values(hit).every(n => n > 1700 && n < 2300), '各组合出现次数接近 2000：' + JSON.stringify(hit))
  }
  // 8e 组合不够：排列5 只剩 1 种 → 只出 1 注；大乐透前区 6 种 × 后区只剩 1 对 → 最多 6 注
  assert.strictEqual(G.pickWith('plw', 5, null, FL.normalize(G.GAMES.plw, { killF: '0 1 2 3 4 5 6 7 8' }).cond).length, 1)
  {
    const c = FL.normalize(G.GAMES.dlt, { killF: G.range(29, 7).map(G.pad).join(' '), killB: G.range(10, 3).map(G.pad).join(' ') }).cond
    const ts = G.pickWith('dlt', 10, null, c)
    assert.strictEqual(ts.length, 6)
    assert.strictEqual(new Set(ts.map(t => t.red.join())).size, 6, '6 种前区各一次')
    assert(ts.every(t => t.blue.join() === '01,02'))
  }
  // 8f 不可能的条件：说清原因、不出码、很快结束
  const why = (id, raw) => FL.check(G.GAMES[id], FL.normalize(G.GAMES[id], raw).cond, 'single').msg
  assert.strictEqual(why('dlt', { killF: G.range(31, 1).map(G.pad).join(' ') }), '杀号后前区只剩 4 个，不够选 5 个')
  assert.strictEqual(why('ssq', { dan: '07', killF: '07' }), '胆码和杀号冲突：07')
  assert.strictEqual(why('ssq', { dan: '01 02 03 04 05 06 07' }), '胆码有 7 个，一注前区只有 6 个')
  assert.strictEqual(why('plw', { odd: 2, killF: '0 2 4 6 8' }), '杀号后没有偶数了，凑不出 2奇3偶')
  assert.strictEqual(why('ssq', { sumMin: 100, sumMax: 90 }), '和值的最小值比最大值还大')
  assert.strictEqual(why('dlt', { killB: G.range(11, 1).map(G.pad).join(' ') }), '后区杀号后只剩 1 个，不够选 2 个')
  assert.strictEqual(why('ssq', { odd: 6, sumMax: 30 }), '没有满足这些条件的号码，放宽一点试试') // 6 个奇数最小和 36
  const tStart = Date.now()
  assert.strictEqual(G.pickWith('ssq', 10, null, FL.normalize(G.GAMES.ssq, { odd: 6, sumMax: 30 }).cond).length, 0)
  assert(Date.now() - tStart < 3000, '不可能的条件也要很快返回')
  // 8g 双色球冷门 + 条件：冷门够就全是冷门；冷门不够用最冷的补齐（注数照样够）
  {
    const g = G.GAMES.ssq
    const c = FL.normalize(g, { odd: 3 }).cond
    const ts = G.pickWith('ssq', 10, null, c)
    // 两两最多共用 1 个红球优先，其次冷门：冷门 5% 的组合扎堆在少数号上，10 注里通常 3–6 注在最冷 5%，其余是条件内随机
    assert(ts.length === 10 && ts.filter(t => score(t.red.map(Number), model) <= model.cut).length >= 2, '有条件时仍优先冷门')
    for (let i = 0; i < 10; i++) for (let j = 0; j < i; j++) assert(ts[i].red.filter(x => ts[j].red.indexOf(x) >= 0).length <= 1, '条件出码也两两最多共用 1 个红球')
    const hot = model.weights.map((w, i) => [w, i + 1]).sort((a, b) => a[0] - b[0]).slice(0, 18).map(x => G.pad(x[1])).join(' ') // 杀掉最冷的 18 个
    const c2 = FL.normalize(g, { killF: hot }).cond
    const ts2 = G.pickWith('ssq', 10, null, c2)
    assert(ts2.length === 10 && ts2.every(t => ok(g, t.red.map(Number), c2)), '冷门不够也出满 10 注')
  }
  // 8h 复式 + 条件：胆码在、杀号不在、注数与选号器一致
  for (const id of G.IDS) {
    const g = G.GAMES[id]
    for (let i = 0; i < 30; i++) {
      const raw = { killF: '', dan: '', killB: '' }
      const vals = FL.frontValues(g)
      const fmt = x => (g.kind === 'balls' ? G.pad(x) : String(x))
      raw.killF = vals.slice().sort(() => Math.random() - 0.5).slice(0, rnd(4)).map(fmt).join(' ')
      if (g.kind === 'balls') raw.dan = vals.filter(x => !raw.killF.split(' ').includes(fmt(x))).slice(0, rnd(3)).map(fmt).join(' ')
      if (g.back) raw.killB = FL.backValues(g).slice(0, rnd(3)).map(fmt).join(' ')
      const c = FL.normalize(g, raw).cond
      const f = g.kind === 'balls' ? g.front + 1 + rnd(3) : 2, b = g.back ? g.back + rnd(2) : 0, p = g.kind === 'digits' ? 1 + rnd(g.front) : 0
      const r = FL.check(g, c, 'multi', [f, b, p])
      if (!r.ok) continue
      const t = G.pickMultiWith(id, f, b, null, p, c)
      assert.strictEqual(G.bets(id, t), G.sizeInfo(id, f, b, p).bets, id + ' 复式注数')
      if (g.kind === 'balls') {
        assert(t.red.length === f && c.dan.every(d => t.red.includes(G.pad(d))) && t.red.every(x => !c.killF.includes(+x)), id + ' 复式前区 ' + JSON.stringify(t))
      } else assert(t.red.every(s => s.split('').every(x => !c.killF.includes(+x))), id + ' 复式数字 ' + JSON.stringify(t))
      assert(t.blue.length === b && t.blue.every(x => !c.killB.includes(+x)), id + ' 复式后区')
    }
  }
  // 8i 速度：双色球不加形态条件也要数 110 万个
  const tc = Date.now()
  FL.count(G.GAMES.ssq, FL.normalize(G.GAMES.ssq, { killF: '01' }).cond)
  console.log(`出码条件：组合数对拍 ${pairs} 组一致；双色球数一遍 ${Date.now() - tc}ms；本节共 ${((Date.now() - t0) / 1000).toFixed(1)}s`)
}

// 2. 下期推算（北京时间）
const bj = s => Date.parse(s + '+08:00')
const up = (id, issue, date, now) => { const u = D.upcoming(id, { issue, date }, bj(now)); return [u.issue, u.text, u.missed] }
assert.deepStrictEqual(up('ssq', '2026139', '2026-12-03', '2026-12-04T14:00:00'), ['2026140', '12月6日 周日 21:15', 0])
assert.deepStrictEqual(up('ssq', '2026139', '2026-12-03', '2026-12-06T21:14:00'), ['2026140', '12月6日 周日 21:15', 0])
assert.deepStrictEqual(up('ssq', '2026139', '2026-12-03', '2026-12-06T22:00:00'), ['2026141', '12月8日 周二 21:15', 1]) // 已开奖、数据未到
assert.deepStrictEqual(up('ssq', '2026151', '2026-12-31', '2027-01-01T10:00:00'), ['2027001', '1月3日 周日 21:15', 0]) // 跨年
assert.deepStrictEqual(up('dlt', '26138', '2026-12-02', '2026-12-04T14:00:00'), ['26139', '12月5日 周六 21:25', 0])
assert.deepStrictEqual(up('qxc', '26138', '2026-12-01', '2026-12-04T14:00:00'), ['26139', '12月4日 周五 21:25', 0])
assert.deepStrictEqual(up('plw', '26323', '2026-12-03', '2026-12-04T14:00:00'), ['26324', '12月4日 周五 21:25', 0])
assert.deepStrictEqual(up('plw', '25351', '2025-12-31', '2026-01-01T10:00:00'), ['26001', '1月1日 周四 21:25', 0]) // 体彩跨年
assert.deepStrictEqual(up('ssq', '2026139', '2026-12-03', '2026-12-03T20:40:00'), ['2026140', '12月6日 周日 21:15', 0]) // 手机时钟慢
assert.strictEqual(D.upcoming('dlt', { issue: '07056', date: '2007-10-06' }, bj('2007-10-07T10:00:00')).issue, '07057') // 前导零
assert.strictEqual(D.left(bj('2026-12-06T21:15:00'), bj('2026-12-04T14:00:00')), '2 天 7 小时')
assert.strictEqual(D.left(bj('2026-12-06T21:15:00'), bj('2026-12-06T20:30:00')), '45 分钟')

// 4. 兑奖奖级（双色球用例与 tools/ssq.py 的 check 相同）
const lv = (id, red, blue, dr, db) => G.level(id, { red, blue }, { red: dr, blue: db })
const p = a => a.map(G.pad)
const S = [[[1, 2, 3, 4, 5, 6], 7, 1], [[1, 2, 3, 4, 5, 6], 8, 2], [[1, 2, 3, 4, 5, 9], 7, 3], [[1, 2, 3, 4, 5, 9], 8, 4],
  [[1, 2, 3, 4, 9, 10], 7, 4], [[1, 2, 3, 4, 9, 10], 8, 5], [[1, 2, 3, 9, 10, 11], 7, 5], [[9, 10, 11, 12, 13, 14], 7, 6], [[1, 2, 3, 9, 10, 11], 8, 0]]
for (const [red, blue, want] of S) assert.strictEqual(lv('ssq', p(red), p([blue]), p([1, 2, 3, 4, 5, 6]), p([7])), want, `ssq ${red}+${blue}`)
assert.strictEqual(G.level('ssq', { red: p([1, 2, 3, 4, 5, 6]), blue: '07' }, { red: p([1, 2, 3, 4, 5, 6]), blue: '07' }), 1, '旧记录 blue 是字符串')
const DLT = [[[1, 2, 3, 4, 5], [1, 2], 1], [[1, 2, 3, 4, 5], [1, 9], 2], [[1, 2, 3, 4, 5], [8, 9], 3], [[1, 2, 3, 4, 9], [1, 2], 3],
  [[1, 2, 3, 4, 9], [1, 9], 4], [[1, 2, 3, 4, 9], [8, 9], 5], [[1, 2, 3, 8, 9], [1, 2], 5], [[1, 2, 3, 8, 9], [1, 9], 6],
  [[1, 2, 7, 8, 9], [1, 2], 6], [[1, 2, 3, 8, 9], [8, 9], 7], [[1, 2, 7, 8, 9], [1, 9], 7], [[1, 6, 7, 8, 9], [1, 2], 7],
  [[6, 7, 8, 9, 10], [1, 2], 7], [[1, 2, 7, 8, 9], [8, 9], 0], [[1, 6, 7, 8, 9], [1, 9], 0]]
for (const [red, blue, want] of DLT) assert.strictEqual(lv('dlt', p(red), p(blue), p([1, 2, 3, 4, 5]), p([1, 2])), want, `dlt ${red}+${blue}`)
const q = s => s.split('')
const QXC = [['123456', '7', 1], ['123456', '8', 2], ['023456', '7', 3], ['023456', '8', 4], ['003456', '7', 4], ['003456', '8', 5],
  ['000456', '7', 5], ['000456', '8', 6], ['000056', '7', 6], ['000006', '7', 6], ['000000', '7', 6], ['000056', '8', 0],
  ['612345', '8', 0]] // 七星彩按位置比，号码对、位置错不算
for (const [red, blue, want] of QXC) assert.strictEqual(lv('qxc', q(red), [blue], q('123456'), ['7']), want, `qxc ${red}+${blue}`)
assert.strictEqual(lv('plw', q('12345'), [], q('12345'), []), 1)
assert.strictEqual(lv('plw', q('12354'), [], q('12345'), []), 0)
const ssqN = G.GAMES.ssq.parse({ issue: '2026139', redBalls: [2, 8, 15, 16, 23, 32], blueBall: 3, prizes: [{ level: '3', money: '3000' }] })
assert.deepStrictEqual([ssqN.red[0], ssqN.blue, ssqN.money[2]], ['02', ['03'], 3000], '接口给数字也要统一成票面格式')
assert.deepStrictEqual(G.GAMES.qxc.parse({ numbers: [4, 1, 2, 4, 6, 2, 14] }).blue, ['14'])
const oldD = G.GAMES.dlt.parse({ issue: '25100', frontBalls: ['01', '02', '03', '04', '05'], backBalls: ['01', '02'] })
assert(oldD.old && oldD.money.length === 9 && !G.GAMES.dlt.parse({ issue: '26014', frontBalls: [], backBalls: [] }).old, '26014 起新规')
assert.strictEqual(G.level('dlt', { red: p([1, 2, 3, 4, 9]), blue: p([8, 9]) }, oldD), 7, '旧规 4+0 是七等')
assert.strictEqual(oldD.money[6], 100)
assert.strictEqual(G.text('dlt', { red: ['01', '02'], blue: ['03', '04'] }), '01 02 + 03 04')
assert.strictEqual(G.text('plw', { red: q('12345'), blue: [] }), '1 2 3 4 5')
assert.strictEqual(G.text('qxc', { red: ['13', '5', '79', '0', '1', '2'], blue: ['3', '12'] }), '(1,3) 5 (7,9) 0 1 2 + (3,12)')

// 6. 复式：注数、按组合数兑奖（与展开成单式逐注兑奖对拍）、出码格式
const combos = (a, k, s0 = 0, cur = [], out = []) => {
  if (cur.length === k) { out.push(cur.slice()); return out }
  for (let i = s0; i < a.length; i++) { cur.push(a[i]); combos(a, k, i + 1, cur, out); cur.pop() }
  return out
}
function expand(id, t) {
  const g = G.GAMES[id]
  const b = [].concat(t.blue)
  if (g.kind === 'balls') return combos(t.red, g.front).flatMap(r => combos(b, g.back).map(bb => ({ red: r, blue: bb })))
  let fronts = [[]]
  for (const s of t.red) fronts = fronts.flatMap(f => s.split('').map(c => f.concat(c)))
  return g.back ? fronts.flatMap(f => b.map(x => ({ red: f, blue: [x] }))) : fronts.map(f => ({ red: f, blue: [] }))
}
const allBalls = n => G.range(n, 1).map(G.pad)
assert.strictEqual(G.bets('ssq', { red: allBalls(20), blue: allBalls(16) }), 620160, '双色球 20+16')
assert.strictEqual(G.bets('ssq', { red: allBalls(7), blue: ['01', '02'] }), 14, '双色球 7+2 = 14 注 28 元')
assert.strictEqual(G.bets('qxc', { red: ['12', '5', '789', '0', '1', '2'], blue: ['3', '12'] }), 12, '七星彩 2×1×3×1×1×1×2')
assert.strictEqual(G.bets('plw', { red: ['12', '345', '6', '7890', '01234'], blue: [] }), 120, '排列5 2×3×1×4×5')
assert.deepStrictEqual(G.breakdown('ssq', { red: p([1, 2, 3, 4, 5, 6, 9]), blue: p([7, 8]) }, { red: p([1, 2, 3, 4, 5, 6]), blue: p([7]) }), { 1: 1, 2: 1, 3: 6, 4: 6 })
let pairs = 0
for (const id of G.IDS) {
  const g = G.GAMES[id]
  for (let n = 0; n < 60; n++) {
    const t = g.kind === 'balls' ? g.pickMulti(g.front + 1 + (n % 4), g.back + (n % 3), null) : g.pickMulti(2 + (n % 2), g.back ? 1 + (n % 3) : 0, null, 1 + (n % g.front))
    const d = Object.assign(g.pick(1)[0], { money: [0, 0, 1, 1, 1, 1, 1, 1, 1] })
    if (n % 2) t.red = g.kind === 'balls' ? Array.from(new Set(t.red.concat(d.red.slice(0, 3)))).sort() : t.red.map((x, i) => (x.indexOf(d.red[i]) >= 0 ? x : d.red[i] + x.slice(1)).split('').sort().join(''))
    const singles = expand(id, t)
    assert.strictEqual(singles.length, G.bets(id, t), id + ' 注数')
    const brute = {}
    for (const x of singles) { const lv = G.level(id, x, d); if (lv) brute[lv] = (brute[lv] || 0) + 1 }
    assert.deepStrictEqual(G.breakdown(id, t, d), brute, id + ' 复式兑奖 ' + JSON.stringify(t))
    pairs++
  }
  const [f0, b0, p0] = g.multi.init
  const t = g.pickMulti(f0, b0, null, p0)
  const info = G.sizeInfo(id, f0, b0, p0)
  assert.strictEqual(G.bets(id, t), info.bets, id + ' 选号器注数 = 实际注数')
  if (g.kind === 'digits') assert(t.red.every(x => /^\d+$/.test(x) && new Set(x).size === x.length && x === x.split('').sort().join('')), id + ' 每位不重复、排好序')
}
// 数字类复式：只在几位上多选（不是每位都多选），注数 = 每位个数^位数 × 后区
assert.deepStrictEqual([[2, 0, 1], [2, 0, 2], [3, 0, 1], [2, 0, 5], [3, 0, 5]].map(([f, b, p]) => G.sizeInfo('plw', f, b, p).bets), [2, 4, 3, 32, 243])
assert.deepStrictEqual([G.sizeInfo('qxc', 2, 3, 0).bets, G.sizeInfo('qxc', 2, 2, 2).bets, G.sizeInfo('qxc', 2, 1, 6).bets], [3, 8, 64])
assert.deepStrictEqual([G.sizeInfo('plw', 2, 0, 2).label, G.sizeInfo('qxc', 2, 3, 0).label, G.sizeInfo('qxc', 2, 2, 2).label, G.sizeInfo('qxc', 3, 1, 0).label], ['2位×2', '后区3个', '2位×2 + 后区2个', '单式'])
for (const id of ['plw', 'qxc']) {
  const g = G.GAMES[id]
  for (let p = g.multi.positions[0]; p <= g.multi.positions[1]; p++) for (const f of [2, 3]) for (const b of g.back ? [1, 3] : [0]) {
    const t = g.pickMulti(f, b, null, p)
    assert.strictEqual(t.red.filter(s => s.length === f).length, p, id + ' 多选位数')
    assert.strictEqual(G.bets(id, t), G.sizeInfo(id, f, b, p).bets, id + ' 选号器注数 = 实际注数')
    assert.strictEqual(G.label(id, t), G.sizeInfo(id, f, b, p).label === '单式' ? '' : G.sizeInfo(id, f, b, p).label, id + ' 标签')
  }
}
assert.strictEqual(G.label('plw', { red: ['13', '5', '789', '2', '4'], blue: [] }), '复式', '各位个数不同')
const big = G.GAMES.ssq.pickMulti(10, 2, null)
assert(big.red.length === 10 && new Set(big.red).size === 10 && big.blue.join() === model.blues.slice(0, 2).map(G.pad).join(), '双色球冷门复式：10 红、最冷 2 蓝')
assert(big.red.reduce((a, n) => a + model.weights[+n - 1] + (model.prevRed.indexOf(+n) >= 0 ? model.repeat : 0), 0) * 6 / 10 <= model.cut, '复式子组合平均分在冷门线下')
assert.strictEqual(G.prize('ssq', { red: p([1, 2, 3, 4, 5, 6, 9]), blue: p([7, 8]) }, { red: p([1, 2, 3, 4, 5, 6]), blue: p([7]), money: [0, 0, 3000, 200, 10, 5] }).text, '一等奖、二等奖、三等奖×6、四等奖×6 ¥19200 + 浮动奖')

// 7. 后端文档里的四个核奖示例（独立的标准答案）：我们发的请求体一字不差，本地算的注数、奖级、奖金和后端返回一致
const DOC = [
  { id: 'qxc', t: { red: ['04', '1', '2', '4', '6', '2'], blue: ['0', '12'] }, draw: { red: q('412462'), blue: ['6'], money: [0, 84538, 3000, 500, 30, 5] },
    body: { issue: '26138', selection: { positions: [['0', '4'], ['1'], ['2'], ['4'], ['6'], ['2'], ['0', '12']] } },
    res: { issue: '26138', ticketCount: 4, totalMoney: 170076, prizes: [{ level: 2, count: 2, money: 84538, totalMoney: 169076 }, { level: 4, count: 2, money: 500, totalMoney: 1000 }] } },
  { id: 'ssq', t: { red: ['02', '08', '15', '16', '23', '32', '33'], blue: ['03'] }, draw: { red: ['02', '08', '15', '16', '23', '32'], blue: ['03'], money: [6003455, 52118, 3000, 200, 10, 5] },
    body: { issue: '2026139', selection: { redBalls: ['02', '08', '15', '16', '23', '32', '33'], blueBalls: ['03'] } },
    res: { issue: '2026139', ticketCount: 7, totalMoney: 6021455, prizes: [{ level: 1, count: 1, money: 6003455, totalMoney: 6003455 }, { level: 3, count: 6, money: 3000, totalMoney: 18000 }] } },
  { id: 'dlt', t: { red: ['05', '06', '08', '17', '19', '33'], blue: ['06', '08'] }, draw: { red: ['05', '06', '08', '17', '19'], blue: ['06', '08'], money: [2808988, 83293, 6666, 380, 200, 18, 7] },
    body: { issue: '26138', selection: { frontBalls: ['05', '06', '08', '17', '19', '33'], backBalls: ['06', '08'] } },
    res: { issue: '26138', ticketCount: 6, totalMoney: 2842318, prizes: [{ level: 1, count: 1, money: 2808988, totalMoney: 2808988 }, { level: 3, count: 5, money: 6666, totalMoney: 33330 }] } },
  { id: 'plw', t: { red: ['05', '2', '7', '3', '5'], blue: [] }, draw: { red: q('52735'), blue: [], money: [100000] },
    body: { issue: '26323', selection: { positions: [['0', '5'], ['2'], ['7'], ['3'], ['5']] } },
    res: { issue: '26323', ticketCount: 2, totalMoney: 100000, prizes: [{ level: 1, count: 1, money: 100000, totalMoney: 100000 }] } },
]
for (const x of DOC) {
  assert.deepStrictEqual({ issue: x.body.issue, selection: G.selection(x.id, x.t) }, x.body, x.id + ' 请求体与文档示例一致')
  assert.strictEqual(G.bets(x.id, x.t), x.res.ticketCount, x.id + ' 注数')
  const want = {}
  x.res.prizes.forEach(z => { want[z.level] = z.count })
  assert.deepStrictEqual(G.breakdown(x.id, x.t, x.draw), want, x.id + ' 各奖级注数')
  assert.strictEqual(G.prize(x.id, x.t, x.draw).money, x.res.totalMoney, x.id + ' 奖金合计')
}

// 3. 拉数据：模拟 malou.site 后端（格式按接口文档；号码和奖金取自 GitHub 上的真实开奖数据）
//    这台机器连不上 malou.site，所以测的是我们对文档格式的解析、出错处理、缓存和节流
const RAW = 'https://raw.githubusercontent.com/terry2010/china-lottery-caipiao-data/HEAD/data/'
const API_SHAPE = {
  ssq: d => ({ issue: d.issue, drawDate: d.date, redBalls: d.front, blueBall: d.back[0] }),
  dlt: d => ({ issue: d.issue, drawDate: d.date, frontBalls: d.front, backBalls: d.back }),
  qxc: d => ({ issue: d.issue, drawDate: d.date, numbers: d.numbers }),
  plw: d => ({ issue: d.issue, drawDate: d.date, numbers: d.numbers }),
}
const ROWS = {} // id → 新到旧
const withPrizes = (id, d) => Object.assign(API_SHAPE[id](d), { prizes: d.prizes, sales: d.sales }, typeof d.pool === 'number' ? { poolBalanceAfter: d.pool } : {}) // /latest、?issues= 带奖金明细和奖池
const toTicket = (id, sel) => (id === 'ssq' ? { red: sel.redBalls, blue: sel.blueBalls } : id === 'dlt' ? { red: sel.frontBalls, blue: sel.backBalls }
  : { red: sel.positions.slice(0, G.GAMES[id].front).map(a => a.join('')), blue: sel.positions.slice(G.GAMES[id].front).flat() })
const iso = at => new Date(at + 8 * 3600e3).toISOString().slice(0, 19) + '+08:00'
const store = {}
const calls = []
let fail502 = false
let sloppy = false // 模拟后端不管 limit、按旧到新返回
global.wx = {
  getStorageSync: k => store[k] || '',
  setStorageSync: (k, v) => { store[k] = v },
  request({ url, method, data, success, fail }) {
    calls.push((method || 'GET') + ' ' + url.replace('https://malou.site/api/lottery/', ''))
    const ok = body => setImmediate(() => success({ statusCode: 200, data: body }))
    if (fail502) return setImmediate(() => success({ statusCode: 502, data: { error: { code: 'LOTTERY_UPSTREAM_ERROR' } } }))
    const path = url.replace('https://malou.site/api/lottery/', '')
    if (path === 'latest') {
      const out = {}
      G.IDS.forEach(id => { out[id] = withPrizes(id, ROWS[id][0]) })
      return ok({ data: out })
    }
    let m
    if ((m = path.match(/^(\w+)\/next$/))) {
      const d = ROWS[m[1]][0]
      const u = D.upcoming(m[1], { issue: d.issue, date: d.date })
      return ok({ data: { issue: u.issue, drawTime: iso(u.at) } })
    }
    if ((m = path.match(/^(\w+)\/check$/)) && method === 'POST') {
      const id = m[1]
      const d = ROWS[id].filter(r => r.issue === data.issue)[0]
      const draw = G.GAMES[id].parse(API_SHAPE[id] ? Object.assign(API_SHAPE[id](d), { prizes: d.prizes }) : d)
      const t = toTicket(id, data.selection)
      const bd = G.breakdown(id, t, draw)
      const prizes = Object.keys(bd).map(lv => ({ level: +lv, count: bd[lv], money: draw.money[lv - 1], totalMoney: draw.money[lv - 1] * bd[lv] }))
      return ok({ data: { issue: data.issue, ticketCount: G.bets(id, t), totalMoney: prizes.some(z => !z.money) ? null : prizes.reduce((a, z) => a + z.totalMoney, 0), prizes } })
    }
    if ((m = path.match(/^(\w+)\?issues=([\d,]+)$/))) {
      const want = m[2].split(',')
      const found = want.map(i => ROWS[m[1]].filter(r => r.issue === i)[0]).filter(Boolean)
      return ok({ data: found.map(d => withPrizes(m[1], d)), missing: want.filter(i => !found.some(d => d.issue === i)) })
    }
    if ((m = path.match(/^(\w+)\?page=1&limit=100$/))) { // 往期列表：不带奖金，测兜底
      const rows = ROWS[m[1]].map(API_SHAPE[m[1]])
      return ok({ data: sloppy ? rows.slice().reverse() : rows.slice(0, 100), pagination: { page: 1, limit: 100 } })
    }
    setImmediate(() => fail({ errMsg: 'unexpected url ' + url }))
  },
}
const SHAPE = { ssq: [6, 1, 6], dlt: [5, 2, 7], qxc: [6, 1, 6], plw: [5, 0, 1] }
const MONEY = { ssq: '0,0,3000,200,10,5', dlt: '0,0,5000,300,150,15,5', qxc: '0,0,3000,500,30,5', plw: '100000' } // 往期列表没奖金：按规则
Promise.all(G.IDS.map(id => fetch(RAW + id + '.json').then(r => r.json()).then(j => { ROWS[id] = j.data.sort((a, b) => (a.issue < b.issue ? 1 : -1)) })))
  .then(() => D.latest())
  .then(L => { // /latest：一次拿四彩，带真实奖金
    assert.deepStrictEqual(calls, ['GET latest'])
    for (const id of G.IDS) {
      const d = L[id]
      const shape = id === 'ssq' && ROWS.ssq[0].prizes.some(p => +p.level === 7 && +p.count > 0) ? [6, 1, 7] : SHAPE[id]
      assert.deepStrictEqual([d.red.length, d.blue.length, d.money.length], shape, id + ' ' + JSON.stringify(d))
      const real = ROWS[id][0].prizes.filter(z => z.level >= 3 || id === 'plw')[0]
      assert.strictEqual(d.money[real.level - 1], real.money, id + ' 奖金用数据里的真实金额')
      assert.strictEqual(d.pool, typeof ROWS[id][0].pool === 'number' ? ROWS[id][0].pool : null, id + ' 奖池 = poolBalanceAfter')
      assert.deepStrictEqual(d.prizes, (ROWS[id][0].prizes || []).map(p => ({ level: +p.level, money: +p.money, count: +p.count })), id + ' 奖级明细原样保留')
    }
    return D.latest().then(() => assert.strictEqual(calls.length, 1, '/latest 缓存命中不该再联网'))
  })
  .then(() => D.next('ssq')).then(n => { // /next：开奖时间没过就用缓存
    const u = D.upcoming('ssq', D.cachedLatest('ssq'))
    assert(n.issue === u.issue && n.at === u.at, 'next ' + JSON.stringify(n))
    return D.next('ssq').then(n2 => {
      assert.strictEqual(calls.filter(c => c.endsWith('/next')).length, 1, '/next 缓存命中不该再联网')
      const info = D.nextInfo('ssq', D.cachedLatest('ssq'), n2)
      assert.deepStrictEqual([info.issue, info.missed], [n.issue, 0])
      // 后端说下期是最新一期 +2：中间那期已开奖、数据未到
      assert.strictEqual(D.nextInfo('ssq', D.cachedLatest('ssq'), { issue: String(+n.issue + 1), at: n.at }).missed, 1)
      assert.strictEqual(D.nextInfo('ssq', D.cachedLatest('ssq'), { issue: n.issue, at: Date.now() - 1 }).issue, u.issue, '后端排期过期就本地推算')
    })
  })
  .then(() => Promise.all(G.IDS.map(id => D.load(id).then(v => [id, v]))))
  .then(res => {
    for (const [id, v] of res) {
      const d = v.list[0]
      assert.strictEqual(v.list.length, 100, id)
      assert(/^\d\d-\d\d 周.$/.test(d.day) && d.issue.length === G.GAMES[id].issueLen, id + ' ' + d.day + ' ' + d.issue)
      assert(v.list.every((x, i) => !i || x.issue < v.list[i - 1].issue), id + ' 倒序')
      assert.strictEqual(d.money.join(), MONEY[id], id + ' 奖金')
    }
    const n = calls.length
    return D.load('ssq').then(() => {
      assert.strictEqual(calls.length, n, '缓存命中不该再联网')
      fail502 = true
      return D.load('dlt', true).then(() => assert.fail('502 应该失败'), e => assert(/502/.test(e.message)))
    }).then(() => {
      fail502 = false
      assert.strictEqual(store['draws.v3.dlt'].list.length, 100, '失败不能冲掉缓存')
      sloppy = true
      return D.load('plw', true).then(v => {
        sloppy = false
        assert(v.list.length === 100 && v.list[0].issue === res[3][1].list[0].issue, '后端不管 limit/排序时只留最新 100 期')
        return D.byIssues('dlt', ['07056', '99999'])
      }).then(b => {
        assert.deepStrictEqual([b.list.length, b.list[0].issue, b.list[0].date, !!b.list[0].old, b.missing], [1, '07056', '2007-10-06', true, ['99999']], '批量查：保留前导零、按旧规、查不到的进 missing')
        assert.strictEqual(calls[calls.length - 1], 'GET dlt?issues=07056,99999')
        const issues = ROWS.plw.slice(0, 25).map(r => r.issue)
        return D.byIssues('plw', issues).then(b2 => {
          assert.strictEqual(b2.list.length, 25)
          assert.strictEqual(calls.filter(c => c.startsWith('GET plw?issues=')).length, 2, '超过 20 个分两次查')
        })
      })
    }).then(() => { // POST /check：请求体按文档，结果与本地一致
      const t = { red: ['04', '1', '2', '4', '6', '2'], blue: ['0', '12'] }
      const d = ROWS.qxc[0]
      return D.check('qxc', d.issue, t).then(r => {
        assert.strictEqual(calls[calls.length - 1], 'POST qxc/check')
        const local = G.prize('qxc', t, G.GAMES.qxc.parse(Object.assign(API_SHAPE.qxc(d), { prizes: d.prizes })))
        assert.strictEqual(r.totalMoney === null ? 0 : r.totalMoney, local.money)
        assert.strictEqual(r.ticketCount, 4)
      })
    }).then(() => {
      ledger(res)
      console.log('ok：' + res.map(([id, v]) => `${G.GAMES[id].name} ${v.list[0].issue} ${G.text(id, v.list[0])}`).join('；'))
    })
  }).catch(e => { console.error(e); process.exit(1) })

// 5. 记录结算 + 账本
function ledger(res) {
  const R = require('../miniprogram/records.js')
  const ssqD = res[0][1].list[0]
  const plwD = res[3][1].list[0]
  const other = ['01', '02', '03', '04', '05', '06', '07', '09', '10', '11', '12', '13'].filter(n => ssqD.red.indexOf(n) < 0).slice(0, 6)
  const otherBlue = ssqD.blue[0] === '16' ? '15' : '16'
  store.records = [{ id: 1, issue: ssqD.issue, tickets: [{ red: ssqD.red, blue: ssqD.blue[0] }], source: 'pick', at: 1 }] // v1 旧格式
  R.add('ssq', ssqD.issue, [{ red: ssqD.red, blue: ssqD.blue }, { red: other, blue: [otherBlue] }, { red: other, blue: ssqD.blue }], 'manual')
  R.add('plw', plwD.issue, [{ red: plwD.red, blue: [] }], 'manual')
  R.add('plw', plwD.issue, [{ red: plwD.red.map((x, i) => (i ? x : x + String((+x + 1) % 10))), blue: [] }], 'manual') // 复式：第 1 位多选一个数，2 注
  R.add('dlt', '99001', [{ red: ['01', '02', '03', '04', '05'], blue: ['01', '02'] }], 'pick') // 还没开奖
  R.add('dlt', '99001', [{ red: ['06', '07', '08', '09', '10'], blue: ['03', '04'] }], 'manual') // 同一期再记一笔
  G.IDS.forEach((id, i) => R.settle(id, res[i][1].list))
  const { rows, stats } = R.view(R.all())
  assert.deepStrictEqual(rows.map(r => r.game), ['dlt', 'dlt', 'plw', 'plw', 'ssq', 'ssq'])
  rows.shift()
  const fu = rows.splice(1, 1)[0]
  assert(fu.multi && fu.n === 2 && fu.cost === 4 && fu.tickets[0].label === '1位×2' && fu.tickets[0].prize === '一等奖 ¥100000', '排列5 复式记录 ' + JSON.stringify(fu.tickets[0]))
  assert.deepStrictEqual(rows[2].tickets.map(t => t.prize), ['一等奖 浮动奖', '', '六等奖 ¥5'])
  assert.strictEqual(rows[2].wonText, '中奖 ¥5 + 待确认')
  assert.strictEqual(rows[3].tickets[0].prize, '一等奖 浮动奖', 'v1 旧记录也能兑')
  assert.strictEqual(rows[3].wonText, '奖金待确认')
  assert.strictEqual(rows[1].tickets[0].prize, '一等奖 ¥100000')
  assert(rows[2].tickets[1].red.every(b => b.miss) && !rows[2].tickets[0].blue[0].miss)
  assert(!rows[0].draw && rows[0].tickets[0].red.every(b => !b.miss), '待开奖的号不算没中')
  assert.deepStrictEqual(stats, { cost: 18, paid: 14, win: 5 + 2 * 100000, pending: 1, tickets: 9 }) // 同一期两笔只算 1 期待开奖
  R.remove(rows[0].id)
  assert.strictEqual(R.all().length, 5)
  // 后端核奖结果优先；totalMoney 为 null 不按 0 入账
  const v1 = R.all().filter(r => r.id === 1)[0]
  R.setResult(v1.id, [{ ticketCount: 1, totalMoney: null, prizes: [{ level: 1, count: 1, money: null, totalMoney: null }] }])
  let row = R.view(R.all()).rows.filter(r => r.id === 1)[0]
  assert.deepStrictEqual([row.verified, row.tickets[0].prize, row.wonText], [false, '一等奖 奖金待确认', '奖金待确认'])
  R.setResult(v1.id, [{ ticketCount: 1, totalMoney: 6003455, prizes: [{ level: 1, count: 1, money: 6003455, totalMoney: 6003455 }] }])
  row = R.view(R.all()).rows.filter(r => r.id === 1)[0]
  assert.deepStrictEqual([row.tickets[0].prize, row.won], ['一等奖 ¥6003455', 6003455])
  // 福运奖：只有双色球的第 7 级叫福运奖，大乐透第 7 级仍是七等奖
  assert.deepStrictEqual([G.levelName('ssq', 7), G.levelName('ssq', 6), G.levelName('dlt', 7), G.levelName('qxc', 6)], ['福运奖', '六等奖', '七等奖', '六等奖'])
  R.setResult(v1.id, [{ ticketCount: 1, totalMoney: 5, prizes: [{ level: 7, count: 1, money: 5, totalMoney: 5 }] }])
  assert.strictEqual(R.view(R.all()).rows.filter(r => r.id === 1)[0].tickets[0].prize, '福运奖 ¥5')
  store.records = R.all().concat({ id: 99, game: 'dlt', issue: '26138', source: 'pick', at: 1, tickets: [{ red: ['01', '02', '03', '04', '05'], blue: ['06', '08'] }],
    draw: { red: ['05', '06', '08', '17', '19'], blue: ['06', '08'], money: [0, 0, 6666, 380, 200, 18, 7] } })
  R.setResult(99, [{ ticketCount: 1, totalMoney: 7, prizes: [{ level: 7, count: 1, money: 7, totalMoney: 7 }] }])
  assert.strictEqual(R.view(R.all()).rows.filter(r => r.id === 99)[0].tickets[0].prize, '七等奖 ¥7')
}
