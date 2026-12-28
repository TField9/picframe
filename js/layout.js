// 排版：照片放哪里、四边多宽。和 App 的 FrameCore 逐条对应，数字要完全一样。
const round = Math.round

/** JPEG 一格一格地压缩。照片落在格子上，压缩好的数据才能原样搬进成品。 */
export const noGrid = { w: 1, h: 1, fromRight: false, fromBottom: false }
export function gridFor(cell, orientation) {
  const turned = orientation >= 5
  return { w: turned ? cell.h : cell.w, h: turned ? cell.w : cell.h, fromRight: [2, 3, 6, 7].includes(orientation), fromBottom: [3, 4, 7, 8].includes(orientation) }
}
const fit = (n, cell) => n > 0 ? Math.max(1, Math.floor((n + (cell >> 1)) / cell)) * cell : n

/** 两边的边框，让照片落在格子上。成品尺寸不变，只挪照片；看得出歪的时候，两边一起变。 */
function settle(grid, near, far, photo, across) {
  const isFar = across ? grid.fromRight : grid.fromBottom, edge = isFar ? far : near, other = isFar ? near : far
  const wanted = fit(edge, across ? grid.w : grid.h), shift = wanted - edge, room = Math.min(edge, other)
  const hidden = Math.abs(shift) * 40 <= room || Math.abs(shift) * 16 <= room && Math.abs(shift) * 500 <= photo
  const rest = hidden ? other - shift : other > 0 ? Math.max(1, other + shift) : 0
  return isFar ? [rest, wanted] : [wanted, rest]
}

export function checkMargins(m, ratio) {
  const all = [m.left, m.right, m.top, m.bottom]
  if (!all.every(v => Number.isFinite(v) && v >= 0)) return '边距要填 0 或更大的数'
  if (m.left + m.right >= .9 - 1e-9) return '左右边距加起来要小于 90%'
  if (Math.max(m.top, m.bottom) > 2) return '上下边距最多 200%'
  if (ratio && !(ratio[0] > 0 && ratio[1] > 0 && ratio[0] / ratio[1] >= .1 && ratio[0] / ratio[1] <= 10)) return '长宽比要在 1:10 到 10:1 之间'
  return null
}

/** 边距以成品宽度的比例表示；`ratio` 是 [宽, 高]，为空时自动。 */
export function frame(w, h, m, ratio, least = 0, grid = noGrid) {
  const problem = checkMargins(m, ratio)
  if (problem) throw new Error(problem)
  const base = w / (1 - m.left - m.right), px = share => round(base * share)
  let [left, right] = settle(grid, px(m.left), px(m.right), w, true)
  let [top, bottom] = settle(grid, px(m.top), Math.max(px(m.bottom), least), h, false)
  if (ratio) {
    // 边距是最小值：只在不足的方向上增加
    const r = ratio[0] / ratio[1], width = w + left + right, height = h + top + bottom
    if (width < height * r) {
      const extra = Math.max(0, round(height * r) - width), half = Math.floor(extra / 2);
      [left, right] = settle(grid, left + half, right + extra - half, w, true)
    } else {
      const extra = Math.max(0, round(width / r) - height), half = Math.floor(extra / 2);
      [top, bottom] = settle(grid, top + half, bottom + extra - half, h, false)
    }
  }
  return { left, right, top, bottom, width: w + left + right, height: h + top + bottom }
}

