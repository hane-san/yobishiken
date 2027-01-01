"""教材データと index.html の検査。

使い方: python3 verify.py        （問題があれば一覧を出し、終了コード1で終わる）
法律の解釈や、出題趣旨と合っているかは検査できない。それは人が条文と判例を読んで確かめる。
"""
import re
import sys
from collections import Counter

import build

problems = []


def check(ok, where, message):
    if not ok:
        problems.append(f'{where}: {message}')


REQUIRED = ('id', 'section', 'heading', 'tag', 'title', 'story', 'goal', 'claim',
            'facts', 'why', 'note', 'refs', 'laws', 'marks')
SENTENCES = ('story', 'goal', 'claim', 'why', 'note')
WHY_PARAGRAPH = 140  # why の一段落の上限
# 要件を、一つだけ取り出しても読める文にするための検査。「〜の不存在」のような名詞止めを見つける
FACT_END = re.compile(r'(?:[うくぐすつぬぶむるただい]|ない)(?:（[^（）]+）)?$')
# 要件の欄に「〜を確認する」「〜を示す」のような作業の指示を混ぜない。答案に写せず、暗記でも答えにならない
TASK_END = re.compile(
    r'(?:示す|(?:確認|特定|確定|検討|比較|区別|計算|説明)する|比べる|並べる|分ける|論じる|決める|対応させる)(?:（[^（）]+）)?$')
CITATION = re.compile(
    r'(民法|民事執行法|借地借家法|破産法|不動産登記法|民訴法|民事訴訟法|商法|会社法|憲法|令和\d+年法律\d+号)?'
    r'(?:附則)?(\d+)条(?:の(\d+))?(?:第?(\d+)項)?')
PRECEDENT = re.compile(r'(?:最[大高]?|大)[判決][昭平令大](?:元|\d+)・\d+・\d+')
PRECEDENT_LINE = re.compile(f'^{PRECEDENT.pattern}(?:（[^（）]+）)?｜.')
LAW_PREFIX = {'民事執行法': '執', '借地借家法': '借', '破産法': '破', '不動産登記法': '登', '民法': '', None: ''}


def check_card(card, laws, ids):
    where = f'#{card.get("id", 0):03}'
    missing = [k for k in REQUIRED if k not in card]
    check(not missing, where, f'項目が足りない {missing}')
    if missing:
        return
    check(isinstance(card['id'], int) and 0 < card['id'] < 1000, where, 'id は1から999までの整数にする')
    for key in ('title', 'story', 'goal', 'claim', 'why', 'facts', 'laws', 'marks'):  # note と refs は空でもよい
        check(card[key], where, f'{key} が空')
    for key in SENTENCES:
        check('。。' not in card[key], where, f'{key} の句点が重なっている')
        check(not card[key] or card[key].endswith(('。', '）')), where, f'{key} が句点で終わっていない: …{card[key][-12:]}')
    for part in card['note'].split('\n'):  # 年月日だけでは、何を判断した判例か分からない
        check(len(PRECEDENT.findall(part)) == len(PRECEDENT_LINE.findall(part)), where,
              f'note の判例は、一件ごとに改行し「年月日｜要旨。」の形で書く: {part[:30]}')
    check('条' in card['claim'], where, 'claim に根拠の条文がない')
    for part in card['why'].split('\n'):  # 長い段落は、狭い画面では文字の壁に見える
        check(part.endswith('。'), where, f'why の段落が句点で終わっていない: …{part[-12:]}')
        check(len(part) <= WHY_PARAGRAPH, where, f'why の段落が{len(part)}字ある。改行で分けるか、文を減らす')
    check(re.match('[^。]{1,40}?は', card['claim']), where, 'claim の初めに主語（誰は）がない')
    for fact in card['facts']:
        check(FACT_END.search(fact), where, f'facts が文になっていない: {fact}')
        check(not TASK_END.search(fact), where, f'facts が事実ではなく作業の指示になっている: {fact}')
    check(len(set(card['facts'])) == len(card['facts']), where, 'facts が重複している')
    check(len(set(card['laws'])) == len(card['laws']), where, 'laws が重複している')
    for key in card['laws']:
        check(key in laws, where, f'laws.json にない条文: {key}')
    try:
        build.split_heading(card['heading'])
    except AttributeError:
        check(False, where, f'heading の形が違う: {card["heading"]}')
    texts = [card[k] for k in SENTENCES] + card['facts']
    for text in [card[k] for k in ('story', 'goal', 'claim')] + card['facts']:
        check(not re.search(r'#\d', text), where, f'カードの参照は why と note だけに書く: {text[:30]}')
    for text in texts:
        for number in re.findall(r'#(\d+)', text):
            check(len(number) == 3 and int(number) in ids, where, f'参照先のカードがない: #{number}')
        check(not re.search(r'(?<![#\d])\d{3}(?:番のカード|を参照|へ。)', text), where, f'カードの参照は #025 の形で書く: {text[:30]}')
        for name, article, branch, paragraph in CITATION.findall(text):
            prefix = LAW_PREFIX.get(name or None)
            if prefix is None:
                continue  # 収録していない法律
            key = prefix + article + (f'_{branch}' if branch else '')
            if key in laws and paragraph:
                count = sum(1 for _, meta in laws[key][1] if meta[2] == 'par')
                check(int(paragraph) <= count, where, f'{key.replace("_", "の")}条に{paragraph}項はない')
            for other in ('借', '執', '破', '登'):  # 特別法の条文は、法律名がないと民法の条文に見える
                if not name and other + key in card['laws'] and key not in card['laws']:
                    check(False, where, f'{article}条に法律名を付ける: {text[:30]}')
    # 答案に書く条文は、その場で読めるように必ず収録する
    for name, article, branch, _ in CITATION.findall(card['claim']):
        prefix = LAW_PREFIX.get(name or None)
        if prefix is not None:
            key = prefix + article + (f'_{branch}' if branch else '')
            check(key in card['laws'], where, f'claim の{name}{article}条{"の" + branch if branch else ""}が laws にない')


