// 画面の動き。build.py が index.html の末尾に埋め込む。
// localStorage のキー（mp-stars、mp-star-dates、mp-year-年名、mp-position-v2、mp-kaiji-stars、mp-kaiji-view）と値の形は変えない。変えると利用者の記録が失われる。

const $ = (selector, root = document) => root.querySelector(selector)
const all = (selector, root = document) => Array.from(root.querySelectorAll(selector))

const cards = all('article')
const q = $('#q'), findBox = $('#find'), emptyBox = $('#empty'), resume = $('#resume')
const searchBtn = $('#search'), openAllBtn = $('#openAll'), blindBtn = $('#blind'), favBtn = $('#fav')
const tocPanel = $('#toc'), yearsPanel = $('#years'), guidePanel = $('#guide'), drillPanel = $('#drill')
const calm = matchMedia('(prefers-reduced-motion: reduce)')

let favOnly = false   // ☆を付けたカードだけを表示しているか
let allOpen = false   // 「全て開く」を押した状態か
let shuffled = false  // 暗記で、カードを順不同で出しているか
const embedded = parent !== window   // PDFを読む画面（reader/）の上に開かれているか
const isBlind = () => document.body.classList.contains('blind')
const visible = () => cards.filter(card => !card.hidden)

// ---------- 保存 ----------

function load(key) {
  try { return localStorage.getItem(key) } catch { return null }
}
function save(key, value) {
  try { localStorage.setItem(key, value); return true } catch { return false }
}
function loadJSON(key) {
  try { return JSON.parse(load(key)) } catch { return null }
}

// ---------- ☆ ----------

const stars = new Set()
const starDates = new Map()   // ☆を付けた日。mp-stars とは別に持つので、日付のない以前の☆もそのまま使える
let starWarned = false

function datesIn(data) {   // {"n25":"2026-12-31"} から、日付の形をしたものだけを取り出す
  return Object.entries(data ?? {}).filter(([, day]) => /^\d{4}-\d\d-\d\d$/.test(day))
}
function today() {
  const now = new Date()
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-')
}
function starDay(card) {   // '2026-01-05' を '1/5' に直す
  return starDates.get(card.id)?.split('-').slice(1).map(Number).join('/') || ''
}
function readStars() {
  const saved = loadJSON('mp-stars')
  if (!Array.isArray(saved) || starWarned) return   // 保存できない端末では、画面に出ている☆を残す
  stars.clear()
  starDates.clear()
  saved.forEach(id => stars.add(id))
  datesIn(loadJSON('mp-star-dates')).forEach(([id, day]) => { if (stars.has(id)) starDates.set(id, day) })
}
function paintStar(card) {
  const on = stars.has(card.id), star = $('.star', card), day = on ? starDay(card) : ''
  star.textContent = on ? '★' : '☆'
  star.dataset.day = day   // style.css が、★の左に表示する
  star.setAttribute('aria-pressed', on)
  star.setAttribute('aria-label', $('.no', card).textContent.slice(0, 3) + 'に☆を付ける' + (day && '　' + day))
}
function saveStars() {
  const ok = save('mp-stars', JSON.stringify([...stars])) && save('mp-star-dates', JSON.stringify(Object.fromEntries(starDates)))
  if (!ok && !starWarned) {
    starWarned = true
    alert('このブラウザの設定では☆を保存できません。ページを閉じると☆は消えます。')
  }
  return ok
}
function toggleStar(card) {
  const on = !stars.has(card.id)   // 画面に見えている印の逆にする
  readStars()
  if (on) {
    stars.add(card.id)
    starDates.set(card.id, today())
  } else {
    stars.delete(card.id)
    starDates.delete(card.id)
  }
  cards.forEach(paintStar)
  saveStars()
  if (favOnly) filter()
}
readStars()
cards.forEach(paintStar)
// PDFの上に開いたカードや、別のタブで付け外しした☆を、この画面にも出す
function followStars() {
  readStars()
  cards.forEach(paintStar)
  if (favOnly) filter()
}
addEventListener('storage', event => { if (event.key?.startsWith('mp-star')) followStars() })
addEventListener('pageshow', event => { if (event.persisted) followStars() })

// ---------- 条文 ----------
// 条文の本文は、template 要素の lawTexts に一つずつある。カードの条文を開いた時に写し、根拠の語句に印を付ける

const lawTexts = new Map(all('.law', $('#lawTexts').content).map(law => [law.dataset.law.replace('_', 'の'), law]))
const lawText = name => lawTexts.get(name)

function fillLaws(card) {
  const box = $('.texts', card)
  if (box.firstChild) return
  for (const name of card.laws) {
    const law = lawText(name).cloneNode(true)
    // この id は「続きから」の位置の保存にも使う
    all('p', law).forEach((p, i) => p.id = 'r' + card.id.slice(1) + '-' + law.dataset.law + '-' + i)
    box.append(law)
  }
  for (const jump of all('.jump', card)) highlight(document.getElementById(jump.dataset.to), $('mark', jump).textContent)
}
function highlight(paragraph, phrase) {
  for (const node of $('.read', paragraph).childNodes) {
    const at = node.nodeType === Node.TEXT_NODE ? node.data.indexOf(phrase) : -1
    if (at < 0) continue
    const range = document.createRange()
    range.setStart(node, at)
    range.setEnd(node, at + phrase.length)
    range.surroundContents(document.createElement('mark'))
    return
  }
}
// どの操作で開いても本文が入るように、開いたことを一か所で受ける
document.addEventListener('toggle', event => {
  if (event.target.matches('.laws') && event.target.open) fillLaws(event.target.closest('article'))
}, true)

// ---------- 検索と絞り込み ----------

const LAW_NAMES = { 借地借家法: '借', 民事執行法: '執', 不動産登記法: '登', 破産法: '破' }
// 送り仮名の違い（引き渡し・引渡し）で外れないように、検索語と本文の両方をそろえる
const OKURIGANA = /(引)き(?=渡)|(取)り(?=消)|(明)け(?=渡)|(差)し(?=押)|(売)り(?=主)|(買)い(?=主|戻)|(貸)し(?=主)|(借)り(?=主)|(受)け(?=取)|(立)ち(?=退)|(申)し(?=込)|(払)い(?=戻)/g
const normalize = text => text.normalize('NFKC').replace(/\s/g, '').toLowerCase()
  .replace(OKURIGANA, (...found) => found.slice(1).find(x => typeof x === 'string'))

for (const card of cards) {
  const parts = all('.no,.topic,.story,.aim,.claim>span,.facts span,.jump,.tip>span,.note>span,.refs div', card)
  card.laws = card.dataset.ref.split('・')
  const lawTitles = card.laws.map(name => $('h4', lawText(name)))
  card.words = normalize([card.closest('section').dataset.name, card.dataset.ref, ...[...parts, ...lawTitles].map(x => x.textContent)].join(' '))
  card.texts = all('.refs b', card).map(x => x.textContent)
}

