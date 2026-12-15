// 四个彩种 tab 共用的页面：pages/<彩种>/<彩种>.js 里 Page(require('../game/game.js')('dlt'))
const { GAMES, IDS, PRESETS, mark, bets, sizeInfo, text, pad, range, yuan, prizeTable } = require('../../games.js')
const F = require('../../filters.js')
const Strategy = require('../../strategy.js')
const draws = require('../../draws.js')
const STATS = require('../../stats.js') // tools/backtest.js 生成的回测数据
const records = require('../../records.js')

// 玄学签文：只负责快乐，不负责概率
const SIGNS = [
  '掐指一算：宜随缘，忌跟风。',
  '天机不可泄露——主要是天机也不知道。',
  '夜观星象：概率纹丝不动。',
  '心诚则灵，心不诚也一样灵。',
  '财神托梦：他也只会机选。',
  '本卦无吉无凶，期望值略负。',
  '风水提示：号码宜随缘，钱包宜紧。',
  '今日宜花两块，忌花两万。',
  '大师开光完毕，概率纹丝不动。',
  '签筒摇了三次，结论都是：理性购彩。',
  '八卦显示：上期号码与本期毫无关系。',
  '今日运势：中奖前请先买票。',
  '若中头奖，记得回来还愿。',
]
const EXTRA = { // 各彩种主题签
  ssq: ['选号有冷热，开奖不看人气。', '紫气东来，概率照旧。', '贫道算不出头奖，也算不出谁来分奖。',
    '夜观星象：头奖概率依旧是 1/17,721,088。', '红蓝相生，阴阳调和，概率照旧。'],
  dlt: ['招财进宝：铜钱叮当响，概率不声张。', '大乐透，乐在其中，透在钱包。', '财神说：后区错开，雨露均沾。'],
  qxc: ['北斗七星对七个号，星星不保证中奖。', '夜观北斗：斗柄指向理性购彩。', '七星连珠是天象，七位全中是运气。'],
  plw: ['排列5 不分奖，大师也没法帮你少分。', '五行俱全，概率不全。', '金木水火土，排来排去都是十万分之一。'],
}

// 策略说明：计算步骤、适用范围和回测数据
const ALGO = {
  ssq: {
    how: ['无条件单式：蓝球错开，任意两注红球尽量只共用 1 个号或不共用。', '红球优先从模型估计人气最低的 5% 里抽，凑不出再逐级放宽。', '有条件时只在可选范围内替换，重新计算整批覆盖，增加才采用。'],
    effect: '蓝球错开、红球少重复，可以减少同一批号码的中奖范围重叠。冷门只表示模型估计选这些号的人少，不会提高单注头奖概率，也不保证分到更多奖金。',
  },
  dlt: {
    how: ['无条件单式：按注数使用预先搜索的模板，覆盖数由全部 21,425,712 种开奖计算。', '随机换号保持模板结构，不改变整批覆盖。', '有条件时保留后区，尝试减少前区重复覆盖，重新计算确认增加后才换号。'],
    effect: '模板优化的是同一批号码「至少中一注任意奖」的概率。冷门只表示模型估计选这些号的人少，不会提高单注头奖概率，也不保证分到更多奖金。',
  },
  qxc: {
    how: ['无条件单式：前六位各自错开数字；11–14 注用预先算好的均衡排法，再随机换数字。', '后区 0–14 轮换。前 15 注可用全部后区时，至少有一注命中后区。', '有条件时尝试替换前区并重新计算，覆盖增加才采用。'],
    effect: '单注中奖概率不变。无条件 10 注单式覆盖全部 1,500 万种开奖中的 1,078.8 万种，至少中一注常规奖的概率为 71.92%。',
  },
  plw: {
    how: ['5 位每位 0–9，均匀随机', '同一批号码不重复', '复式：随机挑几位多选，所有排列都买下'],
    effect: '固定 10 万元、不分奖。任意不重复的 k 注，「至少中一注」的概率都精确等于 k/100000，期望也一样，换选号方式改变不了。',
  },
}
// k 注「至少中一注」的精确概率：双色球是定理 P*(k)；大乐透是模板值；七星彩是拉丁覆盖精确值
const TPL = require('../../dlt_templates.js')
// 七星彩：拉丁覆盖（k=11–14 用均衡模板）+ 后区不重复的精确 P（全枚举 1500 万）；每次出码都是同一个值
const QXC_P = [0, 0.08146, 0.160789, 0.237992, 0.313072, 0.386033, 0.45688, 0.525616, 0.592245, 0.656772, 0.7192, 0.779155, 0.837213, 0.893374, 0.947634, 1]
const EXACT = {
  ssq: k => (k >= 16 ? 1 : 1 - (16 - k) / 16 * (1 - k * 5428 / 1107568)),
  dlt: k => TPL.t[k].p,
  qxc: k => (k >= 15 ? 1 : QXC_P[k]),
}
const pct = x => Math.round(x * 1000) / 10 + '%'
const wan = n => (n >= 1e4 ? Math.round(n / 1e3) / 10 + ' 万' : String(n))