def check_order(cards):
    """同じ課のカードは続けて並べる。離れると、課の見出しが二つできてしまう。"""
    seen = []
    headings = {}
    for card in cards:
        if not seen or seen[-1] != card['section']:
            check(card['section'] not in seen, f'#{card["id"]:03}', f'課 {card["section"]} が二か所に分かれている')
            seen.append(card['section'])
        first = headings.setdefault(card['section'], card['heading'])
        check(first == card['heading'], f'#{card["id"]:03}', '同じ課なのに heading が違う')
        chapter = re.search(r'<small>(.+?)</small>', card['heading'])
        check(chapter and chapter[1] in build.CHAPTERS, f'#{card["id"]:03}', 'build.py の CHAPTERS にない章')


def check_years(years, ids):
    check(len(years) >= 10, 'years.txt', '年度が減っている')
    for year in years:
        where = f'years.txt {year.get("year")}年'
        check(len(year) == len(build.YEAR_FIELDS), where, '欄の数が違う')
        for i in year.get('ids', '').split():
            check(i.isdigit() and int(i) in ids, where, f'カード {i} がない')
        for key in ('question', 'purpose'):
            check(re.fullmatch(r'(\d{6})?', year[key]), where, f'{key} は6桁の数字か空欄にする')


def check_page(page, cards):
    ids = re.findall(r'\sid="([^"]+)"', page)
    repeated = [i for i, n in Counter(ids).items() if n > 1]
    check(not repeated, 'index.html', f'HTML の id が重複: {repeated[:5]}')
    known = set(ids)
    texts = {}
    for key, body in re.findall(r'<div class="law" data-law="([^"]+)">(.*?)</div>', page, re.S):
        check(key not in texts, 'index.html', f'条文が重複: {key}')
        texts[key] = re.findall(r'<span class="read"><b>[^<]*</b>(.*?)</span></p>', body)
    for key, i, phrase in re.findall(r'data-to="r\d+-([^"]+)-(\d+)"><b>[^<]*</b> <mark>(.*?)</mark>', page):
        found = key in texts and int(i) < len(texts[key]) and phrase in texts[key][int(i)]
        check(found, 'index.html', f'移動先の条文に語句がない: {key} {phrase}')
    for key in re.findall(r'data-id="(\d+)"', page):
        check(f'n{key}' in known, 'index.html', f'移動先のカードがない: {key}')
    for name in re.findall(r'data-open="([^"]+)"', page) + re.findall(r'aria-controls="([^"]+)"', page):
        check(name in known, 'index.html', f'開く先がない: {name}')
    check(page.count('<article ') == len(cards), 'index.html', 'カードの数が cards.json と違う')
    check(page.count('<li><span>') == sum(len(c['facts']) for c in cards), 'index.html', 'facts の数が cards.json と違う')
    # 利用者の記録の保存先。名前を変えると、これまでの☆とメモが読めなくなる
    for key in ("'mp-stars'", "'mp-star-dates'", "'mp-year-'", "'mp-position-v2'"):
        check(key in page, 'index.html', f'保存用のキーがない: {key}')
    check('{{' not in page, 'index.html', '差込み位置が残っている')


