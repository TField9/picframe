// 动态的画法，由 App 的 motion.msl 逐段改写成 WebGL2，数字都一样。在线性光里算，最后一帧就是成品本身。
// 贴图：done 成品，photo 照片，more 另外要用的一张（各段不同），noise 噪声。
const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
struct U { vec2 size; float t, duration; vec4 photo, paper, screen, strip, camera, color, extra; };
uniform U u; uniform vec4 boxes[32]; uniform bool wetness;
uniform sampler2D done, photo, more, water, slide, arrive, noise, paint;
out vec4 result;
const float PI = 3.14159265, rim = 0.12, bend = 0.25 * 0.13;
#define sat(x) clamp(x, 0., 1.)
vec2 place() { return vec2(gl_FragCoord.x, u.size.y - gl_FragCoord.y); }
float ramp(float a, float b, float x) { x = sat((x - a) / (b - a)); return x * x * x * (x * (x * 6. - 15.) + 10.); }
float hash(float n) { return fract(sin(n * 127.1 + 311.7) * 43758.5453); }
bool within(vec2 p, vec4 b) { return all(greaterThanEqual(p, b.xy)) && all(lessThan(p, b.xy + b.zw)); }
vec3 encode(vec3 c) { c = sat(c); return mix(1.055 * pow(c, vec3(1. / 2.4)) - .055, c * 12.92, lessThanEqual(c, vec3(.0031308))); }
// 最后半秒平稳地落到成品上
vec3 settle(vec3 c, vec2 p) { return mix(c, textureLod(done, p / u.size, 0.).rgb, ramp(u.duration - .55, u.duration - .05, u.t)); }
// 写出前加一点抖动，渐变不出色带
void put(vec3 c) { float n = textureLod(noise, (place() - .5) / 1024. + fract(vec2(u.t * 7.13, u.t * 3.71)), 0.).a; result = vec4(encode(c) + (n - .5) / 255., 1.); }
float luma(vec3 c) { return dot(c, vec3(0.2290, 0.6917, 0.0793)); }
// 长边 1440 时的一个像素有多大；噪声的疏密按它算，大图小图看起来一样。
float grid() { return max(u.size.x, u.size.y) / 1440.; }
// 写出前加一点抖动，渐变不出色带。
// 最后半秒平稳地落到成品上，字和水印也在这时完全到位；结束时就是成品。
// 离方框有多远，框里为 0。
float apart(vec2 p, vec4 b) { return length(max(max(b.xy - p, p - b.xy - b.zw), 0.)); }
float soft(float x, float a, float b, float w) { return smoothstep(a - w, a + w, x) * (1. - smoothstep(b - w, b + w, x)); }
float bump(float a, float b, float c, float x) { return ramp(a, b, x) * (1. - ramp(b, c, x)); }
// 镜头那种圆盘虚化：亮点会散成光斑。radius 为像素，count 是取多少个点。
vec3 disc(sampler2D image, vec2 p, vec2 size, float radius, vec4 keep, float glow, int count) {
  if (radius < 0.4) return textureLod(image, p / size, 0.).rgb;
  float lod = max(0.0, log2(radius * 2.1 / sqrt(float(count))) + 0.55);
  vec3 sum = vec3(0.); float weight = 0.;
  for (int i = 0; i < count; i++) {
    float r = sqrt((float(i) + .5) / float(count)) * radius, a = float(i) * 2.39996323;
    vec2 q = p + vec2(cos(a), sin(a)) * r;
    // 虚化只取照片里的颜色，边上按镜像接。
    vec2 k = (q - keep.xy) / keep.zw; k = 1. - abs(1. - mod(abs(k), 2.)); q = keep.xy + k * keep.zw;
    vec3 c = textureLod(image, q / size, float(lod)).rgb;
    float w = 1. + glow * pow(sat(luma(c)), 5.);
    sum += c * w; weight += w;
  }
  return sum / weight;
}
vec3 disc(sampler2D image, vec2 p, vec2 size, float radius, vec4 keep, float glow) { return disc(image, p, size, radius, keep, glow, 220); }
`
const EMULSION = `// 显影到 x（0–1）时相纸上的画面。q 是在画面里的位置。
vec3 emulsion(sampler2D photo, sampler2D noise, vec2 q, float aspect, float x) {
  // 药水从宽边那头被辊子推开：下面先动，竖向有很淡的辊痕，还有一点不匀。
  float cloud = sat((textureLod(noise, q * vec2(0.3 * aspect, 0.3) + 0.13, 0.).r - 0.5) * 2.4 + 0.5), streak = textureLod(noise, vec2(q.x * 0.55, q.y * 0.03 + 0.4), 0.).g;
  vec2 e = min(q, 1. - q) * vec2(aspect, 1.);
  float late = sat(0.6 * (1. - q.y) + 0.3 * cloud + 0.22 * (streak - 0.5) + 0.14 * exp(-min(e.x, e.y) * 22.));
  float g = sat(x * 1.34 - late * 0.34);
  // 遮光层褪去；染料按青、品红、黄的次序变浓，所以先冷后暖。
  float veil = 1. - smoothstep(-0.02, 0.58, g);
  vec3 k = pow(vec3(smoothstep(0.04, 0.96, g), smoothstep(0.09, 0.98, g), smoothstep(0.18, 1.0, g)), vec3(1.65));
  vec3 image = textureLod(photo, q, float((1. - smoothstep(0.1, 0.75, g)) * 2.6)).rgb;
  vec3 dye = exp(log(max(image, 0.0025)) * k) * mix(vec3(0.84, 0.89, 1.0), vec3(1.), k);
  vec3 lilac = pow(vec3(192., 189., 201.) / 255., vec3(2.2)) * (1. + 0.05 * (cloud - 0.5) + 0.04 * (streak - 0.5));
  return mix(dye, lilac, veil);
}
`
const POOL = `// 平滑地取：三次样条，放大以后反光不会一格一格的。
vec4 spline(sampler2D image, vec2 uv) {
  if (!wetness) return vec4(0., 0., 0., 1.);
  vec2 size = vec2(textureSize(image, 0)), p = uv * size - 0.5, i = floor(p), f = p - i, g = 1. - f;
  vec2 w0 = g * g * g / 6., w1 = (4. - 6. * f * f + 3. * f * f * f) / 6., w3 = f * f * f / 6., w2 = 1. - w0 - w1 - w3, low = w0 + w1, high = w2 + w3;
  vec2 a = (i - 0.5 + w1 / low) / size, b = (i + 1.5 + w3 / high) / size;
  return low.y * (low.x * textureLod(image, a, 0.) + high.x * textureLod(image, vec2(b.x, a.y), 0.)) + high.y * (low.x * textureLod(image, vec2(a.x, b.y), 0.) + high.x * textureLod(image, b, 0.));
}
// 水面反出左上方的一盏方灯，和它周围的一点亮；平的水面照不出来。
float shine(vec2 slope) {
  vec2 m = slope - vec2(-0.13, -0.17); m = vec2(0.94 * m.x + 0.34 * m.y, -0.34 * m.x + 0.94 * m.y);
  return (0.55 * soft(m.x, -0.055, 0.055, 0.008) * soft(m.y, -0.035, 0.035, 0.008) + 0.05 * exp(-dot(m, m) / 0.012)) * smoothstep(0.01, 0.06, length(slope));
}
`
const THROW = `// 成品里映在墙上的那圈光（和印在墙上的字）。more 是没有光的墙。
// 照片里面取紧挨着它外边的：虚焦时照片边上是半透的，不接着外面的光就会露出一条硬边。
vec3 thrown(sampler2D done, sampler2D more, vec2 p) {
  vec4 b = u.photo;
  if (within(p, b)) {
    vec2 low = p - b.xy, high = b.xy + b.zw - p; float side = min(min(low.x, low.y), min(high.x, high.y));
    p = side == low.x ? vec2(b.x - 1.5, p.y) : side == high.x ? vec2(b.x + b.z + 1.5, p.y) : side == low.y ? vec2(p.x, b.y - 1.5) : vec2(p.x, b.y + b.w + 1.5);
  }
  return max(textureLod(done, p / u.size, 0.).rgb - textureLod(more, p / u.size, 0.).rgb, 0.);
}
// 墙反多少光：全黑的房间里几乎不反，照片四周只剩很淡的一圈。和 Projection.reach 一致。
float reach() { return mix(0.3, 1.0, smoothstep(0.0, 0.008, luma(u.color.rgb))); }
// 灯没亮时屋里很黑，墙只看得见这么一点。
const float unlit = 0.02;
`

export const SHADERS = {
  develop: `${HEAD}${EMULSION}
