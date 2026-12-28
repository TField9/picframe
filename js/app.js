// 界面。每张照片各记各的样子；选样式、调颜色都只动当前这一张，马上看得到。
import { openPhoto, canvas } from './photo.js'
import { bounds, spotFor, checkMargins, poseKey, cameraSizes, BACKS, COLLAGES } from './layout.js'
import { FONTS, COVER, COVER_LINE, hex, palette, loadBack, fieldsFor, printed } from './draw.js'
import { prepare, paint, make, QUALITY, motionStage, coverParts, loadArt, sound } from './export.js'
import { MOTIONS, CHOICES, motionOf, longOf } from './motion.js'
import { samples } from './sample.js'
import { visits, meter } from './counter.js'

const $ = id => document.getElementById(id), rgb = (...v) => v.map(x => x / 255), WHITE = [1, 1, 1], BLACK = [0, 0, 0], CREAM = [.96, .92, .84]
const phone = /iPhone|iPad|Android/.test(navigator.userAgent) || /Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1
const STYLES = { plain: '留白', fade: '模糊渐隐', emboss: '压印', mondrian: '蒙德里安', polaroid: '拍立得', peel: '撕拉片', film: '胶片', slide: '幻灯机', camera: '理光 GR', sony: 'A7M4', pair: '双拼', pairCard: '双拼相纸', grid: '网格', long: '长图' }
const TABLE = [[.886, .886, .886], [.16, .16, .16]]
const BACK = { plain: [WHITE, BLACK], fade: [WHITE, BLACK], grid: [WHITE, BLACK], long: [WHITE, BLACK], pair: [WHITE, CREAM], emboss: [WHITE, CREAM, [.725, .765, .8]], slide: [BLACK, [.098, .09, .082], [.29, .275, .255], [.914, .894, .855]], polaroid: TABLE, peel: TABLE, pairCard: TABLE, film: [WHITE, BLACK], mondrian: [rgb(242, 242, 238), CREAM, [.8, .8, .79]], camera: [WHITE, [.745, .796, .859]], sony: [WHITE, [.745, .796, .859]] }
const RATIOS = { 自动: null, '1:1': [1, 1], '4:5': [4, 5], '3:4': [3, 4], '4:3': [4, 3], '3:2': [3, 2], '9:16': [9, 16] }
const DARK_RED = [.545, .102, .09]
const FIELDS = { camera: '相机', lens: '镜头', focal: '焦距', aperture: '光圈', shutter: '快门', iso: '感光度', date: '日期' }

const fresh = () => ({
  style: null, margins: { left: .0286, right: .0286, top: .15, bottom: .15 }, fade: { left: .12, right: .12, top: .12, bottom: .12 }, ratio: null, colors: {}, paper: WHITE, film: [.055, .045, .04],
  layout: 'corner', paint: 'photo', filmText: 'SAFETY FILM', filmFont: 'film', filmNumber: true,
  cameraTall: { place: 'left', stands: true, size: 1 }, cameraWide: { place: 'top', stands: false, size: 1 }, screenBorder: .025, titleFont: 'heavy', titleInk: DARK_RED,
  captionOn: false, fields: ['camera', 'focal', 'aperture', 'shutter', 'iso'], captionEdit: null, captionFont: 'helvetica', captionInk: 'auto', captionSize: 1, captionSpot: null,
  motions: {}, count: 4, slides: 1, coverTitle: '120 s', coverLine: COVER_LINE, coverFont: 'helvetica', coverInk: 'auto', coverSize: 1, coverLineSize: 1, cover: COVER,
  stampFont: 'futura', stampInk: 'auto', stampSize: 1, stampLineSize: 1,
  note: '', noteFont: 'script', noteInk: 'auto', noteSize: 1, noteSpot: null,
})
const shots = []
// 还没有照片时，先拿示例看样式；这时选好的样子，给放进来的第一张用
let sample = null
let current = -1, tab = 'style', wheel = null, ready = null, playing = null, busy = false

// ── 分份：拼图和过片从那一张起往后凑够张数，样子记在最前面那张上
const sizeOf = look => ['pair', 'pairCard'].includes(look.style) ? 2 : ['grid', 'long'].includes(look.style) ? look.count : look.style === 'slide' && motionOf(look) === 'advance' ? look.slides : 1
function groups() {
  const list = []
  for (let i = 0, number = 1; i < shots.length;) {
    const { look } = shots[i], size = Math.min(sizeOf(look), shots.length - i), photos = shots.slice(i, i + size).map(s => s.photo)
    // 过片时最后落下的那张是成品，排在最前面
    list.push({ opener: i, size, look, photos: look.style === 'slide' && size > 1 ? [photos.at(-1), ...photos.slice(0, -1)] : photos, number })
    if (look.style) number++
    i += size
  }
  return list
}
/** 正在看的这一份。 */
const trying = () => !shots.length
const now = () => { if (trying()) return sample && { opener: 0, size: sizeOf(sample.look), look: sample.look, photos: Array.from({ length: sizeOf(sample.look) }, (_, i) => sample.photos[i % 4]), number: 1, photo: sample.photos[0] }; const g = groups().find(g => current >= g.opener && current < g.opener + g.size); return g && { ...g, photo: g.photos[0] } }
const swapLooks = (a, b) => { [a.look, b.look] = [b.look, a.look] }
/** 后面的照片不够时，往前借还没选样式的。 */
function fill() {
  if (trying()) return
  const { opener, size, look } = now()
  let missing = sizeOf(look) - size, i = opener
  const bare = new Set(groups().filter(g => !g.look.style).map(g => g.opener))
  while (missing > 0 && bare.has(i - 1)) { i--; missing-- }
  if (i !== opener) swapLooks(shots[i], shots[opener])
}
function choose(style) {
  if (trying()) { sample.look.style = style; sample.picked = true; return }
  const g = now(), size = sizeOf({ ...g.look, style }), key = size > 1 && g.size > 1 ? g.opener : current
  // 拼图换成单张的样式时，只留给点着的那张，其余的回到各自原来的样子
  if (key !== g.opener) g.look.style = null
  shots[key].look.style = style; fill()
}
/** 前移、后移：拼图的位置不变，只是换了里面的照片；单张的样式跟着照片走。 */
function move(by) {
  const to = current + by
  if (to < 0 || to >= shots.length) return
  const fixed = groups().filter(g => g.size > 1).map(g => ({ index: g.opener, shot: shots[g.opener] }))
  shots.splice(to, 0, ...shots.splice(current, 1)); current = to
  for (const { index, shot } of fixed) if (shots[index] !== shot) swapLooks(shots[index], shot)
  everything(true)
}
/** 画的时候用的那份：底色按样式各记各的。 */
const full = look => ({ ...look, color: look.colors[look.style] ?? BACK[look.style]?.[0] })

