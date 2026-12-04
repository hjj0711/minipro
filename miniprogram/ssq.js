// 最优出码：均匀随机抽红球，只留人气分 <= cut 的组合（最冷门 5%）；蓝球按冷门顺序，同批不重复。
// weights / repeat / cut / blues 由 tools/ssq.py model 训练好写进 model.js。
const M = require('./model.js')

function sample6() { // partial Fisher–Yates: every 6-of-33 set equally likely
  const a = Array.from({ length: 33 }, (_, i) => i + 1)
  for (let i = 0; i < 6; i++) {
    const j = i + Math.floor(Math.random() * (33 - i))
    const t = a[i]; a[i] = a[j]; a[j] = t
  }
  return a.slice(0, 6).sort((x, y) => x - y)
}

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

module.exports = { pick, score, sample6, model: M }
