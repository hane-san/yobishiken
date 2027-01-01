"""教材データと画面のソースから、単体で動く index.html を作る。
PDFを読む画面（reader/）のために、カードのある条文の一覧 reader/card-laws.js も作る。

使い方: python3 build.py
Python 3.9 以上の標準ライブラリだけで動く。同じ入力からは、いつも同じ index.html ができる。
"""
import json
import re
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parent

# 目次と検索に使う章の名前。カードの heading には「第1章」の部分だけがある
CHAPTERS = {
    '第1章': '総則',
    '第2章': '物権',
    '第3章': '債権総論',
    '第4章': '契約各論',
    '第5章': '事務管理・不当利得・不法行為',
    '第6章': '債権の履行確保',
    '第7章': '親族',
    '第8章': '相続',
}
YEAR_FIELDS = ('year', 'question', 'purpose', 'title', 'task', 'checks', 'ids')


def read(name):
    return (ROOT / name).read_text(encoding='utf8')


def load_cards():
    return json.loads(read('cards.json'))


def load_laws():
    return json.loads(read('laws.json'))


def load_english():
    """条文の穴埋めで読み上げる英語。キーは cards.json の marks の文言（漢数字の原文のまま）。"""
    return json.loads(read('english.json'))


def english_json(cards):
    """画面の文言（算用数字）から英語を引く表。"""
    english = load_english()
    table = {arab(p): english[p] for card in cards for p in card['marks'] if p in english}
    return script_json(table)


def load_kaiji():
    """海事代理士の条文穴埋め。hane-san/kaiji-dairishi の tools/export_drill.py が書き出すので、直接直さない。"""
    return json.loads(read('kaiji.json'))


def load_kaiji_english():
    """海事代理士の空欄で読み上げる英語。キーは条文中の空欄の文言（原文のまま）。"""
    return json.loads(read('kaiji-english.json'))


def load_kaiji_plain():
    """海事代理士の文語の行を、現代の日本語に言い換えた文。キーは条文の行（原文のまま）。"""
    return json.loads(read('kaiji-plain.json'))


