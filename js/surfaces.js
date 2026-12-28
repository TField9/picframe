// 纸、墙和压印的质地。噪声和 App 用同一个算法、同样的种子，所以纹理也一样。
import { canvas } from './photo.js'

export const linear = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4
export const encoded = v => v <= .0031308 ? Math.max(v, 0) * 12.92 : 1.055 * Math.min(v, 1) ** (1 / 2.4) - .055
export const luminance = c => .2126 * linear(c[0]) + .7152 * linear(c[1]) + .0722 * linear(c[2])

// 64 位的乘法，拆成高低两半算
const high = (a, b) => { const a0 = a & 65535, a1 = a >>> 16, b0 = b & 65535, b1 = b >>> 16, m = a1 * b0 + (a0 * b0 >>> 16), n = a0 * b1 + m % 65536; return a1 * b1 + Math.floor(m / 65536) + Math.floor(n / 65536) }
const times = (h, l, kh, kl) => [high(l, kl) + Math.imul(h, kl) + Math.imul(l, kh) >>> 0, Math.imul(l, kl) >>> 0]
/** 每个格点一个 0–1 的数。 */
function hash(x, y, seed) {
  const [ah, al] = times(0, x, 0x9e3779b9, 0x7f4a7c15), [bh, bl] = times(0, y, 0xc2b2ae3d, 0x27d4eb4f), low = seed + al + bl
  let l = low >>> 0, h = ah + bh + Math.floor(low / 2 ** 32) >>> 0;
  [h, l] = times((h ^ h >>> 30) >>> 0, (l ^ (l >>> 30 | h << 2)) >>> 0, 0xbf58476d, 0x1ce4e5b9);
  [h, l] = times((h ^ h >>> 27) >>> 0, (l ^ (l >>> 27 | h << 5)) >>> 0, 0x94d049bb, 0x133111eb)
  return ((h ^ h >>> 31) >>> 8) / 2 ** 24
}

export const SIDE = 1024
let noise
/** 可以无缝平铺的噪声，每格四个数：大块起伏、中等、细纹、白噪。 */
export function noiseImage() {
  if (noise) return noise
  const out = new Uint8Array(SIDE * SIDE * 4), ease = t => t * t * t * (t * (t * 6 - 15) + 10);
  [[4, 5, 11], [16, 5, 22], [128, 3, 33]].forEach(([first, octaves, seed], channel) => {
    const sum = new Float32Array(SIDE * SIDE)
    let total = 0
    for (let o = 0, weight = 1, cells = first; o < octaves; o++, weight /= 2, cells *= 2) {
      const step = SIDE / cells, knots = Float32Array.from({ length: cells * cells }, (_, i) => hash(i % cells, Math.floor(i / cells), seed + o * 77)), mix = Float32Array.from({ length: step }, (_, i) => ease(i / step))
      total += weight
      for (let y = 0; y < SIDE; y++) {
        const a = Math.floor(y / step) * cells, b = (Math.floor(y / step) + 1) % cells * cells, ty = mix[y % step]
        for (let x = 0; x < SIDE; x++) { const i = Math.floor(x / step), n = (i + 1) % cells, tx = mix[x % step]; sum[y * SIDE + x] += weight * ((knots[a + i] * (1 - tx) + knots[a + n] * tx) * (1 - ty) + (knots[b + i] * (1 - tx) + knots[b + n] * tx) * ty) }
      }
    }
    for (let i = 0; i < sum.length; i++) out[i * 4 + channel] = Math.floor(sum[i] / total * 255)
  })
  for (let i = 0; i < SIDE * SIDE; i++) out[i * 4 + 3] = hash(i % SIDE, Math.floor(i / SIDE), 44) * 255
  return noise = out
}
/** `x`、`y` 以一块的边长为 1，之间按直线过渡；返回 0–1。 */
export function sample(channel, x, y) {
  const n = noiseImage(), fx = (x - Math.floor(x)) * SIDE, fy = (y - Math.floor(y)) * SIDE, l = Math.floor(fx) % SIDE, t = Math.floor(fy) % SIDE, r = (l + 1) % SIDE, b = (t + 1) % SIDE, tx = fx - Math.floor(fx), ty = fy - Math.floor(fy), at = (x, y) => n[(y * SIDE + x) * 4 + channel]
  return ((at(l, t) * (1 - tx) + at(r, t) * tx) * (1 - ty) + (at(l, b) * (1 - tx) + at(r, b) * tx) * ty) / 255
}