// ── 小工具
function el(tag, attributes = {}, ...children) {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(attributes)) { if (k.startsWith('on') && typeof v === 'function') e[k] = v; else if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v; else if (k.startsWith('aria-') && v != null) e.setAttribute(k, v); else if (v === true) e.setAttribute(k, ''); else if (v !== false && v != null) e.setAttribute(k, v) }
  e.append(...children.flat().filter(c => c != null && c !== false))
  return e
}
let toastTimer
function toast(text) { $('toast').textContent = text; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true }, 4200) }

// ── 照片
async function add(files) {
  files = [...files]
  if (!files.length || busy) return
  const failed = []
  for (const [i, file] of files.entries()) {
    if (files.length > 1) toast(`正在打开 ${i + 1} / ${files.length}`)
    try {
      const photo = await openPhoto(file)
      photo.colors = palette(photo.view)
      const small = canvas(...fit(photo.width, photo.height, 160)); small.getContext('2d').drawImage(photo.view, 0, 0, small.width, small.height)
      // 刚放进来时先看原图，样式由用户自己选；看示例时已经选过的，第一张就用它
      const look = trying() && sample?.picked ? { ...structuredClone(sample.look), captionEdit: null } : fresh()
      if (trying() && sample) Object.assign(sample, { look: { ...fresh(), style: 'plain' }, picked: false })
      shots.push({ photo, look, thumb: small.toDataURL('image/jpeg', .8) })
      if (shots.length === 1 || i === 0) select(shots.length - 1); else strip()
    } catch (e) { console.warn(file.name, e); failed.push(e.message || '打不开') }
  }
  cameras()
  if (failed.length) toast(failed.length === 1 ? failed[0] : `${failed.length} 张打不开：${failed[0]}`)
  else if (files.length > 1) $('toast').hidden = true
  // 拼图要等后面几张都进来才完整，所以最后再画一遍
  everything(true)
}
// 相机图第一次放进照片时才读，读好了再画上
let asked = false
async function cameras() {
  if (asked) return
  asked = true
  const done = await Promise.allSettled(Object.keys(BACKS).map(loadBack)), bad = done.find(d => d.reason)
  if (bad) { asked = false; toast(bad.reason.message) }
  refresh(); if (tab === 'style') panel()
}
const fit = (w, h, long) => { const k = Math.min(1, long / Math.max(w, h)); return [w * k, h * k] }
function select(i) { current = i; wheel = null; stop(); if (!now()?.look.style) tab = 'style'; everything() }
function remove(i) {
  // 拼图最前面的那张移走了，后面的接着拼
  const g = groups().find(g => g.opener === i)
  if (g?.size > 1) swapLooks(shots[i], shots[i + 1])
  shots.splice(i, 1); select(Math.min(current, shots.length - 1))
}

function strip() {
  $('app').classList.toggle('bare', !shots.length)
  const all = groups(), of = i => all.find(g => i >= g.opener && i < g.opener + g.size)
  $('strip').replaceChildren(...shots.map((s, i) => el('div', { class: 'thumb' + (i === current ? ' on' : '') + (of(i).size > 1 ? ' part' : '') + (of(i).opener < i ? ' next' : ''), style: `background-image:url(${s.thumb})`, role: 'button', tabindex: 0, 'aria-label': `第 ${i + 1} 张`, 'aria-current': i === current, onclick: () => select(i), onkeydown: e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); select(i) } } },
    of(i).opener === i && s.look.style && el('em', {}, STYLES[s.look.style]), el('button', { class: 'bye', 'aria-label': '移走这张', onclick: e => { e.stopPropagation(); remove(i) } }, '✕'))))
  $('strip').children[current]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  $('export').disabled = !shots.some(s => s.look.style)
}

// ── 预览
let waiting = false
function refresh() { if (waiting) return; waiting = true; requestAnimationFrame(() => { waiting = false; preview() }) }

function place(w, h) {
  const stage = $('stage'), pad = Math.min(28, stage.clientWidth * .04), low = trying() ? 44 : 0, k = Math.min((stage.clientWidth - pad * 2) / w, (stage.clientHeight - pad * 2 - low) / h), width = w * k, height = h * k, x = (stage.clientWidth - width) / 2, y = (stage.clientHeight - low - height) / 2
  return { k, width, height, x, y }
}
function sit(view, p) { view.style.cssText = `position:absolute;left:${p.x}px;top:${p.y}px;width:${p.width}px;height:${p.height}px` }

