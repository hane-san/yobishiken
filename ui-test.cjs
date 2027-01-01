// index.html を本物のブラウザで動かし、学習に使う操作を一通り確かめる。
//   node ui-test.cjs              Chromium で実行
//   node ui-test.cjs webkit       Safari と同じ系統の WebKit で実行
//   node ui-test.cjs chromium PDF 名前に「PDF」を含む項目だけを実行
//   node ui-test.cjs shots <dir>  各画面の画像を <dir> に保存（見た目を目で確かめるとき）
// Playwright が必要。Claude Code のクラウド環境には入っている。
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const playwright = require('playwright')

const html = fs.readFileSync(path.join(__dirname, 'index.html'))
const cardCount = JSON.parse(fs.readFileSync(path.join(__dirname, 'cards.json'), 'utf8')).length
const tests = []
const test = (name, run) => tests.push([name, run])

const shown = page => page.locator('article:not([hidden])').count()
const inView = (page, selector) => page.locator(selector).first().evaluate(el => {
  const box = el.getBoundingClientRect()
  return box.bottom > 0 && box.top < innerHeight
})
const search = async (page, text) => {
  if (await page.locator('#find').isHidden()) await page.click('#search')
  await page.fill('#q', text)
}
const settle = page => page.waitForTimeout(350)
// 下から出る画面を開くボタン
const opener = id => id === 'drill' ? '[data-drill=minpo]' : `[data-open=${id}]`

test('初めは全てのカードが閉じている', async page => {
  assert.equal(await shown(page), cardCount)
  assert.equal(await page.locator('.qa[open]').count(), 0)
  assert.equal(await page.locator('#resume').isHidden(), true)
})

test('横にはみ出さない', async page => {
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  assert.equal(await overflow(), 0)
  await page.click('#openAll')
  await page.waitForFunction(() => !document.querySelector('.qa:not([open])'))
  await page.evaluate(() => document.querySelectorAll('.laws').forEach(law => law.open = true))
  await page.waitForFunction(() => Array.from(document.querySelectorAll('.texts')).every(box => box.firstChild))
  assert.equal(await overflow(), 0)
  const broken = await page.evaluate(() => Array.from(document.querySelectorAll('article .hold')).filter(x => x.getClientRects().length !== 1).length)
  assert.equal(broken, 0, 'カードへのリンクの前後のかっこや句点が、次の行に落ちている')
  for (const id of ['toc', 'years', 'guide']) {
    await page.evaluate(id => {
      const panel = document.getElementById(id)
      panel.querySelectorAll('details').forEach(d => d.open = true)
      panel.showModal()
    }, id)
    assert.equal(await page.locator('#' + id).evaluate(el => el.scrollWidth - el.clientWidth), 0, id)
    await page.evaluate(id => document.getElementById(id).close(), id)
  }
})

test('「続きから」の行が増えても、読んでいる場所が動かない', async page => {
  const top = () => page.evaluate(() => Math.round(document.getElementById('n25').getBoundingClientRect().top))
  await page.evaluate(() => document.getElementById('n25').scrollIntoView())
  const before = await top()
  await page.waitForSelector('#resume', { state: 'visible' })
  await settle(page)
  assert.ok(Math.abs(await top() - before) <= 1, `${before} から ${await top()} へ動いた`)
})

test('全て開く：読んでいる場所が動かず、途中で閉じても開き続けない', async page => {
  const top = () => page.evaluate(() => Math.round(document.getElementById('n25').getBoundingClientRect().top))
  const press = () => page.evaluate(() => document.getElementById('openAll').click())
  await page.evaluate(() => document.getElementById('n25').scrollIntoView())
  await press()
  assert.equal(await page.locator('#n25 .qa').getAttribute('open'), '')
  const before = await top()
  await page.waitForFunction(() => !document.querySelector('.qa:not([open])'))
  assert.ok(Math.abs(await top() - before) <= 2, `${before} から ${await top()} へ動いた`)
  await press()
  await page.evaluate(() => { document.getElementById('openAll').click(); document.getElementById('openAll').click() })
  await page.waitForTimeout(300)
  assert.equal(await page.locator('.qa[open]').count(), 0)
})

test('検索：条文番号、カード番号、テキスト番号、複数の語', async page => {
  const ids = async text => {
    await search(page, text)
    return page.locator('article:not([hidden])').evaluateAll(list => list.map(x => x.id))
  }
  const has = async (text, id) => assert.ok((await ids(text)).includes(id), `${text} に ${id} がない`)
  await has('94条', 'n10')
  await has('民法９４条', 'n10')
  await has('121条の2', 'n201')
  await has('借10', 'n26')
  await has('借地借家法10条', 'n26')
  await has('民2', 'n1')
  await has('債権総論', 'n37')
  assert.deepEqual(await ids('#25'), ['n25'])
  assert.deepEqual(await ids('025'), ['n25'])
  await has('25', 'n25')
  assert.ok(!(await ids('94条')).includes('n94'))
  await has('120条1項', 'n1')
  assert.ok(!(await ids('20条1項')).includes('n1'), '20条1項で120条1項が当たっている')
  const plain = await ids('詐欺'), both = await ids('詐欺　第三者')
  assert.ok(both.length > 0 && both.length < plain.length)
  assert.ok(both.every(id => plain.includes(id)))
  assert.deepEqual(await ids('引き渡し'), await ids('引渡し'))
  assert.ok((await ids('541条 解除')).length > 0)
  assert.ok((await ids('論証')).length > 20)
})

test('検索：見つからないときは案内を出し、元に戻せる', async page => {
  await search(page, 'たまご')
  assert.equal(await shown(page), 0)
  assert.match(await page.locator('#empty').innerText(), /たまご/)
  await page.click('#empty button')
  assert.equal(await shown(page), cardCount)
  assert.equal(await page.locator('#find').isHidden(), true)
})

test('カード：開く、根拠の条文へ移動、要件に戻る、次へ進む', async page => {
  await page.click('#n1 .qa>summary')
  await settle(page)
  assert.equal(await inView(page, '#n1 .claim'), true)
  await page.click('#n1 .jump >> nth=1')
  await settle(page)
  assert.equal(await page.locator('#n1 .laws').getAttribute('open'), '')
  assert.equal(await inView(page, '#n1 .law mark'), true)
  await page.click('#n1 .toFacts')
  await settle(page)
  assert.equal(await inView(page, '#n1 .facts'), true)
  assert.equal(await page.locator('#n1 .laws').getAttribute('open'), null)
  await page.click('#n1 .next')
  await settle(page)
  assert.equal(await page.locator('#n1 .qa').getAttribute('open'), null)
  assert.equal(await inView(page, '#n201'), true)
})

// カードを top の高さに置いてから開き、1コマごとの、カードの上端と書き出しの位置を返す
const openAt = (page, id, top) => page.evaluate(async ([id, top]) => {
  const card = document.getElementById(id), frames = [], start = performance.now()
  scrollBy(0, card.getBoundingClientRect().top - top)
  await new Promise(resolve => setTimeout(resolve, 300))
  card.querySelector('.qa>summary').click()
  while (performance.now() - start < 1800) {
    await new Promise(requestAnimationFrame)
    frames.push([card.getBoundingClientRect().top, card.querySelector('.claim').getBoundingClientRect().bottom])
  }
  return frames
}, [id, top])

test('開く動き：画面を動かさず、書き出しが見えないときだけ静かに送る', async page => {
  for (const [id, top] of [['n10', 40], ['n25', 300]]) {
    const frames = await openAt(page, id, top)
    assert.ok(frames.every(([y]) => Math.abs(y - frames[0][0]) <= 1), `${id} が ${frames[0][0]} から ${frames.at(-1)[0]} へ動いた`)
  }
  const frames = await openAt(page, 'n30', 660), [top, bottom] = frames.at(-1)
  assert.ok(top >= 0 && bottom <= 740, `上端 ${top}、書き出しの下端 ${bottom}`)
  assert.ok(frames.every(([y], i) => !i || y <= frames[i - 1][0] + 1), '行き過ぎて戻っている')
})

test('開く動き：開いても、読んでいる文の位置が変わらない', async page => {
  for (const blind of [false, true]) {
    if (blind) await page.click('#blind')
    const moved = await page.evaluate(() => {
      const places = card => ['.no', '.scene', '.aim', '.cue'].map(part => card.querySelector(part).getBoundingClientRect().top - card.getBoundingClientRect().top)
      const before = cards.map(places)
      cards.forEach(card => card.querySelector('.qa').open = true)
      return cards.filter((card, i) => places(card).some((y, k) => Math.abs(y - before[i][k]) > .5)).map(card => card.id)
    })
    assert.deepEqual(moved, [], blind ? '暗記中' : 'ふだん')
  }
})

