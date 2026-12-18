const G = require('./games.js')
const F = require('./filters.js')
const ssq = require('./ssq.js')
const crowd = require('./dlt_crowd.js')
const { covered, total, intersections } = require('./coverage.js')

const VERSION = '2'
const modelIssue = id => (id === 'ssq' ? ssq.model : crowd).issue

function options(id) {
  if (id === 'plw') return []
  const list = [{ key: 'any', name: '整批覆盖', hint: '分散同一期号码，减少一起落空。分批时请先记账，已记的单式、复式都参与去重。' }]
  if (id !== 'qxc') list.push({ key: 'cold', name: '冷门优先', hint: '优先选模型估计人气低的组合。不会提高单注中奖率，有条件时整批覆盖可能下降。' })
  for (const n of [3, 4]) {
    const name = G.levelName(id, n)
    list.push({ key: String(n), name, hint: `只优化恰中${name}的覆盖。若已无重叠则保留原方案，其他奖级覆盖可能下降。` })
  }
  list.push({ key: 'random', name: '随机', hint: '在可选号码中均匀抽取，排除已记录的重复注。不按冷热或覆盖排序。' })
  return list
}

// 与 tools/crowd.py 的特征顺序一致。截距不影响同期开奖内的排序。
function dltFront(v, prev, w) {
  let score = 0, adj = 0, gap = 0, tails = 0, sameTail = 0, odd = 0, sum = 0
  for (let i = 0; i < 5; i++) {
    const x = v[i]
    score += w[x - 1] + (prev.includes(x) ? w[47] : 0)
    const tail = 1 << (x % 10)
    if (tails & tail) sameTail++
    tails |= tail
    odd += x % 2
    sum += x
    if (i) {
      const d = x - v[i - 1]
      if (d === 1) adj++
      gap = Math.max(gap, d)
    }
  }
  return score + w[48] * adj + w[49] * gap + w[50] * (v[4] - v[0]) + w[51] * sameTail
    + w[52] * Math.abs(odd - 2.5) + w[53] * Math.abs(sum - 90)
}

function dltScore(t, prev, weights) {
  const front = t.red.map(Number)
  const subset = []
  let sum = 0, n = 0
  // 同一复式的后区是线性特征，直接取均值；非线性前区最多只需算 C(20,5) 项。
  function visit(start) {
    if (subset.length === 5) { sum += dltFront(subset, prev, weights); n++; return }
    for (let i = start; i <= front.length - (5 - subset.length); i++) {
      subset.push(front[i])
      visit(i + 1)
      subset.pop()
    }
  }
  visit(0)
  return sum / n + 2 * t.blue.reduce((s, x) => s + weights[34 + Number(x)], 0) / t.blue.length
}

function crowdScore(id, tickets, latest, model) {
  const prev = latest && latest.red.map(Number)
  if (id === 'ssq') {
    const m = model || ssq.model
    const weights = prev ? Object.assign({}, m, { prevRed: prev }) : m
    return tickets.reduce((s, t) => s + ssq.score(t.red.map(Number), weights) * 6 / t.red.length, 0) / tickets.length
  }
  const m = model || crowd
  return tickets.reduce((s, t) => s + dltScore(t, prev || m.previous, m.weights), 0) / tickets.length
}

function coldest(id, first, latest, next, tries, model) {
  let best = first
  let min = crowdScore(id, first, latest, model)
  for (let i = 1; i < tries; i++) {
    const batch = next()
    if (!batch || batch.length !== first.length) continue
    const score = crowdScore(id, batch, latest, model)
    if (score < min) { best = batch; min = score }
  }
  return best
}

// 固定每一注的后区，尝试用满足相同条件的前区替换。用两两交集筛选，再精确验收。
function improve(id, tickets, pool, tier) {
  const cost = intersections(id, tier)
  const g = G.GAMES[id]
  const batch = tickets.slice()
  let changed = false
  for (let i = 0; i < batch.length; i++) {
    const blue = batch[i].blue
    const shared = batch.map(t => blue.filter(x => t.blue.includes(x)).length)
    const loss = red => {
      let n = 0
      for (let j = 0; j < batch.length; j++) {
        if (i === j) continue
        const r = batch[j].red
        let h = 0
        for (let p = 0; p < red.length; p++) if (g.kind === 'balls' ? r.includes(red[p]) : r[p] === red[p]) h++
        if (h === g.front && shared[j] === g.back) return Infinity
        n += cost[h][shared[j]]
      }
      return n
    }
    let min = loss(batch[i].red)
    for (const red of pool) {
      if (!min) break
      const score = loss(red)
      if (score < min) {
        min = score
        batch[i] = { red, blue }
        changed = true
      }
    }
  }
  return changed && covered(id, batch, tier) > covered(id, tickets, tier) ? batch : tickets
}

