// 开奖数据，全部来自自己的后端 malou.site（已在小程序 request 合法域名里）：
//   GET  /latest           四彩最新一期（带各奖级奖金），四个彩种页共用一份缓存
//   GET  /:game/next       下一期期号和开奖时间（后端知道休市）；拿不到时本地按星期推算
//   GET  /:game?issues=    批量查期号（我的 · 兑奖）
//   GET  /:game?limit=100  往期列表
//   POST /:game/check      复式核奖（我的 · 以后端结果为准）
const { GAMES, IDS, pad, selection } = require('./games.js')

const API = 'https://malou.site/api/lottery/'
const BJ = 8 * 3600e3
const WEEK = '日一二三四五六'

const drawTime = (id, date) => Date.parse(`${date}T${pad(GAMES[id].at[0])}:${pad(GAMES[id].at[1])}:00+08:00`)

function nextDrawAfter(id, t) { // 各彩种固定星期几开奖，时间是北京时间
  const { days, at } = GAMES[id]
  const d = new Date(t + BJ)
  for (let i = 0; ; i++) {
    const when = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + i, at[0] - 8, at[1])
    if (when > t && days.indexOf(new Date(when + BJ).getUTCDay()) >= 0) return when
  }
}

// ponytail: 不知道春节、国庆休市，休市期间算出的下期日期会偏早；节后有新数据就自动纠正
function upcoming(id, latest, now = Date.now()) {
  // 手机时钟比开奖时间慢时，也至少是最新一期的下一期
  const at = Math.max(nextDrawAfter(id, now), nextDrawAfter(id, drawTime(id, latest.date)))
  const short = String(latest.issue).length === 5 // 体彩期号 26138 = 年份后两位 + 序号
  let issue = +latest.issue
  let missed = -1 // 已开奖但数据还没更新的期数
  for (let t = nextDrawAfter(id, drawTime(id, latest.date)); t <= at; t = nextDrawAfter(id, t)) {
    const y = new Date(t + BJ).getUTCFullYear() % (short ? 100 : 1e4)
    issue = y > Math.floor(issue / 1000) ? y * 1000 + 1 : issue + 1
    missed++
  }
  return { issue: String(issue).padStart(String(latest.issue).length, '0'), at, missed, text: when(at) }
}

function when(at) { // 「12月6日 周日 21:15」（北京时间）
  const d = new Date(at + BJ)
  return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日 周${WEEK[d.getUTCDay()]} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}

// 下一期：优先用后端 /next（开奖时间还没过才算数），否则本地推算。missed = 已开奖但数据还没到的期数
function nextInfo(id, latest, server, now = Date.now()) {
  if (!server || server.at <= now) return upcoming(id, latest || GAMES[id].anchor, now)
  const sameYear = latest && latest.issue.slice(0, -3) === server.issue.slice(0, -3)
  const missed = sameYear ? Math.max(0, +server.issue - +latest.issue - 1) : 0
  return { issue: server.issue, at: server.at, missed, text: when(server.at) }
}

function leftParts(at, now = Date.now()) {
  const m = Math.max(0, Math.floor((at - now) / 60e3))
  const d = Math.floor(m / 1440)
  const h = Math.floor((m % 1440) / 60)
  if (d) return [{ value: d, unit: '天' }, { value: h, unit: '小时' }]
  if (h) return [{ value: h, unit: '小时' }, { value: m % 60, unit: '分' }]
  return m ? [{ value: m, unit: '分钟' }] : []
}

function left(at, now) {
  return leftParts(at, now).map(p => `${p.value} ${p.unit}`).join(' ') || '0 分钟'
}

function req(url, body) { // 返回整个响应体；4xx/5xx（含 429 限流、422、503）都当失败，页面退回缓存或本地算
  return new Promise((resolve, reject) => wx.request({
    url,
    method: body ? 'POST' : 'GET',
    data: body,
    header: { 'content-type': 'application/json' },
    timeout: 10000,
    success: r => (r.statusCode === 200 && r.data && r.data.data ? resolve(r.data) : reject(new Error('HTTP ' + r.statusCode))),
    fail: reject,
  }))
}
const get = url => req(url).then(b => b.data)

