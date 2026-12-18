// 购买记录存在微信本地；核奖时仅发送彩种、期号和所选号码。
const { GAMES, levelName, mark, bets, label, prize, recordDraw, breakdown, ssqBonus } = require('./games.js')

const KEY = 'records'
const all = () => wx.getStorageSync(KEY) || []
const gameOf = r => r.game || 'ssq' // 最早的记录只有双色球，没存彩种

// source 区分小程序生成、手工录入、实体机选。旧记录不推断选号策略。
function add(game, issue, tickets, source, strategy) {
  const list = all()
  const id = list.length ? Math.max(Date.now(), list[0].id + 1) : Date.now() // 同一毫秒加两条也不撞 id
  const row = { id, game, issue, tickets, source, at: Date.now() }
  if (strategy) row.strategy = strategy
  wx.setStorageSync(KEY, [row].concat(list))
  return id
}

function forIssue(game, issue) {
  const out = []
  for (const row of all()) if (gameOf(row) === game && String(row.issue) === String(issue)) {
    for (const t of row.tickets) out.push({ red: t.red, blue: [].concat(t.blue) })
  }
  return out
}

// 这组号还在「我的」里吗：有记录编号按编号查；旧版本没存编号，按彩种 + 期号 + 号码内容查
function has(game, saved) {
  return all().some(r => (saved.recordId ? r.id === saved.recordId
    : gameOf(r) === game && r.issue === saved.issue && JSON.stringify(r.tickets) === JSON.stringify(saved.tickets)))
}

function remove(id) { wx.setStorageSync(KEY, all().filter(r => r.id !== id)) }

// 一笔记录可能分开出票，按票确认。保存资格而非改写服务端基本奖，避免刷新重复累加。
function setReceipt(id, index, eligible) {
  const list = all()
  const r = list.find(item => item.id === id)
  if (!r || gameOf(r) !== 'ssq' || !r.tickets[index]) return
  if (!r.receipts) r.receipts = {}
  r.receipts[index] = eligible
  wx.setStorageSync(KEY, list)
}

// 开奖号和奖金一拿到就写进记录，以后不依赖只存最近 100 期的开奖缓存
function settle(game, draws) {
  const by = {}
  draws.forEach(d => { by[d.issue] = d })
  const list = all()
  let changed = false
  list.forEach(r => {
    const d = gameOf(r) === game && !r.draw && by[r.issue]
    if (d) { r.draw = recordDraw(game, r.issue, d); changed = true }
  })
  if (changed) wx.setStorageSync(KEY, list)
  return list
}

// 0 元是已核奖；null 表示奖金尚未公布，下一次只补查未确认的票。
const confirmed = (r, i) => !!(r.result && r.result[i] && Number.isFinite(r.result[i].money))
const verified = r => r.tickets.every((_, i) => confirmed(r, i))

function setResult(id, results) {
  const list = all()
  const r = list.filter(x => x.id === id)[0]
  if (!r || !results.some(Boolean)) return
  r.result = results.map((x, i) => {
    if (!x || (x.totalMoney == null && confirmed(r, i))) return (r.result && r.result[i]) || null
    const prizes = x.prizes || []
    const result = { count: x.ticketCount, money: x.totalMoney, prizes: prizes.map(p => ({ level: +p.level, count: p.count })) }
    // 同张复式可能只缺一个奖级的金额；各级 totalMoney 已含中奖注数。
    if (x.totalMoney == null) result.known = prizes.reduce((sum, p) => sum + Math.round((p.totalMoney || 0) * 100), 0) / 100
    return result
  })
  wx.setStorageSync(KEY, list)
}

// 后端核奖 → 和本地 prize() 一样的 { money, big, text }；totalMoney 为 null = 中了但奖金待确认，不按 0 算
function serverPrize(game, res) {
  const parts = res.prizes.filter(p => p.count).sort((a, b) => a.level - b.level).map(p => levelName(game, p.level) + (p.count > 1 ? '×' + p.count : ''))
  if (res.money == null) {
    const money = res.known || 0
    const note = money ? `¥${money} + 待确认` : '奖金待确认'
    return { money, big: true, text: [parts.join('、'), note].filter(Boolean).join(' ') }
  }
  if (!parts.length) return { money: 0, big: false, text: '' }
  return { money: res.money, big: false, text: parts.join('、') + ' ¥' + res.money }
}