function preview() {
  const s = now(), old = $('view')
  $('empty').hidden = $('tag').hidden = !trying(); old.hidden = !s; $('play').hidden = $('mute').hidden = !s?.look.style
  if (!s) { $('handles').replaceChildren(); return }
  const { photo, look } = s
  try { ready = look.style ? prepare(s.photos, full(look), s.number) : null } catch (e) { toast(e.message); return }
  const size = ready?.plan ?? photo, p = place(size.width, size.height), wide = ready ? ready.scene.wide : photo.wide, dpr = Math.min(3, devicePixelRatio || 1), k = Math.min(1, 1800 / (Math.max(p.width, p.height) * dpr))
  // 色彩空间定下来就不能改，所以每种各用一张画布
  const view = old.dataset.wide === String(wide) ? old : el('canvas', { id: 'view', 'data-wide': wide })
  if (view !== old) old.replaceWith(view)
  view.width = Math.round(p.width * dpr * k); view.height = Math.round(p.height * dpr * k); sit(view, p)
  if (ready) paint(view, ready)
  else { const ctx = view.getContext('2d', photo.wide ? { colorSpace: 'display-p3' } : {}); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(photo.view, 0, 0, view.width, view.height) }
  if (!dragging) handles(p)
}

// 字可以直接在预览里拖
let dragging = false
function handles(p) {
  $('handles').replaceChildren(...(!ready || playing || cover ? [] : ['caption', 'note'].filter(k => ready.plan[k]).map(kind => {
    const b = bounds(ready.plan[kind]), pad = 6
    const box = el('div', { class: 'handle', role: 'button', 'aria-label': kind === 'note' ? '拖动签名' : '拖动拍摄参数', style: `left:${p.x + b.x * p.k - pad}px;top:${p.y + b.y * p.k - pad}px;width:${b.w * p.k + pad * 2}px;height:${b.h * p.k + pad * 2}px` })
    box.onpointerdown = e => {
      const from = { x: e.clientX, y: e.clientY }, start = ready.plan[kind]
      box.setPointerCapture(e.pointerId); box.classList.add('on'); dragging = true; e.preventDefault()
      box.onpointermove = e => {
        now().look[kind + 'Spot'] = spotFor(ready.plan, kind, { x: start.x + (e.clientX - from.x) / p.k, y: start.y + (e.clientY - from.y) / p.k }, 7 / p.k)
        refresh(); requestAnimationFrame(() => { const b = ready.plan[kind] && bounds(ready.plan[kind]); if (b) { box.style.left = p.x + b.x * p.k - pad + 'px'; box.style.top = p.y + b.y * p.k - pad + 'px' } })
      }
      box.onpointerup = box.onpointercancel = () => { box.onpointermove = box.onpointerup = box.onpointercancel = null; dragging = false; refresh(); if (tab === 'text') panel() }
    }
    return box
  })))
}

// ── 动态
let speaker, soon
function stop() {
  clearTimeout(soon); uncover()
  if (!playing) return
  playing.live = false; playing.source?.stop(); playing.film?.canvas.remove(); playing.film?.close(); playing = null
  $('play').textContent = '▶ 看动态'; refresh()
}
/** 声音的开关。手机静音时声音也会响，所以每次打开网页都先静音，想听再开。 */
let muted = true
function mute(on) {
  muted = on; $('mute').classList.toggle('on', !on); $('mute').querySelector('span').textContent = on ? '静音' : '有声'; $('mute').title = on ? '打开声音' : '静音'; $('mute').setAttribute('aria-label', $('mute').title); $('mute').setAttribute('aria-pressed', !on)
  // iPhone 要在手指点下的这一刻打开，之后自动播放才出得了声；关掉时让出来，别人的音乐可以接着放
  if (!on) wake(); else { playing?.source?.stop(); speaker?.suspend(); if (navigator.audioSession) navigator.audioSession.type = 'auto' }
}
function wake() { if (navigator.audioSession) navigator.audioSession.type = 'playback'; speaker ??= new AudioContext(); speaker.resume() }

/** 换了相框，自己放一遍。 */
const calm = matchMedia('(prefers-reduced-motion: reduce)')
function playSoon() {
  clearTimeout(soon)
  if (!calm.matches) soon = setTimeout(() => { if (!playing && !cover && !$('sheet').open && now()?.look.style) play(true) }, 180)
}
async function play(auto) {
  if (playing) return stop()
  clearTimeout(soon); uncover()
  const s = now(), turn = playing = { live: true, auto }
  if (!auto) $('play').textContent = '■ 停'
  try {
    // iPhone 静音时也按媒体声音放
    if (!muted) wake()
    const look = full(s.look), { plan } = prepare(s.photos, look, s.number), [track] = await Promise.all([muted ? null : sound(s.photos, look, plan), loadArt(look)])
    // 先让按钮变过来，再搭画面
    await new Promise(r => setTimeout(r, 30))
    if (!turn.live) return
    const film = turn.film = motionStage(s.photos, look, s.number, 1280), p = place(plan.width, plan.height), { long } = film
    sit(film.canvas, p); film.draw(0); $('view').after(film.canvas); $('handles').replaceChildren()
    if (track && !muted) { turn.source = speaker.createBufferSource(); turn.source.buffer = track; turn.source.connect(speaker.destination); turn.source.start() }
    const start = performance.now(), step = () => { if (!turn.live) return; const t = (performance.now() - start) / 1000; film.draw(Math.min(t, long)); if (t < long + .4) requestAnimationFrame(step); else stop() }
    step()
  } catch (e) { console.warn(e); if (turn.live) { toast(e.message); stop() } }
}

