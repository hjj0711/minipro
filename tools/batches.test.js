const { test } = require('node:test')
const assert = require('node:assert/strict')
const G = require('../miniprogram/games')
const S = require('../miniprogram/strategy')
const F = require('../miniprogram/filters')
const C = require('../miniprogram/coverage')
const R = require('../miniprogram/records')

function seeded(fn) {
  let n = 123
  const prev = Math.random
  Math.random = () => ((n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296)
  try { fn() } finally { Math.random = prev }
}

test('双色球前五个蓝球、冷门和复式不再固定，16 注仍覆盖全部蓝球', () => seeded(() => {
  for (const key of ['any', 'cold', 'random']) {
    const sets = new Set(), backs = new Set()
    for (let i = 0; i < 20; i++) {
      sets.add(S.pick('ssq', 5, null, null, key).map(t => t.blue[0]).sort().join())
      backs.add(S.multi('ssq', 8, 1, 0, null, null, key).blue[0])
    }
    assert(sets.size > 10 && backs.size > 5, key)
  }
  assert.equal(new Set(S.pick('ssq', 16, null, null, 'any').map(t => t.blue[0])).size, 16)
}))

test('跨批 5+5：不改前票，不重复整注，双色球和七星彩保留 10 注覆盖', () => seeded(() => {
  for (const id of G.IDS) for (const key of ['any', 'cold', '3', '4', 'random']) {
    const previous = S.pick(id, 5, null, null, key)
    const before = JSON.stringify(previous)
    const second = S.pick(id, 5, null, null, key, { previous })
    const all = previous.concat(second)
    assert.equal(JSON.stringify(previous), before)
    assert.equal(new Set(all.map(t => G.text(id, t))).size, 10)
    if (key === 'random') continue
    if (id === 'ssq' || id === 'qxc') {
      assert.equal(new Set(all.map(t => t.blue[0])).size, 10)
      assert.equal(C.covered(id, all), C.covered(id, G.GAMES[id].pick(10)))
    }
    if (id === 'dlt') assert.equal(new Set(all.map(t => t.blue.join())).size, 10)
  }
}))

test('跨批排除复式中的子注，条件耗尽不改条件、不多收钱', () => seeded(() => {
  const cases = [
    ['ssq', { sumMax: '21', killB: G.range(14, 3).join(' ') }, ['01','02','03','04','05','06','07'], ['01','02']],
    ['dlt', { sumMax: '15', killB: G.range(9, 4).join(' ') }, ['01','02','03','04','05'], ['01','02','03']],
    ['qxc', { sumMax: '0', killB: G.range(13, 2).join(' ') }, ['01','0','0','0','0','0'], ['0','1']],
    ['plw', { sumMax: '0' }, ['01','0','0','0','0'], []],
  ]
  for (const [id, raw, red, blue] of cases) {
    const cond = F.normalize(G.GAMES[id], raw).cond
    for (const key of ['any','random']) {
      assert.deepEqual(S.pick(id, 5, null, cond, key, { previous: [{ red, blue }] }), [], id)
    }
    const g = G.GAMES[id]
    const full = g.kind === 'balls' ? g.pickMulti(...g.pool) : g.pickMulti(10, g.pool[1], null, g.front)
    const [f, b, p] = g.multi.init
    assert.equal(S.multi(id, f, b, p, null, null, 'any', { previous: [full] }), null)
  }
}))

test('大复式的随机单式对照不能因浮点舍入显示必中', () => {
  const t = G.GAMES.ssq.pickMulti(10, 3)
  const c = S.summary('ssq', [t], 'any')
  assert.match(c.compare, /同额随机单式 >99\.999999%/)
  assert.match(S.summary('ssq', G.GAMES.ssq.pick(16), 'any').text, /100%/)
})

test('排除期号、彩种不同的记录，旧版蓝球可用，记录按策略分开', () => {
  const db = {}
  global.wx = { getStorageSync: k => db[k], setStorageSync: (k, v) => { db[k] = v } }
  const t = { red: ['01','02','03','04','05','06'], blue: '07' }
  R.add('ssq', '2026144', [t], 'pick')
  R.add('ssq', '2026145', [t], 'pick', { key: 'any', version: '2', name: '整批覆盖' })
  assert.deepEqual(R.forIssue('ssq', '2026145'), [{ red: t.red, blue: ['07'] }])
  assert.deepEqual(R.forIssue('dlt', '2026145'), [])
  assert.equal(R.all()[0].strategy.key, 'any')
})
