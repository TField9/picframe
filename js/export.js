// 导出：照片用原尺寸，能照搬的逐格照搬；动态长边 1920，高清 2880。
import { compose, bounds, noGrid, COLLAGES } from './layout.js'
import { writeJPEG } from './jpeg.js'
import { canvas, fullPixels, head, p3Profile, describePNG } from './photo.js'
import { draw, words, inks, measure, wording, blockColors, backFor, loadBack, loadInstant, marks, punch, coverWords, coverInk, FILM_BASE, LINE } from './draw.js'
import { stage, motionOf, landings, dropTimes, waterDrops, light, FPS } from './motion.js'
import { bloom, SPEED } from './bloom.js'
import { soundFor } from './sound.js'
import { encodeVideo, encodeAudio, writeMovie } from './movie.js'

const rest = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r() }; c.port2.postMessage(0) })

/** 预览用的一套：排版、字、颜色。照片用小图，颜色交给浏览器管。`photos` 的第一张是主图，拼图才用得到后面的。 */
export function prepare(photos, look, number) {
  const [photo] = photos, used = COLLAGES.includes(look.style) ? photos : [photo], text = wording(look, photo.shot), plan = compose(look, photo.width, photo.height, { grid: used.length > 1 ? noGrid : photo.grid, text, measure, sizes: used.map(p => ({ w: p.width, h: p.height })) })
  const scene = { convert: c => c, view: photo.view, wide: used.some(p => p.wide), text, number, kept: {}, blocks: photo.blocks ??= blockColors(photo.view), photo: ctx => { ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; plan.photos.forEach((b, i) => ctx.drawImage(used[i].view, b.x, b.y, b.w, b.h)) } }
  scene.inks = inks(plan, look, scene)
  return { plan, look, scene }
}
export function paint(target, { plan, look, scene }, more = {}) {
  const kx = target.width / plan.width, ky = target.height / plan.height, ctx = target.getContext('2d', scene.wide && !more.plain ? { colorSpace: 'display-p3' } : {})
  ctx.setTransform(kx, 0, 0, ky, 0, 0)
  draw(ctx, plan, look, { ...scene, base: [kx, 0, 0, ky], ...more })
}

// 各种存放方向：成品坐标 → 文件里的坐标
const turns = (o, w, h) => ({ 1: [1, 0, 0, 1, 0, 0], 2: [-1, 0, 0, 1, w, 0], 3: [-1, 0, 0, -1, w, h], 4: [1, 0, 0, -1, 0, h], 5: [0, 1, 1, 0, 0, 0], 6: [0, -1, 1, 0, 0, w], 7: [0, -1, -1, 0, h, w], 8: [0, 1, -1, 0, h, 0] })[o]

/** Chrome 自带的缩小够清楚；Safari 的发软，自己来。 */
const crisp = !!globalThis.chrome
/** 每一格取周围哪几格、各占多少（Lanczos，三圈）。 */
function taps(from, to) {
  const k = from / to, reach = Math.ceil(3 * Math.max(k, 1)), n = reach * 2, start = new Int32Array(to), weights = new Float32Array(to * n), wave = x => x === 0 ? 1 : Math.abs(x) >= 3 ? 0 : 3 * Math.sin(Math.PI * x) * Math.sin(Math.PI * x / 3) / (Math.PI * x) ** 2
  for (let i = 0; i < to; i++) {
    const at = (i + .5) * k - .5, first = Math.floor(at) - reach + 1; let sum = 0
    start[i] = first
    for (let j = 0; j < n; j++) sum += weights[i * n + j] = wave((first + j - at) / Math.max(k, 1))
    for (let j = 0; j < n; j++) weights[i * n + j] /= sum
  }
  return { n, start, weights }
}
/** 把 `image`（原来 sw × sh）缩成 w × h 后，取其中 top 起的 rows 行。 */
function shrunk(image, sw, sh, w, h, top, rows, options, across, down) {
  const low = Math.max(0, down.start[top]), high = Math.min(sh, down.start[top + rows - 1] + down.n), count = high - low, source = canvas(sw, count), c = source.getContext('2d', { willReadFrequently: true, ...options })
  c.drawImage(image, 0, -low, sw, sh)
  const { data } = c.getImageData(0, 0, sw, count), wide = new Float32Array(w * count * 3), out = canvas(w, rows), ctx = out.getContext('2d', options), result = ctx.createImageData(w, rows), to = result.data, sum = new Float32Array(w * 3)
  source.width = 1
  for (let y = 0; y < count; y++) for (let x = 0, at = y * w * 3; x < w; x++, at += 3) {
    let r = 0, g = 0, b = 0
    for (let j = 0, q = x * across.n, i = across.start[x]; j < across.n; j++, q++, i++) { const p = (y * sw + (i < 0 ? 0 : i >= sw ? sw - 1 : i)) * 4, k = across.weights[q]; r += data[p] * k; g += data[p + 1] * k; b += data[p + 2] * k }
    wide[at] = r; wide[at + 1] = g; wide[at + 2] = b
  }
  for (let y = 0; y < rows; y++) {
    sum.fill(0)
    for (let j = 0; j < down.n; j++) { const i = Math.min(Math.max(down.start[top + y] + j, 0), sh - 1) - low, k = down.weights[(top + y) * down.n + j]; for (let x = 0, p = i * w * 3; x < w * 3; x++, p++) sum[x] += wide[p] * k }
    for (let x = 0, p = y * w * 4, q = 0; x < w; x++, p += 4, q += 3) { to[p] = sum[q]; to[p + 1] = sum[q + 1]; to[p + 2] = sum[q + 2]; to[p + 3] = 255 }
  }
  ctx.putImageData(result, 0, 0)
  return out
}

