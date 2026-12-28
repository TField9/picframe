// 访客计数。网页自己没有服务器，数字记在免费的 Abacus 上；只加一，不带任何别的内容。
// 同一个浏览器只算一次。连不上就不显示，不影响别的功能。
const HOME = 'tfield9.github.io', URL = 'https://abacus.jasoncameron.dev/', KEY = HOME + '/picframe', SEEN = 'picframe-counted'
const seen = () => { try { return !!localStorage.getItem(SEEN) } catch { return false } }

export async function visits() {
  const add = location.hostname === HOME && !seen()
  const answer = await fetch(URL + (add ? 'hit/' : 'get/') + KEY, { referrerPolicy: 'no-referrer', credentials: 'omit', signal: AbortSignal.timeout(8000) }), { value } = await answer.json()
  if (!answer.ok || !(value > 0)) throw new Error('没有数字')
  if (add) try { localStorage.setItem(SEEN, '1') } catch { /* 不让存就算了 */ }
  return value
}

/** 像老式里程表：每一位是一条数字带，从右往左依次停下。 */
export function meter(value) {
  const digits = String(value).padStart(5, '0'), box = document.createElement('div'), first = digits.search(/[1-9]/)
  box.className = 'meter'; box.setAttribute('role', 'img'); box.setAttribute('aria-label', `${value} 位访客来过`)
  const reels = [...digits].map((d, i) => {
    const cell = document.createElement('i'), reel = document.createElement('b'), turns = i < first ? 0 : 1 + (digits.length - 1 - i), stop = turns * 10 + Number(d)
    cell.className = i < first ? 'zero' : ''; reel.textContent = Array.from({ length: stop + 1 }, (_, n) => n % 10).join('\n'); reel.style.transitionDuration = 1 + (digits.length - 1 - i) * .22 + 's'
    cell.append(reel); return [cell, reel, stop]
  })
  const words = document.createElement('span'); words.textContent = '位访客来过'
  const color = name => Object.assign(document.createElement('i'), { className: name })
  box.append(color('red'), ...reels.map(r => r[0]), color('side'), words)
  const run = () => reels.forEach(([, reel, stop]) => { reel.style.transform = `translateY(calc(var(--digit) * -${stop}))` })
  requestAnimationFrame(() => requestAnimationFrame(run)); setTimeout(run, 120)
  return box
}
