const { pick, withPrev, model } = require('../../ssq.js')
const draws = require('../../draws.js')

const pad = n => (n < 10 ? '0' : '') + n

Page({
  data: { status: 'loading', latest: null, next: null, count: 10, saved: null },

  onLoad() {
    const c = draws.cached()
    this.list = c && c.list
    this.setData({ saved: wx.getStorageSync('tickets') || null, status: this.list ? 'ok' : 'loading' })
    this.refresh()
  },

  onShow() { this.render() }, // 回到前台时刷新倒计时

  refresh(force) {
    return draws.load(force)
      .then(v => { this.list = v.list; this.setData({ status: 'ok' }); this.render() })
      .catch(() => {
        if (this.list) wx.showToast({ title: '网络异常，显示缓存', icon: 'none' })
        else this.setData({ status: 'error' })
      })
  },

  render() {
    const latest = this.list ? this.list[0] : { issue: model.issue, date: model.date } // 没网时用模型里的期号推算
    const next = draws.upcoming(latest)
    next.left = draws.left(next.at)
    this.setData({ latest: this.list ? latest : null, next })
  },

  onRetry() {
    this.setData({ status: 'loading' })
    this.refresh(true)
  },

  onCount(e) { this.setData({ count: e.detail.value }) },

  onPick() {
    const m = this.list ? withPrev(this.list[0].red.map(Number)) : model
    const tickets = pick(this.data.count, m).map(t => ({ red: t.red.map(pad), blue: pad(t.blue) }))
    const d = new Date()
    const saved = { tickets, issue: this.data.next.issue, at: `${d.getMonth() + 1}-${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}` }
    this.setData({ saved })
    wx.setStorageSync('tickets', saved) // 关掉再开，号还在
  },

  onCopy() {
    const { issue, tickets } = this.data.saved
    wx.setClipboardData({ data: `双色球 第${issue}期\n` + tickets.map(t => t.red.join(' ') + ' + ' + t.blue).join('\n') })
  },
})
