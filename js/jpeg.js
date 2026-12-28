// JPEG 的读和写。照片压缩好的数据按格原样搬进成品，只有边框、和碰到边框或字的格子重新压缩，所以照片的颜色不变。
const zigzag = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63]
const cosines = Float32Array.from({ length: 64 }, (_, i) => { const wave = i >> 3, x = i & 7; return Math.cos((x * 2 + 1) * wave * Math.PI / 16) * (wave ? 1 : Math.SQRT1_2) / 2 })
const bits = v => 32 - Math.clz32(v < 0 ? -v : v)
/** 边框的格子什么符号都可能用到。 */
const needed = (s, id) => id < 16 ? s < 12 : s === 0 || s === 0xf0 || (s & 15) >= 1 && (s & 15) <= 10

/** 文件头里的各段：标记、内容的起止。 */
export function segments(b) {
  const list = []
  if (b[0] !== 0xff || b[1] !== 0xd8) return list
  for (let at = 2; at + 4 <= b.length && b[at] === 0xff;) {
    if (b[at + 1] === 0xff) { at++; continue }
    const end = at + 2 + (b[at + 2] << 8 | b[at + 3])
    if (end > b.length || end < at + 4) break
    list.push({ marker: b[at + 1], start: at + 4, end })
    if (b[at + 1] === 0xda) break
    at = end
  }
  return list
}

/** 只认普通的顺序 JPEG；渐进式、CMYK 等少见的返回 null，由别的办法整张重新压缩。 */
export function readJPEG(b) {
  const quants = {}, codes = {}
  let parts = [], width = 0, height = 0, interval = 0, start = 0, jfif = false, adobe = null
  for (const { marker, start: from, end } of segments(b)) {
    let at = from
    const word = () => b[at++] << 8 | b[at++], text = (s, n = from) => [...s].every((c, i) => b[n + i] === c.charCodeAt(0))
    if (marker === 0xdb) while (at < end) { const kind = b[at++]; quants[kind & 15] = Array.from({ length: 64 }, () => kind > 15 ? word() : b[at++]) }
    else if (marker === 0xc4) while (at < end) {
      const id = b[at++], counts = [...b.subarray(at, at += 16)], symbols = [...b.subarray(at, at += counts.reduce((a, c) => a + c, 0))]
      if (!valid(counts)) return null
      codes[id] = { counts, symbols }
    }
    else if (marker === 0xc0 || marker === 0xc1) {
      if (b[at++] !== 8 || parts.length) return null
      height = word(); width = word()
      parts = Array.from({ length: b[at++] }, () => { const id = b[at++], size = b[at++]; return { id, h: size >> 4, v: size & 15, quant: b[at++] } })
    } else if (marker >= 0xc2 && marker <= 0xcf) return null
    else if (marker === 0xdd) interval = word()
    else if (marker === 0xe0) jfif ||= text('JFIF')
    else if (marker === 0xee) { if (text('Adobe') && from + 11 < end) adobe = b[from + 11] }
    else if (marker === 0xda) {
      if (b[at++] !== parts.length) return null
      for (const p of parts) { if (b[at++] !== p.id) return null; const t = b[at++]; p.dc = t >> 4; p.ac = 16 + (t & 15) }
      start = end
    }
  }
  const good = p => p.h >= 1 && p.h <= 2 && p.v >= 1 && p.v <= 2 && quants[p.quant] && !quants[p.quant].includes(0) && codes[p.dc]?.symbols.every(s => s < 12) && codes[p.ac]
  // 三个分量要是一个亮度、两个色度，不能是直接存的红绿蓝
  if (!start || !width || !height || parts.length !== 3 || !parts.every(good) || !(jfif || (adobe === null ? parts.map(p => p.id).join() !== '82,71,66' : adobe !== 0))) return null
  if (b.lastIndexOf(0xd9) < start) return null
  return { bytes: b, width, height, parts, quants, codes, interval, start, cell: { w: Math.max(...parts.map(p => p.h)) * 8, h: Math.max(...parts.map(p => p.v)) * 8 } }
}

