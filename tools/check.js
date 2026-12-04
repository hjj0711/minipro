// node tools/check.js — 小程序逻辑自检（最后一项会联网拉真实开奖数据）
const assert = require('assert')
const { pick, score, sample6, withPrev, model } = require('../miniprogram/ssq.js')
const D = require('../miniprogram/draws.js')

// 1. JS 打分必须和 Python 训练时一致：随机组合里约 5% 落在 cut 以下
const coldShare = m => { let k = 0; for (let i = 0; i < 100000; i++) k += score(sample6(), m) <= m.cut; return k / 1e5 }
assert(Math.abs(coldShare(model) - 0.05) < 0.004, '冷门比例')
const live = withPrev([1, 2, 3, 4, 5, 6])
assert(live.cut !== model.cut && Math.abs(coldShare(live) - 0.05) < 0.004, '换上期号后重算的冷门线')

const t = pick(16)
assert.deepStrictEqual(t.map(x => x.blue), model.blues) // 16 注覆盖全部蓝球，冷门优先
for (const { red } of t) {
  assert(red.length === 6 && red.every((n, i) => n >= 1 && n <= 33 && (!i || n > red[i - 1])))
  assert(score(red, model) <= model.cut)
}

// 2. 下期推算（北京时间，周二四日 21:15）
const bj = s => Date.parse(s + '+08:00')
const up = (issue, date, now) => { const u = D.upcoming({ issue, date }, bj(now)); return [u.issue, u.text, u.missed] }
assert.deepStrictEqual(up('2026139', '2026-12-03', '2026-12-04T14:00:00'), ['2026140', '12月6日 周日 21:15', 0])
assert.deepStrictEqual(up('2026139', '2026-12-03', '2026-12-06T21:14:00'), ['2026140', '12月6日 周日 21:15', 0])
assert.deepStrictEqual(up('2026139', '2026-12-03', '2026-12-06T22:00:00'), ['2026141', '12月8日 周二 21:15', 1]) // 已开奖、数据未到
assert.deepStrictEqual(up('2026151', '2026-12-31', '2027-01-01T10:00:00'), ['2027001', '1月3日 周日 21:15', 0]) // 跨年
assert.strictEqual(D.left(bj('2026-12-06T21:15:00'), bj('2026-12-04T14:00:00')), '2 天 7 小时')
assert.strictEqual(D.left(bj('2026-12-06T21:15:00'), bj('2026-12-06T20:30:00')), '45 分钟')

// 3. 拉数据：raw.githubusercontent 失败（模拟国内打不开）→ 自动换 jsDelivr；10 分钟内不重复联网
const store = {}
const calls = []
global.wx = {
  getStorageSync: k => store[k] || '',
  setStorageSync: (k, v) => { store[k] = v },
  request({ url, success, fail }) {
    calls.push(url)
    if (url.includes('raw.githubusercontent')) return fail({ errMsg: 'request:fail timeout' })
    fetch(url).then(r => r.json()).then(data => success({ statusCode: 200, data }), fail)
  },
}
D.load().then(v => {
  assert.strictEqual(calls.length, 2)
  assert.strictEqual(v.list.length, 100)
  const d = v.list[0]
  assert(d.issue >= model.issue && d.red.length === 6 && /^\d\d$/.test(d.blue) && /^\d\d-\d\d 周.$/.test(d.day), JSON.stringify(d))
  assert(v.list.every((x, i) => !i || x.issue < v.list[i - 1].issue))
  return D.load().then(() => {
    assert.strictEqual(calls.length, 2, '缓存命中不该再联网')
    console.log(`ok：冷门比例 ${(coldShare(model) * 100).toFixed(1)}%，最新 ${d.issue}（${d.day}）${d.red.join(' ')} + ${d.blue}，经 ${calls[1].split('/')[2]}`)
  })
}).catch(e => { console.error(e); process.exit(1) })