test('左手：よく使う操作が、画面の左下にある', async page => {
  const low = async selector => {
    const box = await page.locator(selector).boundingBox(), { width, height } = page.viewportSize()
    assert.ok(box.x < width / 3 && box.y > height / 2, `${selector} ${JSON.stringify(box)}`)
    assert.ok(box.height >= 44, selector)
  }
  for (const id of ['toc', 'years', 'guide', 'drill']) {
    await page.locator(opener(id)).first().click()
    await low(`#${id} [data-close]`)
    await page.locator('#' + id).evaluate(el => el.scrollTop = el.scrollHeight)
    await low(`#${id} [data-close]`)
    await page.click(`#${id} [data-close]`)
  }
  // 条が一つも並ばないときも、帯は下に付いたまま
  await page.evaluate(() => { setDrillMode('kaiji'); openDialog(drillPanel); openSubject('造船法') })
  await page.click('#seaStars')
  const bar = await page.locator('#drill .bar').boundingBox()
  assert.ok(Math.abs(bar.y + bar.height - page.viewportSize().height) <= 1, `帯の下端 ${bar.y + bar.height}`)
  await page.click('#drill [data-close]')
  await page.evaluate(() => scrollTo(0, 3000))
  await settle(page)
  await page.evaluate(() => scrollTo(0, 2900))
  await page.waitForSelector('#float.on')
  await low('#float')
  assert.ok(await page.evaluate(() => {
    const left = part => document.querySelector('#n1 .actions ' + part).getBoundingClientRect().left
    document.querySelector('#n1 .qa').open = true
    return left('.next') < left('.contents') && left('.contents') < left('.fold')
  }))
})

test('条文：根拠の語句のすべてに、移動先の条文で印が付く', async page => {
  const missing = await page.evaluate(() => {
    for (const card of cards) fillLaws(card)
    return Array.from(document.querySelectorAll('.jump')).filter(jump => {
      const paragraph = document.getElementById(jump.dataset.to), phrase = jump.querySelector('mark').textContent
      return !paragraph || !Array.from(paragraph.querySelectorAll('.read mark')).some(mark => mark.textContent === phrase)
    }).map(jump => jump.dataset.to)
  })
  assert.deepEqual(missing, [])
})

test('条文：漢数字の原文と算用数字を切り替える', async page => {
  await page.click('#n1 .qa>summary')
  await page.click('#n1 .laws>summary')
  assert.equal(await page.locator('#n1 .orig').first().isHidden(), true)
  await page.click('#n1 .switch')
  assert.equal(await page.locator('#n1 .orig').first().isVisible(), true)
  assert.equal(await page.locator('#n1 .read').first().isHidden(), true)
  await page.click('#n1 .switch')
  assert.equal(await page.locator('#n1 .orig').first().isHidden(), true)
})

test('カードの参照：移動して、元の場所に戻れる', async page => {
  const from = await page.locator('article:has(.ref)').first().getAttribute('id')
  await search(page, '#' + from.slice(1))
  await page.click(`#${from} .qa>summary`)
  const to = 'n' + await page.locator(`#${from} .ref`).first().getAttribute('data-id')
  await page.locator(`#${from} .ref`).first().click()
  await settle(page)
  assert.equal(await inView(page, `#${to} .topic`), true)
  assert.equal(await page.locator(`#${to} .qa`).getAttribute('open'), '')
  await page.click(`#${to} .back`)
  await settle(page)
  assert.equal(await inView(page, `#${from} .ref`), true)
  assert.equal(await shown(page), 1, '検索の状態が戻る')
  assert.equal(await page.locator('.back').count(), 0)
})

test('暗記：見出しと要件を隠し、一つずつ見せる', async page => {
  await page.click('#blind')
  assert.equal(await page.locator('#blind').innerText(), '暗記中')
  assert.equal(await page.locator('#blind').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('#n1 .topic').isHidden(), true)
  await page.click('#n1 .qa>summary')
  const facts = page.locator('#n1 .facts span')
  const total = await facts.count()
  assert.equal(await facts.first().isHidden(), true)
  assert.equal(await page.locator('#n1 .tip').isHidden(), true)
  await page.click('#n1 .one')
  assert.equal(await facts.nth(0).isVisible(), true)
  assert.equal(await facts.nth(1).isHidden(), true)
  for (let i = 1; i < total; i++) await page.click('#n1 .one')
  assert.equal(await page.locator('#n1 .tip').isVisible(), true)
  await page.click('#n201 .qa>summary')
  await page.click('#n201 .reveal')
  assert.equal(await page.locator('#n201 .facts span').last().isVisible(), true)
  await page.click('#blind')
  assert.equal(await page.locator('#n1 .topic').isVisible(), true)
})

test('暗記の順不同：☆を付けた3枚を、一巡するまで重ならずに出す', async page => {
  for (const id of ['n1', 'n2', 'n5']) await page.click(`#${id} .star`)
  await page.click('#fav')
  await page.click('#blind')
  await page.click('#shuffle')
  const current = () => page.evaluate(() => document.activeElement.closest('article').id)
  const seen = [await current()]
  for (let i = 0; i < 2; i++) {
    await page.click(`#${seen.at(-1)} .qa>summary`)
    await page.click(`#${seen.at(-1)} .next`)
    seen.push(await current())
  }
  assert.deepEqual([...seen].sort(), ['n1', 'n2', 'n5'])
  assert.equal(await page.locator('.next.last').count(), 0)
  await page.click('#blind')
  assert.equal(await page.locator('.next.last').count(), 1)
})

test('目次：課の事例の題を開き、カードへ移動する', async page => {
  await page.click('nav [data-open=toc]')
  await page.click('#toc .more >> nth=0')
  const titles = page.locator('#toc .titles button')
  assert.equal(await titles.count(), await page.locator('main>section').first().locator('article').count())
  await titles.nth(3).click()
  await settle(page)
  const id = await page.locator('article').nth(3).getAttribute('id')
  assert.equal(await inView(page, '#' + id), true)
  assert.equal(await page.locator(`#${id} .qa`).getAttribute('open'), null)
})

test('昼と夜の配色で、文字と背景の明暗の差が4.5以上ある', async page => {
  await page.click('#n2 .star')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.evaluate(() => {
    const card = document.getElementById('n1')
    card.querySelector('.qa').open = true
    jumpToLaw(card.querySelector('.jump'))
    document.getElementById('blindHint').hidden = false
  })
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    for (const id of ['', 'toc', 'years', 'guide', 'drill', 'drill:sea', 'drill:subject']) {
      const weak = await page.evaluate(id => {
        const [name, mode] = id.split(':')
        const panel = name && document.getElementById(name)
        if (name === 'drill') {
          setDrillMode(mode ? 'kaiji' : 'minpo')
          renderDrill()
          if (mode === 'sea') showHome()
          if (mode === 'subject') openSubject('船舶法')
          panel.querySelector('[data-for]:not([hidden]) .blank')?.click()
        }
        if (panel) { panel.querySelectorAll('details').forEach(d => d.open = true); panel.showModal() }
        const rgb = color => color.match(/[\d.]+/g).map(Number)
        const light = color => rgb(color).slice(0, 3).map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
          .reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0)
        const ground = el => { for (; el; el = el.parentElement) { const c = getComputedStyle(el).backgroundColor; if (rgb(c)[3] !== 0) return c } return 'rgb(255,255,255)' }
        const found = new Set()
        for (const el of (panel || document.body).querySelectorAll(panel ? '*' : 'header *,nav *,.banner,.banner *,h2,h2 *,#n1 *,#n2 *')) {
          // まだ開いていない空欄は、わざと文字を透明にしている
          if (el.matches('.blank:not(.open)')) continue
          if (!el.checkVisibility() || !Array.from(el.childNodes).some(n => n.nodeType === 3 && n.data.trim())) continue
          const [a, b] = [light(getComputedStyle(el).color), light(ground(el))].sort((x, y) => y - x)
          const ratio = (a + .05) / (b + .05)
          if (ratio < 4.5) found.add(`${el.tagName}.${el.className} ${ratio.toFixed(2)}`)
        }
        if (panel) panel.close()
        return [...found]
      }, id)
      assert.deepEqual(weak, [], `${colorScheme} ${id}`)
    }
  }
})

test('☆：付ける、絞り込む、開き直しても残る', async page => {
  await page.click('#fav')
  assert.match(await page.locator('#empty').innerText(), /☆/)
  await page.click('#fav')
  await page.click('#n1 .star')
  await page.click('#n2 .star')
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('mp-stars'))), ['n1', 'n2'])
  await page.reload()
  assert.equal(await page.locator('#n1 .star').innerText(), '★')
  await page.click('#fav')
  assert.equal(await shown(page), 2)
  await search(page, 'たまご')
  await page.click('#empty button')
  assert.equal(await page.locator('#fav').getAttribute('aria-pressed'), 'false')
})

// 時計を2026年12月31日で止める。長押しの2秒は、runFor で進めた分だけ過ぎる
const newYearsEve = async page => {
  await page.clock.install({ time: new Date('2026-12-31T20:00:00') })
  await page.reload()
  await page.clock.pauseAt(new Date('2026-12-31T21:00:00'))
}
const pressOn = async (page, selector, time) => {
  await page.locator(selector).scrollIntoViewIfNeeded()
  // 止まるのを待つ。初めてのスクロールでは、「続きから」の行が増えて、もう一度だけ動く
  for (let i = 0; i < 2; i++) { await settle(page); await page.clock.runFor(300) }
  const box = await page.locator(selector).boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.clock.runFor(time)
}
const starOf = (page, id) => page.locator(`#${id} .star`).evaluate(star => star.textContent + star.dataset.day)
const kept = (page, key) => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key)

