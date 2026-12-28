// 打开一张照片：尺寸、方向、拍摄信息、色彩。原文件只读，不会改动，也不会离开这台设备。
import { readJPEG, segments } from './jpeg.js'
import { gridFor, noGrid } from './layout.js'

const te = new TextEncoder()
export const join = (...parts) => {
  const all = parts.flat(Infinity).map(p => typeof p === 'string' ? te.encode(p) : p), out = new Uint8Array(all.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of all) { out.set(p, at); at += p.length }
  return out
}
export const num = (n, bytes) => Uint8Array.from({ length: bytes }, (_, i) => Math.floor((n < 0 ? n + 2 ** (8 * bytes) : n) / 2 ** (8 * (bytes - 1 - i))) & 255)
const starts = (b, text, at = 0) => { for (let i = 0; i < text.length; i++) if (b[at + i] !== text.charCodeAt(i)) return false; return true }
const find = (b, text, from = 0, to = b.length) => { for (let i = b.indexOf(text.charCodeAt(0), from); i >= 0 && i < to; i = b.indexOf(text.charCodeAt(0), i + 1)) if (starts(b, text, i)) return i; return -1 }

// ── EXIF
class TIFF {
  constructor(bytes) {
    this.bytes = bytes; this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length); this.little = bytes[0] === 0x49
    if (bytes.length < 8 || !(starts(bytes, 'II') || starts(bytes, 'MM')) || this.u16(2) !== 42) throw new Error('EXIF')
    this.main = this.folder(this.u32(4))
    const exif = this.main.get(0x8769)
    this.exif = exif ? this.folder(this.u32(exif.at)) : null
  }
  u16(at) { return this.view.getUint16(at, this.little) }
  u32(at) { return this.view.getUint32(at, this.little) }
  folder(at) {
    const list = new Map(), count = this.u16(at)
    for (let i = 0; i < count; i++) { const e = at + 2 + i * 12; list.set(this.u16(e), { type: this.u16(e + 2), count: this.u32(e + 4), at: e + 8, entry: e }) }
    list.next = at + 2 + count * 12
    this.u32(list.next)
    return list
  }
  value(folder, tag) {
    const e = folder?.get(tag)
    if (!e) return null
    if (e.type === 3) return this.u16(e.at)
    if (e.type === 4) return this.u32(e.at)
    const at = e.type === 5 || e.type === 10 || e.count > 4 ? this.u32(e.at) : e.at
    if (e.type === 2) return new TextDecoder().decode(this.bytes.subarray(at, at + e.count)).replace(/\0[^]*$/, '').trim()
    if (e.type === 5) return this.u32(at) / this.u32(at + 4)
    return null
  }
  put(e, value) {
    if (e.type === 3 && value < 65536) this.view.setUint16(e.at, value, this.little)
    else if (e.type === 4) this.view.setUint32(e.at, value, this.little)
  }
}
const open = bytes => { try { return bytes && new TIFF(bytes) } catch { return null } }

function findTIFF(b) {
  const jpeg = segments(b).find(s => s.marker === 0xe1 && starts(b, 'Exif\0\0', s.start))
  if (jpeg) return b.slice(jpeg.start + 6, jpeg.end)
  if (b[0] === 0xff) return null
  if (starts(b, 'PNG', 1)) { const at = find(b, 'eXIf'); return at < 0 ? null : b.slice(at + 4, at + 4 + new DataView(b.buffer, b.byteOffset).getUint32(at - 4)) }
  if (starts(b, 'II*\0') || starts(b, 'MM\0*')) return b
  // HEIC：拍摄信息前面有同样的记号
  for (const mark of ['Exif\0\0II*\0', 'Exif\0\0MM\0*']) { const at = find(b, mark); if (at >= 0) return b.slice(at + 6, at + 6 + 65000) }
  return null
}