/** 拼图里的照片：画到哪一张才解开哪一张，画过去就放掉。横着切成几条，手机上单张画布不能太大。 */
function lazy(photos, plan, options) {
  const held = new Map(), drop = i => { for (const c of held.get(i) ?? []) c.image.width = 1; held.delete(i) }
  return {
    async reach(y, h) {
      for (const [i, b] of plan.photos.entries()) {
        const seen = b.y < y + h && b.y + b.h > y
        if (!seen) { drop(i); continue }
        if (held.has(i)) continue
        const image = await fullPixels({ ...photos[i], jpeg: null }), list = [], { width: sw, height: sh } = photos[i], own = !crisp && (sw !== b.w || sh !== b.h), across = own && taps(sw, b.w), down = own && taps(sh, b.h)
        if (own) for (let top = 0; top < b.h; top += 512) { list.push({ image: shrunk(image, sw, sh, b.w, b.h, top, Math.min(512, b.h - top), options, across, down), x: b.x, y: b.y + top }); await rest() }
        else for (let top = 0; top < b.h; top += 2048) { const c = canvas(b.w, Math.min(2048, b.h - top)), ctx = c.getContext('2d', options); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(image, 0, -top, b.w, b.h); list.push({ image: c, x: b.x, y: b.y + top }) }
        image.src = ''; held.set(i, list)
      }
    },
    draw(ctx) { ctx.imageSmoothingEnabled = false; for (const list of held.values()) for (const c of list) ctx.drawImage(c.image, c.x, c.y) },
    close() { for (const i of [...held.keys()]) drop(i) },
  }
}

