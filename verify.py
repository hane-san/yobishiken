from pathlib import Path
import json,re
root=Path(__file__).parent
s=(root/'index.html').read_text(encoding='utf8')
cards=json.loads((root/'cards.json').read_text(encoding='utf8'))
ids=re.findall(r' id="([^"]+)"',s)
assert len(ids)==len(set(ids)), 'duplicate HTML id'
assert len(cards)==s.count('<article ')
assert all(c['facts'] and c['marks'] and '条' in c['claim'] for c in cards)
for target in re.findall('data-to="([^"]+)"',s):
    assert '<mark ' in s.split('id="'+target+'"',1)[1].split('</p>',1)[0],target
for key in re.findall('data-id="(.*?)"',s):
    assert 'n'+key in ids
assert s.count('class="year"')>=10
print('OK',len(cards),'cards',s.count('data-to='),'links')
for token in ['id="resume"','mp-position-v2','id="years"']:
    assert token in s
for cls in ('facts','actions','fold','next','recall'):
    assert s.count('class="'+cls+'"')==len(cards),cls
assert sum(len(c["facts"]) for c in cards)==s.count('<li><span>')
