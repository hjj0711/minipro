const { IDS } = require('../../games.js')
const draws = require('../../draws.js')
const records = require('../../records.js')

const tried = {} // 查不到的期号（比如填错）下拉时再查
const checking = {} // 切 tab 和下拉刷新共用进行中的核奖请求

Page({
  data: { rows: [], stats: {}, groups: [], expanded: false, quip: '', refreshing: false },

  onShow() { // 每次切到「我的」都兑一次奖
    const bar = this.getTabBar && this.getTabBar()
    if (bar) bar.setData({ selected: IDS.length, dialogOpen: false })
    this.settleAll()
  },

  onPullDownRefresh() { // 下拉：强制拉有待开奖记录的彩种，马上兑奖
    this.setData({ refreshing: true })
    this.settleAll(true).then(() => {
      this.setData({ refreshing: false }) // 收起 scroll-view 的下拉刷新
      const { pending, unconfirmed } = this.data.stats
      const title = pending ? `还有 ${pending} 期待开奖` : unconfirmed ? `还有 ${unconfirmed} 笔奖金待确认`
        : this.data.stats.receipts ? '有派奖待核对实票'
        : this.data.rows.some(r => !r.verified) ? '已本地兑奖，联网后重试核奖' : '已全部兑奖'
      wx.showToast({ title, icon: 'none' })
    })
  },

  // 兑奖三步：1 本地缓存先结算 → 2 /latest + ?issues= 批量补齐待开奖的期 → 3 /check 核对未确认的票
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
      // 比最新一期早、还没结算的期：批量查。网络失败或手动刷新时可重试。
      const want = Array.from(new Set(pending().filter(r => records.gameOf(r) === id && top && r.issue < top && (force || !tried[id + r.issue])).map(r => r.issue)))
      want.forEach(i => { tried[id + i] = 1 })
      return want.length ? draws.byIssues(id, want).then(v => records.settle(id, v.list)).catch(() => {
        want.forEach(i => { delete tried[id + i] })
      }) : null
    }))).catch(() => {}) // 没网就先显示待开奖
    return fetch.then(() => { this.render(); return this.verify() }).then(() => this.render())
  },

  verify() {
    const todo = records.all().filter(r => r.draw && !records.verified(r))
    return Promise.all(todo.map(r => {
      if (checking[r.id]) return checking[r.id]
      const game = records.gameOf(r)
      const tasks = r.tickets.map((t, i) => records.confirmed(r, i) ? null : draws.check(game, r.issue, t).catch(() => null))
      checking[r.id] = Promise.all(tasks).then(res => records.setResult(r.id, res)).finally(() => { delete checking[r.id] })
      return checking[r.id]
    }))
  },

  render() {
    const { rows, stats } = records.view(records.all())
    stats.unconfirmed = rows.filter(r => r.awaiting).length
    stats.receipts = rows.filter(r => r.pendingReceipt).length
    stats.rate = stats.unconfirmed || stats.receipts ? '待确认' : stats.paid ? Math.round((stats.win / stats.paid) * 100) + '%' : '—'
    const quip = stats.unconfirmed ? `${stats.unconfirmed} 笔奖金待确认，下拉可重新核奖。`
      : stats.receipts ? `${stats.receipts} 笔派奖待核对。请按实际出票金额逐张确认。`
      : !stats.paid ? '' : stats.win >= stats.paid ? '大师恭喜：运气爆棚，宜见好就收。' : '大师提醒：钱包宜紧，理性购彩。'
    this.setData({ rows, stats, quip, groups: records.compare(rows) })
  },

  onGroups() { this.setData({ expanded: !this.data.expanded }) },

  onReceipt(e) {
    const { id, index } = e.currentTarget.dataset
    wx.showActionSheet({
      alertText: '按该组号码所在的单张实票判断，分开的票不能相加',
      itemList: ['单张实票满 20 元', '单张实票不足 20 元', '待核对，暂不计入'],
      success: r => {
        records.setReceipt(id, index, [true, false, null][r.tapIndex])
        this.render()
      },
    })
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
