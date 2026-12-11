// 用小程序自己的出码函数生成批次（node gen_batches.js <每个 k 几批> > out.json），给 verify_js.py 算精确概率
const G = require('../../miniprogram/games.js')
const n = +(process.argv[2] || 100)
const ks = (process.argv[3] || '1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20').split(',').map(Number)
const latest = process.argv[4] ? { red: process.argv[4].split(',') } : null // 例：01,03,05,15,21,22（上期红球，不给就用 model.js 自带的）
const out = { ssq: {}, dlt: {}, ms: { ssq: {}, dlt: {} } }
for (const k of ks) {
  for (const id of ['ssq', 'dlt']) {
    const t0 = process.hrtime.bigint()
    const bs = []
    for (let i = 0; i < n; i++) bs.push(G.GAMES[id].pick(k, id === 'ssq' ? latest : undefined).map(t => [t.red.map(Number), t.blue.map(Number)]))
    out.ms[id][k] = Number(process.hrtime.bigint() - t0) / 1e6 / n
    out[id][k] = bs
  }
}
console.log(JSON.stringify(out))
