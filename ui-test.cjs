// index.html を本物のブラウザで動かし、学習に使う操作を一通り確かめる。
//   node ui-test.cjs              Chromium で実行
//   node ui-test.cjs webkit       Safari と同じ系統の WebKit で実行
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
    for (const id of ['', 'toc', 'years', 'guide']) {
      const weak = await page.evaluate(id => {
        const panel = id && document.getElementById(id)
        if (panel) { panel.querySelectorAll('details').forEach(d => d.open = true); panel.showModal() }
        const rgb = color => color.match(/[\d.]+/g).map(Number)
        const light = color => rgb(color).slice(0, 3).map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
          .reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0)
        const ground = el => { for (; el; el = el.parentElement) { const c = getComputedStyle(el).backgroundColor; if (rgb(c)[3] !== 0) return c } return 'rgb(255,255,255)' }
        const found = new Set()
        for (const el of (panel || document.body).querySelectorAll(panel ? '*' : 'header *,nav *,.banner,.banner *,h2,h2 *,#n1 *,#n2 *')) {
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
  await page.click('#blind')
  await page.click('#n1 .qa>summary')
  await page.click('#n1 .one')
  await shot('04-recall')
  await page.click('#blind')
  await search(page, '詐欺 第三者')
  await shot('05-search')
  await page.click('#search')
  for (const [i, id] of ['toc', 'years', 'guide'].entries()) {
    await page.locator(`[data-open=${id}]`).first().click()
    await shot(`0${6 + i}-${id}`)
    await page.click(`#${id} [data-close]`)
  }
  await page.close()
  console.log(`画像を ${dir} に保存した`)
}

async function main() {
  const mode = process.argv[2]
  const browser = await playwright[mode === 'webkit' ? 'webkit' : 'chromium'].launch()
  // localStorage とダウンロードを実際の公開時と同じ条件で使うため、file:// ではなく http で開く
  const server = http.createServer((_, res) => { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(html) })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${server.address().port}/`
  const failures = []
  if (mode === 'shots') {
    await shoot(browser, url, process.argv[3] || 'shots')
  } else {
    // 項目どうしは独立しているので、いくつか並べて実行する
    const queue = [320, 375, 430].flatMap(width => tests.map(([name, run]) => ({ width, name, run })))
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
      : `OK: ${tests.length}項目を幅320・375・430で確認（${mode || 'chromium'}）`)
  }
  server.close()
  await browser.close()
  process.exit(failures.length ? 1 : 0)
}
main()
