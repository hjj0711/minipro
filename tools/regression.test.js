// 纯离线回归：node --test tools/regression.test.js
const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const G = require('../miniprogram/games.js')
const draws = require('../miniprogram/draws.js')
const F = require('../miniprogram/filters.js')
const R = require('../miniprogram/records.js')
const gamePage = require('../miniprogram/pages/game/game.js')

const ssq = { issue: '2026075', redBalls: ['08', '12', '18', '21', '24', '30'], blueBall: '01' }
const three = { red: ['01', '02', '03', '08', '12', '18'], blue: ['02'] }
const lucky = { level: 7, money: 5, count: 9299611 }
const dlt = { frontBalls: ['03', '18', '19', '26', '34'], backBalls: ['06', '12'] }

test('双色球：福运奖只计启用期的 3+0，复式的 3+1 仍只中五等奖', () => {
  const parse = extra => G.GAMES.ssq.parse({ ...ssq, prizes: [lucky], ...extra })
  const t = { ...three, blue: ['01', '02', '03'] }
  const d = parse({})
  assert.deepEqual(G.breakdown('ssq', t, d), { 5: 1, 7: 2 })
  assert.equal(G.prize('ssq', t, d).money, 20)
  assert.equal(G.prizeTable('ssq', d).rows[6].cond, '3+0')
  assert.equal(G.level('ssq', three, parse({ luckyPrizeActive: false })), 0)
  assert.equal(G.level('ssq', three, parse({ issue: '2026013' })), 0)
  assert.equal(G.level('ssq', three, parse({ issue: '2026014', luckyPrizeActive: true })), 7)
})

test('大乐透：同一命中模式按四段期号分级，奖级表和金额使用同一版规则', () => {
  const t = { red: ['01', '02', '03', '18', '19'], blue: ['01', '02'] }
  for (const [issue, level] of [['07001', 8], ['14051', 8], ['14052', 6], ['19018', 6], ['19019', 9], ['26013', 9], ['26014', 7]]) {
    const d = G.GAMES.dlt.parse({ ...dlt, issue })
    assert.equal(G.level('dlt', t, d), level, issue)
    const rows = G.prizeTable('dlt', d).rows
    assert.equal(rows.length, level)
    assert.match(rows[level - 1].cond, /3\+0/)
    assert.equal(G.prize('dlt', t, d).big, level === 8, '缺失的早期八等奖不能套九级规则')
  }
  const d = G.GAMES.dlt.parse({ ...dlt, issue: '19018', prizes: [{ level: 3, money: 5652, count: 497 }] })
  assert.equal(G.prize('dlt', { red: ['01', '03', '18', '19', '26'], blue: d.blue }, d).text, '三等奖 ¥5652')
})

test('大乐透：优先公告，缺奖级时按开奖前奖池判断是否上调', () => {
  const parse = extra => G.GAMES.dlt.parse({ ...dlt, issue: '26014', ...extra })
  assert.deepEqual(parse({ poolBalanceBefore: 799999999, poolBalanceAfter: 8e8 }).money.slice(2), [5000, 300, 150, 15, 5])
  const d = parse({ poolBalanceBefore: 8e8, poolBalanceAfter: 0 })
  assert.deepEqual(d.money.slice(2), [6666, 380, 200, 18, 7])
  assert.equal(G.prizeTable('dlt', d).rows[2].money, '6,666 元')
  assert.equal(parse({ poolBalanceBefore: 8e8, prizes: [{ level: 3, money: 5000 }] }).money[2], 5000)
  assert.equal(parse({ prizes: [{ level: 3, money: 6666 }] }).money[6], 7)
})

test('七星彩：旧制按最长连续命中（含末位），20100 起按前六位和后区', () => {
  const parse = issue => G.GAMES.qxc.parse({ issue, numbers: '2381150'.split('') })
  const old = parse('20099')
  const t = { red: '239226'.split(''), blue: ['1'] }
  assert.equal(G.prize('qxc', t, old).text, '六等奖 ¥5')
  assert.equal(G.level('qxc', t, parse('20100')), 0)
  assert.equal(G.level('qxc', { red: '208010'.split(''), blue: ['0'] }, old), 0)
  assert.match(G.prizeTable('qxc', old).rows[5].cond, /连续.*2/)
  // 前五位全中；末两位各有两种选法，最长连续命中分别是 5、5、6、7 位。
  const multi = { red: ['2', '3', '8', '1', '1', '56'], blue: ['0', '1'] }
  assert.deepEqual(G.breakdown('qxc', multi, old), { 1: 1, 2: 1, 3: 2 })
})

