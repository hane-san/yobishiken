// Read position is relative to a card or an individual law paragraph.
const resume=$('#resume'),yearsPanel=$('#years'),storageKey='mp-position-v2'
const visible=()=>cards.filter(c=>!c.hidden)
let prior,active=false,timer,yearCard=null
try{prior=JSON.parse(localStorage.getItem(storageKey))}catch{}
function setReturn(card){
 yearCard=card
 document.querySelector('.yearLink')?.remove()
 const btn=document.createElement('button')
 btn.textContent='← 年度別に戻る';btn.className='yearLink'
 btn.onclick=()=>yearsPanel.showModal()
 card.prepend(btn)
}
function toFacts(a){
 a.querySelector('.laws').open=false
 a.querySelector('h5').scrollIntoView({block:'start'})
}
function reveal(a,n){
 const items=a.querySelectorAll('.facts li')
 items.forEach((li,i)=>li.classList.toggle('seen',i<n))
 a.classList.toggle('ready',n>=items.length)
 a.querySelector('.one').textContent=n?'次を確認　'+n+'/'+items.length:'一つずつ確認'
}
function moveTo(card){
 const summary=card.querySelector('summary')
 summary.focus({preventScroll:true})
 card.scrollIntoView()
}
function updateNext(){
 const last=visible().at(-1)
 document.querySelectorAll('.last').forEach(el=>{el.classList.remove('last');el.textContent='次の事例へ →'})
 if(last){const next=last.querySelector('.next');next.classList.add('last');next.textContent='先頭へ ↑'}
}
updateNext()
new MutationObserver(updateNext).observe(document.querySelector('main'),{subtree:true,attributes:true,attributeFilter:['hidden']})
document.addEventListener('click',ev=>{
 const target=ev.target,a=target.closest('article')
 if(!a)return
 const qa=a.querySelector('.qa'),law=a.querySelector('.laws')
 if(target.closest('.contents')){toc.showModal();return}
 if(target.closest('.one'))reveal(a,a.querySelectorAll('.seen').length+1)
 if(target.closest('.reveal'))reveal(a,Infinity)
 if(target.closest('.fold,.next')){
  const list=visible(),to=target.closest('.next')?list[list.indexOf(a)+1]:a
  qa.open=false;law.open=false
  if(to)moveTo(to);else scrollTo(0,0)
 }
 if(target.closest('.qa>summary')){
  if(qa.open){law.open=false}
  else{
   reveal(a,0)
   requestAnimationFrame(()=>{
    if(qa.open&&a.querySelector('h3').getBoundingClientRect().bottom>innerHeight-32)
      a.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
   })
  }
 }
})
$('#blind').addEventListener('click',()=>all('article.ready,article:has(.seen)').forEach(a=>reveal(a,0)))
function savePlace(){
 if(!active)return
 const line=innerHeight*.46, rect=el=>el.getBoundingClientRect()
 const list=visible(),a=list.find(x=>rect(x).bottom>line)||list.at(-1)
 if(!a)return
 const law=a.querySelector('.laws'),qa=a.querySelector('.qa')
 if(scrollY<5&&!qa.open&&!yearsPanel.open&&!q.value&&!favOnly)return
 const para=law.open&&Array.from(law.querySelectorAll('p')).find(x=>rect(x).bottom>line&&rect(x).top<innerHeight)
 const y=yearsPanel.open||yearCard?Array.from(yearsPanel.querySelectorAll('details[open]')).map(x=>Array.from(yearsPanel.querySelectorAll('details')).indexOf(x)):[]
 const state={id:a.id,offset:Math.round(-rect(para||a).top),para:para?.id,opened:qa.open,law:law.open,raw:law.classList.contains('raw'),seen:a.querySelectorAll('.seen').length,blind:document.body.classList.contains('blind'),query:q.value,fav:favOnly,allOpen:!quiz,yearCard:yearCard?.id,years:y,dialog:yearsPanel.open,ys:yearsPanel.scrollTop}
 try{localStorage.setItem(storageKey,JSON.stringify(state));if(scrollY>innerHeight||yearsPanel.open){prior=state;showResume()}}catch{}
}
function showResume(){
 const a=prior&&document.getElementById(prior.id)
 if(!a)return
 const title=prior.dialog?'年度別演習':a.querySelector('label').innerText.trim().slice(0,3)+'　'+(prior.blind?'暗記練習':a.querySelector('.topic').textContent)
 const text='続きから　'+title+'　→'
 if(text!==resume.textContent)resume.textContent=text
 resume.hidden=false
}
function restore(){
 const s=prior,a=document.getElementById(s.id)
 if(!a)return
 clearTimeout(timer)
 q.value=s.query||'';findbox.hidden=!q.value;favOnly=!!s.fav;filter()
 if(a.hidden){favOnly=false;q.value='';findbox.hidden=true;filter()}
 if(document.body.classList.contains('blind')!==!!s.blind)$('#blind').click()
 if(quiz===!!s.allOpen)quizBtn.click()
 const l=a.querySelector('.laws')
 a.querySelector('.qa').open=s.opened;l.open=s.law
 if(l.classList.contains('raw')!==s.raw)l.querySelector('.switch').click()
 reveal(a,s.seen||0)
 const origin=document.getElementById(s.yearCard)
 if(origin){setReturn(origin);$('#returnYear').hidden=false}
 const anchor=document.getElementById(s.para)||a
 const dy=Math.max(-innerHeight*.6,Math.min(s.offset,anchor.offsetHeight-24))
 if(anchor!==a)attachReturn(anchor)
 scrollTo(0,scrollY+anchor.getBoundingClientRect().top+dy)
 const details=yearsPanel.querySelectorAll('details')
 details.forEach((d,i)=>d.open=s.years.includes(i))
 if(s.dialog){yearsPanel.showModal();yearsPanel.scrollTop=s.ys}
 active=true
}
function schedule(){
 active=true;clearTimeout(timer);timer=setTimeout(savePlace,200)
}
if('scrollRestoration' in history)history.scrollRestoration='manual'
resume.onclick=restore
showResume()
for(const event of ['scroll','click','input'])addEventListener(event,schedule,{passive:true})
yearsPanel.addEventListener('scroll',schedule,{passive:true})
addEventListener('pagehide',savePlace)
document.addEventListener('visibilitychange',()=>{if(document.hidden)savePlace()})
