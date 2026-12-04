// 四个彩种 tab 共用的页面：pages/<彩种>/<彩种>.js 里 Page(require('../game/game.js')('dlt'))
const { GAMES, IDS, mark, text, pad, range } = require('../../games.js')
const draws = require('../../draws.js')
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

module.exports = id => {
  const g = GAMES[id]
  const signs = SIGNS.concat(EXTRA[id] || [])
  const sign = () => signs[Math.floor(Math.random() * signs.length)]
  const show = t => mark(id, t, null) // 还没开奖的号：全部正常显示
  const KEY = 'tickets.' + id

  return {
    data: {
      g: { id, name: g.name, kind: g.kind, algo: g.algo, note: g.note, seal: g.theme.seal, accent: g.theme.accent },
      skel: range(g.front + g.back, 0),
      status: 'loading', latest: null, next: null, count: id === 'plw' ? 5 : 10, saved: null, shown: [], sign: sign(),
    },

    onLoad() {
      wx.setNavigationBarTitle({ title: g.theme.title })
      const c = draws.cached(id)
      this.list = c && c.list
      const saved = wx.getStorageSync(KEY) || null
      this.setData({ saved, shown: saved ? saved.tickets.map(show) : [], status: this.list ? 'ok' : 'loading' })
    },

    onShow() { // tab 页不会销毁：每次显示都刷新倒计时，并拉新开奖（draws.load 自带节流，没新开奖不联网）
      wx.setNavigationBarColor({ frontColor: g.theme.nav[0], backgroundColor: g.theme.nav[1] })
      if (this.getTabBar && this.getTabBar()) this.getTabBar().setData({ selected: IDS.indexOf(id) }) // 自定义 tab 标出当前页
      this.render()
      this.refresh()
    },

    onSign() { this.setData({ sign: sign() }) },

    refresh(force) {
      return draws.load(id, force)
        .then(v => { this.list = v.list; this.setData({ status: 'ok' }); this.render() })
        .catch(() => {
          if (this.list) wx.showToast({ title: '网络异常，显示缓存', icon: 'none' })
          else this.setData({ status: 'error' })
        })
    },

    render() {
      const d = this.list && this.list[0]
      const next = draws.upcoming(id, d || g.anchor) // 从没联网时用内置的一期推算
      next.left = draws.left(next.at)
      this.setData({ latest: d ? Object.assign({ issue: d.issue, day: d.day }, show(d)) : null, next })
    },

    onRetry() {
      this.setData({ status: 'loading' })
      this.refresh(true)
    },

    onCount(e) { this.setData({ count: e.detail.value }) },

    onPick() {
      const tickets = g.pick(this.data.count, this.list && this.list[0])
      const d = new Date()
      const saved = { tickets, sign: sign(), issue: this.data.next.issue, at: `${d.getMonth() + 1}-${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}` }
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
          + `${g.name} 第 ${issue} 期 · ${s.tickets.length} 注 · 共 ${s.tickets.length * 2} 元。记录后开奖自动兑奖。`,
        confirmText: stale ? '记到下一期' : '确认记录',
        success: r => {
          if (!r.confirm) return
          records.add(id, issue, s.tickets, 'pick')
          this.setData({ 'saved.bought': true, 'saved.issue': issue })
          wx.setStorageSync(KEY, this.data.saved) // 防止重开后重复记录
          wx.showToast({ title: '已记录' })
        },
      })
    },

    onCopy() {
      const { issue, tickets } = this.data.saved
      wx.setClipboardData({ data: `${g.name} 第${issue}期\n` + tickets.map(text).join('\n') })
    },
  }
}