/** 蒙德里安的格子。`paint` 为 null 的是照片，0 是底色，其余是第几种颜色。 */
function blocks(layout, w, h, grid) {
  const short = Math.min(w, h), gap = Math.max(1, round(short * .02)), px = (share, of = short) => Math.max(1, round(of * share))
  const wide = s => Math.max(1, fit(px(s) + gap, grid.w) - gap), high = s => Math.max(1, fit(px(s) + gap, grid.h) - gap)
  const tiles = [], add = (paint, l, t, r, b) => tiles.push({ paint, x: l, y: t, w: Math.max(1, r - l), h: Math.max(1, b - t) })
  if (layout === 'around') {
    const side = wide(.15), edge = wide(.07), top = high(.07), band = high(.17), last = px(.2)
    const x = side + gap, y = top + gap, right = x + w, low = y + h + gap, width = right + gap + edge, bottom = low + band
    const up = y + px(.3, h), down = y + px(.66, h), cut = x + px(.72, w)
    add(0, 0, low, side, bottom); add(0, x, low, right - last - gap, bottom); add(1, right - last, low, width, bottom); add(0, 0, up + gap, side, y + h)
    add(0, right + gap, down + gap, width, y + h); add(null, x, y, right, y + h); add(2, 0, 0, side, up); add(3, right + gap, y, width, down)
    add(0, x, 0, cut, top); add(0, cut + gap, 0, width, top)
    return { width, height: bottom, tiles, words: tiles[1] }
  }
  if (layout === 'below') {
    const band = high(.2), one = px(.2), two = px(.12), low = h + gap, bottom = low + band, split = low + Math.floor((band - gap) / 2)
    add(0, 0, low, w - two - one - 2 * gap, bottom); add(1, w - two - gap - one, low, w - two - gap, bottom); add(2, w - two, split + gap, w, bottom); add(3, w - two, low, w, split); add(null, 0, 0, w, h)
    return { width: w, height: bottom, tiles, words: tiles[0] }
  }
  const side = wide(.2), band = high(.2), end = px(.15), x = side + gap, right = x + w, low = h + gap, bottom = low + band, split = low + px(.42, band - gap), cut = px(.36, h)
  add(1, 0, low, side, bottom); add(0, x, low, right - end - gap, bottom); add(2, right - end, split + gap, right, bottom); add(0, right - end, low, right, split)
  add(0, 0, cut + gap, side, h); add(null, x, 0, right, h); add(3, 0, 0, side, cut)
  return { width: right, height: bottom, tiles, words: tiles[1] }
}

/** 相机机背：图的大小，黑色屏幕玻璃在图里的位置，印的名字，照片里记的型号。 */
const back = (size, glass, caption, recorded) => ({ aspect: size[0] / size[1], glass: { x: glass[0] / size[0], y: glass[1] / size[1], w: glass[2] / size[0], h: glass[3] / size[1] }, caption, recorded })
export const BACKS = { camera: back([1361, 773], [33, 107, 933, 625], 'Ricoh GR IV', 'RICOH GR IV'), sony: back([4932, 3380], [531, 1400, 2591, 1754], 'Sony \u03b17 IV', 'SONY ILCE-7M4') }
/** 竖照片和横照片各记各的摆法。 */
export const poseKey = (w, h) => h > w ? 'cameraTall' : 'cameraWide'
export const cameraSizes = pose => [.4, pose.stands ? 1.5 : 1.2]

/** 相机里放照片的那块（0–1），四周黑边一样宽；机身竖着是顺时针转 90°。 */
function lcd({ glass, aspect }, border, stands) {
  const dx = Math.min(Math.max(border, 0), .2) * glass.w, dy = dx * aspect, flat = { x: glass.x + dx, y: glass.y + dy, w: glass.w - 2 * dx, h: glass.h - 2 * dy }
  return stands ? { x: 1 - (flat.y + flat.h), y: flat.x, w: flat.h, h: flat.w } : flat
}

/** 几张照片拼在一起的样式。 */
export const COLLAGES = ['pair', 'pairCard', 'grid', 'long']
/** 网格和长图最多这么多像素，再大手机放不下。 */
const SHEET = 60e6

