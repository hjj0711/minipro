const { IDS } = require('../../games.js')
const draws = require('../../draws.js')
const records = require('../../records.js')

const tried = {} // 本次启动已查过：查不到的期号（比如填错）、核奖失败的记录，不再每次切 tab 都请求

Page({
  data: { rows: [], stats: {}, quip: '', refreshing: false },

  onShow() { // 每次切到「我的」都兑一次奖
    if (this.getTabBar && this.getTabBar()) this.getTabBar().setData({ selected: IDS.length }) // 自定义 tab 标出当前页
    this.settleAll()
  },

  onPullDownRefresh() { // 下拉：强制拉有待开奖记录的彩种，马上兑奖
    this.setData({ refreshing: true })
    this.settleAll(true).then(() => {
      this.setData({ refreshing: false }) // 收起 scroll-view 的下拉刷新
      wx.showToast({ title: this.data.stats.pending ? `还有 ${this.data.stats.pending} 期待开奖` : '已全部兑奖', icon: 'none' })
    })
  },

  // 兑奖三步：1 本地缓存先结算 → 2 /latest + ?issues= 批量补齐待开奖的期 → 3 开过奖的票交给后端 /check 核奖（只核一次，存下）
  settleAll(force) {
    const pending = () => records.all().filter(r => !r.draw)
    const ids = IDS.filter(id => pending().some(r => records.gameOf(r) === id))
    ids.forEach(id => {
      const c = draws.cached(id)
      const l = draws.cachedLatest(id)
      records.settle(id, (l ? [l] : []).concat(c ? c.list : []))
    })
    this.render()
    const fetch = !ids.length ? Promise.resolve() : draws.latest(force).then(all => Promise.all(ids.map(id => {
      if (all[id]) records.settle(id, [all[id]])
      const top = all[id] && all[id].issue
      // 比最新一期早、还没结算的期：批量查（查不到的本次启动不再查）
      const want = Array.from(new Set(pending().filter(r => records.gameOf(r) === id && top && r.issue < top && !tried[id + r.issue]).map(r => r.issue)))
      want.forEach(i => { tried[id + i] = 1 })
      return want.length ? draws.byIssues(id, want).then(v => records.settle(id, v.list)).catch(() => {}) : null
    }))).catch(() => {}) // 没网就先显示待开奖
    return fetch.then(() => { this.render(); return this.verify() }).then(() => this.render())
  },

  verify() { // 开过奖、还没后端核奖的记录：每张票 POST /check；失败的本次启动不再试，继续用本地算的结果
    const todo = records.all().filter(r => r.draw && !r.result && !tried['check' + r.id])
    return Promise.all(todo.map(r => {
      tried['check' + r.id] = 1
      const game = records.gameOf(r)
      return Promise.all(r.tickets.map(t => draws.check(game, r.issue, t))).then(res => records.setResult(r.id, res)).catch(() => {})
    }))
  },

  render() {
    const { rows, stats } = records.view(records.all())
    stats.rate = stats.paid ? Math.round((stats.win / stats.paid) * 100) + '%' : '—'
    const quip = !stats.paid ? '' : stats.win >= stats.paid ? '大师恭喜：运气爆棚，宜见好就收。' : '大师提醒：钱包宜紧，理性购彩。'
    this.setData({ rows, stats, quip })
  },

  onEntry() { wx.navigateTo({ url: '/pages/entry/entry' }) },

  onDel(e) {
    const { id, issue, name } = e.currentTarget.dataset
    wx.showModal({
      title: '删除记录',
      content: `删除${name}第 ${issue} 期这条记录？删除后无法恢复。`,
      confirmText: '删除',
      confirmColor: '#D7362B',
      success: r => {
        if (!r.confirm) return
        records.remove(id)
        this.render()
      },
    })
  },
})
