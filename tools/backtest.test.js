// 离线检验回测边界。滚动训练和正式回测均要求 python3 + numpy。
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { validate, rolling, generate, cases } = require('./backtest')
const S = require('../miniprogram/strategy')
const G = require('../miniprogram/games')
const C = require('../miniprogram/coverage')

test('四彩所有回测场景均与随机单式等额，复式另有同规格对照', () => {
  for (const id of G.IDS) for (const spec of cases(id)) {
    const keys = spec.sizes ? ['any', 'machine', 'shape'] : ['any', 'machine', '3', '4']
    if (G.GAMES[id].kind === 'balls') keys.push('cold')
    let standard
    for (const key of keys) {
      const batch = generate(id, spec, null, key)
      assert.equal(batch.reduce((n, t) => n + G.bets(id, t), 0), spec.bets)
      if (key === 'machine') assert.equal(batch.length, spec.bets)
      if (spec.sizes && key !== 'machine') {
        if (!standard) standard = C.covered(id, batch)
        assert.equal(C.covered(id, batch), standard)
        assert(S.summary(id, batch, key).compare.includes('同规格随机复式'))
      }
    }
  }
})

test('回测校验识别漏期、重复期号及非法球号', () => {
  const d = { issue: '2026144', drawDate: '2026-12-15', redBalls: [10,13,27,30,31,32], blueBall: 8, sales: 100, prizes: [{}] }
  assert.throws(() => validate('ssq', [d,d]))
  assert.throws(() => validate('ssq', [d,{ ...d, issue: '2026146', drawDate: '2026-12-20' }]))
  assert.throws(() => validate('ssq', [{ ...d, blueBall: 17 }]))
})

test('冷门滚动训练：目标期的销量和注数只影响下一期模型', () => {
  for (const id of ['ssq', 'dlt']) {
    const data = Array.from({ length: 503 }, (_, i) => ({
      issue: String((id === 'ssq' ? 2026001 : 26014) + i), sales: 100000 + i,
      redBalls: [1,2,3,4,5,6 + i % 28], frontBalls: [1,2,3,4,5 + i % 31],
      backBalls: [1,2 + i % 11], prizes: [{ level: 4, count: i + 20 }],
    }))
    const before = rolling(id, data)
    data[501].prizes[0].count *= 10
    const after = rolling(id, data)
    assert.deepEqual(before[0], after[0])
    assert.notDeepEqual(before[1].weights, after[1].weights)
    assert.equal(before[0].issue, data[500].issue)
    assert.equal(before[1].issue, data[501].issue)
  }
})
