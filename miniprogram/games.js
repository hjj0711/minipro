// 四个彩种的规则、出码和兑奖。号码一律是字符串：球类两位 '02'，数字类一位 '7'（七星彩后区 '0'–'14'）
const ssq = require('./ssq.js')

const pad = n => (n < 10 ? '0' : '') + n
const rand = n => Math.floor(Math.random() * n)
const range = (n, from) => Array.from({ length: n }, (_, i) => i + from)
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); const t = a[i]; a[i] = a[j]; a[j] = t }
  return a
}
const balls = (n, k) => shuffle(range(n, 1)).slice(0, k).sort((a, b) => a - b).map(pad)
const digits = k => Array.from({ length: k }, () => String(rand(10)))
// 各奖级单注奖金。接口目前不给奖金：固定奖用规则金额，浮动奖记 0（页面显示「浮动奖」）；
// 接口哪天带上 prizes: [{ level, money }]，这里自动用真实金额
const moneys = (d, fixed) => fixed.map((m, i) => +((d.prizes || []).filter(p => +p.level === i + 1)[0] || { money: m }).money)
// 接口值统一成字符串，和票面一致：球 '02'，数字 '7'（不信任上游一定给字符串）
const ball = a => a.map(n => pad(+n))
const dig = a => a.map(n => String(+n))

// 一批出 k 注，make(i) 出第 i 注；key 相同的注不重复，直到组合用完
function batch(k, make, key, total) {
  const seen = {}
  const out = []
  while (out.length < k) {
    const t = make(out.length)
    const s = key(t)
    if (seen[s] && Object.keys(seen).length < total) continue
    seen[s] = 1
    out.push(t)
  }
  return out
}