void main() { vec2 at = place() - .5;
  vec2 p = at + 0.5, q = (p - u.photo.xy) / u.photo.zw;
  vec3 c = textureLod(done, p / u.size, 0.).rgb;
  if (all(greaterThanEqual(q, vec2(0.))) && all(lessThan(q, vec2(1.)))) {
    float aspect = u.photo.z / u.photo.w;
    vec3 now = emulsion(photo, noise, q, aspect, sat(u.t / 2.8));
    // 表面那层亮膜：一片很淡的窗光慢慢滑过，结束前消失。
    vec2 w = vec2(q.x * aspect + q.y * 0.35 - mix(-0.1, 0.75, u.t / 3.), q.y);
    float pane = smoothstep(0.0, 0.16, w.x) * (1. - smoothstep(0.34, 0.5, w.x)) * smoothstep(-0.2, 0.25, w.y) * (1. - smoothstep(0.55, 1.05, w.y));
    now += pane * 0.07 * vec3(0.95, 0.98, 1.0) * (1. - ramp(1.5, 2.6, u.t));
    c = settle(now, p);
  }
  put(c);
}`,
  eject: `${HEAD}${EMULSION}
// more 是 SX-70 的实拍图，四周留了空。camera 是它的位置，screen 是机身本身的位置。
// extra：出片口的高度，最后相机往上拿走多远，开头缩到多小，开头看着的高度。都是成品里的坐标，相纸最后就在成品的位置。
void main() { vec2 at = place() - .5;
  float paper = u.paper.z; vec4 body = u.screen;
  vec3 sum = vec3(0.); const int n = 10; float random = textureLod(noise, at / 1024. + 0.21, 0.).a;
  for (int i = 0; i < n; i++) {
    float t = max(u.t - (float(i) + random) / float(n) / 50., 0.0), spin = float(i) * 2.39996323 + random * 6.28;
    // 镜头先看着整台相机，再跟着相纸往下推近
    float go = ramp(0.45, 1.95, t), zoom = exp2(log2(u.extra.z) * (1. - go));
    vec2 centre = vec2(u.size.x * 0.5, mix(u.extra.w, u.size.y * 0.5, go)), jitter = vec2(fract(float(i) * 0.7549 + random), fract(float(i) * 0.5698 + random)) - 0.5;
    vec2 w = centre + (at + 0.5 + jitter - u.size * 0.5) / zoom;
    // 按下快门、马达转动时，机身轻轻地颤
    float run = smoothstep(0.30, 0.38, t) * (1. - smoothstep(1.80, 1.88, t));
    float kick = step(0.09, t) * exp(-(t - 0.09) * 22.) * sin((t - 0.09) * 95.) * 0.0022 + step(1.84, t) * exp(-(t - 1.84) * 26.) * sin((t - 1.84) * 110.) * 0.0016;
    float lift = u.extra.y * pow(sat((t - 1.98) / 0.42), 2.2);
    vec2 shift = vec2(sin(t * 287.) * 0.00045 * run, kick + cos(t * 331.) * 0.00035 * run) * paper - vec2(0., lift);
    vec2 k = w - shift; float slot = u.extra.x + shift.y;
    // 马达匀速推出来
    float out_ = sat((t - 0.36) / 1.48); out_ = mix(out_, out_ * out_ * (3. - 2. * out_), 0.18);
    vec2 m = w + vec2(0., (1. - out_) * u.paper.w) - (out_ < 1. ? vec2(shift.x, 0.) : vec2(0.));
    vec3 c = u.color.rgb;
    // 相机在台面上的影子：贴着的一道深，散开的一片淡；拿起来以后越来越淡
    vec2 far = vec2(cos(spin), sin(spin)) * sqrt((float(i) + .5) / float(n));
    float wide = textureLod(more, (k - vec2(0.012, 0.030) * paper - far * 0.05 * paper - u.camera.xy) / u.camera.zw, 4.5).a, near = textureLod(more, (k - vec2(0.002, 0.007) * paper - far * 0.010 * paper - u.camera.xy) / u.camera.zw, 2.5).a;
    float away = 1. - 0.75 * sat(lift / paper);
    c *= (1. - 0.34 * wide * away) * (1. - 0.40 * near * away);
    vec2 a = (k - u.camera.xy) / u.camera.zw;
    if (all(greaterThan(a, vec2(0.))) && all(lessThan(a, vec2(1.)))) {
      float texels = float(textureSize(more, 0).x) / u.camera.z / zoom;
      vec4 cam = textureLod(more, a, float(max(0.0, log2(texels) - 0.3)));
      vec2 s = (k - body.xy) / body.z * 1610.;
      // 红钮被按下去一点；快门合上的一瞬，镜头里暗一下
      float press = smoothstep(0.02, 0.08, t) * (1. - smoothstep(0.20, 0.32, t));
      float button = 1. - smoothstep(82.0, 90.0, length(s - vec2(225., 1340.)));
      cam.rgb *= 1. - button * press * mix(0.30, 0.62, smoothstep(-20.0, -78.0, s.y - 1340.));
      cam.rgb *= 1. - (1. - smoothstep(98.0, 122.0, length(s - vec2(841., 1375.)))) * 0.72 * step(0.09, t) * (1. - smoothstep(0.17, 0.24, t));
      c = c * (1. - cam.a) + cam.rgb;
    }
    // 相纸压在前盖上面，出片口以上的还在机器里
    bool below = w.y > slot || lift > 0.;
    if (below && out_ > 0.) {
      vec2 half_ = u.paper.zw * 0.5, mid = u.paper.xy + half_;
      vec2 d1 = abs(m - vec2(0.007, 0.010) * paper - mid) - half_, d2 = abs(m - vec2(0.002, 0.003) * paper - mid) - half_;
      float g1 = length(max(d1, 0.)) + min(max(d1.x, d1.y), 0.0), g2 = length(max(d2, 0.)) + min(max(d2.x, d2.y), 0.0);
      c *= (1. - 0.24 * (1. - smoothstep(-0.028, 0.028, g1 / paper))) * (1. - 0.30 * (1. - smoothstep(-0.007, 0.007, g2 / paper)));
      if (within(m, u.paper)) {
        // 白边紧挨着画面的地方往外取一点，照片的颜色才不会提前渗出来
        vec2 aside = m - clamp(m, u.photo.xy, u.photo.xy + u.photo.zw); float gap = length(aside), rim = 1.5 * max(1.0, 1. / zoom);
        vec3 sheet = textureLod(done, (m + (gap > 0. && gap < rim ? aside / gap * (rim - gap) : vec2(0.))) / u.size, float(max(0.0, -log2(zoom)))).rgb;
        vec2 q = (m - u.photo.xy) / u.photo.zw;
        // 整张出来以后才开始显影
        if (all(greaterThanEqual(q, vec2(0.))) && all(lessThan(q, vec2(1.)))) sheet = emulsion(photo, noise, q, u.photo.z / u.photo.w, sat((t - 2.0) / 1.85));
        // 刚出来的那一截还弯着，又在镜头板的影子里
        float deep = (w.y - slot) / paper, held = 1. - smoothstep(0.0, 0.05, lift / paper);
        sheet *= 1. - held * (0.55 * exp(-max(deep, 0.0) * 42.) + 0.13 * exp(-max(deep, 0.0) * 8.));
        // 亮膜上一片淡淡的反光，吐出来时扫过去
        float sweep = (w.x - u.paper.x) / paper + deep * 0.35 - mix(-0.15, 0.95, sat((t - 0.5) / 2.0));
        sheet += 0.05 * smoothstep(0.0, 0.14, sweep) * (1. - smoothstep(0.26, 0.42, sweep)) * (1. - ramp(1.9, 2.6, t)) * vec3(0.95, 0.98, 1.0);
        c = sheet;
      }
    }
    sum += c;
  }
  put(settle(sum / float(n), at + .5));
}`,
  peel: `${HEAD}
