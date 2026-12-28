// 动态的声音，都由真实录音剪成，来源见 README。时刻和画面对得上。
import { MOTIONS, landings, dropTimes } from './motion.js'

const RATE = 48000, files = {}
const load = name => files[name] ??= (async () => {
  const bytes = await (await fetch(new URL(`../sounds/${name}.m4a`, import.meta.url))).arrayBuffer()
  return new OfflineAudioContext(2, RATE, RATE).decodeAudioData(bytes)
})().catch(e => { console.warn('声音没读到', e); delete files[name]; return null })

/** 碰一下的录音，五次排在一个文件里，每 0.6 秒一次，都在第 0.1 秒碰到；按给的时刻一次次放。 */
function taps(list, from) {
  const made = new AudioBuffer({ length: 3 * RATE, numberOfChannels: 2, sampleRate: RATE }), slot = .6 * RATE
  for (let c = 0; c < 2; c++) {
    const out = made.getChannelData(c), source = from.getChannelData(Math.min(c, from.numberOfChannels - 1))
    for (const { time, take, gain = 1, pan = 0 } of list) {
      const start = Math.floor(time * RATE) - .1 * RATE, k = gain * Math.min(1, c ? 1 + pan : 1 - pan)
      for (let i = 0; i < slot; i++) if (start + i >= 0 && start + i < out.length && take * slot + i < source.length) out[start + i] += source[take * slot + i] * k
    }
    for (let i = 0; i < out.length; i++) out[i] = Math.min(1, Math.max(-1, out[i]))
  }
  return made
}

/** `count` 是一份里有几张照片，`plan` 是排好的版。读不到时返回 null，做成无声的。 */
export async function soundFor(id, style, plan, count) {
  const name = id === 'shutter' ? style === 'sony' ? 'shutter-sony' : 'shutter-gr' : id === 'advance' ? `advance-${Math.min(Math.max(count, 1), 5)}` : MOTIONS[id].sound ?? id, from = await load(name)
  if (!from) return null
  if (id === 'lay') { const { first, step } = landings(plan.photos.length); return taps(plan.photos.map((_, i) => ({ time: first + step * i, take: i % 5 })), from) }
  if (id === 'blocks') {
    // 小的轻一些，在左边的声音偏左；照片用最沉的那一次
    const whole = plan.tiles.reduce((n, t) => n + t.w * t.h, 0)
    return taps(dropTimes(plan.tiles).map((time, i) => { const t = plan.tiles[i]; return t.paint === null ? { time, take: 4 } : { time, take: i % 4, gain: Math.min(1, .5 + t.w * t.h / whole * 5), pan: ((t.x + t.w / 2) / plan.width - .5) * .9 } }), from)
  }
  return from
}
