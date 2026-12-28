// 水彩：颜料滴在纸上，每一处什么时候被浸到。纸的纤维有疏有密，走得有快有慢，边上自然就不齐。
import { sample } from './surfaces.js'

const TIMES = [.12, .32, .52, .7, .88, 1.02], LAST = 1.4
export const SPEED = 1.15
const reach = t => SPEED * (1 - (1 - Math.min(Math.max(t, 0), 2) / 2) ** 2)
const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]].map(([x, y]) => [x, y, Math.hypot(x, y)])

/** 总能先拿到最小的那个。 */
function heap() {
  const keys = [], values = []
  return {
    push(key, value) { let i = keys.length; for (; i > 0 && keys[i - 1 >> 1] > key; i = i - 1 >> 1) { keys[i] = keys[i - 1 >> 1]; values[i] = values[i - 1 >> 1] } keys[i] = key; values[i] = value },
    pop() {
      if (!keys.length) return null
      const top = [keys[0], values[0]], key = keys.pop(), value = values.pop(), n = keys.length
      if (n) { let i = 0; for (;;) { let c = i * 2 + 1; if (c >= n) break; if (c + 1 < n && keys[c + 1] < keys[c]) c++; if (keys[c] >= key) break; keys[i] = keys[c]; values[i] = values[c]; i = c } keys[i] = key; values[i] = value }
      return top
    },
  }
}

let known
/** 每一格离落点多远（÷2，0–1）。同样长宽比的照片用同一张。 */
export function bloom(w, h) {
  const k = 320 / Math.min(w, h), width = Math.round(w * k), height = Math.round(h * k), short = 320, count = width * height
  if (known?.width === width && known.height === height) return known
  const stretch = Math.max(1, (Math.max(width, height) / short / 1.5) ** .6), cost = new Float32Array(count), far = new Float32Array(count).fill(Infinity), queue = heap(), drops = []
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) {
    const u = x / short, v = y / short
    cost[i] = 1.5 * Math.exp((sample(0, u * .62 + .17, v * .62 + .43) - .5) * 2.2 + (sample(1, u * .55 + .3, v * .55) - .5) * 3 + (sample(2, u * .3, v * .3 + .2) - .5) * 1.2) / short / stretch
  }
  TIMES.forEach((time, index) => {
    // 头两滴落在画面中间，一左一右；后面每一滴都落在那时候还干着的地方，离前面几滴远一点，也不太靠边
    let at = 0
    if (index < 2) { const [x, y] = index ? [.71, .62] : [.33, .4], wide = width >= height; at = Math.floor((wide ? y : x) * height) * width + Math.floor((wide ? x : y) * width) }
    else {
      let best = -Infinity
      for (let i = 0; i < count; i += 4) {
        const x = i % width, y = Math.floor(i / width), side = Math.min(x, width - 1 - x, y, height - 1 - y) / short, fit = Math.min(far[i] - reach(time), .12) + .15 * Math.min(...drops.map(d => Math.hypot(x - d % width, y - Math.floor(d / width)) / short)) + .5 * Math.min(side, .12)
        if (fit > best) { best = fit; at = i }
      }
    }
    drops.push(at)
    // 一落下就是一小滩，再往外走：总是先走最快能到的那一格
    const r = Math.floor(short * .024), x0 = at % width, y0 = Math.floor(at / width), start = reach(time)
    for (let y = Math.max(0, y0 - r); y <= Math.min(height - 1, y0 + r); y++) for (let x = Math.max(0, x0 - r); x <= Math.min(width - 1, x0 + r); x++) if ((x - x0) ** 2 + (y - y0) ** 2 <= r * r && far[y * width + x] > start) { far[y * width + x] = start; queue.push(start, y * width + x) }
    for (let next; next = queue.pop();) {
      const [key, i] = next
      if (key > far[i] + 1e-6) continue
      const x = i % width, y = Math.floor(i / width)
      for (const [dx, dy, length] of STEPS) {
        if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height) continue
        const to = i + dy * width + dx, there = Math.fround(key + length * (cost[i] + cost[to]) / 2)
        if (there < far[to]) { far[to] = there; queue.push(there, to) }
      }
    }
  })
  // 水有表面张力，边上的小尖角会收圆
  for (let n = 0; n < 3; n++) for (const [step, length, lines, jump] of [[1, width, height, width], [width, height, width, 1]]) for (let line = 0; line < lines; line++) {
    const start = line * jump, row = Array.from({ length }, (_, i) => far[start + i * step])
    let sum = 0
    for (let i = -3; i <= 3; i++) sum += row[Math.min(Math.max(i, 0), length - 1)]
    for (let i = 0; i < length; i++) { far[start + i * step] = sum / 7; sum += row[Math.min(i + 4, length - 1)] - row[Math.max(i - 3, 0)] }
  }
  // 最后剩下的几处走快一点，保证到时候都浸到了
  const from = reach(TIMES.at(-1)), end = reach(LAST), most = far.reduce((a, b) => Math.max(a, b), 0)
  for (let i = 0; i < count; i++) { if (most > end && far[i] > from) far[i] = from + (far[i] - from) * (end - from) / (most - from); far[i] = Math.min(Math.max(far[i] / 2, 0), 1) }
  return known = { width, height, far }
}
