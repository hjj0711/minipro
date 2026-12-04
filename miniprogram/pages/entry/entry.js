const { GAMES, IDS, mark, pad, range } = require('../../games.js')
const draws = require('../../draws.js')
const records = require('../../records.js')

const toast = title => wx.showToast({ title, icon: 'none' })
const board = n => range(n, 1).map(i => ({ n: pad(i), on: false }))

Page({
  data: { tabs: IDS.map(id => ({ id, name: GAMES[id].name })), id: 'ssq', g: {}, issue: '', list: [], shown: [] },

  onLoad(q) { this.use(q.game || 'ssq') },

  onGame(e) {
    const id = e.currentTarget.dataset.id
    if (id === this.data.id) return
    if (!this.data.list.length) return this.use(id)
    wx.showModal({ // 还有没保存的注，别一下全丢了
      title: '切换彩种',
      content: `还有 ${this.data.list.length} 注没保存，切换后会清空。`,
      confirmText: '清空切换',
      success: r => { if (r.confirm) this.use(id) },
    })
  },

  use(id) { // 切彩种：清空选号，期号默认下一期
    const g = GAMES[id]
    const c = draws.cached(id)
    this.setData({
      id, list: [], shown: [],
      g: { kind: g.kind, front: g.front, back: g.back, backMax: g.pool[1] - 1 },
      issue: draws.upcoming(id, c ? c.list[0] : g.anchor).issue,
      reds: board(g.pool[0]), blues: board(g.pool[1]), redCount: 0, blueCount: 0, // 球类：选号盘
      digitsText: '', backText: '', // 数字类：直接输入
    })
  },

  onIssue(e) { this.setData({ issue: e.detail.value }) },
  onDigits(e) { this.setData({ digitsText: e.detail.value }) },
  onBack(e) { this.setData({ backText: e.detail.value }) },

  tap(which, i) { // which: 'reds' | 'blues'；选满时单选题直接换，多选题提示
    const arr = this.data[which]
    const limit = which === 'reds' ? this.data.g.front : this.data.g.back
    const countKey = which === 'reds' ? 'redCount' : 'blueCount'
    const on = !arr[i].on
    if (on && this.data[countKey] >= limit) {
      if (limit > 1) return toast(`最多选 ${limit} 个`)
      return this.setData({ [which]: arr.map((b, j) => ({ n: b.n, on: j === i })) })
    }
    this.setData({ [`${which}[${i}].on`]: on, [countKey]: this.data[countKey] + (on ? 1 : -1) })
  },
  onRed(e) { this.tap('reds', e.currentTarget.dataset.i) },
  onBlue(e) { this.tap('blues', e.currentTarget.dataset.i) },

  current() { // 当前选好的一注，没选完返回 null
    const { g } = this.data
    if (g.kind === 'balls') {
      const red = this.data.reds.filter(b => b.on).map(b => b.n)
      const blue = this.data.blues.filter(b => b.on).map(b => b.n)
      return red.length === g.front && blue.length === g.back ? { red, blue } : null
    }
    const d = this.data.digitsText
    const b = this.data.backText
    if (!new RegExp(`^\\d{${g.front}}$`).test(d)) return null
    if (g.back && !(/^\d{1,2}$/.test(b) && +b <= g.backMax)) return null
    return { red: d.split(''), blue: g.back ? [String(+b)] : [] }
  },

  hint() {
    const { g } = this.data
    return g.kind === 'balls' ? `请选 ${g.front} 个前区 + ${g.back} 个后区` : `请输入 ${g.front} 位数字${g.back ? `，后区 0–${g.backMax}` : ''}`
  },

  push(list) { this.setData({ list, shown: list.map(t => mark(this.data.id, t, null)) }) },

  onAdd() {
    const t = this.current()
    if (!t) return toast(this.hint())
    this.push(this.data.list.concat(t))
    const g = GAMES[this.data.id]
    this.setData({ reds: board(g.pool[0]), blues: board(g.pool[1]), redCount: 0, blueCount: 0, digitsText: '', backText: '' })
  },

  onDel(e) {
    const list = this.data.list.slice()
    list.splice(e.currentTarget.dataset.i, 1)
    this.push(list)
  },

  onSave() {
    const { id, issue } = this.data
    const g = GAMES[id]
    const t = this.current()
    const list = t ? this.data.list.concat(t) : this.data.list // 选好了但忘了点「加入」，也算上
    if (!new RegExp(`^\\d{${g.issueLen}}$`).test(issue)) return toast(`期号是 ${g.issueLen} 位数字`)
    if (!list.length) return toast(this.hint())
    wx.showModal({
      title: '确认记录',
      content: `${g.name} 第 ${issue} 期 · ${list.length} 注 · 共 ${list.length * 2} 元。记录后开奖自动兑奖。`,
      confirmText: '确认记录',
      success: r => {
        if (!r.confirm) return
        records.add(id, issue, list, 'manual')
        wx.showToast({ title: '已记录' })
        setTimeout(() => wx.navigateBack(), 600)
      },
    })
  },
})
