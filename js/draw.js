// 画成品。预览、导出、动态走同一段代码；尺寸都来自 layout.js，画法对应 App 的 StyleRenderer。
import { canvas } from './photo.js'
import { bounds, BACKS, COLLAGES } from './layout.js'
import { paperGrain, cottonGrain, blur, press, wall, luminance } from './surfaces.js'

export const hex = c => '#' + c.map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('')
const gray = v => [v, v, v], bright = c => .299 * c[0] + .587 * c[1] + .114 * c[2]
export const FILM_BASE = [.87, .57, .36], LINE = [7 / 255, 7 / 255, 8 / 255]
export const CLASSIC = [[27 / 255, 85 / 255, 184 / 255], [247 / 255, 206 / 255, 10 / 255], [201 / 255, 20 / 255, 27 / 255]]
export const AMBER = [.93, .62, .2]
/** 撕拉片揭开以前盖着的封面，本来的黑色。 */
export const COVER = [.138, .1405, .1473]

// ── 相机图：预览用小的，导出时放得比它大才读大的
const art = name => new URL(`../cameras/${name}.webp`, import.meta.url).href, small = {}, waits = {}
const LARGE = { sony: 'a7m4-large' }, SMALL = { camera: 'gr4', sony: 'a7m4' }
const load = async name => { const image = new Image(); image.src = art(name); try { await image.decode() } catch { throw new Error('相机图片没读到，请检查网络后再试') } return image }
/** 吐出拍立得相纸的 SX-70，那段动态才用。 */
export const loadInstant = () => waits.instant ??= load('sx70').then(i => { loadInstant.image = i }, e => { delete waits.instant; throw e })
/** 用到哪台读哪台；读好以前先不画机身。 */
export const loadBack = style => BACKS[style] ? waits[style] ??= load(SMALL[style]).then(i => { small[style] = i }, e => { delete waits[style]; throw e }) : null
/** 导出用的机身，已缩到成品里的大小。`convert` 把颜色换成照片自己的数，本来就是 sRGB 时为空。 */
export async function backFor(style, box, convert, options) {
  const w = box.stands ? box.h : box.w, h = box.stands ? box.w : box.h
  await loadBack(style)
  const image = LARGE[style] && Math.max(w, h) > small[style].naturalWidth ? await load(LARGE[style]) : small[style], k = Math.min(1, image.naturalWidth / w), c = canvas(w * k, h * k), ctx = c.getContext('2d', { ...options, willReadFrequently: !!convert })
  ctx.imageSmoothingQuality = 'high'; ctx.drawImage(image, 0, 0, c.width, c.height)
  if (convert) {
    const keys = new Int32Array(65536).fill(-1), values = new Uint8Array(65536 * 3)
    for (let y = 0; y < c.height; y += 256) {
      const part = ctx.getImageData(0, y, c.width, Math.min(256, c.height - y)), d = part.data
      for (let i = 0; i < d.length; i += 4) {
        if (!d[i + 3]) continue
        const key = d[i] << 16 | d[i + 1] << 8 | d[i + 2], at = (key ^ key >> 7) & 65535
        if (keys[at] !== key) { keys[at] = key; convert([d[i] / 255, d[i + 1] / 255, d[i + 2] / 255]).forEach((v, n) => { values[at * 3 + n] = Math.round(Math.min(1, Math.max(0, v)) * 255) }) }
        d[i] = values[at * 3]; d[i + 1] = values[at * 3 + 1]; d[i + 2] = values[at * 3 + 2]
      }
      ctx.putImageData(part, 0, y)
    }
  }
  return c
}