// 撕拉片的封面只在动态里看得到：调它的时候，预览停在揭到一半的那一刻
let cover = null
function uncover() { if (!cover) return; cover.canvas.remove(); cover.close(); cover = null }
function onCover(edit, redraw = false) {
  const s = now(); edit(s.look); if (trying()) sample.picked = true
  if (playing) stop()
  const look = full(s.look)
  if (cover) { const { more, cover: u } = coverParts(look, cover.paper); cover.set({ more, u }) }
  else {
    try { cover = motionStage(s.photos, look, s.number, 1280) } catch (e) { toast(e.message); return }
    sit(cover.canvas, place(cover.plan.width, cover.plan.height)); $('view').after(cover.canvas); $('handles').replaceChildren()
  }
  cover.draw(.65)
  if (redraw) panel()
}

// ── 右边的面板
function change(edit, redraw = false) { edit(now().look); if (trying()) sample.picked = true; stop(); refresh(); if (redraw) panel() }

function tabs() {
  const s = now(), has = !!s?.look.style
  $('tabs').replaceChildren(...Object.entries({ style: '样式', adjust: '调整', text: '文字' }).map(([id, name]) => el('button', { role: 'tab', 'aria-selected': tab === id, disabled: !s || id !== 'style' && !has, onclick: () => { tab = id; wheel = null; tabs(); panel(true) } }, name)))
}
const lead = text => el('p', { class: 'lead' }, text), part = (title, ...rest) => el('div', {}, title && lead(title), ...rest)
const chips = (list, on, pick, even) => el('div', { class: 'chips' + (even ? ' even' : '') }, Object.entries(list).map(([id, name]) => el('button', { class: on(id) ? 'on' : '', 'aria-pressed': on(id), onclick: () => pick(id) }, name)))
function slider(name, value, low, high, step, show, input) {
  const out = el('output', {}, show(value))
  return el('label', { class: 'slide' }, name, el('input', { type: 'range', min: low, max: high, step, value, oninput: e => { const v = Number(e.target.value); out.textContent = show(v); input(v) } }), out)
}
const percent = v => (v * 100).toFixed(1).replace(/\.0$/, '') + '%'
const same = (a, b) => Array.isArray(a) && Array.isArray(b) && a.every((v, i) => Math.abs(v - b[i]) < .002)

// 调色盘：色相和鲜艳在圆盘上，明暗单独一条，互不影响
function toHSV([r, g, b]) { const v = Math.max(r, g, b), d = v - Math.min(r, g, b); return { h: d ? ((v === r ? (g - b) / d + 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4) % 6) / 6 : 0, s: v ? d / v : 0, v } }
const toRGB = ({ h, s, v }) => [5, 3, 1].map(n => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)) })
function colors(id, title, list, value, pick) {
  const s = now(), known = [...list, ...s.photo.colors], box = el('div', {}), row = el('div', { class: 'colors' })
  const mark = value => { [...row.children].forEach(b => b.classList.toggle('on', b.color ? b.color === value || same(b.color, value) : b.more ? Array.isArray(value) && !known.some(c => same(c, value)) : false)) }
  const button = c => { const b = el('button', { style: `background:${hex(c)}`, 'aria-label': '颜色 ' + hex(c), onclick: () => { pick(c); value = c; mark(c); if (wheel?.id === id) { wheel.tone = toHSV(c); dial() } } }); b.color = c; return b }
  const word = ([c, name]) => { const b = el('button', { class: 'text', onclick: () => { pick(c); value = c; mark(c) } }, name); b.color = c; return b }
  const more = el('button', { class: 'more', 'aria-label': '调色盘', onclick: () => { wheel = wheel?.id === id ? null : { id, tone: toHSV(Array.isArray(value) ? value : [.93, .62, .2]) }; dial() } }); more.more = true
  row.append(...list.map(c => typeof c[0] === 'string' ? word(c) : button(c)), ...s.photo.colors.map(button), more)
  const dial = () => {
    box.querySelector('.wheel')?.remove()
    if (wheel?.id !== id) return
    const { tone } = wheel, knob = el('i'), disc = el('div', { class: 'disc', 'aria-label': '色盘' }, knob), send = () => { value = toRGB(tone); show(); pick(value); mark(value) }
    const show = () => { const a = tone.h * Math.PI * 2; knob.style.left = 50 + Math.cos(a) * tone.s * 50 + '%'; knob.style.top = 50 + Math.sin(a) * tone.s * 50 + '%'; knob.style.background = hex(toRGB(tone)); disc.style.setProperty('--dim', 1 - Math.max(tone.v, .35)) }
    const at = e => { const r = disc.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 2 - 1, y = (e.clientY - r.top) / r.height * 2 - 1; tone.h = (Math.atan2(y, x) / Math.PI / 2 + 1) % 1; tone.s = Math.min(1, Math.hypot(x, y)); send() }
    disc.onpointerdown = e => { disc.setPointerCapture(e.pointerId); at(e); disc.onpointermove = at }; disc.onpointerup = disc.onpointercancel = () => { disc.onpointermove = null }
    box.append(el('div', { class: 'wheel' }, disc, slider('明暗', tone.v, 0, 1, .005, percent, v => { tone.v = v; send() }))); show()
  }
  mark(value); box.append(lead(title), row); dial()
  return box
}
const fonts = (on, pick) => part('字体', el('div', { class: 'fonts' }, Object.entries(FONTS).map(([id, f]) => el('button', { class: on === id ? 'on' : '', 'aria-label': f.name, onclick: () => pick(id) }, el('span', { style: `font:${f.css.replace('{}', 17)}` }, 'Ag'), el('small', {}, f.name)))))