function valid(counts) { let code = 0; return counts.every((n, i) => { code += n; const ok = code <= 2 << i; code <<= 1; return ok }) }
/** 用接下来的 16 位直接查：高八位是编码长度，低八位是符号。 */
function decoding({ counts, symbols }) {
  const table = new Uint16Array(65536).fill(0x1000)
  let code = 0, i = 0
  counts.forEach((n, k) => { for (; n > 0; n--) { const first = code << (15 - k); table.fill((k + 1) << 8 | symbols[i++], first, first + (1 << (15 - k))); code++ } code <<= 1 })
  return table
}
/** 每个符号怎么写：高位是长度，低 16 位是编码；没有的为 0。 */
function encoding({ counts, symbols }) {
  const table = new Uint32Array(256)
  let code = 0, i = 0
  counts.forEach((n, k) => { for (; n > 0; n--) table[symbols[i++]] = (k + 1) << 16 | code++; code <<= 1 })
  return table
}
/** 按出现的次数排出最省的编码表（JPEG 标准附录 K.2）。 */
function optimal(frequencies) {
  const left = [...frequencies, 1], sizes = Array(257).fill(0), next = Array(257).fill(-1)
  for (;;) {
    let a = -1, b = -1
    for (let i = 0; i <= 256; i++) if (left[i] > 0 && (a < 0 || left[i] <= left[a])) a = i
    for (let i = 0; i <= 256; i++) if (left[i] > 0 && i !== a && (b < 0 || left[i] <= left[b])) b = i
    if (b < 0) break
    left[a] += left[b]; left[b] = 0
    for (sizes[a]++; next[a] >= 0;) { a = next[a]; sizes[a]++ }
    next[a] = b
    for (sizes[b]++; next[b] >= 0;) { b = next[b]; sizes[b]++ }
  }
  const counts = Array(258).fill(0)
  for (const s of sizes) if (s > 0) counts[s]++
  for (let s = 257; s > 16; s--) while (counts[s] > 0) { let k = s - 2; while (!counts[k]) k--; counts[s] -= 2; counts[s - 1]++; counts[k + 1] += 2; counts[k]-- }
  let last = 16; while (!counts[last]) last--
  counts[last]--
  return { counts: counts.slice(1, 17), symbols: [...Array(256).keys()].filter(i => sizes[i] > 0).sort((a, b) => sizes[a] - sizes[b] || a - b) }
}

/** 依次读出每一格。每块第一个数和其余的符号分别交给 `dc`、`ac`。 */
function reader({ bytes, parts, codes, interval, start, width, height, cell }) {
  const order = parts.flatMap((p, i) => Array(p.h * p.v).fill(i)), blocks = order.length, dcs = parts.map(p => decoding(codes[p.dc])), acs = parts.map(p => decoding(codes[p.ac]))
  const before = new Int32Array(3), end = bytes.length, total = Math.ceil(width / cell.w) * Math.ceil(height / cell.h)
  let at = start, acc = 0, held = 0, spare = 0, index = 0
  const bad = () => { throw new Error('照片的数据有问题') }
  const fill = () => {
    while (held <= 24) {
      let v = 0
      if (at < end && bytes[at] !== 0xff) v = bytes[at++]
      else if (at + 1 < end && bytes[at + 1] === 0) { v = 0xff; at += 2 } else spare++
      acc = acc << 8 | v; held += 8
    }
  }
  // 一段读完了：碰到了标记，剩下的不到一个字节
  const finish = () => { fill(); while (held - spare * 8 >= 0 && !spare && held <= 24) fill(); if (!spare || held - spare * 8 < 0 || held - spare * 8 > 7) bad() }
  const cellAt = (dc, ac) => {
    if (interval && index && index % interval === 0) {
      finish()
      while (bytes[at] === 0xff && bytes[at + 1] === 0xff) at++
      if (bytes[at] !== 0xff || bytes[at + 1] < 0xd0 || bytes[at + 1] > 0xd7) bad()
      at += 2; acc = held = spare = 0; before.fill(0)
    }
    index++
    for (let b = 0; b < blocks; b++) {
      const part = order[b], table = acs[part]
      fill()
      let e = dcs[part][acc >>> (held - 16) & 0xffff], size = e & 255
      held -= e >> 8
      if (size) { fill(); held -= size; const raw = acc >>> held & (1 << size) - 1; before[part] += raw < 1 << (size - 1) ? raw - (1 << size) + 1 : raw }
      dc(part, before[part])
      for (let i = 1; i < 64;) {
        fill()
        e = table[acc >>> (held - 16) & 0xffff]; held -= e >> 8
        const symbol = e & 255
        size = symbol & 15
        if (size) { fill(); held -= size; ac(part, symbol, acc >>> held & (1 << size) - 1, size) } else { ac(part, symbol, 0, 0); if (symbol !== 0xf0) break }
        i += (symbol >> 4) + 1
      }
    }
    if (index === total) finish()
  }
  return cellAt
}