// 検索語一つを、カードに当たるかどうかを返す関数に変える
function matcher(word) {
  const term = normalize(word)
    .replace(/^第?([一二三四五六七八])章$/, (_, n) => '第' + ('一二三四五六七八'.indexOf(n) + 1) + '章')
    .replace(/^(借地借家法|民事執行法|不動産登記法|破産法)第?(?=\d)/, (_, name) => LAW_NAMES[name])
    .replace(/^民法第?(?=\d)|^第(?=\d+条)/, '')
    .replace(/(\d条)第(?=\d+項)/, '$1')
  const id = term.match(/^#(\d+)$/)
  if (id) return card => card.id === 'n' + Number(id[1])
  if (/^民\d+$/.test(term)) return card => card.texts.includes(term)
  const law = term.match(/^([借執登破]?\d+)(条)?(?:の(\d+))?(条)?$/)
  if (law) {
    const key = law[1] + (law[3] ? 'の' + law[3] : '')
    const number = /^\d+$/.test(term) ? 'n' + Number(term) : null
    return card => card.laws.includes(key) || card.id === number
  }
  // 「21条1項」が「121条1項」に当たらないように、数字の途中からは一致させない
  if (/^\d/.test(term)) {
    const pattern = new RegExp('(^|\\D)' + term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    return card => pattern.test(card.words)
  }
  return card => card.words.includes(term)
}

function filter() {
  const tests = q.value.split(/\s+/).filter(Boolean).map(matcher)
  let count = 0
  for (const card of cards) {
    card.hidden = !tests.every(test => test(card)) || favOnly && !stars.has(card.id)
    if (!card.hidden) count++
  }
  all('main>section').forEach(section => section.hidden = !$('article:not([hidden])', section))

  searchBtn.classList.toggle('active', !findBox.hidden)
  searchBtn.setAttribute('aria-expanded', !findBox.hidden)
  searchBtn.textContent = findBox.hidden ? '検索' : '検索 ×'
  $('#count').textContent = tests.length ? count + '件' : ''
  favBtn.classList.toggle('active', favOnly)
  favBtn.setAttribute('aria-pressed', favOnly)
  favBtn.textContent = favOnly ? '★ ' + count + '件' : '☆ 復習'

  emptyBox.hidden = count > 0
  if (!count) showEmpty(tests.length > 0)
  showResume()

  labelNext()
}

// 最後のカードでは、次へ進む代わりに先頭へ戻る。順不同のときは、最後のカードがない
function labelNext() {
  all('.next.last').forEach(next => { next.classList.remove('last'); next.textContent = '次の事例へ →' })
  const last = visible().at(-1)
  if (!last || shuffled) return
  const next = $('.next', last)
  next.classList.add('last')
  next.textContent = '先頭へ ↑'
}

function showEmpty(searching) {
  const message = document.createElement('p')
  emptyBox.replaceChildren(message)
  if (!searching) {
    message.textContent = '☆を付けたカードが、ここに並びます。カードの右上の☆を押すか、カードを2秒押し続けると付きます。'
    return
  }
  const button = document.createElement('button')
  button.className = 'toYears'
  if (favOnly) {
    message.textContent = '☆を付けたカードの中には見つかりませんでした。'
    button.textContent = 'すべてのカードから探す'
    button.onclick = () => { favOnly = false; filter() }
  } else {
    message.textContent = '「' + q.value.trim() + '」に当たるカードはありません。条文番号（例　541条）か、短い言葉（例　解除）で試してください。'
    button.textContent = '検索をやめる'
    button.onclick = clearSearch
  }
  emptyBox.append(button)
}

function resetFilter() {
  favOnly = false
  q.value = ''
  findBox.hidden = true
  filter()
}
function clearSearch() {
  q.value = ''
  findBox.hidden = true
  filter()
  scrollTo(0, 0)
}
searchBtn.onclick = () => {
  if (!findBox.hidden) return clearSearch()
  findBox.hidden = false
  filter()
  scrollTo(0, 0)
  q.focus()
}
q.oninput = () => { filter(); scrollTo(0, 0) }
q.onkeydown = event => { if (event.key === 'Enter' && !event.isComposing) q.blur() }
favBtn.onclick = () => { favOnly = !favOnly; filter(); scrollTo(0, 0) }

// ---------- 全て開く・暗記 ----------

// 切り替えた後も、読んでいたカードが見える位置を保つ
function keepPlace(change) {
  const here = cards.find(card => !card.hidden && card.getBoundingClientRect().bottom > 115), y = scrollY
  change(here)
  if (y > 165 && here) here.scrollIntoView()
}
let opening = 0   // 小分けに開く作業の番号。別の操作が始まったら、前の作業をやめる
function setAllOpen(on, from) {
  allOpen = on
  opening++
  if (on && from) openGradually(from)
  else all('.qa').forEach(qa => qa.open = on)
  all('.laws').forEach(law => law.open = false)
  openAllBtn.textContent = on ? '全て閉じる' : '全て開く'
  openAllBtn.classList.toggle('active', on)
}
// 一度に全部を開くと、遅い端末では画面がしばらく固まる。見ているカードから先に開き、残りは少しずつ開く
function openGradually(from) {
  const job = opening, start = cards.indexOf(from)
  const rest = [...cards.slice(start), ...cards.slice(0, start).reverse()]
  let left = 0  // Safari は1px 未満を動かせない。残った端数を次の回へ回し、ずれがたまらないようにする
  const step = count => {
    if (job !== opening) return
    const top = from.getBoundingClientRect().top - left
    rest.splice(0, count).forEach(card => $('.qa', card).open = true)
    // 上のカードが開いても、読んでいる場所を動かさない
    const moved = from.getBoundingClientRect().top - top
    if (moved) scrollBy(0, moved)
    left = (from.getBoundingClientRect().top - top) % 1
    if (rest.length) setTimeout(step, 0, 20)
  }
  step(6)
}
function setBlind(on) {
  document.body.classList.toggle('blind', on)
  blindBtn.classList.toggle('active', on)
  blindBtn.setAttribute('aria-pressed', on)
  blindBtn.textContent = on ? '暗記中' : '暗記'
  $('#blindHint').hidden = !on
  setShuffled(false)
  cards.forEach(card => reveal(card, 0))
  setAllOpen(false)
  showResume()
}
openAllBtn.onclick = () => keepPlace(here => setAllOpen(!allOpen, here))
blindBtn.onclick = () => keepPlace(() => setBlind(!isBlind()))

// 暗記の順不同。表示中のカードを、一巡するまで重ならないように出す
const drawn = new Set()
function setShuffled(on) {
  shuffled = on
  drawn.clear()
  $('#shuffle').textContent = on ? '順番どおりに戻す' : '順不同で出す'
  $('#shuffle').setAttribute('aria-pressed', on)
  labelNext()
}
function drawCard(current) {
  if (current) drawn.add(current)
  const others = visible().filter(card => card !== current)
  let rest = others.filter(card => !drawn.has(card))
  if (!rest.length) { drawn.clear(); rest = others }
  const card = rest[Math.floor(Math.random() * rest.length)]
  drawn.add(card)
  return card
}
$('#shuffle').onclick = () => {
  setShuffled(!shuffled)
  const card = shuffled && drawCard()
  if (card) moveTo(card)
}

// 暗記で、要件を先頭から count 個だけ見せる
function reveal(card, count) {
  const items = all('.facts li', card)
  items.forEach((item, i) => item.classList.toggle('seen', i < count))
  card.classList.toggle('ready', count >= items.length)
  $('.one', card).textContent = count ? '次を確認　' + count + '/' + items.length : '一つずつ確認'
}

// ---------- カードの中の操作 ----------

function setRaw(law, raw) {
  law.classList.toggle('raw', raw)
  $('.switch', law).textContent = raw ? '算用数字で見る' : '漢数字の原文で見る'
}
function toFacts(card) {
  $('.laws', card).open = false
  $('.cap', card).scrollIntoView({ block: 'start' })
}
// 移動した先の段落の下に、要件へ戻るボタンを置く
function attachReturn(paragraph) {
  const card = paragraph.closest('article')
  $('.toFacts', card)?.remove()
  const back = document.createElement('button')
  back.className = 'toFacts'
  back.textContent = '↑ 要件に戻る'
  back.onclick = () => toFacts(card)
  paragraph.after(back)
}
function jumpToLaw(jump) {
  const card = jump.closest('article'), law = $('.laws', card)
  fillLaws(card)
  const paragraph = document.getElementById(jump.dataset.to)
  law.open = true
  setRaw(law, false)
  attachReturn(paragraph)
  const text = $('mark', jump).textContent
  const hit = all('.read mark', paragraph).find(mark => mark.textContent === text)
  ;(hit || paragraph).scrollIntoView({ block: 'center' })
  const flash = getComputedStyle(document.documentElement).getPropertyValue('--mark')
  if (!calm.matches) paragraph.animate([{ background: flash }, { background: 'transparent' }], 900)
}
function moveTo(card) {
  $('summary', card).focus({ preventScroll: true })
  card.scrollIntoView()
}
function closeCard(card, target) {
  $('.qa', card).open = false
  $('.laws', card).open = false
  if (target) moveTo(target); else scrollTo(0, 0)
}

// カードを開いて移動し、元の場所へ戻るボタンを付ける
function setReturn(card, label, back) {
  all('.back').forEach(button => button.remove())
  const button = document.createElement('button')
  button.className = 'back'
  button.textContent = '← ' + label
  button.onclick = back
  card.prepend(button)
}
function openCard(id, label, back) {
  const card = document.getElementById('n' + id)
  if (card.hidden) resetFilter()
  $('.qa', card).open = true
  setReturn(card, label, back)
  card.scrollIntoView()
  return card
}
let fromYears = null   // 年度別から開いたカード。続きから再開するときにも使う
function openFromYears(id) {
  yearsPanel.close()
  resetFilter()
  $('#returnYear').hidden = false
  fromYears = openCard(id, '年度別に戻る', () => openDialog(yearsPanel))
}
function openRef(ref) {
  const from = ref.closest('article'), panel = ref.closest('dialog')
  if (panel) {
    const top = panel.scrollTop, name = panel === yearsPanel ? '年度別' : panel === drillPanel ? '穴埋め' : '使い方'
    panel.close()
    openCard(ref.dataset.id, name + 'に戻る', () => { panel === drillPanel ? openDrill('minpo') : openDialog(panel); panel.scrollTop = top })
  } else {
    const query = q.value, fav = favOnly
    openCard(ref.dataset.id, '#' + $('.no', from).textContent.slice(0, 3) + 'に戻る', () => {
      all('.back').forEach(button => button.remove())
      // 移動のために絞り込みを外していたら、元に戻す
      if (query && !q.value || fav !== favOnly) {
        q.value = query; favOnly = fav; findBox.hidden = !query; filter()
      }
      $('.qa', from).open = true
      ref.scrollIntoView({ block: 'center' })
    })
  }
}

document.addEventListener('click', event => {
  const target = event.target.closest('button,summary')
  if (!target) return
  if (target.matches('.ref')) return openRef(target)
  if (target.matches('.go')) return openFromYears(target.dataset.id)
  const card = target.closest('article')
  if (!card) return
  if (target.matches('.star')) toggleStar(card)
  if (target.matches('.jump')) jumpToLaw(target)
  if (target.matches('.switch')) setRaw($('.laws', card), !$('.laws', card).classList.contains('raw'))
  if (target.matches('.close')) toFacts(card)
  if (target.matches('.contents')) openDialog(tocPanel)
  if (target.matches('.one')) reveal(card, all('.seen', card).length + 1)
  if (target.matches('.reveal')) reveal(card, Infinity)
  if (target.matches('.fold')) closeCard(card, card)
  if (target.matches('.next')) {
    const list = visible()
    closeCard(card, shuffled ? drawCard(card) : list[list.indexOf(card) + 1])
  }
  if (target.matches('.qa>summary')) {
    // この時点では、まだ開閉前の状態が入っている
    const qa = $('.qa', card)
    if (qa.open) { $('.laws', card).open = false; return }
    reveal(card, 0)
    requestAnimationFrame(() => { if (qa.open) appear(card) })
  }
})

// ---------- カードを開く動き ----------
// 画面が速く動くと酔いやすい。押した場所は動かさず、中身だけを淡く現す

function appear(card) {
  if (!calm.matches) {
    for (const part of all('.qa>:not(summary)', card)) part.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 280, easing: 'ease-out' })
  }
  // 画面の下の方で開き、書き出しが見えないときだけ、見える所まで送る
  const claim = $('.claim', card).getBoundingClientRect()
  if (claim.top > innerHeight - 90) glide(Math.min(claim.bottom - innerHeight + 24, Math.max(0, card.getBoundingClientRect().top - 10)))
}
let gliding = 0   // 画面を送る動きの番号。触れたら、前の動きをやめる
function glide(distance) {
  if (calm.matches) return scrollBy(0, distance)
  const job = ++gliding, from = scrollY, start = performance.now(), time = 350 + distance
  requestAnimationFrame(function step(now) {
    if (job !== gliding) return
    const t = Math.min(1, Math.max(0, now - start) / time)
    scrollTo(0, from + distance * t * t * (3 - 2 * t))
    if (t < 1) requestAnimationFrame(step)
  })
}
for (const name of ['pointerdown', 'wheel', 'keydown']) addEventListener(name, () => gliding++, { passive: true })