def check_english(cards):
    english = build.load_english()
    phrases = {p for card in cards for p in card.get('marks', [])}
    for phrase in sorted(phrases - set(english)):
        check(False, 'english.json', f'marks の英語がない: {phrase}')
    for phrase in sorted(set(english) - phrases):
        check(False, 'english.json', f'どのカードの marks にもない文言: {phrase}')
    for phrase, text in english.items():
        check(text.strip() and text.isascii(), 'english.json', f'英語は空にせず、半角の文字で書く: {phrase}')


def check_kaiji():
    """海事代理士の条文穴埋め（kaiji.json と kaiji-english.json）。条文の中身は kaiji-dairishi 側で確かめる。"""
    data, english = build.load_kaiji(), build.load_kaiji_english()
    words, total = set(), 0
    plain, old = build.load_kaiji_plain(), set()
    for subject in data['subjects']:
        check(subject['articles'], 'kaiji.json', f'条文がない科目: {subject["name"]}')
        for article in subject['articles']:
            where = f'kaiji.json {article["law"]} {article["label"]}'
            found = 0
            for label, depth, text, blanks in article['rows']:
                if re.search('[ァ-ヶ]', text) and article['law'] in ('船舶法', '船舶法施行細則', '船舶安全法'):
                    old.add(text)
                done = 0
                for start, end, *asked in blanks:          # asked は 穴埋め・○×・口述 の年度の一覧
                    check(done <= start < end <= len(text), where, f'空欄の位置がおかしい: {start}-{end}')
                    check(len(asked) == 3 and any(asked), where, f'問われ方の形がおかしい: {asked}')
                    check(all(re.fullmatch(r'H29|H30|R0[1-9]', y) for years in asked for y in years), where, f'出題年度がおかしい: {asked}')
                    words.add(text[start:end])
                    done = end
                    found += 1
            check(found, where, '空欄がない')
            total += found
    for word in sorted(words - set(english)):
        check(False, 'kaiji-english.json', f'空欄の英語がない: {word}')
    for word in sorted(set(english) - words):
        check(False, 'kaiji-english.json', f'どの空欄にもない文言: {word}')
    for text in sorted(old - set(plain)):
        check(False, 'kaiji-plain.json', f'文語の行の現代語がない: {text[:40]}')
    for text in sorted(set(plain) - old):
        check(False, 'kaiji-plain.json', f'どの条文にもない行: {text[:40]}')
    for text, modern in plain.items():
        check(modern.strip(), 'kaiji-plain.json', f'現代語が空: {text[:40]}')
    for word, text in english.items():
        check(text.strip() and text.isascii(), 'kaiji-english.json', f'英語は空にせず、半角の文字で書く: {word}')
    return total


def main():
    cards, laws, years = build.load_cards(), build.load_laws(), build.load_years()
    ids = {c.get('id') for c in cards}
    check(len(ids) == len(cards), 'cards.json', 'id が重複している')
    for card in cards:
        check_card(card, laws, ids)
    check_order(cards)
    check_years(years, ids)
    check_english(cards)
    blanks = check_kaiji()
    try:
        fresh = build.build()
    except (ValueError, KeyError, AttributeError) as error:
        check(False, 'build.py', f'組み立てられない: {error}')
    else:
        check_page(fresh, cards)
        check(not re.search(r'第\d+(?:者|取得者|債務者)', fresh), 'build.py', '「第三者」などが算用数字になっている')
        index = build.ROOT / 'index.html'
        check(index.exists() and index.read_text(encoding='utf8') == fresh,
              'index.html', 'ソースより古い。python3 build.py を実行する')
        listed = build.ROOT / 'reader/card-laws.js'
        check(listed.exists() and listed.read_text(encoding='utf8') == build.card_laws(cards),
              'reader/card-laws.js', 'cards.json より古い。python3 build.py を実行する')
    if problems:
        print('\n'.join(problems))
        print(f'\n{len(problems)}件の問題がある')
        sys.exit(1)
    print(f'OK: カード{len(cards)}件、条文{len(laws)}条、年度別{len(years)}年分、海事代理士の空欄{blanks}か所')


if __name__ == '__main__':
    main()