// 底片从一头揭起来：贴着相纸的地方先是一个小弯，再是一个大弯，最后几乎平着伸出去，越远抬得越高。
// o、d 是起点和撕的方向；s0 是正撕到哪儿；a1、a2 是两个弯各到多少度；c2、p2 是大弯的圆心和尽头。
struct Sheet { vec4 box; vec2 o, d; float s0, r1, r2, a1, a2; vec2 c2, p2; };
float along(Sheet s, vec2 p) { return dot(p - s.o, s.d); }
void bendTo(inout Sheet s, float s0) {
  s.s0 = s0;
  vec2 n1 = vec2(sin(s.a1), cos(s.a1)), p1 = vec2(s0, s.r1) - s.r1 * n1;
  s.c2 = p1 + s.r2 * n1; s.p2 = s.c2 - s.r2 * vec2(sin(s.a2), cos(s.a2));
}
struct Touch { bool hit; float z, turn; vec2 at; };
// 从桌面上的 p 出发，每升高一个像素移动 v，最先从上面碰到揭起来的底片的哪儿。
Touch reachSheet(Sheet s, vec2 p, vec2 v) {
  Touch best; best.hit = false; best.z = -1.; best.turn = 0.; best.at = vec2(0.);
  float a = along(s, p);
  // 离弯起来的地方远，斜着看也碰不到
  if (a < s.s0 - s.r2) return best;
  float k = dot(v, s.d), l1 = s.r1 * s.a1, l2 = s.r2 * (s.a2 - s.a1);
  for (int i = 0; i < 5; i++) {
    float z, turn, m;
    if (i < 4) {
      vec2 c = i < 2 ? vec2(s.s0, s.r1) : s.c2; float r = i < 2 ? s.r1 : s.r2;
      float e = a - c.x, A = k * k + 1., B = e * k - c.y, D = B * B - A * (e * e + c.y * c.y - r * r);
      if (D < 0.) continue;
      z = (-B + ((i & 1) == 1 ? 1. : -1.) * sqrt(D)) / A; turn = atan(c.x - a - k * z, c.y - z);
      // 弯起来的起点贴着桌面，留一点余地，不然会漏出亮点
      if (z < -.5 || (i < 2 ? turn < -.02 || turn > s.a1 : turn < s.a1 || turn > s.a2)) continue;
      m = s.s0 - (i < 2 ? s.r1 * turn : l1 + s.r2 * (turn - s.a1));
    } else {
      float w = -cos(s.a2) - k * sin(s.a2), x = (a + k * s.p2.y - s.p2.x) / w;
      if (x < 0.) continue;
      z = s.p2.y + sin(s.a2) * x; turn = s.a2; m = s.s0 - l1 - l2 - x;
    }
    if (z <= best.z) continue;
    vec2 at = p + v * z + s.d * (m - a - k * z);
    if (within(at, s.box)) { best.hit = true; best.z = z; best.turn = turn; best.at = at; }
  }
  return best;
}
// 屋里能映在湿药水上的东西：撕的人身后有一扇窗，别处很暗。r 是反射的方向，d 是撕的方向。
float room(vec3 r, vec2 d, float blur) {
  vec2 q = r.xy / max(r.z, 0.12), k = vec2(-dot(q, d), dot(q, vec2(-d.y, d.x)));
  float pane = soft(k.x, 0.98, 1.75, 0.05 + blur) * soft(k.y, -0.42, 0.62, 0.04 + blur), bar = soft(k.y, 0.08, 0.13, 0.02 + blur * 0.5);
  return step(0.0, r.z) * (pane * (1. - 0.65 * bar) + 0.10 * smoothstep(0.55, 1.6, k.x));
}
void main() { vec2 at = place() - .5;
  float W = max(u.paper.z, u.paper.w), g1 = grid(); bool wide = u.paper.z >= u.paper.w;
  Sheet s; s.box = u.paper + vec4(-1., -1., 2., 2.) * 0.003 * W;
  s.d = normalize(wide ? vec2(-1., -0.20) : vec2(-0.20, -1.)); s.o = s.box.xy + s.box.zw;
  s.r1 = 0.060 * W; s.r2 = 0.30 * W; s.a1 = 1.95; s.a2 = 2.80;
  float far = dot(s.box.xy - s.o, s.d), random = textureLod(noise, at / 1024. + fract(u.t * vec2(5.3, 9.1)), 0.).a;
  vec2 eye = u.size * 0.5; float H = 2.3 * W;
  vec3 l = normalize(vec3(-0.42, -0.50, 0.80)), sum = vec3(0.);
  float fresh = 1. - ramp(1.2, 2.85, u.t);
  const int rounds = 12;
  for (int i = 0; i < rounds; i++) {
    // 每个采样错开一点时间，自然带出动态模糊。先抠起一头，再匀匀地撕，手上有一点顿挫
    float t = u.t - (float(i) + random) / float(rounds) / 80., x = sat((t - 0.20) / 2.04), go = (x < 0.3 ? x * x / 0.6 : x - 0.15) / 0.85;
    float jerk = 0.0035 * W * sin(t * 31. + 1.7 * sin(t * 13.)) * smoothstep(0.45, 0.6, t);
    bendTo(s, mix(-0.012 * W, far + 0.34 * W, go) + jerk);
    vec2 p = at + vec2(0.25 + 0.5 * float(i & 1), 0.25 + 0.5 * float((i >> 1) & 1)), v = (eye - p) / H;
    // 揭开的那条线不会是笔直的
    float side = dot(p - s.o, vec2(-s.d.y, s.d.x)), wobble = (textureLod(noise, vec2(side / g1 / 2600., 0.37), 2.).r - 0.5) * 0.010 * W;
    Sheet w = s; bendTo(w, s.s0 + wobble);
    float a = along(w, p); vec3 c;
    Touch h = reachSheet(w, p, v);
    vec3 view = normalize(vec3(v, 1.));
    vec3 face = h.hit ? -vec3(s.d * sin(h.turn), cos(h.turn)) : vec3(0., 0., 1.);
    if (h.hit && dot(face, view) > 0.) {
      // 内面：湿的底片，差不多是黑的，隐约看得出负像；药水糊在上面，厚薄不匀，边上挤出来一圈
      vec2 m = h.at, q = (m - u.photo.xy) / u.photo.zw, k = m / g1, e = min(q, 1. - q) * u.photo.zw / W;
      vec2 lane = vec2(dot(k, s.d), dot(k, vec2(-s.d.y, s.d.x)));
      // 药水从滚轴里挤过去，边是软软的弧，不是毛边
      float ragged = (textureLod(noise, k / 1700., 2.).r - 0.5) * 0.022, brim = min(e.x, e.y) + 0.007 + ragged, inside = smoothstep(-0.0012, 0.0012, brim);
      float goo = smoothstep(0.42, 0.66, textureLod(noise, vec2(lane.x / 5200., lane.y / 1500.) + 0.3, 2.).r) * 0.8 + 0.7 * exp(-abs(brim) * 220.);
      vec3 image = textureLod(done, clamp(m, u.photo.xy + 1., u.photo.xy + u.photo.zw - 1.) / u.size, 0.5).rgb;
      vec3 inverse = pow(1. - pow(sat(image), vec3(1. / 2.2)), vec3(2.2));
      vec3 negative = vec3(0.008, 0.009, 0.008) + inverse * vec3(0.075, 0.056, 0.039) * (1. - 0.35 * sat(goo)) + goo * vec3(0.016, 0.013, 0.009);
      // 四周的衬纸，挨着药水的地方洇黄了一圈
      float stain = textureLod(noise, k / 1500. + 0.6, 2.).r, tide = exp(min(brim, 0.0) * 150.);
      vec3 cream = mix(vec3(0.70, 0.67, 0.60), vec3(0.40, 0.29, 0.17), 0.65 * tide * smoothstep(0.3, 0.7, stain)) * (0.96 + 0.08 * textureLod(noise, k / 700., 0.).b);
      // 药水有厚度，顺着撕的方向拉出浅浅的沟，表面慢慢起伏
      const float o = 9.; vec2 across_ = vec2(-s.d.y, s.d.x), f = vec2(lane.x / 6500., lane.y / 1300.);
      float groove = textureLod(noise, f + vec2(0., o / 1300.), 1.5).r - textureLod(noise, f - vec2(0., o / 1300.), 1.5).r;
      vec2 swell = vec2(textureLod(noise, (k + vec2(o, 0.)) / 2400., 2.).r - textureLod(noise, (k - vec2(o, 0.)) / 2400., 2.).r, textureLod(noise, (k + vec2(0., o)) / 2400., 2.).r - textureLod(noise, (k - vec2(0., o)) / 2400., 2.).r);
      vec3 n = normalize(face + vec3((across_ * groove * 0.9 + swell * 1.3) * mix(0.12, 1.0, inside), 0.)), r = 2. * dot(n, view) * n - view;
      float light = max(dot(n, l), 0.0) * 1.0 + 0.16 + 0.10 * n.z, rim = 0.045 + 0.95 * pow(1. - sat(dot(n, view)), 5.);
      c = mix(cream * light, negative * light + room(r, s.d, 0.04 + 0.05 * goo) * rim * 6.5 * vec3(0.92, 0.97, 1.05), inside);
      // 自己的弯折处背着光
      c *= mix(0.45, 1.0, smoothstep(0.0, 0.16 * W, h.z));
    } else {
      bool back = h.hit || (a > w.s0 && within(p, s.box));
      float dark = 1.;
      vec2 ground = p;
      {
        // 揭起来的底片挡住了多少光
        float hidden = 0.; const int n = 5; float spin = 6.2832 * fract(random + float(i) * 0.381966);
        for (int j = 0; j < n; j++) {
          float b = float(j) * 2.39996323 + spin; vec2 away = vec2(cos(b), sin(b)) * sqrt((float(j) + fract(random + float(i) * 0.618034)) / float(n));
          if (!h.hit) hidden += reachSheet(w, ground, l.xy / l.z + away * 0.42).hit ? 1. : 0.;
        }
        dark = 1. - 0.70 * hidden / float(n);
      }
      if (back) {
        // 还没撕的底片背面，和正要弯起来的那一段
        vec2 m = h.hit ? h.at : p, uv = (m - s.box.xy) / s.box.zw;
        float grain = textureLod(noise, m / g1 / 700., 0.).b - 0.5, ink = textureLod(more, uv, 0.).r;
        vec3 n = h.hit ? -face : vec3(0., 0., 1.), r = 2. * dot(n, view) * n - view;
        // 封面的颜色和字的颜色。封面越浅，纸纹越淡，不然像脏了；全白的压暗一点，才看得出是纸。
        float ground = luma(u.color.rgb), rough = 0.5 * pow(0.018 / max(ground, 0.018), 0.45);
        vec3 sheet = u.color.rgb * (1. - 0.05 * ground) * (1. + rough * grain) + 0.012 * smoothstep(0.9, 0.1, length(uv - vec2(0.2, 0.1)));
        c = mix(sheet, u.extra.rgb, ink) * (h.hit ? mix(0.30, 1.0, smoothstep(0.1, 0.95, n.z)) : 1.0) + (h.hit ? 0.05 * room(r, s.d, 0.25) : 0.0);
      } else {
        c = textureLod(done, (at + 0.5) / u.size, 0.).rgb;
        if (within(p, u.photo)) {
          // 刚撕开还湿着：浅一点、偏冷一点，干了才到位；亮膜里映出正揭起来的底片和窗
          c = exp(log(max(c, 0.0025)) * mix(vec3(1.), vec3(0.79, 0.775, 0.785), fresh));
          vec2 k = p / g1; float ripple = textureLod(noise, k / 900., 0.).r - 0.5;
          Touch mirror = reachSheet(w, p, -v + vec2(0.10, 0.12) * ripple);
          float glow = mirror.hit ? 0.0 : 1.0;
          c = mix(c, c * mix(0.80, 1.04, glow), fresh) + fresh * glow * 0.022 * smoothstep(0.75, 0.0, length((p - u.photo.xy) / u.photo.zw - vec2(0.25, 0.2) - 0.25 * ripple)) * vec3(0.92, 0.97, 1.05);
        }
        if (within(p, u.paper) && a < w.s0) {
          // 刚揭开的那条线上，药水拉起一道，亮晶晶的
          float near = (w.s0 - a) / W, wet = textureLod(noise, vec2(side / g1 / 160., t * 1.3), 0.).g;
          c += 0.16 * exp(-near * 260.) * smoothstep(0.42, 0.75, wet) * smoothstep(0.3, 0.5, t);
        }
      }
      c *= dark;
    }
    sum += c;
  }
  put(settle(sum / float(rounds), at + .5));
}`,
  darkroom: `${HEAD}${POOL}
