// 要件カードとのつなぎ。帯を出したときに、いま見えている頁の条文を並べ、押すとその条文のカードをPDFの上に開く。

import cardLaws from './card-laws.js'

const $ = id => document.getElementById(id)
const known = new Set(cardLaws)

// カードのある法律。値は、検索に使う頭文字（民法にはない）
const OURS = {
  民事執行法: '執', 民執法: '執', 民執: '執', 借地借家法: '借', 借地借家: '借',
  不動産登記法: '登', 不登法: '登', 不登: '登', 破産法: '破', 民法: '', 民: '',
}
const NAMES = { 執: '民事執行法', 借: '借地借家法', 登: '不動産登記法', 破: '破産法', '': '' }
const OTHERS = /(法|規則|令|条約|憲|刑|訴|会|商|手|家事|同|旧)$/
const ARTICLE = /(\p{Script=Han}*?)第?(\d{1,4})条(?:の(\d{1,2}))?(?!件|約|例|文)/gu
// 「94条2項、96条」のように、前の条文に続けて書いた番号は、同じ法律のものとして読む
const JOINED = /^(第?\d+[項号]|ただし書|本文|柱書|[前後]段|[、,・()〜~]|及び|並びに|又は|から)+$/

// 番号の直前の語から、どの法律かを決める。分からなければ null、番号だけなら undefined
function lawOf(before) {
  if (/(旧|改正前の?)(民法|民)$/.test(before)) return null
  const ours = Object.keys(OURS).find(name => before.endsWith(name))
  if (ours !== undefined) return OURS[ours]
  return OTHERS.test(before) ? null : undefined
}

// 文字の中から、カードのある条文を出てくる順に拾う。plain は、法律の名前がない番号の読み方
export function findArticles(text, plain) {
  const found = new Set()
  let end = -1, law = null
  for (const match of text.matchAll(ARTICLE)) {
    const joined = end >= 0 && !match[1] && match.index - end < 30 && JOINED.test(text.slice(end, match.index))
    const named = lawOf(match[1])
    law = joined ? law : named === undefined ? plain : named
    end = match.index + match[0].length
    const key = law + match[2] + (match[3] ? '_' + match[3] : '')
    if (law !== null && known.has(key)) found.add(key)
  }
  return [...found]
}

// 民法の本では、番号だけの「94条」を民法と読む。ほかの本では、「民法94条」と書いたものだけを拾う
const LAW_NAMES = /民事訴訟法|刑事訴訟法|行政事件訴訟法|行政手続法|国家賠償法|会社法|手形法|憲法|刑法|商法|民法/g
export function isCivil(name, text) {
  if (/民法/.test(name)) return true
  const counts = {}
  for (const [law] of text.matchAll(LAW_NAMES)) counts[law] = (counts[law] || 0) + 1
  return counts.民法 > 0 && Object.entries(counts).every(([law, n]) => law === '民法' || n < counts.民法)
}

const labelOf = key => {
  const [, head, number, branch] = key.match(/^(\D?)(\d+)(?:_(\d+))?$/)
  return NAMES[head] + number + '条' + (branch ? 'の' + branch : '')
}

export function linkCards(reader) {
  const row = $('extra')
  let civil = null, book = -1

  async function plainLaw() {
    if (book !== reader.turn) {
      book = reader.turn
      civil = Promise.all(reader.sample(16).map(reader.textOf)).then(texts => isCivil(reader.name.normalize('NFKC'), texts.join('')))
    }
    return await civil ? '' : null
  }

  reader.onBar(async () => {
    const turn = reader.turn, seen = reader.visible()
    const [plain, ...texts] = await Promise.all([plainLaw(), ...seen.map(reader.textOf)])
    if (turn !== reader.turn || seen.join() !== reader.visible().join()) return
    const keys = findArticles(texts.join('\n'), plain)
    row.hidden = !keys.length
    row.replaceChildren('この頁の条文', ...keys.map(key => {
      const button = document.createElement('button')
      button.textContent = labelOf(key)
      button.onclick = () => openCards(labelOf(key))
      return button
    }))
    row.scrollLeft = 0
  })

  // 別の画面へ移ると、開いているPDFを選び直すことになる。PDFの上に重ねて開く
  function openCards(query) {
    const dialog = document.createElement('dialog'), frame = document.createElement('iframe'), back = document.createElement('button')
    dialog.id = 'cards'
    dialog.setAttribute('aria-label', query + 'のカード')
    frame.title = '要件カード'
    frame.src = '../?q=' + encodeURIComponent(query)
    back.textContent = 'PDFに戻る'
    back.onclick = () => dialog.close()
    dialog.onclose = () => { dialog.remove(); reader.release() }
    dialog.append(frame, back)
    document.body.append(dialog)
    reader.hold()
    dialog.showModal()
  }
}