/** 并排：都是横片时上下排，否则左右排；大的那张缩到和小的一样高（宽），不裁切。 */
function together(look, sizes, plan, grid) {
  const stacked = sizes.every(s => s.w > s.h), common = Math.min(...sizes.map(s => stacked ? s.w : s.h)), gap = round(common * .046)
  const fitted = sizes.map(s => stacked ? { w: common, h: Math.max(1, round(s.h * common / s.w)) } : { w: Math.max(1, round(s.w * common / s.h)), h: common })
  const along = fitted.reduce((n, s) => n + (stacked ? s.h : s.w), 0) + gap * (fitted.length - 1), inner = stacked ? { w: common, h: along } : { w: along, h: common }
  let x, y, bottom
  if (look.style === 'pair') {
    plan.width = plan.height = Math.max(inner.w, inner.h) + 2 * round(common * .057)
    x = Math.floor((plan.width - inner.w) / 2); y = Math.floor((plan.height - inner.h) / 2)
  } else {
    const table = round(common * .085), side = fit(table + round(common * .08), grid.w) - table, top = fit(table + round(common * .07), grid.h) - table
    bottom = fit(table + round(common * .143), grid.h) - table
    plan.paper = { x: table, y: table, w: inner.w + 2 * side, h: inner.h + top + bottom }
    plan.width = plan.paper.w + 2 * table; plan.height = plan.paper.h + 2 * table
    x = table + side; y = table + top
  }
  plan.photos = fitted.map(s => { const box = { x, y, ...s }; if (stacked) y += s.h + gap; else x += s.w + gap; return box })
  return look.style === 'peel' ? { x: plan.paper.x, y: plan.photos[0].y + inner.h, w: plan.paper.w, h: bottom } : null
}

/** 分行：尽量方正，少的几行放上面。3 → 1+2，6 → 3+3。 */
function rows(list) {
  const across = Math.ceil(Math.sqrt(list.length)), count = Math.floor((list.length + across - 1) / across), rest = [...list]
  return Array.from({ length: count }, (_, i) => rest.splice(0, Math.floor(rest.length / (count - i))))
}
/** 网格和长图：每行等宽、行内等高，横竖混着也不用裁切。哪张都不放大。 */
function rowsOf(look, sizes, plan) {
  const long = look.style === 'long', lines = long ? sizes.map(s => [s]) : rows(sizes), gap = long ? .016 : .012, side = long ? .04 : .03
  const heights = lines.map(line => (1 - gap * (line.length - 1)) / line.reduce((n, s) => n + s.w / s.h, 0)), sum = heights.reduce((a, b) => a + b, 0)
  const widest = Math.min(...lines.flatMap((line, i) => line.map(s => s.h / heights[i]))), inner = Math.min(widest, Math.sqrt(SHEET / ((1 + 2 * side) * (sum + gap * (lines.length - 1) + 2 * side))))
  const between = round(inner * gap), margin = round(inner * side), whole = Math.max(1, round(inner))
  let y = margin
  plan.photos = lines.flatMap((line, i) => {
    const h = Math.max(1, round(inner * heights[i])); let x = margin
    // 每行最后一张补齐到右边，免得取整后参差一两个像素
    const boxes = line.map((s, n) => { const w = Math.max(1, n && n === line.length - 1 ? margin + whole - x : round(inner * heights[i] * (s.w / s.h))), box = { x, y, w, h }; x += w + between; return box })
    y += h + between
    return boxes
  })
  plan.width = whole + 2 * margin; plan.height = y - between + margin
}

