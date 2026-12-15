// 出码条件：胆码、杀号（前区 / 后区）、奇偶、大小、和值、跨度、连号。
// 做法：在「全部前区组合」里逐个枚举、按条件计数，再等概率抽取。
//   - 组合数是精确的：条件不可能满足时直接得到 0，并说明原因，不会死循环
//   - 抽取对每个满足条件的组合机会相同
// 条件只缩小选号范围，不改变每注的中奖概率。
// 号码一律是字符串（球 '07'，数字 '7'）；内部计算用数字。
// g 是 games.js 里的彩种配置（kind / front / back / pool），这里不反向 require games.js，避免循环依赖。

const pad = n => (n < 10 ? '0' : '') + n
const C = (n, k) => { if (k < 0 || k > n) return 0; let r = 1; for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1); return Math.round(r) }

// 前区号码范围、「大号」的起点（各家说法不一，这里写死并在页面上标明）
const frontValues = g => (g.kind === 'balls' ? Array.from({ length: g.pool[0] }, (_, i) => i + 1) : Array.from({ length: 10 }, (_, i) => i))
const backValues = g => (!g.back ? [] : g.kind === 'balls' ? Array.from({ length: g.pool[1] }, (_, i) => i + 1) : Array.from({ length: 15 }, (_, i) => i))
const bigFrom = g => (g.kind === 'digits' ? 5 : g.pool[0] === 33 ? 17 : 18) // 双色球 17–33、大乐透 18–35、数字 5–9 为大
const fmt = (g, n) => (g.kind === 'balls' ? pad(n) : String(n))

// 前区组合的理论和值、跨度范围（页面上提示用）
function bounds(g) {
  const v = frontValues(g)
  const f = g.front
  if (g.kind === 'balls') {
    const lo = v.slice(0, f).reduce((a, b) => a + b, 0)
    const hi = v.slice(-f).reduce((a, b) => a + b, 0)
    return { sum: [lo, hi], span: [f - 1, v.length - 1] }
  }
  return { sum: [0, 9 * f], span: [0, 9] }
}

// 输入框文字 → 号码列表。接受空格、逗号、顿号分隔；数字类前区可以连写（「47」= 4 和 7）
function parse(g, text, zone) {
  const tokens = String(text || '').trim().split(/[\s,，、;；]+/).filter(Boolean)
  const vals = zone === 'back' ? backValues(g) : frontValues(g)
  const ok = new Set(vals)
  const list = []
  const bad = []
  for (const tk of tokens) {
    const parts = g.kind === 'digits' && zone !== 'back' && /^\d{2,}$/.test(tk) ? tk.split('') : [tk]
    for (const p of parts) {
      if (!/^\d{1,2}$/.test(p) || !ok.has(+p)) { bad.push(p); continue }
      if (list.indexOf(+p) < 0) list.push(+p)
    }
  }
  return { list: list.sort((a, b) => a - b), bad }
}

const intOrNull = s => (/^\d+$/.test(String(s == null ? '' : s).trim()) ? +String(s).trim() : null)

// 页面上的原始输入 → 规范化条件 + 输入错误
function normalize(g, raw) {
  const r = raw || {}
  const dan = parse(g, r.dan, 'front')
  const killF = parse(g, r.killF, 'front')
  const killB = parse(g, r.killB, 'back')
  const errors = []
  if (dan.bad.length) errors.push(`胆码里「${dan.bad.join(' ')}」不是有效号码`)
  if (killF.bad.length) errors.push(`杀号里「${killF.bad.join(' ')}」不是有效号码`)
  if (killB.bad.length) errors.push(`后区杀号里「${killB.bad.join(' ')}」不是有效号码`)
  const cond = {
    dan: dan.list, killF: killF.list, killB: killB.list,
    odd: r.odd == null || r.odd === '' ? null : +r.odd,
    big: r.big == null || r.big === '' ? null : +r.big,
    sum: [intOrNull(r.sumMin), intOrNull(r.sumMax)],
    span: [intOrNull(r.spanMin), intOrNull(r.spanMax)],
    lian: g.kind === 'balls' && (r.lian === 'none' || r.lian === 'some') ? r.lian : null,
  }
  return { cond, errors }
}

const isActive = c => !!c && (c.dan.length || c.killF.length || c.killB.length || c.odd != null || c.big != null ||
  c.sum[0] != null || c.sum[1] != null || c.span[0] != null || c.span[1] != null || c.lian != null)
const hasShape = c => !!c && (c.dan.length || c.odd != null || c.big != null || c.sum[0] != null || c.sum[1] != null || c.span[0] != null || c.span[1] != null || c.lian != null)

