function attachReturn(p){
 const law=p.closest('.laws')
 law.querySelector('.toFacts')?.remove()
 const back=document.createElement('button')
 back.className='toFacts';back.textContent='↑ 要件に戻る'
 back.onclick=()=>toFacts(p.closest('article'))
 p.after(back)
}
document.addEventListener('click',e=>{
 const jump=e.target.closest('.jump'),go=e.target.closest('.go')
 if(jump){
  const law=jump.closest('article').querySelector('.laws')
  law.open=true
  if(law.classList.contains('raw'))law.querySelector('.switch').click()
  const p=document.getElementById(jump.dataset.to)
  attachReturn(p)
  const hit=Array.from(p.querySelectorAll('mark')).find(m=>m.textContent===jump.querySelector('mark').textContent)
  ;(hit||p).scrollIntoView({block:'center'})
  p.animate([{background:'#ffedb6'},{background:'transparent'}],900)
 }
 if(go){
  document.getElementById('returnYear').hidden=false
  document.getElementById('years').close()
  favOnly=false;q.value='';findbox.hidden=true;filter()
  const card=$('#n'+go.dataset.id)
  card.querySelector('.qa').open=true
  setReturn(card);card.scrollIntoView()
 }
})
for(const t of document.querySelectorAll('[data-year]')){
 const key='mp-year-'+t.dataset.year,status=t.nextElementSibling
 try{t.value=localStorage.getItem(key)||''}catch{status.textContent='保存できない環境です'}
 t.oninput=()=>{try{localStorage.setItem(key,t.value);status.textContent='保存しました'}catch{status.textContent='保存できません。メモをコピーしてください'}}
}