test('☆の長押し：2秒で付き、日付が残る。もう一度で外れる', async page => {
  await newYearsEve(page)
  await pressOn(page, '#n1 .scene', 1900)
  assert.equal(await starOf(page, 'n1'), '☆')
  await page.clock.runFor(200)
  assert.equal(await starOf(page, 'n1'), '★12/31')
  await page.locator('#notice').waitFor()
  assert.equal(await page.locator('#notice').textContent(), '★ 12/31')
  assert.equal(await page.locator('#n1 .star').evaluate(star => getComputedStyle(star, ':before').height), '44px', '日付が折り返している')
  await page.mouse.up()
  assert.equal(await page.locator('#n1 .qa').getAttribute('open'), null, '指を離したときにカードが開いた')
  assert.deepEqual(await kept(page, 'mp-stars'), ['n1'])
  assert.deepEqual(await kept(page, 'mp-star-dates'), { n1: '2026-12-31' })
  await page.click('#n1 .qa>summary')
  assert.equal(await page.locator('#n1 .qa').getAttribute('open'), '', '長押しの次に押しても開かない')

  // 開いたカードの中のボタンの上でも、ボタンは働かず、☆だけが変わる
  await pressOn(page, '#n1 .laws>summary', 2100)
  await page.mouse.up()
  assert.equal(await starOf(page, 'n1'), '☆')
  assert.equal(await page.locator('#n1 .laws').getAttribute('open'), null)
  assert.deepEqual(await kept(page, 'mp-star-dates'), {})
})

test('☆の長押し：途中で離したとき、動かしたときは付かない', async page => {
  await newYearsEve(page)
  await pressOn(page, '#n1 .scene', 1500)
  await page.mouse.up()
  await page.clock.runFor(1000)
  assert.equal(await page.locator('#n1 .qa').getAttribute('open'), '', 'ふつうに押したときと同じに開く')
  await pressOn(page, '#n201 .scene', 1000)
  await page.mouse.move(60, 400)
  await page.clock.runFor(1500)
  await page.mouse.up()
  assert.equal(await page.locator('.star[aria-pressed=true]').count(), 0)
  assert.equal(await page.locator('.holding').count(), 0)
})

test('条文ののぞき見：押している間だけ重なり、指を滑らせると送れて、離すと元の画面に戻る', async page => {
  await newYearsEve(page)
  const look = () => page.evaluate(() => {
    const box = sheet.getBoundingClientRect(), mark = sheet.querySelector('mark')?.getBoundingClientRect()
    return { on: peek.classList.contains('on'), tall: peek.classList.contains('tall'), top: box.top, bottom: box.bottom, text: sheet.textContent, mark: mark && [mark.top, mark.bottom], at: sheet.scrollTop, end: sheet.scrollHeight - sheet.clientHeight, y: scrollY }
  })
  // 短い条文は、指のすぐ上に収まる
  await page.evaluate(() => { document.querySelector('#n10 .qa').open = true; document.querySelector('#n10 .jumps').scrollIntoView({ block: 'center' }) })
  await pressOn(page, '#n10 .jump >> nth=1', 300)
  assert.equal((await look()).on, false, '軽く押しただけで出ている')
  const before = (await look()).y
  await page.clock.runFor(100)
  const finger = await page.locator('#n10 .jump >> nth=1').evaluate(el => el.getBoundingClientRect().top)
  let now = await look()
  assert.ok(now.on && now.top >= 0 && now.bottom <= finger, JSON.stringify(now))
  assert.match(now.text, /94条/)
  assert.ok(now.mark[0] >= now.top && now.mark[1] <= now.bottom, '根拠の語句が見えていない')
  await page.clock.runFor(2500)
  await page.mouse.up()
  now = await look()
  assert.deepEqual([now.on, now.y], [false, before])
  assert.equal(await page.locator('#n10 .laws').getAttribute('open'), null, '離したときに条文へ移った')
  assert.equal(await starOf(page, 'n10'), '☆', 'のぞき見で☆が付いた')
  await page.click('#n10 .jump >> nth=1')
  assert.equal(await page.locator('#n10 .laws').getAttribute('open'), '', '短く押しても条文へ移らない')

  // 指の上に場所がないときは、短い条文も画面いっぱいに出る
  await page.evaluate(() => { const jump = document.querySelector('#n10 .jump'); jump.closest('article').querySelector('.laws').open = false; scrollBy(0, jump.getBoundingClientRect().top - 90) })
  await pressOn(page, '#n10 .jump >> nth=0', 400)
  now = await look()
  assert.ok(now.tall && now.bottom >= 730, JSON.stringify(now))
  await page.mouse.up()

  // 長い条文は画面いっぱいに出て、指を上へ滑らせると終わりまで読める。下へ戻すと戻る
  const long = await page.evaluate(() => {
    const jump = all('.jump').find(jump => jump.dataset.to.includes('-465_6-')), card = jump.closest('article')
    card.querySelector('.qa').open = true
    jump.scrollIntoView({ block: 'center' })
    jump.id = 'longLaw'
    return card.id
  })
  await pressOn(page, '#longLaw', 400)
  now = await look()
  assert.ok(now.on && now.tall && now.top <= 10 && now.bottom >= 730 && now.end > 300, JSON.stringify(now))
  assert.ok(now.mark[1] < 740 / 2, '根拠の語句が指に隠れている')
  const { y } = now, box = await page.locator('#longLaw').boundingBox(), x = box.x + box.width / 2, from = box.y + box.height / 2
  await page.mouse.move(x, from - 5)
  assert.equal((await look()).at, now.at, '指の揺れで動いている')
  await page.mouse.move(x, 60, { steps: 20 })
  now = await look()
  assert.ok(now.end - now.at < 2, `終わりまで送れない ${now.at} / ${now.end}`)
  await page.mouse.move(x, from, { steps: 20 })
  assert.ok((await look()).at < now.at - 200)
  await page.mouse.up()
  now = await look()
  assert.deepEqual([now.on, now.y], [false, y])
  assert.equal(await page.locator(`#${long} .laws`).getAttribute('open'), null)
})

test('☆の日付：以前の☆は日付なしで残り、付け直すと今日の日付になる', async page => {
  await page.evaluate(() => localStorage.setItem('mp-stars', '["n1","n2"]'))
  await newYearsEve(page)
  assert.equal(await starOf(page, 'n1'), '★')
  await page.click('#n201 .star')
  await page.click('#n1 .star')
  await page.click('#n1 .star')
  await page.reload()
  assert.deepEqual([await starOf(page, 'n1'), await starOf(page, 'n2'), await starOf(page, 'n201')], ['★12/31', '★', '★12/31'])
  // 壊れた日付があっても、☆は読める
  await page.evaluate(() => localStorage.setItem('mp-star-dates', '{"n1":5,"n2":"<b>","n201":"2027-01-05"}'))
  await page.reload()
  assert.deepEqual([await starOf(page, 'n1'), await starOf(page, 'n2'), await starOf(page, 'n201')], ['★', '★', '★1/5'])
})

test('☆の日付：控えに入り、以前の控えも読める', async (page, context) => {
  await newYearsEve(page)
  await page.click('#n1 .star')
  const [download] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => document.getElementById('export').click())])
  const data = JSON.parse(fs.readFileSync(await download.path(), 'utf8'))
  assert.deepEqual([data.stars, data.starDates], [['n1'], { n1: '2026-12-31' }])
  const read = async (data, message) => {
    await page.setInputFiles('#importFile', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) })
    await page.waitForFunction(text => document.querySelector('#backupStatus').textContent.includes(text), message)
  }
  await page.evaluate(() => { localStorage.setItem('mp-stars', '["n2"]'); localStorage.removeItem('mp-star-dates') })
  await page.reload()
  await read({ app: 'yobishiken', stars: ['n1'] }, '☆1件')
  assert.deepEqual([await starOf(page, 'n1'), await starOf(page, 'n2')], ['★', '★'])
  await read(data, '日付1件')
  assert.equal(await starOf(page, 'n1'), '★12/31')
  await read({ ...data, starDates: { n1: '2020-01-01', n25: '2020-01-01' } }, '変更はありません')
  assert.deepEqual(await kept(page, 'mp-star-dates'), { n1: '2026-12-31' })
})

test('☆の日付：日付の上を押しても、☆は外れずにカードが開く', async page => {
  await page.click('#n1 .star')
  const box = await page.locator('#n1 .star').boundingBox()
  await page.mouse.click(box.x - 12, box.y + 22)
  assert.equal(await page.locator('#n1 .star').innerText(), '★')
  assert.equal(await page.locator('#n1 .qa').getAttribute('open'), '')
})

test('☆：別の画面で付けた☆を、消さずに引き継ぐ', async (page, context) => {
  const other = await context.newPage()
  await other.goto(page.url())
  await page.click('#n1 .star')
  await other.waitForFunction(() => document.querySelector('#n1 .star').textContent === '★')
  await other.click('#n2 .star')
  await page.waitForFunction(() => document.querySelector('#n2 .star').textContent === '★')
  // 知らせが届かなかった画面で付けても、ほかの☆を消さない
  await page.evaluate(() => { localStorage.setItem('mp-stars', '["n1","n2","n5"]') })
  await page.click('#n201 .star')
  assert.deepEqual(await kept(page, 'mp-stars'), ['n1', 'n2', 'n5', 'n201'])
  assert.equal(await page.locator('#n5 .star').innerText(), '★', '読み直した☆が画面に出ていない')
})

