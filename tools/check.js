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
for (const { red } of t16) assert(red.length === 6 && red.every((n, i) => n >= 1 && n <= 33 && (!i || n > red[i - 1])) && score(red, model) <= model.cut)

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
assert.strictEqual(G.text({ red: ['01', '02'], blue: ['03', '04'] }), '01 02 + 03 04')
assert.strictEqual(G.text({ red: q('12345'), blue: [] }), '1 2 3 4 5')

// 3. 拉数据：模拟 malou.site 后端（按接口文档的格式，号码取自 GitHub 上的真实开奖数据）
//    这台机器连不上 malou.site，所以不测真接口，只测我们对文档格式的解析、出错处理和缓存
const RAW = 'https://raw.githubusercontent.com/terry2010/china-lottery-caipiao-data/HEAD/data/'
const API_SHAPE = {
  ssq: d => ({ issue: d.issue, drawDate: d.date, redBalls: d.front, blueBall: d.back[0] }),
  dlt: d => ({ issue: d.issue, drawDate: d.date, frontBalls: d.front, backBalls: d.back }),
  qxc: d => ({ issue: d.issue, drawDate: d.date, numbers: d.numbers }),
  plw: d => ({ issue: d.issue, drawDate: d.date, numbers: d.numbers }),
}
const store = {}
const calls = []
let fail502 = false
let sloppy = false // 模拟后端不管 limit、按旧到新返回
global.wx = {
  getStorageSync: k => store[k] || '',
  setStorageSync: (k, v) => { store[k] = v },
  request({ url, success, fail }) {
    calls.push(url)
    const m = url.match(/^https:\/\/malou\.site\/api\/lottery\/(\w+)(?:\/(\d+)|\?page=1&limit=100)$/)
    if (!m) return fail({ errMsg: 'unexpected url ' + url })
    if (fail502) return success({ statusCode: 502, data: { error: { code: 'LOTTERY_UPSTREAM_ERROR' } } })
    fetch(RAW + m[1] + '.json').then(r => r.json()).then(j => {
      const rows = j.data.sort((a, b) => (a.issue < b.issue ? 1 : -1)).map(API_SHAPE[m[1]])
      if (!m[2]) return success({ statusCode: 200, data: { data: sloppy ? rows.slice().reverse() : rows.slice(0, 100), pagination: { page: 1, limit: 100 } } })
      const one = rows.filter(r => r.issue === m[2])[0]
      success(one ? { statusCode: 200, data: { data: one } } : { statusCode: 404, data: { error: { code: 'LOTTERY_DRAW_NOT_FOUND' } } })
    }, fail)
  },
}
const SHAPE = { ssq: [6, 1, 6], dlt: [5, 2, 7], qxc: [6, 1, 6], plw: [5, 0, 1] }
const MONEY = { ssq: '0,0,3000,200,10,5', dlt: '0,0,5000,300,150,15,5', qxc: '0,0,3000,500,30,5', plw: '100000' } // 接口没给奖金：按规则
Promise.all(G.IDS.map(id => D.load(id).then(v => [id, v]))).then(res => {
  assert.strictEqual(calls.length, 4)
  for (const [id, v] of res) {
    const d = v.list[0]
    assert.strictEqual(v.list.length, 100, id)
    assert.deepStrictEqual([d.red.length, d.blue.length, d.money.length], SHAPE[id], id + ' ' + JSON.stringify(d))
    assert(/^\d\d-\d\d 周.$/.test(d.day) && d.issue.length === G.GAMES[id].issueLen, id + ' ' + d.day + ' ' + d.issue)
    assert(v.list.every((x, i) => !i || x.issue < v.list[i - 1].issue), id + ' 倒序')
    assert.strictEqual(d.money.join(), MONEY[id], id + ' 奖金')
  }
  return D.load('ssq').then(() => {
    assert.strictEqual(calls.length, 4, '缓存命中不该再联网')
    fail502 = true
    return D.load('dlt', true).then(() => assert.fail('502 应该失败'), e => assert(/502/.test(e.message)))
  }).then(() => {
    fail502 = false
    assert.strictEqual(store['draws.v3.dlt'].list.length, 100, '失败不能冲掉缓存')
    sloppy = true
    return D.load('plw', true).then(v => {
      sloppy = false
      assert(v.list.length === 100 && v.list[0].issue === res[3][1].list[0].issue, '后端不管 limit/排序时只留最新 100 期')
      return D.one('dlt', '07056')
    }).then(d => assert.deepStrictEqual([d.issue, d.date, d.red.length, !!d.old], ['07056', '2007-10-06', 5, true], '老期号保留前导零、按旧规'))
  }).then(() => D.one('ssq', '2099001').then(() => assert.fail('不存在的期号应该失败'), e => assert(/404/.test(e.message))))
    .then(() => {
      ledger(res)
      console.log('ok：' + res.map(([id, v]) => `${G.GAMES[id].name} ${v.list[0].issue} ${G.text(v.list[0])}`).join('；'))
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
  R.add('dlt', '99001', [{ red: ['01', '02', '03', '04', '05'], blue: ['01', '02'] }], 'pick') // 还没开奖
  R.add('dlt', '99001', [{ red: ['06', '07', '08', '09', '10'], blue: ['03', '04'] }], 'manual') // 同一期再记一笔
  G.IDS.forEach((id, i) => R.settle(id, res[i][1].list))
  const { rows, stats } = R.view(R.all())
  assert.deepStrictEqual(rows.map(r => r.game), ['dlt', 'dlt', 'plw', 'ssq', 'ssq'])
  rows.shift()
  assert.deepStrictEqual(rows[2].tickets.map(t => t.prize), ['一等奖 浮动奖', '', '六等奖 ¥5'])
  assert.strictEqual(rows[2].wonText, '中奖 ¥5 + 浮动奖')
  assert.strictEqual(rows[3].tickets[0].prize, '一等奖 浮动奖', 'v1 旧记录也能兑')
  assert.strictEqual(rows[3].wonText, '中大奖！以官方公告为准')
  assert.strictEqual(rows[1].tickets[0].prize, '一等奖 ¥100000')
  assert(rows[2].tickets[1].red.every(b => b.miss) && !rows[2].tickets[0].blue[0].miss)
  assert(!rows[0].draw && rows[0].tickets[0].red.every(b => !b.miss), '待开奖的号不算没中')
  assert.deepStrictEqual(stats, { cost: 14, paid: 10, win: 5 + 100000, pending: 1, tickets: 7 }) // 同一期两笔只算 1 期待开奖
  R.remove(rows[0].id)
  assert.strictEqual(R.all().length, 4)
}