// 相纸泡在显影盘里，盘子轻轻晃着，红灯下画面一点点浮出来，最后拉开白灯。
void main() { vec2 at = place() - .5;
  vec2 p = at + 0.5; float H = min(u.size.x, u.size.y);
  vec2 g = p / H, tray = u.size / H + 2. * rim, slope = spline(water, (g + rim) / tray).xy, q = g + bend * slope;
  vec3 image = textureLod(done, q * H / u.size, 0.).rgb; float bright = spline(water, (q + rim) / tray).w;
  // 药水里先出最深的地方，再长出中间调
  float density = -log(max(luma(image), 0.003)), cloud = textureLod(noise, p / u.size.y * 0.3 + 0.21, 4.).r;
  float x = sat((u.t - 0.05) / 1.85), k = smoothstep(0., 1., sat(x * 1.3 - 0.3 * sat((cloud - 0.5) * 2.2 + 0.5)));
  // 红灯在左上方：照着相纸，也映在水面上
  vec2 away = p / u.size.y - vec2(0.30, -0.05); float lamp = 0.20 + 0.95 * exp(-dot(away, away) * 1.55);
  vec3 red = vec3(0.40, 0.0115, 0.0045) * lamp * exp(-density * k * 0.96) * mix(1.0, bright, 0.55);
  red += vec3(0.66, 0.040, 0.018) * shine(slope);
  // 开白灯，水也静下来了
  vec3 c = textureLod(done, p / u.size, 0.).rgb, white = c * (1. + 0.18 * bump(2.05, 2.3, 2.85, u.t));
  put(settle(mix(red, white, ramp(2.02, 2.42, u.t)), p));
}`,
  negative: `${HEAD}${POOL}
// 负片躺在一盘清水底下，药水一滴滴落下，波纹荡开，负片跟着一点点翻成照片，水面最后平静下来。
// more 是还没冲的胶片：片基是橙的，照片那一格空着；extra 是片基的颜色；boxes 是水滴。
void main() { vec2 at = place() - .5;
  vec2 p = at + 0.5; float H = min(u.size.x, u.size.y);
  vec2 g = p / H, tray = u.size / H + 2. * rim; vec4 w = spline(water, (g + rim) / tray);
  // 从上往下看，画面在水底，按水面的坡度折一下
  vec2 slope = w.xy / sqrt(1. + dot(w.xy, w.xy)), q = p + H * bend * slope;
  vec3 full = textureLod(done, q / u.size, 0.).rgb, raw = textureLod(more, q / u.size, 0.).rgb;
  float bright = spline(water, (q / H + rim) / tray).w;
  // 药水从每一滴落下的地方跟着波纹散开，走得不那么圆
  float drift = 0.05 * sin(dot(g, vec2(5.3, 3.1)) + 0.7) + 0.04 * sin(dot(g, vec2(-4.1, 6.7)) + 2.1) + 0.025 * sin(dot(g, vec2(11.3, -7.9)) + 4.4), since = -1.;
  for (int i = 0; i < 3; i++) since = max(since, u.t - boxes[i].z - 0.04 - (length(g - boxes[i].xy) + drift) / 0.72);
  float k = sat(since / 0.95);
  // 片基、齿孔和片边的字
  const vec3 e = vec3(0.0025); vec3 base = exp(mix(log(raw + e), log(full + e), smoothstep(0.05, 0.85, k))) - e;
  // 照片那一格：按密度算。负片越亮的地方越密，翻过来以后正相反；暗处先翻，三层染料前后错开，轮廓上先出一道边
  vec2 r = (q - u.photo.xy) / u.photo.zw; const float span = 5.994;
  vec3 image = textureLod(photo, r, 0.).rgb + e, x = log(image / e) / span, y = log((textureLod(photo, r, float(log2(H / 110.))).rgb + e) / e) / span;
  vec3 tone = min(mix(vec3(dot(x, vec3(0.333))), x, 0.5) + 1.5 * (x - y), 1.0), layers = sat(k * 1.2 - vec3(0.0, 0.08, 0.2));
  vec3 picture = exp(mix(log(u.extra.rgb + e) - 2.4 * x, log(image), smoothstep(0., 1., sat(layers * 1.8 - 0.8 * tone)))) - e;
  float inside = soft(q.x, u.photo.x, u.photo.x + u.photo.z, 0.5) * soft(q.y, u.photo.y, u.photo.y + u.photo.w, 0.5);
  vec3 c = mix(base, picture, inside);
  // 水底的光，和水面的反光
  float wet = smoothstep(0.1, 0.5, u.t) * (1. - ramp(1.8, 2.6, u.t));
  c *= bright * mix(1.0, 0.88, wet);
  c += shine(slope) * vec3(1.0, 0.98, 0.95);
  put(settle(c, p));
}`,
  lightbox: `${HEAD}