// ── 字体：都用设备自己的，没有的换成相近的
export const FONTS = {
  helvetica: { name: '现代', css: '500 {}px "Helvetica Neue", Inter, Roboto, Arial, "PingFang SC", "Microsoft YaHei", sans-serif' },
  futura: { name: '几何', css: '500 {}px Futura, "Century Gothic", Jost, "PingFang SC", "Microsoft YaHei", sans-serif' },
  din: { name: '工业', css: 'bold {}px "DIN Alternate", Bahnschrift, "Roboto Condensed", "PingFang SC", "Microsoft YaHei", sans-serif' },
  times: { name: '报纸', css: '{}px "Times New Roman", Times, "Songti SC", SimSun, serif' },
  georgia: { name: '书本', css: '{}px Georgia, "Noto Serif", "Songti SC", SimSun, serif' },
  didot: { name: '时装', css: '{}px Didot, "Bodoni 72", "Bodoni MT", "Songti SC", SimSun, serif' },
  typewriter: { name: '打字机', css: '{}px "American Typewriter", "Courier New", Courier, "Songti SC", SimSun, serif' },
  mono: { name: '等宽', css: '{}px Menlo, Consolas, "Roboto Mono", "PingFang SC", "Microsoft YaHei", monospace' },
  script: { name: '花体', css: 'bold {}px "Snell Roundhand", "Segoe Script", "Dancing Script", "Brush Script MT", "Kaiti SC", KaiTi, cursive', space: 0 },
  hand: { name: '手写', css: 'bold {}px Noteworthy, "Segoe Print", "Comic Sans MS", "Hannotate SC", "Kaiti SC", KaiTi, cursive' },
  heavy: { name: '粗黑', css: '900 {}px "Arial Black", Arial, "PingFang SC", "Microsoft YaHei", sans-serif' },
  film: { name: '胶片', css: 'bold {}px HelveticaNeue-CondensedBold, "Roboto Condensed", "Arial Narrow", Arial, "PingFang SC", "Microsoft YaHei", sans-serif', space: .09, wide: 1.14 },
}
const LIGHT = '300 {}px "Helvetica Neue", Inter, Roboto, "Segoe UI Light", Arial, "PingFang SC", "Microsoft YaHei", sans-serif'
const face = (font, size, thin) => (thin ? LIGHT : (FONTS[font] ?? FONTS.helvetica).css).replace('{}', size)
const ruler = canvas(1, 1).getContext('2d')

// 一个看得见的字算一个，表情不拆开；胶片上的三角自己画，免得有的手机换成彩色表情
const splitter = 'Segmenter' in Intl ? new Intl.Segmenter() : null
const split = text => splitter ? [...splitter.segment(text)].map(s => s.segment) : [...text]
const ARROW = '\u25b6', arrowWide = .99

/** 每个字的位置和整行的宽。字距自己加，各家浏览器才一样。 */
/** `spaced` 也可以直接给字距，字号的几分之几；`thin` 换成细的字体。 */
function line(text, font, size, spaced = true, thin) {
  const { space: own = .04, wide = 1 } = FONTS[font] ?? FONTS.helvetica, space = spaced === true ? own : spaced || 0
  ruler.font = face(font, 100, thin)
  const k = size / 100, letters = split(text), gap = size * space
  if (!space) return { pieces: [[text, 0]], width: Math.max(1, ruler.measureText(text).width * k * wide), wide, cap: ruler.measureText('H').actualBoundingBoxAscent * k }
  let before = '', shift = 0
  const pieces = letters.map((c, i) => { const x = shift + ruler.measureText(before).width * k * wide + i * gap; if (c === ARROW) shift += size * arrowWide; else before += c; return [c, x] })
  return { pieces, width: Math.max(1, shift + ruler.measureText(before).width * k * wide + (letters.length - 1) * gap), wide, cap: ruler.measureText('H').actualBoundingBoxAscent * k }
}
export const measure = (text, font, size) => line(text, font, size).width

/** 以 (0, 0) 为中心写一行。`each` 可以给每个字单独的浓淡。 */
function write(ctx, text, font, size, each, spaced, thin) {
  const l = line(text, font, size, spaced, thin), alpha = ctx.globalAlpha
  ctx.save(); ctx.font = face(font, size, thin); ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'; ctx.fontKerning = 'normal'
  ctx.translate(-l.width / 2, l.cap / 2); ctx.scale(l.wide, 1)
  l.pieces.forEach(([c, x], i) => { if (each) ctx.globalAlpha = alpha * each(i)
    if (c !== ARROW) return ctx.fillText(c, x / l.wide, 0)
    const w = size * .8 / l.wide, left = (x + size * .1) / l.wide, middle = -l.cap / 2, h = size * .43
    ctx.beginPath(); ctx.moveTo(left, middle - h); ctx.lineTo(left + w, middle); ctx.lineTo(left, middle + h); ctx.closePath(); ctx.fill()
  })
  ctx.restore()
}