// ---------- 長押し ----------
// カードのどこかを2秒押し続けると、☆を付け外しする。開いたカードの途中でも、片手で押せる。
// 「根拠になる文言」では、押している間だけ条文を重ねて見せる

const notice = $('#notice'), peek = $('#peek'), sheet = $('div', peek)
let press = null, pressed = false   // 押している途中の記録と、長押しが済んで指を離すのを待っているか
let lastScroll = -Infinity, noticeTimer

function endPress() {
  if (!press) return
  clearTimeout(press.timer)
  press.card.classList.remove('holding')
  if (press.peeking) {
    peek.classList.remove('on')
    pressed = true
  }
  press = null
}
function openPeek() {
  const { jump, y } = press, [, key, i] = jump.dataset.to.split('-')
  const law = lawText(key.replace('_', 'の')).cloneNode(true), paragraph = all('p', law)[i]
  highlight(paragraph, $('mark', jump).textContent)
  sheet.replaceChildren(law)
  // 指の上に収まる条文は、指のすぐ上に出す。収まらない条文は画面いっぱいに出し、終わりまで指の上へ送れるように下を空ける
  peek.style.setProperty('--finger', innerHeight - y + 'px')
  peek.classList.remove('tall')
  peek.classList.toggle('tall', sheet.scrollHeight > sheet.clientHeight)
  peek.classList.add('on')
  // 根拠の段落が指に隠れるときは、初めから見える所まで送っておく
  const mark = $('mark', law), head = $('h4', law)
  sheet.scrollTop = 0
  if (mark.getBoundingClientRect().bottom > y - 50) {
    sheet.scrollTop = paragraph.getBoundingClientRect().top - head.getBoundingClientRect().bottom - 8
    sheet.scrollTop += Math.max(0, mark.getBoundingClientRect().bottom - y * .6)
  }
  const rest = sheet.scrollHeight - sheet.clientHeight - sheet.scrollTop
  Object.assign(press, { peeking: true, top: sheet.scrollTop, speed: Math.max(1.5, rest / Math.max(80, y - 90)) })   // 指が画面の上に着くまでに、終わりまで読める速さ
}
// 押したまま指を上下に滑らせた分だけ、条文を送る
function slidePeek(y) {
  if (!press.sliding) {
    if (Math.abs(y - press.y) < 8) return   // 押している指の揺れでは動かさない
    press.sliding = true
  } else {
    press.top = Math.max(0, Math.min(sheet.scrollHeight - sheet.clientHeight, press.top + (press.y - y) * press.speed))
    sheet.scrollTop = press.top
  }
  press.y = y
}
// 条文を見せている間は、後ろの画面を動かさない
all('.jumps').forEach(box => box.addEventListener('touchmove', event => {
  if (press?.peeking && event.cancelable) event.preventDefault()
}, { passive: false }))
function finishPress() {
  const { card } = press
  endPress()
  pressed = true
  toggleStar(card)
  if (!calm.matches) card.animate([{ backgroundColor: 'var(--tip)', borderColor: 'var(--star)' }, {}], 500)
  notice.textContent = stars.has(card.id) ? '★ ' + starDay(card) : '☆を外しました'
  notice.classList.add('on')
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => notice.classList.remove('on'), 1800)
}
document.addEventListener('pointerdown', event => {
  endPress()
  pressed = false
  const card = event.target.closest('article')
  // 流れている画面を止めるために触れたときと、二本目の指は数えない
  if (!card || !event.isPrimary || event.button || performance.now() - lastScroll < 150) return
  const jump = event.target.closest('.jump')
  press = {
    card, jump, x: event.clientX, y: event.clientY, touch: event.pointerType !== 'mouse',
    timer: jump ? setTimeout(openPeek, 350) : setTimeout(finishPress, 2000)
  }
  if (!jump) card.classList.add('holding')
})
document.addEventListener('pointermove', event => {
  if (press?.peeking) slidePeek(event.clientY)
  else if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) endPress()
})
for (const name of ['pointerup', 'pointercancel']) document.addEventListener(name, () => {
  endPress()
  setTimeout(() => pressed = false, 400)
})
// 長押しのあとに指を離しても、カードの開閉やボタンの操作はしない
document.addEventListener('click', event => {
  if (!pressed) return
  pressed = false
  event.preventDefault()
  event.stopPropagation()
}, true)
document.addEventListener('contextmenu', event => {
  if (press?.touch || pressed) event.preventDefault()
  else endPress()   // マウスでメニューを出したときは、長押しに数えない
})
addEventListener('scroll', () => lastScroll = performance.now(), { passive: true })