/** 写上成品的尺寸和方向，去掉内嵌的旧缩略图；其余逐字节保留。 */
function editTIFF(original, { width, height, orientation }) {
  let bytes = original?.slice(), t = open(bytes)
  if (!t) return null
  for (const [folder, tag, value] of [[t.main, 0x112, orientation], [t.main, 0x100, width], [t.main, 0x101, height], [t.exif, 0xa002, width], [t.exif, 0xa003, height]]) { const e = folder?.get(tag); if (e) t.put(e, value) }
  const next = t.u32(t.main.next)
  if (next) {
    try {
      const small = t.folder(next), at = t.value(small, 0x201), size = t.value(small, 0x202)
      if (at >= 8 && at + size <= bytes.length) { bytes.fill(0, at, at + size); if (at + size >= bytes.length - 1) bytes = bytes.slice(0, at) }
    } catch { /* 缩略图的目录坏了，不管它 */ }
    new DataView(bytes.buffer).setUint32(t.main.next, 0, t.little)
  }
  return bytes
}

/** 给浏览器写好的 PNG 补上拍摄信息，放在第一块后面。 */
export function describePNG(png, photo, width, height) {
  const exif = editTIFF(photo.tiff, { width, height, orientation: 1 })
  if (!exif) return png
  const body = join('eXIf', exif)
  return join(png.subarray(0, 33), num(exif.length, 4), body, num(crc32(body), 4), png.subarray(33))
}
const table = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n })
export function crc32(data) { let crc = 0xffffffff; for (let i = 0; i < data.length; i++) crc = table[(crc ^ data[i]) & 255] ^ (crc >>> 8); return (crc ^ 0xffffffff) >>> 0 }

const segment = (marker, ...body) => { const b = join(...body); return join(Uint8Array.of(0xff, marker), num(b.length + 2, 2), b) }

// ── 拍摄参数，写成要印的样子
const short = v => String(Math.round(v * 10) / 10)
function shot(t) {
  if (!t) return {}
  const v = (tag, from = t.exif) => { try { return t.value(from, tag) } catch { return null } }, n = tag => { const x = v(tag); return typeof x === 'number' && isFinite(x) && x > 0 ? x : null }
  const brand = String(v(0x10f, t.main) ?? '').split(' ')[0], model = String(v(0x110, t.main) ?? ''), lens = String(v(0xa434) ?? ''), date = String(v(0x9003) ?? '').slice(0, 10).split(':').map(Number)
  const focal = n(0xa405) ?? n(0x920a), f = n(0x829d), s = n(0x829a), iso = n(0x8827)
  return {
    camera: !model ? brand || null : !brand || brand === 'Apple' || model.toLowerCase().includes(brand.toLowerCase()) ? model : brand + ' ' + model,
    lens: /\p{L}/u.test(lens) ? lens : null, focal: focal && short(focal) + 'mm', aperture: f && 'f/' + short(f),
    shutter: s && (s >= .3 ? short(s) + 's' : '1/' + Math.round(1 / s) + 's'), iso: iso && 'ISO ' + short(iso),
    date: date.length === 3 && date[0] > 0 ? date.map((d, i) => String(d).padStart(i ? 2 : 4, '0')).join('.') : null,
  }
}