/** 参数和签名印什么。 */
export function wording(look, shot) {
  const own = { caption: look.captionOn && !COLLAGES.includes(look.style) ? look.captionEdit ?? printed(look, shot) : '', note: look.note }, back = BACKS[look.style], words = { caption: own.caption.trim() ? own.caption : null, note: own.note.trim() ? own.note : null, title: back ? !shot.camera || shot.camera === back.recorded ? back.caption : shot.camera : null }
  if (look.style === 'emboss') {
    // 压在棉纸上的：相机名字，和一行参数（打开了“拍摄参数”就由它代替）。连笔的字体照原样，全大写认不出来
    const known = Object.values(BACKS).find(b => b.recorded === shot.camera), big = t => look.stampFont === 'script' ? t : t.toUpperCase(), line = [shot.focal, shot.aperture, shot.shutter, shot.date].filter(Boolean).join('   \u00b7   ')
    words.name = shot.camera ? big((known?.caption ?? shot.camera).replaceAll('\u03b1', 'A')) : null
    words.stamp = !look.captionOn && line ? big(line) : null
  }
  return words
}
/** 能印哪几项；相机下面已经印了名字，参数里不再重复。 */
export const fieldsFor = style => ['camera', 'lens', 'focal', 'aperture', 'shutter', 'iso', 'date'].filter(n => n !== 'camera' || !BACKS[style] && style !== 'emboss')
export const printed = (look, shot) => fieldsFor(look.style).filter(n => look.fields.includes(n) && shot[n]).map(n => shot[n]).join('  ·  ')

const readable = b => gray(b > .5 ? .4 * (b - .5) : .86 + .28 * b)
const paperOf = look => look.style === 'film' ? look.film : look.paper
const filmInk = paper => bright(paper) > .4 ? [.26, .12, .03] : AMBER

/** 字的颜色。自动时看底下的明暗：先画一张小的没字的，量一量。 */
export function inks(plan, look, scene) {
  const pick = (kind, box) => {
    if (!box) return null
    const ink = look[kind + 'Ink']
    if (pressedOn(plan, look, box)) return null
    if (Array.isArray(ink)) return ink
    if (ink === 'black') return readable(1)
    if (ink === 'white') return gray(1)
    if (look.style === 'film' && kind === 'caption') return filmInk(look.film)
    const scale = Math.min(1, 700 / Math.max(plan.width, plan.height)), small = canvas(plan.width * scale, plan.height * scale), ctx = small.getContext('2d', { willReadFrequently: true })
    ctx.scale(scale, scale); draw(ctx, plan, look, { ...scene, base: [scale, 0, 0, scale], text: {}, inks: {} })
    const b = bounds(box), x = Math.max(0, Math.floor(b.x * scale)), y = Math.max(0, Math.floor(b.y * scale)), { data } = ctx.getImageData(x, y, Math.max(1, Math.min(small.width - x, Math.ceil(b.w * scale))), Math.max(1, Math.min(small.height - y, Math.ceil(b.h * scale))))
    let sum = 0
    for (let i = 0; i < data.length; i += 4) sum += bright([data[i], data[i + 1], data[i + 2]]) / 255
    return readable(sum / (data.length / 4))
  }
  return { caption: pick('caption', plan.caption), note: pick('note', plan.note) }
}

/**
 * 画一张。`ctx` 已经换算到成品坐标；`scene.base` 是这层换算（影子要自己转过去）。
 * scene：photo(ctx) 画照片；kept 留着算好的东西，分条画时不重算；bare 时只有纸和墙，unpressed 时还没压字；view 是照片的小图；convert 换算颜色；text、inks；number 胶片编号；blocks 色块的颜色；undeveloped 时胶片还没冲。
 */
export function draw(ctx, plan, look, scene) {
  const css = (c, a = 1) => { const [r, g, b] = scene.convert(c); return `rgb(${(r * 255).toFixed(1)} ${(g * 255).toFixed(1)} ${(b * 255).toFixed(1)} / ${a})` }, [a, b, c, d] = scene.base, zoom = Math.hypot(a, b)
  const shadow = (x, y, blur, color) => { ctx.shadowOffsetX = a * x + c * y; ctx.shadowOffsetY = b * x + d * y; ctx.shadowBlur = blur * zoom; ctx.shadowColor = color }
  const pen = { ctx, css, shadow, scene }
  ctx.fillStyle = css(look.color); ctx.fillRect(0, 0, plan.width, plan.height)
  if (look.style === 'fade') { ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(scene.kept.fade ??= fade(plan, look, scene), 0, 0, plan.width, plan.height) }
  if (['polaroid', 'peel', 'pairCard'].includes(look.style)) sheet(pen, plan, look)
  if (look.style === 'pair') texture(ctx, plan, paperGrain(), { x: 0, y: 0, w: plan.width, h: plan.height })
  if (look.style === 'emboss') { texture(ctx, plan, cottonGrain(), { x: 0, y: 0, w: plan.width, h: plan.height }); if (!scene.bare && !scene.unpressed) stamp(pen, plan, look) }
  if (look.style === 'slide') { ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(projected(plan, look, scene), 0, 0, plan.width, plan.height) }
  if (look.style === 'film') film(pen, plan, look)
  if (look.style === 'mondrian') {
    ctx.fillStyle = css(LINE); ctx.fillRect(0, 0, plan.width, plan.height)
    for (const t of plan.tiles) if (t.paint !== null && !scene.bare) { ctx.fillStyle = css(t.paint ? (look.paint === 'photo' && scene.blocks?.[t.paint - 1] || CLASSIC[t.paint - 1]) : look.color); ctx.fillRect(t.x, t.y, t.w, t.h) }
  }
  if (BACKS[look.style]) camera(pen, plan, look)
  if (scene.bare) return
  if (!scene.undeveloped) scene.photo?.(ctx)
  words(ctx, plan, look, scene, css)
}