// ---------- 目次・年度別・使い方 ----------

function openDialog(panel) {
  all('dialog[open]').forEach(dialog => dialog.close())
  // 焦点は、いつも見えている「閉じる」に当たる（autofocus）。上の方に当たると、読んでいた場所からそこへ送られる
  if (panel === drillPanel) renderDrill()
  panel.showModal()
}
all('[data-open]').forEach(button => button.onclick = () => openDialog(document.getElementById(button.dataset.open)))
all('[data-close]').forEach(button => button.onclick = () => button.closest('dialog').close())
all('dialog').forEach(panel => panel.addEventListener('click', event => {
  // 画面の外側（暗い部分）を押したら閉じる
  const box = panel.getBoundingClientRect()
  if (event.target === panel && (event.clientY < box.top || event.clientX < box.left || event.clientX > box.right)) panel.close()
}))
$('#top').onclick = () => { tocPanel.close(); scrollTo(0, 0) }
all('#toc a').forEach(link => link.onclick = event => {
  event.preventDefault()
  tocPanel.close()
  resetFilter()
  document.getElementById(decodeURIComponent(link.hash).slice(1)).scrollIntoView()
})

// 目次の「＋」で、その課の事例の題を並べる
all('#toc .more').forEach(more => more.onclick = () => {
  const open = more.getAttribute('aria-expanded') === 'false', row = more.parentElement
  more.setAttribute('aria-expanded', open)
  if (!open) return row.nextElementSibling.remove()
  const list = document.createElement('ul')
  list.className = 'titles'
  for (const card of all('article', document.getElementById(more.dataset.section))) {
    const item = document.createElement('li'), button = document.createElement('button'), number = document.createElement('small')
    number.textContent = $('.no', card).textContent.slice(0, 3)
    button.append(number, $('.topic', card).textContent)
    button.onclick = () => { tocPanel.close(); resetFilter(); moveTo(card) }
    item.append(button)
    list.append(item)
  }
  row.after(list)
})

// 年度別のメモ
for (const memo of all('[data-year]')) {
  const key = 'mp-year-' + memo.dataset.year, status = memo.nextElementSibling
  memo.value = load(key) || ''
  memo.oninput = () => {
    status.textContent = save(key, memo.value) ? '保存しました' : '保存できません。メモを別の場所にコピーしてください'
  }
}

// ---------- 条文の穴埋め ----------
// カードの「根拠になる文言」を空欄にして条文を並べる。空欄を押すと文言を表示し、英語を読み上げる。
// どの空欄を開いたかは保存しない

const drillScope = $('#drillScope'), drillList = $('#drillList'), drillCount = $('#drillCount')
const english = JSON.parse($('#english').textContent)
const LAW_ORDER = ['', '借', '執', '登', '破']
let drawnScope = null   // 今並べているカードの番号。同じなら作り直さず、開いた空欄を残す

for (const memo of all('[data-year]')) {
  drillScope.add(new Option(memo.dataset.year + '年', memo.dataset.year), drillScope.querySelector('[value=fav]'))
}

function drillCards() {
  const scope = drillScope.value
  if (scope === 'all') return cards
  if (scope === 'fav') return cards.filter(card => stars.has(card.id))
  const from = scope === 'past' ? yearsPanel : $('[data-year="' + scope + '"]', yearsPanel).closest('.year')
  const ids = new Set(all('.go', from).map(button => 'n' + button.dataset.id))
  return cards.filter(card => ids.has(card.id))
}
function articleOrder(key) {
  const [, law, number, branch] = key.match(/^(\D*)(\d+)(?:_(\d+))?$/)
  return [LAW_ORDER.indexOf(law), Number(number), Number(branch || 0)]
}
// 文言を空欄に置き換える。重なる文言は、長い方を空欄にする
function blank(paragraph, phrases) {
  const node = Array.from($('.read', paragraph).childNodes).find(x => x.nodeType === Node.TEXT_NODE)
  const spans = []
  for (const phrase of [...phrases].sort((a, b) => b.length - a.length)) {
    const at = node.data.indexOf(phrase), end = at + phrase.length
    if (at >= 0 && spans.every(span => end <= span[0] || at >= span[1])) spans.push([at, end])
  }
  // 後ろから切ると、前の位置がずれない
  for (const [at, end] of spans.sort((a, b) => b[0] - a[0])) {
    node.splitText(end)
    const part = node.splitText(at), hole = document.createElement('span')
    hole.className = 'blank'
    hole.textContent = part.data
    hole.tabIndex = 0
    hole.setAttribute('role', 'button')
    hole.setAttribute('aria-label', '空欄')
    part.replaceWith(hole)
  }
}
function drillArticle([key, spot]) {
  const law = lawText(key.replace('_', 'の')).cloneNode(true)
  const paragraphs = all('p', law)
  all('.orig', law).forEach(x => x.remove())
  for (const [i, phrases] of spot.paragraphs) blank(paragraphs[i], phrases)
  const uses = document.createElement('div')
  uses.className = 'uses'
  for (const card of spot.cards) {
    const button = document.createElement('button')
    button.className = 'ref'
    button.dataset.id = card.id.slice(1)
    button.textContent = '#' + $('.no', card).textContent.slice(0, 3) + ' ' + $('.topic', card).textContent
    uses.append(button)
  }
  law.append(uses)
  return law
}
function renderMinpo() {
  const chosen = drillCards(), scope = chosen.map(card => card.id).join()
  if (scope === drawnScope) return countBlanks(drillList, '☆を付けたカードがありません。カードの右上の☆を押すか、カードを2秒押し続けると付きます。')
  drawnScope = scope
  // 条文ごと、段落ごとに、空欄にする文言を集める
  const spots = new Map()
  for (const card of chosen) {
    for (const jump of all('.jump', card)) {
      const [, key, i] = jump.dataset.to.match(/^r\d+-(.+)-(\d+)$/)
      let spot = spots.get(key)
      if (!spot) spots.set(key, spot = { paragraphs: new Map(), cards: new Set() })
      if (!spot.paragraphs.has(i)) spot.paragraphs.set(i, new Set())
      spot.paragraphs.get(i).add($('mark', jump).textContent)
      spot.cards.add(card)
    }
  }
  const sorted = [...spots].sort(([a], [b]) => {
    const x = articleOrder(a), y = articleOrder(b)
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
  })
  drillList.replaceChildren(...sorted.map(drillArticle))
  countBlanks(drillList, '☆を付けたカードがありません。カードの右上の☆を押すか、カードを2秒押し続けると付きます。')
}
function countBlanks(list, none, output = drillCount) {
  output.textContent = list.children.length
    ? '条文' + list.children.length + '件、空欄' + all('.blank', list).length + 'か所'
    : none
}
function renderDrill() {
  if (drillMode !== 'kaiji') renderMinpo()
  else {
    loadKaiji()
    if (seaSubject.hidden) paintChart()
    else renderKaiji()
  }
  paintVoyage()
}

