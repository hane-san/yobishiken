"""カードと条文を、読みやすい形で表示する。cards.json を丸ごと読まずに、直す場所を探すための道具。

  python3 card.py toc                課の一覧と、各課のカード番号
  python3 card.py show 25 26         カードを表示（cards.json の行番号つき）
  python3 card.py find 詐欺 第三者   すべての語を含むカードを探す
  python3 card.py law 94 121_2 借10  条文の原文を表示（marks は、この表記から抜き出す）
  python3 card.py new                まだ使っていない id を表示
"""
import argparse
import json
import re
import unicodedata

import build


def plain(text):
    return re.sub(r'\s', '', unicodedata.normalize('NFKC', text)).lower()


def line_of(card_id):
    for number, line in enumerate(build.read('cards.json').splitlines(), 1):
        if re.fullmatch(rf'\s*"id": {card_id},?', line):
            return number


def show(card):
    chapter, name, page = build.split_heading(card['heading'])
    print(f'#{card["id"]:03} {card["title"]}　{card["tag"]}'.rstrip())
    print(f'  場所　　{chapter} {name}（section {card["section"]}{"、" + page if page else ""}）　cards.json:{line_of(card["id"])}')
    print(f'  状況　　{card["story"]}')
    print(f'  目標　　{card["goal"]}')
    print(f'  書出し　{card["claim"]}')
    print(f'  {card.get("factTitle", "要件・確認する事実")}')
    for i, fact in enumerate(card['facts'], 1):
        print(f'    {i}. {fact}')
    print('  分かれ目　' + card['why'].replace('\n', '\n　　　　　　'))
    if card['note']:
        print('  補足　　' + card['note'].replace('\n', '\n　　　　　　'))
    print(f'  条文　　{" ".join(card["laws"])}')
    print(f'  印　　　{" / ".join(card["marks"])}')
    print('  テキスト　' + re.sub(r'<[^>]+>', ' ', card['refs'].replace('</div>', '、')).strip(' 、'))
    print()


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('command', choices=['toc', 'show', 'find', 'law', 'new'])
    parser.add_argument('words', nargs='*')
    args = parser.parse_args()
    cards = build.load_cards()
    byid = {c['id']: c for c in cards}

    if args.command == 'toc':
        sections = {}
        for card in cards:
            sections.setdefault((card['section'], card['heading']), []).append(f'{card["id"]:03}')
        for (section, heading), ids in sections.items():
            chapter, name, page = build.split_heading(heading)
            print(f'{section}　{chapter} {name}（{page + "、" if page else ""}{len(ids)}件）\n    {" ".join(ids)}')
    elif args.command == 'show':
        for word in args.words:
            number = int(word.lstrip('#'))
            if number in byid:
                show(byid[number])
            else:
                print(f'#{number:03} はない')
    elif args.command == 'find':
        hits = [c for c in cards if all(plain(w) in plain(json.dumps(c, ensure_ascii=False)) for w in args.words)]
        for card in hits:
            print(f'#{card["id"]:03} {card["title"]}　―　{card["story"]}')
        print(f'{len(hits)}件')
    elif args.command == 'law':
        laws = build.load_laws()
        for word in args.words:
            key = re.sub(r'条?の', '_', word.removesuffix('条'))
            if key not in laws:
                print(f'{word} は laws.json にない')
                continue
            title, paragraphs = laws[key]
            used = [f'#{c["id"]:03}' for c in cards if key in c['laws']]
            print(f'{key}　{title}')
            for text, (_, label, _) in paragraphs:
                print(f'  [{label}] {text}')
            print(f'  使っているカード: {" ".join(used) or "なし"}\n')
    else:
        print(next(i for i in range(1, 1000) if i not in byid))


if __name__ == '__main__':
    main()