/** 做一张照片，返回 { blob, type }。 */
export async function makePhoto(photos, look, number, { onProgress } = {}) {
  await loadBack(look.style)
  // 拼图要整张重新压缩，文件里别的信息用第一张的
  const several = COLLAGES.includes(look.style), photo = several ? { ...photos[0], jpeg: null, grid: noGrid, convert: c => c, wide: photos.some(p => p.wide) } : photos[0]
  const ready = prepare(several ? photos : [photo], look, number), { plan } = ready, { jpeg } = photo, o = jpeg ? photo.orientation : 1, turned = o >= 5
  const width = turned ? plan.height : plan.width, height = turned ? plan.width : plan.height, m = turns(o, plan.width, plan.height), p = plan.photo
  if (Math.max(width, height) > 65000) throw new Error('成品太大，JPG 放不下')
  const flip = b => { const xs = [b.x, b.x + b.w], ys = [b.y, b.y + b.h], q = xs.flatMap(x => ys.map(y => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]])), x = Math.min(...q.map(v => v[0])), y = Math.min(...q.map(v => v[1])); return { x, y, w: Math.max(...q.map(v => v[0])) - x, h: Math.max(...q.map(v => v[1])) - y } }
  const at = flip(p)
  // 只有照片边上不满一格的、压着字的那些格子才用得到原图的像素；用不到就不解开，省内存
  let image = null
  const boxes = [plan.caption, plan.note].filter(Boolean).map(b => { const c = flip(bounds(b)), pad = b.size; return { x: Math.max(0, Math.floor(c.x - pad)), y: Math.max(0, Math.floor(c.y - pad)), r: Math.min(width, Math.ceil(c.x + c.w + pad)), b: Math.min(height, Math.ceil(c.y + c.h + pad)) } })
  const needsPixels = !several && (!jpeg || at.w % jpeg.cell.w || at.h % jpeg.cell.h || boxes.some(b => b.x < at.x + at.w && b.r > at.x && b.y < at.y + at.h && b.b > at.y))
  if (needsPixels) image = await fullPixels(photo)
  const scene = { ...ready.scene, convert: photo.convert, base: m, kept: {}, fine: true, photo: null }
  const options = photo.wide && !jpeg ? { colorSpace: 'display-p3' } : {}
  const pages = several ? lazy(photos, plan, options) : null
  /** 从原图缩一张小的，已经转正。 */
  const shrink = async (w, h) => { image ??= await fullPixels(photo); const small = canvas(w, h), c = small.getContext('2d', options), n = turns(o, photo.width, photo.height), back = new DOMMatrix(n).inverse(); c.imageSmoothingQuality = 'high'; c.scale(small.width / photo.width, small.height / photo.height); c.transform(back.a, back.b, back.c, back.d, back.e, back.f); c.drawImage(image, 0, 0); return small }
  if (plan.camera) {
    const plain = [[1, 0, 0], [0, .5, 0], [.2, .4, .9]].every(c => photo.convert(c).every((v, i) => Math.abs(v - c[i]) < .003))
    scene.view = await shrink(plan.screen.w, plan.screen.h); scene.back = await backFor(look.style, plan.camera, jpeg && !plain ? photo.convert : null, options)
  }
  if (jpeg) {
    // 颜色按照片自己的数来画：小图也取没换算过的
    scene.wide = false
    if (look.style === 'fade' || look.style === 'slide') { const k = Math.min(1, 1200 / Math.max(photo.width, photo.height)); scene.view = await shrink(photo.width * k, photo.height * k) }
  }
  const scenery = (ctx, y) => {
    ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5] - y)
    draw(ctx, plan, look, { ...scene, photo: ctx => { if (pages) return pages.draw(ctx); if (!image) return; ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, -y); ctx.imageSmoothingEnabled = false; ctx.drawImage(image, at.x, at.y); ctx.restore() } })
  }
  if (photo.isPNG) {
    // PNG 仍存 PNG；太大、浏览器放不下时改存最高质量的 JPG
    const whole = canvas(width, height), ctx = whole.getContext('2d', options)
    await pages?.reach(0, height)
    if (ctx) scenery(ctx, 0)
    const blob = await new Promise(r => { try { whole.toBlob(r, 'image/png') } catch { r(null) } }), real = ctx && ctx.getImageData(width - 1, height - 1, 1, 1).data[3]
    whole.width = whole.height = 1; if (blob && real) pages?.close()
    if (blob && real) return { blob: new Blob([describePNG(new Uint8Array(await blob.arrayBuffer()), photo, width, height)], { type: 'image/png' }), type: 'png', width: plan.width, height: plan.height }
  }
  // 字盖住了哪些格子，别的照搬
  const cells = new Set(), cell = jpeg?.cell ?? { w: 8, h: 8 }
  for (const b of jpeg ? boxes : []) {
    const w = b.r - b.x, h = b.b - b.y
    if (w <= 0 || h <= 0) continue
    const c = canvas(w, h), ctx = c.getContext('2d', { willReadFrequently: true })
    ctx.setTransform(m[0], m[1], m[2], m[3], m[4] - b.x, m[5] - b.y); words(ctx, plan, look, scene, v => `rgb(${v.map(n => n * 255).join(' ')})`)
    const { data } = ctx.getImageData(0, 0, w, h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3]) { cells.add(Math.floor((b.y + y) / cell.h) * 65536 + Math.floor((b.x + x) / cell.w)); x += cell.w - 1 - (b.x + x) % cell.w }
  }
  const strip = canvas(width, 256), ctx = strip.getContext('2d', { willReadFrequently: true, ...options })
  const pieces = await writeJPEG({ width, height, photo: jpeg, x: at.x, y: at.y, covered: (c, r) => cells.has(r * 65536 + c), async rows(y, h) { await pages?.reach(y, h); ctx.save(); scenery(ctx, y); ctx.restore(); return ctx.getImageData(0, 0, width, h) }, onProgress })
  strip.width = 1; pages?.close(); if (image) image.src = ''
  const top = head(photo, width, height, options.colorSpace ? p3Profile() : null)
  return { blob: new Blob([top, ...pieces], { type: 'image/jpeg' }), type: 'jpg', width: plan.width, height: plan.height }
}