test('目次：課へ移動する。使っていたしぼり込みは外れる', async page => {
  await search(page, '詐欺')
  await page.click('nav [data-open=toc]')
  assert.equal(await page.locator('#toc a').count(), await page.locator('main>section').count())
  await page.click('#toc a[href="#s6多"]')
  await settle(page)
  assert.equal(await page.locator('#toc').getAttribute('open'), null)
  assert.equal(await inView(page, '[id="s6多"] h2'), true)
  assert.equal(await shown(page), cardCount)
})

test('ダイアログ：外側を押すと閉じる。中を押しても閉じない', async page => {
  await page.click('header [data-open=guide]')
  await page.click('#guide .bar b')
  assert.equal(await page.locator('#guide').getAttribute('open'), '')
  await page.mouse.click(40, 15)
  assert.equal(await page.locator('#guide').getAttribute('open'), null)
})

test('年度別：メモが残り、カードとの間を行き来できる', async page => {
  await page.click('header [data-open=years]')
  await page.click('.year>summary')
  await page.fill('.year textarea', '売買契約に基づく請求')
  assert.equal(await page.locator('.year small').first().innerText(), '保存しました')
  const id = await page.locator('.go').first().getAttribute('data-id')
  await page.locator('.go').first().click()
  await settle(page)
  assert.equal(await inView(page, `#n${id} .topic`), true)
  await page.click(`#n${id} .back`)
  assert.equal(await page.locator('#years').getAttribute('open'), '')
  await page.reload()
  assert.equal(await page.locator('.year textarea').first().inputValue(), '売買契約に基づく請求')
})

test('下から出る画面：閉じて開き直しても、カードから戻っても、読んでいた場所のまま', async page => {
  const at = id => page.locator('#' + id).evaluate(el => Math.round(el.scrollTop))
  for (const id of ['years', 'guide', 'drill', 'toc']) {
    await page.locator(opener(id)).first().click()
    await page.locator('#' + id).evaluate(el => { el.querySelectorAll('details').forEach(d => d.open = true); el.scrollTop = 500 })
    const before = await at(id)
    assert.ok(before > 100, id)
    await page.click(`#${id} [data-close]`)
    await page.locator(opener(id)).first().click()
    await settle(page)
    assert.equal(await at(id), before, id)
    await page.click(`#${id} [data-close]`)
  }
  await page.click('header [data-open=years]')
  await page.locator('.go').nth(3).scrollIntoViewIfNeeded()
  const before = await at('years')
  await page.locator('.go').nth(3).click()
  await page.click('.back')
  await settle(page)
  assert.equal(await at('years'), before, '年度別に戻る')
  await page.waitForTimeout(300)
  await page.reload()
  await page.click('#resume')
  await settle(page)
  assert.ok(Math.abs(await at('years') - before) <= 2, `続きから ${before} → ${await at('years')}`)
})

test('続きから：開き直しても、読んでいたカードと条文に戻る', async page => {
  await page.evaluate(() => document.getElementById('n25').scrollIntoView())
  await page.click('#n25 .qa>summary')
  await page.click('#n25 .jump')
  await page.waitForTimeout(600)
  const before = await page.locator('#n25 .toFacts').evaluate(el => el.getBoundingClientRect().top)
  await page.reload()
  assert.match(await page.locator('#resume').innerText(), /025/)
  await page.click('#resume')
  await settle(page)
  assert.equal(await page.locator('#n25 .laws').getAttribute('open'), '')
  const after = await page.locator('#n25 .toFacts').evaluate(el => el.getBoundingClientRect().top)
  assert.ok(Math.abs(after - before) < 60, `ずれ ${after - before}px`)
})

test('続きから：以前の版で保存した位置と記録も読める', async page => {
  await page.evaluate(() => {
    localStorage.setItem('mp-stars', '["n25","n230"]')
    localStorage.setItem('mp-year-令和5', '以前のメモ')
    localStorage.setItem('mp-position-v2', JSON.stringify({
      id: 'n26', offset: 30, opened: true, law: false, raw: false, seen: 0, blind: false,
      query: '', fav: false, allOpen: false, years: [], dialog: false, ys: 0
    }))
  })
  await page.reload()
  assert.equal(await page.locator('#n230 .star').innerText(), '★')
  assert.equal(await page.locator('[data-year="令和5"]').inputValue(), '以前のメモ')
  await page.click('#resume')
  await settle(page)
  assert.equal(await inView(page, '#n26'), true)
  assert.equal(await page.locator('#n26 .qa').getAttribute('open'), '')
})

test('記録の控え：保存して、別の端末で読み込める', async (page, context, browser) => {
  await page.click('#n1 .star')
  await page.click('header [data-open=years]')
  await page.click('.year>summary')
  await page.fill('.year textarea', '端末Ａのメモ')
  await page.click('#years [data-close]')
  await page.click('header [data-open=guide]')
  await page.click('#backup>summary')
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#export')])
  assert.match(download.suggestedFilename(), /^minpo-kiroku-\d{4}-\d\d-\d\d\.json$/)
  const file = { name: 'kiroku.json', mimeType: 'application/json', buffer: fs.readFileSync(await download.path()) }

  const other = await browser.newContext({ viewport: page.viewportSize() })
  const second = await other.newPage()
  await second.goto(page.url())
  await second.click('#n2 .star')
  await second.click('header [data-open=years]')
  await second.click('.year>summary')
  await second.fill('.year textarea', '端末Ｂのメモ')
  await second.setInputFiles('#importFile', file)
  await second.waitForFunction(() => document.querySelector('#backupStatus').textContent)
  assert.match(await second.locator('#backupStatus').textContent(), /☆1件と、メモ1年分を加え/)
  assert.deepEqual(await second.evaluate(() => JSON.parse(localStorage.getItem('mp-stars'))), ['n2', 'n1'])
  assert.equal(await second.locator('.year textarea').first().inputValue(), '端末Ｂのメモ\n\n端末Ａのメモ')
  await second.setInputFiles('#importFile', file)
  await second.waitForFunction(() => /変更はありません/.test(document.querySelector('#backupStatus').textContent))
  await second.setInputFiles('#importFile', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') })
  await second.waitForFunction(() => /読み込めませんでした/.test(document.querySelector('#backupStatus').textContent))
  await other.close()
})

test('押す場所は、指で押せる大きさがある', async page => {
  await page.click('#openAll')
  const small = await page.evaluate(() => [...document.querySelectorAll('header button,nav button,#n1 button,#n25 button,#n179 button')]
    .filter(b => b.offsetParent && !b.matches('.ref'))
    .map(b => [b.textContent, b.offsetWidth, b.offsetHeight]).filter(([, w, h]) => h < 44 || w < 36))
  assert.deepEqual(small, [])
})

// ---------- 条文の穴埋め ----------

// 読み上げは鳴らさず、何を読もうとしたかだけを記録する
const fakeSpeech = page => page.evaluate(() => {
  window.spoken = []
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { cancel() {}, speak: u => window.spoken.push([u.lang, u.text]) } })
  window.SpeechSynthesisUtterance = function (text) { this.text = text }
})
const openDrill = page => page.click('nav [data-drill=minpo]')

test('穴埋め：初めは過去問の条文が、すべて隠れた状態で並ぶ', async page => {
  await openDrill(page)
  assert.ok(await page.locator('#drillList .blank').count() > 50)
  assert.equal(await page.locator('#drillList .blank.open').count(), 0)
  const first = page.locator('#drillList .blank').first()
  assert.equal(await first.evaluate(el => getComputedStyle(el).color), 'rgba(0, 0, 0, 0)')
  assert.equal(await page.locator('#drill').evaluate(el => el.scrollWidth - el.clientWidth), 0)
})

test('穴埋め：押すと表示して英語を読み、隠し直せる', async page => {
  await fakeSpeech(page)
  await openDrill(page)
  const first = page.locator('#drillList .blank').first()
  await first.click()
  assert.equal(await page.locator('#drillList .blank.open').count(), 1)
  const spoken = await page.evaluate(() => window.spoken)
  assert.equal(spoken.length, 1)
  assert.equal(spoken[0][0], 'en-GB')
  assert.equal(await page.locator('#drillList .gloss').first().textContent(), spoken[0][1])
  await first.press('Enter')
  assert.equal(await page.evaluate(() => window.spoken.length), 2)
  assert.equal(await page.locator('#drillList .gloss').count(), 1)
  await page.click('#drillHide')
  assert.equal(await page.locator('#drillList .blank.open, #drillList .gloss').count(), 0)
})

test('穴埋め：すべての空欄に英語がある', async page => {
  await openDrill(page)
  await page.selectOption('#drillScope', 'all')
  const [count, missing] = await page.evaluate(() => {
    const english = JSON.parse(document.getElementById('english').textContent)
    const holes = [...document.querySelectorAll('#drillList .blank')]
    return [holes.length, holes.map(x => x.textContent).filter(x => !english[x])]
  })
  assert.ok(count > 600)
  assert.deepEqual(missing, [])
  assert.equal(await page.locator('#drill').evaluate(el => el.scrollWidth - el.clientWidth), 0)
})