export function words(ctx, plan, look, scene, css) {
  for (const kind of ['caption', 'note']) {
    const box = plan[kind], text = scene.text[kind], ink = scene.inks[kind]
    if (!box || !text || !ink) continue
    ctx.save(); ctx.translate(box.x, box.y); if (box.turned) ctx.rotate(-Math.PI / 2)
    ctx.fillStyle = css(ink); write(ctx, text, look[kind + 'Font'], box.size); ctx.restore()
  }
}

// ── 相机：机背、屏幕里的照片、下面的名字
function camera({ ctx, css, scene }, plan, look) {
  const b = plan.camera, s = plan.screen, image = scene.back ?? small[look.style], t = plan.title, text = scene.text.title
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'
  if (image) { ctx.save(); ctx.translate(b.x + (b.stands ? b.w : 0), b.y); if (b.stands) ctx.rotate(Math.PI / 2); ctx.drawImage(image, 0, 0, b.stands ? b.h : b.w, b.stands ? b.w : b.h); ctx.restore() }
  ctx.drawImage(scene.view, s.x, s.y, s.w, s.h)
  if (!text) return
  // 名字比相机那一块还长时缩到放得下
  const size = t.size * Math.min(1, t.room / line(text, look.titleFont, t.size, false).width), ink = look.titleInk
  ctx.save(); ctx.fillStyle = css(Array.isArray(ink) ? ink : ink === 'white' ? gray(1) : readable(ink === 'black' ? 1 : bright(look.color)))
  ctx.translate(t.x, t.y - line(text, look.titleFont, size, false).cap / 2); write(ctx, text, look.titleFont, size, null, false); ctx.restore()
}

// ── 相纸：影子、纸纹、照片四周很细的暗边
function sheet({ ctx, css, shadow, scene }, plan, look) {
  const p = plan.paper, unit = Math.min(p.w, p.h)
  for (const [away, blur, alpha] of [[.010, .030, .22], [.003, .007, .30]]) {
    ctx.save(); shadow(unit * away * .7, unit * away, unit * blur, `rgb(0 0 0 / ${alpha})`); ctx.fillStyle = css(look.paper); ctx.fillRect(p.x, p.y, p.w, p.h); ctx.restore()
  }
  texture(ctx, plan, paperGrain(), p)
  const edge = Math.max(1, Math.round(unit * .0016))
  ctx.fillStyle = 'rgb(0 0 0 / .16)'
  if (!scene.bare) for (const q of plan.photos) ctx.fillRect(q.x - edge, q.y - edge, q.w + edge * 2, q.h + edge * 2)
}
/** 纸纹随成品大小缩放，预览和成品看起来一样。 */
function texture(ctx, plan, image, box) {
  const tile = Math.max(plan.width, plan.height) / 3, fill = ctx.createPattern(image, 'repeat')
  // App 从左下角铺起
  fill.setTransform(new DOMMatrix([tile / 1024, 0, 0, tile / 1024, 0, plan.height]))
  ctx.save(); ctx.globalCompositeOperation = 'multiply'; ctx.imageSmoothingQuality = 'high'; ctx.fillStyle = fill; ctx.fillRect(box.x, box.y, box.w, box.h); ctx.restore()
}