/** 相机图、SX-70 的图，用到才读。 */
export const loadArt = look => Promise.all([loadBack(look.style), motionOf(look) === 'eject' ? loadInstant() : null])

/** 动态的画面，预览和导出共用。`long` 是长边。先要等 loadArt。 */
export function motionStage(photos, look, number, long = 1920) {
  const id = motionOf(look), ready = prepare(photos, look, number), { plan } = ready, k = Math.min(1, long / Math.max(plan.width, plan.height)), width = Math.round(plan.width * k / 2) * 2, height = Math.round(plan.height * k / 2) * 2, kx = width / plan.width, ky = height / plan.height
  const fit = b => b ? [b.x * kx, b.y * ky, b.w * kx, b.h * ky] : [0, 0, 0, 0], sheet = (more, w = width, h = height) => { const c = canvas(w, h); if (typeof more === 'function') { const ctx = c.getContext('2d'); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height); more(ctx) } else paint(c, ready, { plain: true, ...more }); return c }
  const done = sheet({}), box = fit(plan.photo), piece = canvas(box[2], box[3]), pen = piece.getContext('2d')
  // 显影和投影时，照片上的字跟着一起出来，所以从成品里取；相机屏幕里是没印字的照片
  pen.imageSmoothingQuality = 'high'
  if (id === 'shutter') pen.drawImage(photos[0].view, 0, 0, piece.width, piece.height); else pen.drawImage(done, ...box, 0, 0, piece.width, piece.height)
  const parts = { done, photo: piece, u: { photo: box, paper: fit(plan.paper), screen: fit(plan.screen), strip: fit(plan.strip), camera: fit(plan.camera), color: light(look.color) } }, { u } = parts
  if (['wash', 'projector', 'advance', 'lay'].includes(id)) parts.more = sheet({ bare: true })
  if (id === 'eject') parts.more = instant(u, width, height)
  if (id === 'peel') Object.assign(parts, coverParts(look, u.paper)), Object.assign(u, parts.cover), delete parts.cover
  if (id === 'negative') { parts.more = sheet({ undeveloped: true }); parts.sway = 1; parts.boxes = waterDrops(width, height); u.extra = light(FILM_BASE) }
  if (id === 'darkroom') parts.sway = 2
  if (id === 'lightbox') parts.more = sheet(ctx => { ctx.scale(kx, ky); punch(ctx, plan) })
  if (id === 'shutter') parts.more = sheet(ctx => { const b = plan.caption && fit(bounds(plan.caption)); if (b) { ctx.fillStyle = '#fff'; ctx.fillRect(0, b[1] - 4, width, b[3] + 8) } })
  if (id === 'wash') { parts.bloom = bloom(plan.photo.w, plan.photo.h); u.extra = [SPEED, 0, 0, 0] }
  if (id === 'emboss') {
    // 开头是还没压字的纸；铜版比字大一圈
    const list = marks(plan, look, ready.scene.text)
    parts.photo = sheet({ unpressed: true }); parts.more = sheet(ctx => { ctx.fillStyle = '#fff'; ctx.scale(kx, ky); for (const m of list) m.draw(ctx) })
    if (list.length) {
      const a = list.map(m => fit(m.area)), x = Math.max(0, Math.min(...a.map(b => b[0]))), y = Math.max(0, Math.min(...a.map(b => b[1]))), r = Math.min(width, Math.max(...a.map(b => b[0] + b[2]))), b = Math.min(height, Math.max(...a.map(b => b[1] + b[3])))
      u.strip = [x - .045 * width, y - .022 * width, r - x + .09 * width, b - y + .044 * width]
    }
  }
  if (id === 'lay') { const { first, step, fall } = landings(plan.photos.length); parts.boxes = plan.photos.map(fit); u.extra = [plan.photos.length, first, step, fall] }
  if (id === 'blocks') { const lands = dropTimes(plan.tiles), at = plan.tiles.findIndex(t => t.paint === null); parts.boxes = [...plan.tiles.map(t => fit(t).map(Math.round)), ...lands.map(t => [t, 0, 0, 0])]; u.color = light(LINE); u.extra = [lands.length, 11.3, at, lands[at]] }
  // 横竖不同的照片，都放进主图那一块里，不裁切
  if (id === 'advance') parts.slides = [...photos.slice(1).map(p => { const k = Math.min(box[2] / p.width, box[3] / p.height), w = p.width * k, h = p.height * k, image = canvas(w, h), c = image.getContext('2d'); c.imageSmoothingQuality = 'high'; c.drawImage(p.view, 0, 0, image.width, image.height); return { image, box: { x: box[0] + (box[2] - w) / 2, y: box[1] + (box[3] - h) / 2, w, h } } }), { main: true, box: { x: box[0], y: box[1], w: box[2], h: box[3] } }]
  return Object.assign(stage(id, parts), { plan, paper: u.paper })
}
/** 撕拉片的封面：改颜色和字时只换这几样，不用整段重搭。 */
export function coverParts(look, paper) {
  const more = canvas(paper[2], paper[3])
  coverWords(more.getContext('2d'), look)
  return { more, cover: { color: light(look.cover), extra: light(coverInk(look)) } }
}
/** SX-70 放在哪儿：出片口正好在相纸最后的上沿，和相纸一样宽。数字从图上量出。 */
function instant(u, width, height) {
  const [x, y, w] = u.paper, k = w / 1440, body = { x: x + w / 2 - 805 * k, y: y - 1592 * k, w: 1610 * k, h: 2000 * k }, spare = .16
  u.screen = [body.x, body.y, body.w, body.h]; u.camera = [body.x - body.w * spare, body.y - body.w * spare, body.w * (1 + 2 * spare), body.h + body.w * 2 * spare]
  // 开头整台相机都在画面里；最后往上拿走，影子也不留下
  u.extra = [y, body.y + body.h + body.w * .12, Math.min(1, .84 * height / body.h, .9 * width / body.w), body.y + body.h / 2]
  const wide = Math.round(Math.min(body.w, 1610)), high = Math.round(wide * body.h / body.w), edge = Math.round(wide * spare), c = canvas(wide + edge * 2, high + edge * 2), ctx = c.getContext('2d')
  ctx.imageSmoothingQuality = 'high'; ctx.drawImage(loadInstant.image, edge, edge, wide, high)
  return c
}
export const sound = (photos, look, plan) => soundFor(motionOf(look), look.style, plan, photos.length)

