"""Build a self-contained revision app. Run with Python 3.9+."""
import re,json
from pathlib import Path
from html import escape as e
root=Path(__file__).resolve().parent
def read(path):return (root/path).read_text(encoding='utf8')
cards=json.loads(read('cards.json'))
laws=json.loads(read('laws.json'))
byid={a['id']:a for a in cards}
assert len(cards)==len(byid)
nums='〇一二三四五六七八九'
def number(m):
 v=m[0];a=c=0
 for x in v:
  if x in nums:c=c*10+nums.index(x)
  else:a+=(c or 1)*{'十':10,'百':100,'千':1000}[x];c=0
 return str(a+c)
def arab(v):
 return re.sub(r'(?<=第)[一二三四五六七八九十百千]+|(?<=条の)[一二三四五六七八九十百千]+|[一二三四五六七八九十百千]+(?=箇月|年|日|週間|時間|歳|分の|パーセント)|(?<=分の)[一二三四五六七八九十百千]+',number,v)
def statute(d):
    keys=d['laws']
    loc={}
    links=[]
    for x in d['marks']:
        match=next(((k,i) for k in keys for i,(v,_) in enumerate(laws[k][1]) if x in v),None)
        if not match or not x:raise ValueError((d['id'],x))
        k,i=match
        loc.setdefault(match,[]).append(x)
        ref=k.replace('_','条の')+('条' if '_' not in k else '')
        part=next((u[1] for _,u in reversed(laws[k][1][:i+1]) if u[2]=='par'),'')
        if laws[k][1][i][1][2]=='item':part+=laws[k][1][i][1][1]
        if len(laws[k][1])==1:part=''
        links.append(f'<button class="jump" data-to="r{d["id"]}-{k}-{i}"><b>{ref}{part}</b> <mark class="c3">{e(arab(x))}</mark></button>')
    body=''
    for k in keys:
        title,parts=laws[k]
        body+=f'<div class="law"><h4>{arab(title).removeprefix("民法第")}</h4>'
        for i,(v,(prefix,num,kind)) in enumerate(parts):
            raw=e(v)
            val=e(v[len(prefix):])
            if (k,i) in loc:
                for x in loc[k,i]:
                    val=val.replace(e(x),f'<mark class="c3">{e(x)}</mark>',1)
            body+=f'<p class="{kind}" id="r{d["id"]}-{k}-{i}"><span class="orig">{raw}</span><span class="read"><b>{num}</b>{arab(val)}</span></p>'
        body+='</div>'
    return ''.join(links),body
def article(d):
    jumps,body=statute(d)
    ref='・'.join(d['laws']).replace('_','の')
    claim=re.sub(r'\d+条(?:の\d+)?(?:第?\d+項)?(?:第?\d+号)?',r'<b>\g<0></b>',e(d['claim']))
    facts=''.join(f'<li><span>{e(x)}</span></li>' for x in d['facts'])
    factTitle=e(d.get('factTitle','要件・確認する事実'))
    return f'''<article id="n{d['id']}" data-ref="{ref}"><details class="qa"><summary><label>{d['id']:03}　{e(d['tag'])}</label><strong class="topic">{e(d['title'])}</strong><span class="scene"><em>状況</em>{e(d['story'])}<span class="aim">{e(d['goal'])}</span></span><span class="cue"><span class="show">要件を見る　⌄</span><span class="hide">閉じる　⌃</span></span></summary>
<h3><em>答案の書き出し</em>{claim}</h3><h5>{factTitle}</h5><ol class="facts">{facts}</ol><div class="recall"><button class="one">一つずつ確認</button><button class="reveal">すべて見る</button></div><div class="jumps">{jumps}</div>
<aside class="tip"><b>判断の分かれ目</b>{e(d['why'])}</aside><aside>{e(d['note'])}</aside>
<details class="laws"><summary><b>関連条文</b> {ref}</summary><div class="legend"><mark class="c3">この事例の根拠</mark><button class="switch">原文</button></div>{body}<button class="close">↑ 要件に戻る</button></details><div class="refs">{d['refs']}</div>
<div class="actions"><button class="fold">閉じる ⌃</button><button class="contents">目次</button><button class="next">次の事例へ →</button></div></details><button class="star" aria-label="復習に追加">☆</button></article>'''
def main():
    out=''
    prev=None
    for d in cards:
        if prev!=d['section']:
            prev=d['section']
            name=re.sub('<[^>]+>','',d['heading'].split('</small>')[1].split('<span>')[0]).strip()
            if out:out+='</section>'
            out+=f'<section id="{prev}" data-name="{name}">'+d['heading']
        out+=article(d)
    return out+'</section>'
def years():
    out='<dialog id="years"><div class="bar"><b>民法｜年度別演習</b><button onclick="years.close()">閉じる</button></div><p>過去問の論点を使った短い練習問題。事実を一部変更し、現行法で検討します。メモはこのブラウザ内に保存されます。</p>'
    for line in read('years.txt').splitlines():
        y,q,a,title,task,check,ids=line.split('|')
        links=''.join(f'<a target="_blank" rel="noopener" href="https://www.moj.go.jp/content/001{pdf}.pdf">{label} ↗</a>' for pdf,label in [(q,'問題'),(a,'出題趣旨')] if pdf)
        buttons=''.join(f'<button class="go" data-id="{i}">{int(i):03}　{e(byid[int(i)]["title"])}</button>' for i in ids.split())
        out+=f'''<details class="year"><summary>{y}年　{e(title)}</summary>{links}<p>{e(task)}</p><textarea rows="4" aria-label="{y}年の答案構成" data-year="{y}" placeholder="請求の根拠 → 相手の反論 → 再反論 → 結論"></textarea><small></small>
<details><summary>書いた後に確認</summary><ul>'''+''.join('<li>'+e(t)+'</li>' for t in check.split('／'))+'</ul></details>'+buttons+'</details>'
    return out+'</dialog>'
s=read('page.html')
for name,value in [('cards',main()),('years',years()),('js',read('study.js')),('session',read('session.js')),('style',read('study.css'))]:
    assert '{{'+name+'}}' in s
    s=s.replace('{{'+name+'}}',value)
(root/'index.html').write_text(s,encoding='utf8')
print(len(cards),'cards',len(laws),'articles',len(read('years.txt').splitlines()),'years')
