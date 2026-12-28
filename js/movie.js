// 影片和打包：自己写 MP4 和 zip。不联网，不用别的库。
import { join, num, crc32 } from './photo.js'
const te = new TextEncoder()
const u8 = n => num(n, 1), u16 = n => num(n, 2), u32 = n => num(n, 4), zero = n => new Uint8Array(n)
const box = (type, ...body) => { const b = join(...body); return join(u32(b.length + 8), type, b) }
const full = (type, flags, ...body) => box(type, u32(flags), ...body)

// ── 影片：自己写 MP4 文件
const SCALE = 600
const matrix = join(u32(0x10000), zero(12), u32(0x10000), zero(12), u32(0x40000000))
const runs = list => { const out = []; for (const v of list) { const last = out.at(-1); last && last[1] === v ? last[0]++ : out.push([1, v]) } return out }

/** 写成 MP4；目录放在最前面，网上边下边播也行。 */
export function writeMovie({ video, audio, duration }) {
  const total = Math.round(duration * SCALE), ftyp = box('ftyp', 'isom', u32(512), 'isomiso2avc1mp41'), tracks = [videoTrack(video, total), audio && audioTrack(audio, total)].filter(Boolean)
  const mvhd = full('mvhd', 0, zero(8), u32(SCALE), u32(total), u32(0x10000), u16(0x100), zero(10), matrix, zero(24), u32(tracks.length + 1))
  // 数据一条轨接一条轨地放。目录有多长和位置的数字无关，先量一遍再填
  const index = () => box('moov', mvhd, tracks.map((t, i) => trak(t, i + 1, total)))
  for (const t of tracks) t.offset = 0
  let at = ftyp.length + index().length + 8
  const start = at
  for (const t of tracks) { t.offset = at; at += t.data.length }
  return new Blob([ftyp, index(), u32(at - start + 8), 'mdat', ...tracks.map(t => t.data)], { type: 'video/mp4' })
}

function trak(t, number, total) {
  const edits = t.edits ?? [[total, 0]]
  const media = t.kind === 'vide' ? full('vmhd', 1, zero(8)) : full('smhd', 0, zero(4))
  const sizes = t.sizes, stts = runs(t.durations)
  const stbl = box('stbl',
    full('stsd', 0, u32(1), t.entry),
    full('stts', 0, u32(stts.length), stts.map(r => r.map(u32))),
    t.shifts ? full('ctts', 0, u32(runs(t.shifts).length), runs(t.shifts).map(r => r.map(u32))) : [],
    t.keys ? full('stss', 0, u32(t.keys.length), t.keys.map(u32)) : [],
    full('stsc', 0, u32(1), u32(1), u32(sizes.length), u32(1)),
    full('stsz', 0, u32(0), u32(sizes.length), sizes.map(u32)),
    full('stco', 0, u32(1), u32(t.offset)))
  return box('trak',
    full('tkhd', 15, zero(8), u32(number), u32(0), u32(total), zero(8), u16(0), u16(0), u16(t.kind === 'soun' ? 0x100 : 0), u16(0), matrix, u32((t.width ?? 0) * 65536), u32((t.height ?? 0) * 65536)),
    box('edts', full('elst', 0, u32(edits.length), edits.map(([d, m]) => [u32(d), u32(m), u32(0x10000)]))),
    box('mdia',
      full('mdhd', 0, zero(8), u32(t.scale), u32(t.durations.reduce((a, b) => a + b, 0)), u16(0x55c4), u16(0)),
      full('hdlr', 0, zero(4), t.kind, zero(12), u8(0)),
      box('minf', media, box('dinf', full('dref', 0, u32(1), full('url ', 1))), stbl)))
}

