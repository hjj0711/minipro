// 这里数的是不同的开奖，不是中奖子注。仅用于下一期，按现行常规奖级（不含福运奖）。
const { GAMES, range, bets } = require('./games.js')

const total = id => ({ ssq: 17721088, dlt: 21425712, qxc: 15000000, plw: 100000 })[id]
const wins = (g, f, b, tier) => {
  const level = g.levels[f + '+' + b]
  return tier ? level === tier : !!level
}
function choose(n, k) {
  if (k < 0 || k > n) return 0
  let x = 1
  for (let i = 1; i <= k; i++) x = x * (n + 1 - i) / i
  return x
}

// 整张复式：给定一类开奖，能拆出的单式命中数恰为 [min, max]。每类开奖只计一次。
function ballRanges(pool, draw, selected) {
  return range(draw + 1, 0).map(h => ({
    min: Math.max(0, draw - selected + h), max: h,
    n: choose(selected, h) * choose(pool - selected, draw - h),
  }))
}

function digitRanges(pool, widths) {
  let states = [{ min: 0, max: 0, n: 1 }]
  widths.forEach(w => {
    const next = []
    for (const s of states) {
      if (w < pool) next.push({ min: s.min, max: s.max, n: s.n * (pool - w) })
      next.push({ min: s.min + (w === 1 ? 1 : 0), max: s.max + 1, n: s.n * w })
    }
    states = next
  })
  return states
}

function compound(g, t, tier) {
  const balls = g.kind === 'balls'
  const front = balls ? ballRanges(g.pool[0], g.front, t.red.length) : digitRanges(10, t.red.map(s => s.length))
  const back = balls ? ballRanges(g.pool[1], g.back, t.blue.length) : digitRanges(15, [t.blue.length])
  let n = 0
  for (const f of front) for (const b of back) {
    let hit = false
    for (let i = f.min; i <= f.max && !hit; i++) {
      for (let j = b.min; j <= b.max; j++) if (wins(g, i, j, tier)) { hit = true; break }
    }
    if (hit) n += f.n * b.n
  }
  return n
}

// 枚举只错少数号码的前区。球类用 35 位以内的整数编码（不能用 JS 的 32 位移位），数字类用十进制位。
function neighbours(g, red, misses, visit) {
  if (g.kind === 'digits') {
    const walk = (pos, left, value) => {
      if (pos === red.length) { visit(value); return }
      if (left < red.length - pos) walk(pos + 1, left, value * 10 + red[pos])
      if (left) for (let x = 0; x < 10; x++) if (x !== red[pos]) walk(pos + 1, left - 1, value * 10 + x)
    }
    walk(0, misses, 0)
    return
  }
  const bit = x => 2 ** (x - 1)
  const inside = red.map(bit)
  const key = inside.reduce((a, b) => a + b, 0)
  if (!misses) return visit(key)
  const outside = range(g.pool[0], 1).filter(x => !red.includes(x)).map(bit)
  for (let i = 0; i < inside.length; i++) {
    if (misses === 1) {
      for (const x of outside) visit(key - inside[i] + x)
    } else {
      for (let j = 0; j < i; j++) {
        const partial = key - inside[i] - inside[j]
        for (let a = 0; a < outside.length; a++) for (let b = 0; b < a; b++) visit(partial + outside[a] + outside[b])
      }
    }
  }
}

// 三、四等奖的邻域很小，直接按完整开奖号码做并集。最大 key < 2^42。
function tierCount(g, tickets, tier) {
  const patterns = Object.keys(g.levels).filter(k => g.levels[k] === tier).map(k => k.split('+').map(Number))
  const seen = new Set()
  for (const t of tickets) {
    const back = t.blue.map(Number)
    for (const [f, b] of patterns) {
      const backs = []
      if (g.back === 1) {
        for (const n of range(g.pool[1], g.kind === 'digits' ? 0 : 1)) if (Number(n === back[0]) === b) backs.push(n)
      } else {
        let idx = 0
        for (let x = 1; x <= 11; x++) for (let y = x + 1; y <= 12; y++) {
          if (Number(back.includes(x)) + Number(back.includes(y)) === b) backs.push(idx)
          idx++
        }
      }
      neighbours(g, t.red.map(Number), g.front - f, key => {
        for (let j = 0; j < backs.length; j++) seen.add(key * 128 + backs[j])
      })
    }
  }
  return seen.size
}

