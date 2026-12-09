// 四个彩种的规则、出码和兑奖。号码一律是字符串：球类两位 '02'，数字类一位 '7'（七星彩后区 '0'–'14'）
// 一注票 { red, blue }：单式和复式同一种格式
//   球类：red / blue 是号码数组，个数多于规定就是复式（如双色球 8 红 2 蓝）
//   数字类：red 每位一个字符串，多个字就是该位复式（'137' = 这一位选 1、3、7）；blue 是后区号码数组
const ssq = require('./ssq.js')
const F = require('./filters.js')
const DLT = require('./dlt_model.js') // 大乐透人气模型（tools/dlt.py 训练）
const dltScore = v => v.reduce((s, n) => s + DLT.front[n - 1], 0) // 前区人气分，越低买的人越少
const dltBackScore = p => DLT.back[p[0] - 1] + DLT.back[p[1] - 1]

const pad = n => (n < 10 ? '0' : '') + n
// 金额：11.75 亿 / 3460 万 / 5000 元
const yuan = x => (x >= 1e8 ? (x / 1e8).toFixed(2) + ' 亿' : x >= 1e4 ? Math.round(x / 1e4) + ' 万' : Math.round(x) + ' 元')
const rand = n => Math.floor(Math.random() * n)
const range = (n, from) => Array.from({ length: n }, (_, i) => i + from)
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); const t = a[i]; a[i] = a[j]; a[j] = t }
  return a
}
const balls = (n, k) => shuffle(range(n, 1)).slice(0, k).sort((a, b) => a - b).map(pad)
const digits = k => Array.from({ length: k }, () => String(rand(10)))
const digitSet = k => shuffle(range(10, 0)).slice(0, k).sort((a, b) => a - b).join('')
// 数字类复式：随机挑 p 位、每位选 k 个数，其余位各 1 个
const digitTicket = (positions, k, p) => { const multi = shuffle(range(positions, 0)).slice(0, p); return range(positions, 0).map(i => digitSet(multi.indexOf(i) >= 0 ? k : 1)) }
const C = (n, k) => { if (k < 0 || k > n) return 0; let r = 1; for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1); return Math.round(r) }
// 各奖级单注奖金。接口目前不给奖金：固定奖用规则金额，浮动奖记 0（页面显示「浮动奖」）；
// 接口哪天带上 prizes: [{ level, money }]，这里自动用真实金额
const moneys = (d, fixed) => fixed.map((m, i) => +((d.prizes || []).filter(p => +p.level === i + 1)[0] || { money: m }).money)
// 接口值统一成字符串，和票面一致：球 '02'，数字 '7'（不信任上游一定给字符串）
const ball = a => a.map(n => pad(+n))
const dig = a => a.map(n => String(+n))

// 「发牌」：号码像一副牌，洗好后每注依次发 size 张，发完一轮再洗。
// 每注单看仍是均匀随机；同一批里号码尽量不重复（大乐透前 7 注前区 35 个号各用一次）
function deck(nums, size, k) {
  const out = []
  let d = []
  for (let i = 0; i < k; i++) {
    if (d.length < size) d = d.concat(shuffle(nums.filter(x => d.indexOf(x) < 0))) // 补牌：不和手上剩的重复，同注不会重号
    out.push(d.splice(0, size).sort((a, b) => a - b))
  }
  return out
}

// 后区两两组合的出码顺序：每轮把号码洗好两两配对（同一轮不共用号码），轮完再来；组合不重复，最多给 need 个
function spreadPairs(pool, need) {
  const total = pool.length * (pool.length - 1) / 2
  const seen = {}
  const out = []
  for (let round = 0; out.length < Math.min(need, total) && round < 200; round++) {
    const s = shuffle(pool.slice())
    for (let i = 0; i + 1 < s.length; i += 2) {
      const pr = [Math.min(s[i], s[i + 1]), Math.max(s[i], s[i + 1])]
      if (!seen[pr]) { seen[pr] = 1; out.push(pr) }
    }
  }
  for (let i = 0; i < pool.length && out.length < Math.min(need, total); i++) { // 后面几轮多半撞上用过的，剩下的直接补齐
    for (let j = i + 1; j < pool.length; j++) {
      const pr = [Math.min(pool[i], pool[j]), Math.max(pool[i], pool[j])]
      if (!seen[pr]) { seen[pr] = 1; out.push(pr) }
    }
  }
  return out.slice(0, need)
}