function videoTrack({ chunks, config, width, height, fps }, total) {
  const step = SCALE / fps, shown = chunks.map(c => Math.round(c.time * SCALE / 1e6))
  // 编码器可能调换帧的先后，用 ctts 说明每帧该在何时出现
  const late = Math.max(0, ...shown.map((t, i) => i * step - t)), shifts = shown.map((t, i) => t + late - i * step)
  const c = config.colorSpace ?? {}
  const primaries = { bt709: 1, smpte170m: 6, bt470bg: 5, smpte432: 12 }[c.primaries] ?? 1
  const transfer = { bt709: 1, smpte170m: 1, 'iec61966-2-1': 13 }[c.transfer] ?? 1
  const mix = { bt709: 1, smpte170m: 6, bt470bg: 6 }[c.matrix] ?? 1
  const hevc = config.codec.startsWith('h')
  const entry = box(hevc ? 'hvc1' : 'avc1', zero(6), u16(1), zero(16), u16(width), u16(height), u32(0x480000), u32(0x480000), u32(0), u16(1), zero(32), u16(24), u16(0xffff),
    box(hevc ? 'hvcC' : 'avcC', new Uint8Array(config.description)), box('colr', 'nclx', u16(primaries), u16(transfer), u16(mix), u8(c.fullRange ? 128 : 0)))
  return { kind: 'vide', scale: SCALE, width, height, entry, data: join(chunks.map(c => c.data)), sizes: chunks.map(c => c.data.length),
    durations: chunks.map(() => step), shifts: shifts.some(Boolean) ? shifts : null, keys: chunks.flatMap((c, i) => c.key ? [i + 1] : []), edits: [[total, late]] }
}

// Chrome 只给两个字节的设置；Safari 给的外面还包着几层，剥到第 5 种标签才是
function audioConfig(d) {
  if (d[0] !== 3) return d
  const inside = at => { let n = 0, b; do { b = d[at++]; n = n << 7 | b & 127 } while (b & 128); return [at, n] }
  let [at] = inside(1); [at] = inside(at + 3 + 1)
  const [start, size] = inside(at + 13 + 1)
  return d.subarray(start, start + size)
}

function audioTrack({ chunks, config, skip }, total) {
  const asc = audioConfig(new Uint8Array(config.description)), rate = config.sampleRate
  const part = (tag, ...body) => { const b = join(...body); return join(u8(tag), u8(b.length), b) }
  const esds = full('esds', 0, part(3, u16(0), u8(0), part(4, u8(0x40), u8(0x15), zero(3), u32(160000), u32(160000), part(5, asc)), part(6, u8(2))))
  const entry = box('mp4a', zero(6), u16(1), zero(8), u16(config.numberOfChannels), u16(16), zero(4), u32(rate * 65536), esds)
  return { kind: 'soun', scale: rate, entry, data: join(chunks.map(c => c.data)), sizes: chunks.map(c => c.data.length), durations: chunks.map(() => 1024), edits: [[total, skip]] }
}

// ── 编码
// 有的设备嘴上说支持，其实一帧也不出，所以一种不行就换下一种，从头再来。
const H264 = ['avc1.640033', 'avc1.42e033'], HEVC = 'hvc1.1.6.L153.B0'
/** `hevc`：先用 HEVC。尺寸大时，苹果的 H.264 会把暗处的纹理抹平，加码率也没用，HEVC 不会。
 * 平时先用 H.264，哪里都能放。 */
export async function encodeVideo(canvas, draw, { fps, duration, bitrate, hevc, onProgress }) {
  if (!('VideoEncoder' in window)) throw new Error('这个浏览器太旧，做不了动态，请更新系统或浏览器')
  const { width, height } = canvas
  for (const codec of hevc ? [HEVC, ...H264] : [H264[0], HEVC, H264[1]]) {
    const settings = { codec, width, height, framerate: fps, bitrate, ...(codec[0] === 'a' ? { avc: { format: 'avc' } } : { hevc: { format: 'hevc' } }) }
    if (!(await VideoEncoder.isConfigSupported(settings).catch(() => ({}))).supported) continue
    const video = await tryEncoding(canvas, draw, settings, Math.round(duration * fps), onProgress).catch(e => console.warn(codec, e))
    if (video) return { ...video, width, height, fps }
  }
  throw new Error('这个浏览器不支持导出视频')
}

