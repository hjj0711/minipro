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

// 拉到比 model.js 更新的开奖时，用最新一期重算"与上期重号"项和冷门线
function withPrev(prevRed, m = M) {
  if (String(prevRed) === String(m.prevRed)) return m
  const live = Object.assign({}, m, { prevRed })
  const s = Array.from({ length: 20000 }, () => score(sample6(), live)).sort((a, b) => a - b)
  live.cut = s[Math.floor(s.length * m.share)]
  return live
}

module.exports = { pick, score, sample6, withPrev, model: M }