// 双色球、七星彩：后区命中或前区达到阈值即中奖。先算未覆盖后区，再去掉前区可中奖部分。
function oneBackCount(g, tickets) {
  const back = new Set(tickets.map(t => t.blue[0])).size
  const balls = g.kind === 'balls'
  const space = balls ? 1107568 : 1000000
  if (back === g.pool[1]) return space * back
  const seen = balls ? new Set() : new Uint8Array(space)
  let count = 0
  const visit = balls ? k => seen.add(k) : k => { if (!seen[k]) { seen[k] = 1; count++ } }
  for (const t of tickets) {
    const red = t.red.map(Number)
    for (let m = 0; m <= (balls ? 2 : 3); m++) neighbours(g, red, m, visit)
  }
  return space * back + (g.pool[1] - back) * (balls ? seen.size : count)
}

// 大乐透现行规则：前区中 3 个即覆盖所有后区；中 2 个需至少中 1 个后区；其余要全中后区。
// 同一组「中 2 个」对应的后区并集只算一次，不必把 324632 × 66 种开奖都展开。
function dltCount(tickets) {
  const fronts = tickets.map(t => {
    const row = new Uint8Array(36)
    t.red.forEach(x => { row[+x] = 1 })
    return row
  })
  const pairs = tickets.map(t => (1 << +t.blue[0]) | (1 << +t.blue[1]))
  const cache = new Uint8Array(1 << 13)
  let n = 0
  for (let a = 1; a <= 31; a++) for (let b = a + 1; b <= 32; b++)
    for (let c = b + 1; c <= 33; c++) for (let d = c + 1; d <= 34; d++) for (let e = d + 1; e <= 35; e++) {
      let mask = 0
      for (let i = 0; i < fronts.length; i++) {
        const f = fronts[i]
        const h = f[a] + f[b] + f[c] + f[d] + f[e]
        if (h >= 3) { mask = -1; break }
        if (h === 2) mask |= pairs[i]
      }
      if (mask === -1) { n += 66; continue }
      if (!cache[mask]) {
        for (let x = 1; x <= 11; x++) for (let y = x + 1; y <= 12; y++) {
          const pair = (1 << x) | (1 << y)
          if ((pair & mask) || pairs.includes(pair)) cache[mask]++
        }
      }
      n += cache[mask]
    }
  return n
}

// 一组单式，或一张复式。tier=0 表示任意常规奖，3/4 表示至少一注恰中该级。
function covered(id, tickets, tier = 0) {
  if (!tickets.length) return 0
  const g = GAMES[id]
  if (id === 'plw') return tickets.length === 1 ? bets(id, tickets[0]) : new Set(tickets.map(t => t.red.join(''))).size
  if (tickets.length === 1) return compound(g, tickets[0], tier)
  if (tier) return tierCount(g, tickets, tier)
  return id === 'dlt' ? dltCount(tickets) : oneBackCount(g, tickets)
}

// 两张票恰好分别命中 i、j 个的开奖数，取决于它们有几个相同号码 / 位置。
function joint(pool, width, shared, digits) {
  const grid = () => Array.from({ length: width + 1 }, () => Array(width + 1).fill(0))
  let m = grid()
  if (digits) {
    m[0][0] = 1
    for (let p = 0; p < width; p++) {
      const next = grid()
      for (let i = 0; i <= p; i++) for (let j = 0; j <= p; j++) {
        const n = m[i][j]
        next[i][j] += n * (pool - (p < shared ? 1 : 2))
        if (p < shared) next[i+1][j+1] += n
        else { next[i+1][j] += n; next[i][j+1] += n }
      }
      m = next
    }
  } else {
    // 从共有、仅 A、仅 B、都不在四个区间分别抽取。
    for (let i = 0; i <= width; i++) for (let j = 0; j <= width; j++) {
      for (let h = 0; h <= shared; h++) {
        m[i][j] += choose(shared, h) * choose(width - shared, i - h) * choose(width - shared, j - h)
          * choose(pool - 2 * width + shared, width - i - j + h)
      }
    }
  }
  return m
}

// 小表只用于搜索候选。两两交集没有计入三重及以上的重叠，最终必须用 covered 核对并集。
const tables = {}
function intersections(id, tier) {
  const key = id + tier
  if (tables[key]) return tables[key]
  const g = GAMES[id]
  const hits = Object.keys(g.levels).filter(k => !tier || g.levels[k] === tier).map(k => k.split('+').map(Number))
  const backs = range(g.back + 1, 0).map(b => joint(g.pool[1], g.back, b, false))
  tables[key] = range(g.front + 1, 0).map(f => {
    const front = joint(g.pool[0], g.front, f, g.kind === 'digits')
    return backs.map(back => {
      let n = 0
      for (const [i, j] of hits) for (const [u, v] of hits) n += front[i][u] * back[j][v]
      return n
    })
  })
  return tables[key]
}

module.exports = { covered, total, intersections }
