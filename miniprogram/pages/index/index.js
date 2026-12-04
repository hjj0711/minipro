const { pick, model } = require('../../ssq.js')

const pad = n => (n < 10 ? '0' : '') + n

Page({
  data: { issue: model.issue, date: model.date, count: 10, tickets: [], savedAt: '' },

  onLoad() {
    const saved = wx.getStorageSync('last') // 关掉再开，上次的号还在
    if (saved) this.setData(saved)
  },

  onCount(e) { this.setData({ count: e.detail.value }) },

  onPick() {
    const tickets = pick(this.data.count).map(t => ({ red: t.red.map(pad), blue: pad(t.blue) }))
    const d = new Date()
    const savedAt = `${d.getMonth() + 1}-${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
    this.setData({ tickets, savedAt })
    wx.setStorageSync('last', { tickets, savedAt })
  },

  onCopy() {
    wx.setClipboardData({ data: this.data.tickets.map(t => t.red.join(' ') + ' + ' + t.blue).join('\n') })
  }
})