// ── 色彩：边框的颜色按 sRGB 选，要换算成照片自己的色彩空间里的数
const D50 = [[.4360747, .3850649, .1430804], [.2225045, .7168786, .0606169], [.0139322, .0971045, .7141733]]
const linear = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4
const times = (m, v) => m.map(r => r[0] * v[0] + r[1] * v[1] + r[2] * v[2])
function inverse([[a, b, c], [d, e, f], [g, h, i]]) {
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, k = 1 / (a * A + b * B + c * C)
  return [[A * k, (c * h - b * i) * k, (b * f - c * e) * k], [B * k, (a * i - c * g) * k, (c * d - a * f) * k], [C * k, (b * g - a * h) * k, (a * e - b * d) * k]]
}
/** 返回把 sRGB（0–1）换成照片里的数（0–1）的函数；看不懂的色彩说明返回 null。 */
export function converter(icc) {
  if (!icc) return c => c
  try {
    const v = new DataView(icc.buffer, icc.byteOffset, icc.length)
    if (!starts(icc, 'RGB ', 16) || !starts(icc, 'XYZ ', 20)) return null
    const tags = {}
    for (let i = 0; i < v.getUint32(128); i++) tags[String.fromCharCode(...icc.subarray(132 + i * 12, 136 + i * 12))] = v.getUint32(136 + i * 12)
    const fixed = at => v.getInt32(at) / 65536, xyz = t => [0, 4, 8].map(i => fixed(tags[t] + 8 + i)), [r, g, b] = ['rXYZ', 'gXYZ', 'bXYZ'].map(xyz)
    const curve = t => {
      const at = tags[t]
      if (starts(icc, 'curv', at)) {
        const n = v.getUint32(at + 8)
        if (n === 0) return x => x
        if (n === 1) return x => x ** (v.getUint16(at + 12) / 256)
        return x => { const p = x * (n - 1), i = Math.min(n - 2, Math.floor(p)), a = v.getUint16(at + 12 + i * 2); return (a + (v.getUint16(at + 14 + i * 2) - a) * (p - i)) / 65535 }
      }
      if (!starts(icc, 'para', at)) throw 0
      const kind = v.getUint16(at + 8), [y, a = 1, b = 0, c = 0, d = 0, e = 0, f = 0] = Array.from({ length: [1, 3, 4, 5, 7][kind] }, (_, i) => fixed(at + 12 + i * 4))
      if (kind === 0) return x => x ** y
      if (kind === 1) return x => x >= -b / a ? (a * x + b) ** y : 0
      if (kind === 2) return x => x >= -b / a ? (a * x + b) ** y + c : c
      return x => x >= d ? (a * x + b) ** y + e : c * x + f
    }
    const curves = ['rTRC', 'gTRC', 'bTRC'].map(curve), back = inverse([0, 1, 2].map(i => [r[i], g[i], b[i]]))
    const undo = (f, y) => { let lo = 0, hi = 1; for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (f(mid) < y) lo = mid; else hi = mid } return (lo + hi) / 2 }
    return c => { if (c.every(x => x === c[0]) && (c[0] === 0 || c[0] === 1)) return c; return times(back, times(D50, c.map(linear))).map((x, i) => undo(curves[i], Math.min(1, Math.max(0, x)))) }
  } catch { return null }
}

/** Display P3 的色彩说明，给浏览器替我们解开的广色域照片用。 */
export function p3Profile() {
  const s15 = v => num(Math.round(v * 65536), 4), xyz = (...v) => join('XYZ ', num(0, 4), v.map(s15)), text = s => { const u = join([...s].map(c => num(c.charCodeAt(0), 2))); return join('mluc', num(0, 4), num(1, 4), num(12, 4), 'enUS', num(u.length, 4), num(28, 4), u) }
  const curve = join('para', num(0, 4), num(3, 2), num(0, 2), [2.4, 1 / 1.055, .055 / 1.055, 1 / 12.92, .04045].map(s15))
  const parts = [['desc', text('Display P3')], ['cprt', text('CC0')], ['wtpt', xyz(.9642, 1, .8249)], ['rXYZ', xyz(.51512, .2412, -.00105)], ['gXYZ', xyz(.29198, .69225, .04189)], ['bXYZ', xyz(.1571, .06657, .78407)], ['rTRC', curve], ['gTRC', curve], ['bTRC', curve]]
  let at = 132 + parts.length * 12
  const table = [], body = []
  for (const [name, data] of parts) { const pad = (4 - data.length % 4) % 4; table.push(join(name, num(at, 4), num(data.length, 4))); body.push(data, num(0, pad)); at += data.length + pad }
  return join(num(at, 4), num(0, 4), num(0x04000000, 4), 'mntrRGB XYZ ', num(0, 12), 'acsp', num(0, 28), [.9642, 1, .8249].map(s15), num(0, 48), num(parts.length, 4), table, body).slice(0, at)
}

const iccOf = b => {
  const list = segments(b).filter(s => s.marker === 0xe2 && starts(b, 'ICC_PROFILE\0', s.start)).sort((a, c) => b[a.start + 12] - b[c.start + 12])
  return list.length ? join(list.map(s => b.subarray(s.start + 14, s.end))) : null
}

/** 解开的图片，已经按方向转正。 */
async function decode(blob, name = '') {
  const image = new Image(), url = URL.createObjectURL(blob)
  try { image.src = url; await image.decode(); if (!image.naturalWidth) throw 0; return image } catch { throw new Error(/\.hei[cf]$/i.test(name) ? '这个浏览器打不开 HEIC，请用 Safari，或先存成 JPG' : '这种照片浏览器打不开，换成 JPG 试试') } finally { setTimeout(() => URL.revokeObjectURL(url), 1000) }
}
export const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) })