const tile = value => {
  const c = canvas(SIDE, SIDE), ctx = c.getContext('2d'), image = ctx.createImageData(SIDE, SIDE)
  for (let y = 0, at = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++, at += 4) { image.data[at] = image.data[at + 1] = image.data[at + 2] = value(x, y); image.data[at + 3] = 255 }
  ctx.putImageData(image, 0, 0)
  return c
}
let grain, cotton
/** 相纸的细纹：噪声当作高低起伏，再按光线算明暗。 */
export function paperGrain() {
  if (grain) return grain
  const relief = new Float32Array(SIDE * SIDE), ease = t => t * t * (3 - 2 * t)
  for (const [cx, cy, seed, weight] of [[32, 16, 1, 1.6], [16, 8, 2, .9], [4, 4, 3, .22]]) {
    const nx = SIDE / cx, ny = SIDE / cy, knots = Float32Array.from({ length: nx * ny }, (_, i) => hash(i % nx, Math.floor(i / nx), seed))
    for (let y = 0; y < SIDE; y++) {
      const gy = Math.floor(y / cy), ty = ease(y % cy / cy), up = gy * nx, down = (gy + 1) % ny * nx
      for (let x = 0; x < SIDE; x++) { const gx = Math.floor(x / cx), tx = ease(x % cx / cx), n = (gx + 1) % nx; relief[y * SIDE + x] += weight * ((knots[up + gx] * (1 - tx) + knots[up + n] * tx) * (1 - ty) + (knots[down + gx] * (1 - tx) + knots[down + n] * tx) * ty) }
    }
  }
  return grain = tile((x, y) => Math.floor(Math.min(253, Math.max(230, 243 + 9 * (relief[y * SIDE + x] - relief[(y + 2) % SIDE * SIDE + (x + 1) % SIDE])))))
}

/** 光从左上低低地来：棉纸和压印的明暗都按它算。 */
const LIGHT = [Math.cos(-2.36), Math.sin(-2.36)]
/** 棉纸：颗粒比相纸粗，朝光的一面亮，背光的一面暗。 */
export function cottonGrain() {
  if (cotton) return cotton
  const n = noiseImage(), height = (x, y, away) => { const u = (x + LIGHT[0] * away) / SIDE, v = (y + LIGHT[1] * away) / SIDE; return sample(2, u, v) * .8 + sample(1, u, v) * 2.4 }
  return cotton = tile((x, y) => Math.floor(Math.min(254, Math.max(228, 246 - 19 * (height(x, y, 3.5) - height(x, y, -3.5)) + 6 * (n[(y * SIDE + x) * 4] / 255 - .5)))))
}

/** 横竖各一遍的方框模糊，连做 `rounds` 次。 */
export function blur(plane, w, h, radius, rounds) {
  const pass = (count, length, step, jump) => {
    const row = new Float32Array(length)
    for (let i = 0; i < count; i++) {
      const base = i * jump; let sum = 0
      for (let n = 0; n < length; n++) row[n] = plane[base + n * step]
      for (let n = -radius; n <= radius; n++) sum += row[Math.min(Math.max(n, 0), length - 1)]
      for (let n = 0; n < length; n++) { plane[base + n * step] = sum / (2 * radius + 1); sum += row[Math.min(n + radius + 1, length - 1)] - row[Math.max(n - radius, 0)] }
    }
  }
  for (let i = 0; i < rounds; i++) { pass(h, w, 1, w); pass(w, h, w, 1) }
}

/**
 * 压印：把字当成凸起来的一层，按光线画出亮边和暗边；`ink` 不为空时底下先印一层墨。
 * `mask` 是白字黑底的画布，`unit` 是成品现在有多宽，`paper` 是纸的亮度：越白，亮边越要用力才看得见。
 */
export function press(mask, unit, paper, ink, printed) {
  const w = mask.width, h = mask.height, ctx = mask.getContext('2d'), image = ctx.getImageData(0, 0, w, h), { data } = image, cover = Float32Array.from({ length: w * h }, (_, i) => data[i * 4]), soft = cover.slice(), fine = cover.slice()
  for (const [plane, size] of [[fine, .0014], [soft, .0034]]) { const r = Math.round(unit * size / 2); if (r > 0) blur(plane, w, h, r, 2) }
  for (let i = 0; i < fine.length; i++) fine[i] = (fine[i] * .45 + soft[i] * .55) / 255
  const dx = LIGHT[0] * unit * .00127, dy = LIGHT[1] * unit * .00127, lift = v => .25 + 7.5 * v ** 4, onPaper = lift(paper), onInk = ink ? lift(Math.min(paper, luminance(ink))) : onPaper
  const relief = (x, y) => { x = Math.min(Math.max(x, 0), w - 1); y = Math.min(Math.max(y, 0), h - 1); const l = Math.floor(x), t = Math.floor(y), r = Math.min(l + 1, w - 1), b = Math.min(t + 1, h - 1), tx = x - l, ty = y - t; return (fine[t * w + l] * (1 - tx) + fine[t * w + r] * tx) * (1 - ty) + (fine[b * w + l] * (1 - tx) + fine[b * w + r] * tx) * ty }
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const v = relief(x + dx, y + dy) - relief(x - dx, y - dy) + soft[i] / 255 * .03, over = v > 0 ? 1 - (1 - Math.min(v, 1)) ** (1 / 2.2) : Math.min(-v * (onPaper + (onInk - onPaper) * cover[i] / 255), .92), light = v < 0 ? over : 0, under = ink ? cover[i] / 255 * .96 * (1 - over) : 0, all = over + under
    for (let c = 0; c < 3; c++) data[i * 4 + c] = all ? ((printed?.[c] ?? 0) * under + light) / all * 255 : 0
    data[i * 4 + 3] = all * 255 + .5
  }
  ctx.putImageData(image, 0, 0)
  return mask
}

