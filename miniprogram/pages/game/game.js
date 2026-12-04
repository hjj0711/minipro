// 四个彩种 tab 共用的页面：pages/<彩种>/<彩种>.js 里 Page(require('../game/game.js')('dlt'))
const { GAMES, IDS, PRESETS, mark, bets, sizeInfo, text, pad, range } = require('../../games.js')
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
  ssq: ['号码不分冷热，奖金才分厚薄。', '紫气东来：冷门号，中了分奖的人少。', '贫道算不出头奖，但算得出你分得多。',
    '夜观星象：头奖概率依旧是 1/17,721,088。', '红蓝相生，阴阳调和，概率照旧。'],
  dlt: ['招财进宝：铜钱叮当响，概率不声张。', '大乐透，乐在其中，透在钱包。', '财神说：后区错开，雨露均沾。'],
  qxc: ['北斗七星对七个号，星星不保证中奖。', '夜观北斗：斗柄指向理性购彩。', '七星连珠是天象，七位全中是运气。'],
  plw: ['排列5 不分奖，大师也没法帮你少分。', '五行俱全，概率不全。', '金木水火土，排来排去都是十万分之一。'],
}

// 算法说明（半屏弹窗）：怎么出码 + 一句话效果；数字来自回测
const ALGO = {
  ssq: {
    how: ['用历史每期四等奖、六等奖的中奖注数，估计每个号码有多少人买', '随机抽红球组合，只留人气最低的 5%（最冷门）', '同一批蓝球互不重复，从最冷门的取起', '复式：全部子组合平均也落在最冷 5%'],
    effect: '单注中奖概率和机选完全一样。好处有两个：中一二等奖时同奖的人少、分得多；同批蓝球不重复，每期至少中一注的概率更高。',
  },
  dlt: {
    how: ['前区 35 选 5、后区 12 选 2，均匀随机', '同一批后区组合不重复'],
    effect: '和机选一样随机。后区不重复对「每期至少中一注」帮助很小，实测几乎没差别。',
  },
  qxc: {
    how: ['前 6 位每位 0–9、后区 0–14，均匀随机', '同一批后区号码不重复（后区单中就有六等奖）'],
    effect: '和机选一样随机。同批后区不重复，让每期至少中一注的概率明显提高。',
  },
  plw: {
    how: ['5 位每位 0–9，均匀随机', '同一批不重复'],
    effect: '固定奖金、不分奖，选什么号中奖概率和奖金都一样，随机即可。',
  },
}
const pct = x => Math.round(x * 1000) / 10 + '%'
const wan = n => (n >= 1e4 ? Math.round(n / 1e3) / 10 + ' 万' : String(n))

function algoInfo(id) {
  const g = GAMES[id]
  const s = STATS.games[id]
  const t = s.theory
  const rows = []
  if (id === 'plw') { // 每注十万分之一，百分比没意义：直接比中了几注
    const hits = r => Math.round(r.fixedReturn * r.tickets * 2 / 1e5)
    rows.push({ k: `${wan(s.algo.tickets)}注里中奖`, v: `${hits(s.algo)} 注 · 机选 ${hits(s.random)} 注 · 理论 ${Math.round(t.win * s.algo.tickets)} 注` })
    rows.push({ k: '单注中奖率', v: `1/${wan(t.jackpot)} · 固定 10 万元` })
  } else {
    rows.push({ k: '每期至少中一注（每期 10 注）', v: `${pct(s.algo.drawWin)} · 机选 ${pct(s.random.drawWin)}` })
    rows.push({ k: '单注中奖率', v: `1/${t.winOneIn} · 和机选一样` })
    rows.push({ k: '头奖概率', v: `1/${wan(t.jackpot)}` })
  }
  if (s.study) rows.push({ k: '中二等奖时的奖金', v: `约高 ${Math.round((s.study.secondPrizeRatio - 1) * 100)}% · ${s.study.segments} 段验证` })
  rows.push({ k: '复式兑奖核对', v: `${wan(s.verify.bets)}注逐注一致` })
  return {
    title: g.algo, how: ALGO[id].how, effect: ALGO[id].effect, rows,
    foot: `回测 ${s.from}–${s.to} 期，共 ${s.draws} 期，每期 ${STATS.perDraw} 注，重复 ${STATS.repeat} 次。算法改变不了单注中奖概率，理性购彩。`,
  }
}