// 大乐透冷门 + 错开：每注都在「人气最低 20%」的前区组合里，再从中挑和本批已出号码重叠最少的
function dltFronts(k) {
  const used = {}
  const out = []
  for (let i = 0; i < k; i++) {
    let best = null
    let bestKey = Infinity
    for (let t = 0; t < 400; t++) { // 冷门约占 1/5，400 次里抽不到冷门的概率可以忽略；真抽不到就用最冷的那个
      const f = shuffle(range(35, 1)).slice(0, 5)
      const cold = dltScore(f) <= DLT.cut
      const key = (cold ? 0 : 1000) + f.reduce((a, n) => a + (used[n] || 0), 0) // 先要冷门，再要重叠少
      if (key < bestKey) { best = f; bestKey = key; if (key === 0) break }
    }
    best.forEach(n => { used[n] = (used[n] || 0) + 1 })
    out.push(best.sort((a, b) => a - b))
  }
  return out
}

// 大乐透后区：先在人气最低的 30% 组合里随机，再按冷→热；同批组合不重复、号码尽量错开
function dltBacks(pool, k) {
  const all = []
  for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) all.push([pool[i], pool[j]])
  all.sort((p, q) => dltBackScore(p) - dltBackScore(q))
  const n30 = Math.ceil(all.length * 0.3)
  const order = shuffle(all.slice(0, n30)).concat(all.slice(n30))
  const used = {}
  const out = []
  const want = Math.min(k, all.length)
  while (out.length < want) {
    let bi = -1
    let bk = Infinity
    for (let i = 0; i < order.length; i++) { const r = (used[order[i][0]] || 0) + (used[order[i][1]] || 0); if (r < bk) { bk = r; bi = i; if (!r) break } }
    const p = order.splice(bi, 1)[0]
    p.forEach(n => { used[n] = (used[n] || 0) + 1 })
    out.push(p)
  }
  return out
}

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
// multi：复式选号范围 [最少, 最多] 和默认值 init。pickMulti(前区, 后区, 上期, 复式位数) 出一注复式
//   球类：front / back 是前区、后区选几个
//   数字类：positions 是「几位多选」，front 是「多选的位每位选几个」，back 是后区选几个；init = [每位几个, 后区, 位数]
//   （不要每位都多选：5 位各 3 个就是 3^5 = 243 注，实际买复式一般只在一两位上多选）
const GAMES = {
  ssq: {
    name: '双色球', kind: 'balls', front: 6, back: 1, pool: [33, 16], issueLen: 7, days: [0, 2, 4], at: [21, 15],
    anchor: { issue: ssq.model.issue, date: ssq.model.date },
    theme: { title: '双色球 · 红蓝问卦', seal: '阴阳', accent: '#B4232B', paper: '#F6F0E1', nav: ['#000000', '#F6F0E1'] }, // 双色 = 阴阳
    algo: '冷门出码',
    levels: { '6+1': 1, '6+0': 2, '5+1': 3, '5+0': 4, '4+1': 4, '4+0': 5, '3+1': 5, '2+1': 6, '1+1': 6, '0+1': 6 },
    // 福运奖是第 7 级（开奖数据和后端核奖都用 level 7）；只在后端核奖结果里出现，本地兜底不算它
    levelNames: { 7: '福运奖' },
    parse: d => ({ red: ball(d.redBalls), blue: ball([d.blueBall]), money: moneys(d, [0, 0, 3000, 200, 10, 5]) }),
    pick(k, latest) { // 回测验证过的冷门算法，见 tools/ssq.py
      const m = latest ? ssq.withPrev(latest.red.map(Number)) : ssq.model
      return ssq.pick(k, m).map(t => ({ red: t.red.map(pad), blue: [pad(t.blue)] }))
    },
    // 复式规则：红 7–20、蓝 2–16（6+1 是单式）
    multi: { labels: ['红球', '蓝球'], front: [6, 20], back: [1, 16], init: [8, 1] },
    pickMulti(R, B, latest) { // 冷门复式：全部子组合的平均人气分也在冷门线以下，蓝球取最冷的 B 个
      const t = ssq.pickMulti(R, B, latest ? ssq.withPrev(latest.red.map(Number)) : ssq.model)
      return { red: t.red.map(pad), blue: t.blue.map(pad) }
    },
  },
  dlt: {
    name: '大乐透', kind: 'balls', front: 5, back: 2, pool: [35, 12], issueLen: 5, days: [1, 3, 6], at: [21, 25],
    anchor: { issue: '26138', date: '2026-12-02' },
    theme: { title: '大乐透 · 招财进宝', seal: '招财', accent: '#9A5B06', paper: '#F8EFDD', nav: ['#000000', '#F8EFDD'] }, // 乐透 = 好彩头
    algo: '冷门出码',
    // 2026 年 2 月新规：7 个奖级、13 个中奖条件（据媒体报道整理，以官方公告为准）
    levels: { '5+2': 1, '5+1': 2, '5+0': 3, '4+2': 3, '4+1': 4, '4+0': 5, '3+2': 5, '3+1': 6, '2+2': 6, '3+0': 7, '2+1': 7, '1+2': 7, '0+2': 7 },
    // 26014 期（2026-02-02）之前是旧规：9 个奖级，同样 13 个中奖条件
    oldLevels: { '5+2': 1, '5+1': 2, '5+0': 3, '4+2': 4, '4+1': 5, '3+2': 6, '4+0': 7, '3+1': 8, '2+2': 8, '3+0': 9, '1+2': 9, '2+1': 9, '0+2': 9 },
    // 新规固定奖按基础金额：奖池 ≥ 8 亿那期实际上调为 6666/380/200/18/7，接口没给奖池所以算不出，会少算
    parse(d) {
      const nums = { red: ball(d.frontBalls), blue: ball(d.backBalls) }
      if (String(d.issue) < '26014') return Object.assign(nums, { old: true, money: moneys(d, [0, 0, 10000, 3000, 300, 200, 100, 15, 5]) })
      const m = moneys(d, [0, 0, 5000, 300, 150, 15, 0])
      if (!(d.prizes || []).some(p => +p.level === 7)) m[6] = m[2] > 5000 ? 7 : 5 // 数据没给七等：按三等是否上调推断
      return Object.assign(nums, { money: m })
    },
    pick(k) { // 冷门（人气最低 20%）+ 同批号码错开
      const backs = dltBacks(range(12, 1), k)
      return dltFronts(k).map((red, i) => ({ red: red.map(pad), blue: backs[i % backs.length].map(pad) }))
    },
    // ponytail: 没查到体彩公布的复式上限，先按前区 20、后区 12；页面会显示注数和金额
    multi: { labels: ['前区', '后区'], front: [5, 20], back: [2, 12], init: [6, 3] },
    pickMulti: (F, B) => ({ red: balls(35, F), blue: balls(12, B) }),
  },
  qxc: {
    name: '七星彩', kind: 'digits', front: 6, back: 1, pool: [10, 15], issueLen: 5, days: [0, 2, 5], at: [21, 25],
    anchor: { issue: '26138', date: '2026-12-01' },
    theme: { title: '七星彩 · 北斗观星', seal: '观星', accent: '#4338CA', paper: '#EDEEF5', nav: ['#ffffff', '#0B1026'] }, // 7 个号 = 北斗七星
    algo: '随机出码',
    levels: { '6+1': 1, '6+0': 2, '5+1': 3, '5+0': 4, '4+1': 4, '4+0': 5, '3+1': 5, '3+0': 6, '2+1': 6, '1+1': 6, '0+1': 6 },
    parse: d => ({ red: dig(d.numbers.slice(0, 6)), blue: dig(d.numbers.slice(6)), money: moneys(d, [0, 0, 3000, 500, 30, 5]) }),
    pick(k) {
      const backs = shuffle(range(15, 0))
      return range(k, 0).map(i => ({ red: digits(6), blue: [String(backs[i % 15])] }))
    },
    multi: { labels: ['每位几个', '后区'], positions: [0, 6], front: [2, 10], back: [1, 15], init: [2, 1, 1] },
    pickMulti: (k, B, latest, p) => ({ red: digitTicket(6, k, p || 0), blue: shuffle(range(15, 0)).slice(0, B).sort((a, b) => a - b).map(String) }),
  },
  plw: {
    name: '排列5', kind: 'digits', front: 5, back: 0, pool: [10, 0], issueLen: 5, days: [0, 1, 2, 3, 4, 5, 6], at: [21, 25],
    anchor: { issue: '26323', date: '2026-12-03' },
    theme: { title: '排列5 · 五行排盘', seal: '五行', accent: '#0F766E', paper: '#EEF3EA', nav: ['#000000', '#EEF3EA'] }, // 5 位 = 木火土金水
    algo: '随机出码',
    levels: { '5+0': 1 },
    parse: d => ({ red: dig(d.numbers), blue: [], money: [100000] }), // 只有一个固定奖
    pick: k => batch(k, () => ({ red: digits(5), blue: [] }), t => t.red.join(''), 1e5),
    multi: { labels: ['每位几个', ''], positions: [1, 5], front: [2, 10], back: [0, 0], init: [2, 0, 2] },
    pickMulti: (k, B, latest, p) => ({ red: digitTicket(5, k, p || 0), blue: [] }),
  },
}
const IDS = ['ssq', 'dlt', 'qxc', 'plw']
const NAMES = ['', '一等奖', '二等奖', '三等奖', '四等奖', '五等奖', '六等奖', '七等奖', '八等奖', '九等奖']
// 奖级名称：彩种自己的叫法优先（双色球 7 级 = 福运奖；大乐透 7 级仍是七等奖）
const levelName = (id, lv) => (GAMES[id].levelNames || {})[lv] || NAMES[lv] || lv + '等奖'

