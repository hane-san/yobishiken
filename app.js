// 画面の動き。build.py が index.html の末尾に埋め込む。
// localStorage のキー（mp-stars、mp-year-年名、mp-position-v2）と値の形は変えない。変えると利用者の記録が失われる。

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

const savedStars = loadJSON('mp-stars')
const stars = new Set(Array.isArray(savedStars) ? savedStars : [])
let starWarned = false

function paintStar(card) {
  const on = stars.has(card.id), star = $('.star', card)
  star.textContent = on ? '★' : '☆'
  star.setAttribute('aria-pressed', on)
}
function saveStars() {
  const ok = save('mp-stars', JSON.stringify([...stars]))
  if (!ok && !starWarned) {
    starWarned = true
    alert('このブラウザの設定では☆を保存できません。ページを閉じると☆は消えます。')
  }
  return ok
}
function toggleStar(card) {
  stars.has(card.id) ? stars.delete(card.id) : stars.add(card.id)
  paintStar(card)
  saveStars()
  if (favOnly) filter()
}
cards.forEach(paintStar)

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
    message.textContent = '☆を付けたカードが、ここに並びます。カードの右上の☆を押してください。'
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
    openCard(ref.dataset.id, name + 'に戻る', () => { openDialog(panel); panel.scrollTop = top })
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
    requestAnimationFrame(() => {
      if (qa.open && $('.claim', card).getBoundingClientRect().bottom > innerHeight - 32) {
        card.scrollIntoView({ behavior: calm.matches ? 'instant' : 'smooth' })
      }
    })
  }
})

// ---------- 目次・年度別・使い方 ----------

function openDialog(panel) {
  all('dialog[open]').forEach(dialog => dialog.close())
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
  if (scope === drawnScope) return countBlanks(drillList, '☆を付けたカードがありません。カードの右上の☆を押してください。')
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
  countBlanks(drillList, '☆を付けたカードがありません。カードの右上の☆を押してください。')
}
function countBlanks(list, none) {
  drillCount.textContent = list.children.length
    ? '条文' + list.children.length + '件、空欄' + all('.blank', list).length + 'か所'
    : none
}
function renderDrill() {
  if (drillMode === 'kaiji') renderKaiji()
  else renderMinpo()
}

// ---------- 条文の穴埋め：海事代理士 ----------
// 過去問で空欄になった語を、条文の同じ位置で空欄にする。データは大きいので、初めて開いたときに読む

const kaijiList = $('#kaijiList'), kaijiSubject = $('#kaijiSubject'), kaijiKind = $('#kaijiKind'), kaijiYear = $('#kaijiYear'), kaijiTimes = $('#kaijiTimes')
const KINDS = { f: '', x: '○×', o: '口述' }   // 問われ方。空欄は [始まり, 終わり, 穴埋めの年度, ○×の年度, 口述の年度]
const HEAVY = ['船舶法', '船舶安全法', '船員法', '船職法']   // 筆記の配点が20点の科目（ほかは10点）
let drillMode = 'minpo', kaiji = null, drawnKaiji = null