// 一注前区是否满足条件（v：数字数组；球类已升序，数字类按位置）
function frontOK(g, v, c) {
  const big = bigFrom(g)
  let odd = 0; let bigs = 0; let sum = 0; let mn = Infinity; let mx = -Infinity
  for (const x of v) {
    if (c.killF.indexOf(x) >= 0) return false
    if (x % 2) odd++
    if (x >= big) bigs++
    sum += x
    if (x < mn) mn = x
    if (x > mx) mx = x
  }
  if (c.odd != null && odd !== c.odd) return false
  if (c.big != null && bigs !== c.big) return false
  if (c.sum[0] != null && sum < c.sum[0]) return false
  if (c.sum[1] != null && sum > c.sum[1]) return false
  if (c.span[0] != null && mx - mn < c.span[0]) return false
  if (c.span[1] != null && mx - mn > c.span[1]) return false
  for (const d of c.dan) if (v.indexOf(d) < 0) return false
  if (c.lian) {
    let has = false
    for (let i = 1; i < v.length; i++) if (v[i] - v[i - 1] === 1) has = true
    if ((c.lian === 'none') === has) return false
  }
  return true
}

// 按固定顺序枚举所有满足条件的前区组合，每个调用 visit(数组)（数组会被复用，要留就复制）
// 球类：从没被杀的号里按升序选；数字类：每位从没被杀的数字里选。用部分和剪枝：奇数、大号、和值超了就不往下走
function each(g, c, visit) {
  const big = bigFrom(g)
  const cand = frontValues(g).filter(x => c.killF.indexOf(x) < 0)
  const f = g.front
  const cur = new Array(f)
  const smax = c.sum[1] == null ? Infinity : c.sum[1]
  const omax = c.odd == null ? f : c.odd
  const bmax = c.big == null ? f : c.big
  const balls = g.kind === 'balls'
  const go = (pos, start, odd, bigs, sum) => {
    if (odd > omax || bigs > bmax || sum > smax) return
    if (pos === f) { if (frontOK(g, cur, c)) visit(cur); return }
    for (let i = balls ? start : 0; i < cand.length; i++) {
      if (balls && cand.length - i < f - pos) return // 剩下的号不够填满
      const x = cand[i]
      cur[pos] = x
      go(pos + 1, i + 1, odd + (x % 2), bigs + (x >= big ? 1 : 0), sum + x)
    }
  }
  go(0, 0, 0, 0, 0)
}

function count(g, c) {
  let n = 0
  each(g, c, () => { n++ })
  return n
}

// 前区全部组合数（算占比用）
const totalFront = g => (g.kind === 'balls' ? C(g.pool[0], g.front) : Math.pow(10, g.front))

// 等概率抽 k 个不同的前区组合（满足条件的不足 k 个就全给）。只枚举一遍：水塘抽样（Algorithm R），每个满足条件的组合入选概率相同
// score + cut（双色球 / 大乐透冷门）：优先在「分数 ≤ cut」的里面等概率抽；不够的用分数最低的补齐
function sample(g, c, k, score, cut) {
  if (k <= 0) return []
  const pool = [] // 水塘：分数 ≤ cut 的（没有 score 时是全部满足条件的）
  let seen = 0
  const low = [] // 分数最低的 k 个非冷门组合（冷门不够时补齐用），按分数升序
  each(g, c, v => {
    if (score) {
      const s = score(v)
      if (s > cut) {
        if (low.length < k || s < low[low.length - 1].s) {
          let i = low.length
          while (i > 0 && low[i - 1].s > s) i--
          low.splice(i, 0, { s, v: v.slice() })
          if (low.length > k) low.pop()
        }
        return
      }
    }
    seen++
    if (pool.length < k) pool.push(v.slice())
    else { const j = Math.floor(Math.random() * seen); if (j < k) pool[j] = v.slice() }
  })
  const picked = score ? pool.concat(low.slice(0, k - pool.length).map(x => x.v)) : pool
  return shuffle(picked)
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t }
  return a
}

// 复式只用胆码 + 杀号（复式包含各种奇偶、和值的组合，形态条件对复式不成立）：前区 = 胆码 + 从剩下的号里随机补足
function multiFront(g, c, size) {
  const rest = frontValues(g).filter(x => c.killF.indexOf(x) < 0 && c.dan.indexOf(x) < 0)
  return c.dan.concat(shuffle(rest).slice(0, size - c.dan.length)).sort((a, b) => a - b)
}

