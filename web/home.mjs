import {wordmark} from './brand.mjs'
const $=s=>document.querySelector(s)
for(const l of document.querySelectorAll('.logo'))l.innerHTML=wordmark()
const modal=$('#movie'), video=modal.querySelector('video')
const hosted=location.protocol==='https:'&&/\.(netlify\.app|onrender\.com|chatgpt\.site)$/.test(location.hostname)
let localMovie,hasMediaServer=hosted
async function playDemo(){
 // Some static hosts ignore byte-range requests. Cache the clip
 // only after the first click so scrubbing still works on those hosts.
 if(!hasMediaServer&&!video.src.startsWith('blob:')){
  try{
   localMovie??=fetch('assets/checkout.mp4').then(async r=>{
    if(!r.ok)throw Error()
    return URL.createObjectURL(await r.blob())
   })
   const source=await localMovie
   if(video.src!==source)video.src=source
  }catch{localMovie=null}
 }
 if(modal.open)video.play().catch(()=>{})
}
for(const open of document.querySelectorAll('[data-watch]')){
 open.addEventListener('click',()=>{
  modal.showModal()
  playDemo()
 })
}
modal.addEventListener('close',()=>video.pause())
$('#dismiss').addEventListener('click',()=>modal.close())
modal.addEventListener('click',e=>{if(e.target===modal)modal.close()})
const steps=document.querySelectorAll('.steps button')
steps.forEach((button,index)=>button.addEventListener('click',()=>{
 steps.forEach((item,i)=>item.setAttribute('aria-pressed',String(i===index)))
 $('#invoice').textContent=index?'Paid':'Unchecked'
 $('#credits').textContent=index===2?'1':'0'
 $('#resolution').textContent=['Check the payment','One credit missing','Payment matched'][index]
}))
// A visit starts the test peers. Never wait for them to display the page or play the film.
async function warmShop(){
 const cloud=hosted
 const note=$('.opening'),movieStatus=$('#movieStatus')
 const show=()=>{
  if(!cloud||!note.hidden)return
  note.hidden=false
  movieStatus.textContent='Opening the Fiber channel…'
 }
 const delay=setTimeout(show,1200),deadline=Date.now()+180000
 while(true){
  try{
   const res=await fetch(cloud?'/healthz':'/api/config',{cache:'no-store',signal:AbortSignal.timeout(9500)})
   const state=res.ok?await res.json():{}
   if(state.ledger)hasMediaServer=true
   if(state.status==='ready'||(!cloud&&state.ledger&&['ready','starting'].includes(state.lab))){
    clearTimeout(delay)
    if(cloud){
     if(!note.hidden)note.querySelector('span').textContent='Fiber is ready.'
     movieStatus.innerHTML='Fiber is ready. <a href="app.html#lab">Try checkout →</a>'
    }
    return
   }
  }catch{}
  if(!cloud||Date.now()>=deadline)break
  show()
  await new Promise(done=>setTimeout(done,4200))
 }
 clearTimeout(delay)
 if(!cloud)$('.start').firstChild.textContent='Try the demo '
 else{
  note.querySelector('span').textContent='Live checkout is taking longer than usual.'
  movieStatus.innerHTML='<a href="app.html?demo=1">Explore 96 practice orders →</a>'
 }
}
if(['http:','https:'].includes(location.protocol))warmShop()
else $('.start').firstChild.textContent='Try the demo '

