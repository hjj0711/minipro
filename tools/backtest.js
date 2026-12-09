#!/usr/bin/env node
// 各彩种「算法与实测」页的数据：用小程序里实际运行的出码代码（miniprogram/games.js）在历史开奖上回测，
// 和「纯随机机选」、数学理论值对比，结果写进 miniprogram/stats.js。
// 用法：node tools/backtest.js        需要联网（从 GitHub 拉带奖金的历史开奖数据），约 1 分钟
const fs = require('fs')
const path = require('path')
const G = require('../miniprogram/games.js')
const ssq = require('../miniprogram/ssq.js')

const RAW = 'https://raw.githubusercontent.com/terry2010/china-lottery-caipiao-data/HEAD/data/'
const PER = 10 // 每期出几注
const REPEAT = 20 // 每种方法重复几次取平均
const SHAPE = { // GitHub 数据 → 后端接口格式（parse 吃这个）
  ssq: d => ({ issue: d.issue, drawDate: d.date, redBalls: d.front, blueBall: d.back[0], prizes: d.prizes }),
  dlt: d => ({ issue: d.issue, drawDate: d.date, frontBalls: d.front, backBalls: d.back, prizes: d.prizes }),
  qxc: d => ({ issue: d.issue, drawDate: d.date, numbers: d.numbers, prizes: d.prizes }),
  plw: d => ({ issue: d.issue, drawDate: d.date, numbers: d.numbers, prizes: d.prizes }),
}
const FROM = { qxc: '20100' } // 七星彩 20100 期起才是现行规则（末位 0–14）
const FIXED = { ssq: lv => lv >= 3, dlt: lv => lv >= 3, qxc: lv => lv >= 3, plw: () => true } // 固定奖（一二等是浮动奖）

const C = (n, k) => { if (k < 0 || k > n) return 0; let r = 1; for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1); return r }
const rand = n => Math.floor(Math.random() * n)
const sample = (n, k) => { const a = G.range(n, 1); for (let i = 0; i < k; i++) { const j = i + rand(n - i); [a[i], a[j]] = [a[j], a[i]] } return a.slice(0, k).sort((x, y) => x - y).map(G.pad) }

function randomTicket(id) { // 纯随机机选：每注独立，不管同批重不重复
  const g = G.GAMES[id]
  if (g.kind === 'balls') return { red: sample(g.pool[0], g.front), blue: sample(g.pool[1], g.back) }
  return { red: G.range(g.front, 0).map(() => String(rand(10))), blue: g.back ? [String(rand(15))] : [] }
}

// 数学：单注各奖级概率（当前规则）
function theory(id) {
  const g = G.GAMES[id]
  const P = {}
  for (let i = 0; i <= g.front; i++) for (let j = 0; j <= g.back; j++) {
    const pf = g.kind === 'balls' ? C(g.front, i) * C(g.pool[0] - g.front, g.front - i) / C(g.pool[0], g.front) : C(g.front, i) * Math.pow(0.1, i) * Math.pow(0.9, g.front - i)
    const pb = !g.back ? 1 : g.kind === 'balls' ? C(g.back, j) * C(g.pool[1] - g.back, g.back - j) / C(g.pool[1], g.back) : (j ? 1 / 15 : 14 / 15)
    const lv = g.levels[i + '+' + j]
    if (lv) P[lv] = (P[lv] || 0) + pf * pb
  }
  const base = { ssq: [0, 0, 3000, 200, 10, 5], dlt: [0, 0, 5000, 300, 150, 15, 5], qxc: [0, 0, 3000, 500, 30, 5], plw: [100000] }[id]
  const win = Object.values(P).reduce((a, b) => a + b, 0)
  const fixedReturn = Object.keys(P).reduce((a, lv) => a + (FIXED[id](+lv) ? P[lv] * base[lv - 1] : 0), 0) / 2
  return { jackpot: Math.round(1 / P[1]), win, winOneIn: +(1 / win).toFixed(1), drawWin: 1 - Math.pow(1 - win, PER), avgHits: g.kind === 'balls' ? g.front * g.front / g.pool[0] : g.front / 10, fixedReturn }
}

function run(id, draws, pickFor) { // 逐期出码兑奖：只用该期之前的数据出码
  let tickets = 0; let hitDraws = 0; let hits = 0; let fixed = 0; let big = 0; let wins = 0
  draws.forEach((d, i) => {
    const ts = pickFor(i)
    let any = false
    for (const t of ts) {
      const m = G.mark(id, t, d)
      hits += m.red.filter(x => !x.miss).length
      const lv = G.level(id, t, d)
      if (lv) { any = true; wins++; if (FIXED[id](lv)) fixed += d.money[lv - 1]; else big++ }
    }
    tickets += ts.length
    if (any) hitDraws++
  })
  return { tickets, drawWin: hitDraws / draws.length, avgHits: hits / tickets, fixedReturn: fixed / (tickets * 2), big, wins }
}

function avg(runs) {
  const keys = ['drawWin', 'avgHits', 'fixedReturn']
  const out = {}
  keys.forEach(k => { out[k] = runs.reduce((a, r) => a + r[k], 0) / runs.length })
  out.big = runs.reduce((a, r) => a + r.big, 0) // 一二等（浮动奖）一共中了几次：全靠运气
  out.wins = runs.reduce((a, r) => a + r.wins, 0) // 中奖注数合计
  out.tickets = runs.reduce((a, r) => a + r.tickets, 0)
  return out
}

function combos(a, k, s0 = 0, cur = [], out = []) {
  if (cur.length === k) { out.push(cur.slice()); return out }
  for (let i = s0; i < a.length; i++) { cur.push(a[i]); combos(a, k, i + 1, cur, out); cur.pop() }
  return out
}