function panel(top) {
  const s = now(), box = $('panel'), scroll = top ? 0 : box.scrollTop, look = s?.look
  let list = []
  if (!s) list = []
  else if (tab === 'style') {
    const after = trying() ? sample.photos : shots.slice(s.opener).map(s => s.photo)
    const card = ([id, name]) => {
      const art = canvas(...fit(s.photo.width, s.photo.height, 10)), b = el('button', { class: look.style === id ? 'on' : '', 'aria-pressed': look.style === id, onclick: () => { stop(); choose(id); refresh(); strip(); tabs(); panel(); playSoon() } }, art, name)
      // 照片不够时先用同一张顶着，看得出拼好的样子
      const own = { ...look, style: id, captionOn: false, note: '' }, photos = COLLAGES.includes(id) ? Array.from({ length: sizeOf(own) }, (_, i) => after[i % after.length]) : [s.photo]
      const ready = prepare(photos, full(own), s.number), [w, h] = fit(ready.plan.width, ready.plan.height, 260); art.width = w; art.height = h; paint(art, ready, { room: 260 })
      return b
    }, some = multi => el('div', { class: 'styles' }, Object.entries(STYLES).filter(([id]) => COLLAGES.includes(id) === multi).map(card))
    list = [part('单张', some(false)), part('拼图（几张照片拼成一张）', some(true))]
    if (look.style) list.push(short(s), shots.length > 1 && el('div', { class: 'chips even' }, el('button', { disabled: current === 0, onclick: () => move(-1) }, '← 前移'), el('button', { disabled: current === shots.length - 1, onclick: () => move(1) }, '后移 →')), shots.length > sizeOf(look) && el('button', { class: 'wide', onclick: useForAll }, '用到全部照片'), el('button', { class: 'wide', onclick: () => { change(l => { l.style = null }); strip(); tabs(); panel() } }, '不加边框'))
    else list.unshift(el('p', { class: 'hint' }, '选一个样式，给这张照片加上边框'))
  } else if (tab === 'adjust') list = adjust(look)
  else list = text(look, s)
  const across = top ? [] : [...box.querySelectorAll('.styles')].map(row => row.scrollLeft)
  box.replaceChildren(...list.flat().filter(Boolean)); box.scrollTop = scroll
  // 手机上样式是横着一排：停在原来的地方；刚打开时让选中的露出来
  box.querySelectorAll('.styles').forEach((row, i) => { const on = row.querySelector('.on'); row.scrollLeft = across[i] ?? (on ? on.offsetLeft - row.offsetLeft - row.clientWidth / 2 + on.offsetWidth / 2 : 0) })
}

/** 拼图还差几张。 */
const short = s => { if (trying()) return false; const more = sizeOf(s.look) - s.size; return more > 0 && el('button', { class: 'wide', onclick: () => $('file').click() }, `还差 ${more} 张，加照片`) }

function useForAll() {
  const { look, opener } = now(), size = sizeOf(look), mine = structuredClone(look)
  // 手写的参数只属于这一张
  shots.forEach((s, i) => { s.look = i % size ? { ...fresh(), ...structuredClone(mine), style: null } : { ...structuredClone(mine), captionEdit: i === opener ? mine.captionEdit : null } })
  everything(true); toast(`${shots.length} 张都用上了「${STYLES[look.style]}」`)
}

