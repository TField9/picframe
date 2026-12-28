// 还没选照片时用的示例：四个时刻的湖和山，全部现画，不是照片。
import { canvas, openPhoto } from './photo.js'
import { palette } from './draw.js'

const TIMES = [
  { sky: ['#27406b', '#8d7f9e', '#f0a877', '#fbdca6'], far: [214, 160, 142], near: [22, 30, 48], sun: [.67, .47, 34, '#fff1cf'] },
  { sky: ['#2f79b5', '#7fb6d9', '#cfe4ea', '#f3f1e2'], far: [164, 196, 210], near: [24, 58, 62], sun: [.25, .2, 30, '#ffffff'] },
  { sky: ['#0b1430', '#1b2f5c', '#3d5a86', '#7c93ad'], far: [82, 108, 142], near: [7, 12, 24], sun: [.73, .2, 24, '#f4f0df'] },
  { sky: ['#5e2c44', '#b4474a', '#ec8748', '#fbc65c'], far: [206, 112, 84], near: [34, 16, 30], sun: [.36, .5, 42, '#fff0b8'] },
]
const SHOT = { camera: 'PicFrame', focal: '28mm', aperture: 'f/2.8', shutter: '1/250s', iso: 'ISO 200' }

function paint({ sky, far, near, sun }, seed) {
  const w = 1500, h = 1000, shore = h * .66, c = canvas(w, h), x = c.getContext('2d')
  const random = () => (seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x6d2b79f5 | 0, (seed >>> 8) / 0x1000000)
  const fade = x.createLinearGradient(0, 0, 0, shore); sky.forEach((s, i) => fade.addColorStop(i / 3, s)); x.fillStyle = fade; x.fillRect(0, 0, w, shore)
  const [sx, sy, r, light] = sun, glow = x.createRadialGradient(sx * w, sy * h, r * .6, sx * w, sy * h, r * 11)
  glow.addColorStop(0, light + 'b0'); glow.addColorStop(.25, light + '38'); glow.addColorStop(1, light + '00'); x.fillStyle = glow; x.fillRect(0, 0, w, shore)
  x.fillStyle = light; x.beginPath(); x.arc(sx * w, sy * h, r, 0, 7); x.fill()
  // 一层层的山，越近越深
  for (let i = 0; i < 6; i++) {
    const t = i / 5, base = shore - (1 - t) * h * .13, tall = h * (.2 - t * .13), waves = Array.from({ length: 7 }, (_, k) => [(1.1 + k * k * .85) * (.8 + random() * .5), random() * 7, .55 / (1 + k * 1.15)])
    x.fillStyle = `rgb(${far.map((v, k) => Math.round(v + (near[k] - v) * t ** .8)).join()})`; x.beginPath(); x.moveTo(0, shore)
    for (let px = 0; px <= w; px += 3) x.lineTo(px, Math.min(shore, base - tall * waves.reduce((s, [f, p, a]) => s + (1 - Math.abs(Math.sin(px / w * f * 3 + p)) * 1.3) * a, 0)))
    x.lineTo(w, shore); x.fill()
  }
  // 水面：倒影一行行地晃，再压暗一点
  const above = canvas(w, shore); above.getContext('2d').drawImage(c, 0, 0)
  for (let y = shore; y < h; y += 2) { const d = (y - shore) / (h - shore), from = shore - 2 - d * shore * .86; x.drawImage(above, 0, Math.max(0, from), w, 2, Math.sin(y * .23 + Math.sin(y * .07) * 3) * d * 12 - 12, y, w + 24, 2) }
  const deep = x.createLinearGradient(0, shore, 0, h); deep.addColorStop(0, `rgba(${near.join()},.12)`); deep.addColorStop(1, `rgba(${near.join()},.72)`); x.fillStyle = deep; x.fillRect(0, shore, w, h - shore)
  x.fillStyle = light
  for (let i = 0; i < 240; i++) { const d = random(), y = shore + 4 + d * (h - shore), wide = (6 + random() * 46) * (.4 + d), px = sx * w + (random() + random() - 1) * (40 + d * 210); x.globalAlpha = .4 * (1 - d * .6) * random(); x.fillRect(px - wide / 2, y, wide, 1.5 + d * 1.5) }
  x.globalAlpha = 1
  return new Promise(done => c.toBlob(done, 'image/jpeg', .94))
}

export const samples = () => Promise.all(TIMES.map(async (t, i) => {
  const photo = await openPhoto(new File([await paint(t, 7919 * (i + 3))], 'sample.jpg', { type: 'image/jpeg' }))
  return Object.assign(photo, { shot: { ...photo.shot, ...SHOT }, colors: palette(photo.view) })
}))
