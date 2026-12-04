const { IDS } = require('../../games.js')
const draws = require('../../draws.js')
const records = require('../../records.js')

const tried = {} // 本次启动已单查过的期号：查不到（比如期号填错）就不再每次切 tab 都请求

Page({
  data: { rows: [], stats: {}, quip: '' },

  onShow() { // 每次切到「我的」都兑一次奖：只拉有待开奖记录的彩种
    if (this.getTabBar && this.getTabBar()) this.getTabBar().setData({ selected: IDS.length }) // 自定义 tab 标出当前页
    const ids = IDS.filter(id => records.all().some(r => records.gameOf(r) === id && !r.draw))
    ids.forEach(id => { const c = draws.cached(id); if (c) records.settle(id, c.list) })
    this.render()
    ids.forEach(id => draws.load(id)
      .then(v => {
        records.settle(id, v.list)
        // 比最近 100 期还早的记录（比如补录的旧票）：按期号单独查
        const oldest = v.list[v.list.length - 1].issue
        const old = records.all().filter(r => records.gameOf(r) === id && !r.draw && r.issue < oldest && !tried[id + r.issue])
        old.forEach(r => { tried[id + r.issue] = 1 })
        return Promise.all(old.map(r => draws.one(id, r.issue).then(d => records.settle(id, [d])).catch(() => {}))) // 期号不存在就继续待开奖
      })
      .then(() => this.render())
      .catch(() => {})) // 没网就先显示待开奖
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