/** 视频的三档画质：长边多少像素，每秒最多多少比特。2880 是 H.264 5.1 级放得下正方形画面的最大尺寸。
 * 码率只是上限：暗的、平滑的画面用不了那么多，再加也不会更清楚，所以高清靠加大尺寸，并改用 HEVC。 */
export const QUALITY = { small: { long: 1920, bitrate: 4e6 }, normal: { long: 1920, bitrate: 8e6 }, high: { long: 2880, bitrate: 24e6, hevc: true } }
/** 做一段动态，MP4。设备做不了大尺寸时，改做标准尺寸。 */
export async function makeMovie(photos, look, number, { quality = 'normal', onProgress } = {}) {
  await loadArt(look)
  const film = motionStage(photos, look, number, QUALITY[quality].long), { long } = film
  try {
    const video = await encodeVideo(film.canvas, t => film.draw(t >= long - 1.5 / FPS ? long : t), { fps: FPS, duration: long, bitrate: QUALITY[quality].bitrate, hevc: QUALITY[quality].hevc, onProgress })
    const track = await sound(photos, look, film.plan), audio = track ? await encodeAudio(track, long).catch(e => { console.warn(e); return null }) : null
    return { blob: writeMovie({ video, audio, duration: long }), type: 'mp4', hasSound: !!audio }
  } catch (e) {
    if (quality !== 'high') throw e
    console.warn(e)
  } finally { film.close() }
  return makeMovie(photos, look, number, { onProgress })
}

/** `kind`：photo 照片、video 实况视频。 */
export async function make(list, kind, onProgress, quality) {
  const files = [], used = new Set()
  let silent = false
  for (const [i, { photos, look, number }] of list.entries()) {
    const [photo] = photos, step = share => onProgress((i + share) / list.length, i)
    let name = photo.name + '-frame'
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${photo.name}-frame-${n}`
    used.add(name.toLowerCase())
    const add = ({ blob, type }) => files.push(new File([blob], `${name}.${type}`, { type: blob.type }))
    step(0); await rest()
    if (kind === 'photo') add(await makePhoto(photos, look, number, { onProgress: step }))
    else { const movie = await makeMovie(photos, look, number, { quality, onProgress: step }); silent ||= !movie.hasSound; add(movie) }
  }
  return { files, silent }
}
