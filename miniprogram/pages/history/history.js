const { GAMES, mark, range } = require('../../games.js')
const draws = require('../../draws.js')

const rows = (id, list) => list.map(d => Object.assign({ issue: d.issue, day: d.day }, mark(id, d, null)))

Page({
  data: { status: 'loading', list: [], id: 'ssq', kind: 'balls', skel: [] },

  onLoad(q) {
    this.id = q.game || 'ssq'
    const g = GAMES[this.id]
    wx.setNavigationBarTitle({ title: g.name + ' · 往期开奖' })
    wx.setNavigationBarColor({ frontColor: g.theme.nav[0], backgroundColor: g.theme.nav[1] })
    this.setData({ id: this.id, kind: g.kind, skel: range(g.front + g.back, 0) })
    const c = draws.cached(this.id)
    if (c) this.setData({ status: 'ok', list: rows(this.id, c.list) })
    this.refresh()
  },

  onPullDownRefresh() { this.refresh(true).then(() => wx.stopPullDownRefresh()) },

  onRetry() {
    this.setData({ status: 'loading' })
    this.refresh(true)
  },

  refresh(force) {
    return draws.load(this.id, force)
      .then(v => this.setData({ status: 'ok', list: rows(this.id, v.list) }))
      .catch(() => {
        if (this.data.list.length) wx.showToast({ title: '网络异常，显示缓存', icon: 'none' })
        else this.setData({ status: 'error' })
      })
  },
})
