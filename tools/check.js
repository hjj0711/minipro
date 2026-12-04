// node tools/check.js — 小程序出码逻辑自检
const assert = require('assert')
const { pick, score, sample6, model } = require('../miniprogram/ssq.js')

// JS 打分必须和 Python 训练时一致：随机组合里约 5% 落在 cut 以下
const N = 200000
let below = 0
for (let i = 0; i < N; i++) if (score(sample6(), model) <= model.cut) below++
assert(Math.abs(below / N - 0.05) < 0.003, `冷门比例 ${below / N}`)

const t = pick(16)
assert.deepStrictEqual(t.map(x => x.blue), model.blues) // 16 注覆盖全部蓝球，冷门优先
for (const { red } of t) {
  assert(red.length === 6 && new Set(red).size === 6 && red.every((n, i) => n >= 1 && n <= 33 && (!i || n > red[i - 1])))
  assert(score(red, model) <= model.cut)
}
console.log(`ok：冷门比例 ${(below / N * 100).toFixed(2)}%，样例 ${t[0].red.join(' ')} + ${t[0].blue}`)