test('穴埋め：☆と年度で絞れる', async page => {
  await openDrill(page)
  await page.selectOption('#drillScope', 'fav')
  assert.match(await page.locator('#drillCount').textContent(), /☆を付けたカードがありません/)
  await page.click('#drill [data-close]')
  await page.click('#n1 .star')
  await openDrill(page)
  assert.ok(await page.locator('#drillList .blank').count() > 0)
  assert.deepEqual(await page.locator('#drillList .uses .ref').evaluateAll(x => [...new Set(x.map(b => b.dataset.id))]), ['1'])
  await page.selectOption('#drillScope', '平成29')
  assert.ok(await page.locator('#drillList .blank').count() > 0)
})

test('穴埋め：カードへ移り、開いた空欄と位置を保って戻る', async page => {
  await fakeSpeech(page)
  await openDrill(page)
  const link = page.locator('#drillList .uses .ref').nth(20)
  await link.scrollIntoViewIfNeeded()
  await page.locator('#drillList .blank').first().evaluate(el => el.click())
  const top = await page.locator('#drill').evaluate(el => el.scrollTop)
  await link.click()
  assert.equal(await page.locator('#drill').isVisible(), false)
  const back = page.locator('article .back')
  assert.match(await back.textContent(), /穴埋めに戻る/)
  await back.click()
  assert.equal(await page.locator('#drillList .blank.open').count(), 1)
  assert.ok(Math.abs(await page.locator('#drill').evaluate(el => el.scrollTop) - top) <= 60)
})

// ---------- 条文の穴埋め：海事代理士 ----------

const openKaiji = page => page.click('header [data-drill=kaiji]')
const openSubject = async (page, name = '船舶法') => {
  await openKaiji(page)
  await page.click(`#sea .port[data-subject="${name}"]`)
}
const holes = page => page.locator('#kaijiList .blank')
const words = page => holes(page).allTextContents()
const sideways = page => page.locator('#drill').evaluate(el => el.scrollWidth - el.clientWidth)

test('海事代理士：海図に20科目が並び、科目を選ぶと条文が隠れて並び、民法へ戻せる', async page => {
  await openDrill(page)
  const minpo = await page.locator('#drillCount').textContent()
  await page.click('#drill [data-mode=kaiji]')
  assert.equal(await page.locator('#sea .port').count(), 20)
  assert.equal(await page.locator('#seaTotal').textContent(), '1,782')
  assert.equal(await page.locator('#seaSubject').isVisible(), false)
  assert.equal(await page.locator('#seaResume').isVisible(), false)
  assert.equal(await sideways(page), 0)
  await page.click('#sea .port[data-subject="船舶法"]')
  assert.equal(await page.locator('#kaijiSubject').inputValue(), '船舶法')
  assert.ok(await holes(page).count() > 30)
  assert.equal(await page.locator('#kaijiList .blank.open').count(), 0)
  assert.equal(await page.locator('#drillList').isVisible(), false)
  assert.equal(await page.locator('#drillScope').isVisible(), false)
  assert.match(await page.locator('#seaCount').textContent(), /条文\d+件、空欄\d+か所/)
  await page.click('#seaBack')
  assert.equal(await page.locator('#seaHome').isVisible(), true)
  await page.click('#drill [data-mode=minpo]')
  assert.equal(await page.locator('#kaijiList').isVisible(), false)
  assert.equal(await page.locator('#kaijiSubject').isVisible(), false)
  assert.equal(await page.locator('#drillCount').textContent(), minpo)
})

const drillTop = page => page.locator('#drill').evaluate(el => Math.round(el.scrollTop))
const scrollDrill = async (page, top) => {
  await page.locator('#drill').evaluate((el, top) => el.scrollTop = top, top)
  await settle(page)
}
const near = (a, b, name) => assert.ok(Math.abs(a - b) <= 2, `${name} ${a} ${b}`)

test('試験の切替え：カードと海事代理士を行き来しても、どちらも見ていた場所のまま', async page => {
  await openSubject(page, '船員法')
  await holes(page).nth(3).click()
  await scrollDrill(page, 900)
  await page.click('#drill [data-mode=minpo]')
  assert.equal(await page.locator('#drill').isVisible(), false)
  // カードを読み進めたところから、目次を通って移る
  await page.evaluate(() => document.getElementById('n25').scrollIntoView())
  await settle(page)
  const place = await page.evaluate(() => scrollY)
  await page.evaluate(() => scrollBy(0, -20))
  await page.waitForSelector('#float.on')
  await page.click('#float')
  await page.click('#toc [data-drill=kaiji]')
  assert.equal(await page.locator('#toc').isVisible(), false)
  assert.equal(await page.locator('#kaijiSubject').inputValue(), '船員法')
  assert.equal(await page.locator('#kaijiList .blank.open').count(), 1)
  near(await drillTop(page), 900, '海事代理士')
  await page.click('#drill [data-mode=minpo]')
  near(await page.evaluate(() => scrollY), place - 20, 'カード')
})

test('試験の切替え：穴埋めどうしを行き来しても、どちらも見ていた場所のまま', async page => {
  await openDrill(page)
  await scrollDrill(page, 700)
  await page.click('#drill [data-mode=kaiji]')
  assert.equal(await drillTop(page), 0)
  await page.click('#sea .port[data-subject="港則法"]')
  await scrollDrill(page, 500)
  await page.click('#drill [data-mode=minpo]')
  assert.equal(await page.locator('#drillList').isVisible(), true)
  near(await drillTop(page), 700, '民法')
  await page.click('#drill [data-mode=kaiji]')
  near(await drillTop(page), 500, '海事代理士')
  // 海事代理士を閉じても、「穴埋め」は民法を開く
  await page.click('#drill [data-close]')
  await openDrill(page)
  assert.equal(await page.locator('#drillList').isVisible(), true)
  near(await drillTop(page), 700, '民法')
})

test('試験の切替え：カードを見ている間に海事代理士を開いても、「穴埋めに戻る」は民法へ戻る', async page => {
  await openDrill(page)
  const link = page.locator('#drillList .uses .ref').nth(20)
  await link.scrollIntoViewIfNeeded()
  const top = await drillTop(page)
  await link.click()
  await page.evaluate(() => document.querySelector('header [data-drill=kaiji]').click())
  await page.click('#drill [data-mode=minpo]')
  await page.locator('article .back').click()
  assert.equal(await page.locator('#drillList').isVisible(), true)
  assert.ok(Math.abs(await drillTop(page) - top) <= 60)
  await page.click('#drill [data-mode=kaiji]')
  await page.click('#drill [data-mode=minpo]')
  assert.equal(await page.locator('#drillList').isVisible(), true)
})

test('海事代理士：押すと英語を読んで出題年度を示し、隠し直せる', async page => {
  await fakeSpeech(page)
  await openSubject(page)
  const first = holes(page).first()
  await first.click()
  const spoken = await page.evaluate(() => window.spoken)
  assert.equal(spoken.length, 1)
  assert.equal(spoken[0][0], 'en-GB')
  assert.equal(await page.locator('#kaijiList .gloss').textContent(), spoken[0][1])
  assert.match(await page.locator('#kaijiList .asked').textContent(), /^(○×|口述)?[HR]\d+(・[HR]\d+)*(／(○×|口述)[HR]\d+(・[HR]\d+)*)*$/)
  await first.press('Enter')
  assert.equal(await page.evaluate(() => window.spoken.length), 2)
  assert.equal(await page.locator('#kaijiList .asked').count(), 1)
  assert.match(await page.locator('#seaDone').textContent(), /のうち、1か所を開きました/)
  await page.click('#seaHide')
  assert.equal(await page.locator('#kaijiList .blank.open, #kaijiList .gloss, #kaijiList .asked').count(), 0)
  assert.match(await page.locator('#seaDone').textContent(), /のうち、0か所を開きました/)
})

test('海事代理士：読み上げを切ると読まず、条をまとめて開ける', async page => {
  await fakeSpeech(page)
  await openSubject(page)
  await page.click('#seaSound')
  await holes(page).first().click()
  assert.equal(await page.evaluate(() => window.spoken.length), 0)
  assert.equal(await page.locator('#kaijiList .gloss').count(), 1)
  const article = page.locator('#kaijiList .kaiji').nth(1), mine = article.locator('.blank')
  await article.locator('.openHere').click()
  assert.equal(await article.locator('.blank.open').count(), await mine.count())
  assert.equal(await article.locator('.gloss').count(), 0)
  assert.equal(await article.locator('.openHere').textContent(), 'この条を隠す')
  await mine.first().click()
  assert.equal(await article.locator('.gloss').count(), 1)
  await article.locator('.openHere').click()
  assert.equal(await article.locator('.blank.open, .gloss, .asked').count(), 0)
  await page.reload()
  await openSubject(page)
  assert.equal(await page.locator('#seaSound').getAttribute('aria-pressed'), 'false')
})