const cond = (id, raw) => F.normalize(G.GAMES[id], raw).cond
test('复式：拒绝超量胆码、没有可选数字和放不下的必含数字', () => {
  for (const [id, f, b, p, raw] of [
    ['dlt', 6, 3, 0, { dan: '01 02 03 04 05 06 07' }],
    ['qxc', 2, 3, 0, { killF: '0123456789' }],
    ['plw', 2, 0, 1, { dan: '0123456' }],
  ]) {
    const c = cond(id, raw)
    assert.equal(F.check(G.GAMES[id], c, 'multi', [f, b, p]).ok, false, id)
    assert.equal(G.pickMultiWith(id, f, b, null, p, c), null, id)
  }
  const full = G.pickMultiWith('plw', 2, 0, null, 1, cond('plw', { dan: '012345' }))
  assert.equal(full.red.join('').split('').sort().join(''), '012345')
  const last = G.pickMultiWith('qxc', 2, 3, null, 0, cond('qxc', { killF: '123456789' }))
  assert.equal(G.bets('qxc', last), 3)
})

test('条件单式：前区不足时优先覆盖后区，组合耗尽才停止', () => {
  for (const [id, k, raw, n, backs] of [
    ['ssq', 16, { sumMax: '24' }, 16, 16],
    ['qxc', 15, { sumMax: '1' }, 15, 15],
    ['qxc', 20, { sumMax: '1', killB: '2 3 4 5 6 7 8 9 10 11 12 13 14' }, 14, 2],
    ['dlt', 20, { sumMax: '16', killB: '5 6 7 8 9 10 11 12' }, 12, 6],
  ]) {
    const ts = G.pickWith(id, k, null, cond(id, raw))
    assert.equal(ts.length, n, id)
    assert.equal(new Set(ts.map(t => G.text(id, t))).size, n, id)
    assert.equal(new Set(ts.slice(0, backs).map(t => t.blue.join())).size, backs, id)
  }
})

// 微信页面边界：模拟本地存储、setData 和请求，不访问线上服务。
let store, toasts, modals
beforeEach(() => {
  store = {}
  toasts = []
  modals = []
  global.wx = {
    getStorageSync: key => structuredClone(store[key]),
    setStorageSync: (key, value) => { store[key] = structuredClone(value) },
    showToast: ({ title }) => toasts.push(title),
    showModal: options => modals.push(options),
    vibrateShort() {},
  }
})

function page(def) {
  if (typeof def === 'string') {
    let config
    global.Page = p => { config = p }
    const file = require.resolve('../miniprogram/pages/' + def + '/' + def + '.js')
    delete require.cache[file]
    require(file)
    def = config
  }
  return { ...def, setData(data, done) {
    for (const [path, value] of Object.entries(data)) {
      const keys = path.split('.')
      const key = keys.pop()
      keys.reduce((o, k) => o[k], this.data)[key] = value
    }
    if (done) done()
  } }
}

test('开奖倒计时：数字和单位分开排版，跨天、整点及最后一分钟不丢信息', () => {
  const parts = minutes => draws.leftParts(minutes * 60e3, 0)
  assert.deepEqual(parts(26 * 60), [{ value: 1, unit: '天' }, { value: 2, unit: '小时' }])
  assert.deepEqual(parts(24 * 60 - 1), [{ value: 23, unit: '小时' }, { value: 59, unit: '分' }])
  assert.deepEqual(parts(60), [{ value: 1, unit: '小时' }, { value: 0, unit: '分' }])
  assert.deepEqual(parts(1), [{ value: 1, unit: '分钟' }])
  assert.deepEqual(parts(0.5), [])
  assert.equal(draws.left(26 * 3600e3, 0), '1 天 2 小时')
})

test('沉浸顶栏：对齐胶囊，窗口变化和胶囊无效时仍留出安全区', () => {
  wx.setNavigationBarTitle = () => {}
  wx.getWindowInfo = () => ({ windowWidth: 390, statusBarHeight: 47, safeArea: { top: 47 } })
  wx.getMenuButtonBoundingClientRect = () => ({ top: 53, height: 32, left: 296 })
  const p = page(gamePage('ssq'))
  p.onLoad()
  assert.equal(p.data.nav.top, 53)
  assert.equal(p.data.nav.height, 32)
  assert.equal(p.data.nav.bottom, 91)
  assert.ok(p.data.nav.right > 390 - 296)
  wx.getWindowInfo = () => ({ windowWidth: 320, statusBarHeight: 0, safeArea: { top: 24 } })
  wx.getMenuButtonBoundingClientRect = () => ({ top: 0, height: 0, left: 0 })
  p.onResize()
  assert.equal(p.data.nav.bottom, 24 + 44)
  assert.ok(p.data.nav.top >= 24)
  wx.getMenuButtonBoundingClientRect = () => { throw Error('unavailable') }
  p.onResize()
  assert.equal(p.data.nav.bottom, 24 + 44)
})