// ── 棉纸上的压印
/** 棉纸上没压在照片上的字，都压出凹凸；选“无色”的不用墨。 */
export const pressedOn = (plan, look, box) => { if (look.style !== 'emboss' || !box) return false; const b = bounds(box), p = plan.photo; return !(b.x < p.x + p.w && b.x + b.w > p.x && b.y < p.y + p.h && b.y + b.h > p.y) }
const inkOf = ink => Array.isArray(ink) ? ink : ink === 'black' ? readable(1) : ink === 'white' ? gray(1) : null
/** 要压的每一行：占的范围，墨的颜色，和画法（原点在成品左上角）。 */
export function marks(plan, look, text) {
  if (look.style !== 'emboss') return []
  const list = [], width = plan.width, add = (text, at, size, space) => {
    if (!text) return
    if (look.stampFont === 'script') space = 0
    const wide = line(text, look.stampFont, size, space).width, k = Math.min(1, width * .84 / wide), w = wide * k, s = size * k
    list.push({ area: { x: at.x - w / 2 - size / 2, y: at.y - size, w: w + size, h: size * 2 }, ink: inkOf(look.stampInk), draw: ctx => { ctx.save(); ctx.translate(at.x, at.y); write(ctx, text, look.stampFont, s, null, space); ctx.restore() } })
  }
  add(text.name, plan.stampHome, width * .03 * look.stampSize, .28); add(text.stamp, plan.captionHome, width * .015 * look.stampLineSize, .23)
  for (const kind of ['caption', 'note']) { const box = plan[kind]; if (text[kind] && pressedOn(plan, look, box)) { const b = bounds(box), s = box.size; list.push({ area: { x: b.x - s, y: b.y - s, w: b.w + 2 * s, h: b.h + 2 * s }, ink: inkOf(look[kind + 'Ink']), draw: ctx => { ctx.save(); ctx.translate(box.x, box.y); write(ctx, text[kind], look[kind + 'Font'], s); ctx.restore() } }) } }
  return list
}
function stamp({ ctx, scene }, plan, look) {
  const k = Math.min(1, Math.hypot(scene.base[0], scene.base[1])), W = plan.width * k, H = plan.height * k
  // 算一次留着，导出时一条一条地画不用重算
  if (scene.kept.pressed?.k !== k) scene.kept.pressed = { k, list: marks(plan, look, scene.text).map(({ area: a, ink, draw }) => {
    const pad = W * .008, x = Math.max(0, Math.floor(a.x * k - pad)), y = Math.max(0, Math.floor(a.y * k - pad)), r = Math.min(W, Math.ceil((a.x + a.w) * k + pad)), b = Math.min(H, Math.ceil((a.y + a.h) * k + pad))
    if (r <= x || b <= y) return null
    const mask = canvas(r - x, b - y), m = mask.getContext('2d', { willReadFrequently: true })
    m.fillStyle = '#000'; m.fillRect(0, 0, mask.width, mask.height); m.fillStyle = '#fff'; m.translate(-x, -y); m.scale(k, k); draw(m); m.setTransform(1, 0, 0, 1, 0, 0)
    return { x, y, image: press(mask, W, .93 * luminance(look.color), ink, ink && scene.convert(ink)) }
  }).filter(Boolean) }
  for (const { x, y, image } of scene.kept.pressed.list) ctx.drawImage(image, x / k, y / k, image.width / k, image.height / k)
}

// ── 幻灯片投在墙上
function projected(plan, look, scene) {
  const key = scene.bare ? 'dark' : 'lit'
  if (scene.kept[key]) return scene.kept[key]
  // 预览只画屏幕上看得见的大小
  const k = Math.min(1, (scene.fine ? 1400 : scene.room ?? 840) / Math.max(plan.width, plan.height)), c = canvas(Math.max(2, Math.floor(plan.width * k)), Math.max(2, Math.floor(plan.height * k))), ctx = c.getContext('2d', { willReadFrequently: true, ...(scene.wide ? { colorSpace: 'display-p3' } : {}) })
  wall(ctx, plan, scene.wide ? ownNumbers(look.color) : scene.convert(look.color), scene.view, !scene.bare)
  return scene.kept[key] = c
}
/** 一个 sRGB 颜色在 Display P3 里是什么数。 */
function ownNumbers(color) {
  const ctx = canvas(1, 1).getContext('2d', { colorSpace: 'display-p3', willReadFrequently: true })
  ctx.fillStyle = `rgb(${color.map(v => v * 255).join(' ')})`; ctx.fillRect(0, 0, 1, 1)
  return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map(v => v / 255)
}

// ── 胶片：齿孔真的打穿，尺寸按 135 胶片。竖的整条转 90°
let gloss
function sideGloss(dark) {
  gloss ??= {}
  return gloss[dark] ??= (() => {
    // 横着：左边一道亮，右边渐暗；往照片那边慢慢淡掉
    const w = 512, h = 64, c = canvas(w, h), ctx = c.getContext('2d'), image = ctx.createImageData(w, h), shine = dark ? .085 : .16, deep = dark ? .3 : .1
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const t = (x + .5) / w, v = (y + .5) / h, keep = v < .45 ? 1 : (1 - v) / .55, at = (y * w + x) * 4, light = t < .5
      const alpha = light ? (t < .25 ? shine * (.35 + .4 * t / .25) : shine * .75 * (1 - (t - .25) / .25)) : deep * (t - .5) / .5
      image.data[at] = light ? 255 : 0; image.data[at + 1] = light ? 250 : 0; image.data[at + 2] = light ? 242 : 0; image.data[at + 3] = Math.round(255 * alpha * keep + (Math.sin(x * 12.9 + y * 78.2) * 43758.5 % 1) * .5)
    }
    ctx.putImageData(image, 0, 0)
    return c
  })()
}