const back = t => [].concat(t.blue) // v1 记录的 blue 是字符串

// 每个号码标出中没中；d 为空（还没开奖）时全部不算没中。数字类按位：这一位的号码集合里有开奖数字就算中
function mark(id, t, d) {
  const isBall = GAMES[id].kind === 'balls'
  const front = t.red.map((n, i) => ({ n, miss: !!d && (isBall ? d.red.indexOf(n) < 0 : n.indexOf(d.red[i]) < 0) }))
  return { red: front, blue: back(t).map(n => ({ n, miss: !!d && back(d).indexOf(n) < 0 })) }
}

// 一注（单式或复式）是多少注
function bets(id, t) {
  const g = GAMES[id]
  if (g.kind === 'balls') return C(t.red.length, g.front) * C(back(t).length, g.back)
  return t.red.reduce((p, s) => p * s.length, 1) * (g.back ? back(t).length : 1)
}

const isMulti = (id, t) => bets(id, t) > 1

// 只知道选几个号时（复式选号器）：注数、标签、注数怎么来的
function sizeInfo(id, f, b, p) {
  const g = GAMES[id]
  const [lf, lb] = g.multi.labels
  if (g.kind === 'balls') {
    const n = C(f, g.front) * C(b, g.back)
    return { bets: n, cost: n * 2, label: `${f}+${b} 复式`, how: `${lf}${f}选${g.front}有 ${C(f, g.front)} 组 × ${lb}${b}选${g.back}有 ${C(b, g.back)} 组` }
  }
  const n = Math.pow(f, p) * (g.back ? b : 1) // 多选的 p 位各 f 种，其余位 1 种，再乘后区
  const parts = (p ? [`${p}位×${f}`] : []).concat(g.back && b > 1 ? [`后区${b}个`] : [])
  const how = (p ? `${p} 位各选 ${f} 个 = ${f}${p > 1 ? '^' + p : ''} = ${Math.pow(f, p)} 组，其余位各 1 个` : `前 ${g.front} 位各 1 个`) + (g.back ? ` × 后区 ${b} 个` : '')
  return { bets: n, cost: n * 2, label: parts.length ? parts.join(' + ') : '单式', how }
}

