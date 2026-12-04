// 往期 / 下期开奖。数据：GitHub terry2010/china-lottery-caipiao-data，每天北京时间约 00:50 更新。
const URLS = [
  'https://raw.githubusercontent.com/terry2010/china-lottery-caipiao-data/HEAD/data/ssq.json',
  // ponytail: jsDelivr 有最长 12 小时缓存，raw 打不开时才用，开奖次日上午前可能还是旧数据
  'https://fastly.jsdelivr.net/gh/terry2010/china-lottery-caipiao-data@main/data/ssq.json',
  'https://cdn.jsdelivr.net/gh/terry2010/china-lottery-caipiao-data@main/data/ssq.json',
]
const BJ = 8 * 3600e3
const WEEK = '日一二三四五六'

const drawTime = date => Date.parse(date + 'T21:15:00+08:00')

function nextDrawAfter(t) { // 每周二、四、日 21:15（北京时间）开奖
  const d = new Date(t + BJ)
  for (let i = 0; ; i++) {
    const at = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + i, 13, 15) // 13:15 UTC = 21:15 北京，同一天
    if (at > t && [0, 2, 4].indexOf(new Date(at).getUTCDay()) >= 0) return at
  }
}

// ponytail: 不知道春节休市，休市期间算出的下期日期会偏早；节后有新数据就自动纠正
function upcoming(latest, now = Date.now()) {
  const at = nextDrawAfter(now)
  let issue = +latest.issue
  let missed = -1 // 已开奖但数据还没更新的期数
  for (let t = nextDrawAfter(drawTime(latest.date)); t <= at; t = nextDrawAfter(t)) {
    const y = new Date(t).getUTCFullYear()
    issue = y > Math.floor(issue / 1000) ? y * 1000 + 1 : issue + 1
    missed++
  }
  const d = new Date(at + BJ)
  return { issue: String(issue), at, missed, text: `${d.getUTCMonth() + 1}月${d.getUTCDate()}日 周${WEEK[d.getUTCDay()]} 21:15` }
}

function left(at, now = Date.now()) {
  const m = Math.max(0, Math.floor((at - now) / 60e3))
  const d = Math.floor(m / 1440)
  const h = Math.floor((m % 1440) / 60)
  return d ? `${d} 天 ${h} 小时` : h ? `${h} 小时 ${m % 60} 分` : `${m} 分钟`
}

function get(url) {
  return new Promise((resolve, reject) => wx.request({
    url,
    timeout: 10000,
    success: r => (r.statusCode === 200 && r.data && r.data.data ? resolve(r.data.data) : reject(new Error('HTTP ' + r.statusCode))),
    fail: reject,
  }))
}

function fetchDraws() {
  return URLS.reduce((p, url) => p.catch(() => get(url)), Promise.reject())
    .then(rows => rows.sort((a, b) => (a.issue < b.issue ? 1 : -1)).slice(0, 100).map(d => ({
      issue: d.issue,
      date: d.date,
      day: `${d.date.slice(5)} 周${WEEK[new Date(drawTime(d.date)).getUTCDay()]}`,
      red: d.front,
      blue: d.back[0],
    })))
}

const cached = () => wx.getStorageSync('draws') || null

// 有缓存且（10 分钟内拉过，或最新数据之后还没到开奖时间）就不联网
function load(force) {
  const c = cached()
  const now = Date.now()
  if (!force && c && (now - c.at < 10 * 60e3 || nextDrawAfter(drawTime(c.list[0].date)) > now)) return Promise.resolve(c)
  return fetchDraws().then(list => {
    const v = { at: now, list: c && c.list[0].issue > list[0].issue ? c.list : list } // CDN 旧数据不覆盖新缓存
    wx.setStorageSync('draws', v)
    return v
  })
}

module.exports = { load, cached, upcoming, left }