module.exports = id => {
  const g = GAMES[id]
  const signs = SIGNS.concat(EXTRA[id] || [])
  const sign = () => signs[Math.floor(Math.random() * signs.length)]
  const show = t => mark(id, t, null) // 还没开奖的号：全部正常显示
  const KEY = 'tickets.' + id
  const M = g.multi
  const presets = PRESETS[id].map(([f, b]) => Object.assign({ f, b }, sizeInfo(id, f, b)))
  const MULTI_NOTE = { // 复式选号器下方的一句说明
    ssq: '冷门复式：所有子组合平均也落在最冷的 5%，蓝球取最冷的几个。',
    dlt: '随机复式：选中号码的所有组合都买下。',
    qxc: '随机复式：每位多选几个数，后区多选几个，所有组合都买下。',
    plw: '随机复式：每位多选几个数，所有排列都买下。',
  }[id]

  return {
    data: {
      g: { id, name: g.name, kind: g.kind, algo: g.algo, note: g.note, seal: g.theme.seal, accent: g.theme.accent },
      skel: range(g.front + g.back, 0),
      status: 'loading', latest: null, next: null, count: id === 'plw' ? 5 : 10, saved: null, shown: [], sign: sign(),
      // 复式选号器
      sheet: false, info: algoInfo(id),
      mode: 'single', mf: M.init[0], mb: M.init[1], mi: sizeInfo(id, M.init[0], M.init[1]), presets,
      m: { labels: M.labels, front: M.front, back: M.back, note: MULTI_NOTE, hasBack: M.back[1] > 0 },
    },

    onLoad() {
      wx.setNavigationBarTitle({ title: g.theme.title })
      const c = draws.cached(id)
      this.draw = draws.cachedLatest(id) || (c && c.list[0]) // 上期开奖：先用缓存秒开
      const saved = wx.getStorageSync(KEY) || null
      if (saved && !saved.bets) saved.bets = saved.tickets.length // 旧版本只有单式
      this.setData({ saved, shown: saved ? saved.tickets.map(show) : [], status: this.draw ? 'ok' : 'loading' })
    },

    onShow() { // tab 页不会销毁：每次显示都刷新倒计时，并拉新开奖（自带节流，没新开奖不联网）
      wx.setNavigationBarColor({ frontColor: g.theme.nav[0], backgroundColor: g.theme.nav[1] })
      if (this.getTabBar && this.getTabBar()) this.getTabBar().setData({ selected: IDS.indexOf(id) }) // 自定义 tab 标出当前页
      this.syncBought()
      this.render()
      this.refresh()
      clearInterval(this.timer)
      this.timer = setInterval(() => this.onTick(), 30e3) // 停在页面上也会到点换期
    },

    onHide() { clearInterval(this.timer) }, // 切走就停，省电

    syncBought() { // 在「我的」里删了这条记录，回来时按钮要变回「我买了」
      const s = this.data.saved
      if (!s || !s.bought || records.has(id, s)) return
      this.setData({ 'saved.bought': false, 'saved.recordId': null })
      wx.setStorageSync(KEY, this.data.saved)
    },
    onUnload() { clearInterval(this.timer) },

    onTick() { // 每 30 秒刷新倒计时；过了开奖时间、或已开奖但数据还没到，就悄悄去拉（/latest 限 10 分钟一次）
      const before = this.data.next && this.data.next.issue
      this.render()
      if (this.data.next.issue !== before || this.data.next.missed > 0) this.refresh(false, true)
    },

    onPullDownRefresh() { // 下拉：不管缓存，强制拉最新开奖
      const before = this.draw && this.draw.issue
      this.refresh(true).then(ok => {
        wx.stopPullDownRefresh()
        const now = this.draw && this.draw.issue
        if (ok) wx.showToast({ title: now !== before ? `已更新到第 ${now} 期` : '已是最新', icon: 'none' })
      })
    },

    onSign() { this.setData({ sign: sign() }) },

    onAlgo() { this.setData({ sheet: true }) },
    onAlgoClose() { this.setData({ sheet: false }) },
    noop() {}, // 弹窗里点击、滑动不穿透到底下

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
      next.left = draws.left(next.at)
      this.setData({ latest: d ? Object.assign({ issue: d.issue, day: d.day }, show(d)) : null, next })
    },

    onRetry() {
      this.setData({ status: 'loading' })
      this.refresh(true)
    },

    onCount(e) { this.setData({ count: e.detail.value }) },

    onMode(e) { this.setData({ mode: e.currentTarget.dataset.mode }) },

    sizes(f, b) { this.setData({ mf: f, mb: b, mi: sizeInfo(id, f, b) }) },
    onStep(e) { // 复式 −/+：前区或后区个数，夹在规则范围里
      const { k, d } = e.currentTarget.dataset
      const [lo, hi] = k === 'mf' ? M.front : M.back
      const v = Math.min(hi, Math.max(lo, this.data[k] + d))
      if (k === 'mf') this.sizes(v, this.data.mb)
      else this.sizes(this.data.mf, v)
    },
    onPreset(e) { this.sizes(e.currentTarget.dataset.f, e.currentTarget.dataset.b) },

    onPick() {
      const latest = this.draw
      const multi = this.data.mode === 'multi'
      const tickets = multi ? [g.pickMulti(this.data.mf, this.data.mb, latest)] : g.pick(this.data.count, latest)
      const d = new Date()
      const saved = {
        tickets, sign: sign(), issue: this.data.next.issue, at: `${d.getMonth() + 1}-${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`,
        bets: tickets.reduce((n, t) => n + bets(id, t), 0), label: multi ? this.data.mi.label : '', // 如「8+1 复式」「每位2个」
      }
      this.setData({ saved, shown: tickets.map(show) }, () => wx.pageScrollTo({ selector: '#result', duration: 300 })) // 出完直接滚到号码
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