// 常用复式（选号器上的快捷按钮）
// ---- 带条件出码（胆码、杀号、奇偶、大小、和值、跨度、连号，见 filters.js）----
// 后区可选项（按出码顺序）：双色球按冷门从冷到热；大乐透是全部两两组合（打乱）；七星彩是全部号码（打乱）
function backOptions(id, c, latest) {
  const g = GAMES[id]
  const pool = F.backValues(g).filter(x => c.killB.indexOf(x) < 0)
  if (id === 'ssq') return ssqModel(latest).blues.filter(b => pool.indexOf(b) >= 0).map(b => [pad(b)])
  if (id === 'dlt') return dltBacks(pool, Infinity).map(p => p.map(pad)) // 冷门在前、错开配对
  if (id === 'qxc') return shuffle(pool.map(x => [String(x)]))
  return [[]]
}
const ssqModel = latest => (latest ? ssq.withPrev(latest.red.map(Number)) : ssq.model)
const asFront = (g, v) => (g.kind === 'balls' ? v.map(pad) : v.map(String))

// 单式：在满足条件的前区组合里等概率抽 k 个不同的（双色球优先冷门），后区按各彩种规则同批不重复。
// 满足条件的注数不够 k 注时只出这么多（返回的数组会短于 k），绝不重复、绝不死循环
function pickWith(id, k, latest, c) {
  const g = GAMES[id]
  const backs = backOptions(id, c, latest)
  const n = F.count(g, c)
  if (!n || !backs.length) return []
  k = Math.min(k, n * backs.length)
  let fronts
  if (id === 'ssq') { const m = ssqModel(latest); fronts = F.sample(g, c, Math.min(k, n), v => ssq.score(v, m), m.cut) }
  else if (id === 'dlt') fronts = F.sample(g, c, Math.min(k, n), dltScore, DLT.cut) // 条件内优先冷门
  else fronts = F.sample(g, c, Math.min(k, n))
  const N = fronts.length
  // 前区够用：每注不同前区，后区按顺序轮换；前区不够：前区循环，后区每轮换一个 → (前区, 后区) 两两不同
  return range(k, 0).map(i => ({ red: asFront(g, fronts[i % N]), blue: backs[(N >= k ? i : Math.floor(i / N)) % backs.length] }))
}