// A set of original security-print curves. The loops interpolate across
// two eccentric orbits, like the fine engraving around a paper certificate.
function engraving(){
 let curves=''
 for(let i=0;i<108;i++){
  const t=i/107
  curves+=`<ellipse cx="${380+t*31}" cy="${389+t*19}" rx="${239+116*t}" ry="${365-87*t}" transform="rotate(${-69+175*t} 400 400)"/>`
 }
 $('.guilloche').innerHTML=`<g stroke="currentColor" stroke-width=".94" fill="none" opacity=".68">${curves}</g>`
}
engraving()
async function ticket(){
 const paper=$('#paper'),g=paper.getContext('2d')
 const s=document.createElement('canvas'),p=s.getContext('2d',{willReadFrequently:true})
 const w=362,h=541
 s.width=w*3;s.height=h*3;p.scale(3,3)
 await Promise.all([document.fonts.load('650 28px DM'),document.fonts.load('400 18px Plex')])
 let seed=137966
 const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
 const ink='#202320'
 p.beginPath()
 for(let i=0;i<=56;i++)p.lineTo(i*w/56,i%2?6.7:rand()*1.5)
 for(let i=56;i>=0;i--)p.lineTo(i*w/56,h-(i%2?5+rand()*2.8:rand()*2))
 p.closePath();p.clip()
 p.fillStyle='#fffdf2';p.fillRect(0,0,w,h)
 const text=(v,x,y,size=15,align='left',font='Plex',weight=400,color=ink)=>{
  p.fillStyle=color;p.textAlign=align;p.font=weight+' '+size+'px '+font;p.fillText(v,x,y)
 }
 const rule=y=>{
  p.beginPath();p.lineWidth=1.25;p.setLineDash([5,3]);p.moveTo(27,y);p.lineTo(w-27,y);p.strokeStyle=ink;p.stroke()
 }
 const logo=new Image()
 logo.src='assets/wordmark.svg'
 await logo.decode()
 p.drawImage(logo,26,32,147,29.54)
 text('№ 1084',w-28,54,15,'right')
 rule(82)
 text('ORDER',27,116)
 text('PO-1084',w-27,116,16,'right')
 text('NETWORK',27,144)
 text('Fiber Devnet',w-27,144,16,'right')
 rule(170)
 text('TOTAL',27,206)
 p.letterSpacing='-3px'
 text('1,250.00',24,265,63,'left','DM',700)
 p.letterSpacing='-.8px'
 text('CKB',w-26,263,24,'right','DM',600)
 p.letterSpacing='0px';rule(294)
 p.save();p.translate(181,367);p.rotate(-.214)
 const stamp='#e44c2a'
 p.setLineDash([]);p.strokeStyle=stamp;p.lineWidth=5
 p.beginPath();p.roundRect(-111,-43,222,86,6);p.stroke()
 p.lineWidth=1.5;p.strokeRect(-105,-37,210,74)
 p.letterSpacing='2px'
 text('PAID',0,25,76,'center','DM',960,stamp)
 for(let i=0;i<10500;i++){
  p.fillStyle='rgba(255,253,242,'+(.1+rand()*.9)+')'
  p.fillRect(-115+rand()*230,-46+rand()*92,rand()**4*2.7+.15,rand()**2*1.8+.1)
 }
 p.restore()
 rule(441)
 p.fillStyle=ink
 for(let x=39;x<323;){
  const width=(1+Math.floor(rand()**1.6*4))*1.18
  p.fillRect(x,460,width,34);x+=width+(rand()>.53?1.1:2.4)
 }
 text('F I B E R    /    P O – 1 0 8 4',w/2,516,11,'center')
 const bytes=p.getImageData(0,0,s.width,s.height)
 for(let i=0;i<bytes.data.length;i+=4){
  const n=(rand()-.5)*25
  for(let j=0;j<3;j++)bytes.data[i+j]+=n
 }
 p.putImageData(bytes,0,0)
 // Roll the paper into a shallow S. Each strip gets a different falloff
 // and projected width. Render both the contact and ambient shadows.
 const layer=document.createElement('canvas');layer.width=paper.width;layer.height=paper.height
 const c=layer.getContext('2d')
 c.translate(720,805);c.rotate(.213);c.scale(2.42,2.42)
 let y=-h/2+9
 for(let i=0;i<s.height;i++){
  const t=i/s.height
  const dx=15*Math.cos(6.6*t+.65)-8*Math.cos(10*t+.1)-6
  const slope=.36*Math.sin(t*6+2.2)+.33*Math.cos(t*10-.24)
  const wide=w*(1.007-.048*Math.sin(t*6+.22))
  const dy=Math.cos(slope)/3
  c.drawImage(s,0,i,s.width,1,dx-wide/2,y,wide,dy+.48)
  y+=dy
 }
 c.globalCompositeOperation='source-atop'
 const light=c.createLinearGradient(3,-h/2,-24,h/2)
 for(const [v,color] of [[0,'#60594230'],[.09,'#fffdef14'],[.2,'#6557450f'],[.36,'#3a382d45'],[.53,'#b7a9961c'],[.66,'#fffff810'],[.84,'#d0c5aa1a'],[.96,'#382e2139'],[1,'#2823114d']])light.addColorStop(v,color)
 c.fillStyle=light;c.fillRect(-300,-300,600,600)
 const edge=c.createLinearGradient(-198,0,195,0)
 for(const [v,color] of [[0,'#4f443819'],[.36,'#fffef600'],[.94,'#3f342308'],[1,'#fffde756']])edge.addColorStop(v,color)
 c.fillStyle=edge;c.fillRect(-300,-300,600,600)
 g.shadowColor='#0a432e65';g.shadowBlur=96;g.shadowOffsetX=30;g.shadowOffsetY=78;g.drawImage(layer,0,0)
 g.shadowColor='#0429183b';g.shadowBlur=26;g.shadowOffsetX=9;g.shadowOffsetY=26;g.drawImage(layer,0,0)
 paper.dataset.ready='1'
}
ticket()
