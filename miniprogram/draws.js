// 往期 / 下期开奖。数据：自己的后端 malou.site（已在小程序 request 合法域名里），
// 双色球来自福彩网公告，体彩三种来自体彩网；服务端缓存 60 秒。
const { GAMES, pad } = require('./games.js')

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
  const d = new Date(at + BJ)
  const time = `${pad(GAMES[id].at[0])}:${pad(GAMES[id].at[1])}`
  return { issue: String(issue).padStart(String(latest.issue).length, '0'), at, missed, text: `${d.getUTCMonth() + 1}月${d.getUTCDate()}日 周${WEEK[d.getUTCDay()]} ${time}` }
}

function left(at, now = Date.now()) {
  const m = Math.max(0, Math.floor((at - now) / 60e3))
  const d = Math.floor(m / 1440)
  const h = Math.floor((m % 1440) / 60)
  return d ? `${d} 天 ${h} 小时` : h ? `${h} 小时 ${m % 60} 分` : `${m} 分钟`
}

function get(url) { // 4xx/5xx（含 429 限流、上游超时）都当失败，页面退回缓存
  return new Promise((resolve, reject) => wx.request({
    url,
    timeout: 10000,
    success: r => (r.statusCode === 200 && r.data && r.data.data ? resolve(r.data.data) : reject(new Error('HTTP ' + r.statusCode))),
    fail: reject,
  }))
}

const slim = (id, d) => Object.assign({ // → issue、date、day，加上 red、blue（数组）、money（各奖级单注奖金）
  issue: String(d.issue),
  date: d.drawDate,
  day: `${d.drawDate.slice(5)} 周${WEEK[new Date(drawTime(id, d.drawDate) + BJ).getUTCDay()]}`,
}, GAMES[id].parse(d))

const fetchDraws = id => get(`${API}${id}?page=1&limit=100`)
  .then(rows => (rows.length ? rows : Promise.reject(new Error('empty'))))
  .then(rows => rows.map(d => slim(id, d)).sort((a, b) => (a.issue < b.issue ? 1 : -1)).slice(0, 100)) // 不全信 limit 和排序

// 单查一期：给超出最近 100 期的旧记录兑奖用
const one = (id, issue) => get(API + id + '/' + issue).then(d => slim(id, d))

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

module.exports = { load, cached, one, upcoming, left }