// ---------- 条文の穴埋め：海事代理士 ----------
// 過去問で空欄になった語を、条文の同じ位置で空欄にする。データは大きいので、初めて開いたときに読む。
// 画面は「海図」（科目の一覧）と科目の二つ。☆は mp-kaiji-stars、最後に見た科目と読み上げの入切は mp-kaiji-view に保存する

const kaijiList = $('#kaijiList'), kaijiSubject = $('#kaijiSubject'), kaijiYear = $('#kaijiYear'), kaijiTimes = $('#kaijiTimes')
const seaHome = $('#seaHome'), seaSubject = $('#seaSubject'), seaStars = $('#seaStars'), seaSound = $('#seaSound')
const seaIndex = $('#seaIndex'), seaWords = $('#seaWords'), seaResume = $('#seaResume'), voyage = $('.voyage', drillPanel)
const KINDS = { f: '', x: '○×', o: '口述' }   // 問われ方。空欄は [始まり, 終わり, 穴埋めの年度, ○×の年度, 口述の年度]
const HEAVY = ['船舶法', '船舶安全法', '船員法', '船職法']   // 筆記の配点が20点の科目（ほかは10点）。口述もこの4科目
// 海図の並び。科目を5つの海域に分け、何の法律かを一言添える
const SEAS = [
  ['船そのもの', 'ship', {
    船舶法: '船の国籍と戸籍。日本船舶の要件、登記・登録、船舶国籍証書',
    船舶安全法: '船の安全。設備の基準と、定期・中間・臨時などの検査',
    トン数法: '船の大きさの測り方と、国際トン数証書',
    造船法: '造船の施設の新設などの手続と、造船業の基盤づくり',
    リサイクル法: '船の解体（再資源化）の安全。有害物質の一覧表と解体の許可'
  }],
  ['船で働く人', 'crew', {
    船員法: '船長の職務、雇入契約、労働時間や休日など、船員の働き方',
    船職法: '船に乗り組むための資格。海技士と小型船舶操縦士の免許',
    船員職安法: '船員の職業紹介、募集、派遣のルール'
  }],
  ['海の仕事', 'trade', {
    海上運送法: '旅客や貨物を海で運ぶ事業の許可や届出と、輸送の安全',
    内航法: '国内の港の間で貨物を運ぶ内航海運業の登録と届出',
    港湾運送法: '港で貨物の積み卸しなどをする事業の許可と秩序'
  }],
  ['海の交通と環境', 'watch', {
    港則法: '港の中の船の交通ルールと整とん',
    海交法: '混み合う海域（東京湾、伊勢湾、瀬戸内海）の特別な交通ルール',
    海洋汚染法: '油や廃棄物の排出を規制し、海の汚染と海上火災を防ぐ',
    領海等法: '日本の領海などを通る外国船舶の航行のルール',
    国際保安法: '国際航海をする船と港を、危害行為から守る'
  }],
  ['土台の法律', 'base', {
    憲法: '国の最高法規。人権と統治のしくみ',
    民法: '私人どうしの権利と義務の基本法',
    商法: '第三編の「海商」。船舶、海上の運送、衝突、救助など',
    設置法: '国土交通省と地方運輸局の組織と仕事の分担'
  }]
]
// 文語（カタカナ）の条文がある科目と、よく出る言い方
const OLD_WORDS = [
  ['〜ニ非ザレバ', '〜でなければ'],
  ['〜スベシ', '〜しなければならない'],
  ['〜スルコトヲ得', '〜することができる'],
  ['〜ヲ謂フ', '〜をいう'],
  ['〜ト看做ス', '〜とみなす'],
  ['但シ', 'ただし'],
  ['準用', 'ほかの場面の規定を、必要な読み替えをして当てはめること']
]
const OLD_LAWS = {
  船舶法: [['船籍港', '船の本籍にあたる港'], ['管海官庁', '船舶の事務を扱う役所（地方運輸局など）'], ['嘱託', 'ほかの役所などに頼むこと'], ['疎明', '一応確からしいと示すこと']],
  船舶安全法: [['堪航性', '航海に耐える能力'], ['管海官庁', '船舶の事務を扱う役所。施行規則では、日本にある船舶はその所在地を管轄する地方運輸局長（運輸監理部長を含む。場所により運輸支局長や海事事務所長など）、日本の外にある船舶は関東運輸局長、原子力船などは国土交通大臣']]
}
const NUMBERS = /^[0-9０-９一二三四五六七八九十百千万]+$|[0-9０-９一二三四五六七八九十百千万]+(?:年|箇年|か月|ヶ月|箇月|月|日|週間|時間|分の|分間|分|円|万円|人|名|歳|回|総?トン|噸|メートル|海里|パーセント|キロ)|過半数|半数/
const OFFICES = /大臣|官庁|局長|長官|知事|市町村長|裁判所|法務局|登記所|運輸局|運輸支局|海上保安|監督署|機構|協会|委員会|領事|税関|警察|港長/
const wordType = word => NUMBERS.test(word) ? 'n' : OFFICES.test(word) ? 'g' : ''

let drillMode = 'minpo', kaiji = null, drawnKaiji = null, seaKind = '', seaType = ''
const savedSeaStars = loadJSON('mp-kaiji-stars')
const seaFavs = new Set(Array.isArray(savedSeaStars) ? savedSeaStars : [])
const seaView = { subject: '', sound: true, ...loadJSON('mp-kaiji-view') }
const keepView = () => save('mp-kaiji-view', JSON.stringify(seaView))

function yearName(code) {   // 'H29' → '平成29'、'R01' → '令和1'
  return (code[0] === 'H' ? '平成' : '令和') + Number(code.slice(1))
}
const portNames = () => SEAS.flatMap(([, , ports]) => Object.keys(ports))
const subjectOf = name => kaiji.subjects.find(s => s.name === name)
// 科目の番号は、海図に並ぶ順の1〜20
const numbered = name => kaiji.subjects.indexOf(subjectOf(name)) + 1 + ' ' + name
function loadKaiji() {
  if (kaiji) return
  kaiji = JSON.parse($('#kaiji').textContent)
  kaiji.english = JSON.parse($('#kaijiEnglish').textContent)
  kaiji.plain = JSON.parse($('#kaijiPlain').textContent)
  // 科目は、海図に並ぶ順にそろえる
  const order = portNames()
  kaiji.subjects.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name))
  for (const subject of kaiji.subjects) kaijiSubject.add(new Option(numbered(subject.name), subject.name))
  const years = new Set(kaiji.subjects.flatMap(s => s.articles.flatMap(a => a.rows.flatMap(r => r[3].flatMap(b => askedYears(b, ''))))))
  // 新しい年度を上に置く
  for (const code of [...years].sort((a, b) => a[0] === b[0] ? b.localeCompare(a) : a[0] === 'R' ? -1 : 1)) {
    kaijiYear.add(new Option(yearName(code), code))
  }
  drawChart()
  paintSound()
}
function element(tag, name, text) {
  const made = document.createElement(tag)
  if (name) made.className = name
  if (text) made.textContent = text
  return made
}
function icon(name) {
  const make = tag => document.createElementNS('http://www.w3.org/2000/svg', tag)
  const svg = make('svg'), use = make('use')
  svg.setAttribute('class', 'ico')
  svg.setAttribute('aria-hidden', 'true')
  use.setAttribute('href', '#i-' + name)
  svg.append(use)
  return svg
}
function badges(name) {
  if (!HEAVY.includes(name)) return [element('span', 'pts', '10点')]
  return [element('span', 'pts heavy', '20点'), element('span', 'oral', '口述あり')]
}
// 空欄が問われた年度。問われ方を選んだときは、その問われ方の年度だけ
function askedYears([, , ...groups], kind) {
  const chosen = kind ? groups[Object.keys(KINDS).indexOf(kind)] : groups.flat()
  return [...new Set(chosen)].sort()
}
const shortYear = code => code[0] + Number(code.slice(1))
function chineseNumber(text) {   // '四十二' → 42
  let total = 0, digit = 0
  for (const c of text) {
    const unit = { 十: 10, 百: 100, 千: 1000 }[c]
    if (unit) { total += (digit || 1) * unit; digit = 0 }
    else digit = '一二三四五六七八九'.indexOf(c) + 1
  }
  return total + digit
}
const shortArticle = label => label.replace(/[一二三四五六七八九十百千]+/g, chineseNumber).replace(/第|条/g, '')
// 科目の法律そのものは科目の略称で、施行規則などはその後ろを足して書く
const lawName = (subject, article) => article.law.startsWith(subject.law) ? subject.name + article.law.slice(subject.law.length) : article.law
const starId = (subject, article) => [subject.name, article.law, article.article].join('/')