// 两张票是否存在完全相同的子注。复式只需比较交集，不展开笛卡尔积。
function overlaps(id, a, b) {
  const g = G.GAMES[id]
  if (g.back && a.blue.filter(x => b.blue.includes(x)).length < g.back) return false
  if (g.kind === 'balls') return a.red.filter(x => b.red.includes(x)).length >= g.front
  return a.red.every((s, i) => s.split('').some(x => b.red[i].includes(x)))
}

function randomTicket(id) {
  const g = G.GAMES[id]
  return g.pickMulti(g.kind === 'balls' ? g.front : 1, g.back, null, 0)
}

function randomBatch(id, k, previous) {
  const out = []
  for (let i = 0; i < 8 * k && out.length < k; i++) {
    const t = randomTicket(id)
    if (!previous.some(x => overlaps(id, x, t)) && !out.some(x => overlaps(id, x, t))) out.push(t)
  }
  return out
}

// 后一批大乐透保留模板，用两两交集选与已有票冲突较少的重标号。
function dltBatch(k, previous, tier) {
  const cost = intersections('dlt', tier)
  let best, min = Infinity
  for (let i = 0; i < 10; i++) {
    const batch = G.GAMES.dlt.pick(k, null, previous)
    let loss = 0
    for (const t of batch) for (const x of previous) {
      const b = t.blue.filter(y => x.blue.includes(y)).length
      const f = t.red.filter(y => x.red.includes(y)).length
      loss += cost[f][b] + (b === 2 ? total('dlt') : 0)
    }
    if (loss < min) { min = loss; best = batch }
  }
  return best
}

function select(id, k, latest, cond, key, previous, model) {
  const g = G.GAMES[id]
  const reserve = []
  const cold = key === 'cold' && g.kind === 'balls'
  const tier = +key || 0
  if (key === 'random' && !cond) return randomBatch(id, k, previous)
  const make = () => id === 'dlt' && previous.length ? dltBatch(k, previous, tier) : g.pick(k, latest, previous)
  const base = cond ? G.pickWith(id, k, latest, cond, reserve, key === 'random', previous) : make()
  if (!base.length || id === 'plw' || key === 'random') return base
  if (!cond) {
    // 七星彩 15、16 注时分两块。用第一块的不同列偏移构造第二块，
    // 跨块两注至多同一位相同，无法同时覆盖同一个三、四等奖开奖。
    if (id === 'qxc' && tier && k >= 15 && k <= 16) {
      const shifted = base.map((t, i) => i < 10 ? t : {
        blue: t.blue, red: t.red.map((_, p) => base[(i + p) % 10].red[p]),
      })
      return covered(id, shifted, tier) > covered(id, base, tier) ? shifted : base
    }
    // 不拆散已有模板和拉丁覆盖。冷门只在相同结构的整批号码之间选。
    return cold ? coldest(id, base, latest, make, 6, model) : base
  }
  if (!cold && base.length < 2) return base
  if (id === 'dlt') {
    const sampled = F.sample(g, cond, 128)
    sampled.forEach(v => reserve.push(v.map(G.pad)))
  }
  const pool = Array.from(new Map(base.map(t => t.red).concat(reserve).map(v => [v.join(), v])).values())
  if (cold) {
    if (pool.length <= base.length) return base
    const scores = pool.map(red => ({ red, value: crowdScore(id, [{ red, blue: base[0].blue }], latest, model) }))
    scores.sort((a, b) => a.value - b.value)
    // 窄条件可能穷举了整个候选池，永远取最低的 k 个会让所有用户拿到同一组。
    const shortlist = scores.slice(0, base.length * 2).map(s => s.red)
    return coldest(id, base, latest, () => {
      G.shuffle(shortlist)
      return base.map((t, i) => ({ red: shortlist[i], blue: t.blue }))
    }, 6, model)
  }
  return improve(id, base, pool, tier)
}