/** 墙反多少光：全黑的房间里几乎不反，照片四周只剩很淡的一圈。 */
const reach = luma => { const x = Math.min(luma / .008, 1); return .3 + .7 * x * x * (3 - 2 * x) }
/** 幻灯片投在墙上：墙有灰泥的颗粒，四周映着画面边缘的颜色。算在小图上再放大。`glow` 为假时只有墙。 */
export function wall(ctx, plan, color, view, glow) {
  const { width: w, height: h } = ctx.canvas, image = ctx.createImageData(w, h), out = image.data, base = color.map(linear), luma = .2126 * base[0] + .7152 * base[1] + .0722 * base[2], rough = .56 / (1 + 4 * luma), far = reach(luma)
  const nx = 12, ny = Math.max(4, Math.floor(12 * plan.photo.h / plan.photo.w)), sw = nx * 16, sh = ny * 16, cells = new Float32Array(nx * ny * 3)
  // 只要画面的大致颜色：缩到十来格，之间平滑过渡
  const small = Object.assign(document.createElement('canvas'), { width: sw, height: sh }), s = small.getContext('2d', { ...ctx.getContextAttributes?.(), willReadFrequently: true })
  s.imageSmoothingQuality = 'high'; s.drawImage(view, 0, 0, sw, sh)
  const { data } = s.getImageData(0, 0, sw, sh)
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) for (let c = 0; c < 3; c++) cells[((y >> 4) * nx + (x >> 4)) * 3 + c] += data[(y * sw + x) * 4 + c] / 255 / 256
  for (let i = 0; i < cells.length; i++) cells[i] = linear(cells[i])
  const map = plaster(plan, w, h), dots = noiseImage(), { columns, lines } = map
  for (let row = 0, i = 0; row < h; row++) {
    const [t, b, ty] = lines[row]
    for (let column = 0; column < w; column++, i++) {
      const [l, r, tx] = columns[column], rise = map.rise[i], shade = 1 + rough * (rise - .5), spill = glow ? far * map.glow[i] * (.75 + .5 * rise) : 0
      // 加一点抖动，暗处不出色带
      const dot = dots[((row & 1023) * SIDE + (column & 1023)) * 4 + 3] / 256
      for (let c = 0; c < 3; c++) {
        const near = (cells[(t * nx + l) * 3 + c] * (1 - tx) + cells[(t * nx + r) * 3 + c] * tx) * (1 - ty) + (cells[(b * nx + l) * 3 + c] * (1 - tx) + cells[(b * nx + r) * 3 + c] * tx) * ty
        out[i * 4 + c] = Math.floor(encoded(base[c] * shade + near * spill) * 255 + dot)
      }
      out[i * 4 + 3] = 255
    }
  }
  ctx.putImageData(image, 0, 0)
}
/** 墙面哪里高哪里低、离画面多远，只和大小有关：换颜色时不用重算。 */
let known
function plaster(plan, w, h) {
  const key = [w, h, plan.width, plan.height].join()
  if (known?.key === key) return known
  const { x: px, y: py, w: pw, h: ph } = plan.photo, ny = Math.max(4, Math.floor(12 * ph / pw)), long = Math.max(plan.width, plan.height) / 1440, clamp = (v, a, b) => Math.min(Math.max(v, a), b)
  const cell = (at, from, size, n) => { const v = clamp((at - from) / size, .06, .94) * n - .5, l = clamp(Math.trunc(v), 0, n - 1); return [l, Math.min(l + 1, n - 1), clamp(v - l, 0, 1)] }
  const rise = new Float32Array(w * h), glow = new Float32Array(w * h), xs = Array.from({ length: w }, (_, i) => (i + .5) / w * plan.width), ys = Array.from({ length: h }, (_, i) => (i + .5) / h * plan.height)
  for (let row = 0, i = 0; row < h; row++) for (let column = 0; column < w; column++, i++) {
    const x = xs[column], y = ys[row], away = Math.hypot(Math.max(px - x, x - px - pw, 0), Math.max(py - y, y - py - ph, 0)) / plan.width
    rise[i] = sample(1, x / long / 520, y / long / 520) * .6 + sample(2, x / long / 260, y / long / 260) * .4; glow[i] = .14 * Math.exp(-away * 30) + .044 * Math.exp(-away * 9)
  }
  return known = { key, rise, glow, columns: xs.map(x => cell(x, px, pw, 12)), lines: ys.map(y => cell(y, py, ph, ny)) }
}
