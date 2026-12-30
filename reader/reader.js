// PDFを読む画面の本体。要件アプリのことは何も知らないので、このフォルダごと別のアプリへ移せる。
// PDFの表示には Mozilla の PDF.js（pdfjs/）を使う。ファイルは端末の中だけで開き、外へは送らない。

const $ = id => document.getElementById(id)
const WHOLE = { x: 0, y: 0, w: 1, h: 1 }
const AHEAD = 2          // 見えている頁の先を、何頁まで描いておくか
const KEEP = 3           // 前後何頁まで、描いた画像を残すか
const MAX_PIXELS = 9e6   // 一頁の画像の大きさの上限。大きすぎると iPhone で描けない
const REMEMBER = 40      // 読んだ位置を、何冊分まで覚えるか

export function createReader({ library, storageKey }) {
  const base = new URL(library, document.baseURI).href
  const home = $('home'), sheet = $('pages'), bar = $('bar'), seek = $('seek')
  const loading = import(base + 'pdf.js').then(pdfjs => {
    pdfjs.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.js'
    return pdfjs
  })
  loading.catch(() => {})   // 失敗は、PDFを開くときに知らせる

  let pdf = null, name = '', key = '', pages = []
  let turn = 0             // 開いた回数。別のPDFを開いたら、前のPDFのための処理をやめる
  let trim = true, margin = null, width = 0
  let place = { i: 0, f: 0 }   // 読んでいる位置。頁と、その頁の上からの割合
  let busy = null, frame = 0, saveTimer = 0, holdBar = 0
  let held = false         // 上に別の画面を重ねているか
  const listeners = []

  // ---------- 読んだ位置 ----------
  // この端末にだけ覚える。保存できない環境でも、読むことはできる

  function loadPlaces() {
    try { return JSON.parse(localStorage.getItem(storageKey)) || {} } catch { return {} }
  }
  function savePlace() {
    if (!pdf || sheet.hidden) return
    const places = loadPlaces()
    delete places[key]
    places[key] = { ...place, name }
    try { localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(Object.entries(places).slice(-REMEMBER)))) } catch {}
  }
  function showLast() {
    const last = Object.values(loadPlaces()).pop()
    $('last').hidden = !last
    if (last) $('last').textContent = `前回は「${last.name}」の${last.i + 1}頁まで。同じファイルを開くと、続きから始まります。`
  }

  // ---------- 開く・閉じる ----------

  // 書体を埋め込んでいないPDFには、文字の対応表が要る。取れなければ、文字が欠けることを知らせる
  class Parts {
    constructor(folders) { this.folders = folders }
    async fetch({ kind, filename }) {
      try {
        const response = await fetch(this.folders[kind] + filename)
        if (!response.ok) throw new Error(response.status)
        return new Uint8Array(await response.arrayBuffer())
      } catch (error) {
        if (kind === 'cMapUrl') { $('lack').hidden = false; if (!sheet.hidden) showBar() }
        throw error
      }
    }
  }

  function say(text) {
    $('message').textContent = text
    $('message').hidden = !text
  }

  async function open(file) {
    if (!file) return
    close()
    const id = turn
    say('')
    $('openText').textContent = '開いています…'
    try {
      const [pdfjs, data] = await Promise.all([loading, file.arrayBuffer()])
      const next = await pdfjs.getDocument({
        data, BinaryDataFactory: Parts,
        cMapUrl: base + 'cmaps/', cMapPacked: true, standardFontDataUrl: base + 'fonts/', wasmUrl: base + 'wasm/',
      }).promise
      const list = await Promise.all(Array.from({ length: next.numPages }, async (_, i) => {
        const page = await next.getPage(i + 1), { width: w, height: h } = page.getViewport({ scale: 1 })
        return { i, page, w, h, top: 0, height: 0, canvas: null, scale: 0, ink: null, text: null }
      }))
      const found = id === turn ? await findMargin(list, id) : null
      if (id !== turn) return void next.loadingTask.destroy()
      pdf = next; pages = list; margin = found
    } catch (error) {
      if (id !== turn) return
      console.warn(error)
      $('openText').textContent = 'PDFを開く'
      return say(error?.name === 'PasswordException' ? 'パスワード付きのPDFは開けません。パスワードを外したものを選んでください。'
        : error?.name === 'InvalidPDFException' ? 'PDFとして読めないファイルでした。別のファイルを選んでください。'
        : '開けませんでした。通信できる場所で画面を読み込み直してから、もう一度選んでください。')
    }
    name = file.name
    key = file.name + '|' + file.size
    sheet.replaceChildren(...pages.map(page => {
      page.box = document.createElement('div')
      page.box.className = 'page'
      return page.box
    }))
    home.hidden = true
    sheet.hidden = false
    document.body.classList.add('reading')
    document.querySelector('meta[name=theme-color]').content = '#ffffff'
    $('openText').textContent = 'PDFを開く'
    seek.max = pages.length
    layout(loadPlaces()[key] || { i: 0, f: 0 })
    if (!$('lack').hidden) showBar()
  }

  function close() {
    savePlace()
    turn++
    busy?.task?.cancel()
    pages.forEach(erase)
    pdf?.loadingTask.destroy()
    pdf = null; pages = []; place = { i: 0, f: 0 }
    bar.hidden = sheet.hidden = $('lack').hidden = true
    sheet.replaceChildren()
    home.hidden = false
    document.body.classList.remove('reading')
    document.querySelector('meta[name=theme-color]').content = '#17524b'
    showLast()
    scrollTo(0, 0)
  }

  // ---------- 余白 ----------

  // 文字や図がある範囲を、頁に対する割合で返す。白紙なら null
  function findInk(canvas) {
    const w = 240, h = Math.max(1, Math.round(w * canvas.height / canvas.width))
    const small = document.createElement('canvas')
    small.width = w; small.height = h
    const context = small.getContext('2d', { willReadFrequently: true })
    context.drawImage(canvas, 0, 0, w, h)
    const { data } = context.getImageData(0, 0, w, h)
    let left = w, top = h, right = -1, bottom = -1
    for (let y = 0, k = 0; y < h; y++) for (let x = 0; x < w; x++, k += 4) {
      if (data[k] > 243 && data[k + 1] > 243 && data[k + 2] > 243) continue
      if (x < left) left = x
      if (x > right) right = x
      if (y < top) top = y
      bottom = y
    }
    small.width = 0
    return right < 0 ? null : { left: left / w, top: top / h, right: (right + 1) / w, bottom: (bottom + 1) / h }
  }

  // 全体から12頁ほどを小さく描き、どの頁でも白い外側だけを余白とみなす
  async function findMargin(list, id) {
    const sizes = new Map()
    for (const page of list) {
      const size = Math.round(page.w) + 'x' + Math.round(page.h)
      sizes.set(size, [...sizes.get(size) || [], page])
    }
    const same = [...sizes.values()].sort((a, b) => b.length - a.length)[0]
    let left = 1, top = 1, right = 0, bottom = 0
    for (const page of sample(same, 12)) {
      const canvas = await paint(page, 360 / page.w)
      if (id !== turn) return null
      const ink = findInk(canvas)
      canvas.width = 0
      if (!ink) continue
      left = Math.min(left, ink.left); top = Math.min(top, ink.top)
      right = Math.max(right, ink.right); bottom = Math.max(bottom, ink.bottom)
    }
    if (right <= left) return null
    const x = Math.max(0, left - .015), y = Math.max(0, top - .012)
    return { x, y, w: Math.min(1, right + .015) - x, h: Math.min(1, bottom + .012) - y, page: same[0] }
  }
  const sample = (list, count) => {
    const n = Math.min(count, list.length)
    return Array.from({ length: n }, (_, k) => list[Math.floor((k + .5) * list.length / n)])
  }
  const cropOf = page => trim && margin && Math.abs(page.w - margin.page.w) < 2 && Math.abs(page.h - margin.page.h) < 2 ? margin : WHOLE

  // ---------- 並べる・描く ----------

  // 各頁の高さを先に決める。描く前と後で高さが変わらないので、読んでいる場所は動かない
  function layout(at) {
    width = sheet.clientWidth
    let top = 0
    for (const page of pages) {
      const crop = cropOf(page)
      page.top = top
      page.height = Math.round(width * crop.h * page.h / (crop.w * page.w))
      top += page.height
      page.box.style.height = page.height + 'px'
      if (page.canvas) fit(page)
    }
    go(at)
  }
  function go({ i, f }) {
    const page = pages[Math.min(i, pages.length - 1)]
    place = { i: page.i, f }
    scrollTo(0, Math.round(page.top + page.height * f))
    draw()
  }
  function findPlace() {
    let low = 0, high = pages.length - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (pages[middle].top <= scrollY + 1) low = middle; else high = middle - 1
    }
    return { i: low, f: Math.max(0, (scrollY - pages[low].top) / pages[low].height) }
  }
  function visiblePages() {
    const first = findPlace().i
    let last = first
    while (last < pages.length - 1 && pages[last + 1].top < scrollY + innerHeight) last++
    return pages.slice(first, last + 1)
  }

  // 余白の外にも文字や図がある頁は、切らずに全体を枠へ収める
  function fit(page) {
    const crop = cropOf(page), ink = page.ink, style = page.canvas.style, slack = .003
    const cut = crop !== WHOLE && ink && (ink.left < crop.x - slack || ink.top < crop.y - slack
      || ink.right > crop.x + crop.w + slack || ink.bottom > crop.y + crop.h + slack)
    const share = cut ? Math.min(1, page.height * page.w / (width * page.h)) : 1 / crop.w
    style.width = share * 100 + '%'
    style.left = (cut ? (1 - share) / 2 : -crop.x / crop.w) * 100 + '%'
    style.top = (cut ? 0 : -crop.y / crop.h * 100) + '%'
    page.box.classList.toggle('uncut', !!cut)
  }

  async function paint(page, scale, job) {
    const viewport = page.page.getViewport({ scale }), canvas = document.createElement('canvas')
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    const task = page.page.render({ canvas, viewport, background: '#fff' })
    if (job) job.task = task
    try { await task.promise } catch (error) { canvas.width = 0; throw error }
    return canvas
  }
  function erase(page) {
    if (!page.canvas) return
    page.canvas.width = 0   // Safari は、大きさを0にするまで画像の記憶を手放さない
    page.canvas.remove()
    page.canvas = null
  }
  const scaleFor = page => Math.min(
    width / (cropOf(page).w * page.w) * Math.min(devicePixelRatio || 1, 3),
    Math.sqrt(MAX_PIXELS / (page.w * page.h)))

  // 見えている頁、その先、一つ前の順に、一頁ずつ描く
  async function draw() {
    if (!pdf) return
    const id = turn, seen = visiblePages(), first = seen[0].i, last = seen.at(-1).i
    const list = [...seen, ...pages.slice(last + 1, last + 1 + AHEAD), ...pages.slice(Math.max(0, first - 1), first)]
    pages.forEach(page => { if (page.i < first - KEEP || page.i > last + KEEP) erase(page) })
    if (busy) {
      if (!list.includes(busy.page)) busy.task?.cancel()
      return
    }
    const page = list.find(page => !page.canvas || Math.abs(page.scale / scaleFor(page) - 1) > .02)
    if (!page) return
    const scale = scaleFor(page)
    busy = { page, task: null }
    try {
      const canvas = await paint(page, scale, busy)
      if (id === turn) {
        erase(page)
        Object.assign(page, { canvas, scale, ink: findInk(canvas) })
        fit(page)
        page.box.append(canvas)
      } else canvas.width = 0
    } catch (error) {
      if (error?.name !== 'RenderingCancelledException' && id === turn) {
        console.warn(error)
        Object.assign(page, { canvas: document.createElement('canvas'), scale })   // 描けない頁で止まらず、先へ進む
      }
    }
    busy = null
    draw()
  }

  // ---------- 帯 ----------

  const label = i => { $('number').textContent = `${i + 1} / ${pages.length}`; seek.value = i + 1 }
  function showBar() {
    keepBar()
    bar.hidden = false
    label(place.i)
    notify()
  }
  function keepBar() { holdBar = performance.now() + 300 }   // 帯の操作で動いた分では、帯を消さない
  const notify = () => listeners.forEach(listener => listener())

  sheet.addEventListener('click', () => { bar.hidden ? showBar() : bar.hidden = true })
  seek.addEventListener('input', () => { keepBar(); label(seek.value - 1); go({ i: seek.value - 1, f: 0 }) })
  seek.addEventListener('change', () => { keepBar(); notify() })
  $('trim').addEventListener('change', event => { keepBar(); trim = event.target.checked; layout(place) })
  $('close').addEventListener('click', close)
  $('other').addEventListener('click', () => $('file').click())

  // ---------- 画面の出来事 ----------

  addEventListener('scroll', () => {
    // 端末の向きが変わった直後は、幅より先に位置の数字が動く。並べ直すまで、前の位置を守る
    if (!pdf || held || sheet.hidden || sheet.clientWidth !== width) return
    place = findPlace()
    if (performance.now() > holdBar) bar.hidden = true
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw() })
    clearTimeout(saveTimer)
    saveTimer = setTimeout(savePlace, 250)
  }, { passive: true })
  new ResizeObserver(() => requestAnimationFrame(() => {
    if (pdf && !sheet.hidden && sheet.clientWidth && sheet.clientWidth !== width) layout(place)
  })).observe(sheet)
  addEventListener('pagehide', savePlace)
  document.addEventListener('visibilitychange', () => { if (document.hidden) savePlace() })
  const choose = () => { open($('file').files[0]); $('file').value = '' }
  $('file').addEventListener('change', choose)
  addEventListener('dragover', event => event.preventDefault())
  addEventListener('drop', event => { event.preventDefault(); open(event.dataTransfer.files[0]) })
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual'
  $('install').hidden = navigator.standalone !== false   // iPhone と iPad のブラウザで開いているときだけ案内する
  showLast()
  if ($('file').files.length) choose()   // 通信が遅く、この部品が届く前に選ばれていた場合

  // ---------- ほかの部品に渡すもの ----------

  // 頁の文字。空白を除き、全角の英数字を半角にそろえる
  async function textOf(i) {
    const page = pages[i]
    page.text ??= page.page.getTextContent().then(({ items }) => items.map(x => x.str || '').join('').normalize('NFKC').replace(/\s/g, ''))
    return page.text
  }
  return {
    get name() { return name },
    get turn() { return turn },
    visible: () => visiblePages().map(page => page.i),
    sample: count => sample(pages, count).map(page => page.i),
    textOf,
    // Safari では、上に重ねた画面の中で動いた分だけ、下の頁も動くことがある。重ねる間は、読んでいた位置を守る
    hold() { held = true },
    release() { held = false; if (pdf) { keepBar(); go(place) } },
    onBar: listener => listeners.push(listener),   // 帯が出たとき、帯で頁を移ったとき
  }
}