function film({ ctx, css, shadow, scene }, plan, look) {
  const s = plan.strip, up = plan.turned, length = up ? s.h : s.w, across = up ? s.w : s.h, mm = Math.min(plan.photo.w, plan.photo.h) / 24
  const paper = scene.undeveloped ? FILM_BASE : look.film, dark = bright(paper) < .4, ink = filmInk(paper), white = a => `rgb(255 250 242 / ${a})`, black = a => `rgb(0 0 0 / ${a})`
  ctx.save()
  if (up) { ctx.translate(s.x, s.y + s.h); ctx.rotate(-Math.PI / 2) } else ctx.translate(s.x, s.y)
  const holes = holesOf(mm, length, across), body = new Path2D()
  body.rect(0, 0, length, across); body.addPath(holes)
  // 灯在左上：影子落在右下，也落进孔里
  for (const [away, blur, alpha] of [[.40, .95, .26], [.14, .20, .34]]) { ctx.save(); shadow(mm * away * .75, mm * away, mm * blur, black(alpha)); ctx.fillStyle = css(paper); ctx.fill(body, 'evenodd'); ctx.restore() }

  ctx.save(); ctx.clip(body, 'evenodd')
  const wash = (stops, y0, y1) => { const g = ctx.createLinearGradient(0, y0, 0, y1); for (const [at, color] of stops) g.addColorStop(at, color); ctx.fillStyle = g; ctx.fillRect(0, Math.min(y0, y1), length, Math.abs(y1 - y0)) }
  const shine = dark ? .085 : .16
  wash([[0, white(shine * .3)], [.35, white(shine)], [1, white(0)]], 0, mm * 5.5)
  wash([[0, white(shine * .5)], [.5, white(shine * .55)], [1, white(0)]], across, across - mm * 5.5)
  ctx.imageSmoothingEnabled = true
  ctx.drawImage(sideGloss(dark), 0, 0, length, mm * 5.3)
  ctx.save(); ctx.translate(0, across); ctx.scale(1, -1); ctx.drawImage(sideGloss(dark), 0, 0, length, mm * 5.3); ctx.restore()
  // 齿轮和压片板磨出的细痕
  ctx.lineWidth = Math.max(.5, mm * .022);
  [2.35, 3.1, 3.32, 4.35, 5.02].forEach((y, i) => { ctx.strokeStyle = white([.05, .1, .06, .08, .05][i]); for (const v of [mm * (y + .12), across - mm * y]) { ctx.beginPath(); ctx.moveTo(0, v); ctx.lineTo(length, v - mm * .03); ctx.stroke() } })
  // 冲孔的断面：朝灯的那边亮，背灯的那边暗
  const lx = up ? -mm * .03 : mm * .022, ly = up ? mm * .022 : mm * .03
  ctx.lineWidth = mm * .05
  for (const [side, color] of [[1, white(dark ? .34 : .55)], [-1, black(.4)]]) {
    ctx.strokeStyle = color
    ctx.save(); ctx.translate(lx * side, ly * side); ctx.stroke(holes); ctx.restore()
    ctx.save(); ctx.translate(-lx * side, -ly * side); ctx.strokeRect(0, 0, length, across); ctx.restore()
  }
  ctx.restore()

  // 片边的编号、一行字和条码，都是曝光印上去的，边上有一点晕
  ctx.beginPath(); ctx.rect(0, 0, length, Math.floor(mm * 2)); ctx.clip()
  ctx.fillStyle = css(ink)
  const glow = css(ink, dark ? .55 : .15), print = (text, share, width) => {
    const room = length * width * .94, size = mm * 1.2 * Math.min(1, room / measure(text, look.filmFont, mm * 1.2)), wave = i => { const v = Math.sin(i * 12.9898 + 4.1) * 43758.5453; return .76 + .24 * (v - Math.floor(v)) }
    ctx.save(); ctx.translate(length * share, mm); shadow(0, 0, mm * .28, glow); write(ctx, text, look.filmFont, size, look.filmFont === 'film' ? wave : null)
    if (look.filmFont === 'film') { ctx.globalAlpha = .5; shadow(0, 0, size * .09, css(ink, .8)); write(ctx, text, 'film', size, wave) }
    ctx.restore()
  }
  if (look.filmNumber) {
    const n = (scene.number - 1) % 36 + 1
    print(String(n), .18, .12); print(ARROW + ' ' + n + 'A', .75, .18)
    const bar = mm * .32, code = 0b10110100110100110 ^ n * 37, start = length * .865
    ctx.save(); shadow(0, 0, mm * .28, glow)
    for (let i = 0; i < Math.floor((length - start) / bar); i++) { const x = start + i * bar; if (i % 2 === 0 || i < 3) ctx.fillRect(x, mm * .62, bar, mm * .36); if (i < 1 || code >> i % 17 & 1) ctx.fillRect(x, mm * 1.06, bar, mm * .36) }
    ctx.restore()
  }
  if (look.filmText.trim()) print(look.filmText, look.filmNumber ? .45 : .5, look.filmNumber ? .42 : .9)
  ctx.restore()
}