// 给页面用：每注标出中没中和奖级，外加账本汇总（有后端核奖结果就用它，没有就本地算）
function view(list) {
  const stats = { cost: 0, paid: 0, win: 0, pending: 0, tickets: 0 }
  const waiting = {} // 待开奖按期算，同一期记了两笔只算一期
  const rows = list.map(r => {
    const game = gameOf(r)
    const d = r.draw && !r.draw.issue ? recordDraw(game, r.issue, r.draw) : r.draw
    let won = 0
    let big = false // 至少一张票的奖金未确认
    let pendingReceipt = false
    const levels = {}
    const tickets = r.tickets.map((t, i) => {
      const res = r.result && r.result[i]
      const p = !d ? null : res ? serverPrize(game, res) : prize(game, t, d)
      let receipt = ''
      if (p) {
        const counts = res ? res.prizes.reduce((out, item) => {
          out[item.level] = item.count
          return out
        }, {}) : breakdown(game, t, d)
        for (const lv in counts) if (counts[lv]) levels[lv] = (levels[lv] || 0) + counts[lv]
        const extra = game === 'ssq' && ssqBonus(r.issue, counts)
        if (extra) {
          const eligible = r.receipts && r.receipts[i]
          if (eligible === true) {
            won += extra
            receipt = '已计派奖 +¥' + extra + ' · 修改'
          } else if (eligible === false) receipt = '单票未满 20 元 · 修改'
          else {
            receipt = '核对单张实票 · 派奖 ¥' + extra + ' 未计入'
            pendingReceipt = true
          }
        }
        won += p.money
        big = big || p.big
      }
      const n = bets(game, t)
      return Object.assign(mark(game, t, d), { prize: p ? p.text : '', receipt, multi: n > 1, label: label(game, t), bets: n, cost: n * 2 })
    })
    const n = r.tickets.reduce((sum, t) => sum + bets(game, t), 0) // 复式按实际注数算钱
    const cost = n * 2
    const at = new Date(r.at)
    stats.cost += cost
    stats.tickets += n
    if (d) { stats.paid += cost; stats.win += won } else waiting[game + r.issue] = 1
    return {
      wonText: big ? (won ? `中奖 ¥${won} + 待确认` : '奖金待确认') : won ? `中奖 ¥${won}` : '',
      awaiting: big, verified: verified(r), pendingReceipt, levels,
      strategy: r.strategy || null,
      sourceLabel: r.strategy ? r.strategy.name + ' v' + r.strategy.version + (r.strategy.filtered ? ' · 有条件' : '')
        : r.source === 'machine' ? '实体机选' : r.source === 'manual' ? '手动录入' : '小程序生成（旧版）',
      id: r.id, game, name: GAMES[game].name, kind: GAMES[game].kind, issue: r.issue, source: r.source,
      n, multi: tickets.some(t => t.multi), cost, tickets, draw: d && mark(game, d, null), won, at: `${at.getMonth() + 1}-${at.getDate()}`,
    }
  })
  stats.pending = Object.keys(waiting).length
  return { rows, stats }
}

// 同一策略同一期分几次记账只计算一期。金额口径为已开奖的已知奖金。
function compare(rows) {
  const groups = new Map()
  for (const r of rows) {
    if (!r.draw) continue
    if (r.awaiting && !Object.keys(r.levels).length) continue // 福运奖状态未知，不能当作落空
    const key = r.name + ' · ' + r.sourceLabel + (r.multi ? ' · 复式' : ' · 单式')
    if (!groups.has(key)) groups.set(key, { key, draws: new Set(), hits: new Set(), cost: 0, win: 0, levels: {} })
    const group = groups.get(key)
    group.draws.add(r.issue)
    if (Object.keys(r.levels).length) group.hits.add(r.issue)
    group.cost += r.cost
    group.win += r.won
    for (const lv in r.levels) group.levels[lv] = (group.levels[lv] || 0) + r.levels[lv]
    group.game = r.game
  }
  return Array.from(groups.values(), g => ({
    key: g.key, draws: g.draws.size, hits: g.hits.size, cost: g.cost, win: g.win,
    levels: Object.keys(g.levels).map(lv => levelName(g.game, lv) + '×' + g.levels[lv]).join('、'),
  }))
}

module.exports = { all, gameOf, add, forIssue, has, remove, settle, confirmed, verified, setResult, setReceipt, compare, view }
