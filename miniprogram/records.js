// 购买记录 + 自动兑奖，全部存在微信本地（wx storage），不上传任何地方
const { GAMES, NAMES, mark, level } = require('./games.js')

const KEY = 'records'
const all = () => wx.getStorageSync(KEY) || []
const gameOf = r => r.game || 'ssq' // 最早的记录只有双色球，没存彩种

// tickets: [{ red: [...], blue: [...] }]，source: 'pick' 机选 | 'manual' 自选
function add(game, issue, tickets, source) {
  const list = all()
  const id = list.length ? Math.max(Date.now(), list[0].id + 1) : Date.now() // 同一毫秒加两条也不撞 id
  wx.setStorageSync(KEY, [{ id, game, issue, tickets, source, at: Date.now() }].concat(list))
}

function remove(id) { wx.setStorageSync(KEY, all().filter(r => r.id !== id)) }

// 开奖号和奖金一拿到就写进记录，以后不依赖只存最近 100 期的开奖缓存
function settle(game, draws) {
  const by = {}
  draws.forEach(d => { by[d.issue] = d })
  const list = all()
  let changed = false
  list.forEach(r => {
    const d = gameOf(r) === game && !r.draw && by[r.issue]
    if (d) { r.draw = Object.assign({ red: d.red, blue: d.blue, money: d.money }, d.old ? { old: true } : {}); changed = true }
  })
  if (changed) wx.setStorageSync(KEY, list)
  return list
}

// 给页面用：每注标出中没中和奖级，外加账本汇总
function view(list) {
  const stats = { cost: 0, paid: 0, win: 0, pending: 0, tickets: 0 }
  const waiting = {} // 待开奖按期算，同一期记了两笔只算一期
  const rows = list.map(r => {
    const game = gameOf(r)
    const d = r.draw
    let won = 0
    let big = false // 中了浮动奖（一、二等）：接口没给金额，以官方公告为准
    const tickets = r.tickets.map(t => {
      const lv = d ? level(game, t, d) : 0
      const money = lv ? d.money[lv - 1] : 0
      won += money
      big = big || (lv > 0 && !money)
      return Object.assign(mark(game, t, d), { prize: lv ? `${NAMES[lv]} ${money ? '¥' + money : '浮动奖'}` : '' })
    })
    const cost = r.tickets.length * 2
    const at = new Date(r.at)
    stats.cost += cost
    stats.tickets += r.tickets.length
    if (d) { stats.paid += cost; stats.win += won } else waiting[game + r.issue] = 1
    return {
      wonText: big ? (won ? `中奖 ¥${won} + 浮动奖` : '中大奖！以官方公告为准') : won ? `中奖 ¥${won}` : '',
      id: r.id, game, name: GAMES[game].name, kind: GAMES[game].kind, issue: r.issue, source: r.source,
      n: r.tickets.length, cost, tickets, draw: d && mark(game, d, null), won, at: `${at.getMonth() + 1}-${at.getDate()}`,
    }
  })
  stats.pending = Object.keys(waiting).length
  return { rows, stats }
}

module.exports = { all, gameOf, add, remove, settle, view }