async function tryEncoding(canvas, draw, settings, count, onProgress) {
  const fps = settings.framerate, chunks = []
  let config, failed
  const encoder = new VideoEncoder({
    output(chunk, meta) {
      if (meta?.decoderConfig) config = meta.decoderConfig
      const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data)
      chunks.push({ data, time: chunk.timestamp, key: chunk.type === 'key' })
    },
    error(e) { failed = e },
  })
  // 三秒没有新的一帧出来，就算停住了
  const settle = async done => {
    for (let seen = chunks.length, since = performance.now(); !done();) {
      if (failed) throw failed
      if (chunks.length > seen) { seen = chunks.length; since = performance.now() }
      if (performance.now() - since > 3000) throw new Error('编码器停住了')
      await new Promise(r => setTimeout(r, 2))
    }
  }
  try {
    encoder.configure(settings)
    for (let i = 0; i < count; i++) {
      draw(i / fps)
      const frame = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) })
      encoder.encode(frame, { keyFrame: i % fps === 0 }); frame.close()
      await settle(() => encoder.encodeQueueSize <= 4)
      onProgress?.(i / count)
    }
    let flushed = false
    encoder.flush().then(() => { flushed = true }, e => { failed = e })
    await settle(() => flushed)
    if (chunks.length !== count || !config?.description) throw new Error('编码不完整')
    return { chunks, config }
  } finally { if (encoder.state !== 'closed') encoder.close() }
}

// 没有声音编码功能的浏览器返回 null，做成无声的。编码器开头多出的 2112 个采样，苹果系统会自己跳过，这里不用再跳。
export async function encodeAudio(buffer, duration) {
  if (!('AudioEncoder' in window)) return null
  const sampleRate = buffer.sampleRate, numberOfChannels = 2, settings = { codec: 'mp4a.40.2', sampleRate, numberOfChannels, bitrate: 160000 }
  if (!(await AudioEncoder.isConfigSupported(settings).catch(() => ({}))).supported) return null
  const chunks = []
  let config, failed
  const encoder = new AudioEncoder({
    output(chunk, meta) {
      if (meta?.decoderConfig?.description) config = meta.decoderConfig
      const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data); chunks.push({ data })
    },
    error(e) { failed = e },
  })
  encoder.configure(settings)
  const length = Math.round(duration * sampleRate), data = new Float32Array(length * 2)
  for (let c = 0; c < 2; c++) data.set(buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1)).subarray(0, length), c * length)
  const sound = new AudioData({ format: 'f32-planar', sampleRate, numberOfFrames: length, numberOfChannels, timestamp: 0, data })
  encoder.encode(sound); sound.close()
  await encoder.flush(); encoder.close()
  if (failed || !config) return null
  return { chunks, config: { ...config, sampleRate, numberOfChannels }, skip: 0 }
}

// ── 几个文件装进一个 zip（不压缩），电脑上只用存一次
export async function zip(files) {
  const le = (n, bytes) => num(n, bytes).reverse()
  const parts = [], index = []
  let at = 0
  for (const file of files) {
    const data = new Uint8Array(await file.arrayBuffer()), name = te.encode(file.name)
    const now = new Date()
    const head = join(le(20, 2), le(0x800, 2), le(0, 2), le(now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1, 2), le((now.getFullYear() - 1980) << 9 | (now.getMonth() + 1) << 5 | now.getDate(), 2),
      le(crc32(data), 4), le(data.length, 4), le(data.length, 4), le(name.length, 2), le(0, 2))
    parts.push(join(le(0x04034b50, 4), head, name), data)
    index.push(join(le(0x02014b50, 4), le(20, 2), head, zero(10), le(at, 4), name))
    at += 30 + name.length + data.length
  }
  const list = join(index)
  return new Blob([...parts, list, le(0x06054b50, 4), zero(4), le(files.length, 2), le(files.length, 2), le(list.length, 4), le(at, 4), le(0, 2)], { type: 'application/zip' })
}
