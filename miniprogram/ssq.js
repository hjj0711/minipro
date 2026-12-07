// 最优出码：均匀随机抽红球，只留人气分 <= cut 的组合（最冷门 5%）；蓝球按冷门顺序，同批不重复。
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

function pick(k, m = M) {
  const out = []
  while (out.length < k) {
    const red = sample6()
    if (score(red, m) <= m.cut) out.push({ red, blue: m.blues[out.length % 16] })
  }
  return out
}

// 复式：R 个红球 × B 个蓝球，买下全部 C(R,6)×B 注。
// 打分逐号相加，所以全部 C(R,6) 个子组合的平均分 = 6/R × 这 R 个号的分之和；
// 要求这个平均分也落在单式的冷门线以下，蓝球取最冷的 B 个。
// ponytail: 用平均分近似「平均分奖人数」（人数 ∝ e^分，严格该比 e^分 的平均）；R 越大越难全冷，取尝试中最冷的一组
function pickMulti(R, B, m = M, opt = {}) { // opt.sample：自定义抽法（带条件时只在胆码 + 杀号范围内抽）
  let best = null
  for (let i = 0; i < 20000; i++) {
    const red = opt.sample ? opt.sample() : sample(R)
    const avg = score(red, m) * 6 / R
    if (!best || avg < best.avg) best = { red, avg }
    if (avg <= m.cut) break
  }
  return { red: best.red, blue: m.blues.slice(0, B) }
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
  // 和 score(sample6(), lm) 同一个分布，只是不新建数组、用数值数组排序（快十倍，手机上也不卡）
  const N = 100000
  const vals = new Float64Array(N)
  const box = new Int8Array(33)
  const prev = new Set(prevRed)
  for (let t = 0; t < N; t++) {
    for (let i = 0; i < 33; i++) box[i] = i + 1
    let sc = 0
    for (let i = 0; i < 6; i++) {
      const j = i + Math.floor(Math.random() * (33 - i))
      const x = box[j]; box[j] = box[i]; box[i] = x
      sc += lm.weights[x - 1] + (prev.has(x) ? lm.repeat : 0)
    }
    vals[t] = sc
  }
  vals.sort()
  lm.cut = vals[Math.floor(N * m.share)]
  live[key] = { base: m, model: lm }
  return lm
}

module.exports = { pick, pickMulti, score, sample, sample6, withPrev, model: M }