test('沉浸顶栏：只在越过阈值时更新，回顶和下拉刷新恢复透明', () => {
  const p = page(gamePage('qxc'))
  const updates = []
  p.setData = patch => { Object.assign(p.data, patch); updates.push(p.data.raised) }
  for (const scrollTop of [0, 2, 24, 105, 420, 18, 0, -40]) {
    p.onScroll({ detail: { scrollTop } })
  }
  assert.deepEqual(updates, [true, false])
})

test('四个彩种：弹窗独占底栏，关闭、切走和卸载都能恢复', () => {
  for (const id of ['ssq', 'dlt', 'qxc', 'plw']) {
    const p = page(gamePage(id))
    const bar = { setData(data) { Object.assign(this, data) } }
    p.getTabBar = () => bar
    p.onAlgo()
    assert.equal(bar.dialogOpen, true)
    assert.equal(p.data.dialog, 'algo')
    assert.equal(p.data.info.title, p.data.strategy.name)
    p.closeDialog()
    assert.equal(bar.dialogOpen, false)
    p.onPrize()
    assert.equal(p.data.dialog, 'prize')
    assert.equal(bar.dialogOpen, true)
    p.onHide()
    assert.equal(p.data.dialog, '')
    assert.equal(bar.dialogOpen, false)
    p.onAlgo()
    p.onUnload()
    assert.equal(bar.dialogOpen, false)
  }
})

test('出码：输入后立即点击，不让旧校验或纯非法输入覆盖上一张票', () => {
  const p = page(gamePage('dlt'))
  p.setData({ mode: 'multi', condOn: true, next: { issue: '26139' } })
  const type = value => p.onCondInput({ currentTarget: { dataset: { k: 'dan' } }, detail: { value } })
  try {
    type('01')
    p.onPick()
    assert.equal(p.data.saved.bets, 18)
    const saved = store['tickets.dlt']
    for (const invalid of ['01 02 03 04 05 06 07', '99']) {
      type(invalid)
      p.onPick()
      assert.equal(toasts.length > 0, true, invalid)
      assert.deepEqual(store['tickets.dlt'], saved)
      assert.deepEqual(p.data.saved, saved)
      toasts.length = 0
    }
  } finally { clearTimeout(p.condTimer) }
})

test('策略：按彩种记忆，切换不会改写之前的结果，恢复默认兼容旧数据', () => {
  wx.setNavigationBarTitle = () => {}
  const p = page(gamePage('dlt'))
  p.onLoad()
  assert.equal(p.data.strategy.key, 'any')
  p.setData({ next: { issue: '26143' } })
  p.onStrategy({ currentTarget: { dataset: { key: '3' } } })
  p.onPick()
  const shown = p.data.saved.coverage
  assert.equal(shown.count, 1950)
  assert.equal(shown.key, '3')
  assert.equal(shown.space, 21425712)
  p.onStrategy({ currentTarget: { dataset: { key: '4' } } })
  assert.deepEqual(p.data.saved.coverage, shown)
  const again = page(gamePage('dlt'))
  again.onLoad()
  assert.equal(again.data.strategy.key, '4')
  assert.deepEqual(again.data.saved.coverage, shown)
  again.setData({ next: { issue: '26143' } })
  again.onMode({ currentTarget: { dataset: { mode: 'multi' } } })
  again.onPick()
  assert.equal(again.data.saved.bets, 18)
  assert.equal(again.data.saved.coverage.key, '4')
  assert.ok(again.data.saved.coverage.count > 0)
  store['strategy.v1.qxc'] = 'cold'
  const other = page(gamePage('qxc'))
  other.onLoad()
  assert.equal(other.data.strategy.key, 'any')
  assert.equal(page(gamePage('plw')).data.strategies.length, 0)
})

test('手工录入：已加入的七星彩改回旧期后，末位 10–14 不能保存', () => {
  const p = page('entry')
  p.use('qxc')
  p.setData({ issue: '20100', digitsText: '123456', backText: '0 12' })
  p.onAdd()
  p.onIssue({ detail: { value: '20099' } })
  p.onSave()
  assert.equal(modals.length, 0)
  assert.equal(toasts.length, 1)
  p.onIssue({ detail: { value: '20100' } })
  p.onSave()
  assert.equal(modals.length, 1)
})

test('账本：本地保留福运奖状态，旧记录缺少状态时不能断言未中奖', () => {
  R.add('ssq', ssq.issue, [three], 'manual')
  R.settle('ssq', [G.GAMES.ssq.parse({ ...ssq, luckyPrizeActive: true, prizes: [lucky] })])
  assert.equal(R.view(R.all()).rows[0].tickets[0].prize, '福运奖 ¥5')
  store.records[0].draw = { red: ssq.redBalls, blue: [ssq.blueBall], money: [0, 0, 3000, 200, 10, 5] }
  assert.match(R.view(R.all()).rows[0].wonText, /待确认/)
  store.records[0].draw.luckyPrizeActive = false
  assert.equal(R.view(R.all()).rows[0].wonText, '')
})