// ----- 海図 -----

function drawChart() {
  const chart = $('#seaChart'), rest = kaiji.subjects.map(s => s.name).filter(name => !portNames().includes(name))
  const waters = rest.length ? [...SEAS, ['そのほか', 'base', Object.fromEntries(rest.map(name => [name, '']))]] : SEAS
  let total = 0
  chart.replaceChildren(...waters.map(([title, tone, ports]) => {
    const water = element('section', 'waters ' + tone), head = element('h4'), grid = element('div', 'ports')
    head.append(icon(tone), title)
    for (const name of Object.keys(ports)) {
      const subject = subjectOf(name)
      if (!subject) continue
      const words = subject.articles.reduce((sum, a) => sum + a.rows.reduce((n, row) => n + row[3].length, 0), 0)
      const port = element('button', 'port'), meta = element('span', 'badges'), count = element('span', 'portCount', '空欄' + words)
      total += words
      port.dataset.subject = name
      meta.append(...badges(name))
      count.append(element('b', 'portStar'))
      const title = element('span', 'portName'), [number] = numbered(name).split(' ')
      title.append(element('b', 'portNo', number), ' ' + name)
      port.append(title, meta, count)
      grid.append(port)
    }
    water.append(head, grid)
    return water
  }))
  $('#seaTotal').textContent = total.toLocaleString('ja-JP')
}
function paintChart() {
  for (const port of all('.port', seaHome)) {
    const count = [...seaFavs].filter(id => id.startsWith(port.dataset.subject + '/')).length
    $('.portStar', port).textContent = count ? '★' + count : ''
  }
  seaResume.hidden = !subjectOf(seaView.subject)
  seaResume.textContent = 'つづきから　' + numbered(seaView.subject) + '　›'
}
function showHome() {
  window.speechSynthesis?.cancel()
  seaHome.hidden = false
  seaSubject.hidden = true
  paintChart()
  paintVoyage()
  drillPanel.scrollTop = 0
}

// ----- 科目 -----

function pressChips() {
  all('[data-kind]', seaSubject).forEach(chip => chip.setAttribute('aria-pressed', chip.dataset.kind === seaKind))
  all('[data-type]', seaSubject).forEach(chip => chip.setAttribute('aria-pressed', chip.dataset.type === seaType))
}
function openSubject(name) {
  window.speechSynthesis?.cancel()
  kaijiSubject.value = name
  seaView.subject = name
  keepView()
  seaHome.hidden = true
  seaSubject.hidden = false
  seaIndex.open = seaWords.open = false
  const oral = HEAVY.includes(name)   // 口述のない科目では「口述」を選べない
  $('[data-kind=o]', seaSubject).disabled = !oral
  if (!oral && seaKind === 'o') seaKind = ''
  pressChips()
  $('#seaBadges').replaceChildren(...badges(name))
  $('#seaAbout').textContent = SEAS.find(([, , ports]) => name in ports)?.[2][name] || ''
  seaWords.hidden = !OLD_LAWS[name]
  $('dl', seaWords).replaceChildren(...[...OLD_LAWS[name] || [], ...OLD_WORDS].flatMap(([word, meaning]) => [element('dt', '', word), element('dd', '', meaning)]))
  const names = [...kaijiSubject.options].map(option => option.value)
  const next = names[(names.indexOf(name) + 1) % names.length]
  $('#seaNext').textContent = '次の科目：' + numbered(next) + '　›'
  $('#seaNext').dataset.subject = next
  if (seaStars.getAttribute('aria-pressed') === 'true') drawnKaiji = null
  renderKaiji()
  drillPanel.scrollTop = 0
}
function kaijiBlank(text, blank) {
  const hole = element('span', blank[2].length ? 'blank' : 'blank other', text)   // 穴埋めで出ていない語は下線を点線にする
  hole.tabIndex = 0
  hole.setAttribute('role', 'button')
  hole.setAttribute('aria-label', '空欄')
  hole.dataset.en = kaiji.english[text] || ''
  hole.dataset.years = askedYears(blank, seaKind).map(shortYear).join('・')
  hole.dataset.asked = Object.values(KINDS).map((name, i) => blank[i + 2].length ? name + blank[i + 2].map(shortYear).join('・') : '')
    .filter(Boolean).join('／')
  return hole
}
function kaijiArticle(subject, article, wanted) {
  const box = element('div', 'law kaiji'), head = element('div', 'artHead'), star = element('button', 'seaStar')
  box.dataset.id = starId(subject, article)
  star.setAttribute('aria-label', 'この条に☆を付ける')
  const title = element('div', 'artTitle')
  // 絞り込みにかかわらず、その科目の何番目の条かを示す
  title.append(element('span', 'artNo', 'No.' + (subject.articles.indexOf(article) + 1) + ' / ' + subject.articles.length),
    element('h4', '', lawName(subject, article) + ' ' + article.label + article.caption))
  head.append(title, star)
  box.append(head)
  paintSeaStar(box)
  const modern = []
  for (const [label, depth, text, blanks] of article.rows) {
    // 表の行は、原文の改行と区切りをそのまま見せる
    const names = [depth ? 'item depth' + depth : '', /[\t\n]/.test(text) ? 'wide' : ''].filter(Boolean).join(' ')
    const line = element('p', names), read = element('span', 'read')
    read.append(element('b', '', label))
    let done = 0
    for (const blank of blanks.filter(b => wanted(b, text.slice(b[0], b[1])))) {
      const [from, to] = blank
      read.append(text.slice(done, from), kaijiBlank(text.slice(from, to), blank))
      done = to
    }
    read.append(text.slice(done))
    line.append(read)
    box.append(line)
    if (kaiji.plain[text]) {
      const item = element('li', depth ? 'depth' + depth : '')
      item.append(element('b', '', label), kaiji.plain[text])
      modern.push(item)
    }
  }
  const tools = element('div', 'artTools')
  tools.append(element('span', 'artCount'), element('button', 'openHere'))
  box.append(tools)
  if (modern.length) {
    const plain = element('details', 'plain'), list = element('ul')
    list.append(...modern)
    plain.append(element('summary', '', '現代語で読む（答えも見えます）'), list)
    box.append(plain)
  }
  paintArticle(box)
  return box
}
function drawIndex(subject, chosen) {
  const list = $('div', seaIndex)
  list.replaceChildren()
  let current = ''
  chosen.forEach((article, i) => {
    const law = lawName(subject, article)
    if (law !== current) list.append(element('b', '', current = law))
    const jump = element('button', seaFavs.has(starId(subject, article)) ? 'marked' : '', shortArticle(article.label))
    jump.dataset.i = i
    list.append(jump)
  })
}
function renderKaiji() {
  const favOnly = seaStars.getAttribute('aria-pressed') === 'true'
  const key = [kaijiSubject.value, seaKind, seaType, kaijiYear.value, kaijiTimes.value, favOnly].join()
  if (key !== drawnKaiji) {
    drawnKaiji = key
    const subject = subjectOf(kaijiSubject.value)
    const wanted = (blank, word) => {
      const years = askedYears(blank, seaKind)
      return years.length >= Number(kaijiTimes.value) && (!kaijiYear.value || years.includes(kaijiYear.value)) && (!seaType || wordType(word) === seaType)
    }
    const chosen = subject.articles.filter(article => (!favOnly || seaFavs.has(starId(subject, article)))
      && article.rows.some(row => row[3].some(b => wanted(b, row[2].slice(b[0], b[1])))))
    kaijiList.replaceChildren(...chosen.map(article => kaijiArticle(subject, article, wanted)))
    drawIndex(subject, chosen)
  }
  seaIndex.hidden = !kaijiList.children.length
  countBlanks(kaijiList, seaStars.getAttribute('aria-pressed') === 'true'
    ? 'この条件の☆の条はありません。条の右上の☆を押すと、印が付きます。'
    : 'この条件で問われた語はありません。問われ方、語の種類、年度、回数のどれかを変えてください。', $('#seaCount'))
  paintVoyage()
}
function paintSeaStar(box) {
  const on = seaFavs.has(box.dataset.id), star = $('.seaStar', box)
  star.textContent = on ? '★' : '☆'
  star.setAttribute('aria-pressed', on)
}
function paintArticle(box) {
  const holes = all('.blank', box), open = holes.filter(hole => hole.classList.contains('open')).length
  $('.artCount', box).textContent = '空欄 ' + open + ' / ' + holes.length
  $('.openHere', box).textContent = open === holes.length ? 'この条を隠す' : 'この条を全部開く'
  box.classList.toggle('done', open === holes.length)
}
// 開いた割合を、下の帯の船の位置で示す
function paintVoyage() {
  const holes = all('.blank', kaijiList), open = holes.filter(hole => hole.classList.contains('open')).length
  voyage.hidden = drillMode !== 'kaiji' || seaSubject.hidden || !holes.length
  voyage.style.setProperty('--sailed', holes.length ? open / holes.length : 0)
  $('#seaDone').textContent = !holes.length ? ''
    : open === holes.length ? '入港です。この条件の' + holes.length + 'か所を、すべて開きました。'
    : 'この条件の' + holes.length + 'か所のうち、' + open + 'か所を開きました。'
}
function paintSound() {
  seaSound.setAttribute('aria-pressed', seaView.sound !== false)
}

