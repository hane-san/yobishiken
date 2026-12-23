"""裁判所の「裁判例検索」から、最高裁の判例の裁判要旨を取って表示する。判例を記憶で書かないための道具。

  python3 hanrei.py 170 177               カードの note にある判例の要旨を、カードの文と並べて出す
  python3 hanrei.py 昭40・6・18            その日の判例を全部出す（刑事を除く）
  python3 hanrei.py 昭40・6・18 無権代理   判示事項と要旨に語を含むものだけを出す

表示するだけで、ファイルは変えない。検索には一日分で30秒ほどかかる。
大審院の判例は、裁判例検索に載っていない。www.courts.go.jp につながらない環境では動かない。
"""
import concurrent.futures
import html
import re
import sys
import urllib.parse
import urllib.request

import build

SITE = 'https://www.courts.go.jp/hanrei/'
ERAS = {'昭': '昭和', '平': '平成', '令': '令和'}
DATE = re.compile(r'([昭平令])(?:和|成)?(元|\d+)[・.年](\d+)[・.月](\d+)')
CRIMINAL = re.compile(r'\([あきさしすせつみめもゆれ]\)')  # 刑事事件の符号


def fetch(url):
    with urllib.request.urlopen(url, timeout=120) as response:
        page = re.sub(r'<(script|style).*?</\1>', '', response.read().decode('utf8'), flags=re.S)
    return page


def between(text, start, *ends):
    text = text.partition(start)[2]
    for end in ends:
        text = text.partition(end)[0]
    return text.strip()


def detail(number):
    """一件の事件番号、法廷と裁判の種別、判示事項、裁判要旨、頁の URL。"""
    url = f'{SITE}{number}/detail2/index.html'
    text = re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', fetch(url))))
    text = '事件番号' + text.partition('事件番号')[2]
    return {'case': between(text, '事件番号', '事件名'),
            'court': between(text, '法廷名', '裁判種別') + between(text, '裁判種別', '結果'),
            'points': between(text, '判示事項', '裁判要旨'),
            'gist': between(text, '裁判要旨', '参照法条', '全文 '), 'url': url}


def search(date):
    era, year, month, day = date
    query = urllib.parse.urlencode({
        'courtCaseType': '1', 'filter[judgeDateMode]': '1', 'filter[judgeGengoFrom]': ERAS[era],
        'filter[judgeYearFrom]': '1' if year == '元' else year, 'filter[judgeMonthFrom]': month, 'filter[judgeDayFrom]': day})
    numbers = dict.fromkeys(re.findall(r'(\d+)/detail2/', fetch(f'{SITE}search2/index.html?{query}')))
    return [case for case in map(detail, numbers) if not CRIMINAL.search(case['case'])]


def words(text):
    """漢字を含む二文字のつながり。カードの文と要旨が、どれだけ重なるかを比べる。"""
    return {text[i:i + 2] for i in range(len(text) - 1) if re.fullmatch(r'[一-龥][ぁ-ん一-龥]', text[i:i + 2])}


def show(case):
    print(f'  {case["court"]}　{case["case"]}　{case["url"]}')
    print(f'    判示事項　{case["points"]}\n    裁判要旨　{case["gist"] or "（載っていない。全文を読む）"}')


def main():
    args = sys.argv[1:]
    if not args:
        sys.exit(__doc__)
    jobs = []  # [年月日, 見出し, 選び方]
    if DATE.fullmatch(args[0]):
        jobs.append([DATE.fullmatch(args[0]).groups(), args[0],
                     lambda cases: [c for c in cases if all(w in c['points'] + c['gist'] for w in args[1:])]])
    elif all(re.fullmatch(r'#?\d+', x) for x in args):
        cards = {c['id']: c for c in build.load_cards()}
        for card in (cards[int(x.lstrip('#'))] for x in args):
            known = words(''.join([card['title'], card['story'], card['why'], card['note'], *card['facts']]))
            for part in filter(DATE.search, card['note'].split('\n')):
                jobs.append([DATE.search(part).groups(), f'#{card["id"]:03} {part}',
                             lambda cases, known=known: sorted(
                                 cases, key=lambda c: -len(words(c['points'] + c['gist']) & known))[:1]])
    else:
        sys.exit(__doc__)
    if not jobs:
        sys.exit('note に、昭和・平成・令和の判例の年月日がない')
    with concurrent.futures.ThreadPoolExecutor(5) as pool:
        for (_, title, choose), cases in zip(jobs, pool.map(search, [job[0] for job in jobs])):
            print(f'\n{title}')
            for case in choose(cases):
                show(case)
            if not choose(cases):
                print('  見つからない。年月日を確かめる（大審院の判例は載っていない）')


if __name__ == '__main__':
    main()