/** 只有齿孔，白的，底是黑的；灯箱的动态用。 */
export function punch(ctx, plan) {
  const s = plan.strip, up = plan.turned, length = up ? s.h : s.w, across = up ? s.w : s.h, mm = Math.min(plan.photo.w, plan.photo.h) / 24
  ctx.save(); if (up) { ctx.translate(s.x, s.y + s.h); ctx.rotate(-Math.PI / 2) } else ctx.translate(s.x, s.y)
  ctx.fillStyle = '#fff'; ctx.fill(holesOf(mm, length, across)); ctx.restore()
}
function holesOf(mm, length, across) {
  const pitch = mm * 4.75, w = mm * 1.98, h = mm * 2.8, count = Math.max(1, Math.floor((length + pitch - w - mm * 1.2) / pitch)), spare = length - (count - 1) * pitch - w, holes = new Path2D()
  for (let i = 0; i < count; i++) for (const y of [mm * 2, across - mm * 2 - h]) holes.roundRect(spare * .4 + i * pitch, y, w, h, mm * .5)
  return holes
}

/** 封面上的字：自动时，黑封面上是浅灰，浅封面上是深灰。 */
export function coverInk(look) {
  const own = look.coverInk === 'black' ? gray(0) : look.coverInk === 'white' ? gray(1) : look.coverInk
  if (Array.isArray(own)) return own
  const b = bright(look.cover)
  return gray(b > .5 ? .4 * (b - .5) : Math.min(1, .6926 + 1.93 * Math.max(0, b - .1405)))
}
export const COVER_LINE = '25\u00b0C   \u00b7   PEEL FROM THE CORNER'
/** 撕拉片封面上的两行字，白字黑底，画满 `ctx` 那么大。太长时缩到放得下。 */
export function coverWords(ctx, look) {
  const { width: w, height: h } = ctx.canvas, script = look.coverFont === 'script', small = script ? .0185 : .0125, below = script && look.coverLine === COVER_LINE ? '25\u00b0C   \u00b7   Peel from the corner' : look.coverLine
  const set = (text, thin, base, space, scale) => { const f = script ? 0 : space / base, size = w * base * scale, k = Math.min(1, w * .84 / line(text, look.coverFont, size, f, thin).width); return { text, thin, f, size: size * k } }
  // 大字用现代体时取细的那种，才是原来封面的样子
  const title = set(look.coverTitle, look.coverFont === 'helvetica', .052, .002, look.coverSize), under = set(below, false, small, .0034, look.coverLineSize), room = (look.coverTitle ? Math.max(0, title.size - w * .052) * .26 : 0) + Math.max(0, under.size - w * small) * .8
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#fff'
  for (const [{ text, thin, f, size }, y] of [[title, h * .5], [under, h * .555 + room]]) if (text.trim()) { ctx.save(); ctx.translate(w / 2, y - line(text, look.coverFont, size, f, thin).cap / 2); write(ctx, text, look.coverFont, size, null, f, thin); ctx.restore() }
}

