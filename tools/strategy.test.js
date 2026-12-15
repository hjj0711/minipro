// node --test tools/strategy.test.js
const { test } = require('node:test')
const assert = require('node:assert/strict')
const G = require('../miniprogram/games.js')
const F = require('../miniprogram/filters.js')
const { covered, total, intersections } = require('../miniprogram/coverage.js')
const S = require('../miniprogram/strategy.js')

function seeded(seed, fn) {
  const random = Math.random
  Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32)
  try { return fn() } finally { Math.random = random }
}

test('单注三、四等奖计数与独立组合公式一致；重复的票不增加覆盖', () => {
  for (const [id, n, third, fourth] of [
    ['ssq', 17721088, 162, 162 * 15 + 15 * 351],
    ['dlt', 21425712, 45 + 5 * 30, 5 * 30 * 20],
    ['qxc', 15000000, 54, 54 * 14 + 15 * 81],
  ]) {
    const t = G.GAMES[id].pick(1)[0]
    assert.equal(total(id), n)
    for (const [lv, count] of [[3, third], [4, fourth]]) {
      assert.equal(covered(id, [t], lv), count)
      assert.equal(covered(id, [t, t], lv), count)
    }
    assert.equal(covered(id, [t, t], 0), covered(id, [t], 0))
    assert.equal(covered(id, G.GAMES[id].pick(10), 3), 10 * third)
  }
})

test('整批覆盖：与原版枚举模板、双色球公式、七星彩精确值一致', () => {
  const tpl = require('../miniprogram/dlt_templates.js')
  for (const k of [1, 5, 10, 16]) {
    assert.equal(covered('dlt', G.GAMES.dlt.pick(k), 0), tpl.t[k].n)
    assert.equal(covered('ssq', G.GAMES.ssq.pick(k), 0), 17721088 - (16 - k) * (1107568 - 5428 * k))
  }
  assert.equal(covered('qxc', G.GAMES.qxc.pick(10), 0), 10788000)
  assert.equal(covered('qxc', G.GAMES.qxc.pick(15), 0), 15000000)
  assert.equal(covered('plw', G.GAMES.plw.pick(11), 0), 11)
})

test('每种前后区重合数的两票交集都与精确并集对齐', () => {
  for (const id of ['ssq', 'dlt', 'qxc']) {
    const g = G.GAMES[id]
    const t = g.pick(1)[0]
    const common = (numbers, pool, n) => numbers.slice(0, n).concat(pool.filter(x => !numbers.includes(x)).slice(0, numbers.length - n))
    const values = size => g.kind === 'balls' ? G.range(size, 1).map(G.pad) : G.range(size, 0).map(String)
    for (const tier of [0, 3, 4]) {
      const matrix = intersections(id, tier)
      const count = covered(id, [t], tier)
      for (let f = 0; f <= g.front; f++) for (let b = 0; b <= g.back; b++) {
        const red = g.kind === 'balls' ? common(t.red, values(g.pool[0]), f) : t.red.map((x, i) => i < f ? x : String((+x + 1) % 10))
        const blue = common(t.blue, values(g.pool[1]), b)
        assert.equal(matrix[f][b], 2 * count - covered(id, [t, { red, blue }], tier))
      }
    }
  }
})

test('复式按整票计算，等于拆成单式之后取并集，不能把子注概率直接相加', () => {
  for (const id of ['ssq', 'dlt', 'qxc']) {
    const g = G.GAMES[id]
    const compound = g.kind === 'balls' ? g.pickMulti(g.front + 1, g.back + 1) : g.pickMulti(2, 2, null, 1)
    const fronts = g.kind === 'balls' ? compound.red.map(x => compound.red.filter(y => y !== x))
      : [0, 1].map(i => compound.red.map(s => s[i] || s[0]))
    const singles = fronts.flatMap(red => compound.blue.map(x => ({ red, blue: compound.blue.filter(y => y !== x) })))
    for (const lv of [0, 3, 4]) assert.equal(covered(id, [compound], lv), covered(id, singles, lv), id + ':' + lv)
    const full = g.kind === 'balls' ? g.pickMulti(g.pool[0], g.pool[1]) : g.pickMulti(10, 15, null, 6)
    for (const lv of [0, 3, 4]) assert.equal(covered(id, [full], lv), total(id))
  }
  assert.equal(covered('plw', [G.GAMES.plw.pickMulti(3, 0, null, 5)], 0), 243)
})

test('七星彩 15、16 注：第二批错位后消除四等奖重叠，三等奖和整批覆盖不变差', () => {
  for (const k of [15, 16]) {
    const base = seeded(2, () => G.GAMES.qxc.pick(k))
    assert(covered('qxc', base, 4) < 1971 * k)
    const tickets = seeded(2, () => S.pick('qxc', k, null, null, '4'))
    assert.equal(covered('qxc', tickets, 4), k * 1971)
    assert.equal(covered('qxc', tickets, 3), k * 54)
    assert.equal(covered('qxc', tickets, 0), total('qxc'))
    assert.deepEqual(tickets.map(t => t.blue), base.map(t => t.blue))
  }
})