// 旧票包括手工补录和复式。条件过窄时只返回实际找到的不重复注，不放宽条件。
function pick(id, k, latest, cond, key, context = {}) {
  const { previous = [], model } = context
  const batch = select(id, k, latest, cond, key, previous, model)
  if (!previous.length || !batch.length) return batch
  const out = batch.filter(t => !previous.some(x => overlaps(id, t, x)))
  if (out.length === k) return out
  const accept = t => {
    if (!previous.some(x => overlaps(id, x, t)) && !out.some(x => overlaps(id, x, t))) out.push(t)
  }
  if (!cond) {
    for (let i = 0; i < 64 && out.length < k; i++) accept(randomTicket(id))
    return out
  }
  const g = G.GAMES[id]
  const backs = G.backOptions(id, cond, previous)
  const fronts = F.sample(g, cond, Math.min(512, previous.length + k * 4))
  for (const f of fronts) {
    const red = f.map(g.kind === 'balls' ? G.pad : String)
    for (const blue of backs) {
      if (out.length === k) return out
      accept({ red, blue })
    }
  }
  return out
}

function multi(id, f, b, p, latest, cond, key, context = {}) {
  const { previous = [], model } = context
  const g = G.GAMES[id]
  const cold = key === 'cold' && g.kind === 'balls'
  const make = () => {
    for (let i = 0; i < 32; i++) {
      const t = cond ? G.pickMultiWith(id, f, b, latest, p, cond) : g.pickMulti(f, b, latest, p)
      if (!t) return null
      if (!previous.some(x => overlaps(id, t, x))) return t
    }
    return null
  }
  const first = make()
  if (!first) return null
  if (cold) return coldest(id, [first], latest, () => {
    const t = make()
    return t && [t]
  }, 6, model)[0]
  if (!previous.length || key === 'random' || !g.back) return first
  const shared = t => previous.reduce((n, x) => n + t.blue.filter(v => x.blue.includes(v)).length, 0)
  let best = first
  for (let i = 0; i < 8 && shared(best); i++) {
    const candidate = make()
    if (candidate && shared(candidate) < shared(best)) best = candidate
  }
  return best
}

function summary(id, tickets, key, previous = []) {
  const tier = +key || 0
  const count = covered(id, tickets, tier)
  const space = total(id)
  const goal = tier ? '恰中' + G.levelName(id, tier) : '中任意常规奖'
  const format = (ratio, certain) => {
    const pct = Number((ratio * 100).toFixed(6))
    return pct === 100 && !certain ? '>99.999999%' : pct + '%'
  }
  const pct = format(count / space, count === space)
  const maxed = tier && tickets.length > 1 && count === tickets.length * covered(id, [tickets[0]], tier)
  const note = maxed ? ' · 已无重叠，换号不再提升' : id === 'ssq' && !tier ? ' · 不含福运奖' : ''
  const n = tickets.reduce((sum, t) => sum + G.bets(id, t), 0)
  const g = G.GAMES[id]
  const one = { red: tickets[0].red.slice(0, g.front).map(x => g.kind === 'digits' ? x[0] : x), blue: tickets[0].blue.slice(0, g.back) }
  const single = covered(id, [one], tier) / space
  const random = 1 - Math.pow(1 - single, n)
  const compare = '同额随机单式 ' + format(random, single === 1) + (G.isMulti(id, tickets[0]) ? ' · 同规格随机复式 ' + pct : '')
  const all = previous.concat(tickets)
  let combined = ''
  if (previous.length && all.length <= 20 && all.every(t => !G.isMulti(id, t))) {
    const coverage = covered(id, all, tier)
    combined = '出号时含本期已记账共 ' + all.length + ' 注：' + format(coverage / space, coverage === space)
  }
  return { key, count, space, text: `本批至少一注${goal}：${pct}`, detail: `覆盖 ${count} / ${space} 种开奖${note}`, compare, combined }
}

module.exports = { VERSION, modelIssue, overlaps, randomTicket, options, pick, multi, summary, crowdScore }