def script_json(value):
    """<script> の中に置く JSON。"""
    return json.dumps(value, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c')


def load_years():
    return [dict(zip(YEAR_FIELDS, line.split('|'))) for line in read('years.txt').splitlines() if line]


# ---------- 数字の表記 ----------

DIGITS = '〇一二三四五六七八九'
UNITS = {'十': 10, '百': 100, '千': 1000}


def to_number(match):
    total = current = 0
    for ch in match[0]:
        if ch in DIGITS:
            current = current * 10 + DIGITS.index(ch)
        else:
            total += (current or 1) * UNITS[ch]
            current = 0
    return str(total + current)


def arab(text):
    """条番号、期間、割合などの漢数字だけを算用数字に直す。「一部」「一方」「第三者」などは直さない。"""
    return re.sub(
        r'(?<=第)(?!三(?:者|取得者|債務者))[一二三四五六七八九十百千]+'
        r'|(?<=条の)[一二三四五六七八九十百千]+'
        r'|[一二三四五六七八九十百千]+(?=箇月|年|日|週間|時間|歳|分の|パーセント)'
        r'|(?<=分の)[一二三四五六七八九十百千]+',
        to_number, text)


# ---------- カード ----------

def split_heading(heading):
    """'<h2><small>第1章</small> 代理<span>p.13</span></h2>' を ('第1章', '代理', 'p.13') に分ける。

    テキストにない課は、頁の <span> を書かない。そのときの頁は空文字になる。
    """
    return re.fullmatch(r'<h2><small>(.+?)</small> ([^<]+)(?:<span>(.+?)</span>)?</h2>', heading).groups('')


def card_links(html, titles):
    """「#025」のような3桁の参照を、そのカードへ移動するボタンに変える。"""
    def button(match):
        before, digits, after = match.groups()
        number = int(digits)
        if number not in titles:
            raise ValueError(f'参照先のカードがない: #{digits}')
        label = escape(f'{digits} {titles[number]}')
        link = f'<button class="ref" data-id="{number}" aria-label="{label}へ移動">#{digits}</button>'
        # ボタンの前後では改行の禁則が働かないので、「）。」だけが次の行の頭に落ちないように一緒に包む
        return f'<span class="hold">{before}{link}{after}</span>' if before or after else link
    return re.sub(r'(（?)#(\d{3})(?!\d)([）。、・]*)', button, html)


def law_label(key):
    """'121_2' を '121条の2' に、'借10' を '借10条' に直す。"""
    number, _, branch = key.partition('_')
    return number + '条' + (f'の{branch}' if branch else '')


def read_text(text, prefix):
    """条文の一段落を、項や号の番号を除き、算用数字に直して返す。"""
    return arab(text[len(prefix):])


def jump_buttons(card, laws):
    """根拠になる文言から、条文のその段落へ移動するボタンを作る。"""
    out = ''
    for phrase in card['marks']:
        place = next(((key, i) for key in card['laws']
                      for i, (text, _) in enumerate(laws[key][1]) if phrase in text), None)
        if not phrase or not place:
            raise ValueError(f'#{card["id"]:03} の marks が条文にない: {phrase!r}')
        key, i = place
        paragraphs = laws[key][1]
        shown = arab(phrase)
        if shown not in read_text(paragraphs[i][0], paragraphs[i][1][0]):
            raise ValueError(f'#{card["id"]:03} の marks が、数字の途中で切れている: {phrase!r}')
        part = ''
        if sum(meta[2] == 'par' for _, meta in paragraphs) > 1:  # 項が一つだけの条は「891条5号」と書く
            part = next(meta[1] for _, meta in reversed(paragraphs[:i + 1]) if meta[2] == 'par')
        if paragraphs[i][1][2] == 'item':
            part += paragraphs[i][1][1]
        if part and '_' in key:
            part = '第' + part  # 「121条の21項」と読めてしまうのを防ぐ
        out += (f'<button class="jump" data-to="r{card["id"]}-{key}-{i}">'
                f'<b>{law_label(key)}{part}</b> <mark>{escape(shown)}</mark></button>')
    return out


def law_texts(cards, laws):
    """条文の本文。同じ条文を何枚ものカードで使うので、一度だけ書き出す。カードへは app.js が写す。"""
    used = {key for card in cards for key in card['laws']}
    out = ''
    for key, (title, paragraphs) in laws.items():
        if key not in used:
            continue
        out += f'<div class="law" data-law="{key}"><h4>{arab(title).removeprefix("民法第")}</h4>'
        for text, (prefix, label, kind) in paragraphs:
            out += (f'<p class="{kind}"><span class="orig">{escape(text)}</span>'
                    f'<span class="read"><b>{label}</b>{escape(read_text(text, prefix))}</span></p>')
        out += '</div>\n'
    return out


def article(card, laws, titles):
    number = f'{card["id"]:03}'
    refs = '・'.join(card['laws']).replace('_', 'の')
    claim = re.sub(r'\d+条(?:の\d+)?(?:第?\d+項)?(?:第?\d+号)?', r'<b>\g<0></b>', escape(card['claim']))
    facts = ''.join(f'<li><span>{escape(x)}</span></li>' for x in card['facts'])
    facts_title = escape(card.get('factTitle', '要件・確認する事実'))

    def text(value):
        return card_links(escape(value), titles)

    why = ''.join(f'<span>{text(part)}</span>' for part in card['why'].split('\n'))  # 改行ごとに段落にする
    sources = f'<div class="refs"><h3 class="cap sub">テキストの該当箇所</h3>{card["refs"]}</div>\n' if card['refs'] else ''
    notes = ''
    for part in card['note'].split('\n'):
        date, bar, gist = part.partition('｜')  # 判例は「年月日｜要旨」。年月日を太字にして見分けやすくする
        notes += f'<span><b>{text(date)}</b>　{text(gist)}</span>' if bar else f'<span>{text(part)}</span>'
    note = f'<aside class="note"><b>判例・補足</b>{notes}</aside>' if card['note'] else ''
    return f'''<article id="n{card['id']}" data-ref="{refs}"><details class="qa"><summary><span class="no">{number}　{escape(card['tag'])}</span><strong class="topic">{escape(card['title'])}</strong><span class="scene"><em>状況</em><span class="story">{escape(card['story'])}</span></span><span class="aim">{escape(card['goal'])}</span><span class="cue"><span class="show">要件を見る</span><span class="hide">閉じる</span></span></summary>
<p class="claim"><em>答案の書き出し</em><span>{claim}</span></p>
<h3 class="cap">{facts_title}</h3><ol class="facts">{facts}</ol><div class="recall"><button class="one">一つずつ確認</button><button class="reveal">すべて見る</button></div>
<h3 class="cap sub law-cap">根拠になる文言（長押しで見る・押すと条文へ）</h3><div class="jumps">{jump_buttons(card, laws)}</div>
<aside class="tip"><b>判断の分かれ目</b>{why}</aside>{note}
<details class="laws"><summary><b>関連条文</b> {refs}</summary><div class="legend"><mark>この事例の根拠</mark><button class="switch">漢数字の原文で見る</button></div><div class="texts"></div><button class="close">↑ 要件に戻る</button></details>
{sources}<div class="actions"><button class="next">次の事例へ →</button><button class="contents">目次</button><button class="fold">閉じる</button></div></details><button class="star" aria-pressed="false">☆</button></article>
'''


def card_list(cards, laws):
    titles = {c['id']: c['title'] for c in cards}
    out = ''
    section = None
    for card in cards:
        if card['section'] != section:
            section = card['section']
            chapter, name, _ = split_heading(card['heading'])
            out += '</section>' if out else ''
            out += f'<section id="{section}" data-name="{chapter} {CHAPTERS[chapter]} {name}">{card["heading"]}\n'
        out += article(card, laws, titles)
    return out + '</section>'


def contents(cards):
    """目次。章と課の見出しは cards.json の heading から作る。"""
    counts = {}
    for card in cards:
        counts[card['section'], card['heading']] = counts.get((card['section'], card['heading']), 0) + 1
    out = ''
    chapter = None
    for (section, heading), count in counts.items():
        now, name, page = split_heading(heading)
        if now != chapter:
            chapter = now
            out += f'<h3>{chapter}　{CHAPTERS[chapter]}</h3>'
        out += (f'<div class="row"><a href="#{section}">{name}<span>{count}件</span><span>{page}</span></a>'
                f'<button class="more" data-section="{section}" aria-expanded="false" aria-label="{name}の事例の題を見る"></button></div>')
    return out


# ---------- 年度別 ----------

def year_list(years, titles):
    out = ('<dialog id="years" aria-label="年度別演習">'
           '<p>過去問の論点を使った短い練習問題です。事実の一部を変え、現行法で検討します。'
           'メモはこのブラウザの中に自動で保存されます。</p>')
    for year in years:
        links = ''.join(
            f'<a target="_blank" rel="noopener" href="https://www.moj.go.jp/content/001{pdf}.pdf">{label} ↗</a>'
            for pdf, label in [(year['question'], '問題（PDF）'), (year['purpose'], '出題趣旨（PDF）')] if pdf)
        checks = ''.join(f'<li>{card_links(escape(x), titles)}</li>' for x in year['checks'].split('／'))
        related = ''.join(f'<button class="go" data-id="{i}">{int(i):03}　{escape(titles[int(i)])}</button>'
                          for i in year['ids'].split())
        name = year['year']
        out += (f'<details class="year"><summary>{name}年　{escape(year["title"])}</summary>{links}'
                f'<p>{card_links(escape(year["task"]), titles)}</p>'
                f'<textarea rows="4" aria-label="{name}年の答案構成" data-year="{name}" '
                'placeholder="請求の根拠 → 相手の反論 → 再反論 → 結論"></textarea><small role="status"></small>'
                f'<details><summary>書いた後に確認すること</summary><ul>{checks}</ul></details>'
                f'<h3 class="cap sub">関連するカード</h3>{related}</details>\n')
    return out + '<div class="bar"><button data-close autofocus>閉じる</button><b>年度別演習</b></div></dialog>'


# ---------- 組立て ----------

def build():
    cards, laws, years = load_cards(), load_laws(), load_years()
    titles = {c['id']: c['title'] for c in cards}
    if len(titles) != len(cards):
        raise ValueError('カードの id が重複している')
    page = card_links(read('page.html'), titles)
    parts = {
        'style': read('style.css').rstrip(),
        'cards': card_list(cards, laws),
        'laws': law_texts(cards, laws),
        'english': english_json(cards),
        'kaiji': script_json(load_kaiji()),
        'kaijiEnglish': script_json(load_kaiji_english()),
        'kaijiPlain': script_json(load_kaiji_plain()),
        'toc': contents(cards),
        'years': year_list(years, titles),
        'yearRange': f'{years[0]["year"]}〜{years[-1]["year"]}年',
        'app': read('app.js').rstrip(),
    }
    found = set(re.findall(r'\{\{(\w+)\}\}', page))
    if found != set(parts):
        raise ValueError(f'page.html の差込み位置が合わない: {found ^ set(parts)}')
    return re.sub(r'\{\{(\w+)\}\}', lambda m: parts[m[1]], page)


def card_laws(cards):
    keys = sorted({key for card in cards for key in card['laws']}, key=lambda k: (k.lstrip('0123456789_') != k, k))
    lines = [' '.join(keys[i:i + 20]) for i in range(0, len(keys), 20)]
    return '// カードのある条文。build.py が作るので、直接直さない\nexport default `\n' + '\n'.join(lines) + '\n`.trim().split(/\\s+/)\n'


if __name__ == '__main__':
    (ROOT / 'index.html').write_text(build(), encoding='utf8')
    (ROOT / 'reader/card-laws.js').write_text(card_laws(load_cards()), encoding='utf8')
    print(f'index.html を作成: カード{len(load_cards())}件、条文{len(load_laws())}条、年度別{len(load_years())}年分')