// more 里齿孔是白的。
// 手推胶片：先推到差一点，停一下，再推正。1 是还在外面，0 是放好。
float pushed(float t) { float x = 1. - sat(t / 0.94); return x * x * x * 0.985 + 0.015 * (1. - ramp(1.0, 1.2, t)); }
// 灯管有多亮：“嗒”一声闪一下，再闪一下，暗暗地亮着，1.92 秒才真正点着。
float struck(float t) {
  float first = step(1.255, t) * exp(-(t - 1.255) * 34.) * 0.30, second = step(1.355, t) * exp(-(t - 1.355) * 22.) * 0.62;
  float glow = step(1.355, t) * (1. - step(1.915, t)) * (0.035 + 0.014 * sin(t * 71.) * sin(t * 43.));
  float on = step(1.915, t) * (0.80 + 0.20 * ramp(1.915, 2.35, t));
  return first + second + glow + on;
}
void main() { vec2 at = place() - .5;
  vec2 p = at + 0.5, uv = p / u.size; bool upright = u.strip.w > u.strip.z;
  float unit = grid(), reach = (upright ? u.size.y : u.size.x) * 1.03;
  vec2 along = upright ? vec2(0., 1.) : vec2(1., 0.), across = vec2(along.y, along.x), centre = u.strip.xy + u.strip.zw * 0.5;
  float random = textureLod(noise, p / 1024. + 0.37, 0.).a;
  // 胶片：推的时候有点歪，推正了才平；快门时间内的位移自然带出模糊
  vec3 film = vec3(0.); float cover = 0.; vec2 on = vec2(0.); const int n = 20;
  for (int i = 0; i < n; i++) {
    float go = pushed(u.t - (float(i) + random) / float(n) / 60.), turn = 0.020 * smoothstep(0.0, 0.06, go) * (upright ? -1. : 1.);
    vec2 q = p - along * go * reach - centre; q = vec2(q.x * cos(turn) + q.y * sin(turn), q.y * cos(turn) - q.x * sin(turn)) + centre;
    if (within(q, u.strip)) { film += textureLod(done, q / u.size, 0.).rgb; cover += 1.; on += q; }
  }
  film = cover > 0. ? film / cover : vec3(0.); on = cover > 0. ? on / cover : vec2(0.); cover /= float(n);
  vec3 table = u.color.rgb;
  float go = pushed(u.t), lit = struck(u.t), rise = step(1.915, u.t) * ramp(1.90, 2.4, u.t);
  // 没开灯：屋里只有左上方窗户的一点光，乳白的台面映出它，胶片几乎是黑的
  vec3 acrylic = mix(vec3(luma(table)), table, 0.55) * 0.8 + 0.06;
  float day = 0.17 * exp(-length((uv - vec2(0.12, 0.02)) * vec2(0.9, 1.0)) * 1.35);
  // 胶片离台面有一点距离，影子落在右下；推的时候翘得高，影子也散
  float height = unit * mix(5.0, 26.0, smoothstep(0.0, 0.12, go)); vec4 away = u.strip; away.xy += along * go * reach + vec2(0.55, 0.85) * height;
  vec2 d = abs(p - away.xy - away.zw * 0.5) - away.zw * 0.5; float gap = length(max(d, 0.)) + min(max(d.x, d.y), 0.0);
  float shadow = 1. - 0.62 * (1. - smoothstep(-height * 1.1, height * 1.1, gap));
  float grain = textureLod(noise, p / unit / 700., 0.).g - 0.5;
  vec3 bare = acrylic * day * (1. + 0.05 * grain) * mix(shadow, 1.0, cover) * vec3(0.93, 0.98, 1.08);
  // 光要穿过胶片两次，所以很暗；片孔里是台面
  float hole = textureLod(more, on / u.size, 0.).r;
  vec3 dark = mix(film * film * acrylic * day * 0.9, bare * 0.72, hole);
  // 片基是亮面的，两边微微卷着：窗户映在上面，被弯成一道，跟着起伏走样
  vec2 r = (on - u.strip.xy) / u.strip.zw; float side = dot(r, across) - 0.5, run = dot(on, along) / unit;
  float wave = textureLod(noise, on / unit / 2600., 2.).r - 0.5;
  vec2 w = vec2(dot(p, along) / unit / 620. + side * side * 1.1 + wave * 0.30 + go * 0.5, side * 1.15 + wave * 0.12);
  float pane = soft(w.x, 0.45, 1.10, 0.15) * soft(w.y, -0.42, 0.14, 0.10), bar = soft(w.x, 0.745, 0.785, 0.03);
  float gloss = pane * (1. - 0.55 * sat(bar)) * 0.028 + 0.0035 * (1. + 0.6 * sin(run / 90. + wave * 9.));
  dark += (1. - hole) * gloss * vec3(0.86, 0.95, 1.12);
  vec3 c = mix(bare, dark, cover);
  // 台面底下两根灯管：先是两头发红，再整根亮；刚点着时看得出一根一根，慢慢匀开
  vec2 k = vec2(dot(uv, along), dot(uv, across));
  float tubes = exp(-pow((k.y - 0.27) / 0.13, 2.0)) + exp(-pow((k.y - 0.73) / 0.13, 2.0)), ends = exp(-k.x * 9.0) + exp(-(1. - k.x) * 9.0);
  float uneven = 1. - ramp(1.95, 2.55, u.t), middle = 1. - 0.55 * pow(abs(k.x - 0.5) * 2., 3.0);
  vec3 lamp = lit * mix(vec3(1.), vec3(tubes * 1.15 + 0.12) * middle, uneven * 0.8) * mix(vec3(1.), vec3(0.90, 0.97, 1.12), uneven);
  float warm = step(1.255, u.t) * (1. - ramp(1.88, 2.0, u.t)) * (0.75 + 0.25 * sin(u.t * 97.));
  lamp += warm * 0.055 * ends * tubes * vec3(1.0, 0.36, 0.10);
  vec3 through = mix(table, mix(film, table, hole), cover);
  // 点着的一瞬相机来不及收光圈：过曝，亮处漫出来，半秒里收回来
  float burst = step(1.915, u.t) * exp(-max(u.t - 1.93, 0.0) * 6.5) * (1. - ramp(2.35, 2.8, u.t)), open = 1. + 1.5 * burst;
  vec3 veil = textureLod(done, uv, 4.5).rgb * 0.45 + textureLod(done, uv, 6.0).rgb * 0.35 + textureLod(done, uv, 7.5).rgb * 0.2;
  c = c * (1. - rise) + through * lamp * open + veil * lit * (0.05 * (1. - ramp(2.2, 2.8, u.t)) + 0.42 * burst);
  // 暗的时候有感光的噪点
  float speck = textureLod(noise, p / 1024. / max(unit, 0.6) + fract(u.t * vec2(17.3, 29.9)), 0.).a - 0.5;
  c *= 1. + speck * 0.10 * (1. - ramp(1.9, 2.1, u.t));
  put(settle(max(c, 0.), p));
}`,
  shutter: `${HEAD}
void main() { vec2 at = place() - .5;
  vec2 p = at + 0.5, uv = p / u.size;
  vec3 c = textureLod(done, uv, 0.).rgb;
  const float click = 1.32;
  if (within(p, u.screen)) {
    vec2 size = vec2(textureSize(photo, 0)), q = (p - u.screen.xy) / u.screen.zw;
    // 手持的轻微晃动，按下快门就停
    float hold = 1. - ramp(0.85, click, u.t);
    vec2 shake = vec2(sin(u.t * 5.1) + 0.6 * sin(u.t * 9.7 + 1.), cos(u.t * 4.3) + 0.6 * sin(u.t * 8.1 + 2.)) * 0.0035 * hold;
    float zoom = 1. - 0.028 * hold;
    float blur = 0.045 * (1. - ramp(0.28, 0.92, u.t)) + 0.009 * bump(0.90, 1.0, 1.14, u.t);
    vec3 view = u.t > click + 0.13 ? c : disc(photo, ((q - 0.5) * zoom + 0.5 + shake) * size, size, blur * size.x, vec4(0., 0., size), 7.);
    view *= mix(1.45, 1.0, ramp(0.2, 0.9, u.t));
    view *= smoothstep(0.10, 0.22, u.t);
    // 对焦框：四个角，对上了变绿
    vec2 f = abs((q - 0.5) * u.screen.zw), half_ = vec2(0.085, 0.085) * u.screen.z; float line = max(2.4, u.screen.z * 0.0042), arm = half_.x * 0.42;
    bool frame = all(lessThanEqual(f, half_)) && any(greaterThan(f, half_ - line)) && (f.x > half_.x - arm && f.y > half_.y - arm);
    float seen = smoothstep(0.34, 0.42, u.t) * (1. - step(click, u.t));
    vec3 tone = mix(vec3(0.92), vec3(0.05, 0.85, 0.12), smoothstep(0.98, 1.02, u.t));
    if (frame) view = mix(view, tone, seen);
    // 快门落下，屏幕黑一下
    view *= 1. - step(click, u.t) * (1. - step(click + 0.12, u.t));
    c = view;
  } else if (within(p, u.photo)) {
    // 大图像帘幕一样从上往下露出来
    float q = (p.y - u.photo.y) / u.photo.w, go = ramp(click + 0.10, click + 1.2, u.t), band = 0.20;
    float show = 1. - smoothstep(0., 1., sat((q - go * (1. + band) + band) / band));
    c = mix(u.color.rgb, exp(log(max(c, 0.002)) * mix(0.55, 1.0, show)), show);
  } else if (p.y > u.camera.y + u.camera.w * 1.02) {
    // 拍下来以后参数才印上去
    float ink = textureLod(more, uv, 0.).r;
    c = mix(c, u.color.rgb, ink * (1. - ramp(click + 0.55, click + 1.05, u.t)));
  }
  put(settle(c, p));
}`,
  focus: `${HEAD}
