const { IDS, range } = require('./games.js')
const words = require('./sign-text.js')

// 存的是签文下标；批量重排签库时需更新版本。按北京时间换日。
const KEY = 'signs.v1'
const today = (now = Date.now()) => Math.floor((now + 8 * 3600e3) / 86400e3)
const pick = list => list[Math.floor(Math.random() * list.length)]
let memory

function load() {
  if (memory) return memory
  try {
    const state = wx.getStorageSync(KEY)
    if (state && typeof state === 'object') return state
  } catch (_) { /* 本地缓存不可用时仍能看签。 */ }
  return {}
}

function save(state) {
  try {
    wx.setStorageSync(KEY, state)
    memory = null
  } catch (_) { memory = state }
}

function daily(id, day = today(), change = false) {
  const state = load()
  const pool = words.common.concat(words[id])
  const prev = state[id] || {}
  const order = Array.isArray(prev.order) ? prev.order : []
  const last = order[order.length - 1]
  if (!change && prev.day === day && pool[last]) return pool[last]

  // 首签用本彩种专属文案。通用签不能跟其他页面当天展示的签相同。
  const busy = new Set()
  for (const key of IDS) {
    const other = state[key]
    if (key !== id && other && other.day === day && Array.isArray(other.order)) {
      busy.add(other.order[other.order.length - 1])
    }
  }
  const free = i => i >= words.common.length || (order.length > 0 && !busy.has(i))
  const seen = new Set(order)
  const unused = range(pool.length, 0).filter(i => !seen.has(i) && free(i))
  // 每个彩种至少 368 条，扣掉其他三页和最近 364 次，仍至少有一条可用。
  const choices = unused.length ? unused : order.slice(0, -364).filter(free)
  const recent = Array.isArray(state.recent) ? state.recent : []
  const fresh = choices.filter(i => !recent.includes(i))
  const index = fresh.length ? pick(fresh) : recent.find(i => choices.includes(i))

  state[id] = { day, order: order.filter(i => i !== index).concat(index) }
  if (index < words.common.length) {
    state.recent = recent.filter(i => i !== index).concat(index).slice(-64)
  }
  save(state)
  return pool[index]
}

// 批注随出号轮换，不消耗每日签；新一轮开头避开上一轮最后一条。
function note() {
  const state = load()
  const prev = Array.isArray(state.notes) ? state.notes : []
  const used = prev.length < words.notes.length ? prev : []
  const seen = new Set(used.length ? used : prev.slice(-1))
  const index = pick(range(words.notes.length, 0).filter(i => !seen.has(i)))
  state.notes = used.concat(index)
  save(state)
  return words.notes[index]
}

module.exports = { today, daily, note }