// 复式 + 条件：只用胆码和杀号（形态条件对复式不成立）
function pickMultiWith(id, f, b, latest, p, c) {
  const g = GAMES[id]
  const backPool = F.backValues(g).filter(x => c.killB.indexOf(x) < 0)
  if (g.kind === 'balls') {
    const blue = id === 'ssq' ? ssqModel(latest).blues.filter(x => backPool.indexOf(x) >= 0).slice(0, b) : shuffle(backPool.slice()).slice(0, b)
    if (id === 'ssq') { // 冷门复式：在胆码 + 杀号范围内找子组合平均最冷的一组
      const t = ssq.pickMulti(f, b, ssqModel(latest), { sample: () => F.multiFront(g, c, f) })
      return { red: t.red.map(pad), blue: blue.sort((x, y) => x - y).map(pad) }
    }
    return { red: F.multiFront(g, c, f).map(pad), blue: blue.sort((x, y) => x - y).map(pad) }
  }
  const digitPool = F.frontValues(g).filter(x => c.killF.indexOf(x) < 0)
  const multi = shuffle(range(g.front, 0)).slice(0, p || 0)
  const red = range(g.front, 0).map(i => shuffle(digitPool.slice()).slice(0, multi.indexOf(i) >= 0 ? f : 1).sort((x, y) => x - y).join(''))
  return { red, blue: shuffle(backPool.slice()).slice(0, b).sort((x, y) => x - y).map(String) }
}

