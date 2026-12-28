// 动态：把画好的几张图和各处的位置交给着色器，一帧一帧画。画法在 shaders.js。
import { canvas } from './photo.js'
import { SHADERS, BRUSH } from './shaders.js'
import { noiseImage, linear } from './surfaces.js'

export const FPS = 30
/** 每种动态的名字、怎么动、几秒、用哪个录音（不写就和名字一样）。 */
export const MOTIONS = {
  eject: { name: '吐片', say: 'SX-70 吐出整张相纸，再慢慢显出画面', long: 4, sound: 'develop' },
  develop: { name: '显影', say: '相纸从灰白里慢慢显出画面' },
  peel: { name: '撕开', say: '揭开底片，露出照片' },
  negative: { name: '显影', say: '药水滴在负片上，波纹荡开，翻成照片' },
  lightbox: { name: '灯箱', say: '手推胶片放上灯箱，灯管跳两下点亮' },
  wash: { name: '水彩', say: '颜料在纸上晕开，画成水彩，再变成照片' },
  darkroom: { name: '暗房', say: '红灯下滴入药水，画面浮现，最后开灯' },
  emboss: { name: '压印', say: '白纸上铜版压下去，抬起来才有字' },
  shutter: { name: '快门', say: '相机对焦、按下快门，照片出来' },
  advance: { name: '过片', say: '先全黑，咔哒一声，照片一闪亮起' },
  projector: { name: '对焦', say: '幻灯机开灯、落片，慢慢对上焦' },
  focus: { name: '对焦', say: '照片从虚到实' },
  lay: { name: '落下', say: '照片一张张放到桌上', sound: 'card' },
  blocks: { name: '搭起', say: '色块一块块落下来，搭成一幅画' },
}
/** 各种样式能用的动态，第一个是默认。 */
export const CHOICES = { plain: ['wash', 'darkroom'], fade: ['focus'], emboss: ['emboss'], mondrian: ['blocks'], polaroid: ['eject', 'develop'], peel: ['peel'], film: ['negative', 'lightbox'], slide: ['advance', 'projector'], camera: ['shutter'], sony: ['shutter'], pair: ['lay'], pairCard: ['lay'], grid: ['lay'], long: ['lay'] }
export const motionOf = look => { const list = CHOICES[look.style], own = look.motions?.[look.style]; return list && (list.includes(own) ? own : list[0]) }
export const longOf = id => MOTIONS[id].long ?? 3

// ── 几种动态的时刻表。声音也按它对
/** 照片一张张放下：第一张落下的时刻、相隔多久、每张在空中多久。 */
export const landings = n => ({ first: .45, step: n > 1 ? Math.min(.72, 1.7 / (n - 1)) : 0, fall: .42 })
/** 蒙德里安的每一格碰到底的时刻。小格子紧跟着前一块，照片落下的前后多停一会儿。 */
export function dropTimes(tiles) {
  const whole = tiles.reduce((n, t) => n + t.w * t.h, 0), waits = tiles.slice(1).map((t, i) => t.paint === null ? 1.7 : tiles[i].paint === null ? 1.4 : t.w * t.h < whole * .03 ? .5 : 1), unit = Math.min(.34, 1.62 / Math.max(waits.reduce((a, b) => a + b, 0), 1)), times = [.42]
  for (const w of waits) times.push(times.at(-1) + w * unit)
  return times
}
/** 过片时的每一张：第几帧机器开始动、抽走上一张，第几帧到位、亮起来。 */
const CHANGES = [[[3, 24]], [[1, 14], [40, 57]], [[0, 9], [26, 38], [55, 67]], [[0, 7], [19, 28], [40, 49], [61, 70]], [[0, 6], [15, 23], [32, 40], [49, 57], [66, 74]]]
/** 过片的某一刻：旧片往左抽走，光门斜着关上；黑一会儿，新片从左边滑到位，光门斜着打开，先过曝再收回来。 */
function slideGate(time, count) {
  const changes = CHANGES[count - 1], exact = time * FPS, frame = Math.abs(exact - Math.round(exact)) < .01 ? Math.round(exact) : exact, index = Math.max(0, changes.findLastIndex(c => c[0] < frame)), gone = frame - changes[index][0], since = frame - changes[index][1]
  const flash = n => (1 + .5 * Math.max(0, 1 - n / 10)) ** 2.2, now = { slide: index, light: 1, gate: 2, closing: 0, shift: 0, speed: 0, tilt: 0 }
  if (index > 0 && gone < 3) return { ...now, slide: index - 1, closing: 1, gate: 1.85 - 1.5 * gone, shift: -.045 * gone ** 1.4, speed: .06 * Math.min(gone, 1.4), tilt: -.03 * gone }
  if (since < 0) return { ...now, gate: .5 + 1.7 * (since + 1), light: flash(0), shift: -.062 * (-since) ** .7, speed: .055, tilt: .017 * -since }
  return { ...now, light: flash(since) }
}
/** 三滴药水落在哪里（以短边为 1）、什么时候落下、多重。 */
export function waterDrops(width, height) {
  const short = Math.min(width, height)
  return (width >= height ? [[.33, .44, .22, 1], [.72, .62, .68, .8], [.55, .24, 1.02, .6]] : [[.44, .33, .22, 1], [.62, .72, .68, .8], [.28, .58, 1.02, .6]]).map(([x, y, at, weight]) => [x * width / short, y * height / short, at, weight])
}

