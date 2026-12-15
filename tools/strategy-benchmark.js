// node tools/strategy-benchmark.js [每场景重复次数]，不联网，不使用开奖结果挑样本。
const assert = require('node:assert/strict')
const G = require('../miniprogram/games.js')
const F = require('../miniprogram/filters.js')
const C = require('../miniprogram/coverage.js')
const S = require('../miniprogram/strategy.js')

const repeats = Number(process.argv[2] || 20)
assert(Number.isInteger(repeats) && repeats > 0)
const tail = (from, to) => G.range(to - from + 1, from).join(' ')
const scenarios = {
  ssq: [
    { odd: '3', sumMax: '68' },
    { dan: '01 02 03 04', sumMax: '36', killB: tail(2, 16) },
    { sumMax: '29', killB: tail(4, 16) },
  ],
  dlt: [
    { odd: '3', sumMax: '64' },
    { dan: '01 02 03', killF: '07 08', sumMax: '29' },
    { sumMax: '23', killB: tail(5, 12) },
  ],
  qxc: [
    { odd: '3', sumMax: '15' },
    { killF: '3456789', killB: tail(1, 14), sumMax: '3' },
    { sumMax: '2', killB: tail(3, 14) },
  ],
}

function seeded(seed, fn) {
  const random = Math.random
  Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32)
  try { return fn() } finally { Math.random = random }
}

function validate(g, id, c, tickets) {
  assert.equal(tickets.length, 10)
  assert.equal(new Set(tickets.map(t => G.text(id, t))).size, 10)
  for (const t of tickets) {
    assert.equal(G.bets(id, t), 1)
    assert(F.frontOK(g, t.red.map(Number), c))
    assert(t.blue.every(x => !c.killB.includes(+x)))
  }
}

const mean = x => +(x / repeats).toFixed(5)
const totals = { 0: 0, 3: 0, 4: 0 }
seeded(1, () => G.GAMES.ssq.pick(1)) // 先预热冷门阈值，保证新旧方案同种子
for (const [id, tests] of Object.entries(scenarios)) {
  const g = G.GAMES[id]
  const summary = []
  if (g.kind === 'balls') {
    let before = 0, after = 0
    for (let i = 0; i < repeats; i++) {
      const base = seeded(3000 + i, () => g.pick(10))
      const proposed = seeded(3000 + i, () => S.pick(id, 10, null, null, 'cold'))
      const a = S.crowdScore(id, base, null), b = S.crowdScore(id, proposed, null)
      assert(b <= a)
      assert.equal(C.covered(id, proposed), C.covered(id, base))
      before += a
      after += b
    }
    console.log(id, '无条件人气分（非概率）', mean(before), '->', mean(after))
  }
  for (const [index, raw] of tests.entries()) {
    const c = F.normalize(g, raw).cond
    const rows = [0, 3, 4].map(tier => ({ tier, from: 0, to: 0, improved: 0, anyDelta: 0, ms: [] }))
    for (let i = 0; i < repeats; i++) {
      const seed = 9000 + index * 1000 + i
      const base = seeded(seed, () => G.pickWith(id, 10, null, c))
      const any = C.covered(id, base)
      for (const row of rows) {
        const start = performance.now()
        const ts = seeded(seed, () => S.pick(id, 10, null, c, row.tier ? String(row.tier) : 'any'))
        const b = C.covered(id, ts, row.tier)
        row.ms.push(performance.now() - start)
        validate(g, id, c, ts)
        const a = row.tier ? C.covered(id, base, row.tier) : any
        assert(b >= a)
        row.from += a
        row.to += b
        if (b > a) row.improved++
        row.anyDelta += (row.tier ? C.covered(id, ts) : b) - any
      }
    }
    console.log(id, index + 1, '共', repeats, '组（原始覆盖 -> 新覆盖；相对增幅；改善次数；任意奖变化百分点；P95 毫秒）')
    for (const r of rows) {
      totals[r.tier] += r.improved
      summary[r.tier] = summary[r.tier] || [0, 0]
      summary[r.tier][0] += r.from
      summary[r.tier][1] += r.to
      const p95 = r.ms.sort((a, b) => a - b)[Math.ceil(repeats * .95) - 1]
      console.log(r.tier || 'any', mean(r.from), '->', mean(r.to), (100 * (r.to / r.from - 1)).toFixed(3) + '%',
        r.improved, mean(100 * r.anyDelta / C.total(id)), Math.round(p95))
    }
  }
  for (const tier of [0, 3, 4]) {
    const [a, b] = summary[tier].map(n => (100 * n / (tests.length * repeats * C.total(id))).toFixed(6))
    console.log(id, tier || 'any', '各场景平均覆盖概率 %', a, '->', b)
  }
}
console.log('目标改善组数', totals, '每个目标', repeats * 9, '组')

for (const k of [15, 16]) {
  let improved = 0, gain = 0
  for (let i = 1; i <= 200; i++) {
    const a = C.covered('qxc', seeded(i, () => G.GAMES.qxc.pick(k)), 4)
    const batch = seeded(i, () => S.pick('qxc', k, null, null, '4'))
    const b = C.covered('qxc', batch, 4)
    assert.equal(b, 1971 * k)
    assert.equal(C.covered('qxc', batch), C.total('qxc'))
    if (b > a) improved++
    gain += b - a
  }
  console.log('七星彩无条件四等奖', k, '注，200 组中提升', improved, '组，平均多覆盖', gain / 200, '种开奖')
}