// ---- 奖级表（上期开奖的「奖金」弹窗）----
const BASE = { ssq: [0, 0, 3000, 200, 10, 5], dlt: [0, 0, 5000, 300, 150, 15, 5], qxc: [0, 0, 3000, 500, 30, 5], plw: [100000] } // 规则金额，一二等是浮动奖（排列5 只有固定奖）
const ZONES = { ssq: '红球+蓝球', dlt: '前区+后区', qxc: '前 6 位对位+后区', plw: '5 位按位' }
const commas = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

// 一期开奖的奖级表：每级的中奖条件、单注奖金、全国中奖注数。金额以当期官方公布为准；没公布的用规则金额，浮动奖标「浮动」
function prizeTable(id, d) {
  const g = GAMES[id]
  const table = d && d.old ? g.oldLevels : g.levels
  const conds = {}
  Object.keys(table).forEach(k => { (conds[table[k]] = conds[table[k]] || []).push(k) })
  const pub = {}
  ;((d && d.prizes) || []).forEach(p => { pub[p.level] = p })
  const levels = Object.keys(conds).map(Number).concat(Object.keys(pub).map(Number)).filter((x, i, a) => a.indexOf(x) === i).sort((a, b) => a - b)
  const floating = lv => id !== 'plw' && lv <= 2
  const rows = levels.map(lv => {
    const p = pub[lv]
    const base = (BASE[id] || [])[lv - 1]
    const cond = id === 'plw' ? '5 位全中' : conds[lv] ? conds[lv].join('、') : '按当期公告' // 福运奖等规则表里没有的级别
    let money
    if (p && p.count === 0 && !p.money) money = floating(lv) ? '本期无人中' : commas(base || 0) + ' 元'
    else if (p) money = commas(p.money) + ' 元'
    else money = floating(lv) || !base ? '浮动' : commas(base) + ' 元'
    return { level: lv, name: levelName(id, lv), cond, money, count: p ? commas(p.count) : '—', floating: floating(lv) }
  })
  return { rows, zones: ZONES[id], published: !!(d && d.prizes && d.prizes.length) }
}

const PRESETS = {
  ssq: [[7, 1], [8, 1], [9, 1], [6, 2], [7, 2], [10, 1]],
  dlt: [[6, 2], [5, 3], [7, 2], [6, 3], [5, 4], [8, 2]],
  qxc: [[2, 3, 0], [2, 1, 1], [3, 1, 1], [2, 2, 2], [2, 1, 3]], // [每位几个, 后区, 位数]
  plw: [[2, 0, 1], [2, 0, 2], [3, 0, 1], [2, 0, 3], [3, 0, 2], [2, 0, 5]],
}
// 复式标签：球类「8+2 复式」，数字类「复式」
// 复式标签：球类「8+2 复式」；数字类按实际选法「2位×2 + 后区3个」，各位个数不一样时写「复式」
function label(id, t) {
  if (!isMulti(id, t)) return ''
  if (GAMES[id].kind === 'balls') return `${t.red.length}+${back(t).length} 复式`
  const multi = t.red.filter(s => s.length > 1)
  const same = multi.every(s => s.length === multi[0].length)
  const parts = (!multi.length ? [] : same ? [`${multi.length}位×${multi[0].length}`] : ['复式']).concat(back(t).length > 1 ? [`后区${back(t).length}个`] : [])
  return parts.join(' + ')
}