seaHome.addEventListener('click', event => {
  const port = event.target.closest('.port')
  if (port) openSubject(port.dataset.subject)
})
seaResume.onclick = () => openSubject(seaView.subject)
$('#seaBack').onclick = $('#seaTop').onclick = showHome
$('#seaNext').onclick = event => openSubject(event.currentTarget.dataset.subject)
kaijiSubject.onchange = () => openSubject(kaijiSubject.value)
for (const select of [kaijiYear, kaijiTimes]) select.onchange = () => { renderKaiji(); drillPanel.scrollTop = 0 }
all('[data-kind], [data-type]', seaSubject).forEach(chip => chip.onclick = () => {
  if ('kind' in chip.dataset) seaKind = chip.dataset.kind
  else seaType = chip.dataset.type
  pressChips()
  renderKaiji()
})
seaStars.onclick = () => {
  seaStars.setAttribute('aria-pressed', seaStars.getAttribute('aria-pressed') !== 'true')
  renderKaiji()
}
seaSound.onclick = () => {
  seaView.sound = seaView.sound === false
  keepView()
  paintSound()
  if (!seaView.sound) window.speechSynthesis?.cancel()
}
seaIndex.addEventListener('click', event => {
  const jump = event.target.closest('button')
  if (!jump) return
  seaIndex.open = false
  kaijiList.children[jump.dataset.i].scrollIntoView({ block: 'start' })
})
kaijiList.addEventListener('click', event => {
  const star = event.target.closest('.seaStar'), whole = event.target.closest('.openHere')
  if (!star && !whole) return
  const box = event.target.closest('.kaiji')
  if (star) {
    seaFavs.has(box.dataset.id) ? seaFavs.delete(box.dataset.id) : seaFavs.add(box.dataset.id)
    save('mp-kaiji-stars', JSON.stringify([...seaFavs]))
    paintSeaStar(box)
    $('div', seaIndex).querySelectorAll('button')[[...kaijiList.children].indexOf(box)].classList.toggle('marked', seaFavs.has(box.dataset.id))
  } else if (all('.blank', box).every(hole => hole.classList.contains('open'))) coverAll(box)
  else all('.blank', box).forEach(uncover)
  paintArticle(box)
  paintVoyage()
})

function setDrillMode(mode) {
  drillMode = mode
  window.speechSynthesis?.cancel()
  drillPanel.classList.toggle('sea', mode === 'kaiji')
  all('[data-mode]', drillPanel).forEach(button => button.setAttribute('aria-pressed', button.dataset.mode === mode))
  all('[data-for]', drillPanel).forEach(part => { part.hidden = part.dataset.for !== mode })
}
// 試験を行き来しても、それぞれの見ていた場所に戻す。fromCards は、海事代理士をカードの画面から開いたとき。「民法」でカードへ戻る
const drillTops = { minpo: 0, kaiji: 0 }
let fromCards = false
function openDrill(mode) {
  fromCards = mode === 'kaiji'
  setDrillMode(mode)
  openDialog(drillPanel)
  drillPanel.scrollTop = drillTops[mode]
}
drillPanel.addEventListener('scroll', () => { if (drillPanel.open) drillTops[drillMode] = drillPanel.scrollTop }, { passive: true })
all('[data-drill]').forEach(button => button.onclick = () => openDrill(button.dataset.drill))
all('[data-mode]', drillPanel).forEach(button => button.onclick = () => {
  const mode = button.dataset.mode
  if (mode === drillMode) return
  drillTops[drillMode] = drillPanel.scrollTop
  if (mode === 'minpo' && fromCards) return drillPanel.close()
  setDrillMode(mode)
  renderDrill()
  drillPanel.scrollTop = drillTops[mode]
})