const slim = (id, d) => Object.assign({ // → issue、date、day、pool，加上 red、blue（数组）、money（各奖级单注奖金）
  issue: String(d.issue),
  date: d.drawDate,
  day: `${d.drawDate.slice(5)} 周${WEEK[new Date(drawTime(id, d.drawDate) + BJ).getUTCDay()]}`,
  pool: typeof d.poolBalanceAfter === 'number' ? d.poolBalanceAfter : null, // 开奖后滚入下期的奖池（元）；后端没有可靠值时不给
  prizes: (d.prizes || []).map(p => ({ level: +p.level, money: +p.money, count: +p.count })), // 官方公布的各奖级单注奖金和全国中奖注数；[] = 还没公布
}, GAMES[id].parse(d))

const fetchDraws = id => get(`${API}${id}?page=1&limit=100`)
  .then(rows => (rows.length ? rows : Promise.reject(new Error('empty'))))
  .then(rows => rows.map(d => slim(id, d)).sort((a, b) => (a.issue < b.issue ? 1 : -1)).slice(0, 100)) // 不全信 limit 和排序

// 批量查期号（每次最多 20 个）→ { list, missing }
function byIssues(id, issues) {
  const chunks = []
  for (let i = 0; i < issues.length; i += 20) chunks.push(issues.slice(i, i + 20))
  return Promise.all(chunks.map(c => req(`${API}${id}?issues=${c.join(',')}`))).then(bs => ({
    list: [].concat(...bs.map(b => b.data.map(d => slim(id, d)))),
    missing: [].concat(...bs.map(b => b.missing || [])),
  }))
}

// 复式核奖（单式也行）→ { ticketCount, totalMoney（null = 奖金待确认）, prizes: [{ level, count, money, totalMoney }] }
const check = (id, issue, t) => req(`${API}${id}/check`, { issue, selection: selection(id, t) }).then(b => b.data)

// 四彩最新：一份缓存四个彩种共用。10 分钟内拉过、或各彩种最新一期之后都还没到开奖时间，就不联网
const LKEY = 'latest.v3' // v2 起带奖池，v3 起带各奖级明细
const cachedLatest = id => (wx.getStorageSync(LKEY) || { data: {} }).data[id] || null
function latest(force) {
  const c = wx.getStorageSync(LKEY) || null
  const now = Date.now()
  const quiet = c && IDS.every(id => !c.data[id] || nextDrawAfter(id, drawTime(id, c.data[id].date)) > now)
  if (!force && c && (now - c.at < 10 * 60e3 || quiet)) return Promise.resolve(c.data)
  return req(API + 'latest').then(b => {
    const data = {}
    IDS.forEach(id => { // 某彩种缺数据（null）就沿用旧缓存；旧数据不覆盖新缓存
      const fresh = b.data[id] ? slim(id, b.data[id]) : null
      const old = c && c.data[id]
      data[id] = old && (!fresh || old.issue > fresh.issue) ? old : fresh
    })
    wx.setStorageSync(LKEY, { at: now, data })
    return data
  })
}

// 下一期：开奖时间没过就用缓存；失败后 5 分钟内不再请求（每 30 秒的倒计时会调它）
const NKEY = id => 'next.v1.' + id
const failedAt = {}
const cachedNext = id => { const c = wx.getStorageSync(NKEY(id)); return c && c.at > Date.now() ? c : null }
function next(id) {
  const c = cachedNext(id)
  if (c) return Promise.resolve(c)
  if (Date.now() - (failedAt[id] || 0) < 5 * 60e3) return Promise.resolve(null)
  return get(`${API}${id}/next`)
    .then(d => {
      const v = { issue: String(d.issue), at: Date.parse(d.drawTime) }
      if (!(v.at > Date.now())) throw new Error('stale next')
      wx.setStorageSync(NKEY(id), v)
      return v
    })
    .catch(() => { failedAt[id] = Date.now(); return null }) // 503 排期未知等：退回本地推算
}

const key = id => 'draws.v3.' + id
const cached = id => wx.getStorageSync(key(id)) || null

// 有缓存且（10 分钟内拉过，或最新数据之后还没到开奖时间）就不联网
function load(id, force) {
  const c = cached(id)
  const now = Date.now()
  if (!force && c && (now - c.at < 10 * 60e3 || nextDrawAfter(id, drawTime(id, c.list[0].date)) > now)) return Promise.resolve(c)
  return fetchDraws(id).then(list => {
    const v = { at: now, list: c && c.list[0].issue > list[0].issue ? c.list : list } // 旧数据不覆盖新缓存
    wx.setStorageSync(key(id), v)
    return v
  })
}

module.exports = { load, cached, latest, cachedLatest, next, cachedNext, nextInfo, byIssues, check, upcoming, left, leftParts }
