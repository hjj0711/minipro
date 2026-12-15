// 四个彩种的规则、出码和兑奖。号码一律是字符串：球类两位 '02'，数字类一位 '7'（七星彩后区 '0'–'14'）
// 一注票 { red, blue }：单式和复式同一种格式
//   球类：red / blue 是号码数组，个数多于规定就是复式（如双色球 8 红 2 蓝）
//   数字类：red 每位一个字符串，多个字就是该位复式（'137' = 这一位选 1、3、7）；blue 是后区号码数组
const ssq = require('./ssq.js')
const F = require('./filters.js')
const DLT = require('./dlt_model.js') // 大乐透人气模型（tools/dlt.py 训练）
const TPL = require('./dlt_templates.js') // 大乐透 1–20 注最优模板（tools/exact/gen_dlt_templates.py 离线算好）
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
// 接口值统一成字符串，和票面一致：球 '02'，数字 '7'（不信任上游一定给字符串）
const ball = a => a.map(n => pad(+n))
const dig = a => a.map(n => String(+n))

// ---- 大乐透：模板 + 随机重标号 ----
// 离线用全枚举（21,425,712 种开奖）+ 模拟退火，为 k = 1–20 各找一组「至少中一注」概率最高的 k 注（前区都在人气最低 30%），存在 dlt_templates.js。
// 出码时把模板随机「换号」：前区 35 个号做随机对换（换完所有注仍在冷门 30% 才接受）、后区 12 个号随机置换。
// 换号是对称变换，开奖分布不变，所以每次出的这批号「至少中一注」的概率都精确等于模板值；单注中奖概率和期望都不变。
// 每次换出来的号都不一样，不会人人买同一批（同号多了，中了要分奖）
const TPL_STEPS = 1500 // 前区随机对换的尝试次数
let tplCut = null
function dltCut30() { // 前区人气分 <= 这条线 = 最冷 30%；模型更新过就按新权重枚举一遍重算（只算一次）
  if (tplCut != null) return tplCut
  if (TPL.issue === DLT.issue) return (tplCut = TPL.cut + 1e-9)
  const v = new Float64Array(324632)
  let n = 0
  const w = DLT.front
  for (let a = 0; a < 35; a++) for (let b = a + 1; b < 35; b++) for (let c = b + 1; c < 35; c++) for (let d = c + 1; d < 35; d++) {
    const s4 = w[a] + w[b] + w[c] + w[d]
    for (let e = d + 1; e < 35; e++) v[n++] = s4 + w[e]
  }
  v.sort()
  return (tplCut = v[Math.ceil(TPL.share * n) - 1] + 1e-9)
}
function dltFromTemplate(k) {
  const T = TPL.t[k]
  if (!T) return null
  const cut = dltCut30()
  const w = DLT.front
  const perm = range(36, 0) // perm[x] = 模板号 x 换成的号
  const hotOf = () => { let h = 0; for (let i = 0; i < T.f.length; i++) { const f = T.f[i]; if (w[perm[f[0]] - 1] + w[perm[f[1]] - 1] + w[perm[f[2]] - 1] + w[perm[f[3]] - 1] + w[perm[f[4]] - 1] > cut) h++ } return h }
  let hot = hotOf() // 模板按当前模型都冷时为 0；模型换过权重时随机对换只会让「不冷的注」越来越少
  for (let s = 0; s < TPL_STEPS; s++) {
    const a = 1 + rand(35)
    const b = 1 + rand(35)
    if (a === b) continue
    let t = perm[a]; perm[a] = perm[b]; perm[b] = t
    const h = hotOf()
    if (h <= hot) hot = h
    else { t = perm[a]; perm[a] = perm[b]; perm[b] = t }
  }
  // 后区：12 个号随机置换，试 30 个挑后区人气分总和最低的（仍然每次不同）
  let pb = null
  let pbScore = Infinity
  for (let r = 0; r < 30; r++) {
    const q = [0].concat(shuffle(range(12, 1)))
    let sc = 0
    for (let i = 0; i < T.b.length; i++) sc += dltBackScore([q[T.b[i][0]], q[T.b[i][1]]])
    if (sc < pbScore) { pbScore = sc; pb = q }
  }
  const asc = (x, y) => x - y
  return T.f.map((f, i) => ({ red: f.map(x => perm[x]).sort(asc), blue: T.b[i].map(y => pb[y]).sort(asc) }))
}

