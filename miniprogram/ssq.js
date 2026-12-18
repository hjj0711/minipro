// 红球错开；m=null 不使用人气模型。蓝球无放回随机，优先本期尚未覆盖的号码。
// weights / repeat / cut / blues 由 tools/ssq.py model 训练好写进 model.js。
const M = require('./model.js')

function sample(k) { // partial Fisher–Yates: every k-of-33 set equally likely
  const a = Array.from({ length: 33 }, (_, i) => i + 1)
  for (let i = 0; i < k; i++) {
    const j = i + Math.floor(Math.random() * (33 - i))
    const t = a[i]; a[i] = a[j]; a[j] = t
  }
  return a.slice(0, k).sort((x, y) => x - y)
}
const sample6 = () => sample(6)

function score(red, m) {
  return red.reduce((s, n) => s + m.weights[n - 1] + (m.prevRed.indexOf(n) >= 0 ? m.repeat : 0), 0)
}

// 每个号码的分（权重 + 与上期重号项），预先算好，抽样时直接查表；按模型对象缓存
const tables = new WeakMap()
function table(m) {
  let t = tables.get(m)
  if (!t) {
    t = new Float64Array(34)
    for (let n = 1; n <= 33; n++) t[n] = m.weights[n - 1] + (m.prevRed.indexOf(n) >= 0 ? m.repeat : 0)
    tables.set(m, t)
  }
  return t
}

// 同一批：蓝球不重复；红球组合两两最多共用 1 个号（「两两交集 ≤1」）。
// 精确枚举证明（tools/exact/）：蓝球不同 + 红球两两交集 ≤1 时，k 注（k ≤ 16）「至少中一注」的概率达到理论最大值
//   P*(k) = 1 − (16−k)/16 · (1 − k·5428/1107568)，再好的选法也不可能更高；k ≥ 16 蓝球全覆盖必中末等奖。
// 这不改变单注中奖概率，也不改变期望（期望对任何选法都一样），只是让同一批的注不扎堆、少「一起不中」。
// 红球优先在最冷门 5% 里抽，冷门池凑不出满足条件的组合时依次放宽到 10%、20%、40%、全部组合；
// 满足条件的候选里挑和本批已出号码重叠最少的（号码错开，避免末位总是 32/33）。每级抽样次数有上限，绝不死循环。
const SHARES = [0.05, 0.1, 0.2, 0.4] // 冷门线逐级放宽
const CAND = 12 // 每注攒几个合格候选再挑最错开的
const BUDGET = 1500 // 每一级、每注最多抽几次
const cutsCache = new WeakMap()
function cuts(m) { // 各级冷门线：model 自带 5% 线；10%、20% 线抽样估出（每个模型只算一次）
  let c = cutsCache.get(m)
  if (!c) {
    const vals = sortedScores(m.prevRed, m, 60000)
    c = SHARES.map((s, i) => (i === 0 ? m.cut : Math.max(m.cut, vals[Math.floor(vals.length * s)]))).concat([Infinity])
    cutsCache.set(m, c)
  }
  return c
}
function blueOrder(previous) {
  const a = Array.from({ length: 16 }, (_, i) => i + 1)
  for (let i = 15; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const v = a[i]; a[i] = a[j]; a[j] = v
  }
  const used = new Uint32Array(17)
  for (const t of previous) for (const x of t.blue) used[+x]++
  return a.sort((x, y) => used[x] - used[y])
}
function pick(k, m = M, previous = []) {
  const t = m ? table(m) : new Float64Array(34)
  const cut = m ? cuts(m) : [Infinity]
  const blues = blueOrder(previous)
  const box = new Int8Array(33)
  const out = []
  const used = new Int16Array(34) // 本批每个号码已出现的次数
  const seen = new Set()
  const cover = new Uint8Array(34 * 34) // cover[x*34+y] = 1：号码对 (x, y) 已在本批某注里
  const occupy = red => {
    for (const x of red) {
      used[x]++
      for (const y of red) cover[x * 34 + y] = 1
    }
  }
  for (const old of previous) occupy(old.red.map(Number))
  let lv = 0 // 当前冷门级别（只放宽不收紧）
  let stuck = false
  // 随机构造一注：洗牌顺序逐个试号，和已选号组成「已被占用的号码对」就跳过 → 新注和本批每注最多共用 1 个号。
  // 本批为空时就是均匀随机 6 个号。凑不满 6 个或分数 > c 返回 null
  const draw = c => {
    for (let i = 0; i < 33; i++) box[i] = i + 1
    let n = 0
    let sc = 0
    for (let i = 0; i < 33 && n < 6; i++) {
      const j = i + Math.floor(Math.random() * (33 - i))
      const x = box[j]; box[j] = box[i]; box[i] = x
      let ok = true
      for (let q = 0; q < n; q++) if (cover[box[q] * 34 + x]) { ok = false; break }
      if (!ok) continue
      box[i] = box[n]; box[n] = x; n++
      sc += t[x]
    }
    return n === 6 && sc <= c ? Array.prototype.slice.call(box, 0, 6).sort((a, b) => a - b) : null
  }
  const clash = red => { // 和本批几对号码冲突（兜底用）
    let bad = 0
    for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) bad += cover[red[i] * 34 + red[j]]
    return bad
  }
  while (out.length < k) {
    let best = null
    let bestKey = Infinity
    while (!best && !stuck && lv < cut.length) {
      for (let tries = 0, n = 0; tries < (m || !previous.length ? BUDGET : 100) && n < (m ? CAND : 3); tries++) {
        const red = draw(cut[lv])
        if (!red || seen.has(red.join()) || clash(red)) continue
        n++
        let key = 0
        for (let i = 0; i < 6; i++) key += used[red[i]]
        if (key < bestKey) { best = red; bestKey = key }
      }
      if (!best) lv++
    }
    if (!best) { // 已选号码过多时，退化为最小冲突；整注重复由策略层再排除。
      stuck = true
      let bad = Infinity
      for (let tries = 0; tries < 500 || !best; tries++) {
        const red = draw(Infinity) || sample(6) // 凑不出无冲突的就纯随机，按冲突数挑
        if (seen.has(red.join())) continue
        const b = clash(red)
        if (b < bad) { best = red; bad = b; if (!b) break }
      }
    }
    seen.add(best.join())
    occupy(best)
    out.push({ red: best, blue: blues[out.length % 16] })
  }
  return out
}