export async function openPhoto(file) {
  const bytes = new Uint8Array(await file.arrayBuffer()), isJPEG = bytes[0] === 0xff && bytes[1] === 0xd8, isPNG = starts(bytes, 'PNG', 1)
  if (isJPEG && bytes.lastIndexOf(0xd9) < bytes.length / 2) throw new Error('照片不完整，可能没有下载完')
  const tiff = findTIFF(bytes), info = open(tiff), icc = isJPEG ? iccOf(bytes) : null
  const image = await decode(file, file.name), width = image.naturalWidth, height = image.naturalHeight
  // 浏览器认的方向，和文件里写的对一下：转过 90° 的，宽高会对调
  let orientation = isJPEG && info ? info.value(info.main, 0x112) ?? 1 : 1
  if (!(orientation >= 1 && orientation <= 8)) orientation = 1
  let jpeg = null
  const convert = converter(icc)
  if (isJPEG) try { jpeg = readJPEG(bytes) } catch { jpeg = null }
  if (jpeg && (!convert || (orientation >= 5 ? jpeg.height !== width || jpeg.width !== height : jpeg.width !== width || jpeg.height !== height))) jpeg = null
  const scale = Math.min(1, 1600 / Math.max(width, height)), view = canvas(width * scale, height * scale), ordinary = isJPEG && convert && [[1, 0, 0], [0, .5, 0], [.2, .4, .9]].every(c => convert(c).every((v, i) => Math.abs(v - c[i]) < .003)), wide = !ordinary
  const ctx = view.getContext('2d', wide ? { colorSpace: 'display-p3' } : {})
  ctx.imageSmoothingQuality = 'high'; ctx.drawImage(image, 0, 0, view.width, view.height)
  image.src = ''
  return { file, name: file.name.replace(/\.[^.]+$/, '') || 'photo', isPNG, wide, width, height, orientation, jpeg, grid: jpeg ? gridFor(jpeg.cell, orientation) : noGrid, convert: jpeg ? convert : c => c, view, shot: shot(info), bytes, tiff }
}

/** 整张照片的像素。能照搬的 JPEG 去掉方向和色彩说明再解，得到的就是文件里原本的数。 */
export function fullPixels(photo) {
  if (!photo.jpeg) return decode(photo.file)
  const b = photo.bytes, list = segments(b), end = list.at(-1).start - 4, keep = list.filter(s => s.marker < 0xe1 || s.marker === 0xee).filter(s => s.marker !== 0xda).map(s => b.subarray(s.start - 4, s.end))
  return decode(new Blob([Uint8Array.of(0xff, 0xd8), ...keep, b.subarray(end)], { type: 'image/jpeg' }))
}

/** 成品的文件头：原来的拍摄信息、色彩等逐段照抄，只改尺寸。`width`、`height` 是存放方向的。 */
export function head(photo, width, height, profile) {
  const b = photo.bytes, exif = editTIFF(photo.tiff, { width, height, orientation: photo.jpeg ? photo.orientation : 1 }), parts = [Uint8Array.of(0xff, 0xd8)]
  const written = exif && exif.length < 65500 ? segment(0xe1, 'Exif\0\0', exif) : null
  if (!photo.jpeg) return join(parts, segment(0xe0, 'JFIF\0', num(0x0102, 2), num(0, 1), num(1, 2), num(1, 2), num(0, 2)), written ?? [], profile ? segment(0xe2, 'ICC_PROFILE\0', num(1, 1), num(1, 1), profile) : [])
  let placed = false
  for (const s of segments(b)) {
    if (!(s.marker >= 0xe0 && s.marker <= 0xef || s.marker === 0xfe)) continue
    // 后面跟着的第二张图（HDR 增益图等）没有带上，指向它的说明也去掉
    if (s.marker === 0xe2 && (starts(b, 'MPF\0', s.start) || starts(b, 'urn:iso:std:iso:ts:21496', s.start))) continue
    if (s.marker === 0xe1 && starts(b, 'Exif\0\0', s.start)) { if (written && !placed) parts.push(written); else if (!written) parts.push(b.subarray(s.start - 4, s.end)); placed = true; continue }
    if (!placed && written && s.marker !== 0xe0) { parts.push(written); placed = true }
    parts.push(b.subarray(s.start - 4, s.end))
  }
  if (!placed && written) parts.push(written)
  return join(parts)
}