test('海事代理士：全科目で、空欄に英語があり、横にはみ出さない', async page => {
  await openSubject(page)
  let total = 0
  const subjects = await page.locator('#kaijiSubject option').evaluateAll(list => list.map(x => x.value))
  assert.equal(subjects.length, 20)
  assert.ok(['憲法', '民法', '設置法'].every(x => subjects.includes(x)))
  for (const subject of subjects) {
    await page.selectOption('#kaijiSubject', subject)
    assert.equal(await page.locator('#kaijiSubject').inputValue(), subject)
    assert.ok((await page.locator('#seaAbout').textContent()).length > 5, subject)
    const [count, missing, over] = await page.evaluate(() => {
      const holes = [...document.querySelectorAll('#kaijiList .blank')], panel = document.getElementById('drill')
      document.querySelectorAll('#sea .plain, #seaIndex').forEach(x => x.open = true)
      return [holes.length, holes.filter(x => !x.dataset.en).map(x => x.textContent), panel.scrollWidth - panel.clientWidth]
    })
    assert.deepEqual([missing, over], [[], 0], subject)
    assert.ok(count > 0, subject)
    total += count
  }
  assert.equal(total, 1782)
})

test('海事代理士：出題年度と回数で絞れる', async page => {
  await openSubject(page, '船職法')
  const all = await holes(page).count()
  await page.selectOption('#kaijiTimes', '3')
  const often = await holes(page).count()
  assert.ok(often > 0 && often < all)
  assert.ok(await holes(page).evaluateAll(list => list.every(x => x.dataset.years.split('・').length >= 3)))
  await page.selectOption('#kaijiTimes', '1')
  await page.selectOption('#kaijiYear', 'R07')
  const recent = await holes(page).count()
  assert.ok(recent > 0 && recent < all)
  assert.ok(await holes(page).evaluateAll(list => list.every(x => x.dataset.years.split('・').includes('R7'))))
})

test('海事代理士：問われ方で絞れて、穴埋めで出ていない語は点線の下線', async page => {
  await openSubject(page)
  const all = await holes(page).count()
  await page.click('#sea [data-kind=f]')
  const filled = await holes(page).count()
  assert.ok(filled > 0 && filled < all)
  assert.equal(await page.locator('#kaijiList .blank.other').count(), 0)
  await page.click('#sea [data-kind=o]')
  assert.ok(await holes(page).count() > 0)
  assert.ok(await holes(page).evaluateAll(list => list.every(x => x.dataset.asked.includes('口述'))))
  await page.click('#sea [data-kind=x]')
  assert.ok(await holes(page).evaluateAll(list => list.every(x => x.dataset.asked.includes('○×'))))
  const only = page.locator('#kaijiList .blank.other').first()
  assert.equal(await only.evaluate(x => getComputedStyle(x).borderBottomStyle), 'dashed')
  await only.click()
  assert.doesNotMatch(await page.locator('#kaijiList .asked').textContent(), /^[HR]/)
  // 口述のない科目では「口述」を選べず、選んでいたときは「すべて」に戻る
  await page.click('#sea [data-kind=o]')
  await page.selectOption('#kaijiSubject', '港則法')
  assert.equal(await page.locator('#sea [data-kind=o]').isDisabled(), true)
  assert.equal(await page.locator('#sea [data-kind=""]').getAttribute('aria-pressed'), 'true')
  assert.ok(await holes(page).count() > 0)
})

test('海事代理士：数字と、役所・機関の語に絞れる', async page => {
  await openSubject(page, '船員法')
  const all = await holes(page).count()
  await page.click('#sea [data-type=n]')
  const numbers = await words(page)
  assert.ok(numbers.length > 0 && numbers.length < all)
  assert.ok(numbers.every(x => /[0-9０-９一二三四五六七八九十百千万]|半数/.test(x)), numbers.join(' '))
  await page.click('#sea [data-type=g]')
  const offices = await words(page)
  assert.ok(offices.length > 0 && offices.every(x => /大臣|官庁|局|長|所|監督|機構|協会|委員|領事|警察|海上保安/.test(x)), offices.join(' '))
  await page.click('#sea [data-type=""]')
  assert.equal(await holes(page).count(), all)
})

test('海事代理士：科目に1〜20の番号、条に科目の中の順番が付き、絞り込んでも変わらない', async page => {
  await openKaiji(page)
  const numbers = await page.locator('#sea .portNo').allTextContents()
  assert.deepEqual(numbers, Array.from({ length: 20 }, (_, i) => String(i + 1)))
  const names = await page.locator('#sea .port').evaluateAll(list => list.map((x, i) => i + 1 + ' ' + x.dataset.subject))
  assert.deepEqual(await page.locator('#kaijiSubject option').allTextContents(), names)
  await page.click('#sea .port[data-subject="設置法"]')
  assert.match(await page.locator('#seaNext').textContent(), /次の科目：1 船舶法/)
  await page.selectOption('#kaijiSubject', '船員法')
  const places = () => page.locator('#kaijiList .kaiji').evaluateAll(list => list.map(x => [x.dataset.id, x.querySelector('.artNo').textContent]))
  const all = await places()
  assert.deepEqual(all.map(x => x[1]), all.map((_, i) => `No.${i + 1} / ${all.length}`))
  await page.click('#sea [data-type=n]')
  const some = await places()
  assert.ok(some.length > 0 && some.length < all.length)
  for (const [id, place] of some) assert.equal(place, new Map(all).get(id))
  await page.click('#seaBack')
  assert.match(await page.locator('#seaResume').textContent(), /6 船員法/)
})

test('海事代理士：☆の条だけを並べられ、次に開いても残る', async page => {
  await openSubject(page)
  const title = await page.locator('#kaijiList h4').nth(2).textContent()
  await page.locator('#kaijiList .seaStar').nth(2).click()
  assert.equal(await page.locator('#kaijiList .seaStar').nth(2).getAttribute('aria-pressed'), 'true')
  await page.click('#seaStars')
  assert.deepEqual(await page.locator('#kaijiList h4').allTextContents(), [title])
  await page.reload()
  await openKaiji(page)
  assert.equal(await page.locator('#sea .port[data-subject="船舶法"] .portStar').textContent(), '★1')
  await page.click('#seaResume')
  assert.equal(await page.locator('#kaijiSubject').inputValue(), '船舶法')
  await page.click('#seaStars')
  assert.deepEqual(await page.locator('#kaijiList h4').allTextContents(), [title])
  await page.selectOption('#kaijiSubject', '商法')
  assert.match(await page.locator('#seaCount').textContent(), /☆の条はありません/)
})

test('海事代理士：文語の条文には現代語があり、条の索引から移れる', async page => {
  await openSubject(page)
  assert.equal(await page.locator('#seaWords').isVisible(), true)
  const plain = page.locator('#kaijiList .plain').first()
  assert.equal(await plain.locator('li').first().isVisible(), false)
  await plain.locator('summary').click()
  assert.match(await plain.textContent(), /次の船舶を日本船舶とする/)
  await page.click('#seaIndex>summary')
  const jumps = page.locator('#seaIndex button')
  assert.equal(await jumps.count(), await page.locator('#kaijiList .kaiji').count())
  await jumps.nth(20).click()
  const gap = await page.evaluate(() => document.querySelectorAll('#kaijiList .kaiji')[20].getBoundingClientRect().top - document.querySelector('#drill').getBoundingClientRect().top)
  assert.ok(gap >= 0 && gap <= 30, String(gap))
  await page.selectOption('#kaijiSubject', '海上運送法')
  assert.equal(await page.locator('#seaWords').isVisible(), false)
  assert.equal(await page.locator('#kaijiList .plain').count(), 0)
})

test('海事代理士：☆は控えに入り、別の端末で読み込める', async (page, context, browser) => {
  await openSubject(page)
  await page.locator('#kaijiList .seaStar').first().click()
  await page.click('#drill [data-close]')
  await page.click('header [data-open=guide]')
  await page.click('#backup>summary')
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#export')])
  assert.match(await page.locator('#backupStatus').textContent(), /海事代理士の☆1件も入っています/)
  const file = { name: 'kiroku.json', mimeType: 'application/json', buffer: fs.readFileSync(await download.path()) }
  const other = await browser.newContext({ viewport: page.viewportSize() })
  const second = await other.newPage()
  await second.goto(page.url())
  await second.click('header [data-open=guide]')
  await second.setInputFiles('#importFile', file)
  await second.waitForFunction(() => /海事代理士の☆1件を加えました/.test(document.querySelector('#backupStatus').textContent))
  assert.equal((await second.evaluate(() => JSON.parse(localStorage.getItem('mp-kaiji-stars')))).length, 1)
  await other.close()
})