void main() { vec2 at = place() - .5;
  vec2 p = at + 0.5; float open = pow(1. - sat((u.t - 0.06) / 2.3), 2.1);
  float radius = 0.046 * u.size.x * open;
  vec2 middle = u.size / 2., q = middle + (p - middle) * (1. - 0.035 * open);
  vec3 c = textureLod(done, p / u.size, 0.).rgb;
  c = mix(c, disc(done, q, u.size, radius, vec4(0., 0., u.size), 16. * smoothstep(0., 0.06, radius / u.size.x)), step(0.4, radius));
  put(c);
}`,
  wash: `${HEAD}
// 距离要很细，存成小数，自己取 4×4 格算样条
float reachAt(vec2 uv) {
  ivec2 last = textureSize(arrive, 0) - 1; vec2 p = uv * vec2(last + 1) - .5, i = floor(p), f = p - i, g = 1. - f;
  vec2 w[4]; w[0] = g * g * g / 6.; w[1] = (4. - 6. * f * f + 3. * f * f * f) / 6.; w[3] = f * f * f / 6.; w[2] = 1. - w[0] - w[1] - w[3]; float sum = 0.;
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) sum += w[x].x * w[y].y * texelFetch(arrive, clamp(ivec2(i) + ivec2(x - 1, y - 1), ivec2(0), last), 0).r;
  return sum;
}
// 水彩纸的粗纹。噪声转两个方向叠起来，看不出方格。
float tooth(sampler2D noise, vec2 g) {
  vec2 a = vec2(0.88 * g.x + 0.47 * g.y, -0.47 * g.x + 0.88 * g.y) * 1.3, b = vec2(0.53 * g.x - 0.85 * g.y, 0.85 * g.x + 0.53 * g.y) * 1.7;
  return (textureLod(noise, a, 0.).b + textureLod(noise, b, 0.).b) / 2. - 0.5;
}
// 颜料一滴滴落在白纸上，顺着纤维晕开；先是淡淡的大色块，再一层层加深，画成一张水彩，最后长出照片的细节。纸上留着的白就是边框。
// photo 是照片，more 是空白的纸，arrive 是颜料走到每一处要多远，paint 是归成色块的照片；extra 的第一个数是颜料走得多快。
void main() { vec2 at = place() - .5;
  vec2 p = at + 0.5; float H = min(u.photo.z, u.photo.w);
  vec2 g = (p - u.photo.xy) / H, r = (p - u.photo.xy) / u.photo.zw;
  vec3 paper = textureLod(more, p / u.size, 0.).rgb;
  // 纸面的粗纹，左上方来的光
  float grain = tooth(noise, g), relief = tooth(noise, g + vec2(-0.6, -0.8) * 0.0013) - tooth(noise, g - vec2(-0.6, -0.8) * 0.0013), fresh = 1. - ramp(1.75, 2.60, u.t);
  vec3 c = paper * (1. + 0.09 * relief * fresh);
  if (within(p, u.photo)) {
    // 颜料走到哪了；和前沿的距离按这里的疏密换算，以照片短边为 1
    const float far = 2.0; vec2 cell = 1. / vec2(textureSize(arrive, 0));
    float reach = u.extra.x * (1. - pow(1. - min(u.t, 2.0) / 2., 2.)), here = reachAt(r) * far;
    vec2 turn = vec2(reachAt(r + vec2(cell.x, 0.)) - reachAt(r - vec2(cell.x, 0.)), reachAt(r + vec2(0., cell.y)) - reachAt(r - vec2(0., cell.y))) * far * 160.;
    float steep = max(length(turn), 0.6), wavy = textureLod(noise, g * 0.8 + 0.37, 0.).g - 0.5, cloud = textureLod(noise, g * 0.45 + 0.6, 0.).r - 0.5, tint = textureLod(noise, g * 0.7 + 0.15, 5.).g - 0.5;
    float gone = (reach - here) / steep + 0.008 * grain, since = u.t - 2. * (1. - sqrt(1. - min(here / u.extra.x, 1.0)));
    // 水彩是透的，底下的纸透上来；深色的纸透不出来，改用盖得住的水粉
    const vec3 e = vec3(0.002); float dark = 1. - smoothstep(0.08, 0.40, luma(paper)); vec3 ground = mix(paper, vec3(1.), dark) + e;
    vec3 ink = log(ground / (textureLod(photo, r, 0.).rgb + e)), broad = log(ground / (textureLod(photo, r, float(log2(H / 12.))).rgb + e));
    // 下笔不会那么准，色块的边轻轻歪一点；色块边上颜料积得深一点
    vec2 shake = (vec2(textureLod(noise, g * 0.9 + 0.2, 0.).g, textureLod(noise, g * 0.9 + 0.7, 0.).g) - 0.5) * 0.010 * fresh * H / u.photo.zw;
    vec3 dab = textureLod(paint, r + shake, 0.).rgb, near = vec3(0.); const vec2 off[4] = vec2[4](vec2(1., 0.), vec2(-1., 0.), vec2(0., 1.), vec2(0., -1.));
    for (int i = 0; i < 4; i++) near += textureLod(paint, r + shake + off[i] * 0.0035 * H / u.photo.zw, 0.).rgb / 4.;
    vec3 full = log(ground / (dab * dab + e)); full = mix(vec3(dot(full, vec3(0.333))), full, 1.22) * (1. + 3.0 * sat(luma(abs(dab - near)))); full = sign(full) * 4. * (1. - exp(-abs(full) / 4.));
    // 一共三遍：淡的底色，中间的深浅，最深的。后一遍跟在前一遍后面，各有各的边
    vec3 first = broad * min(0.55, 0.75 / max(max(broad.r, broad.g), max(broad.b, 1e-3))), second = full * min(1.0, 1.0 / max(max(full.r, full.g), max(full.b, 1e-3)));
    float side = min(min(p.x - u.photo.x, u.photo.x + u.photo.z - p.x), min(p.y - u.photo.y, u.photo.y + u.photo.w - p.y)) / H;
    float one = smoothstep(0.0, 0.003, gone), two = smoothstep(0.0, 0.10, since - 0.13 - 0.16 * wavy), three = smoothstep(0.0, 0.16, since - 0.30 - 0.20 * cloud);
    float pool = 0.80 * exp(-max(gone, 0.0) / 0.005) + 0.28 * exp(-max(gone, 0.0) / 0.03) + 0.30 * exp(-side / 0.004);
    vec3 layer = mix(mix(first * (1. + pool), second * (1. + 0.4 * pool), two), full, three) * (1. + 0.5 * cloud * (1. - 0.6 * three)) * (1. - 0.75 * grain) * (1. + tint * vec3(0.18, 0.0, -0.18));
    c = mix(c, ground * (1. + 0.09 * relief * fresh) * exp(-mix(layer, ink, 1. - fresh)) - e, one * mix(1.0, mix(0.55, 1.0, three), dark * fresh));
  }
  put(settle(c, p));
}`,
  projector: `${HEAD}${THROW}
void main() { vec2 at = place() - .5;
  vec2 p = at + 0.5; float W = u.size.x;
  vec2 middle = u.photo.xy + u.photo.zw / 2.;
  vec3 wall = textureLod(more, p / u.size, 0.).rgb, full = textureLod(done, p / u.size, 0.).rgb;
  float lamp = smoothstep(0.02, 0.30, u.t), drop = sat((u.t - 0.42) / 0.20); drop = 1. - (1. - drop) * (1. - drop);
  vec2 size = vec2(textureSize(photo, 0));
  // 对焦：先糊，转过头一点，再转回来
  float blur = 0.028 * (1. - ramp(0.75, 1.72, u.t)) + 0.0042 * bump(1.66, 1.90, 2.25, u.t);
  float soften = max(blur, 0.0006) * W;
  float edge = soft(p.x, u.photo.x, u.photo.x + u.photo.z, soften) * soft(p.y, u.photo.y, u.photo.y + u.photo.w, soften);
  vec2 q = (p - u.photo.xy) / u.photo.zw;
  vec3 bare = vec3(1.0, 0.93, 0.80) * (0.62 + 0.30 * exp(-dot(p - middle, p - middle) / (W * W * 0.10)));
  float dust = smoothstep(0.80, 0.90, textureLod(noise, q * vec2(0.9, 0.6) + 0.37, 0.).g);
  bare *= 1. - 0.25 * dust;
  vec3 lit = bare;
  if (u.t > 0.42 && edge > 0.) {
    // 片子落下来：先是黑色片框，再是画面
    vec3 fall = vec3(0.); const int n = 10; float speed = (1. - drop) * 0.16;
    for (int i = 0; i < n; i++) {
      float y = q.y + (1. - drop) * 1.12 + speed * (float(i) / float(n) - 0.5), fuzz = max(soften / u.photo.w, 0.0008);
      vec3 v = disc(photo, vec2(q.x, clamp(y, 0.0, 1.0)) * size, size, blur * size.x, vec4(0., 0., size), 9. * smoothstep(0., 0.02, blur), drop < 1. ? 40 : 220);
      if (drop < 1.) v = mix(mix(v, vec3(0.003), smoothstep(1. - fuzz, 1. + fuzz, y)), bare, smoothstep(1.12 - fuzz, 1.12 + fuzz, y));
      fall += v; if (drop >= 1.) { fall = v * float(n); break; }
    }
    lit = fall / float(n);
  }
  // 画面映在周围的墙上：片子落下以前是一片暖白，之后就是成品里的那圈光
  float away = apart(p, u.photo) / W;
  vec3 blank = vec3(1.0, 0.93, 0.80) * 0.5 * reach() * (0.14 * exp(-away * 30.) + 0.044 * exp(-away * 9.));
  vec3 spill = mix(blank, thrown(done, more, p), smoothstep(0.42, 0.62, u.t));
  vec3 c = mix(wall * mix(unlit, 1.0, lamp) + spill * lamp, lit, edge * lamp);
  if (within(p, u.photo) && u.t > 2.3) c = full;
  put(settle(c, p));
}`,
  advance: `${HEAD}${THROW}