// 条件检查：能不能出、还剩多少、为什么不能出。mode: 'single' | 'multi'；sizes: 复式的 [前区个数(数字类为每位几个), 后区个数, 位数]
function check(g, c, mode, sizes) {
  const frontPool = frontValues(g).filter(x => c.killF.indexOf(x) < 0)
  const backPool = backValues(g).filter(x => c.killB.indexOf(x) < 0)
  const clash = c.dan.filter(d => c.killF.indexOf(d) >= 0)
  const out = { ok: true, msg: '', frontPool: frontPool.length, backPool: backPool.length, n: 0, total: 0 }
  const fail = msg => Object.assign(out, { ok: false, msg })
  if (clash.length) return fail(`胆码和杀号冲突：${clash.map(x => fmt(g, x)).join(' ')}`)
  if (g.back && backPool.length < g.back) return fail(`后区杀号后只剩 ${backPool.length} 个，不够选 ${g.back} 个`)
  if (mode === 'multi') {
    const [f, b, p] = sizes
    if (g.kind === 'balls') {
      if (c.dan.length > f) return fail(`胆码有 ${c.dan.length} 个，比复式选的 ${f} 个还多`)
      if (frontPool.length < f) return fail(`杀号后前区只剩 ${frontPool.length} 个，不够选 ${f} 个`)
    } else {
      const perPosition = p ? f : 1
      const slots = g.front + (p || 0) * (f - 1)
      if (frontPool.length < perPosition) return fail('杀号后只剩 ' + frontPool.length + ' 个数字，不够每位选 ' + perPosition + ' 个')
      if (c.dan.length > slots) return fail('必含数字有 ' + c.dan.length + ' 个，当前复式最多容纳 ' + slots + ' 个')
    }
    if (g.back && backPool.length < b) return fail(`后区杀号后只剩 ${backPool.length} 个，不够选 ${b} 个`)
    return Object.assign(out, { msg: `复式只用胆码和杀号，奇偶、大小、和值、跨度、连号只对单式有效` })
  }
  if (g.kind === 'balls' && c.dan.length > g.front) return fail(`胆码有 ${c.dan.length} 个，一注前区只有 ${g.front} 个`)
  if (g.kind === 'digits' && c.dan.length > g.front) return fail(`必含数字有 ${c.dan.length} 个，一注只有 ${g.front} 位`)
  if (c.sum[0] != null && c.sum[1] != null && c.sum[0] > c.sum[1]) return fail('和值的最小值比最大值还大')
  if (c.span[0] != null && c.span[1] != null && c.span[0] > c.span[1]) return fail('跨度的最小值比最大值还大')
  // 先给出最常见的「不可能」的具体原因，再精确计数
  const odds = frontPool.filter(x => x % 2).length
  const evens = frontPool.length - odds
  const bigs = frontPool.filter(x => x >= bigFrom(g)).length
  const smalls = frontPool.length - bigs
  if (g.kind === 'balls') {
    if (frontPool.length < g.front) return fail(`杀号后前区只剩 ${frontPool.length} 个，不够选 ${g.front} 个`)
    if (c.odd != null && (odds < c.odd || evens < g.front - c.odd)) return fail(`杀号后奇数剩 ${odds} 个、偶数剩 ${evens} 个，凑不出 ${c.odd}奇${g.front - c.odd}偶`)
    if (c.big != null && (bigs < c.big || smalls < g.front - c.big)) return fail(`杀号后大号剩 ${bigs} 个、小号剩 ${smalls} 个，凑不出 ${c.big}大${g.front - c.big}小`)
  } else {
    if (!frontPool.length) return fail('0–9 全被杀掉了')
    if (c.odd != null && ((c.odd && !odds) || (c.odd < g.front && !evens))) return fail(`杀号后${odds ? '没有偶数' : '没有奇数'}了，凑不出 ${c.odd}奇${g.front - c.odd}偶`)
    if (c.big != null && ((c.big && !bigs) || (c.big < g.front && !smalls))) return fail(`杀号后${bigs ? '没有小数（0–4）' : '没有大数（5–9）'}了，凑不出 ${c.big}大${g.front - c.big}小`)
  }
  const n = count(g, c)
  const backs = !g.back ? 1 : C(backPool.length, g.back)
  Object.assign(out, { n, total: n * backs })
  if (!n) return fail('没有满足这些条件的号码，放宽一点试试')
  const pct = n / totalFront(g) * 100
  out.msg = `满足条件的前区组合 ${n} 种，占全部的 ${pct >= 1 ? pct.toFixed(1) + '%' : pct >= 0.01 ? pct.toFixed(2) + '%' : '不到 0.01%'}`
  return out
}

module.exports = { parse, normalize, isActive, hasShape, frontOK, each, count, sample, multiFront, check, bounds, bigFrom, totalFront, frontValues, backValues }
