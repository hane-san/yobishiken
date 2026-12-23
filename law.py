"""e-Gov 法令 API から条文の原文を取り、laws.json に足す。条文を手で打たないための道具。

  python3 law.py add 93 108 借22    条文を足す（既にあるものは変えない）
  python3 law.py check              収録済みの条文が、今の e-Gov の原文と同じかを確かめる

キーの書き方は SPEC.md の「条文」と同じ（121_2、借10、執184、破67、登61）。
--asof 2027-01-01 のように日付を付けると、その日に施行されている版を取る。省くと今日の版になる。
インターネットを使うのは、この道具だけ。laws.e-gov.go.jp につながらない環境では動かない。
"""
import argparse
import datetime
import json
import re
import sys
import urllib.request

import build

API = 'https://laws.e-gov.go.jp/api/2/law_data/{}?asof={}'
LAWS = {
    '': ('民法', '129AC0000000089'),
    '借': ('借地借家法', '403AC0000000090'),
    '執': ('民事執行法', '354AC0000000004'),
    '破': ('破産法', '416AC0000000075'),
    '登': ('不動産登記法', '416AC0000000123'),
}


def text_of(node):
    """文字だけをつなぐ。ふりがな（Rt）と、整形のための空白は除く。"""
    if isinstance(node, str):
        return re.sub(r'\s', '', node)
    return '' if node['tag'] == 'Rt' else ''.join(map(text_of, node.get('children', [])))


def articles(node):
    """本則の条だけを順に返す。附則にも同じ番号の条があるので、附則には入らない。"""
    if isinstance(node, str) or node['tag'] in ('SupplProvision', 'TOC'):
        return
    if node['tag'] == 'Article':
        yield node
        return
    for child in node.get('children', []):
        yield from articles(child)


def part(node, tag):
    return next((c for c in node['children'] if c['tag'] == tag), None)


def convert(name, article):
    """laws.json の形 [見出し, [[原文, [項や号の接頭の文字, 表示する番号, 種類]], …]] に直す。"""
    caption = part(article, 'ArticleCaption')
    title = name + text_of(part(article, 'ArticleTitle')) + (text_of(caption) if caption else '')
    out = []
    for paragraph in (c for c in article['children'] if c['tag'] == 'Paragraph'):
        prefix = text_of(part(paragraph, 'ParagraphNum'))
        out.append([prefix + text_of(part(paragraph, 'ParagraphSentence')),
                    [prefix, paragraph['attr']['Num'] + '項', 'par']])
        for item in (c for c in paragraph['children'] if c['tag'] == 'Item'):
            prefix = text_of(part(item, 'ItemTitle'))
            body = ''.join(text_of(c) for c in item['children'] if c['tag'] != 'ItemTitle')
            out.append([prefix + body, [prefix, item['attr']['Num'].replace('_', 'の') + '号', 'item']])
    return [title, out]


def fetch(prefix, asof):
    name, law_id = LAWS[prefix]
    with urllib.request.urlopen(API.format(law_id, asof), timeout=90) as response:
        data = json.load(response)
    print(f'{name}　{data["revision_info"]["law_revision_id"]}')
    return {prefix + a['attr']['Num']: convert(name, a) for a in articles(data['law_full_text'])}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('command', choices=['add', 'check'])
    parser.add_argument('keys', nargs='*')
    parser.add_argument('--asof', default=datetime.date.today().isoformat())
    args = parser.parse_args()
    laws = build.load_laws()
    keys = [re.sub(r'条?の', '_', k.removesuffix('条')) for k in args.keys] if args.command == 'add' else list(laws)
    wrong = [k for k in keys if not re.fullmatch(r'[借執破登]?\d+(_\d+)*', k)]
    if wrong or not keys:
        sys.exit(f'キーの書き方が違う: {wrong}' if wrong else '足す条文の番号を書く')
    source = {}
    for prefix in sorted({re.match(r'\D?', k)[0] for k in keys}):
        source.update(fetch(prefix, args.asof))
    missing = [k for k in keys if k not in source]
    if args.command == 'check':
        changed = [k for k in keys if k in source and source[k] != laws[k]]
        for key in changed:
            print(f'{key}　収録と違う: {source[key][0]}')
        for key in missing:
            print(f'{key}　e-Gov にない（削除されたか、番号が変わった）')
        print(f'{len(keys)}条のうち、{len(changed) + len(missing)}条が違う')
        sys.exit(bool(changed or missing))
    if missing:
        sys.exit(f'e-Gov にない条文がある。何も足していない: {missing}')
    new = [k for k in dict.fromkeys(keys) if k not in laws]
    laws.update({k: source[k] for k in new})
    text = json.dumps(dict(sorted(laws.items())), ensure_ascii=False, indent=1)
    (build.ROOT / 'laws.json').write_text(text, encoding='utf8')
    for key in new:
        print(f'足した: {laws[key][0]}')
    print(f'{len(new)}条を足した。全部で{len(laws)}条')


if __name__ == '__main__':
    main()