// 复式：R 个红球 × B 个蓝球，买下全部 C(R,6)×B 注。
// 打分逐号相加，所以全部 C(R,6) 个子组合的平均分 = 6/R × 这 R 个号的分之和；
// 要求这个平均分也落在单式的冷门线以下，蓝球无放回抽取。
// ponytail: 用平均分近似「平均分奖人数」（人数 ∝ e^分，严格该比 e^分 的平均）；R 越大越难全冷，取尝试中最冷的一组
function pickMulti(R, B, m = M, opt = {}) { // opt.sample：自定义抽法（带条件时只在胆码 + 杀号范围内抽）
  let best = null
  for (let i = 0; i < 20000; i++) {
    const red = opt.sample ? opt.sample() : sample(R)
    const avg = score(red, m) * 6 / R
    if (!best || avg < best.avg) best = { red, avg }
    if (avg <= m.cut) break
  }
  return { red: best.red, blue: blueOrder([]).slice(0, B) }
}

// 随机 6 红球的人气分（含与上期重号项）抽 N 个、升序；用来定冷门线。
// 和 score(sample6(), m) 同一个分布，只是不新建数组、用数值数组排序（快十倍，手机上也不卡）
function sortedScores(prevRed, m, N) {
  const vals = new Float64Array(N)
  const box = new Int8Array(33)
  const prev = new Set(prevRed)
  for (let t = 0; t < N; t++) {
    for (let i = 0; i < 33; i++) box[i] = i + 1
    let sc = 0
    for (let i = 0; i < 6; i++) {
      const j = i + Math.floor(Math.random() * (33 - i))
      const x = box[j]; box[j] = box[i]; box[i] = x
      sc += m.weights[x - 1] + (prev.has(x) ? m.repeat : 0)
    }
    vals[t] = sc
  }
  return vals.sort()
}

// 拉到比 model.js 更新的开奖时，用最新一期重算"与上期重号"项和冷门线。
// 冷门线是抽样估出来的：10 万个样本，落在线下的比例误差约 ±0.07%（2 万个时约 ±0.15%，偶尔偏到 5.4%）。
// 同一个上期号码只算一次，出码时不重复算
const live = {}
function withPrev(prevRed, m = M) {
  if (String(prevRed) === String(m.prevRed)) return m
  const key = String(prevRed)
  if (live[key] && live[key].base === m) return live[key].model
  const lm = Object.assign({}, m, { prevRed })
  const vals = sortedScores(prevRed, lm, 100000)
  const N = vals.length
  lm.cut = vals[Math.floor(N * m.share)]
  cutsCache.set(lm, SHARES.map(sh => Math.max(lm.cut, vals[Math.floor(N * sh)])).concat([Infinity]))
  live[key] = { base: m, model: lm }
  return lm
}

module.exports = { pick, cuts, sortedScores, pickMulti, score, sample, sample6, withPrev, model: M }