function adjust(look) { return [short(now()), ...styleOptions(look), ...moves(look)] }
/** 有两种动态的样式可以挑；挑完马上放一遍。 */
function moves(look) {
  const list = CHOICES[look.style], id = motionOf(look)
  const slides = id === 'advance' && chips({ 1: '1 张', 2: '2 张', 3: '3 张', 4: '4 张', 5: '5 张' }, k => look.slides === +k, k => { change(l => { l.slides = +k }); fill(); everything(true) }, true)
  return [part('动态', list.length > 1 && chips(Object.fromEntries(list.map(m => [m, MOTIONS[m].name])), m => m === id, m => { change(l => { l.motions = { ...l.motions, [l.style]: m } }); fill(); everything(true); play() }, true), el('p', { class: 'hint under' }, MOTIONS[id].say)), slides && part('一次放几张（最后一张是成品）', slides)]
}
const inkRow = (id, title, value, pick, auto = '自动') => colors(id, title, [['auto', auto], ['black', '黑'], ['white', '白']], value, pick)
const zoom = (name, value, input) => slider(name, value, .5, 2.5, .05, v => Math.round(v * 100) + '%', input)
function styleOptions(look) {
  const id = look.style, back = title => colors('back', title, BACK[id], full(look).color, c => change(l => { l.colors[id] = c }))
  const ratio = () => part('成品比例', chips(Object.fromEntries(Object.keys(RATIOS).map(k => [k, k])), k => String(RATIOS[k]) === String(look.ratio), k => change(l => { l.ratio = RATIOS[k] }, true)))
  if (id === 'plain') {
    const set = m => l => { const next = { ...l.margins, ...m }; if (!checkMargins(next, l.ratio)) l.margins = next }, m = look.margins
    const presets = { thin: '细边留白', equal: '四边等宽', post: '4:5 发帖' }, is = { thin: m.left === .0286 && m.top === .15 && !look.ratio, equal: m.left === .04 && m.top === .04 && !look.ratio, post: m.left === .04 && m.top === .04 && String(look.ratio) === '4,5' }
    return [part('常用', chips(presets, k => is[k], k => change(l => { l.margins = k === 'thin' ? fresh().margins : { left: .04, right: .04, top: .04, bottom: .04 }; l.ratio = k === 'post' ? [4, 5] : null }, true), true)),
      part('边距（占成品宽度）', slider('左右', m.left, 0, .3, .001, percent, v => change(set({ left: v, right: v }))), slider('上', m.top, 0, .6, .001, percent, v => change(set({ top: v }))), slider('下', m.bottom, 0, .6, .001, percent, v => change(set({ bottom: v })))), ratio(), back('边框颜色')]
  }
  if (id === 'fade') return [part('边框', slider('宽窄', look.fade.left, .03, .3, .001, percent, v => change(l => { l.fade = { left: v, right: v, top: v, bottom: v } }))), ratio(), back('渐隐到')]
  if (id === 'polaroid') return [colors('paper', '相纸', [WHITE, CREAM, [.08, .08, .08]], look.paper, c => change(l => { l.paper = c })), back('背景')]
  if (id === 'peel') {
    const words = (key, name) => el('input', { class: 'field', value: look[key], maxlength: 60, placeholder: '不印字', 'aria-label': name, onfocus: () => cover || onCover(() => {}), oninput: e => onCover(l => { l[key] = e.target.value }) })
    return [colors('paper', '相纸', [WHITE, CREAM, [.08, .08, .08]], look.paper, c => change(l => { l.paper = c })), back('背景'),
      colors('cover', '封面（盖在照片上，动态一开头就揭开）', [COVER, [.95, .95, .93], [.725, .565, .373], [.43, .12, .14], [.118, .184, .302]], look.cover, c => onCover(l => { l.cover = c })),
      part('封面的字', words('coverTitle', '封面的大字'), words('coverLine', '封面的小字')), fonts(look.coverFont, f => onCover(l => { l.coverFont = f }, true)), inkRow('coverInk', '字的颜色', look.coverInk, c => onCover(l => { l.coverInk = c })),
      part('', zoom('大字', look.coverSize, v => onCover(l => { l.coverSize = v })), zoom('小字', look.coverLineSize, v => onCover(l => { l.coverLineSize = v })))]
  }
  if (id === 'emboss') return [back('纸张颜色'), fonts(look.stampFont, f => change(l => { l.stampFont = f }, true)), inkRow('stamp', '字的颜色', look.stampInk, c => change(l => { l.stampInk = c }), '无色'),
    part('字的大小', zoom('名字', look.stampSize, v => change(l => { l.stampSize = v })), !look.captionOn && zoom('参数', look.stampLineSize, v => change(l => { l.stampLineSize = v }))), !Object.values(now().photo.shot).some(Boolean) && el('p', { class: 'hint' }, '这张照片里没有记录相机和参数，可以在“文字”里自己写')]
  if (id === 'slide') return [back('墙面颜色')]
  if (id === 'pair') return [back('纸张颜色')]
  if (id === 'pairCard') return [colors('paper', '相纸', [WHITE, CREAM, [.08, .08, .08]], look.paper, c => change(l => { l.paper = c })), back('背景')]
  if (id === 'grid' || id === 'long') return [part('几张拼在一起', chips({ 2: '2', 3: '3', 4: '4', 6: '6', 9: '9' }, k => look.count === +k, k => { change(l => { l.count = +k }); fill(); everything(true) }, true)), back('边框颜色')]
  if (id === 'mondrian') return [part('格子', chips({ corner: '左和下', around: '四周', below: '只在下面' }, k => look.layout === k, k => change(l => { l.layout = k }, true), true)), part('色块', chips({ photo: '取自照片', classic: '红黄蓝' }, k => look.paint === k, k => change(l => { l.paint = k }, true), true)), back('留空的格子')]
  if (BACKS[id]) {
    const key = poseKey(now().photo.width, now().photo.height), pose = look[key], [low, high] = cameraSizes(pose), set = more => change(l => { l[key] = { ...l[key], ...more }; l[key].size = Math.min(l[key].size, cameraSizes(l[key])[1]) }, true)
    return [part(key === 'cameraTall' ? '相机在照片的哪边（竖照片）' : '相机在照片的哪边（横照片）', chips({ top: '上', bottom: '下', left: '左', right: '右' }, k => pose.place === k, k => set({ place: k }), true)),
      part('机身', chips({ level: '横着', upright: '竖着' }, k => pose.stands === (k === 'upright'), k => set({ stands: k === 'upright' }), true), slider('大小', pose.size, low, high, .01, v => Math.round(v * 100) + '%', v => change(l => { l[key] = { ...l[key], size: v } })), slider('黑边', look.screenBorder, 0, .1, .005, percent, v => change(l => { l.screenBorder = v }))),
      back('背景'), colors('title', '相机名字', [DARK_RED, ['black', '黑'], ['white', '白']], look.titleInk, c => change(l => { l.titleInk = c })), fonts(look.titleFont, f => change(l => { l.titleFont = f }, true))]
  }
  return [colors('film', '胶片', [[.055, .045, .04], [.2, .1, .05], [.78, .46, .24]], look.film, c => change(l => { l.film = c })), back('背景'),
    part('片边的字', el('input', { class: 'field', value: look.filmText, maxlength: 60, placeholder: '不印字', 'aria-label': '片边的字', oninput: e => change(l => { l.filmText = e.target.value }) })), el('div', { class: 'group' }, el('button', { class: look.filmNumber ? 'on' : '', onclick: () => change(l => { l.filmNumber = !l.filmNumber }, true) }, '编号和条码')), fonts(look.filmFont, f => change(l => { l.filmFont = f }, true))]
}