// 整张重新压缩时用的编码表（JPEG 标准附录 K.3），亮度、色度各一对；不分粗细，量化全是 1
const standard = () => {
  const ac = Array.from({ length: 256 }, (_, s) => needed(s, 16) ? Math.max(1, Math.round(4e6 / 2 ** ((s & 15) * .5 + (s >> 4) * 1.1))) : 0)
  const dc = optimal(Array.from({ length: 256 }, (_, s) => s < 12 ? 100 - s * 4 : 0)), rest = optimal(ac)
  return { parts: [1, 2, 3].map(id => ({ id, h: 1, v: 1, quant: 0, dc: 0, ac: 16 })), quants: { 0: Array(64).fill(1) }, codes: { 0: dc, 16: rest }, cell: { w: 8, h: 8 } }
}

/**
 * 写成品，从量化表到结尾；接在文件头后面。
 * `rows(y, 高)` 给出成品从第 y 行起的一条像素（RGBA）；`needs(y, 高)` 为 false 时不必画。
 * `photo` 是读好的原图，放在 (`x`, `y`)；为空时整张重新压缩。`covered(列, 行)` 说明那一格有没有被字盖住。
 */
export async function writeJPEG({ width, height, photo, x = 0, y = 0, rows, covered = () => false, onProgress }) {
  const source = photo ?? standard(), { parts, quants, cell } = source, order = parts.flatMap((p, i) => Array(p.h * p.v).fill(i))
  let { codes } = source
  const ids = [...new Set(parts.flatMap(p => [p.dc, p.ac]))].sort((a, b) => a - b)
  if (photo) {
    if (x % cell.w || y % cell.h || x < 0 || y < 0) throw new Error('照片没有落在格子上')
    // 原来的编码表缺符号时，把照片数一遍，重新排
    if (!ids.every(id => { const t = encoding(codes[id]); return t.every((v, s) => v || !needed(s, id)) })) {
      const sums = Object.fromEntries(ids.map(id => [id, new Float64Array(256)])), last = [0, 0, 0], read = reader(photo), total = Math.ceil(photo.width / cell.w) * Math.ceil(photo.height / cell.h)
      for (let i = 0; i < total; i++) read((p, v) => { sums[parts[p].dc][bits(v - last[p])]++; last[p] = v }, (p, s) => { sums[parts[p].ac][s]++ })
      codes = Object.fromEntries(ids.map(id => [id, optimal(Array.from(sums[id], (n, s) => n + (needed(s, id) ? 1 : 0)))]))
    }
  }
  const across = Math.ceil(width / cell.w), down = Math.ceil(height / cell.h), fromX = x / cell.w, fromY = y / cell.h
  const columns = photo ? Math.ceil(photo.width / cell.w) : 0, lines = photo ? Math.ceil(photo.height / cell.h) : 0
  // 照片右边、下边不满一格的，外面还有边框就要重新压缩；照片到了成品的边上，可以照搬
  const wholeX = !photo ? 0 : x + photo.width === width ? columns : Math.floor(photo.width / cell.w), wholeY = !photo ? 0 : y + photo.height === height ? lines : Math.floor(photo.height / cell.h)

  // ── 文件头
  const pieces = [], head = [], big = v => [v >> 8, v & 255], add = (marker, body) => head.push(0xff, marker, ...big(body.length + 2), ...body)
  for (const id of new Set(parts.map(p => p.quant))) { const q = quants[id], wide = q.some(v => v > 255); add(0xdb, [wide ? 16 + id : id, ...q.flatMap(v => wide ? big(v) : [v])]) }
  const extended = ids.some(id => (id & 15) > 1) || parts.some(p => quants[p.quant].some(v => v > 255))
  add(extended ? 0xc1 : 0xc0, [8, ...big(height), ...big(width), parts.length, ...parts.flatMap((p, i) => [i + 1, p.h << 4 | p.v, p.quant])])
  for (const id of ids) add(0xc4, [id, ...codes[id].counts, ...codes[id].symbols])
  add(0xdd, big(across))
  add(0xda, [parts.length, ...parts.flatMap((p, i) => [i + 1, p.dc << 4 | p.ac & 15]), 0, 63, 0])
  pieces.push(Uint8Array.from(head))

  // ── 一位一位写
  const dcCode = parts.map(p => encoding(codes[p.dc])), acCode = parts.map(p => encoding(codes[p.ac])), before = new Int32Array(3), SIZE = 1 << 20
  let out = new Uint8Array(SIZE), n = 0, acc = 0, held = 0
  const put = (value, size) => { acc = acc << size | value; held += size; while (held >= 8) { held -= 8; const v = acc >>> held & 255; out[n++] = v; if (v === 255) out[n++] = 0 } }
  const symbol = (code, value, size) => { if (!code) throw new Error('编码表不全'); put(code & 0xffff, code >>> 16); if (size) put(value, size) }
  const signed = (v, size) => v < 0 ? v + (1 << size) - 1 : v
  const dc = (p, v) => { const d = v - before[p], size = bits(d); before[p] = v; symbol(dcCode[p][size], signed(d, size), size) }
  const ac = (p, s, raw, size) => symbol(acCode[p][s], raw, size)
  const skip = () => {}

  // ── 像素 → 亮度和色度 → 余弦变换 → 用照片的量化表取整
  const weights = [[.299, .587, .114, -128], [-.168735892, -.331264108, .5, 0], [.5, -.418687589, -.081312411, 0]], steps = parts.map(p => Float32Array.from(quants[p.quant], q => 1 / q))
  const planes = parts.map(() => new Float32Array(256)), wave = new Float32Array(64), values = new Int32Array(64), cw = cell.w, ch = cell.h, shapes = parts.map(p => ({ ...p, wide: cw / 8 / p.h, high: ch / 8 / p.v }))
  let band, bandY
  const make = (column, row) => {
    const { data } = band, x0 = column * cw, y0 = row * ch, corner = (y0 - bandY) * width + x0 << 2, r0 = data[corner], g0 = data[corner + 1], b0 = data[corner + 2]
    let flat = true
    for (let j = 0, k = 0; j < ch; j++) {
      const line = (Math.min(y0 + j, height - 1) - bandY) * width
      for (let i = 0; i < cw; i++, k++) {
        const at = line + Math.min(x0 + i, width - 1) << 2, r = data[at], g = data[at + 1], b = data[at + 2]
        if (r !== r0 || g !== g0 || b !== b0) flat = false
        for (let p = 0; p < 3; p++) { const w = weights[p]; planes[p][k] = r * w[0] + g * w[1] + b * w[2] + w[3] }
      }
    }
    for (let p = 0; p < parts.length; p++) {
      const s = shapes[p], step = steps[p], plane = planes[p]
      if (flat) {
        // 整格一个颜色：取解出来最接近的；超出范围的会被截掉，所以纯白、纯黑不会走样
        const wanted = plane[0] * 8, low = Math.floor(wanted * step[0]), gap = v => Math.abs(Math.min(Math.max(v / step[0], -1024), 1016) - wanted), v = gap(low) < gap(low + 1) ? low : low + 1
        for (let b = s.h * s.v; b > 0; b--) { dc(p, v); symbol(acCode[p][0], 0, 0) }
        continue
      }
      for (let bv = 0; bv < s.v; bv++) for (let bh = 0; bh < s.h; bh++) {
        const share = 1 / (s.wide * s.high)
        for (let j = 0; j < 8; j++) {
          for (let u = 0; u < 8; u++) wave[j * 8 + u] = 0
          for (let i = 0; i < 8; i++) {
            let sum = 0
            for (let q = 0; q < s.high; q++) for (let t = 0; t < s.wide; t++) sum += plane[((bv * 8 + j) * s.high + q) * cw + (bh * 8 + i) * s.wide + t]
            sum *= share
            for (let u = 0; u < 8; u++) wave[j * 8 + u] += sum * cosines[u * 8 + i]
          }
        }
        for (let i = 0; i < 64; i++) {
          const z = zigzag[i], u = z & 7, v = z >> 3
          let sum = 0
          for (let j = 0; j < 8; j++) sum += wave[j * 8 + u] * cosines[v * 8 + j]
          values[i] = Math.max(-1023, Math.min(1023, Math.round(sum * step[i])))
        }
        dc(p, values[0])
        let run = 0
        for (let i = 1; i < 64; i++) {
          const v = values[i]
          if (!v) { run++; continue }
          for (; run > 15; run -= 16) symbol(acCode[p][0xf0], 0, 0)
          const size = bits(v); symbol(acCode[p][run << 4 | size], signed(v, size), size); run = 0
        }
        if (run) symbol(acCode[p][0], 0, 0)
      }
    }
  }

  const read = photo && reader(photo), tall = Math.max(1, Math.floor(256 / ch)) * ch
  for (let row = 0; row < down; row++) {
    const py = row - fromY, inPhoto = photo && py >= 0 && py < lines
    if (row * ch % tall === 0) {
      bandY = row * ch
      const h = Math.min(tall, height - bandY)
      // 照片铺满左右、这一条又没有字时，不用画
      let need = !photo || columns < across || wholeX < columns
      for (let r = row; !need && r * ch < bandY + h; r++) { const v = r - fromY; if (v < 0 || v >= wholeY) need = true; else for (let c = 0; c < across && !need; c++) need = covered(c, r) }
      band = need ? await rows(bandY, h) : null
      onProgress?.(row / down)
      await new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r() }; c.port2.postMessage(0) })
    }
    before.fill(0)
    for (let c = 0; c < (inPhoto ? fromX : across); c++) { if (n > SIZE - 65536) { pieces.push(out.slice(0, n)); n = 0 } make(c, row) }
    if (inPhoto) {
      for (let c = 0; c < columns; c++) {
        if (n > SIZE - 65536) { pieces.push(out.slice(0, n)); n = 0 }
        if (c < wholeX && py < wholeY && !covered(fromX + c, row)) read(dc, ac)
        else { read(skip, skip); make(fromX + c, row) }
      }
      for (let c = fromX + columns; c < across; c++) { if (n > SIZE - 65536) { pieces.push(out.slice(0, n)); n = 0 } make(c, row) }
    }
    // 每行结尾凑满一个字节，放一个重启标记
    if (held) put((1 << (8 - held)) - 1, 8 - held)
    acc = held = 0
    if (row < down - 1) { out[n++] = 0xff; out[n++] = 0xd0 + row % 8 }
  }
  out[n++] = 0xff; out[n++] = 0xd9
  pieces.push(out.slice(0, n))
  return pieces
}