function verifyMulti(id) { // 复式兑奖公式 vs 展开成单式逐注兑奖
  const g = G.GAMES[id]
  let tickets = 0; let bets = 0
  for (let n = 0; n < 300; n++) {
    const t = g.kind === 'balls' ? g.pickMulti(g.front + 1 + (n % 4), g.back + (n % 3), null) : g.pickMulti(2 + (n % 2), g.back ? 1 + (n % 3) : 0, null, 1 + (n % g.front))
    const d = Object.assign(randomTicket(id), { money: [1, 1, 1, 1, 1, 1, 1] })
    if (n % 2) t.red = g.kind === 'balls' ? Array.from(new Set(t.red.concat(d.red.slice(0, 3)))).sort() : t.red.map((x, i) => (x.indexOf(d.red[i]) >= 0 ? x : d.red[i] + x.slice(1)).split('').sort().join(''))
    let singles
    if (g.kind === 'balls') singles = combos(t.red, g.front).flatMap(r => combos(t.blue, g.back).map(b => ({ red: r, blue: b })))
    else {
      singles = [[]]
      for (const s of t.red) singles = singles.flatMap(f => s.split('').map(c => f.concat(c)))
      singles = g.back ? singles.flatMap(f => t.blue.map(x => ({ red: f, blue: [x] }))) : singles.map(f => ({ red: f, blue: [] }))
    }
    const brute = {}
    for (const x of singles) { const lv = G.level(id, x, d); if (lv) brute[lv] = (brute[lv] || 0) + 1 }
    if (JSON.stringify(brute) !== JSON.stringify(G.breakdown(id, t, d))) throw new Error(id + ' 复式兑奖对拍不一致 ' + JSON.stringify(t))
    tickets++; bets += singles.length
  }
  return { tickets, bets }
}

function coldMulti() { // 双色球冷门复式：子组合落在最冷 5% 的比例
  const m = ssq.model
  return [7, 8, 10, 12, 16, 20].map(R => {
    let a = 0; let b = 0
    const n = R >= 16 ? 15 : 40
    for (let i = 0; i < n; i++) {
      const share = red => { const ss = combos(red, 6); return ss.filter(x => ssq.score(x, m) <= m.cut).length / ss.length }
      a += share(ssq.pickMulti(R, 1, m).red); b += share(ssq.sample(R))
    }
    return { reds: R, bets: C(R, 6), cold: a / n, random: b / n }
  })
}

async function main() {
  const out = { generated: new Date().toISOString().slice(0, 10), perDraw: PER, repeat: REPEAT, games: {} }
  for (const id of G.IDS) {
    const rows = (await (await fetch(RAW + id + '.json')).json()).data.sort((a, b) => (a.issue < b.issue ? -1 : 1))
      .filter(d => !FROM[id] || d.issue >= FROM[id])
    const all = rows.map(d => Object.assign({ issue: d.issue }, G.GAMES[id].parse(SHAPE[id](d))))
    const start = Math.max(1, all.length - 1000)
    const draws = all.slice(start)
    const prev = draws.map((_, i) => all[start + i - 1]) // 每期出码时能用的「上一期」
    const models = id === 'ssq' ? prev.map(p => ssq.withPrev(p.red.map(Number))) : null // 冷门线按上一期重算，提前算好重复用
    const algoPick = i => (id === 'ssq' ? ssq.pick(PER, models[i]).map(t => ({ red: t.red.map(G.pad), blue: [G.pad(t.blue)] })) : G.GAMES[id].pick(PER, prev[i]))
    const algo = avg(G.range(REPEAT, 0).map(() => run(id, draws, algoPick)))
    const random = avg(G.range(REPEAT, 0).map(() => run(id, draws, () => G.range(PER, 0).map(() => randomTicket(id)))))
    out.games[id] = { from: draws[0].issue, to: draws[draws.length - 1].issue, draws: draws.length, algo, random, theory: theory(id), verify: verifyMulti(id) }
    console.log(`${G.GAMES[id].name} ${draws[0].issue}~${draws[draws.length - 1].issue} ${draws.length} 期：每期至少中一注 算法 ${(algo.drawWin * 100).toFixed(1)}% / 随机 ${(random.drawWin * 100).toFixed(1)}% / 理论 ${(out.games[id].theory.drawWin * 100).toFixed(1)}%；固定奖回报 ${(algo.fixedReturn * 100).toFixed(1)}% / ${(random.fixedReturn * 100).toFixed(1)}% / ${(out.games[id].theory.fixedReturn * 100).toFixed(1)}%`)
  }
  out.games.ssq.coldMulti = coldMulti()
  // 冷门分奖效果来自更早的研究（tools/ssq.py：2010–2019 选参数，2020–2026 留出验证，逐期滚动训练），这里只引用结论
  out.games.ssq.study = { returnCold: 0.611, returnRandom: 0.528, secondPrizeRatio: 1.54, basis: '7/7 段验证' }
  const DLT = require('../miniprogram/dlt_model.js') // tools/dlt.py 的滚动验证：开奖号落在冷门 20% 时二等奖奖金 / 其余
  out.games.dlt.study = { secondPrizeRatio: DLT.study.secondPrizeRatio, basis: DLT.study.draws + ' 期滚动验证' }
  const file = path.join(__dirname, '..', 'miniprogram', 'stats.js')
  fs.writeFileSync(file, '// 由 tools/backtest.js 生成，勿手改\nmodule.exports = ' + JSON.stringify(out) + '\n')
  console.log('→', path.normalize(file))
}

main().catch(e => { console.error(e); process.exit(1) })