function text(look, s) {
  const more = (kind) => [fonts(look[kind + 'Font'], f => change(l => { l[kind + 'Font'] = f }, true)), inkRow(kind, '颜色', look[kind + 'Ink'], c => change(l => { l[kind + 'Ink'] = c }), look.style === 'emboss' ? '无色' : '自动'),
    slider('大小', look[kind + 'Size'], .5, 3, .02, v => Math.round(v * 100) + '%', v => change(l => { l[kind + 'Size'] = v })), look[kind + 'Spot'] && el('button', { class: 'wide', onclick: () => change(l => { l[kind + 'Spot'] = null }, true) }, '放回原位')]
  const list = [!COLLAGES.includes(look.style) && el('div', { class: 'group' }, el('button', { class: look.captionOn ? 'on' : '', 'aria-pressed': look.captionOn, onclick: () => change(l => { l.captionOn = !l.captionOn }, true) }, '拍摄参数'))]
  if (look.captionOn && list[0]) {
    const has = Object.fromEntries(fieldsFor(look.style).filter(k => s.photo.shot[k]).map(k => [k, FIELDS[k]])), line = printed(look, s.photo.shot)
    list.push(Object.keys(has).length ? chips(has, k => look.fields.includes(k), k => change(l => { l.fields = l.fields.includes(k) ? l.fields.filter(f => f !== k) : [...l.fields, k]; l.captionEdit = null }, true)) : el('p', { class: 'hint' }, '这张照片里没有记录参数，可以自己写'),
      el('input', { class: 'field', value: look.captionEdit ?? line, maxlength: 120, placeholder: '要印的参数', 'aria-label': '要印的参数', oninput: e => change(l => { l.captionEdit = e.target.value }) }), more('caption'))
  }
  list.push(part('签名或一句话', el('input', { class: 'field', value: look.note, maxlength: 80, placeholder: '写在照片上', 'aria-label': '签名或一句话', oninput: e => { const had = !!look.note.trim(); change(l => { l.note = e.target.value }); if (had !== !!e.target.value.trim()) { const at = e.target.selectionStart; panel(); const f = $('panel').querySelector('[aria-label="签名或一句话"]'); f.focus(); f.setSelectionRange(at, at) } } })))
  if (look.note.trim()) list.push(...more('note').flat())
  if (look.captionOn && list[0] || look.note.trim()) list.push(el('p', { class: 'hint' }, '在预览里按住字，可以拖到别的地方'))
  return list.flat()
}

// ── 导出
let range = 'one', result = null, quality = 'normal'
const sheet = (...rows) => { $('sheet').replaceChildren(el('div', { class: 'box' }, ...rows.flat().filter(Boolean))); if (!$('sheet').open) { $('sheet').showModal(); $('sheet').focus() } }
const head = title => [el('i', { class: 'mark' }), el('p', { class: 'title' }, title)]
const close = () => $('sheet').close()

function ask() {
  stop()
  const g = now(), pack = g => ({ photos: g.photos, look: full(g.look), number: g.number }), framed = groups().filter(g => g.look.style), one = g.look.style ? [g] : null
  if (!one) range = 'all'
  else if (framed.length < 2) range = 'one'
  const picked = range === 'one' ? one : framed, list = picked.map(pack), bare = shots.length - framed.reduce((n, g) => n + g.size, 0), unit = framed.some(g => g.size > 1) ? '份' : '张', times = [...new Set(list.map(s => longOf(motionOf(s.look))))].sort().join('–')
  const longest = Math.max(...list.map(s => longOf(motionOf(s.look)))), size = Math.ceil(QUALITY[quality].bitrate * longest / 8e6)
  const kind = (id, name, say) => el('button', { class: 'kind ' + (id === 'photo' ? 'blue' : 'yellow'), onclick: () => run(list, id) }, el('b', {}, name), el('small', {}, say))
  sheet(head('导出'), one && framed.length > 1 && [el('button', { class: 'half left' + (range === 'one' ? ' on' : ''), onclick: () => { range = 'one'; ask() } }, `当前这${unit}`), el('button', { class: 'half' + (range === 'all' ? ' on' : ''), onclick: () => { range = 'all'; ask() } }, `全部 ${framed.length} ${unit}`)],
    range === 'all' && bare > 0 && el('p', { class: 'say hint' }, `没选样式的 ${bare} 张不导出`),
    kind('photo', '照片', '原尺寸、最高质量'), kind('video', '实况视频', `${times} 秒，有声音，长边 ${QUALITY[quality].long}，${list.length > 1 ? '每段' : ''}不超过 ${size} MB`), el('div', { class: 'tiers' }, el('small', {}, '视频画质'), el('div', { class: 'chips even' }, [['small', '小', '省空间'], ['normal', '标准', '最稳定'], ['high', '高清', '最清楚']].map(([id, name, say]) => el('button', { class: quality === id ? 'on' : '', 'aria-pressed': quality === id, onclick: () => { quality = id; ask() } }, name, el('small', {}, say)))),
      quality === 'high' && el('p', { class: 'hint' }, '有的 Windows 电脑和旧安卓手机放不了，发给别人建议用标准')), el('button', { class: 'full quiet', onclick: close }, '取消'))
}