/** 排一张成品。`text` 是要印的 {caption, note}，`measure(字, 字体, 字号)` 给出宽度；两样都可以不给。`sizes` 是拼图里各张的 {w, h}，第一张就是 w × h。 */
export function compose(look, w, h, { grid = noGrid, text = {}, measure, sizes = [{ w, h }] } = {}) {
  const short = Math.min(w, h), plan = { photo: null, photos: null, paper: null, strip: null, tiles: [], turned: false }
  let home, share = .022
  switch (look.style) {
    case 'plain': case 'fade': {
      const fade = look.style === 'fade', least = text.caption && !look.captionSpot ? round(short * .062 * Math.max(look.captionSize ?? 1, 1) * (fade ? 2 : 1)) : 0
      const l = frame(w, h, fade ? look.fade : look.margins, look.ratio, least, grid)
      Object.assign(plan, { width: l.width, height: l.height, photo: { x: l.left, y: l.top, w, h } })
      // 模糊渐隐时靠外印，那里已经接近底色，字才看得清
      const skip = fade ? Math.floor(l.bottom * 55 / 100) : 0
      home = { x: 0, y: l.top + h + skip, w: l.width, h: l.bottom - skip }
      break
    }
    case 'polaroid': {
      const table = round(short * .07), side = fit(table + round(short * .077), grid.w) - table, top = fit(table + round(short * .086), grid.h) - table, bottom = fit(table + round(short * .28), grid.h) - table
      plan.paper = { x: table, y: table, w: w + 2 * side, h: h + top + bottom }
      plan.width = plan.paper.w + 2 * table; plan.height = plan.paper.h + 2 * table
      plan.photo = { x: table + side, y: table + top, w, h }
      home = { x: table, y: table + top + h, w: plan.paper.w, h: bottom }
      break
    }
    case 'film': {
      // 按 135 胶片的真实尺寸：片宽 35mm，画面短边 24mm
      const mm = short / 24, edge = round(mm * 5.5), end = round(mm * 1.6), table = round(mm * 2.4), up = h > w
      const side = fit(table + (up ? edge : end), grid.w) - table, cap = fit(table + (up ? end : edge), grid.h) - table
      plan.strip = { x: table, y: table, w: w + 2 * side, h: h + 2 * cap }; plan.turned = up
      plan.width = plan.strip.w + 2 * table; plan.height = plan.strip.h + 2 * table
      plan.photo = { x: Math.floor((plan.width - w) / 2), y: Math.floor((plan.height - h) / 2), w, h }
      home = { x: 0, y: (up ? plan.width : plan.height) - table - round(mm * 2), w: up ? plan.height : plan.width, h: round(mm * 2) }
      share = 1.2 / 24
      break
    }
    case 'mondrian': {
      const b = blocks(look.layout, w, h, grid)
      Object.assign(plan, { width: b.width, height: b.height, tiles: b.tiles, photo: b.tiles.find(t => t.paint === null) })
      home = b.words
      break
    }
    case 'camera': case 'sony': {
      const b = BACKS[look.style], pose = look[poseKey(w, h)], beside = pose.place === 'left' || pose.place === 'right'
      // 相机和字都按 unit 算：相机在上下时是照片宽度，在左右时是照片短边
      const unit = beside ? short : w, [low, high] = cameraSizes(pose)
      const part = (pose.stands ? .5 : .76) * Math.min(Math.max(pose.size, low), high), long = part * (pose.stands ? Math.min((beside ? h : short) / unit, b.aspect) : 1)
      const wide = pose.stands ? long / b.aspect : long, deep = pose.stands ? long : long / b.aspect, top = beside ? (h / unit - deep - .1373) / 2 : .095, bottom = top + deep
      const area = { x: pose.place === 'right' ? w : 0, y: pose.place === 'bottom' ? h : 0, w: beside ? fit(round(unit * Math.max(wide + 1 - .76, .6)), grid.w) : w, h: beside ? h : fit(round(unit * (bottom + (pose.place === 'bottom' ? .19 : .1413))), grid.h) }
      const body = { x: area.x + round((area.w - unit * wide) / 2), y: area.y + round(unit * top), w: round(unit * wide), h: round(unit * deep), stands: pose.stands }
      const s = lcd(b, look.screenBorder, pose.stands), sw = body.w * s.w, sh = body.h * s.h, k = Math.min(sw / w, sh / h), shown = { w: Math.max(1, round(w * k)), h: Math.max(1, round(h * k)) }
      Object.assign(plan, { panel: { ...area, unit }, camera: body, screen: { x: body.x + round(body.w * s.x + (sw - shown.w) / 2), y: body.y + round(body.h * s.y + (sh - shown.h) / 2), ...shown } })
      plan.width = beside ? area.w + w : w; plan.height = beside ? h : area.h + h
      plan.photo = { x: pose.place === 'left' ? area.w : 0, y: pose.place === 'top' ? area.h : 0, w, h }
      plan.title = { x: area.x + area.w / 2, y: area.y + unit * (bottom + .0853), size: unit * .026, room: area.w * .94 }
      home = { x: area.x, y: area.y + round(unit * (bottom + .0933)), w: area.w, h: round(unit * .044) }
      break
    }
    case 'emboss': {
      // 留白像装裱：上宽下更宽，下面依次压相机、参数，再给自己写的字留一行
      const l = frame(w, h, { left: .09, right: .09, top: .18, bottom: .44 }, null, 0, grid), down = part => ({ x: l.width / 2, y: l.height - l.bottom * part }), line = round(l.bottom * .12)
      Object.assign(plan, { width: l.width, height: l.height, photo: { x: l.left, y: l.top, w, h }, stampHome: down(.545), noteHome: down(.19) })
      home = { x: 0, y: round(down(.345).y) - Math.floor(line / 2), w: l.width, h: line }
      break
    }
    case 'slide': {
      const l = frame(w, h, { left: .085, right: .085, top: .13, bottom: .13 }, null, 0, grid)
      Object.assign(plan, { width: l.width, height: l.height, photo: { x: l.left, y: l.top, w, h } })
      home = { x: 0, y: l.top + h, w: l.width, h: l.bottom }
      break
    }
    case 'peel': home = together(look, [{ w, h }], plan, grid); break
    case 'pair': case 'pairCard': together(look, sizes, plan, grid); break
    case 'grid': case 'long': rowsOf(look, sizes, plan); break
    default: throw new Error('没有这种样式')
  }
  plan.photo ??= plan.photos[0]; plan.photos ??= [plan.photo]
  const xs = plan.photos.map(p => p.x), ys = plan.photos.map(p => p.y), x = Math.min(...xs), y = Math.min(...ys), a = plan.area = { x, y, w: Math.max(...plan.photos.map(p => p.x + p.w)) - x, h: Math.max(...plan.photos.map(p => p.y + p.h)) - y }, side = Math.min(a.w, a.h)
  plan.captionHome = home ? { x: home.x + home.w / 2, y: home.y + home.h / 2 } : { x: a.x + a.w / 2, y: a.y + a.h }
  plan.noteHome ??= { x: a.x + a.w / 2, y: a.y + a.h - side * .1 }
  if (text.caption) {
    let size = short * share
    const width = () => measure(text.caption, look.captionFont, size)
    // 印在一格里的放不下就缩小；印在相纸、胶片上的，不伸到外面
    if (plan.tiles.length || plan.panel && plan.panel.w < plan.width) size *= Math.min(1, home.w * (plan.tiles.length ? .9 : .84) / width())
    const sheet = plan.strip ?? plan.paper
    if (sheet) size *= Math.min(1, (plan.turned ? sheet.h : sheet.w) * .94 / width())
    plan.caption = place(plan, 'caption', look, width(), size, plan.turned)
  }
  if (text.note) { const size = side * .045; plan.note = place(plan, 'note', look, measure(text.note, look.noteFont, size), size, false) }
  return plan
}