// 兑奖：一注复式里各奖级中了几注 { 奖级: 注数 }。不展开成单式，直接按组合数算：
//   球类：前区选 F 个、其中 hf 个开出，恰好中 i 个的子组合数 = C(hf, i)·C(F−hf, 前区个数−i)，后区同理再相乘
//   数字类：每位 (没中的选法 + 中的选法·x) 连乘，x 的幂次 = 中了几位；后区同理
function breakdown(id, t, d) {
  const g = GAMES[id]
  const table = d.old ? g.oldLevels : g.levels
  const out = {}
  const add = (f, b, n) => { const lv = table[f + '+' + b]; if (lv && n) out[lv] = (out[lv] || 0) + n }
  const hb = back(t).filter(n => back(d).indexOf(n) >= 0).length
  const backWays = j => C(hb, j) * C(back(t).length - hb, g.back - j) // 后区恰好中 j 个的选法
  if (g.kind === 'balls') {
    const hf = t.red.filter(n => d.red.indexOf(n) >= 0).length
    for (let i = 0; i <= g.front; i++) for (let j = 0; j <= g.back; j++) add(i, j, C(hf, i) * C(t.red.length - hf, g.front - i) * backWays(j))
    return out
  }
  let poly = [1] // poly[k] = 前区恰好中 k 位的选法数
  t.red.forEach((s, i) => {
    const h = s.indexOf(d.red[i]) >= 0 ? 1 : 0
    poly = poly.concat(0).map((c, k) => c * (s.length - h) + (k ? poly[k - 1] * h : 0))
  })
  poly.forEach((n, k) => { for (let j = 0; j <= g.back; j++) add(k, j, n * backWays(j)) })
  return out
}

// 兑奖结果：合计奖金、有没有浮动奖（金额未知）、文字（单式「六等奖 ¥5」，复式「五等奖×2、六等奖×6 ¥50」）
function prize(id, t, d) {
  const bd = breakdown(id, t, d)
  let money = 0
  let big = false
  const parts = Object.keys(bd).sort((a, b) => a - b).map(lv => {
    const m = d.money[lv - 1] || 0
    money += m * bd[lv]
    big = big || !m
    return levelName(id, lv) + (bd[lv] > 1 ? '×' + bd[lv] : '')
  })
  const text = parts.length ? parts.join('、') + (money ? ` ¥${money}` : '') + (big ? (money ? ' + 浮动奖' : ' 浮动奖') : '') : ''
  return { money, big, text }
}

function level(id, t, d) { // 单式的奖级（0 = 没中）
  const lv = Object.keys(breakdown(id, t, d))
  return lv.length ? +lv[0] : 0
}

// POST /check 的 selection：球类直接给号码；数字类每位一个数组（七星彩末位是后区，'12' 是一个选项）
function selection(id, t) {
  if (id === 'ssq') return { redBalls: t.red, blueBalls: back(t) }
  if (id === 'dlt') return { frontBalls: t.red, backBalls: back(t) }
  const positions = t.red.map(s => s.split(''))
  return { positions: GAMES[id].back ? positions.concat([back(t)]) : positions }
}

// 复制用的文字：数字类复式位写成 (1,3,7)
function text(id, t) {
  const many = a => (a.length > 1 ? `(${a.join(',')})` : a[0])
  const front = GAMES[id].kind === 'balls' ? t.red.join(' ') : t.red.map(s => many(s.split(''))).join(' ')
  const b = back(t)
  return front + (b.length ? ' + ' + (GAMES[id].kind === 'balls' ? b.join(' ') : many(b)) : '')
}

module.exports = { GAMES, IDS, NAMES, levelName, yuan, prizeTable, PRESETS, pickWith, pickMultiWith, mark, bets, isMulti, label, sizeInfo, breakdown, prize, level, selection, text, pad, range }
