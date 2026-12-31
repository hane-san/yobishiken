---
name: verify
description: 民法カード、条文の穴埋め、画面の変更を、実際に動かして確かめる手順。cards.json・laws.json・years.txt・english.json・kaiji で始まる JSON・page.html・style.css・app.js・build.py・reader/ を変えたあと、コミットの前、「動作確認して」「スマホで見て」「スクショ見せて」と言われたときに使う。
---

# 動かして確かめる

検査が通ることと、正しく使えることは別である。変えた所を、利用者と同じ形（スマートフォンの幅で、カードを一枚だけ開いて）で見るところまで行う。どこまで手間をかけるかは、`CLAUDE.md` の「手間のかけ方」で決める。

まず `python3 build.py` で `index.html` を作り直し、`python3 verify.py` を通す。そのあと、変えたものに合う確かめ方を選ぶ。

|変えたもの|確かめ方|
|---|---|
|カードの文章|下の「一枚を撮る」で実物を見る。`card.py show` で初めから読み直し、前後のカードを知らない人に通じるかを確かめる|
|根拠の条文、判例|`card.py law` の原文、`hanrei.py <id>` の裁判要旨と、書いた文を一つずつ照らす。`verify.py` は法解釈の誤りを見つけない|
|収録する条文|`python3 law.py check`（今の e-Gov と同じか）|
|画面、動き、組み方|途中は `node ui-test.cjs chromium 検索` のように、名前で選んだ項目だけ。最後に `node ui-test.cjs` を一度（全項目を3つの幅で、2分ほど）。見た目は `node ui-test.cjs shots <フォルダ>` の画像から、変えた画面を目で見る。直した動きの検査がなければ、`ui-test.cjs` に足す|
|PDFを読む画面 `reader/`|途中は `node ui-test.cjs chromium PDF`。最後は上と同じ|

## 一枚を撮る

`/tmp/look.cjs` などリポジトリの外に置き、リポジトリの一番上で実行する。

```js
const { chromium } = require('playwright')
const { createServer } = require('node:http'), fs = require('node:fs')
;(async () => {
  const server = createServer((_, res) => { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(fs.readFileSync('index.html')) }).listen(0, '127.0.0.1')
  await new Promise(r => server.once('listening', r))
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 375, height: 740 }, deviceScaleFactor: 2 })
  const errors = []; page.on('pageerror', e => errors.push(e.message))
  await page.goto(`http://127.0.0.1:${server.address().port}/`)
  await page.click('#n25 .qa>summary')                               // #n<id> がカード。ここで変えた所を操作する
  await page.locator('#n25').screenshot({ path: '/tmp/card25.png' })
  console.log('エラー', errors, 'はみ出し', await page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
  await browser.close(); server.close()
})()
```

## 壊しにいく

変えた所について、うまくいく使い方のほかに、困る使い方を二つ三つ試す。

- 幅320px、暗い画面、一番長いカード、条文を何段も開いた状態
- 検索（0件になる語、`#025` の形、全角と半角）、「暗記」中の操作、途中での再読込み
- 前の版で付けた☆とメモが、新しい版でも読めるか（`mp-stars`、`mp-star-dates`、`mp-year-年名`、`mp-position-v2`、`mp-kaiji-stars`、`mp-kaiji-view`、PDFの `pdf-reader-v1`）

## 報告

実行したことと見えた結果を書く。落ちたら、直す前にエラーをそのまま示す。検査のほうを緩めない。実機の Safari、読み上げ、法解釈の当否は、この手順では確かめられないので、確かめていないと書く。
