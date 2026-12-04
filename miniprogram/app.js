App({
  onLaunch() { // 旧版本的存储：开奖缓存换了格式直接删；上次出的双色球号挪到新 key
    ['draws', 'draws.v2', 'last'].forEach(k => wx.removeStorageSync(k))
    const old = wx.getStorageSync('tickets')
    if (!old) return
    if (old.issue && !wx.getStorageSync('tickets.ssq')) {
      old.tickets = old.tickets.map(t => ({ red: t.red, blue: [].concat(t.blue) }))
      wx.setStorageSync('tickets.ssq', old)
    }
    wx.removeStorageSync('tickets')
  },
})