// levels：'前区中几个+后区中几个' → 奖级。球类按号码算，数字类按位置算
// anchor：从没联网时推算下期用的一期已知开奖
// theme：按名字和玩法定的主题（标题、印章字、强调色、导航栏），配色在 app.wxss / game.wxss，头图由 tools/art.py 生成
const GAMES = {
  ssq: {
    name: '双色球', kind: 'balls', front: 6, back: 1, pool: [33, 16], issueLen: 7, days: [0, 2, 4], at: [21, 15],
    anchor: { issue: ssq.model.issue, date: ssq.model.date },
    theme: { title: '双色球 · 红蓝问卦', seal: '阴阳', accent: '#B4232B', nav: ['#000000', '#F6F0E1'] }, // 双色 = 阴阳
    algo: '冷门出码',
    note: '玄学负责快乐，数学负责概率：冷门组合中奖概率不变，中大奖时分奖的人少；同批蓝球不重复，每期至少中一注的概率更高。理性购彩。',
    levels: { '6+1': 1, '6+0': 2, '5+1': 3, '5+0': 4, '4+1': 4, '4+0': 5, '3+1': 5, '2+1': 6, '1+1': 6, '0+1': 6 },
    parse: d => ({ red: ball(d.redBalls), blue: ball([d.blueBall]), money: moneys(d, [0, 0, 3000, 200, 10, 5]) }),
    pick(k, latest) { // 回测验证过的冷门算法，见 tools/ssq.py
      const m = latest ? ssq.withPrev(latest.red.map(Number)) : ssq.model
      return ssq.pick(k, m).map(t => ({ red: t.red.map(pad), blue: [pad(t.blue)] }))
    },
  },
  dlt: {
    name: '大乐透', kind: 'balls', front: 5, back: 2, pool: [35, 12], issueLen: 5, days: [1, 3, 6], at: [21, 25],
    anchor: { issue: '26138', date: '2026-12-02' },
    theme: { title: '大乐透 · 招财进宝', seal: '招财', accent: '#9A5B06', nav: ['#000000', '#F8EFDD'] }, // 乐透 = 好彩头
    algo: '随机出码',
    note: '玄学负责快乐，数学负责概率：随机出码与任何选号方法中奖概率相同；同批后区组合不重复，每期至少中一注的概率更高。理性购彩。',
    // 2026 年 2 月新规：7 个奖级、13 个中奖条件（据媒体报道整理，以官方公告为准）
    levels: { '5+2': 1, '5+1': 2, '5+0': 3, '4+2': 3, '4+1': 4, '4+0': 5, '3+2': 5, '3+1': 6, '2+2': 6, '3+0': 7, '2+1': 7, '1+2': 7, '0+2': 7 },
    // 26014 期（2026-02-02）之前是旧规：9 个奖级，同样 13 个中奖条件
    oldLevels: { '5+2': 1, '5+1': 2, '5+0': 3, '4+2': 4, '4+1': 5, '3+2': 6, '4+0': 7, '3+1': 8, '2+2': 8, '3+0': 9, '1+2': 9, '2+1': 9, '0+2': 9 },
    // 新规固定奖按基础金额：奖池 ≥ 8 亿那期实际上调为 6666/380/200/18/7，接口没给奖池所以算不出，会少算
    parse(d) {
      const nums = { red: ball(d.frontBalls), blue: ball(d.backBalls) }
      if (String(d.issue) < '26014') return Object.assign(nums, { old: true, money: moneys(d, [0, 0, 10000, 3000, 300, 200, 100, 15, 5]) })
      const m = moneys(d, [0, 0, 5000, 300, 150, 15])
      return Object.assign(nums, { money: m.concat(m[2] > 5000 ? 7 : 5) })
    },
    pick: k => batch(k, () => ({ red: balls(35, 5), blue: balls(12, 2) }), t => t.blue.join(), 66),
  },
  qxc: {
    name: '七星彩', kind: 'digits', front: 6, back: 1, pool: [10, 15], issueLen: 5, days: [0, 2, 5], at: [21, 25],
    anchor: { issue: '26138', date: '2026-12-01' },
    theme: { title: '七星彩 · 北斗观星', seal: '观星', accent: '#4338CA', nav: ['#ffffff', '#0B1026'] }, // 7 个号 = 北斗七星
    algo: '随机出码',
    note: '玄学负责快乐，数学负责概率：随机出码与任何选号方法中奖概率相同；后区单中也有六等奖，同批后区不重复，每期至少中一注的概率更高。理性购彩。',
    levels: { '6+1': 1, '6+0': 2, '5+1': 3, '5+0': 4, '4+1': 4, '4+0': 5, '3+1': 5, '3+0': 6, '2+1': 6, '1+1': 6, '0+1': 6 },
    parse: d => ({ red: dig(d.numbers.slice(0, 6)), blue: dig(d.numbers.slice(6)), money: moneys(d, [0, 0, 3000, 500, 30, 5]) }),
    pick(k) {
      const backs = shuffle(range(15, 0))
      return range(k, 0).map(i => ({ red: digits(6), blue: [String(backs[i % 15])] }))
    },
  },
  plw: {
    name: '排列5', kind: 'digits', front: 5, back: 0, pool: [10, 0], issueLen: 5, days: [0, 1, 2, 3, 4, 5, 6], at: [21, 25],
    anchor: { issue: '26323', date: '2026-12-03' },
    theme: { title: '排列5 · 五行排盘', seal: '五行', accent: '#0F766E', nav: ['#000000', '#EEF3EA'] }, // 5 位 = 木火土金水
    algo: '随机出码',
    note: '排列5 是固定奖金、不分奖，选什么号中奖概率和奖金都一样，随机即可；同批不重复。理性购彩。',
    levels: { '5+0': 1 },
    parse: d => ({ red: dig(d.numbers), blue: [], money: [100000] }), // 只有一个固定奖
    pick: k => batch(k, () => ({ red: digits(5), blue: [] }), t => t.red.join(''), 1e5),
  },
}
const IDS = ['ssq', 'dlt', 'qxc', 'plw']
const NAMES = ['', '一等奖', '二等奖', '三等奖', '四等奖', '五等奖', '六等奖', '七等奖', '八等奖', '九等奖']

// 每个号码标出中没中；d 为空（还没开奖）时全部不算没中
function mark(id, t, d) {
  const isBall = GAMES[id].kind === 'balls'
  const f = (arr, ref) => arr.map((n, i) => ({ n, miss: !!ref && (isBall ? ref.indexOf(n) < 0 : n !== ref[i]) }))
  return { red: f(t.red, d && d.red), blue: f([].concat(t.blue), d && [].concat(d.blue)) } // v1 记录的 blue 是字符串
}

function level(id, t, d) {
  const m = mark(id, t, d)
  const hit = a => a.filter(x => !x.miss).length
  return (d.old ? GAMES[id].oldLevels : GAMES[id].levels)[hit(m.red) + '+' + hit(m.blue)] || 0
}

const text = t => t.red.join(' ') + ([].concat(t.blue).length ? ' + ' + [].concat(t.blue).join(' ') : '')

module.exports = { GAMES, IDS, NAMES, mark, level, text, pad, range }