// ── 字摆在哪里：位置相对照片记，换一张尺寸不同的照片也落在同样的地方。
// 0–1 在照片里，小于 0 在左（上）边框里，大于 1 在右（下）边框里。
function space(plan, turned) {
  const { x, y, w, h } = plan.area
  // 竖的胶片整条转了 90°，先在横着的胶片上摆好再转过去
  return turned ? { width: plan.height, height: plan.width, photo: { x: plan.height - y - h, y: x, w: h, h: w }, out: p => ({ x: p.y, y: plan.height - p.x }), back: p => ({ x: plan.height - p.y, y: p.x }) }
    : { width: plan.width, height: plan.height, photo: plan.area, out: p => p, back: p => p }
}
const position = (s, low, high, end) => s < 0 ? low * (1 + s) : s > 1 ? high + (end - high) * (s - 1) : low + (high - low) * s
const shareOf = (at, low, high, end) => at < low ? at / low - 1 : at > high ? 1 + (at - high) / (end - high) : (at - low) / (high - low)
const inside = (c, w, h, s, a = { x: 0, y: 0, w: s.width, h: s.height }) => ({ x: Math.min(Math.max(c.x, a.x + w / 2), a.x + a.w - w / 2), y: Math.min(Math.max(c.y, a.y + h / 2), a.y + a.h - h / 2) })
const holds = (a, p) => p.x >= a.x && p.x < a.x + a.w && p.y >= a.y && p.y < a.y + a.h
/** 相机在照片左右时，它那半边。放在里面的字不伸到照片上。 */
const halfOf = plan => plan.panel && plan.photo.w < plan.width ? plan.panel : null