test('海事代理士：☆の条を並べているときに控えを読み込むと、加わった☆の条も並ぶ', async page => {
  await openSubject(page)
  await page.locator('#kaijiList .seaStar').first().click()
  await page.click('#seaStars')
  assert.equal(await page.locator('#kaijiList .kaiji').count(), 1)
  await page.click('#drill [data-close]')
  await page.click('header [data-open=guide]')
  const saved = { app: 'yobishiken', stars: [], years: {}, kaijiStars: ['船舶法/船舶法/4', '船舶法/船舶法/5'] }
  await page.setInputFiles('#importFile', { name: 'kiroku.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(saved)) })
  await page.waitForFunction(() => /海事代理士の☆2件を加えました/.test(document.querySelector('#backupStatus').textContent))
  await page.click('#guide [data-close]')
  await openKaiji(page)
  assert.equal(await page.locator('#kaijiList .kaiji').count(), 3)
  assert.equal(await page.locator('#seaIndex .marked').count(), 3)
})

test('海事代理士：押す場所は、指で押せる大きさがある', async page => {
  const small = () => page.evaluate(() => [...document.querySelectorAll('#drill button, #drill summary, #drill select')]
    .filter(b => b.checkVisibility() && !b.matches('.ref'))
    .map(b => [b.textContent.slice(0, 12), b.offsetWidth, b.offsetHeight]).filter(([, w, h]) => h < 44 || w < 36))
  await openKaiji(page)
  assert.deepEqual(await small(), [])
  await page.click('#sea .port[data-subject="船舶法"]')
  await page.click('#seaIndex>summary')
  assert.deepEqual(await small(), [])
})

test('海事代理士：「?drill=kaiji」で開くと、海図から始まる', async page => {
  await page.goto(page.url() + '?drill=kaiji')
  assert.equal(await page.locator('#drill').isVisible(), true)
  assert.equal(await page.locator('#drill [data-mode=kaiji]').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('#sea .port').count(), 20)
  assert.equal(await page.locator('#seaHome').isVisible(), true)
})

// ---------- PDFを読む画面（reader/） ----------

// 検査用のPDF。書体を埋め込まず、文字の対応表も確かめる。outside の頁だけ、余白の外にも文字を置く
function makePDF({ count = 12, lines = ['民法の頁です。', '民法94条2項、96条3項の第三者', '刑法235条', '541条の催告'], outside = 0 } = {}) {
  const hex = text => Buffer.from(text, 'utf16le').swap16().toString('hex')
  const at = (x, y, text) => `BT /F1 16 Tf 1 0 0 1 ${x} ${y} Tm <${hex(text)}> Tj ET`
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', '',
    '<</Type/Font/Subtype/Type0/BaseFont/HeiseiMin-W3/Encoding/UniJIS-UTF16-H/DescendantFonts[4 0 R]>>',
    '<</Type/Font/Subtype/CIDFontType0/BaseFont/HeiseiMin-W3/CIDSystemInfo<</Registry(Adobe)/Ordering(Japan1)/Supplement 5>>/DW 1000/FontDescriptor 5 0 R>>',
    '<</Type/FontDescriptor/FontName/HeiseiMin-W3/Flags 6/FontBBox[-123 -257 1001 910]/ItalicAngle 0/Ascent 709/Descent -241/CapHeight 709/StemV 69>>']
  const kids = []
  for (let i = 1; i <= count; i++) {
    const text = [...lines, `これは${i}頁目`].map((line, k) => at(100, 720 - k * 60, line))
    text.push('100 100 395 2 re f')
    if (i === outside) text.push(at(5, 825, '端の書込み'))
    const body = text.join('\n')
    objects.push(`<</Length ${body.length}>>stream\n${body}\nendstream`)
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R>>>>/Contents ${objects.length} 0 R>>`)
    kids.push(`${objects.length} 0 R`)
  }
  objects[1] = `<</Type/Pages/Count ${count}/Kids[${kids.join(' ')}]>>`
  let out = '%PDF-1.7\n'
  const offsets = objects.map((object, i) => { const start = out.length; out += `${i + 1} 0 obj\n${object}\nendobj\n`; return start })
  const table = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('')}`
  return Buffer.from(out + `trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${table}\n%%EOF`)
}
const readPDF = async (page, options, name = '民法の検査.pdf') => {
  if (!page.url().includes('/reader/')) await page.goto(page.url() + 'reader/')
  await page.setInputFiles('#file', { name, mimeType: 'application/pdf', buffer: makePDF(options) })
  await page.waitForSelector('.page canvas')
}
// 見えている頁が、すべて描けているか
const painted = page => page.waitForFunction(() => Array.from(document.querySelectorAll('.page')).filter(box => {
  const { top, bottom } = box.getBoundingClientRect()
  return bottom > 1 && top < innerHeight - 1
}).every(box => box.querySelector('canvas')?.width > 10))
const placeOf = page => page.evaluate(() => {
  const boxes = Array.from(document.querySelectorAll('.page')), i = boxes.findLastIndex(box => box.getBoundingClientRect().top <= 1)
  const { top, height } = boxes[i].getBoundingClientRect()
  return i - top / height
})
const scrollToPage = (page, n) => page.evaluate(n => {
  const box = document.querySelectorAll('.page')[Math.floor(n)]
  scrollTo(0, box.offsetTop + box.offsetHeight * (n % 1))
}, n)
const tapPage = page => page.mouse.click(150, 150)

test('PDF：アプリから開き、読んでいる間は頁のほかに何も出さない', async page => {
  await page.click('#toReader')
  await page.waitForSelector('#home')
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  assert.equal(await overflow(), 0)
  await page.setViewportSize({ width: 750, height: 342 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight), '横向きで、最初の画面が一画面に収まっていない')
  await readPDF(page)
  await painted(page)
  assert.equal(await overflow(), 0)
  assert.equal(await page.locator('.page').count(), 12)
  assert.equal(await page.locator('#home').isHidden() && await page.locator('#bar').isHidden(), true)
  const boxes = await page.locator('.page').evaluateAll(list => list.map(x => x.getBoundingClientRect()).map(({ left, right, top, bottom }) => [left, right, top, bottom]))
  assert.ok(boxes.every(([left, right]) => left === 0 && right === 750), '頁が画面の幅いっぱいになっていない')
  assert.ok(boxes.every((box, i) => !i || Math.abs(box[2] - boxes[i - 1][3]) < 1), '頁の間が空いている')
  for (let i = 0; i < 8; i++) {
    await page.evaluate(() => scrollBy(0, innerHeight * .8))
    await painted(page)
  }
})

test('PDF：余白を切り、余白の外に文字がある頁は全体を出す', async page => {
  await page.setViewportSize({ width: 750, height: 342 })
  // 12頁ずつ見て余白を決めるので、見ない頁に書込みを置く
  await readPDF(page, { count: 36, outside: 4 })
  await painted(page)
  const height = () => page.locator('.page').first().evaluate(box => box.offsetHeight)
  const share = () => page.locator('.page canvas').first().evaluate(canvas => parseFloat(canvas.style.width))
  const trimmed = await height()
  assert.ok(await share() > 130, '余白が切れていない')
  await scrollToPage(page, 3)
  await page.waitForSelector('.page:nth-child(4).uncut canvas')
  assert.equal(await page.locator('.page.uncut').count(), 1)
  await scrollToPage(page, 0)
  await tapPage(page)
  await page.click('#trim')
  await page.waitForFunction(before => document.querySelector('.page').offsetHeight !== before, trimmed)
  assert.ok(Math.abs(await height() - 750 * 842 / 595) <= 1)
})

test('PDF：帯は、たたくと出て、スクロールで消える。頁を移れる', async page => {
  await readPDF(page)
  await tapPage(page)
  assert.equal(await page.locator('#number').innerText(), '1 / 12')
  await page.locator('#seek').fill('9')
  await painted(page)
  assert.equal(await page.locator('#number').innerText(), '9 / 12')
  assert.ok(Math.abs(await placeOf(page) - 8) < .01)
  assert.equal(await page.locator('#bar').isVisible(), true)
  await settle(page)
  await page.evaluate(() => scrollBy(0, 60))
  await page.waitForSelector('#bar', { state: 'hidden' })
  await tapPage(page)
  await tapPage(page)
  assert.equal(await page.locator('#bar').isHidden(), true)
})

test('PDF：向きを変えても、開き直しても、読んでいた所にいる', async page => {
  await readPDF(page)
  await scrollToPage(page, 5.4)
  await settle(page)
  const near = async what => assert.ok(Math.abs(await placeOf(page) - 5.4) < .02, `${what}：${await placeOf(page)}`)
  await page.setViewportSize({ width: 750, height: 342 })
  await settle(page)
  await near('横にした後')
  await painted(page)
  await page.setViewportSize({ width: 375, height: 700 })
  await settle(page)
  await near('縦に戻した後')
  await page.reload()
  assert.match(await page.locator('#last').innerText(), /民法の検査\.pdf」の6頁/)
  await readPDF(page)
  await near('開き直した後')
  await tapPage(page)
  await page.setInputFiles('#file', { name: '別.pdf', mimeType: 'application/pdf', buffer: makePDF({ count: 3 }) })
  await page.waitForFunction(() => document.querySelectorAll('.page').length === 3)
  assert.ok(await placeOf(page) < .01)
})

test('PDF：頁の条文からカードを開き、読んでいた所へ戻る。「続きから」は変わらない', async page => {
  await page.evaluate(() => localStorage.setItem('mp-position-v2', '{"id":"n25","offset":0}'))
  await page.setViewportSize({ width: 750, height: 342 })
  await readPDF(page)
  await scrollToPage(page, 2)
  await settle(page)
  await tapPage(page)
  await page.waitForSelector('#extra button')
  assert.deepEqual(await page.locator('#extra button').allInnerTexts(), ['94条', '96条', '541条'])
  await page.locator('#extra button').first().click()
  const app = page.frameLocator('#cards iframe')
  await app.locator('#n10').waitFor()
  assert.equal(await app.locator('#q').inputValue(), '94条')
  assert.ok(await app.locator('article:not([hidden])').count() < 40)
  assert.equal(await app.locator('#toReader').isHidden() && await app.locator('#resume').isHidden(), true)
  // 重ねた画面の動きにつられて、下の頁が動いた場合
  await page.evaluate(() => scrollBy(0, 500))
  await app.locator('#n10 .star').click()
  await app.locator('#n10 .qa>summary').click()
  await settle(page)
  await page.click('#cards button')
  await page.waitForSelector('#cards', { state: 'detached' })
  await settle(page)
  const back = await placeOf(page)
  assert.ok(Math.abs(back - 2) < .01, `戻った位置が ${back}`)
  assert.deepEqual(await page.evaluate(() => [localStorage['mp-stars'], localStorage['mp-position-v2']]), ['["n10"]', '{"id":"n25","offset":0}'])
})

test('PDF：民法の本でなければ、番号だけの条文を民法と読まない', async page => {
  const lines = ['刑法と憲法の頁です。刑法199条', '235条の窃盗と94条', '民法96条1項、121条の2', '改正前民法541条、同法177条']
  await page.setViewportSize({ width: 375, height: 1400 })
  await readPDF(page, { count: 2, lines }, '刑法.pdf')
  await tapPage(page)
  await page.waitForSelector('#extra button')
  assert.deepEqual(await page.locator('#extra button').allInnerTexts(), ['96条', '121条の2'])
})

test('PDF：読めないファイルでは理由を出し、別のファイルを選べる', async page => {
  await page.goto(page.url() + 'reader/')
  await page.setInputFiles('#file', { name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from('PDFではない') })
  await page.waitForSelector('#message', { state: 'visible' })
  assert.match(await page.locator('#message').innerText(), /PDFとして読めない/)
  await readPDF(page)
  await tapPage(page)
  await page.click('#close')
  assert.equal(await page.locator('#home').isVisible() && await page.locator('#message').isHidden(), true)
})

test('PDF：部品が届く前に選んでも開く', async page => {
  let arrive
  const late = new Promise(resolve => { arrive = resolve })
  await page.route('**/reader/reader.js', async route => { await late; await route.continue() })
  await page.goto(page.url() + 'reader/', { waitUntil: 'commit' })
  await page.setInputFiles('#file', { name: 'a.pdf', mimeType: 'application/pdf', buffer: makePDF() })
  arrive()
  await painted(page)
  await page.waitForSelector('.page canvas')
})

// 本体が要件アプリに頼っていないこと。頼り始めると、別のアプリへ移せなくなる
test('PDF：要件アプリとのつなぎを外しても、本体だけで動く', async page => {
  await page.route('**/reader/', async route => {
    const response = await route.fetch(), body = await response.text()
    await route.fulfill({ response, body: body.replace(/import \{ linkCards.*\n/, '').replace(/linkCards\((createReader\(.*\))\)/, '$1') })
  })
  const asked = []
  page.on('request', request => asked.push(new URL(request.url()).pathname))
  await readPDF(page)
  await painted(page)
  await tapPage(page)
  assert.equal(await page.locator('#bar').isVisible(), true)
  const from = asked.indexOf('/reader/')
  assert.deepEqual(asked.slice(from).filter(name => !name.startsWith('/reader/') || /cards|card-laws/.test(name)), [])
})

async function shoot(browser, url, dir) {
  fs.mkdirSync(dir, { recursive: true })
  const page = await browser.newPage({ viewport: { width: 375, height: 740 }, deviceScaleFactor: 2 })
  const shot = async name => { await settle(page); await page.screenshot({ path: path.join(dir, name + '.png') }) }
  await page.goto(url)
  await shot('01-top')
  await page.click('#n1 .qa>summary')
  await shot('02-card')
  await page.click('#n1 .jump >> nth=1')
  await shot('03-law')
  await page.emulateMedia({ colorScheme: 'dark' })
  await shot('03-law-dark')
  await page.emulateMedia({ colorScheme: 'light' })
  await page.click('#n1 .fold')
  await page.evaluate(() => scrollTo(0, 0))
  await page.click('#n201 .star')
  await settle(page)
  const story = await page.locator('#n1 .scene').boundingBox()
  await page.mouse.move(story.x + 50, story.y + 8)
  await page.mouse.down()
  await page.waitForTimeout(1500)
  await page.screenshot({ path: path.join(dir, '03-star-press.png') })
  await page.waitForTimeout(700)
  await page.screenshot({ path: path.join(dir, '03-star.png') })
  await page.mouse.up()
  await page.click('#blind')
  await page.click('#n1 .qa>summary')
  await page.click('#n1 .one')
  await shot('04-recall')
  await page.click('#blind')
  await search(page, '詐欺 第三者')
  await shot('05-search')
  await page.click('#search')
  for (const [i, id] of ['toc', 'years', 'guide'].entries()) {
    await page.locator(opener(id)).first().click()
    await shot(`0${6 + i}-${id}`)
    await page.click(`#${id} [data-close]`)
  }
  await page.click('nav [data-drill=minpo]')
  await shot('19-drill')
  await page.goto(url + '?drill=kaiji')
  const both = async name => {
    await shot(name)
    await page.emulateMedia({ colorScheme: 'dark' })
    await shot(name + '-dark')
    await page.emulateMedia({ colorScheme: 'light' })
  }
  await both('13-sea')
  await page.locator('#drill').evaluate(el => el.scrollTop = el.scrollHeight)
  await shot('13-sea-bottom')
  await page.click('#sea .port[data-subject="船舶法"]')
  await both('14-subject')
  const article = page.locator('#kaijiList .kaiji').first()
  await article.locator('.seaStar').click()
  await article.locator('.blank').first().click()
  await article.locator('.plain>summary').click()
  await article.evaluate(el => el.scrollIntoView())
  await both('15-article')
  await page.locator('#seaIndex').evaluate(el => { el.open = true; el.scrollIntoView() })
  await shot('16-index')
  await page.locator('#drill').evaluate(el => el.scrollTop = el.scrollHeight)
  await shot('17-subject-bottom')
  await page.setViewportSize({ width: 320, height: 640 })
  await page.click('#seaTop')
  await shot('18-sea-320')
  await page.click('#seaResume')
  await shot('18-subject-320')
  await page.click('#drill [data-mode=minpo]')
  await shot('01-top-320')
  await page.setViewportSize({ width: 750, height: 342 })
  await page.goto(url + 'reader/')
  await shot('09-pdf')
  await readPDF(page)
  await painted(page)
  await shot('10-pdf-read')
  await tapPage(page)
  await page.waitForSelector('#extra button')
  await shot('11-pdf-bar')
  await page.locator('#extra button').first().click()
  await page.frameLocator('#cards iframe').locator('#n10').waitFor()
  await shot('12-pdf-cards')
  await page.close()
  console.log(`画像を ${dir} に保存した`)
}

async function main() {
  const mode = process.argv[2]
  const browser = await playwright[mode === 'webkit' ? 'webkit' : 'chromium'].launch()
  // localStorage とダウンロードを実際の公開時と同じ条件で使うため、file:// ではなく http で開く
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.wasm': 'application/wasm' }
  const server = http.createServer((request, res) => {
    const name = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
    if (!name.startsWith('/reader/')) { res.setHeader('content-type', types['.html']); return res.end(html) }
    const file = path.join(__dirname, name.endsWith('/') ? name + 'index.html' : name)
    if (!file.startsWith(path.join(__dirname, 'reader')) || !fs.existsSync(file)) { res.statusCode = 404; return res.end() }
    res.setHeader('content-type', types[path.extname(file)] || 'application/octet-stream')
    res.end(fs.readFileSync(file))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${server.address().port}/`
  const failures = []
  if (mode === 'shots') {
    await shoot(browser, url, process.argv[3] || 'shots')
  } else {
    // 項目どうしは独立しているので、いくつか並べて実行する
    const chosen = tests.filter(([name]) => name.includes(process.argv[3] || ''))
    const queue = [320, 375, 430].flatMap(width => chosen.map(([name, run]) => ({ width, name, run })))
    const worker = async () => {
      for (let job; (job = queue.shift());) {
        const context = await browser.newContext({ viewport: { width: job.width, height: 740 }, acceptDownloads: true })
        const page = await context.newPage()
        page.setDefaultTimeout(15000)
        const errors = []
        page.on('pageerror', error => errors.push(error.message))
        try {
          await page.goto(url)
          await job.run(page, context, browser)
          assert.deepEqual(errors, [])
        } catch (error) {
          failures.push(`失敗 [${job.width}px] ${job.name}\n  ${String(error.message).split('\n').slice(0, 6).join('\n  ')}`)
        }
        await context.close()
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, os.cpus().length) }, worker))
    console.log(failures.length ? `${failures.join('\n')}\n${failures.length}件の失敗`
      : `OK: ${chosen.length}項目を幅320・375・430で確認（${mode || 'chromium'}）`)
  }
  server.close()
  await browser.close()
  process.exit(failures.length ? 1 : 0)
}
main()
