const G = require('./games.js')
const F = require('./filters.js')
const ssq = require('./ssq.js')
const crowd = require('./dlt_crowd.js')
const { covered, total, intersections } = require('./coverage.js')

function options(id) {
  if (id === 'plw') return []
  const list = [{ key: 'any', name: '整批覆盖', hint: '让至少一注中任意常规奖的开奖组合尽量多。' }]
  if (id !== 'qxc') list.push({ key: 'cold', name: '冷门优先', hint: '优先选模型估计人气低的组合。不会提高单注中奖率，有条件时整批覆盖可能下降。' })
  for (const n of [3, 4]) {
    const name = G.levelName(id, n)
    list.push({ key: String(n), name, hint: `只优化恰中${name}的覆盖。若已无重叠则保留原方案，其他奖级覆盖可能下降。` })
  }
  return list
}

// 与 tools/crowd.py 的特征顺序一致。截距不影响同期开奖内的排序。
function dltFront(v, prev) {
  const w = crowd.weights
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

function dltScore(t, prev) {
  const front = t.red.map(Number)
  const subset = []
  let sum = 0, n = 0
  // 同一复式的后区是线性特征，直接取均值；非线性前区最多只需算 C(20,5) 项。
  function visit(start) {
    if (subset.length === 5) { sum += dltFront(subset, prev); n++; return }
    for (let i = start; i <= front.length - (5 - subset.length); i++) {
      subset.push(front[i])
      visit(i + 1)
      subset.pop()
    }
  }
  visit(0)
  return sum / n + 2 * t.blue.reduce((s, x) => s + crowd.weights[34 + Number(x)], 0) / t.blue.length
}

function crowdScore(id, tickets, latest) {
  const prev = latest && latest.red.map(Number)
  const m = prev ? Object.assign({}, ssq.model, { prevRed: prev }) : ssq.model
  const score = t => id === 'ssq' ? ssq.score(t.red.map(Number), m) * 6 / t.red.length : dltScore(t, prev || crowd.previous)
  return tickets.reduce((s, t) => s + score(t), 0) / tickets.length
}

function coldest(id, first, latest, next, tries) {
  let best = first
  let min = crowdScore(id, first, latest)
  for (let i = 1; i < tries; i++) {
    const batch = next()
    const score = crowdScore(id, batch, latest)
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

function pick(id, k, latest, cond, key) {
  const g = G.GAMES[id]
  const reserve = []
  const base = cond ? G.pickWith(id, k, latest, cond, reserve) : g.pick(k, latest)
  if (!base.length || id === 'plw') return base
  const cold = key === 'cold' && g.kind === 'balls'
  const tier = +key || 0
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
    return cold ? coldest(id, base, latest, () => g.pick(k, latest), 6) : base
  }
  if (!cold && base.length < 2) return base
  if (id === 'dlt') {
    const sampled = F.sample(g, cond, 128)
    sampled.forEach(v => reserve.push(v.map(G.pad)))
  }
  const pool = Array.from(new Map(base.map(t => t.red).concat(reserve).map(v => [v.join(), v])).values())
  if (cold) {
    if (pool.length <= base.length) return base
    const scores = pool.map(red => ({ red, value: crowdScore(id, [{ red, blue: base[0].blue }], latest) }))
    scores.sort((a, b) => a.value - b.value)
    // 窄条件可能穷举了整个候选池，永远取最低的 k 个会让所有用户拿到同一组。
    const shortlist = scores.slice(0, base.length * 2).map(s => s.red)
    return coldest(id, base, latest, () => {
      G.shuffle(shortlist)
      return base.map((t, i) => ({ red: shortlist[i], blue: t.blue }))
    }, 6)
  }
  return improve(id, base, pool, tier)
}

function multi(id, f, b, p, latest, cond, key) {
  const g = G.GAMES[id]
  const make = () => cond ? G.pickMultiWith(id, f, b, latest, p, cond) : g.pickMulti(f, b, latest, p)
  const first = make()
  if (!first || key !== 'cold' || g.kind !== 'balls') return first
  return coldest(id, [first], latest, () => [make()], id === 'ssq' ? 3 : 6)[0]
}

function summary(id, tickets, key) {
  const tier = +key || 0
  const count = covered(id, tickets, tier)
  const space = total(id)
  const goal = tier ? '恰中' + G.levelName(id, tier) : '中任意常规奖'
  const pct = Number((count * 100 / space).toFixed(6))
  const maxed = tier && tickets.length > 1 && count === tickets.length * covered(id, [tickets[0]], tier)
  const note = maxed ? ' · 无重复覆盖' : id === 'ssq' && !tier ? ' · 不含福运奖' : ''
  return { key, count, space, text: `至少一注${goal}：${pct}%`, detail: `覆盖 ${count} / ${space} 种开奖${note}` }
}

module.exports = { options, pick, multi, summary, crowdScore }