// ── 模糊渐隐：在小图上算好再放大，边框处按镜像取照片的颜色，向外淡成底色
function fade(plan, look, scene) {
  const k = Math.min(1, 900 / Math.max(plan.width, plan.height)), w = Math.max(2, Math.round(plan.width * k)), h = Math.max(2, Math.round(plan.height * k)), p = plan.photo
  const small = canvas(w, h), space = scene.wide ? { colorSpace: 'display-p3' } : {}, ctx = small.getContext('2d', { willReadFrequently: true, ...space })
  ctx.fillStyle = `rgb(${scene.convert(look.color).map(v => (v * 255).toFixed(1)).join(' ')})`; ctx.fillRect(0, 0, 1, 1)
  const border = ctx.getImageData(0, 0, 1, 1).data
  ctx.imageSmoothingQuality = 'high'; ctx.drawImage(scene.view, 0, 0, w, h)
  const image = ctx.getImageData(0, 0, w, h), { data } = image, left = p.x * k, top = p.y * k, right = left + p.w * k, low = top + p.h * k
  const mirror = (n, from, size, whole) => Array.from({ length: n }, (_, i) => { let t = Math.abs((i + .5 - from) / size % 2); if (t > 1) t = 2 - t; return Math.min(whole - 1, Math.floor(t * whole)) })
  const columns = mirror(w, left, right - left, w), rows = mirror(h, top, low - top, h), radius = Math.max(2, Math.floor(Math.min(w, h) * .022)), planes = [0, 1, 2].map(c => { const a = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a[y * w + x] = data[(rows[y] * w + columns[x]) * 4 + c]; return a })
  for (const plane of planes) blur(plane, w, h, radius, 3)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const px = x + .5, py = y + .5, dx = px < left ? (left - px) / left : px > right ? (px - right) / (w - right) : 0, dy = py < top ? (top - py) / top : py > low ? (py - low) / (h - low) : 0
    const t = Math.min(1, Math.hypot(dx, dy)), alpha = 1 - t * t * (3 - 2 * t), at = y * w + x
    for (let c = 0; c < 3; c++) data[at * 4 + c] = Math.round(border[c] + (planes[c][at] - border[c]) * alpha)
  }
  ctx.putImageData(image, 0, 0)
  return small
}

// ── 从照片里挑颜色
function pixels(view, w, h) {
  const c = canvas(w, h), ctx = c.getContext('2d', { willReadFrequently: true })
  ctx.imageSmoothingQuality = 'high'; ctx.drawImage(view, 0, 0, c.width, c.height)
  return ctx.getImageData(0, 0, c.width, c.height).data
}
export function palette(view, count = 4) {
  const data = pixels(view, 64, 64), bins = new Map(), apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  for (let i = 0; i < data.length; i += 4) { const key = data[i] >> 4 << 8 | data[i + 1] >> 4 << 4 | data[i + 2] >> 4, b = bins.get(key) ?? [0, 0, 0, 0]; b[0] += data[i]; b[1] += data[i + 1]; b[2] += data[i + 2]; b[3]++; bins.set(key, b) }
  const piles = [...bins.values()].map(b => ({ color: b.slice(0, 3).map(v => v / b[3] / 255), share: b[3] })), chosen = []
  while (chosen.length < count) {
    const score = p => { const near = Math.min(1, ...chosen.map(c => apart(c, p.color))); return near < .12 ? 0 : Math.sqrt(p.share) * near }, best = piles.reduce((a, p) => score(p) > score(a) ? p : a)
    if (score(best) <= 0) break
    chosen.push(best.color)
  }
  return chosen.sort((a, b) => bright(b) - bright(a))
}

function oklab(c) {
  const [r, g, b] = c.map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4), l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b)
  return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s]
}
/** 给蒙德里安的色块挑三种：又鲜、又多、又分得开。 */
export function blockColors(view) {
  const k = Math.min(1, 256 / Math.max(view.width, view.height)), data = pixels(view, view.width * k, view.height * k), bins = new Map(), total = data.length / 4, chroma = o => Math.hypot(o[1], o[2]), apart = (a, b) => Math.hypot((a[0] - b[0]) * .6, a[1] - b[1], a[2] - b[2])
  for (let i = 0; i < data.length; i += 4) {
    const c = [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255], o = oklab(c), key = [Math.round(o[0] * 10), Math.round(o[1] * 25), Math.round(o[2] * 25)].join(), weight = .01 + chroma(o), b = bins.get(key) ?? [0, 0, 0, 0, 0]
    for (let n = 0; n < 3; n++) b[n] += c[n] * weight
    b[3] += weight; b[4]++; bins.set(key, b)
  }
  const piles = [...bins.values()].map(b => { const color = b.slice(0, 3).map(v => v / b[3]); return { color, look: oklab(color), share: b[4] / total } }).filter(p => p.look[0] >= .36 && p.look[0] <= .9 && p.share > .0012).sort((a, b) => b.share - a.share), chosen = []
  while (chosen.length < 3 && piles.length) {
    const score = p => { const near = chosen.length ? Math.min(...chosen.map(c => apart(c.look, p.look))) : .2; return near < .05 ? 0 : p.share ** .22 * (.02 + chroma(p.look)) * Math.min(near, .25) }, best = piles.reduce((a, p) => score(p) > score(a) ? p : a)
    if (score(best) <= 0) break
    chosen.push(best)
  }
  for (const v of [.55, .78, .36]) { const look = oklab(gray(v)); if (chosen.length < 3 && chosen.every(c => apart(c.look, look) > .05)) chosen.push({ color: gray(v), look }) }
  return chosen.map(c => c.color)
}