// 灯没亮时一片漆黑，照片闪亮着落进来；换片时抽走，黑一会儿，再亮。每一刻的样子由外面算好：strip 是这一张投在墙上的位置；
// extra 是亮度倍数、横移、歪多少、这一帧里动多少；screen 是光门走到哪、是不是在关、是不是成品那张。
void main() { vec2 at = place() - .5;
  vec2 p = at + 0.5; vec4 box = u.strip;
  float light = u.extra.x, shift = u.extra.y, tilt = u.extra.z, speed = u.extra.w, gate = u.screen.x, main = u.screen.z;
  vec3 full = textureLod(done, p / u.size, 0.).rgb;
  if (main > 0. && light <= 1. && gate > 1.9) { put(full); return; }
  vec2 size = vec2(textureSize(slide, 0)), middle = box.xy + box.zw / 2., q = (p - box.xy) / box.zw;
  // 光门是一道斜着走的虚边：打开时从左下到右上，关上时从右下到左上
  vec2 r = clamp(q - 0.5, -0.5, 0.5);
  float open = u.screen.y > 0. ? 1. - smoothstep(gate - 0.45, gate + 0.45, r.x + r.y) : 1. - smoothstep(gate - 0.3, gate + 0.3, r.x - r.y), room = smoothstep(-1.2, 1.2, gate);
  // 片子横着动，曝光的这一帧里拖出影子
  vec3 lit = vec3(0.); float edge = 0.; int n = speed > 1. ? 32 : 1; float fine = n > 1 ? max(0.0, log2(speed / float(n))) : 0.;
  for (int i = 0; i < n; i++) {
    vec2 s = vec2(p.x - shift - tilt * (p.y - middle.y) - (n > 1 ? speed * ((float(i) + .5) / float(n) - .5) : 0.), p.y);
    float inside = soft(s.x, box.x, box.x + box.z, 0.5) * soft(s.y, box.y, box.y + box.w, 0.5);
    lit += textureLod(slide, (s - box.xy) / box.zw, float(fine)).rgb * inside; edge += inside;
  }
  lit /= max(edge, 1e-4); edge /= float(n);
  // 过曝：亮处顶到白，往旁边稍稍发光
  float over = light - 1.;
  vec3 near = textureLod(slide, clamp(q, 0.06, 0.94), float(max(0.0, log2(size.x / 12.)))).rgb, mean = textureLod(slide, vec2(0.5), 20.).rgb;
  lit = lit * light + near * 0.02 * over;
  float away = apart(vec2(p.x - shift, p.y), box) / u.size.x;
  vec3 wall = textureLod(more, p / u.size, 0.).rgb, spill = main > 0. ? thrown(done, more, p) : near * reach() * (0.14 * exp(-away * 30.) + 0.044 * exp(-away * 9.));
  // 墙上印的字灯一亮就在，不论比墙深还是浅
  vec3 bright = main > 0. && !within(p, u.photo) ? full : wall + spill;
  vec3 dark = wall * unlit, around = mix(dark, bright + spill * over, room) + mean * 0.006 * over * room;
  put(mix(around, mix(dark, lit, open), edge));
}`,
  emboss: `${HEAD}
float relief(sampler2D more, vec2 uv, float extra) { return textureLod(more, uv, float(0.6 + extra)).r * 0.45 + textureLod(more, uv, float(1.9 + extra)).r * 0.55; }
// 铜版离纸多高（1 是拿在手里，0 是压着），和离它该在的地方还有多远（1 是在画面外）。0.60 秒压到，1.64 秒抬起。
vec2 lowered(float t) {
  float fall = sat((t - 0.44) / 0.16), up = sat((t - 1.64) / 0.34);
  return vec2(max((1. - fall * fall) * step(t, 0.60), up * up * (3. - 2. * up)), max(1. - ramp(0.10, 0.50, t), pow(sat((t - 1.72) / 0.40), 1.8)));
}
// 开始是一张白纸；铜版压下去，再抬起来，字才在纸里。
// photo 是还没压字的成品；more 是要压的字；strip 是铜版压在哪儿，没有字时宽为 0。成品里已经是灯停下来那个角度的明暗，这里按比例换算成别的角度。
void main() { vec2 at = place() - .5;
  vec2 p = at + 0.5, uv = p / u.size, k = p / grid();
  bool pressed = u.t > 0.62; vec3 c = pressed ? textureLod(done, uv, 0.).rgb : textureLod(photo, uv, 0.).rgb;
  // 压好以后，灯从左边低低地照着新压的痕，再慢慢抬到左上
  float go = ramp(1.55, 2.5, u.t), a = mix(-3.35, -2.36, go), extra = log2(u.size.x / 1100.);
  vec2 l = vec2(cos(a), sin(a)), end = vec2(cos(-2.36), sin(-2.36)), reach = 0.00127 * u.size.x / u.size;
  float grain = (textureLod(noise, (k + l * 1.2) / 760., 0.).b - textureLod(noise, (k - l * 1.2) / 760., 0.).b) * 1.2 + (textureLod(noise, (k + l * 3.) / 900., 0.).g - textureLod(noise, (k - l * 3.) / 900., 0.).g) * 1.4;
  float press = 0., last = 0., inner = 0.;
  if (pressed) {
    press = relief(more, uv + l * reach, extra) - relief(more, uv - l * reach, extra); last = relief(more, uv + end * reach, extra) - relief(more, uv - end * reach, extra);
    inner = textureLod(more, uv, float(3.2 + extra)).r * 0.03;
  }
  float beam = exp(-pow((uv.x - 0.12) / mix(0.75, 1.6, go), 2.0)), power = mix(mix(0.55, 0.92, beam), 1.0, go);
  vec3 warm = mix(vec3(1.0, 0.965, 0.905), vec3(1.), go);
  if (!within(p, u.photo)) c *= max(1. - grain * mix(0.42, 0.0, go) - press * mix(1.6, 1.0, go) - inner, 0.0) / max(1. - last - inner, 0.12) * mix(1.04, 1.0, go);
  if (u.strip.z > 0. && u.t > 0.08 && u.t < 2.16) {
    vec2 half_ = u.strip.zw * 0.5, mid = u.strip.xy + half_; float S = u.size.x, corner = 0.006 * S;
    float random = textureLod(noise, p / 1024. + 0.53, 0.).a, cover = 0., shadow = 0.; vec3 brass = vec3(0.); const int n = 14;
    for (int i = 0; i < n; i++) {
      vec2 at_ = lowered(u.t - (float(i) + random) / float(n) / 70.); float high = at_.x, scale = 1. + 0.10 * high;
      vec2 where = mid + vec2(0.03 * S * high, at_.y * (u.size.y - mid.y + half_.y * 1.3 + 0.05 * S)); where = u.size * 0.5 + (where - u.size * 0.5) * scale;
      // 影子：灯在左上，抬得越高，落得越远、越散
      float spin = float(i) * 2.39996323 + random * 6.28; vec2 off = vec2(0.055, 0.075) * S * high + vec2(0.0015, 0.0025) * S + vec2(cos(spin), sin(spin)) * sqrt((float(i) + .5) / float(n)) * S * (0.004 + 0.045 * high);
      vec2 e = abs(p - off - where) - half_ * scale + corner; shadow += length(max(e, 0.)) + min(max(e.x, e.y), 0.0) < corner ? 1. : 0.;
      vec2 q = (p - where) / scale, d = abs(q) - half_ + corner; float gap = length(max(d, 0.)) + min(max(d.x, d.y), 0.0) - corner;
      if (gap > 0.) continue;
      // 拉丝的黄铜：横着的细丝，亮处随高低移动，四边倒了角
      vec2 g = q / grid(); float hair = textureLod(noise, vec2(g.x / 16000., g.y / 700.), 0.).a * 0.5 + textureLod(noise, vec2(g.x / 9000. + 0.4, g.y / 260.), 0.).b * 0.5 - 0.5;
      float x = q.x / half_.x + 0.55 * high - 0.10, y = q.y / half_.y;
      float shine = 0.30 + 0.62 * exp(-pow((x + 0.45) / 0.50, 2.0)) + 0.20 * exp(-pow((x - 0.75) / 0.28, 2.0)) - 0.07 * y;
      vec3 metal = mix(vec3(0.42, 0.27, 0.10), vec3(0.95, 0.77, 0.45), sat(shine)) * (0.62 + 0.55 * shine) * (1. + 0.30 * hair);
      float bevel = smoothstep(-0.0042 * S, -0.0032 * S, gap); vec2 out_ = d.x > d.y ? vec2(sign(q.x), 0.) : vec2(0., sign(q.y));
      metal = mix(metal, metal * (0.72 - 0.75 * dot(out_, vec2(0.55, 0.80))) + 0.10 * max(-dot(out_, vec2(0.55, 0.80)), 0.0), bevel);
      brass += metal; cover += 1.;
    }
    c *= 1. - 0.55 * shadow / float(n);
    c = c * (1. - cover / float(n)) + brass / float(n);
  }
  put(settle(c * power * warm, p));
}`,
  lay: `${HEAD}