async function run(list, kind) {
  const bar = el('i', { class: 'bar' }), say = el('p', { class: 'say' }, '正在做…')
  busy = true; result = null
  sheet(head('导出'), say, bar)
  try {
    const { files, silent } = await make(list, kind, (share, i) => { bar.style.setProperty('--done', share * 100 + '%'); say.textContent = list.length > 1 ? `正在做第 ${i + 1} 份，共 ${list.length} 份` : `正在做… ${Math.round(share * 100)}%` }, quality)
    result = files
    const note = silent ? '这个浏览器做不了声音，视频是无声的。' : ''
    pour()
    const shares = phone && navigator.canShare?.({ files })
    if (!shares) await download(files)
    if (shares) sheet(head('做好了'), el('p', { class: 'say' }, `点下面的按钮，再选“${files.length > 1 ? '保存项目' : files[0].type.startsWith('video') ? '保存视频' : '保存图像'}”。${note}`), el('button', { class: 'full yellow', onclick: share }, '存到手机'), el('button', { class: 'full quiet', onclick: close }, '关闭'))
    else sheet(head('做好了'), el('p', { class: 'say' }, (files.length > 1 ? '已打包存到“下载”。' : '已存到“下载”。') + note), el('button', { class: 'full yellow', onclick: close }, '好'))
  } catch (e) { console.warn(e); sheet(head('没做成'), el('p', { class: 'say' }, e.message || '换一张照片试试'), el('button', { class: 'full yellow', onclick: close }, '好')) } finally { busy = false }
}
async function share() { try { await navigator.share({ files: result }); close() } catch (e) { if (e.name !== 'AbortError') toast('没存成：' + e.message) } }
async function download(files) {
  const { zip } = await import('./movie.js'), blob = files.length > 1 ? await zip(files) : files[0], url = URL.createObjectURL(blob)
  el('a', { href: url, download: files.length > 1 ? `PicFrame-${files.length}.zip` : files[0].name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 120000)
}

// ── 请我喝杯咖啡：每导出一次，底下的杯子涨一截，第三次倒满、冒热气。
// 手机扫不了自己屏幕里的码，所以给一个保存
const FULL = 3, CUP = 'picframe-cup'
let cup = 0, shown = 0
try { cup = Math.min(FULL, Math.max(0, Number(localStorage.getItem(CUP)) || 0)) } catch { /* 不让读就从空杯开始 */ }
/** 又导出了一次。 */
function pour() {
  if (cup === FULL) return
  cup++; try { localStorage.setItem(CUP, cup) } catch { /* 不让存就算了 */ }
}
/** 小窗关上、看得见杯子了，咖啡才涨。 */
function fillCup() {
  const button = $('tip'), risen = cup > shown; shown = cup
  button.dataset.cup = cup; button.classList.remove('poured', 'sway'); if (risen) { void button.offsetWidth; button.classList.add('poured') }
}
/** 隔一阵自己轻轻晃一下、冒两缕热气。看不见、开着小窗、在看动态时不动。 */
function sway() {
  if (document.hidden || $('sheet').open || playing) return
  const button = $('tip'); button.classList.remove('poured', 'sway'); void button.offsetWidth; button.classList.add('sway')
}
setTimeout(() => { sway(); setInterval(sway, 18000) }, 5000)

/** 两张码并排的小窗。能直接打开的给链接，不能的给保存。 */
const codes = (title, cards, say) => { stop(); sheet(head(title), el('div', { class: 'tips' }, cards.map(([src, name, color, link]) => el('div', { class: 'tip' }, el('b', { class: color }, name), el('div', { class: 'print' }, el('img', { src, alt: name + '的码', width: 300, height: 300 })),
  link ? el('a', { class: 'quiet', href: link, target: '_blank', rel: 'noopener noreferrer' }, '打开主页') : el('button', { class: 'quiet', onclick: () => keep(src, name) }, '保存图片')))), el('p', { class: 'say hint' }, say), el('button', { class: 'full quiet', onclick: close }, '关闭')) }
const tip = () => codes('请我喝杯咖啡', [['tip/wechat.png', '微信', 'yellow'], ['tip/alipay.png', '支付宝', 'blue']], phone ? '保存后，在微信或支付宝的扫一扫里从相册选它。' : '用手机上的微信或支付宝扫一扫。')
const follow = () => codes('关注我', [['follow/xiaohongshu.png', '小红书', 'red', 'https://xhslink.com/m/9awL53pd6wH'], ['follow/douyin.png', '抖音', 'white']], phone ? '抖音保存后从相册扫，或直接搜 TField。' : '用手机上的小红书或抖音扫一扫，或直接搜 TField。')
async function keep(src, name) {
  try {
    const file = new File([await (await fetch(src)).blob()], `PicFrame-${name}.png`, { type: 'image/png' })
    if (phone && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }); else await download([file])
  } catch (e) { if (e.name !== 'AbortError') toast('没存成：' + e.message) }
}
$('tip').onclick = tip
$('me').onclick = follow
$('sheet').addEventListener('close', fillCup)
shown = cup; fillCup()

// ── 接上
function everything(stay) { strip(); tabs(); panel(stay !== true); refresh() }
$('add').onclick = $('empty').onclick = () => $('file').click()
$('file').onchange = e => { const list = [...e.target.files]; e.target.value = ''; add(list) }
$('play').onclick = () => { if (playing?.auto) stop(); play() }; $('mute').onclick = () => { const was = playing; mute(!muted); if (was && !muted) { stop(); play(was.auto) } }; mute(true); $('export').onclick = ask
$('sheet').oncancel = e => { if (busy) e.preventDefault() }
document.ondragover = e => { e.preventDefault(); $('stage').classList.add('over') }
document.ondragleave = e => { if (!e.relatedTarget) $('stage').classList.remove('over') }
document.ondrop = e => { e.preventDefault(); $('stage').classList.remove('over'); add([...e.dataTransfer.files].filter(f => f.type.startsWith('image/') || /\.(heic|heif|tiff?)$/i.test(f.name))) }
new ResizeObserver(() => { stop(); refresh() }).observe($('stage'))
everything()
samples().then(photos => { sample = { photos, look: { ...fresh(), style: 'plain' }, picked: false }; if (trying()) { everything(); cameras() } }).catch(e => console.warn(e))
visits().then(n => $('count').append(meter(n))).catch(e => { $('count').remove(); console.warn('计数器', e.message) })
// 自己检查时用
export const inside = { shots, now, groups, choose, move, add, make, full, select, get result() { return result }, refresh: everything }
if (location.hostname === '127.0.0.1' || location.hostname === 'localhost') window.picframe = inside