function speak(text) {
  const synth = window.speechSynthesis
  if (!synth) return
  synth.cancel()
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = 'en-GB'
  utterance.rate = 0.9
  synth.speak(utterance)
}
function uncover(hole) {
  hole.classList.add('open')
  hole.removeAttribute('aria-label')
}
function openBlank(hole) {
  const text = hole.dataset.en ?? english[hole.textContent]
  const sea = hole.closest('.kaiji')
  uncover(hole)
  if (!hole.dataset.noted) {
    hole.dataset.noted = 'yes'
    if (hole.dataset.asked) hole.after(element('span', 'asked', hole.dataset.asked))
    if (text) {
      const gloss = document.createElement('span')
      gloss.className = 'gloss'
      gloss.lang = 'en-GB'
      gloss.textContent = text
      hole.after(gloss)
    }
  }
  if (text && (!sea || seaView.sound !== false)) speak(text)
  if (sea) {
    paintArticle(sea)
    paintVoyage()
  }
}
function coverAll(root) {
  window.speechSynthesis?.cancel()
  all('.gloss, .asked', root).forEach(note => note.remove())
  all('.blank.open', root).forEach(hole => {
    hole.classList.remove('open')
    delete hole.dataset.noted
    hole.setAttribute('aria-label', '空欄')
  })
}
for (const list of [drillList, kaijiList]) {
  list.addEventListener('click', event => {
    const hole = event.target.closest('.blank')
    if (hole) openBlank(hole)
  })
  list.addEventListener('keydown', event => {
    if (!event.target.matches('.blank') || event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    openBlank(event.target)
  })
}
drillScope.onchange = () => { renderDrill(); drillPanel.scrollTop = 0 }
$('#drillHide').onclick = () => coverAll(drillList)
$('#seaHide').onclick = () => {
  coverAll(kaijiList)
  all('.kaiji', kaijiList).forEach(paintArticle)
  paintVoyage()
}
drillPanel.addEventListener('close', () => window.speechSynthesis?.cancel())

// 上へ戻り始めたときだけ、目次のボタンを下に出す
const float = $('#float')
let lastY = scrollY, floatTimer
addEventListener('scroll', () => {
  const up = scrollY < lastY - 4, down = scrollY > lastY + 4
  if (up || down) lastY = scrollY
  if (down || scrollY < innerHeight) float.classList.remove('on')
  else if (up) {
    float.classList.add('on')
    clearTimeout(floatTimer)
    floatTimer = setTimeout(() => float.classList.remove('on'), 3000)
  }
}, { passive: true })

// ---------- 記録の控え ----------

const backupStatus = $('#backupStatus')
$('#export').onclick = () => {
  const years = {}
  all('[data-year]').forEach(memo => { if (memo.value) years[memo.dataset.year] = memo.value })
  const day = today()
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([JSON.stringify({ app: 'yobishiken', saved: day, stars: [...stars], starDates: Object.fromEntries(starDates), years, kaijiStars: [...seaFavs] }, null, 1)], { type: 'application/json' }))
  link.download = 'minpo-kiroku-' + day + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
  backupStatus.textContent = '☆' + stars.size + '件と、メモ' + Object.keys(years).length + '年分を書き出しました。'
    + (seaFavs.size ? '海事代理士の☆' + seaFavs.size + '件も入っています。' : '')
}
$('#import').onclick = () => $('#importFile').click()
$('#importFile').onchange = async event => {
  const file = event.target.files[0]
  event.target.value = ''
  if (!file) return
  let data = null
  try { data = JSON.parse(await file.text()) } catch {}
  if (data?.app !== 'yobishiken' || !Array.isArray(data.stars)) {
    backupStatus.textContent = '読み込めませんでした。「控えを保存」で作ったファイルを選んでください。'
    return
  }
  readStars()
  const added = data.stars.filter(id => document.getElementById(id)?.matches('article') && !stars.has(id))
  added.forEach(id => stars.add(id))
  // 日付は、今の記録にないものだけを足す。前の版の控えには入っていない
  const dated = datesIn(data.starDates).filter(([id]) => stars.has(id) && !starDates.has(id))
  dated.forEach(([id, day]) => starDates.set(id, day))
  let ok = saveStars(), memos = 0
  for (const memo of all('[data-year]')) {
    const text = data.years?.[memo.dataset.year]
    if (typeof text !== 'string' || !text || memo.value.includes(text)) continue
    memo.value = memo.value ? memo.value + '\n\n' + text : text
    ok = save('mp-year-' + memo.dataset.year, memo.value) && ok
    memos++
  }
  // 海事代理士の☆は、前の版の控えには入っていない
  const sailed = (Array.isArray(data.kaijiStars) ? data.kaijiStars : []).filter(id => typeof id === 'string' && !seaFavs.has(id))
  sailed.forEach(id => seaFavs.add(id))
  if (sailed.length) {
    ok = save('mp-kaiji-stars', JSON.stringify([...seaFavs])) && ok
    drawnKaiji = null   // 次に開いたときに並べ直し、加わった☆を「☆の条」と索引に出す
  }
  all('.kaiji', kaijiList).forEach(paintSeaStar)
  if (kaiji) paintChart()
  cards.forEach(paintStar)
  filter()
  const news = (added.length || memos ? '☆' + added.length + '件と、メモ' + memos + '年分を加えました。'
    : dated.length ? '☆の日付' + dated.length + '件を加えました。' : '')
    + (sailed.length ? '海事代理士の☆' + sailed.length + '件を加えました。' : '')
  backupStatus.textContent = !ok ? '読み込みましたが、このブラウザには保存できませんでした。'
    : news || '今の記録にすべて含まれていたので、変更はありません。'
}

// ---------- 続きから ----------
// 位置は、カード又は条文の段落からの相対値で保存する。幅や文字の大きさが変わっても、同じ場所へ戻るため

const POSITION_KEY = 'mp-position-v2'
let prior = loadJSON(POSITION_KEY), active = false, saveTimer

function savePlace() {
  if (!active || embedded) return   // PDFの上で開いたカードでは、「続きから」の位置を変えない
  const line = innerHeight * .46, rect = el => el.getBoundingClientRect()
  const list = visible(), card = list.find(x => rect(x).bottom > line) || list.at(-1)
  if (!card) return
  const law = $('.laws', card), qa = $('.qa', card)
  if (scrollY < 5 && !qa.open && !yearsPanel.open && !q.value && !favOnly) return
  const paragraph = law.open ? all('p', law).find(x => rect(x).bottom > line && rect(x).top < innerHeight) : null
  const yearDetails = all('details', yearsPanel)
  const state = {
    id: card.id, offset: Math.round(-rect(paragraph || card).top), para: paragraph?.id,
    opened: qa.open, law: law.open, raw: law.classList.contains('raw'), seen: all('.seen', card).length,
    blind: isBlind(), query: q.value, fav: favOnly, allOpen,
    yearCard: fromYears?.id, dialog: yearsPanel.open, ys: yearsPanel.scrollTop,
    years: yearsPanel.open || fromYears ? yearDetails.flatMap((d, i) => d.open ? [i] : []) : []
  }
  if (save(POSITION_KEY, JSON.stringify(state)) && (scrollY > innerHeight || yearsPanel.open)) {
    prior = state
    showResume()
  }
}
function showResume() {
  const card = prior?.id && document.getElementById(prior.id)
  const list = $('main'), before = list.offsetTop
  resume.hidden = !card || embedded || isBlind() || favOnly || !findBox.hidden
  if (!card) return
  const place = prior.dialog ? '年度別演習'
    : $('.no', card).textContent.slice(0, 3) + '　' + (prior.blind ? '暗記' : $('.topic', card).textContent)
  resume.textContent = '続きから　' + place + '　→'
  // 読んでいる途中で上に行が増えても、本文の位置を動かさない
  if (scrollY > 200 && list.offsetTop !== before) scrollBy(0, list.offsetTop - before)
}
function restore() {
  const state = prior, card = document.getElementById(state.id)
  if (!card) return
  clearTimeout(saveTimer)
  q.value = state.query || ''
  findBox.hidden = !q.value
  favOnly = !!state.fav
  filter()
  if (card.hidden) resetFilter()
  if (isBlind() !== !!state.blind) setBlind(!!state.blind)
  if (allOpen !== !!state.allOpen) setAllOpen(!!state.allOpen)
  const law = $('.laws', card)
  $('.qa', card).open = state.opened
  if (state.law) fillLaws(card)
  law.open = state.law
  setRaw(law, !!state.raw)
  reveal(card, state.seen || 0)
  const yearCard = state.yearCard && document.getElementById(state.yearCard)
  if (yearCard) {
    setReturn(yearCard, '年度別に戻る', () => openDialog(yearsPanel))
    fromYears = yearCard
    $('#returnYear').hidden = false
  }
  const paragraph = state.para && document.getElementById(state.para)
  const anchor = paragraph || card
  if (paragraph) attachReturn(paragraph)
  const shift = Math.max(-innerHeight * .6, Math.min(state.offset, anchor.offsetHeight - 24))
  scrollTo(0, scrollY + anchor.getBoundingClientRect().top + shift)
  all('details', yearsPanel).forEach((d, i) => d.open = !!state.years?.includes(i))
  if (state.dialog) { openDialog(yearsPanel); yearsPanel.scrollTop = state.ys }
  active = true
}
function schedule() {
  active = true
  clearTimeout(saveTimer)
  saveTimer = setTimeout(savePlace, 200)
}
if ('scrollRestoration' in history) history.scrollRestoration = 'manual'
resume.onclick = restore
for (const name of ['scroll', 'click', 'input']) addEventListener(name, schedule, { passive: true })
yearsPanel.addEventListener('scroll', schedule, { passive: true })
addEventListener('pagehide', savePlace)
document.addEventListener('visibilitychange', () => { if (document.hidden) savePlace() })

// ---------- PDFを読む画面とのつなぎ ----------

// 「?q=94条」を付けて開くと、その語で検索した状態から始まる
const asked = new URLSearchParams(location.search).get('q')
if (asked) { q.value = asked; findBox.hidden = false }
// 一つのファイルとして手元で開いたときは、PDFを読む画面がない
$('#toReader').hidden = embedded || location.protocol === 'file:'

filter()

// 「?drill=kaiji」「?drill=minpo」を付けて開くと、その試験の穴埋めから始まる
const askedDrill = new URLSearchParams(location.search).get('drill')
if (askedDrill === 'kaiji' || askedDrill === 'minpo') {
  openDrill(askedDrill)
}