function place(plan, kind, look, width, size, turned) {
  const s = space(plan, turned), scale = look[kind + 'Size'] ?? 1, p = s.photo, { panel, camera } = plan, half = halfOf(plan), home = plan[kind + 'Home']
  let spot = look[kind + 'Spot']
  // 相机不在上面时，照片上方没有地方，就放回原位
  if (panel && p.y === 0 && spot && !spot.byCamera && spot.y < 0) spot = null
  const area = half && (spot ? spot.byCamera : holds(half, home)) ? half : undefined, room = half ? (area ?? p).w : s.width
  const k = scale * Math.min(1, room * .94 / (width * scale), s.height * .98 / (size * 1.2 * scale)), w = width * k, h = size * 1.2 * k
  let at = home
  if (spot?.byCamera && panel) {
    // 跟着相机走；放得很低的，换到矮一些的那块就贴着它的下沿，不压到照片
    const x = camera.x - panel.x, y = camera.y - panel.y, low = y + camera.h
    at = { x: panel.x + position(spot.x, x, x + camera.w, panel.w), y: panel.y + (spot.y > 1 ? low + (spot.y - 1) * panel.unit : position(spot.y, y, low, panel.h)) }
    if (at.y > panel.y + panel.h) at.y = panel.y + panel.h - h / 2
  } else if (spot) at = { x: position(spot.x, p.x, p.x + p.w, s.width), y: position(spot.y, p.y, p.y + p.h, s.height) }
  return { ...s.out(inside(at, w, h, s, area)), w, h, size: size * k, turned }
}

/** 拖到 `at` 时该记下的位置；很靠近正中和原位时吸附过去。 */
export function spotFor(plan, kind, at, snap) {
  const box = plan[kind], s = space(plan, box.turned), home = plan[kind + 'Home'], p = s.photo, { panel, camera } = plan
  let c = inside(s.back(at), box.w, box.h, s)
  // 相机和照片各算一块，正中按所在的那块算
  const beside = panel && holds(panel, c) ? panel : null, whole = beside ?? (panel ? p : { x: 0, w: s.width }), middle = whole.x + whole.w / 2
  if (beside) c = inside(c, box.w, box.h, s, halfOf(plan) ?? undefined)
  if (Math.abs(c.x - middle) < snap) c.x = middle
  if (Math.abs(c.y - home.y) < snap) c.y = home.y
  if (c.y === home.y && Math.abs(c.x - home.x) < snap) return null
  if (beside) {
    const x = camera.x - panel.x, y = camera.y - panel.y, low = y + camera.h, at = c.y - panel.y
    return { x: shareOf(c.x - panel.x, x, x + camera.w, panel.w), y: at > low ? 1 + (at - low) / panel.unit : shareOf(at, y, low, panel.h), byCamera: true }
  }
  return { x: shareOf(c.x, p.x, p.x + p.w, s.width), y: shareOf(c.y, p.y, p.y + p.h, s.height) }
}

/** 字占的范围，成品坐标。 */
export const bounds = b => b.turned ? { x: b.x - b.h / 2, y: b.y - b.w / 2, w: b.h, h: b.w } : { x: b.x - b.w / 2, y: b.y - b.h / 2, w: b.w, h: b.h }