test('账本：旧版存储按记录期号恢复规则，旧九级金额不套到八级', () => {
  const record = {
    issue: '14051', game: 'dlt',
    tickets: [{ red: ['01', '02', '03', '18', '19'], blue: ['01', '02'] }],
    draw: { red: dlt.frontBalls, blue: dlt.backBalls, old: true, money: [0, 0, 10000, 3000, 300, 200, 100, 15, 5] },
  }
  const row = R.view([record]).rows[0]
  assert.equal(row.tickets[0].prize, '八等奖 奖金待确认')
  assert.equal(row.won, 0)
})

test('账本：多张票中只重查未确认的票，并保留已知的奖金', async () => {
  const p = page('mine')
  const id = R.add('ssq', ssq.issue, [three, { ...three, blue: ['03'] }], 'manual')
  R.settle('ssq', [{ issue: ssq.issue, red: ssq.redBalls, blue: [ssq.blueBall], money: [] }])
  const known = { ticketCount: 1, prizes: [{ level: 7, count: 1 }], totalMoney: 5 }
  R.setResult(id, [known, { ...known, totalMoney: null }])
  const requested = []
  wx.request = ({ data, success }) => {
    requested.push(data.selection.blueBalls[0])
    success({ statusCode: 200, data: { data: known } })
  }
  await p.settleAll()
  assert.deepEqual(requested, ['03'])
  assert.equal(p.data.stats.win, 10)
  assert.equal(p.data.rows[0].verified, true)
})

test('账本：同张复式的已知小计不因浮动奖消失，确认后用总额替换', () => {
  const ticket = { red: ['01', ...ssq.redBalls], blue: [ssq.blueBall] }
  const id = R.add('ssq', ssq.issue, [ticket], 'manual')
  R.settle('ssq', [G.GAMES.ssq.parse(ssq)])
  const result = totalMoney => [{
    ticketCount: 7, totalMoney,
    prizes: [{ level: 1, count: 1, totalMoney: totalMoney == null ? null : totalMoney - 18000 },
      { level: 3, count: 6, totalMoney: 18000 }],
  }]
  R.setResult(id, result(null))
  const pending = R.view(R.all())
  assert.equal(pending.stats.win, 18000)
  assert.equal(pending.rows[0].wonText, '中奖 ¥18000 + 待确认')
  R.setResult(id, result(7858223))
  R.setResult(id, result(null))
  const final = R.view(R.all())
  assert.equal(final.stats.win, 7858223)
  assert.equal(final.rows[0].verified, true)
})

test('账本：奖金未公布时不标已核奖、回报不按零计，重查到金额后停止', async () => {
  const p = page('mine')
  R.add('ssq', ssq.issue, [three], 'manual')
  R.settle('ssq', [{ issue: ssq.issue, red: ssq.redBalls, blue: [ssq.blueBall], money: [] }])
  let n = 0
  wx.request = ({ success }) => {
    n++
    success({ statusCode: 200, data: { data: { ticketCount: 1, prizes: [{ level: 7, count: 1 }], totalMoney: n === 1 ? null : 5 } } })
  }
  await p.settleAll()
  assert.equal(p.data.rows[0].verified, false)
  assert.match(p.data.rows[0].wonText, /待确认/)
  assert.equal(p.data.stats.rate, '待确认')
  await Promise.all([p.settleAll(true), p.settleAll(true)])
  assert.equal(p.data.rows[0].verified, true)
  assert.equal(p.data.stats.win, 5)
  await p.settleAll(true)
  assert.equal(n, 2)
})

test('账本：批量查期和核奖失败都能手动重试，已确认的零奖金无需重查', async () => {
  const p = page('mine')
  R.add('ssq', ssq.issue, [three], 'manual')
  let batch = 0, checks = 0
  wx.request = ({ url, success, fail }) => {
    const ok = data => success({ statusCode: 200, data: { data } })
    const d = { ...ssq, drawDate: '2026-07-02', luckyPrizeActive: false }
    if (url.endsWith('latest')) return ok({ ssq: { ...d, issue: '2026076' } })
    if (url.includes('?issues=')) return ++batch === 1 ? fail() : ok([d])
    if (url.endsWith('/check')) return ++checks === 1 ? fail() : ok({ ticketCount: 1, prizes: [], totalMoney: 0 })
    throw Error(url)
  }
  await p.settleAll()
  assert.equal(p.data.stats.pending, 1)
  await p.settleAll(true)
  assert.equal(p.data.stats.pending, 0)
  assert.equal(p.data.rows[0].verified, false)
  await p.settleAll(true)
  assert.equal(p.data.rows[0].verified, true)
  await p.settleAll(true)
  assert.deepEqual([batch, checks], [2, 2])
})