function algoInfo(id, strategy) {
  const g = GAMES[id]
  if (strategy.key === 'cold') {
    const ssq = id === 'ssq'
    return {
      title: strategy.name,
      how: [
        ssq ? '按历史销量、四等奖和六等奖注数估计号码人气，考虑与上期的重号。'
          : '用历史销量和 4+1 中奖注数估计人气，考虑重号、间隔、连号、同尾和奇偶分布。',
        '无条件单式在 6 批同规格的候选中选平均人气分较低的一批。有条件时只在符合条件的号码里比较。',
        '复式比较子注的平均人气分，不增加注数。',
      ],
      rows: [], effect: strategy.hint, foot: '人气是模型估计，并非实际购买人数。开奖仍是随机的。',
    }
  }
  if (+strategy.key) {
    const hits = Object.keys(g.levels).filter(k => g.levels[k] === +strategy.key)
    return {
      title: strategy.name,
      how: [
        (id === 'qxc' ? '前六位按位命中 + 后区：' : '前区命中 + 后区命中：') + hits.join(' 或 ') + '。',
        '统计至少有一注恰中该奖级的开奖组合。同期开奖即使有多注命中，也只统计一次。',
        '条件选号时尝试替换重叠较多的号码，只有重新计算后目标覆盖增加，才采用替换结果。',
      ],
      rows: [], effect: '若原方案已经没有重复覆盖，就保留原方案。固定规格的复式换号不改变覆盖概率。',
      foot: '目标奖级的覆盖增加时，其他奖级的覆盖也可能下降。不能预测开奖号码。',
    }
  }
  const s = STATS.games[id]
  const t = s.theory
  const rows = []
  if (id === 'plw') { // 每注十万分之一，百分比没意义：直接比中了几注
    const hits = r => Math.round(r.fixedReturn * r.tickets * 2 / 1e5)
    rows.push({ k: `${wan(s.algo.tickets)}注回测`, v: `中奖 ${hits(s.algo)} 注` })
    rows.push({ k: '同注数对照', v: `机选 ${hits(s.random)} 注 · 理论 ${Math.round(t.win * s.algo.tickets)} 注` })
    rows.push({ k: '单注中奖率', v: `1 / ${wan(t.jackpot)}` })
  } else {
    const ex = EXACT[id] // 双色球 / 大乐透 / 七星彩：精确值（全枚举），排列5 另算
    rows.push({ k: '10 注至少中一注', v: pct(ex(10)), ref: '机选 ' + pct(1 - Math.pow(1 - ex(1), 10)) })
    rows.push({ k: '单注中奖率', v: `1 / ${t.winOneIn}`, ref: '与机选相同' })
    rows.push({ k: '单注头奖概率', v: `1 / ${wan(t.jackpot)}` })
  }
  rows.push({ k: '复式兑奖核对', v: `${wan(s.verify.bets)}注逐注一致` })
  const scope = `概率按无条件单式精确计算后取近似值${id === 'ssq' ? '，不含福运奖' : ''}。实际出号另算整批覆盖。`
  return {
    title: strategy.name, how: ALGO[id].how, effect: ALGO[id].effect, rows,
    foot: `${scope}回测 ${s.from}–${s.to} 期，共 ${s.draws} 期，每期 ${STATS.perDraw} 注，重复 ${STATS.repeat} 次。理性购彩。`,
  }
}