// 没有模板时（k > 20）：结构随机。前区在最冷 30% 里随机构造，和本批每注最多共用 1 个号、号码出现次数均衡；
// 后区用 dltBacks（组合不重复、号码均衡）。每注抽样有上限，凑不出就放宽（先放开共用限制，再放开冷门），绝不死循环
function dltStructured(k) {
  const cut = dltCut30()
  const cap = Math.ceil(5 * k / 35)
  const cover = new Uint8Array(36 * 36)
  const used = new Int16Array(36)
  const seen = new Set()
  const box = new Int8Array(35)
  const out = []
  const draw = (pair, cold) => {
    for (let i = 0; i < 35; i++) box[i] = i + 1
    let n = 0
    let sc = 0
    for (let i = 0; i < 35 && n < 5; i++) {
      const j = i + rand(35 - i)
      const x = box[j]; box[j] = box[i]; box[i] = x
      if (pair && used[x] >= cap) continue
      let ok = true
      if (pair) for (let q = 0; q < n; q++) if (cover[box[q] * 36 + x]) { ok = false; break }
      if (!ok) continue
      box[i] = box[n]; box[n] = x; n++
      sc += DLT.front[x - 1]
    }
    if (n < 5 || (cold && sc > cut)) return null
    const f = Array.prototype.slice.call(box, 0, 5).sort((a, b) => a - b)
    return seen.has(f.join()) ? null : f
  }
  for (let i = 0; i < k; i++) {
    let f = null
    for (let t = 0; t < 4000 && !f; t++) f = draw(true, true)
    for (let t = 0; t < 4000 && !f; t++) f = draw(false, true)
    while (!f) f = draw(false, false)
    seen.add(f.join())
    for (let a = 0; a < 5; a++) { used[f[a]]++; for (let b = 0; b < 5; b++) cover[f[a] * 36 + f[b]] = 1 }
    out.push(f)
  }
  const backs = dltBacks(range(12, 1), k)
  return out.map((red, i) => ({ red, blue: backs[i % backs.length] }))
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


// 七星彩前区：每位在每 10 注内用 0–9 的一个随机排列（拉丁覆盖）。
// 精确枚举全部 1500 万种开奖后：k≤10 时「至少中一注」的概率是常数，且距并集上界 ≤0.03pp（见 minipro-bt 报告）。
// 后区仍轮流不重复；k≥15 时后区盖满，必中六等奖。
// k=11–14：离线模拟退火找到的均衡模板（每位每个数字出现 1 或 2 次，两两最多同一位相同），
// 比「10 注一块拉丁 + 余下注另起一块」覆盖更多：前区覆盖 171833/186065/200304/214508（原均值约 170966/184293/197587/210861）。
// 出码时每位数字随机重标号、六位随机换位，都是对称变换，精确 P 不变。
const QXC_TPL = {
  11: ['747945', '696621', '463482', '051854', '805161', '924297', '332033', '279700', '580518', '108329', '615376'],
  12: ['349986', '720113', '403090', '837874', '686468', '916257', '584359', '394228', '518426', '272535', '155601', '061742'],
  13: ['612034', '537585', '741240', '258409', '600952', '069057', '014996', '984372', '102197', '425863', '960136', '876711', '393628'],
  14: ['793128', '125344', '132960', '964291', '800037', '537779', '528413', '086682', '417943', '278369', '659506', '215710', '341855', '472474'],
}
function qxcFronts(k, allowed) {
  const A = allowed || range(10, 0) // 可用数字（条件出码杀号后可能不足 10 个）
  const m = A.length
  if (QXC_TPL[k] && m === 10) {
    const perm = shuffle(range(6, 0)) // 位的随机换位
    const rel = perm.map(() => shuffle(range(10, 0)))
    return shuffle(QXC_TPL[k].map(s => perm.map(p => rel[p][+s[p]])))
  }
  const fronts = Array.from({ length: k }, () => new Array(6))
  for (let p = 0; p < 6; p++) {
    for (let r0 = 0; r0 < k; r0 += m) {
      const perm = shuffle(A.slice())
      const n = Math.min(m, k - r0)
      for (let i = 0; i < n; i++) fronts[r0 + i][p] = perm[i]
    }
  }
  return fronts
}

// 条件出码时：在候选前区里贪心挑 k 注，让每位数字尽量少重复（逼近无条件时的拉丁覆盖）
function spreadQxc(cand, k, ls = true) {
  if (cand.length <= k) return cand.slice(0, k)
  const used = [new Uint8Array(10), new Uint8Array(10), new Uint8Array(10), new Uint8Array(10), new Uint8Array(10), new Uint8Array(10)]
  const out = []
  const rest = cand.slice()
  while (out.length < k && rest.length) {
    let bi = 0
    let bb = Infinity
    for (let i = 0; i < rest.length; i++) {
      const v = rest[i]
      let cost = 0
      for (let p = 0; p < 6; p++) cost += used[p][v[p]]
      if (cost < bb) { bb = cost; bi = i; if (!cost) break }
    }
    const v = rest.splice(bi, 1)[0]
    out.push(v)
    for (let p = 0; p < 6; p++) used[p][v[p]]++
  }
  // 局部搜索：试着把已选的一注换成候选里没选的一注，只要每位重复更少就换（贪心常常停在差一点的排法上）
  if (ls && out.length === k && rest.length) {
    const cnt = used.map(u => Int32Array.from(u))
    const cost = sel => { let c = 0; for (let p = 0; p < 6; p++) { const u = new Int32Array(10); sel.forEach(v => u[v[p]]++); for (let d = 0; d < 10; d++) c += u[d] * (u[d] - 1) / 2 } return c }
    let cur = cost(out)
    for (let it = 0; it < 3000 && cur > 0; it++) {
      const i = rand(k)
      const j = rand(rest.length)
      const a = out[i]
      const b = rest[j]
      let d = 0
      for (let p = 0; p < 6; p++) if (a[p] !== b[p]) d += cnt[p][b[p]] - (cnt[p][a[p]] - 1)
      if (d < 0) {
        for (let p = 0; p < 6; p++) { cnt[p][a[p]]--; cnt[p][b[p]]++ }
        out[i] = b; rest[j] = a; cur += d
      }
    }
  }
  return out
}

// 一批出 k 注，make(i) 出第 i 注；key 相同的注不重复，直到组合用完（total 种，用完后允许重复）
function batch(k, make, key, total) {
  const seen = new Set()
  const out = []
  while (out.length < k) {
    const t = make(out.length)
    const s = key(t)
    if (seen.has(s) && seen.size < total) continue
    seen.add(s)
    out.push(t)
  }
  return out
}

// levels：'前区中几个+后区中几个' → 奖级。球类按号码算，数字类按位置算
// anchor：从没联网时推算下期用的一期已知开奖
// theme：彩种副标题、签名、控件强调色和沉浸顶栏底色。插画见 images/banner-<id>.jpg。
// multi：复式选号范围 [最少, 最多] 和默认值 init。pickMulti(前区, 后区, 上期, 复式位数) 出一注复式
//   球类：front / back 是前区、后区选几个
//   数字类：positions 是「几位多选」，front 是「多选的位每位选几个」，back 是后区选几个；init = [每位几个, 后区, 位数]
//   （不要每位都多选：5 位各 3 个就是 3^5 = 243 注，实际买复式一般只在一两位上多选）
const GAMES = {
  ssq: {
    name: '双色球', kind: 'balls', front: 6, back: 1, pool: [33, 16], issueLen: 7, days: [0, 2, 4], at: [21, 15],
    anchor: { issue: ssq.model.issue, date: ssq.model.date },
    theme: { caption: '红蓝问卦', seal: '阴阳', accent: '#B32236', sky: '#C23046' },
    algo: '冷门出码',
    levels: { '6+1': 1, '6+0': 2, '5+1': 3, '5+0': 4, '4+1': 4, '4+0': 5, '3+1': 5, '2+1': 6, '1+1': 6, '0+1': 6 },
    levelNames: { 7: '福运奖' },
    parse: d => parseDraw('ssq', d, ball(d.redBalls), ball([d.blueBall])),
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
    theme: { caption: '招财进宝', seal: '招财', accent: '#994D0A', sky: '#A95214' },
    algo: '冷门出码',
    // 2026 年 2 月新规：7 个奖级、13 个中奖条件（据媒体报道整理，以官方公告为准）
    levels: { '5+2': 1, '5+1': 2, '5+0': 3, '4+2': 3, '4+1': 4, '4+0': 5, '3+2': 5, '3+1': 6, '2+2': 6, '3+0': 7, '2+1': 7, '1+2': 7, '0+2': 7 },
    // 19019–26013 期：9 个奖级
    oldLevels: { '5+2': 1, '5+1': 2, '5+0': 3, '4+2': 4, '4+1': 5, '3+2': 6, '4+0': 7, '3+1': 8, '2+2': 8, '3+0': 9, '1+2': 9, '2+1': 9, '0+2': 9 },
    parse: d => parseDraw('dlt', d, ball(d.frontBalls), ball(d.backBalls)),
    pick(k) { // 1–20 注：最优模板 + 随机换号（前区都在最冷 30%）；更多注：结构随机
      if (k <= 0) return []
      return (dltFromTemplate(k) || dltStructured(k)).map(t => ({ red: t.red.map(pad), blue: t.blue.map(pad) }))
    },
    // ponytail: 没查到体彩公布的复式上限，先按前区 20、后区 12；页面会显示注数和金额
    multi: { labels: ['前区', '后区'], front: [5, 20], back: [2, 12], init: [6, 3] },
    pickMulti: (F, B) => ({ red: balls(35, F), blue: balls(12, B) }),
  },
  qxc: {
    name: '七星彩', kind: 'digits', front: 6, back: 1, pool: [10, 15], issueLen: 5, days: [0, 2, 5], at: [21, 25],
    anchor: { issue: '26138', date: '2026-12-01' },
    theme: { caption: '北斗观星', seal: '观星', accent: '#4841B0', sky: '#4A51AC' },
    algo: '覆盖出码',
    levels: { '6+1': 1, '6+0': 2, '5+1': 3, '5+0': 4, '4+1': 4, '4+0': 5, '3+1': 5, '3+0': 6, '2+1': 6, '1+1': 6, '0+1': 6 },
    backMax: issue => oldQxc(issue) ? 9 : 14,
    parse: d => parseDraw('qxc', d, dig(d.numbers.slice(0, 6)), dig(d.numbers.slice(6))),
    pick(k) { // 前区拉丁覆盖（每位每 10 注内数字不重复）+ 后区轮流不重复；整注同批不重复
      const fronts = qxcFronts(k)
      const backs = shuffle(range(15, 0))
      // 前区是预先排好的，重复时不能靠重抽（会死循环）：k>15 时同一后区隔 15 注再用，极小概率前区也相同，这时随机换掉这一注的前区
      const seen = new Set()
      const out = []
      for (let i = 0; i < k; i++) {
        let red = fronts[i].map(String)
        const blue = String(backs[i % 15])
        for (let t = 0; t < 100 && seen.has(red.join('') + '+' + blue) && seen.size < 15e6; t++) red = digits(6)
        seen.add(red.join('') + '+' + blue)
        out.push({ red, blue: [blue] })
      }
      return out
    },
    multi: { labels: ['每位几个', '后区'], positions: [0, 6], front: [2, 10], back: [1, 15], init: [2, 1, 1] },
    pickMulti: (k, B, latest, p) => ({ red: digitTicket(6, k, p || 0), blue: shuffle(range(15, 0)).slice(0, B).sort((a, b) => a - b).map(String) }),
  },
  plw: {
    name: '排列5', kind: 'digits', front: 5, back: 0, pool: [10, 0], issueLen: 5, days: [0, 1, 2, 3, 4, 5, 6], at: [21, 25],
    anchor: { issue: '26323', date: '2026-12-03' },
    theme: { caption: '五行排盘', seal: '五行', accent: '#096D61', sky: '#0C796B' },
    algo: '随机出码', // 固定奖、只有全中才奖：任意不重复选号的 P(≥1)=k/1e5、期望都一样，结构优化无效
    levels: { '5+0': 1 },
    parse: d => parseDraw('plw', d, dig(d.numbers), []),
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
function pickWith(id, k, latest, c, reserve) {
  const g = GAMES[id]
  // 复用条件枚举中已抽到的合法备选，策略搜索不需要再扫一遍百万个组合。
  const keep = vs => { if (reserve) reserve.push(...vs.slice(0, 96).map(v => asFront(g, v))) }
  const backs = backOptions(id, c, latest)
  if (!backs.length || k <= 0) return []
  let qa // 七星彩条件出码：前区剩下的数字
  let fronts // 只枚举一遍；满足条件的前区组合数 n < k 时只会返回 n 个，所以 fronts.length = min(k, n)
  if (id === 'ssq') { // 多抽一些候选（冷门优先），再挑出两两最多共用 1 个红球的 k 注（挑不满就补冲突最少的）
    const m = ssqModel(latest)
    const sc = v => ssq.score(v, m)
    const cold = F.sample(g, c, Math.min(20 * k, 2000), sc, m.cut)
    // 冷门组合扎堆在少数号上，k 大时凑不出两两只共用 1 个号的；再加一批条件内均匀抽的候选（多枚举一遍）
    const more = k > 1 ? F.sample(g, c, Math.min(300 * k, 5000)) : []
    keep(cold)
    keep(more)
    const key = new Set(cold.map(v => v.join()))
    fronts = spreadSsq(cold.concat(more.filter(v => !key.has(v.join()))), k, v => sc(v) <= m.cut)
  }
  else if (id === 'dlt') fronts = F.sample(g, c, k, dltScore, DLT.cut) // 条件内优先冷门
  // 只有杀号：没杀前区数字时直接用拉丁覆盖 / 模板（k=11–14 也用模板）；
  // 杀了数字但剩下的仍 ≥ k（k≤10）时在剩下的数字上做拉丁覆盖。
  // 剩下的数字少于 k 时直接排反而比候选贪心差一点（k=10 杀 3 个：0.7165 对 0.7171），仍走候选
  else if (id === 'qxc' && !F.hasShape(c) && ((qa = range(10, 0).filter(x => c.killF.indexOf(x) < 0)).length === 10 || (k <= 10 && qa.length >= k))) {
    fronts = qxcFronts(k, qa)
    // 15 注起分块排列，不同块极少会给出同一前区；此时改用无放回抽样。
    if (k >= 15 && new Set(fronts.map(v => v.join(''))).size < k) fronts = F.sample(g, c, k)
  }
  else if (id === 'qxc') { // 多抽候选，再按位错开 + 局部搜索（逼近拉丁覆盖）
    // 杀了前区数字时：沿用原来的 30k 个候选、不做局部搜索（实测候选更多或局部搜索反而略差，约 0.01–0.03pp）
    const candidates = F.sample(g, c, c.killF.length ? Math.min(Math.max(30 * k, k), 3000) : 3000)
    keep(candidates)
    fronts = spreadQxc(candidates, k, !c.killF.length)
  }
  else fronts = F.sample(g, c, k)
  const N = fronts.length
  if (!N) return []
  const M = backs.length
  const width = Math.max(N, M)
  // 每轮遍历较大的一侧，较小的一侧循环并逐轮错开一格，直到用完所有配对。
  return range(Math.min(k, N * M), 0).map(i => {
    const col = i % width
    const shift = Math.floor(i / width)
    const front = N < M ? (col + shift) % N : col
    const back = N < M ? col : (col + shift) % M
    return { red: asFront(g, fronts[front]), blue: backs[back] }
  })
}

// 双色球条件出码：候选里冷门在前，贪心挑和已选每注最多共用 1 个号的；冷门组合扎堆在少数号上，k 大时先用完冷门会卡住，
// 所以试几种「先放几个冷门」的顺序，取无冲突注数最多（一样多取冷门多）的一种；不够 k 注再按冲突最少补齐。
// 胆码 ≥ 2 个时每注都含这几个胆，做不到两两只共用 1 个，就退化成冲突最少
function spreadSsq(cand, k, isCold) {
  const cold = cand.filter(isCold)
  const warm = cand.filter(v => !isCold(v))
  const cover = new Uint8Array(34 * 34)
  const clash = v => { let b = 0; for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) b += cover[v[i] * 34 + v[j]]; return b }
  const take = v => { for (let i = 0; i < v.length; i++) for (let j = 0; j < v.length; j++) cover[v[i] * 34 + v[j]] = 1 }
  const greedy = order => {
    cover.fill(0)
    const out = []
    for (const v of order) if (out.length < k && !clash(v)) { out.push(v); take(v) }
    return out
  }
  let best = null
  for (const L of [Infinity, 12, 8, 6, 4, 2, 0]) {
    const out = greedy(cold.slice(0, L).concat(warm, cold.slice(L)))
    const nc = out.filter(isCold).length
    if (!best || out.length > best.out.length || (out.length === best.out.length && nc > best.nc)) best = { out, nc }
    if (out.length === k && L <= k) break
  }
  for (let r = 0; r < 30 && best.out.length < k; r++) { // 还不够：打乱顺序多试几次（每次只是线性扫一遍候选）
    const out = greedy(shuffle(cold.slice(0, 1 + rand(k))).concat(shuffle(warm.slice())))
    const nc = out.filter(isCold).length
    if (out.length > best.out.length || (out.length === best.out.length && nc > best.nc)) best = { out, nc }
  }
  const out = best.out
  cover.fill(0)
  out.forEach(take)
  const used = new Set(out.map(v => v.join()))
  const rest = cold.concat(warm).filter(v => !used.has(v.join()))
  while (out.length < k && rest.length) {
    let bi = 0
    let bb = Infinity
    for (let i = 0; i < rest.length; i++) { const b = clash(rest[i]); if (b < bb) { bb = b; bi = i; if (!b) break } }
    const v = rest.splice(bi, 1)[0]
    out.push(v); take(v)
  }
  return out
}

// 复式 + 条件：只用胆码和杀号（形态条件对复式不成立）
function pickMultiWith(id, f, b, latest, p, c) {
  const g = GAMES[id]
  if (!F.check(g, c, 'multi', [f, b, p]).ok) return null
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
  const red = range(g.front, 0).map(i => shuffle(digitPool.slice()).slice(0, multi.indexOf(i) >= 0 ? f : 1))
  // 必含：整张复式里至少出现一次（和球类复式的胆码一样）。缺的就替换某个不是必含的数字
  for (const d of c.dan) {
    if (red.some(s => s.indexOf(d) >= 0)) continue
    const spots = []
    const times = x => red.reduce((n, s) => n + (s.indexOf(x) >= 0 ? 1 : 0), 0)
    // 优先替换不是必含的数字；都是必含时替换重复出现的必含
    red.forEach((s, i) => s.forEach((x, j) => { if (c.dan.indexOf(x) < 0) spots.push([i, j]) }))
    if (!spots.length) red.forEach((s, i) => s.forEach((x, j) => { if (times(x) > 1) spots.push([i, j]) }))
    if (!spots.length) return null
    const [i, j] = spots[rand(spots.length)]
    red[i][j] = d
  }
  return { red: red.map(s => s.sort((x, y) => x - y).join('')), blue: shuffle(backPool.slice()).slice(0, b).sort((x, y) => x - y).map(String) }
}

// ---- 当期规则：开奖解析、奖金弹窗、离线核奖共用。金额 0 表示不能由规则确定。----
const BASE = { ssq: [0, 0, 3000, 200, 10, 5], dlt: [0, 0, 5000, 300, 150, 15, 5], qxc: [0, 0, 3000, 500, 30, 5], plw: [100000] }
const DLT8 = { '5+2': 1, '5+1': 2, '5+0': 3, '4+2': 4, '4+1': 5, '4+0': 6, '3+2': 6, '3+1': 7, '2+2': 7, '3+0': 8, '2+1': 8, '1+2': 8, '0+2': 8 }
const DLT6 = { '5+2': 1, '5+1': 2, '5+0': 3, '4+2': 3, '4+1': 4, '3+2': 4, '4+0': 5, '3+1': 5, '2+2': 5, '3+0': 6, '2+1': 6, '1+2': 6, '0+2': 6 }
const oldQxc = issue => !!issue && +issue < 20100

function luckyStatus(d) {
  if (!d.issue || +d.issue < 2026014) return false
  if (typeof d.luckyPrizeActive === 'boolean') return d.luckyPrizeActive
  return (d.prizes || []).some(p => +p.level === 7 && +p.count > 0) ? true : null
}

function rules(id, d) {
  const g = GAMES[id]
  if (id === 'ssq' && luckyStatus(d)) return { levels: Object.assign({ '3+0': 7 }, g.levels), base: BASE.ssq.concat(5) }
  if (id === 'qxc' && oldQxc(d.issue)) return { consecutive: true, base: [0, 0, 0, 300, 20, 5] }
  if (id === 'dlt') {
    if (d.issue && +d.issue < 14052) return { levels: DLT8, base: [0, 0, 0, 0, 0, 0, 0, 0] }
    if (d.issue && +d.issue < 19019) return { levels: DLT6, base: [0, 0, 0, 200, 10, 5] }
    if (d.issue ? +d.issue < 26014 : d.old) return { levels: g.oldLevels, base: [0, 0, 10000, 3000, 300, 200, 100, 15, 5] }
    // 只能用开奖前的奖池；缺值时才根据公告的三等奖推断。
    const raised = d.poolBalanceBefore != null ? +d.poolBalanceBefore >= 8e8 : (d.prizes || []).some(p => +p.level === 3 && +p.money > 5000)
    if (raised) return { levels: g.levels, base: [0, 0, 6666, 380, 200, 18, 7] }
  }
  return { levels: g.levels, base: BASE[id] }
}

function parseDraw(id, d, red, blue) {
  const { base } = rules(id, d)
  const money = base.map((m, i) => {
    const p = (d.prizes || []).find(p => +p.level === i + 1)
    return p ? +p.money : m
  })
  const draw = { issue: String(d.issue || ''), red, blue, money }
  if (id === 'dlt' && d.issue && +d.issue < 26014) draw.old = true
  if (id === 'ssq') draw.luckyPrizeActive = luckyStatus(d)
  return draw
}

// 账本只存核奖所需的字段。旧版 draw 没有期号，早期大乐透/七星彩还可能套用了后来的固定奖。
function recordDraw(id, issue, d) {
  const { red, blue, money } = d
  const source = Object.assign({}, d, { issue })
  if ((id === 'dlt' && +issue < 19019 && money.length === 9) ||
      (id === 'qxc' && oldQxc(issue) && !d.issue) ||
      (id === 'ssq' && luckyStatus(source) && money.length < 7)) {
    return parseDraw(id, source, red, blue)
  }
  const draw = { issue, red, blue, money }
  if (id === 'ssq') draw.luckyPrizeActive = luckyStatus(source)
  return draw
}

const ZONES = { ssq: '红球+蓝球', dlt: '前区+后区', qxc: '前 6 位对位+后区', plw: '5 位按位' }
const commas = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

// 一期开奖的奖级表：每级的中奖条件、单注奖金、全国中奖注数。金额以当期官方公布为准；没公布的用规则金额，浮动奖标「浮动」
function prizeTable(id, d) {
  d = d || {}
  const { levels: table, base: fixed, consecutive } = rules(id, d)
  const conds = {}
  if (consecutive) fixed.forEach((_, i) => { conds[i + 1] = ['连续命中 ' + (7 - i) + ' 位'] })
  else Object.keys(table).forEach(k => { (conds[table[k]] = conds[table[k]] || []).push(k) })
  const pub = {}
  ;(d.prizes || []).forEach(p => { pub[p.level] = p })
  const levels = Object.keys(conds).map(Number).concat(Object.keys(pub).map(Number)).filter((x, i, a) => a.indexOf(x) === i).sort((a, b) => a - b)
  const floating = lv => id !== 'plw' && (lv <= 2 || (lv === 3 && table === DLT6))
  const rows = levels.map(lv => {
    const p = pub[lv]
    const base = (d.money && d.money[lv - 1]) || fixed[lv - 1]
    const cond = id === 'plw' ? '5 位全中' : conds[lv] ? conds[lv].join('、') : '按当期公告' // 福运奖等规则表里没有的级别
    let money
    if (p && p.money > 0) money = commas(p.money) + ' 元'
    else if (base) money = commas(base) + ' 元'
    else if (p && p.count === 0) money = '本期无人中'
    else money = floating(lv) ? '浮动' : '待确认'
    return { level: lv, name: levelName(id, lv), cond, money, count: p ? commas(p.count) : '—', floating: floating(lv) }
  })
  return { rows, zones: consecutive ? '7 位对位' : ZONES[id], published: !!(d.prizes && d.prizes.length) }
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

// 旧七星彩看最长连续命中。每位只区分中与不中，最多 128 种模式，避免展开全部复式。
function consecutivePrizes(t, d) {
  const positions = t.red.concat([back(t)])
  const drawn = d.red.concat(back(d))
  const hit = positions.map((s, i) => Number(s.indexOf(drawn[i]) >= 0))
  const out = {}
  for (let mask = 0; mask < 128; mask++) {
    let ways = 1, run = 0, longest = 0
    for (let i = 0; i < 7 && ways; i++) {
      const match = mask & (1 << i)
      ways *= match ? hit[i] : positions[i].length - hit[i]
      run = match ? run + 1 : 0
      longest = Math.max(longest, run)
    }
    const lv = 8 - longest
    if (ways && longest >= 2) out[lv] = (out[lv] || 0) + ways
  }
  return out
}

// 兑奖：一注复式里各奖级中了几注 { 奖级: 注数 }。不展开成单式，直接按组合数算：
//   球类：前区选 F 个、其中 hf 个开出，恰好中 i 个的子组合数 = C(hf, i)·C(F−hf, 前区个数−i)，后区同理再相乘
//   数字类：每位 (没中的选法 + 中的选法·x) 连乘，x 的幂次 = 中了几位；后区同理
function breakdown(id, t, d) {
  const g = GAMES[id]
  const { levels: table, consecutive } = rules(id, d)
  if (consecutive) return consecutivePrizes(t, d)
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

// 兑奖结果：已知奖金、是否待确认、文字（单式「六等奖 ¥5」，复式「五等奖×2、六等奖×6 ¥50」）
function prize(id, t, d) {
  const bd = breakdown(id, t, d)
  let cents = 0
  let big = false
  let unknown = false
  const parts = Object.keys(bd).sort((a, b) => a - b).map(lv => {
    const m = d.money[lv - 1] || 0
    cents += Math.round(m * 100) * bd[lv]
    big = big || !m
    if (!m && (id === 'plw' || +lv > 2)) unknown = true
    return levelName(id, lv) + (bd[lv] > 1 ? '×' + bd[lv] : '')
  })
  const money = cents / 100
  const note = unknown ? '奖金待确认' : '浮动奖'
  let text = parts.length ? parts.join('、') + (money ? ` ¥${money}` : '') + (big ? (money ? ' + ' : ' ') + note : '') : ''
  // 缺少福运奖状态，只影响确实能拆出 3+0 的票，不能把它当作未中奖。
  if (id === 'ssq' && luckyStatus(d) === null) {
    const hits = t.red.filter(n => d.red.includes(n)).length
    if (hits >= 3 && t.red.length - hits >= 3 && back(t).some(n => !back(d).includes(n))) {
      big = true
      text += (text ? ' + ' : '') + '福运奖待确认'
    }
  }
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

module.exports = { GAMES, IDS, NAMES, levelName, yuan, prizeTable, recordDraw, PRESETS, pickWith, pickMultiWith, mark, bets, isMulti, label, sizeInfo, breakdown, prize, level, selection, text, pad, range, shuffle }