test('条件组合耗尽时按可用注数返回，不为了目标奖级虚增重复注', () => {
  const c = F.normalize(G.GAMES.qxc, { sumMax: '0', killB: G.range(12, 3).join(' ') }).cond
  for (const key of ['3', '4', 'any']) {
    const tickets = S.pick('qxc', 10, null, c, key)
    assert.equal(tickets.length, 3)
    assert.equal(new Set(tickets.map(t => G.text('qxc', t))).size, 3)
    assert(tickets.every(t => t.red.join('') === '000000'))
  }
})

test('按奖级与整批覆盖：不放宽条件、不变注数、不重复，实测不低于同种子原方案', () => {
  for (const [id, raw] of [
    ['ssq', { dan: '01 02 03 04', killB: G.range(15, 2).join(' '), sumMax: '36' }],
    ['dlt', { dan: '01 02 03', killF: '07 08', sumMax: '29' }],
    ['qxc', { killF: '3456789', killB: G.range(14, 1).join(' '), sumMax: '3' }],
  ]) {
    const g = G.GAMES[id]
    const c = F.normalize(g, raw).cond
    const baseline = seeded(789, () => G.pickWith(id, 10, null, c))
    for (const key of ['any', '3', '4']) {
      const result = seeded(789, () => S.pick(id, 10, null, c, key))
      assert.equal(result.length, baseline.length)
      assert.equal(new Set(result.map(t => G.text(id, t))).size, result.length)
      assert(result.every(t => F.frontOK(g, t.red.map(Number), c) && t.blue.every(x => !c.killB.includes(+x))))
      assert(covered(id, result, +key || 0) >= covered(id, baseline, +key || 0))
    }
  }
})

test('人气排序取候选中分数低的整批；不改变默认方案的任意奖覆盖', () => {
  seeded(1, () => G.GAMES.ssq.pick(1))
  for (const id of ['ssq', 'dlt']) {
    const base = seeded(93, () => G.GAMES[id].pick(10))
    const batch = seeded(93, () => S.pick(id, 10, null, null, 'cold'))
    assert(S.crowdScore(id, batch, null) <= S.crowdScore(id, base, null))
    assert.equal(covered(id, batch, 0), covered(id, base, 0))
  }
  assert(!S.options('qxc').some(o => o.key === 'cold'))
  assert.equal(S.options('plw').length, 0)
})

test('冷门条件选号：窄候选也有随机性，平均模型分不高于起始批次', () => {
  for (const [id, sumMax] of [['ssq', '27'], ['dlt', '22']]) {
    const g = G.GAMES[id]
    const c = F.normalize(g, { sumMax }).cond
    const groups = new Set()
    for (let seed = 1; seed <= 6; seed++) {
      const base = seeded(seed, () => G.pickWith(id, 5, null, c))
      const result = seeded(seed, () => S.pick(id, 5, null, c, 'cold'))
      assert(result.every(t => F.frontOK(g, t.red.map(Number), c)))
      assert.equal(new Set(result.map(t => G.text(id, t))).size, 5)
      assert(S.crowdScore(id, result, null) <= S.crowdScore(id, base, null))
      groups.add(result.map(t => t.red.join()).sort().join('|'))
    }
    assert(groups.size > 1, id + ' 每次得到相同的前区组合')
  }
})

test('大乐透人气分与训练特征一致，复式按子注平均', () => {
  const latest = { red: ['02', '04', '17', '28', '33'] }
  const t = { red: ['02', '03', '04', '12', '34'], blue: ['01', '12'] }
  const weights = require('../miniprogram/dlt_crowd.js').weights
  // 重号 2、连对 2、最大间隔 22、跨度 32、同尾 2、奇偶偏差 1.5、和值偏差 35。
  const x = Array(47).fill(0).concat([2, 2, 22, 32, 2, 1.5, 35])
  for (const i of [2, 3, 4, 12, 34, 36, 47]) x[i - 1] = 1
  const expected = x.reduce((s, v, i) => s + v * weights[i], 0)
  assert(Math.abs(S.crowdScore('dlt', [t], latest) - expected) < 1e-8)
  const multi = { red: t.red.concat('35'), blue: ['01', '07', '12'] }
  const singles = multi.red.flatMap(a => multi.blue.map(b => ({ red: multi.red.filter(v => v !== a), blue: multi.blue.filter(v => v !== b) })))
  assert(Math.abs(S.crowdScore('dlt', [multi], latest) - S.crowdScore('dlt', singles, latest)) < 1e-8)
})