// 胶囊和状态栏的坐标都是 px，不随设计稿的 rpx 缩放。
function navLayout() {
  const win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync ? wx.getSystemInfoSync() : {}
  const status = win.statusBarHeight || (win.safeArea && win.safeArea.top) || 20
  let menu
  try {
    menu = wx.getMenuButtonBoundingClientRect && wx.getMenuButtonBoundingClientRect()
  } catch (_) { /* 部分客户端首次加载取不到胶囊，按 44px 导航行回退。 */ }
  const valid = menu && menu.top >= status && menu.height > 0
  const gap = valid ? menu.top - status : 6
  const height = valid ? menu.height : 32
  const right = valid && menu.left > 0 && menu.left < win.windowWidth ? win.windowWidth - menu.left + 12 : 108
  return { top: status + gap, height, right, bottom: status + gap * 2 + height }
}

module.exports = id => {
  const g = GAMES[id]
  const signs = SIGNS.concat(EXTRA[id] || [])
  const sign = () => signs[Math.floor(Math.random() * signs.length)]
  const show = t => mark(id, t, null) // 还没开奖的号：全部正常显示
  const KEY = 'tickets.' + id
  const SKEY = 'strategy.v1.' + id
  const strategies = Strategy.options(id)
  const initial = strategies[0] || { key: 'any', name: g.algo }
  const M = g.multi
  const presets = PRESETS[id].map(([f, b, p = 0]) => Object.assign({ f, b, p }, sizeInfo(id, f, b, p)))
  // 出码条件（胆码、杀号、奇偶、大小、和值、跨度、连号）：输入框原文存本机，开关关掉时不生效但不清空
  const CKEY = 'cond.v1.' + id
  const EMPTY = { dan: '', killF: '', killB: '', odd: '', big: '', sumMin: '', sumMax: '', spanMin: '', spanMax: '', lian: '' }
  const bd = F.bounds(g)
  const bigFrom = F.bigFrom(g)
  const copt = {
    isBall: g.kind === 'balls', hasBack: g.back > 0,
    odds: range(g.front + 1, 0).map(k => ({ v: String(k), label: `${k}奇${g.front - k}偶` })),
    bigs: range(g.front + 1, 0).map(k => ({ v: String(k), label: `${k}大${g.front - k}小` })),
    bigHint: g.kind === 'balls' ? `大号 ${pad(bigFrom)}–${g.pool[0]}` : '大数 5–9',
    sumHint: bd.sum, spanHint: bd.span,
  }
  function condSummary(c) { // 开关旁边的一行摘要
    const parts = []
    if (c.dan.length) parts.push((g.kind === 'balls' ? '胆' : '含') + c.dan.length)
    if (c.killF.length) parts.push('杀' + c.killF.length)
    if (c.killB.length) parts.push('后杀' + c.killB.length)
    if (c.odd != null) parts.push(`${c.odd}奇${g.front - c.odd}偶`)
    if (c.big != null) parts.push(`${c.big}大${g.front - c.big}小`)
    if (c.sum[0] != null || c.sum[1] != null) parts.push(`和${c.sum[0] == null ? '' : c.sum[0]}–${c.sum[1] == null ? '' : c.sum[1]}`)
    if (c.span[0] != null || c.span[1] != null) parts.push(`跨${c.span[0] == null ? '' : c.span[0]}–${c.span[1] == null ? '' : c.span[1]}`)
    if (c.lian) parts.push(c.lian === 'none' ? '无连号' : '有连号')
    return parts.length ? parts.join(' · ') : '未设置'
  }

  return {
    data: {
      g: { id, name: g.name, kind: g.kind, algo: g.algo, ...g.theme },
      nav: null, raised: false, refreshing: false, scrollInto: '',
      skel: range(g.front + g.back, 0),
      status: 'loading', latest: null, next: null, pool: null, count: id === 'plw' ? 5 : 10, saved: null, shown: [], sign: sign(),
      // 复式选号器
      strategies, strategy: initial, dialog: '', info: null, prize: null,
      mode: 'single', mf: M.init[0], mb: M.init[1], mp: M.init[2] || 0, mi: sizeInfo(id, ...M.init), presets,
      m: { labels: M.labels, front: M.front, back: M.back, positions: M.positions || null, hasBack: M.back[1] > 0 },
      lim: { front: M.front, back: M.back }, // 复式步进器的范围（开了杀号会收紧）
      condOn: false, cf: Object.assign({}, EMPTY), cinfo: { ok: true, msg: '' }, condSum: '未设置', copt,
    },

    onLoad() {
      const c = draws.cached(id)
      this.draw = draws.cachedLatest(id) || (c && c.list[0]) // 上期开奖：先用缓存秒开
      const saved = wx.getStorageSync(KEY) || null
      const preferred = wx.getStorageSync(SKEY)
      const strategy = strategies.find(o => o.key === preferred) || initial
      if (saved && !saved.bets) saved.bets = saved.tickets.length // 旧版本只有单式
      this.setData({ nav: navLayout(), strategy, saved, shown: saved ? saved.tickets.map(show) : [], status: this.draw ? 'ok' : 'loading' })
      const cs = wx.getStorageSync(CKEY)
      if (cs) this.setData({ condOn: !!cs.on, cf: Object.assign({}, EMPTY, cs.cf) })
      this.updateCond()
    },

    onResize() { this.setData({ nav: navLayout() }) },

    onScroll(e) {
      // 真正越过阈值才通知视图，避免每帧把滚动位置发回去。
      const raised = e.detail.scrollTop > (this.data.raised ? 2 : 10)
      if (raised !== this.data.raised) this.setData({ raised })
    },

    // ---- 出码条件 ----
    cond() { return F.normalize(g, this.data.cf) },
    updateCond() { // 重新检查条件：能不能出、剩多少组合；收紧复式步进器；存本机
      clearTimeout(this.condTimer)
      this.condTimer = null
      wx.setStorageSync(CKEY, { on: this.data.condOn, cf: this.data.cf })
      const { cond, errors } = this.cond()
      const on = this.data.condOn && F.isActive(cond)
      const multi = this.data.mode === 'multi'
      let lim = { front: M.front, back: M.back }
      let cinfo = { ok: true, msg: '' }
      if (this.data.condOn) {
        const r = F.check(g, cond, multi ? 'multi' : 'single', [this.data.mf, this.data.mb, this.data.mp])
        cinfo = errors.length ? { ok: false, msg: errors.join('；') } : { ok: r.ok, msg: on ? r.msg : '还没设置条件，出码和平常一样' }
        if (on) { // 复式能选的个数不能超过杀号后剩下的
          const lo = g.kind === 'balls' ? Math.max(M.front[0], Math.min(cond.dan.length, M.front[1])) : M.front[0]
          lim = { front: [lo, Math.max(lo, Math.min(M.front[1], r.frontPool))], back: [M.back[0], Math.max(M.back[0], Math.min(M.back[1], r.backPool))] }
        }
      }
      const presets = this.data.presets.map(p => Object.assign({}, p, { off: p.f < lim.front[0] || p.f > lim.front[1] || p.b > lim.back[1] }))
      this.setData({ cinfo, lim, presets, condSum: this.data.condOn ? condSummary(cond) : '关' })
      // 当前复式个数超出新范围：夹回去（会再检查一次）
      const f = Math.min(lim.front[1], Math.max(lim.front[0], this.data.mf))
      const b = Math.min(lim.back[1], Math.max(lim.back[0], this.data.mb))
      if (f !== this.data.mf || b !== this.data.mb) this.sizes(f, b, this.data.mp)
    },
    onCondSwitch(e) { this.setData({ condOn: e.detail.value }); this.updateCond() },
    onCondInput(e) { // 打字时稍等一下再算（双色球要数 110 万个组合）
      this.setData({ ['cf.' + e.currentTarget.dataset.k]: e.detail.value })
      clearTimeout(this.condTimer)
      this.condTimer = setTimeout(() => this.updateCond(), 300)
    },
    onCondPick(e) { // 奇偶 / 大小 / 连号的选项，再点一次取消
      const { k, v } = e.currentTarget.dataset
      this.setData({ ['cf.' + k]: this.data.cf[k] === String(v) ? '' : String(v) })
      this.updateCond()
    },
    onCondClear() { this.setData({ cf: Object.assign({}, EMPTY) }); this.updateCond() },

    onShow() { // tab 页不会销毁：每次显示都刷新倒计时，并拉新开奖（自带节流，没新开奖不联网）
      const bar = this.getTabBar && this.getTabBar()
      if (bar) bar.setData({ selected: IDS.indexOf(id), dialogOpen: !!this.data.dialog })
      this.syncBought()
      this.render()
      this.refresh()
      clearInterval(this.timer)
      this.timer = setInterval(() => this.onTick(), 30e3) // 停在页面上也会到点换期
    },

    onHide() { clearInterval(this.timer); this.closeDialog() },

    syncBought() { // 在「我的」里删了这条记录，回来时按钮要变回「我买了」
      const s = this.data.saved
      if (!s || !s.bought || records.has(id, s)) return
      this.setData({ 'saved.bought': false, 'saved.recordId': null })
      wx.setStorageSync(KEY, this.data.saved)
    },
    onUnload() { clearInterval(this.timer); clearTimeout(this.condTimer); this.closeDialog() },

    onTick() { // 每 30 秒刷新倒计时；过了开奖时间、或已开奖但数据还没到，就悄悄去拉（/latest 限 10 分钟一次）
      const before = this.data.next && this.data.next.issue
      this.render()
      if (this.data.next.issue !== before || this.data.next.missed > 0) this.refresh(false, true)
    },

    onPullDownRefresh() { // 下拉：不管缓存，强制拉最新开奖
      const before = this.draw && this.draw.issue
      this.setData({ refreshing: true })
      this.refresh(true).then(ok => {
        this.setData({ refreshing: false }) // 收起 scroll-view 的下拉刷新
        const now = this.draw && this.draw.issue
        if (ok) wx.showToast({ title: now !== before ? `已更新到第 ${now} 期` : '已是最新', icon: 'none' })
      })
    },

    onSign() { this.setData({ sign: sign() }) },

    // 自定义 tab 独立于页面的层叠上下文。弹窗期间移除底栏，避免遮挡和误触。
    setDialog(dialog) {
      const bar = this.getTabBar && this.getTabBar()
      if (bar) bar.setData({ dialogOpen: !!dialog })
      this.setData({ dialog, info: dialog === 'algo' ? algoInfo(id, this.data.strategy) : null })
    },
    onPrize() { this.setDialog('prize') },
    onAlgo() { this.setDialog('algo') },
    closeDialog() { if (this.data.dialog) this.setDialog('') },
    onStrategy(e) {
      const strategy = strategies.find(o => o.key === String(e.currentTarget.dataset.key))
      if (!strategy || this.data.strategy.key === strategy.key) return
      this.setData({ strategy })
      wx.setStorageSync(SKEY, strategy.key)
    },
    noop() {},

    refresh(force, quiet) { // 返回是否拉成功；quiet：后台轮询失败不弹提示
      const latest = draws.latest(force).then(all => all[id] || draws.load(id, force).then(v => v.list[0])) // /latest 缺这个彩种就退回往期列表
      return Promise.all([latest, draws.next(id)])
        .then(([d]) => { this.draw = d; this.setData({ status: 'ok' }); this.render(); return true })
        .catch(() => {
          draws.next(id).then(() => this.render()) // 开奖数据拉不到，下期排期也许还能拿到
          if (!this.draw) this.setData({ status: 'error' })
          else if (!quiet) wx.showToast({ title: '网络异常，显示缓存', icon: 'none' })
          return false
        })
    },

    render() {
      const d = this.draw
      const next = draws.nextInfo(id, d, draws.cachedNext(id)) // 后端 /next 优先；拿不到用本地推算（从没联网时用内置的一期）
      next.countdown = draws.leftParts(next.at)
      // 奖池 = 上期开奖后滚入下期的余额；大乐透新规下奖池 ≥ 8 亿那期三至七等奖上调
      const pool = d && d.pool ? { text: yuan(d.pool), tag: id === 'dlt' && d.pool >= 8e8 ? '超 8 亿 · 小奖上调' : '' } : null
      this.setData({ latest: d ? Object.assign({ issue: d.issue, day: d.day }, show(d)) : null, next, pool, prize: d ? prizeTable(id, d) : null })
    },

    onRetry() {
      this.setData({ status: 'loading' })
      this.refresh(true)
    },

    onCount(e) { this.setData({ count: e.detail.value }) },

    onMode(e) { this.setData({ mode: e.currentTarget.dataset.mode }); this.updateCond() },

    sizes(f, b, p) {
      this.setData({ mf: f, mb: b, mp: p, mi: sizeInfo(id, f, b, p) })
      if (this.data.condOn) this.updateCond() // 复式个数变了，重新检查够不够
    },
    onStep(e) { // 复式 −/+：前区 / 后区个数、数字类的复式位数，夹在规则（和杀号后剩余）范围里
      const { k, d } = e.currentTarget.dataset
      const [lo, hi] = { mf: this.data.lim.front, mb: this.data.lim.back, mp: M.positions || [0, 0] }[k]
      const v = { mf: this.data.mf, mb: this.data.mb, mp: this.data.mp }
      v[k] = Math.min(hi, Math.max(lo, v[k] + d))
      this.sizes(v.mf, v.mb, v.mp)
    },
    onPreset(e) {
      const { f, b, p, off } = e.currentTarget.dataset
      if (off) return wx.showToast({ title: '杀号后号码不够这个复式', icon: 'none' })
      this.sizes(f, b, p || 0)
    },

    onPick() {
      const latest = this.draw
      const multi = this.data.mode === 'multi'
      // 文字输入有 300ms 防抖；点击时先同步校验，若步进器被调整，需重新确认注数。
      if (this.condTimer != null) {
        const { mf, mb } = this.data
        this.updateCond()
        if (multi && (mf !== this.data.mf || mb !== this.data.mb)) return wx.showToast({ title: '复式数量已调整，请确认后再出码', icon: 'none' })
      }
      const { cond, errors } = this.cond()
      const useCond = this.data.condOn && F.isActive(cond)
      if (this.data.condOn && (errors.length || !this.data.cinfo.ok)) return wx.showToast({ title: '条件有问题，看看提示', icon: 'none' })
      const { strategy, mf, mb, mp, count } = this.data
      const active = useCond ? cond : null
      const tickets = multi ? [Strategy.multi(id, mf, mb, mp, latest, active, strategy.key)]
        : Strategy.pick(id, count, latest, active, strategy.key)
      if (!tickets[0]) return wx.showToast({ title: '没有满足条件的号码', icon: 'none' })
      if (multi && (!this.data.mi.bets || bets(id, tickets[0]) !== this.data.mi.bets)) return wx.showToast({ title: '复式注数不符，请检查条件', icon: 'none' })
      if (!multi && tickets.length < this.data.count) wx.showToast({ title: `条件下只有 ${tickets.length} 注不同的号`, icon: 'none' })
      const d = new Date()
      const saved = {
        strategy: strategy.name, coverage: Strategy.summary(id, tickets, strategy.key),
        tickets, sign: sign(), issue: this.data.next.issue, at: `${d.getMonth() + 1}-${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`,
        bets: tickets.reduce((n, t) => n + bets(id, t), 0), label: multi ? this.data.mi.label : '', // 如「8+1 复式」「每位2个」
      }
      this.setData({ saved, shown: tickets.map(show), scrollInto: '' }, () => this.setData({ scrollInto: 'result' })) // 出完直接滚到号码（先清空，每次都能触发）
      wx.vibrateShort({ type: 'light' })
      wx.setStorageSync(KEY, saved) // 关掉再开，号还在
    },

    onBuy() {
      const s = this.data.saved
      const issue = this.data.next.issue
      const stale = s.issue < issue // 号是之前出的，那期已经开奖：只能记到下一期
      wx.showModal({
        title: stale ? '这期已开奖' : '确认已购买',
        content: (stale ? `这组号是为第 ${s.issue} 期出的，该期已开奖。将记到下一期：` : '')
          + `${g.name} 第 ${issue} 期 · ${s.label ? s.label + ' · ' : ''}${s.bets} 注 · 共 ${s.bets * 2} 元。记录后开奖自动兑奖。`,
        confirmText: stale ? '记到下一期' : '确认记录',
        success: r => {
          if (!r.confirm) return
          const recordId = records.add(id, issue, s.tickets, 'pick')
          this.setData({ 'saved.bought': true, 'saved.issue': issue, 'saved.recordId': recordId })
          wx.setStorageSync(KEY, this.data.saved) // 防止重开后重复记录
          wx.showToast({ title: '已记录' })
        },
      })
    },

    onCopy() {
      const { issue, tickets, label: lb, bets: n } = this.data.saved
      const head = `${g.name} 第${issue}期` + (lb ? ` ${lb}（${n}注 ¥${n * 2}）` : '')
      wx.setClipboardData({ data: head + '\n' + tickets.map(t => text(id, t)).join('\n') })
    },
  }
}
