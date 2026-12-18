#!/usr/bin/env node
// node tools/backtest.js --until=2026-12-18 --repeat=300
// 用实际策略逐期回放。训练、对照和结果统计均不读取用户账本。
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const assert = require('node:assert/strict')
const G = require('../miniprogram/games')
const S = require('../miniprogram/strategy')
const C = require('../miniprogram/coverage')

const BASE = 'https://malou.site/api/lottery/'
const ROOT = path.resolve(__dirname, '..')
const TRAIN = 500
const WINDOWS = [30, 100]
const N = Math.max(...WINDOWS)
const EXTRA = { ssq: [6, 10], dlt: [5, 5], qxc: [2, 5, 1], plw: [10, 0, 1] }

function cases(id) {
  const multi = sizes => {
    const { label, bets } = G.sizeInfo(id, ...sizes)
    return { label, bets, sizes }
  }
  return [
    { label: '5', bets: 5 }, { label: '10', bets: 10 },
    { label: '2+3', bets: 5, split: 2 }, { label: '5+5', bets: 10, split: 5 },
    multi(G.GAMES[id].multi.init), multi(EXTRA[id]),
  ]
}

function seeded(label, run) {
  let state = createHash('sha256').update(label).digest().readUInt32LE()
  const original = Math.random
  Math.random = () => {
    let t = state = (state + 0x6D2B79F5) | 0
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  try { return run() } finally { Math.random = original }
}

function validate(id, rows) {
  const g = G.GAMES[id]
  let prev
  for (const d of rows) {
    const draw = g.parse(d)
    assert(new RegExp('^\\d{' + g.issueLen + '}$').test(draw.issue), id + ': 期号格式')
    assert(/^\d{4}-\d{2}-\d{2}$/.test(d.drawDate))
    if (prev) {
      assert(d.drawDate > prev.drawDate, '日期非递增')
      const year = +d.issue.slice(0, -3), lastYear = +prev.issue.slice(0, -3)
      assert(year === lastYear ? +d.issue === +prev.issue + 1 : year === lastYear + 1 && d.issue.endsWith('001'),
        id + ': 缺期或重复 ' + prev.issue + '/' + d.issue)
    }
    assert(draw.red.length === g.front && draw.blue.length === g.back)
    for (const [i, nums] of [draw.red, draw.blue].entries()) {
      const lo = Number(g.kind === 'balls')
      assert(nums.every(x => Number.isInteger(+x) && +x >= lo && +x < lo + g.pool[i]))
      if (lo) assert.equal(new Set(nums).size, nums.length)
    }
    assert(d.prizes && d.prizes.length, '缺少奖金：' + d.issue)
    if (g.kind === 'balls') assert(d.sales > 0, '缺少销量：' + d.issue)
    prev = d
  }
}

async function history(id, until) {
  const need = N + 1 + (G.GAMES[id].kind === 'balls' ? TRAIN : 0)
  const rows = []
  for (let page = 1; rows.length < need; page++) {
    const r = await fetch(BASE + id + '?limit=100&page=' + page, { signal: AbortSignal.timeout(25000) })
    if (!r.ok) throw Error(id + ' HTTP ' + r.status)
    const { data, pagination } = await r.json()
    rows.push(...data.filter(d => !until || d.drawDate <= until))
    if (!data.length || (page >= pagination.totalPages && rows.length < need)) throw Error('历史数据不足：' + id)
  }
  const series = rows.slice(0, need).reverse()
  validate(id, series)
  return series
}

function rolling(id, rows) {
  if (G.GAMES[id].kind !== 'balls') return []
  const input = JSON.stringify(rows)
  const args = [path.join(__dirname, 'crowd.py'), '--rolling', id]
  const models = JSON.parse(execFileSync('python3', args, { input, encoding: 'utf8' }))
  assert.equal(models.length, rows.length - TRAIN - 1)
  models.forEach((m, i) => assert.equal(m.issue, rows[TRAIN + i].issue))
  return models
}

function generate(id, spec, prev, key, model) {
  const { bets, sizes, split } = spec
  if (key === 'machine') return Array.from({ length: bets }, () => S.randomTicket(id))
  if (key === 'shape') return [G.GAMES[id].pickMulti(sizes[0], sizes[1], null, sizes[2])]
  const context = { model }
  if (sizes) return [S.multi(id, sizes[0], sizes[1], sizes[2], prev, null, key, context)]
  const first = S.pick(id, split || bets, prev, null, key, context)
  if (!split) return first
  context.previous = first
  return first.concat(S.pick(id, bets - split, prev, null, key, context))
}

function empty() {
  return { batches: 0, hits: 0, bets: 0, won: 0, money: 0, lower: 0, pending: 0,
    third: 0, fourth: 0, levels: Array(10).fill(0) }
}

function settle(id, draw, tickets, spec, sample) {
  let count = 0, won = 0, third = false, fourth = false
  for (const t of tickets) {
    count += G.bets(id, t)
    const prizes = G.breakdown(id, t, draw)
    for (const level in prizes) {
      const n = prizes[level]
      won += n
      if (+level === 3) third = true
      if (+level === 4) fourth = true
      sample.levels[level] += n
      const amount = draw.money[level - 1]
      if (amount > 0) {
        sample.money += amount * n
        if (+level > 2) sample.lower += amount * n
      }
      else sample.pending += n
    }
  }
  assert.equal(count, spec.bets, '预算不一致：' + spec.label)
  sample.bets += count
  sample.batches++
  sample.hits += Number(won > 0)
  sample.third += Number(third)
  sample.fourth += Number(fourth)
  sample.won += won
}

function sum(samples) {
  const a = empty()
  for (const s of samples) {
    for (const k of ['batches','hits','bets','won','money','lower','pending','third','fourth']) a[k] += s[k]
    s.levels.forEach((n, i) => { a.levels[i] += n })
  }
  return { ...a, drawWin: a.hits / a.batches, perTicket: a.won / a.bets, rate: a.money / (2 * a.bets) }
}

function replay(id, rows, repeat) {
  const models = rolling(id, rows)
  const g = G.GAMES[id]
  const draws = rows.slice(-N - 1).map(d => {
    const draw = g.parse(d)
    for (let l = 1; l <= draw.money.length; l++) {
      const p = d.prizes.find(p => +p.level === l)
      assert(p && p.money != null && +p.money >= 0 && +p.count >= 0, id + d.issue + ' 缺少奖级 ' + l)
    }
    if (id === 'ssq') assert.notEqual(draw.luckyPrizeActive, null)
    return draw
  })
  const results = []
  for (const spec of cases(id)) {
    const keys = ['any', 'machine']
    if (spec.sizes) keys.push('shape')
    if (g.kind === 'balls') keys.push('cold')
    if (!spec.sizes && id !== 'plw') keys.push('3', '4')
    const outcomes = {}
    for (const key of keys) {
      const samples = draws.slice(1).map((d, i) => {
        const sample = empty()
        // 相同金额共用机选对照；同一模板的奖级策略使用共同随机数，避免把抽样噪声当作优化。
        const tag = key === 'machine' ? 'machine:' + spec.bets : (key === 'shape' ? 'shape:' : 'app:') + spec.label
        seeded([id, d.issue, tag].join(':'), () => {
          for (let r = 0; r < repeat; r++) {
            const tickets = generate(id, spec, draws[i], key, models[i])
            settle(id, d, tickets, spec, sample)
          }
        })
        return sample
      })
      outcomes[key] = Object.fromEntries(WINDOWS.map(n => [n, sum(samples.slice(-n))]))
    }
    results.push({ ...spec, outcomes })
  }
  const single = seeded(id, () => S.randomTicket(id))
  const verify = seeded(id + ':verify', () => verifyMulti(id))
  const hash = createHash('sha256').update(JSON.stringify(rows)).digest('hex')
  return { from: draws[1].issue, recent: draws[N-29].issue, to: draws[N].issue, hash, verify, results,
    theory: { jackpot: C.total(id), win: C.covered(id, [single]) / C.total(id) } }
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
    const d = Object.assign(S.randomTicket(id), { money: [1, 1, 1, 1, 1, 1, 1] })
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

const pct = v => (100 * v).toFixed(3) + '%'
const names = { any: '默认', machine: '随机单式', shape: '随机同规格', cold: '冷门', 3: '三等奖', 4: '四等奖' }

function writeReport(out) {
  const dir = path.join(ROOT, 'docs')
  fs.mkdirSync(dir, { recursive: true })
  const md = [
    '# 四彩等额回测 v' + S.VERSION, '',
    '数据来自 [开奖 API](' + BASE + 'latest)。按期号升序核验，截止 ' + out.until + '（含）。',
    '每个场景每期独立模拟 ' + out.repeat + ' 批。分批时第二批只看同一期第一批已记账的号码。每注 2 元，不追加、不倍投。',
    '对照为同金额、逐注独立均匀的随机单式（可重复），不是实体终端的出票记录。复式另列随机同规格，默认规格排在前面。',
    '命中率 = 至少有一注中奖的批次占比，不是盈利概率。回报率 = 已知基本奖金 / 投入，含当期福运奖和上调固定奖，不含需核验实体票的派奖、税费。公告无金额的模拟中奖按待定列出，不将其当作确定的 0 元。',
    '使用当期规则、真实奖金；冷门模型每期只使用前 500 个观测及其前一期号码。其余策略不使用训练权重。CSV 的批命中率始终指任意奖，另列恰中三、四等奖的批数和概率。相同模板共用随机种子，避免把随机波动误认为策略差异。',
    '近 30 期是近 100 期的子集。等额场景复用同一组随机单式，不能将各行样本相加。同规格复式和默认策略的理论中奖概率相同。排列5 只有一等奖，每 10 注互异号码理论命中率为 0.01%。',
    '每期重复模拟不会增加独立的开奖期数。极少数大额奖金可能主导回报；这不是预测，不应用来决定投注金额。',
    '重跑：在项目根目录安装 Node.js 20+、Python 3 和 NumPy，运行 `node tools/backtest.js --until=' + out.until + ' --repeat=' + out.repeat + '`。固定种子按彩种、期号和场景计算；若上游修订，输入摘要会改变。', '',
    '完整数据：[各奖级、中奖注数、金额及待定注数](backtest.csv)。', '',
  ]
  const csv = ['彩种,开始期,截止期,期数,场景,每批金额,选号,批数,中奖批数,批命中率,总注数,中奖注数,单注命中率,总投入,已知基本奖金,待定注数,已知回报率,一等奖,二等奖,三等奖,四等奖,五等奖,六等奖,七等奖或福运奖,八等奖,九等奖,不含一二等奖的基本奖金,恰中三等奖批数,三等奖批命中率,恰中四等奖批数,四等奖批命中率']
  const stats = { version: S.VERSION, until: out.until, repeat: out.repeat, games: {} }
  for (const id of G.IDS) {
    const { from, recent, to, results, theory, verify, hash } = out.games[id]
    const name = G.GAMES[id].name
    md.push('## ' + name, '', '输入 SHA-256：`' + hash + '`。复式拆注独立核对 ' + verify.bets + ' 注。', '')
    for (const n of WINDOWS) {
      const start = n === 30 ? recent : from
      md.push('### ' + start + ' 至 ' + to + '（' + n + ' 期）', '',
        '| 场景 | 每批 | 默认命中 | 等额随机单式 | 随机同规格复式 | 冷门命中 | 默认回报 | 随机单式回报 |',
        '|---|---:|---:|---:|---:|---:|---:|---:|')
      for (const { label, bets, outcomes: o } of results) {
        const hit = key => o[key] ? pct(o[key][n].drawWin) : '-'
        const rate = key => pct(o[key][n].rate) + (o[key][n].pending ? ' + 待定' : '')
        md.push('| ' + [label, bets * 2 + ' 元', hit('any'), hit('machine'), hit('shape'), hit('cold'), rate('any'), rate('machine')].join(' | ') + ' |')
        for (const key of ['any', 'machine', 'shape', 'cold', '3', '4'].filter(k => o[k])) {
          const r = o[key][n]
          csv.push([name,start,to,n,label,2*bets,names[key],r.batches,r.hits,pct(r.drawWin),r.bets,r.won,pct(r.perTicket),r.bets*2,r.money,r.pending,pct(r.rate),...r.levels.slice(1),
            r.lower,r.third,pct(r.third/r.batches),r.fourth,pct(r.fourth/r.batches)].join(','))
        }
      }
      md.push('', '奖金波动核对（元，模拟总额，不是个人记录）：', '',
        '| 场景 | 各组投入 | 默认一/二等注数 | 随机一/二等注数 | 默认剔除一二等 | 随机剔除一二等 |',
        '|---|---:|---:|---:|---:|---:|')
      for (const { label, outcomes } of results) {
        const a = outcomes.any[n], b = outcomes.machine[n]
        const top = r => r.levels.slice(1, 3).join(' / ')
        md.push('| ' + [label, a.bets * 2, top(a), top(b), a.lower, b.lower].join(' | ') + ' |')
      }
      md.push('')
    }
    // 小程序只打包展示所需的计数，完整明细留在报告中。
    const cases = results.map(({ label, bets, outcomes }) => {
      const hits = {}
      for (const key in outcomes) hits[key] = outcomes[key][N].hits
      return { label, bets, hits }
    })
    stats.games[id] = { from, to, draws: N, theory, verify, cases }
  }
  fs.writeFileSync(path.join(dir, 'backtest.md'), md.join('\n'))
  fs.writeFileSync(path.join(dir, 'backtest.csv'), '\uFEFF' + csv.join('\n') + '\n')
  fs.writeFileSync(path.join(ROOT, 'miniprogram/stats.js'), '// 由 tools/backtest.js 生成，勿手改\nmodule.exports = ' + JSON.stringify(stats) + '\n')
}

async function main() {
  const opt = Object.fromEntries(process.argv.slice(2).map(arg => arg.replace(/^--/, '').split('=')))
  const until = opt.until || new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10)
  const repeat = +(opt.repeat || 300)
  assert(Number.isInteger(repeat) && repeat > 0 && /^\d{4}-\d\d-\d\d$/.test(until))
  const out = { until, repeat, games: {} }
  for (const id of G.IDS) {
    const rows = await history(id, until)
    console.log(id, '已校验', rows.length, '期，最后一期', rows.at(-1).issue)
    out.games[id] = replay(id, rows, repeat)
    console.log(id, '已完成', out.games[id].results.map(r => pct(r.outcomes.any[N].drawWin)))
  }
  writeReport(out)
}

if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
module.exports = { cases, generate, validate, rolling, history, replay }