function yearName(code) {   // 'H29' → '平成29'、'R01' → '令和1'
  return (code[0] === 'H' ? '平成' : '令和') + Number(code.slice(1))
}
function loadKaiji() {
  if (kaiji) return
  kaiji = JSON.parse($('#kaiji').textContent)
  kaiji.english = JSON.parse($('#kaijiEnglish').textContent)
  for (const subject of kaiji.subjects) {
    kaijiSubject.add(new Option(subject.name + (HEAVY.includes(subject.name) ? '（20点）' : ''), subject.name))
  }
  const years = new Set(kaiji.subjects.flatMap(s => s.articles.flatMap(a => a.rows.flatMap(r => r[3].flatMap(b => askedYears(b, ''))))))
  // 新しい年度を上に置く
  for (const code of [...years].sort((a, b) => a[0] === b[0] ? b.localeCompare(a) : a[0] === 'R' ? -1 : 1)) {
    kaijiYear.add(new Option(yearName(code), code))
  }
}
function element(tag, name, text) {
  const made = document.createElement(tag)
  if (name) made.className = name
  if (text) made.textContent = text
  return made
}
// 空欄が問われた年度。問われ方を選んだときは、その問われ方の年度だけ
function askedYears([, , ...groups], kind) {
  const chosen = kind ? groups[Object.keys(KINDS).indexOf(kind)] : groups.flat()
  return [...new Set(chosen)].sort()
}
const shortYear = code => code[0] + Number(code.slice(1))
function kaijiBlank(text, blank) {
  const hole = element('span', blank[2].length ? 'blank' : 'blank other', text)   // 穴埋めで出ていない語は下線を点線にする
  hole.tabIndex = 0
  hole.setAttribute('role', 'button')
  hole.setAttribute('aria-label', '空欄')
  hole.dataset.en = kaiji.english[text] || ''
  hole.dataset.years = askedYears(blank, kaijiKind.value).map(shortYear).join('・')
  hole.dataset.asked = Object.values(KINDS).map((name, i) => blank[i + 2].length ? name + blank[i + 2].map(shortYear).join('・') : '')
    .filter(Boolean).join('／')
  return hole
}
function kaijiArticle(subject, article, wanted) {
  const box = element('div', 'law kaiji')
  // 科目の法律そのものは科目の略称で、施行規則などはその後ろを足して書く
  const law = article.law.startsWith(subject.law) ? subject.name + article.law.slice(subject.law.length) : article.law
  box.append(element('h4', '', law + ' ' + article.label + article.caption))
  for (const [label, depth, text, blanks] of article.rows) {
    // 表の行は、原文の改行と区切りをそのまま見せる
    const names = [depth ? 'item depth' + depth : '', /[\t\n]/.test(text) ? 'wide' : ''].filter(Boolean).join(' ')
    const line = element('p', names), read = element('span', 'read')
    read.append(element('b', '', label))
    let done = 0
    for (const blank of blanks.filter(wanted)) {
      const [from, to] = blank
      read.append(text.slice(done, from), kaijiBlank(text.slice(from, to), blank))
      done = to
    }
    read.append(text.slice(done))
    line.append(read)
    box.append(line)
  }
  return box
}
function renderKaiji() {
  loadKaiji()
  const key = [kaijiSubject.value, kaijiKind.value, kaijiYear.value, kaijiTimes.value].join()
  if (key !== drawnKaiji) {
    drawnKaiji = key
    const subject = kaiji.subjects.find(s => s.name === kaijiSubject.value)
    const wanted = blank => {
      const years = askedYears(blank, kaijiKind.value)
      return years.length >= Number(kaijiTimes.value) && (!kaijiYear.value || years.includes(kaijiYear.value))
    }
    const chosen = subject.articles.filter(a => a.rows.some(row => row[3].some(wanted)))
    kaijiList.replaceChildren(...chosen.map(article => kaijiArticle(subject, article, wanted)))
  }
  countBlanks(kaijiList, 'この条件で問われた語はありません。問われ方、年度、回数のどれかを変えてください。')
}
function setDrillMode(mode) {
  drillMode = mode
  window.speechSynthesis?.cancel()
  all('[data-mode]', drillPanel).forEach(button => button.setAttribute('aria-pressed', button.dataset.mode === mode))
  all('[data-for]', drillPanel).forEach(part => { part.hidden = part.dataset.for !== mode })
}
all('[data-mode]', drillPanel).forEach(button => button.onclick = () => {
  setDrillMode(button.dataset.mode)
  renderDrill()
  drillPanel.scrollTop = 0
})
for (const select of [kaijiSubject, kaijiKind, kaijiYear, kaijiTimes]) {
  select.onchange = () => { renderDrill(); drillPanel.scrollTop = 0 }
}

function speak(text) {
  const synth = window.speechSynthesis
  if (!synth) return
  synth.cancel()
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = 'en-GB'
  utterance.rate = 0.9
  synth.speak(utterance)
}
function openBlank(hole) {
  const text = hole.dataset.en ?? english[hole.textContent]
  if (!hole.classList.contains('open')) {
    hole.classList.add('open')
    hole.removeAttribute('aria-label')
    if (hole.dataset.asked) hole.after(element('span', 'asked', hole.dataset.asked))
    if (text) {
      const gloss = document.createElement('span')
      gloss.className = 'gloss'
      gloss.lang = 'en-GB'
      gloss.textContent = text
      hole.after(gloss)
    }
  }
  if (text) speak(text)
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
$('#drillHide').onclick = () => {
  window.speechSynthesis?.cancel()
  all('.gloss, .asked', drillPanel).forEach(note => note.remove())
  all('.blank.open', drillPanel).forEach(hole => {
    hole.classList.remove('open')
    hole.setAttribute('aria-label', '空欄')
  })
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
  const now = new Date(), day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([JSON.stringify({ app: 'yobishiken', saved: day, stars: [...stars], years }, null, 1)], { type: 'application/json' }))
  link.download = 'minpo-kiroku-' + day + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
  backupStatus.textContent = '☆' + stars.size + '件と、メモ' + Object.keys(years).length + '年分を書き出しました。'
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
  const added = data.stars.filter(id => document.getElementById(id)?.matches('article') && !stars.has(id))
  added.forEach(id => stars.add(id))
  let ok = saveStars(), memos = 0
  for (const memo of all('[data-year]')) {
    const text = data.years?.[memo.dataset.year]
    if (typeof text !== 'string' || !text || memo.value.includes(text)) continue
    memo.value = memo.value ? memo.value + '\n\n' + text : text
    ok = save('mp-year-' + memo.dataset.year, memo.value) && ok
    memos++
  }
  cards.forEach(paintStar)
  filter()
  backupStatus.textContent = !ok ? '読み込みましたが、このブラウザには保存できませんでした。'
    : added.length || memos ? '☆' + added.length + '件と、メモ' + memos + '年分を加えました。'
    : '今の記録にすべて含まれていたので、変更はありません。'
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
  setDrillMode(askedDrill)
  openDialog(drillPanel)
}
