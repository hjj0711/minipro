const { GAMES, IDS, mark, bets, label, pad, range } = require('../../games.js')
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
    const latest = draws.cachedLatest(id) || (c && c.list[0])
    this.setData({
      id, list: [], shown: [], machine: false,
      g: { kind: g.kind, front: g.front, back: g.back, backMax: g.pool[1] - 1, labels: g.multi.labels, frontMax: g.multi.front[1], backMaxPick: g.multi.back[1] },
      issue: draws.nextInfo(id, latest, draws.cachedNext(id)).issue,
      reds: board(g.pool[0]), blues: board(g.pool[1]), redCount: 0, blueCount: 0, // 球类：选号盘
      digitsText: '', backText: '', // 数字类：直接输入
      cur: null, total: 0,
    })
  },

  onIssue(e) {
    const issue = e.detail.value
    if (this.data.id !== 'qxc') return this.setData({ issue })
    const g = GAMES.qxc
    const max = g.backMax(issue.length === g.issueLen ? issue : '')
    this.setData({ issue, 'g.backMax': max }, () => this.preview())
  },
  onDigits(e) { this.setData({ digitsText: e.detail.value }, () => this.preview()) },
  onMachine(e) { this.setData({ machine: e.detail.value }) },
  onBack(e) { this.setData({ backText: e.detail.value }, () => this.preview()) },

  preview() { // 选号盘 / 输入框下方实时显示：单式还是几加几复式、多少注多少钱
    const t = this.current()
    const n = t ? bets(this.data.id, t) : 0
    this.setData({ cur: t ? { label: label(this.data.id, t) || '单式', bets: n, cost: n * 2 } : null })
  },

  tap(which, i) { // which: 'reds' | 'blues'；选多了就是复式，到规则上限为止
    const arr = this.data[which]
    const limit = which === 'reds' ? this.data.g.frontMax : this.data.g.backMaxPick
    const countKey = which === 'reds' ? 'redCount' : 'blueCount'
    const on = !arr[i].on
    if (on && this.data[countKey] >= limit) return toast(`最多选 ${limit} 个`)
    this.setData({ [`${which}[${i}].on`]: on, [countKey]: this.data[countKey] + (on ? 1 : -1) }, () => this.preview())
  },
  onRed(e) { this.tap('reds', e.currentTarget.dataset.i) },
  onBlue(e) { this.tap('blues', e.currentTarget.dataset.i) },

  current() { // 当前选好的一注（单式或复式），没选完返回 null
    const { g } = this.data
    if (g.kind === 'balls') {
      const red = this.data.reds.filter(b => b.on).map(b => b.n)
      const blue = this.data.blues.filter(b => b.on).map(b => b.n)
      return red.length >= g.front && blue.length >= g.back ? { red, blue } : null
    }
    // 数字类：没空格 = 单式「12345」；有空格 = 每位一组，组里多个数就是这一位复式「13 5 79 2 4」
    const d = this.data.digitsText.trim()
    const groups = /[\s,，]/.test(d) ? d.split(/[\s,，]+/) : d.split('')
    if (groups.length !== g.front || !groups.every(s => /^\d+$/.test(s))) return null
    const red = groups.map(s => Array.from(new Set(s.split(''))).sort().join(''))
    if (!g.back) return { red, blue: [] }
    const backs = this.data.backText.trim().split(/[\s,，]+/).filter(Boolean)
    if (!backs.length || !backs.every(s => /^\d{1,2}$/.test(s) && +s <= g.backMax)) return null
    return { red, blue: Array.from(new Set(backs.map(s => String(+s)))).sort((a, b) => a - b) }
  },

  hint() {
    const { g } = this.data
    return g.kind === 'balls' ? `至少选 ${g.front} 个${g.labels[0]} + ${g.back} 个${g.labels[1]}` : `请按位输入 ${g.front} 位数字${g.back ? `和后区 0–${g.backMax}` : ''}`
  },

  push(list) {
    const { id } = this.data
    this.setData({
      list,
      shown: list.map(t => Object.assign(mark(id, t, null), { label: label(id, t), bets: bets(id, t) })),
      total: list.reduce((n, t) => n + bets(id, t), 0),
    })
  },

  onAdd() {
    const t = this.current()
    if (!t) return toast(this.hint())
    this.push(this.data.list.concat(t))
    const g = GAMES[this.data.id]
    this.setData({ reds: board(g.pool[0]), blues: board(g.pool[1]), redCount: 0, blueCount: 0, digitsText: '', backText: '', cur: null })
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
    if (id === 'qxc') {
      const max = g.backMax(issue)
      // 加入列表后仍可改期号，同时检查编辑中的票，不能静默漏记。
      if (list.some(x => x.blue.some(n => +n > max))) return toast('本期末位只能选 0–' + max)
      if (!t && (this.data.digitsText.trim() || this.data.backText.trim())) return toast(this.hint())
    }
    if (!list.length) return toast(this.hint())
    const n = list.reduce((sum, x) => sum + bets(id, x), 0)
    wx.showModal({
      title: '确认记录',
      content: `${g.name} 第 ${issue} 期 · ${list.length} 张票共 ${n} 注 · ${n * 2} 元。记录后开奖自动兑奖。`,
      confirmText: '确认记录',
      success: r => {
        if (!r.confirm) return
        records.add(id, issue, list, this.data.machine ? 'machine' : 'manual')
        wx.showToast({ title: '已记录' })
        setTimeout(() => wx.navigateBack(), 600)
      },
    })
  },
})
