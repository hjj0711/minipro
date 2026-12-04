const draws = require('../../draws.js')

Page({
  data: { status: 'loading', list: [] },

  onLoad() {
    const c = draws.cached()
    if (c) this.setData({ status: 'ok', list: c.list })
    this.refresh()
  },

  onPullDownRefresh() { this.refresh(true).then(() => wx.stopPullDownRefresh()) },

  onRetry() {
    this.setData({ status: 'loading' })
    this.refresh(true)
  },

  refresh(force) {
    return draws.load(force)
      .then(v => this.setData({ status: 'ok', list: v.list }))
      .catch(() => {
        if (this.data.list.length) wx.showToast({ title: '网络异常，显示缓存', icon: 'none' })
        else this.setData({ status: 'error' })
      })
  },
})