// more 是空的纸面。extra：几张、第一张落下的时刻、相隔多久、每张在空中多久。
void main() { vec2 at = place() - .5;
  vec2 p = at + 0.5; float side = min(u.size.x, u.size.y);
  vec3 c = textureLod(more, p / u.size, 0.).rgb, full = textureLod(done, p / u.size, 0.).rgb;
  float random = textureLod(noise, at / 1024. + fract(u.t * vec2(5.3, 9.1)), 0.).a;
  bool tall = u.size.y > u.size.x * 1.5;
  const int rounds = 14;
  for (int i = 0; i < int(u.extra.x); i++) {
    vec4 box = boxes[i]; float land = u.extra.y + u.extra.z * float(i), fall = u.extra.w, edge = max(1.0, side * 0.0024);
    if (u.t <= land - fall) continue;
    if (u.t >= land) {
      // 贴到纸面，影子很快散掉
      c *= 1. - 0.30 * (1. - ramp(land, land + 0.28, u.t)) * exp(-apart(p, box) / (side * 0.006));
      if (within(p, box + vec4(-1., -1., 2., 2.) * edge)) c = full;
      continue;
    }
    // 还在半空：从下面（长图从右边）送进来，越来越慢，最后落下
    vec2 middle = box.xy + box.zw / 2., from = tall ? vec2((u.size.x - box.x) * 1.06, (hash(float(i) + 3.0) - 0.5) * 0.10 * side)
                              : vec2((hash(float(i) + 3.0) - 0.5) * 0.34 * side, (u.size.y - box.y) * 1.06);
    float spin = (hash(float(i) + 11.0) - 0.5) * 0.42; vec3 sum = vec3(0.); float cover = 0., dark = 0.;
    for (int k = 0; k < rounds; k++) {
      float x = sat((u.t - (float(k) + random) / float(rounds) / 60. - land + fall) / fall), rest = 1. - x, high = 1. - pow(x, 2.6), scale = 1. + 0.055 * high, turn = spin * rest * rest;
      vec2 off = from * rest * rest * rest, jitter = vec2(fract(float(k) * 0.7548777), fract(float(k) * 0.5698403)) - 0.5, d = p + jitter - middle - off, w = p - middle - off - high * vec2(0.016, 0.030) * side;
      mat2 back = mat2(vec2(cos(turn), -sin(turn)), vec2(sin(turn), cos(turn)));
      d = back * d / scale; w = back * w / scale;
      if (all(lessThanEqual(abs(d), box.zw / 2.))) { sum += textureLod(done, (middle + d) / u.size, float(rest > 0.25 ? 0.7 : 0.0)).rgb; cover += 1.; }
      float blur = (0.004 + 0.028 * high) * side; vec2 q = smoothstep(-blur, blur, box.zw / 2. - abs(w));
      dark += q.x * q.y * mix(0.40, 0.24, high);
    }
    c *= 1. - dark / float(rounds);
    c = mix(c, sum / max(cover, 1.0), cover / float(rounds));
  }
  put(settle(c, p));
}`,
  blocks: `${HEAD}
// 离开地面多高：以 v 的速度弹起来，又落回去。
float hop(float t, float v, float pull) { return t > 0. ? max(v * t - pull / 2. * t * t, 0.0) : 0.0; }
// extra：几格、重力（画面高度为 1）、照片是第几格、照片落下的时刻。boxes 前一半是位置，后一半的 x 是落下的时刻；color 是黑线。
void main() { vec2 at = place() - .5;
  vec2 p = at + 0.5; float high = u.size.y, pull = u.extra.y * high, heavy = u.extra.w; int count = int(u.extra.x);
  vec3 c = u.color.rgb, full = textureLod(done, p / u.size, 0.).rgb;
  float random = textureLod(noise, at / 1024. + fract(u.t * vec2(5.3, 9.1)), 0.).a;
  const int rounds = 28;
  for (int i = 0; i < count; i++) {
    vec4 box = boxes[i]; float land = boxes[count + i].x, drop = box.y + box.w + 2., fall = sqrt(2. * drop / pull);
    if (p.x < box.x || p.x >= box.x + box.z || u.t <= land - fall) continue;
    // 照片落下时，已经在下面的格子轻轻跳一下；跳完就不动了
    bool jumps = i != int(u.extra.z) && land < heavy;
    if (u.t > land + 0.2 && !(jumps && u.t > heavy && u.t < heavy + 0.2)) { if (within(p, box)) c = full; continue; }
    vec3 sum = vec3(0.); float cover = 0.;
    for (int k = 0; k < rounds; k++) {
      float t = u.t - (float(k) + random) / float(rounds) / 60., s = max(t - land + fall, 0.0);
      float off = t < land ? pull / 2. * s * s - drop : -hop(t - land, 0.1 * pull * fall, pull);
      if (jumps) off -= hop(t - heavy, sqrt(2. * pull * 0.005 * high), pull);
      float y = p.y - off;
      if (y >= box.y && y < box.y + box.w) { sum += textureLod(done, vec2(p.x, y) / u.size, float(t < land ? 0.8 : 0.0)).rgb; cover += 1.; }
    }
    c = mix(c, sum / max(cover, 1.0), cover / float(rounds));
  }
  put(settle(c, p));
}`,
}

// 把画面归成一块块平整的颜色：四周分八瓣，哪一瓣最匀就取哪一瓣的平均色，所以边缘还是清楚的。存的是开过方的数，暗处才够细。
export const BRUSH = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D photo; uniform vec2 size; uniform bool first; out vec4 result;
void main() { 
  vec2 p = gl_FragCoord.xy; const int r = 7;
  vec4 mean[8]; vec3 square[8]; for (int k = 0; k < 8; k++) { mean[k] = vec4(0.); square[k] = vec3(0.); }
  const float zeta = 2. / float(r), eta = (zeta + cos(0.58)) / (sin(0.58) * sin(0.58)); float lod = first ? max(0.0, log2(float(textureSize(photo, 0).x) / size.x)) : 0.0;
  for (int y = -r; y <= r; y++) for (int x = -r; x <= r; x++) {
    vec2 v = vec2(x, y) / float(r); float w[8], sum = 0.;
    vec3 c = textureLod(photo, (p + vec2(x, y)) / size, lod).rgb; if (first) c = sqrt(c);
    for (int turn = 0; turn < 2; turn++) {
      float xx = zeta - eta * v.x * v.x, yy = zeta - eta * v.y * v.y; vec4 z = max(vec4(v.y + xx, -v.x + yy, -v.y + xx, v.x + yy), 0.0); z *= z;
      for (int k = 0; k < 4; k++) { w[k * 2 + turn] = z[k]; sum += z[k]; }
      v = 0.70710678 * vec2(v.x - v.y, v.x + v.y);
    }
    float g = exp(-3.125 * dot(v, v)) / max(sum, 1e-6);
    for (int k = 0; k < 8; k++) { mean[k] += vec4(c, 1.) * w[k] * g; square[k] += c * c * w[k] * g; }
  }
  vec4 all_ = vec4(0.);
  for (int k = 0; k < 8; k++) {
    vec3 m = mean[k].rgb / mean[k].w, s = abs(square[k] / mean[k].w - m * m); float weight = 1. / (1. + pow(1500. * (s.r + s.g + s.b), 4.0));
    all_ += vec4(m, 1.) * weight;
  }
  result = vec4(all_.rgb / all_.w, 1.);
}`