// 水面：很多种驻波各按自己的快慢起伏，加起来就是这一刻的样子
const WATER = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
out vec4 result; uniform vec2 tray; uniform float t, calm, sway; uniform vec4 falls[6]; uniform sampler2D from; uniform ivec2 to;
const float PI = 3.14159265, depth = .13, bend = .25 * depth;
float hash(float n) { return fract(sin(n * 127.1 + 311.7) * 43758.5453); }
`
const WAVES = [`void main() {
  vec2 at = floor(gl_FragCoord.xy), k2 = PI * at / tray; float k = length(k2), sum = 0., turn = sqrt((32.7 * k + .0027 * k * k * k) * tanh(min(k * depth, 20.))), blur = turn / 60., seen = k > 0. ? sin(blur) / blur : 0.;
  for (int i = 0; i < 6; i++) {
    vec4 drop = falls[i]; float age = t - drop.z; if (age <= 0. || drop.w <= 0.) continue;
    float r = .020 * pow(drop.w, .333), kr = k * r;
    sum -= .060 * drop.w * PI * r * r * kr * kr * exp(-kr * kr / 2.) * cos(k2.x * drop.x) * cos(k2.y * drop.y) * cos(turn * age) * exp(-age * (.45 + .00006 * k * k)) * smoothstep(0., .04, age);
  }
  vec2 random = vec2(hash(at.x * 7. + at.y * 131.), hash(at.x * 53. + at.y * 17. + 5.));
  sum += sway * .0011 * (random.x - .5) * exp(-k * k / 260.) * sin(turn * t + 6.283 * random.y);
  result = vec4(1000. * sum * seen * calm * (at.x > 0. ? 2. : 1.) * (at.y > 0. ? 2. : 1.) / (tray.x * tray.y), 0., 0., 1.);
}`, `void main() {
  ivec2 at = ivec2(gl_FragCoord.xy); float x = gl_FragCoord.x / float(to.x) * tray.x; vec2 sum = vec2(0.); int n = textureSize(from, 0).x;
  for (int m = 0; m < n; m++) { float k = PI * float(m) / tray.x; sum += texelFetch(from, ivec2(m, at.y), 0).r * vec2(cos(k * x), -k * sin(k * x)); }
  result = vec4(sum, 0., 1.);
}`, `void main() {
  ivec2 at = ivec2(gl_FragCoord.xy); float y = gl_FragCoord.y / float(to.y) * tray.y; vec3 sum = vec3(0.); int n = textureSize(from, 0).y;
  for (int m = 0; m < n; m++) { float k = PI * float(m) / tray.y; vec2 a = texelFetch(from, ivec2(at.x, m), 0).rg; sum += vec3(a.y * cos(k * y), -k * a.x * sin(k * y), a.x * cos(k * y)); }
  result = vec4(sum / 1000., 1.);
}`, `void main() {
  ivec2 at = ivec2(gl_FragCoord.xy), last = to - 1; float scale = float(to.y) / tray.y * bend, light = 0.;
  for (int y = -7; y <= 7; y++) for (int x = -7; x <= 7; x++) { vec2 d = vec2(x, y) + scale * texelFetch(from, clamp(at + ivec2(x, y), ivec2(0), last), 0).xy; light += exp(-dot(d, d) / 1.62); }
  result = vec4(texelFetch(from, at, 0).xyz, light / (PI * 1.62));
}`]

const NAMES = ['size', 'photo', 'paper', 'screen', 'strip', 'camera', 'color', 'extra']
/**
 * 搭好一段动态，返回 { canvas, long, draw(秒), set(更换的), close() }。
 * `done` 是成品，`photo` 是照片，`more` 是另外要用的一张；`u` 是交给着色器的数；`boxes` 是一串四个数一组的位置；
 * `sway` 是水盘晃得多厉害（有水的才给）；`bloom` 是颜料走到各处要多远；`slides` 是过片时依次放的 { image, box, main }。
 */
export function stage(id, { done, photo, more, u, boxes, sway, bloom, slides }) {
  const { width, height } = done, view = canvas(width, height), gl = view.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true }), long = longOf(id)
  if (!gl) throw new Error('这个浏览器做不了动态，请更新系统或浏览器')
  const floats = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')
  const program = source => {
    const p = gl.createProgram()
    for (const [type, text] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main() { gl_Position = vec4(vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.), 0., 1.); }'], [gl.FRAGMENT_SHADER, source]]) {
      const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error('动态画不出来：' + gl.getShaderInfoLog(s))
      gl.attachShader(p, s)
    }
    gl.linkProgram(p)
    const spots = {}
    return { p, at: name => spots[name] ??= gl.getUniformLocation(p, name) }
  }
  const texture = (fill, { wrap = gl.CLAMP_TO_EDGE, mip = true, near } = {}) => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); fill()
    if (mip) gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, near ? gl.NEAREST : mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, near ? gl.NEAREST : gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap)
    return t
  }
  // 取样时自动变成线性光；透明的先乘好
  const picture = source => texture(() => { gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, source); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false) })
  const target = (tw, th, format) => { const t = texture(() => gl.texStorage2D(gl.TEXTURE_2D, 1, format, tw, th), { mip: false }), frame = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, frame); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, frame, tw, th, ok: gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE } }
  const bind = (p, name, unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(p.at(name), unit) }

  const main = program(SHADERS[id]), maps = { done: picture(done), photo: picture(photo), noise: texture(() => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1024, 1024, 0, gl.RGBA, gl.UNSIGNED_BYTE, noiseImage()), { wrap: gl.REPEAT }) }
  if (more) maps.more = picture(more)
  const films = slides?.map(s => ({ ...s, t: s.main ? maps.photo : picture(s.image) }))
  let values = { size: [width, height], ...u }

  let water = null
  if (sway && floats) {
    const short = Math.min(width, height), tray = [width / short + .24, height / short + .24], k = 384 / Math.min(...tray), s = tray.map(v => Math.round(v * k)), m = tray.map(v => Math.floor(v * 66))
    // 每一滴砸下去以后会弹起来一小柱，落回去再荡开一圈
    const falls = waterDrops(width, height).flatMap(([x, y, at, weight]) => [x + .12, y + .12, at, weight, x + .12, y + .12, at + .17, weight * .45])
    const steps = WAVES.map((source, i) => ({ ...target(...[m, [s[0], m[1]], s, s][i], gl.RGBA16F), program: program(WATER + source) }))
    if (steps.every(s => s.ok)) { maps.water = steps[3].t; water = time => {
      const calm = 1 - Math.min(1, Math.max(0, (time - 1.9) / .7))
      steps.forEach((s, i) => {
        const p = s.program
        gl.bindFramebuffer(gl.FRAMEBUFFER, s.frame); gl.viewport(0, 0, s.tw, s.th); gl.useProgram(p.p); bind(p, 'from', 0, i ? steps[i - 1].t : null)
        gl.uniform2f(p.at('tray'), ...tray); gl.uniform1f(p.at('t'), time); gl.uniform1f(p.at('calm'), calm); gl.uniform1f(p.at('sway'), sway); gl.uniform4fv(p.at('falls'), falls); gl.uniform2i(p.at('to'), s.tw, s.th)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
      })
    } }
  }
  if (bloom) {
    maps.arrive = texture(() => gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, bloom.width, bloom.height, 0, gl.RED, gl.FLOAT, bloom.far), { mip: false, near: true })
    // 照片先画成一块块平整的颜色，像用笔画的
    const k = Math.min(1, 800 / Math.min(photo.width, photo.height)), size = [Math.max(1, Math.floor(photo.width * k)), Math.max(1, Math.floor(photo.height * k))], p = program(BRUSH), pages = [0, 1].map(() => target(...size, gl.RGBA8))
    pages.forEach((page, i) => { gl.bindFramebuffer(gl.FRAMEBUFFER, page.frame); gl.viewport(0, 0, ...size); gl.useProgram(p.p); bind(p, 'photo', 0, i ? pages[0].t : maps.photo); gl.uniform2f(p.at('size'), ...size); gl.uniform1i(p.at('first'), i ? 0 : 1); gl.drawArrays(gl.TRIANGLES, 0, 3) })
    maps.paint = pages[1].t
  }

  return {
    canvas: view, long,
    set(next) { if (next.more) { gl.deleteTexture(maps.more); maps.more = picture(next.more) } values = { ...values, ...next.u } },
    draw(time) {
      water?.(time)
      const now = { ...values }
      if (films) {
        const g = slideGate(time, films.length), film = films[g.slide], b = film.box, side = Math.max(b.w, b.h)
        maps.slide = film.t; now.strip = [b.x, b.y, b.w, b.h]; now.extra = [g.light, g.shift * side, g.tilt, g.speed * side]; now.screen = [g.gate, g.closing, film.main ? 1 : 0, 0]
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, width, height); gl.useProgram(main.p)
      ;['done', 'photo', 'more', 'water', 'slide', 'arrive', 'noise', 'paint'].forEach((name, i) => bind(main, name, i, maps[name] ?? maps.done))
      for (const name of NAMES) { gl[name === 'size' ? 'uniform2f' : 'uniform4f'](main.at('u.' + name), ...(now[name] ?? [0, 0, 0, 0])) }
      gl.uniform1f(main.at('u.t'), Math.min(Math.max(time, 0), long)); gl.uniform1f(main.at('u.duration'), long); gl.uniform1i(main.at('wetness'), water ? 1 : 0)
      if (boxes) gl.uniform4fv(main.at('boxes'), boxes.flat())
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
    close() { gl.getExtension('WEBGL_lose_context')?.loseContext(); view.width = view.height = 1 },
  }
}
export const light = c => [...c.map(linear), 1]
