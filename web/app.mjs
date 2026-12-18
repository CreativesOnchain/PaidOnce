import {icon as I,drawFiber,identity} from './art.mjs'
import {reconcile, readBatch, statement, markCredit, overlap, labels, networks, ckb} from './ledger.mjs'

import {wordmark} from './brand.mjs'
import {shopView,orderStatus} from './shop.mjs'
let interrupt=true,serverMode=false,writing=false
const $=q=>document.querySelector(q), root=$('#app'), modal=$('#modal')
const params=new URLSearchParams(location.search),practice=params.has('demo')
const cloudHost=location.protocol==='https:'&&/\.(netlify\.app|onrender\.com|chatgpt\.site)$/.test(location.hostname)
const key=practice?'paidonce.simulation.v1':'paidonce.v1',now=()=>new Date().toISOString()
let exercises=[],connecting=false,paused=false,monitoring=false
const esc=v=>String(v??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]))
const fmt=(ts,time=false)=>ts?new Date(ts).toLocaleString('en-US',{month:'short',day:'numeric',year:'numeric',...(time?{hour:'numeric',minute:'2-digit',second:'2-digit',timeZoneName:'short'}:{})}):'Time unavailable'
const stamp=s=>esc(fmt(s,true))
const id=()=>crypto.randomUUID()
let db,seed,active,report,config={},view='overview',search='',tab='all',sort='',dir=1,page=1,filters={},focused='',draft,toastTimer,sourceBtn
let persistent=true, sequence=[], lastFind=0,saleBusy=false
try{document.documentElement.dataset.theme=localStorage.getItem('po-theme')==='light'?'light':'dark'}catch{}
const size=10
const pages={overview:['Overview','grid'],review:['Review queue','review'],batches:['Batches','layers'],activity:['Activity log','history'],lab:['Test checkout','bag'],guide:['Help & guides','book']}
const role=b=>b.kind==='simulation'?'Simulation':b.kind==='sample'?'Recorded demo':b.shop?'Test shop':b.kind==='lab'?'Old demo':'CSV import'
const origin=b=>b.kind==='simulation'?'Recorded Fiber devnet invoices with simulated store and sender reports':b.kind==='sample'?'Recorded devnet invoices · Fictional store ledger':b.shop?'Offset Press test shop on the Fiber devnet':b.kind==='lab'?'Archived test checkout':'Orders from a CSV file'
const reset=()=>{search='';filters={};tab='all';page=1;sort='';dir=1}
const btn=(action,label,style='btn',extra='')=>`<button type="button" class="${style}" data-do="${action}" ${extra}>${label}</button>`
const tool=(action,ico,label,extra='')=>btn(action,I(ico),'tool',`title="${label}" aria-label="${label}" ${extra}`)
const closeBtn=()=>tool('close','close','Close dialog')

const finding={ok:'Matched',missing:'Missing credit',twice:'Paid twice',held:'On hold',wait:'Awaiting payment',short:'Wrong amount',over:'Double credit',unbacked:'Credit at risk',closed:'Closed unpaid',unknown:'Missing proof',conflict:'Conflicting records',shared:'Hash reused',race:'Open retry'}
const pill=(status,text=labels[status],ico)=>`<span class="pill ${status}">${I(ico||({review:'alert',matched:'check',pending:'clock'})[status],14)}${esc(text)}</span>`
const short=h=>h?h.slice(0,10)+'…'+h.slice(-7):'No payment hash'
const avatar=o=>identity(o.customer||o.id)
const hashBtn=h=>h?`<div class="hash"><code title="${esc(h)}">${esc(short(h))}</code>${tool('copy','copy','Copy payment hash','data-hash="'+esc(h)+'"')}</div>`:'No hash supplied'
const navTitle={overview:'Overview',review:'Review',batches:'Batches',activity:'Activity',lab:'Checkout',guide:'Guides'}
const navigate=(k)=>btn('view',I(pages[k][1],17)+`<span>${navTitle[k]}${k==='review'?'<span class="wide"> queue</span>':''}</span>`+(k==='review'&&report.counts.review?`<b class="badge">${report.counts.review}</b>`:'')+(k==='lab'&&config.lab==='ready'?'<i class="ready" title="Devnet connected"></i>':''),'nav'+(view===k?' current':''),`data-view="${k}" aria-label="${pages[k][0]}" title="${pages[k][0]}" ${view===k?'aria-current="page"':''}`)
const heading=(title,desc,actions='')=>`<div class="heading"><div><h1>${title}</h1><div class="sub">${desc}</div></div><div class="actions">${actions}</div></div>`
const newBatch=()=>btn('new',I('plus',17)+'<span>New batch</span>','btn primary','aria-label="New batch"')
const exports=()=>btn('export',I('download',16)+'<span>Export</span>','btn export','aria-label="Export report" title="Export report"')
const choose=()=>btn('choose',I('layers',15)+`<span>${esc(active.name)}</span>`+I('down',14),'batchpick','title="Switch batch"')
const currentTheme=()=>document.documentElement.dataset.theme==='light'
function shell(){
 const source=view==='lab'?(config.ledger&&config.lab==='ready'?'Test shop':'Demo'):role(active)
 return `<div class="layout">
 <header class="top"><div class="bar">
   <a class="brand" aria-label="PaidOnce home" href="./">${wordmark()}</a>
   <nav aria-label="Workspace">${['overview','review','batches','activity','lab'].map(navigate).join('')}</nav>
   <div class="corner">
    ${btn('source',`<span class="network">${I('fiber',19)}Fiber ${view==='lab'?'Devnet':networks[active.network]}</span><span class="source">${source}</span>`,'sourcebtn','title="View evidence source"')}
    <i class="vline"></i>
    ${tool('theme',currentTheme()?'moon':'sun','Switch to '+(currentTheme()?'dark':'light')+' theme')}
    ${tool('guide','help','Help and guides')}
    ${tool('storage','settings','Settings')}
   </div>
 </div></header>
 <main class="content view-${view}">
  ${practice?`<aside class="practice"><div><b>Practice ledger</b><span>96 orders across 3 simulated shops. Changes stay in this browser.</span></div>${btn('restartDemo','Reset practice','link')}<a href="app.html#lab">Live checkout</a></aside>`:''}
  ${persistent?'':'<p class="notice">Storage is unavailable. Export your work before leaving this page.</p>'}
  ${({overview:overview,review:reviewView,batches:batchesView,activity:activityView,lab:labView,guide:guideView})[view]()}
 </main></div>`
}
function render(){
  if(connecting)return prepare(paused)
  active=db.batches.find(b=>b.id===db.selected)||db.batches[0]
  report=reconcile(active)
  root.innerHTML=shell()
  if($('#threads'))drawFiber($('#threads'))
  if($('#results')) renderTable()
  document.title='PaidOnce · '+(view==='overview'?'Payment reconciliation':pages[view][0])
}
function amount(raw){
 const [whole,decimal]=ckb(raw).split('.')
 return `<span>${whole}<span class="dec">.${decimal}</span></span>`
}
function overview(){
 const value=ckb(report.total), total=report.rows.length
 const pct=Math.round(report.counts.matched/total*1000)/10
 const count=report.settled
 const bars=total<61?report.rows.map((o,i)=>btn('segmentOrder','<span></span>',o.status,`data-id="${esc(o.id)}" aria-label="${esc(o.id+' · '+o.reason)}" tabindex="${i?'-1':'0'}"`)).join(''):
 ['matched','review','pending'].filter(k=>report.counts[k]).map(k=>`<i class="${k}" style="flex:${report.counts[k]}"></i>`).join('')
 return `<div class="heading payhead"><div class="paytitle"><h1>Payments</h1>${choose()}<span class="muted date">${fmt(active.created)}</span></div>
 <div class="actions">${exports()+newBatch()}</div></div>
 ${active.shop?orderStatus(active,{btn,hashBtn,live:config.lab==='ready'}):`<section class="metrics" aria-label="Batch totals">
   <div class="balance">
    <div class="art"><canvas id="threads" aria-hidden="true"></canvas></div>
    <div class="balance-title">Total received ${tool('totals','info','How this amount is calculated')}</div>
    <div class="balance-amount ${value.length>10?'long':''} ${value.length>14?'huge':''}">${amount(report.total)}<small>CKB</small></div>
    <div class="balance-foot">${I('check',15)}${count} settled invoice${count===1?'':'s'}<i></i>${report.unique} attempt${report.unique===1?'':'s'}${report.excluded?' · '+report.excluded+' excluded':''}</div>
   </div>
   <div class="card breakdown">
    <div class="metrichead"><strong>Order status</strong><span>${pct}% matched</span></div>
    <div class="spectrum ${total>60?'large':''}" role="group" aria-label="${total} orders in batch order">${bars}</div><div class="maphint" hidden></div>
    <div class="legend">${['matched','review','pending'].map(k=>btn('segment',`<b>${report.counts[k]}</b><span><i></i>${labels[k]}</span>`,'legendrow '+k,'data-tab="'+k+'"')).join('')}</div>
   </div>
 </section>`}
 ${active.kind==='import'&&canLook()?`<div class="card topup"><p><b>Receiving node available</b>Check each payment hash against your local Fiber invoices.</p>${btn('allnodes',I('refresh',16)+'Check batch')}</div>`:''}
 ${tableShell()}`
}
function reviewView(){
  const n=report.counts.review
  const ready=report.rows.filter(o=>o.code==='missing').length
  return heading('Review queue',choose(),exports())+`<div class="card queue"><span class="tile">${I(n?'review':'check',21)}</span><div class="grow"><h3>${n?n+' order'+(n===1?'':'s')+' need'+(n===1?'s':'')+' review':'No outstanding reviews'}</h3><p>${n?ready===n?'Check the payment against the order before adding credit.':ready+' missing credit'+(ready===1?'':'s')+' and '+(n-ready)+' other issue'+(n-ready===1?'':'s'):'All discrepancies in this batch have been resolved.'}</p></div>${n?btn('start',`Start review ${I('arrow',15)}`,'btn primary'):''}</div>`+tableShell(true)
}
function tableShell(queue=false){
  return `<section class="card transactions" aria-label="Orders">
  <div class="table-tools">${queue?'<h2>Flagged orders</h2>':'<div id="tabs" class="tabs"></div>'}
  <div class="table-buttons">
   <label class="search">${I('search',16)}<input type="search" id="q" aria-label="Search orders" placeholder="Search orders..." value="${esc(search)}"><kbd>/</kbd></label>
   ${tool('find','search','Search orders')}
   ${btn('filter',I('filter',16)+'<span>Filters</span>'+(Object.keys(filters).length?'<b>'+Object.keys(filters).length+'</b>':''),'btn light '+(Object.keys(filters).length?'chosen':''),'aria-label="Filters" title="Filters"')}
   ${btn('sortmenu',I('sort',16),'tool mobile-sort','aria-label="Sort orders" title="Sort orders"')}
  </div></div>
  <div id="quickSearch" hidden><label class="search">${I('search',17)}<input id="q2" type="search" placeholder="Customer, order, amount, status or hash" aria-label="Search this batch" value="${esc(search)}"></label>${tool('unfind','close','Close search')}</div>
  <div id="chips"></div>
  <div id="results"></div></section>`
}

const creditText=o=>o.credits===1?'Credited':o.credits>1?o.credits+' credits':o.status==='pending'?'Not yet':'Missing'
const findingOf=o=>finding[o.code]||o.reason
const filterNames={credit:'Credits',invoice:'Invoice',attempts:'Attempts',issue:'Finding'}
function visibleRows(scope=tab){
 const q=search.toLowerCase().trim().replace(/^#/,'')
 const list=report.rows.filter(o=>{
   if(view==='review'?o.status!=='review':scope!=='all'&&o.status!==scope)return false
   if(filters.invoice&&!o.attempts.some(a=>a.state===filters.invoice))return false
   if(filters.credit&&String(Math.min(o.credits,2))!==filters.credit)return false
   if(filters.attempts&&(filters.attempts==='One')!==(o.attempts.length===1))return false
   if(filters.issue && o.code!==filters.issue)return false
   return !q||[o.customer,o.id,...o.attempts.flatMap(a=>[a.hash,a.state,a.sender]),o.reason,labels[o.status],o.invoice,creditText(o),findingOf(o),ckb(o.due),ckb(o.due,false)].some(s=>s?.toLowerCase().includes(q))
 })
 if(sort)list.sort((a,b)=>dir*(sort==='due'?Number(BigInt(a.due)-BigInt(b.due)):String(a[sort]).localeCompare(String(b[sort]),'en',{numeric:true})))
 return list
}
function renderTable(){
 const all=visibleRows('all')
 if($('#tabs'))$('#tabs').innerHTML=[['all','All orders'],['review','Needs review'],['pending','Pending'],['matched','Matched']].map(([k,v])=>btn('tab',`<span class="fulltab">${v}</span><span class="shorttab">${k==='all'?'All':k==='review'?'Review':v}</span><b>${k==='all'?all.length:all.filter(o=>o.status===k).length}</b>`,k===tab?'selected':'',`data-tab="${k}" aria-label="${v}" aria-pressed="${tab===k}"`)).join('')
 const list=tab==='all'||view==='review'?all:all.filter(o=>o.status===tab)
 const count=list.length,startCount=Math.ceil(count/size)
 page=Math.min(Math.max(1,startCount),page)
 const start=(page-1)*size
 const head=(k,label,extra='')=>`<th class="col-${k}" ${sort===k?'aria-sort="'+(dir===1?'ascending':'descending')+'"':''}>${btn('sort',label+extra+I(sort===k?'desc':'sort',13),'sort '+(sort===k?'sorted '+(dir===1?'asc':''):''),'data-key="'+k+'"')}</th>`
 const chips=Object.entries(filters).map(([key,val])=>btn('unfilter',filterNames[key]+' · '+esc(key==='issue'?finding[val]:key==='credit'&&val==='2'?'2+':val)+I('close',13),'chip','data-key="'+key+'"'))
 if(search && !$('#q').clientWidth && $('#quickSearch').hidden)chips.push(btn('unfind',I('search',14)+esc(search)+I('close',13),'chip'))
 $('#chips').innerHTML=chips.length?chips.join('')+btn('resetfilters','Clear all','link'):''
 $('#results').innerHTML=count?`<table><thead><tr>
 ${head('customer','Customer') }
 ${head('id','Order ID')}
 ${head('due','Amount','<span> (CKB)</span>')}
 ${head('invoice','Fiber','<span> invoice</span>')}
 ${head('credits','Store credit')}
 ${head('status','Status')}
 <th aria-label="Open order"></th></tr></thead>
 <tbody>${list.slice(start,start+size).map(o=>`<tr tabindex="0" data-do="order" data-id="${esc(o.id)}" class="row-${o.status}" aria-label="${esc([o.customer,o.id,ckb(o.due)+' CKB',o.invoice,findingOf(o)].join(', '))}">
  <td class="col-customer"><div class="customer">${avatar(o)}<div><strong title="${esc(o.customer)}">${esc(o.customer||'Unnamed buyer')}</strong><small>${esc(o.id)}<span class="phone-invoice"> · ${o.invoice}</span></small></div></div></td>
  <td class="col-id">${btn('order',esc(o.id),'oid',`data-id="${esc(o.id)}" tabindex="-1" aria-label="Review order ${esc(o.id)}"`)}</td>
  <td class="col-due">${amount(o.due)}<small> CKB</small></td>
  <td class="col-invoice"><span class="invoice ${o.paid.length?'paid':''}">${I(o.paid.length?'check':o.invoice==='Unknown'?'help':o.invoice==='Received'?'pause':'clock',15)}${o.invoice}</span></td>
  <td class="col-credits"><span class="${!o.credits&&o.status==='review'?'missing':''}">${creditText(o)}</span></td>
  <td class="col-status">${pill(o.status,findingOf(o),o.code==='held'?'pause':o.code==='twice'?'copy':'')}</td>
  <td class="end">${I('next',16)}</td>
 </tr>`).join('')}</tbody></table>
 <div class="foot"><span>${start+1}–${Math.min(start+size,count)} of ${count} order${count===1?'':'s'}</span><div>
 ${tool('previous','prev','Previous page',page===1?'disabled':'')}${Array.from({length:startCount},(_,i)=>i+1).filter(p=>Math.abs(p-page)<2).map(p=>btn('page',p,'page '+(p===page?'selected':''),'data-p="'+p+'"')).join('')}${tool('next','next','Next page',page*size>=count?'disabled':'')}</div></div>`
 :empty(view==='review'&&!report.counts.review?'All caught up':'No matching orders',view==='review'&&!report.counts.review?'No orders are waiting for review in this batch.':'Try a different search or clear your filters.',view==='review'&&!report.counts.review?btn('home','Back to overview'):btn('clear','Clear filters'))
}
function empty(title,body,action=''){
  return `<div class="empty">${I('layers',26)}<h3>${title}</h3><p>${body}</p>${action}</div>`
}
function batchRows(){
  return db.batches.map(b=>btn('batch',`<span class="tile">${I(b.kind==='lab'?'bag':'layers',21)}</span><div class="grow"><strong>${esc(b.name)} ${b.id===active.id?'<em>Current</em>':''}</strong><small>${fmt(b.created)} · ${role(b)} · ${networks[b.network]}</small></div><span class="n-orders">${b.orders.length} order${b.orders.length===1?'':'s'}</span>${I('next',16)}`,'listrow','data-batch="'+b.id+'"')).join('')
}

function batchesView(){
 const cards=db.batches.map(b=>{
   const data=b===active?report:reconcile(b)
   const n=b.orders.length, c=data.counts
   return `<section class="card batchitem">
    <div class="batch-title"><span class="tile">${I(b.kind==='lab'?'bag':'layers',20)}</span><div class="grow"><h2>${esc(b.name)}${b===active?'<em>Current</em>':''}</h2><small>${role(b)} · Fiber ${networks[b.network]} · ${fmt(b.created)}</small></div>
     ${tool('rename','edit','Rename batch','data-batch="'+b.id+'"')}</div>
    <div class="batch-body"><div><small>Total received</small><strong>${ckb(data.total)} <span>CKB</span></strong></div>
    <div class="batch-progress"><div>${n} order${n===1?'':'s'} · ${c.review} to review</div>
      <div class="spectrum">${['matched','review','pending'].filter(s=>c[s]).map(s=>`<i class="${s}" style="flex:${c[s]}"></i>`).join('')}</div>
    </div>${btn('batch','Open '+I('arrow',15),'btn','data-batch="'+b.id+'"')}</div>
   </section>`
 }).join('')
 return heading('Batches',config.hosted?'These orders belong to your guest session. Reopen one to continue.':serverMode?'Saved on this computer. Open any batch to review its orders.':'Each batch is a set of orders saved in this browser.',newBatch())+`<div class="batchgrid">${cards}</div>`
}
let timeline='all',eventLimit=12
function historyItems(){
 const actions=active.log.map(e=>{
  const type=['lookup','settled'].includes(e.type)?'checks':e.type==='export'?'exports':'store'
  const source=report.rows.find(o=>o.id===e.order)
  const change=e.archived?'Saved confirmation from both Fiber nodes':e.type==='lookup'?e.after.map((a,i)=>e.before[i].state+' → '+a.state).join(' · '):''
  const amount=e.amount?ckb(e.amount)+' CKB · 0 → 1 credit'+(e.edition?' · Edition '+e.edition:''):''
  return {type,icon:({credit:'check',note:'book',lookup:'refresh',export:'download',rename:'edit'})[e.type]||'history',
   title:({credit:active.shop?'Print unlocked':'Credit recorded',note:'Review note saved',lookup:e.archived?'Saved payment checked':'Invoice checked',export:'Report exported',rename:'Batch renamed',opened:'Order saved',settled:'Payment received',failed:'Store notification failed',duplicate:'Late notification ignored',delivered:'Notification delivered',uncertain:'Check payment status'})[e.type]+(e.order?' · '+e.order:''),
   description:[source?.customer,change||e.text||amount].filter(Boolean).join(' · '),time:e.time,key:e.order,record:e}
 })
 const observation=active.kind==='simulation'?'Practice invoice':active.kind==='sample'?'Devnet snapshot':active.kind==='import'?'Imported invoice':'Live checkout'
 if(!active.shop)for(const o of report.rows){
  // Show the original source only. Node updates are distinct events above.
  const firstLookup=active.log.findLast(e=>e.type==='lookup'&&e.order===o.id)
  for(const a of firstLookup?.before||o.attempts){
   if(!a.checked&&a.state==='Unknown')continue
   actions.push({type:'checks',icon:'fiber',key:o.id,customer:o.customer,title:observation+' · '+o.id,description:[o.customer,a.amount?ckb(a.amount)+' CKB':'Amount unknown',short(a.hash)].filter(Boolean).join(' · '),time:a.checked||active.created,state:a.state})
  }
 }
 if(!active.shop)actions.push({type:'store',icon:'layers',title:active.kind==='simulation'?'Practice batch recorded':active.kind==='sample'?'Demo batch recorded':active.kind==='lab'?'Checkout captured':'CSV imported',description:origin(active),time:active.created})
 return actions.sort((a,b)=>Date.parse(b.time)-Date.parse(a.time))
}
function activityView(){
 const items=historyItems()
 const visible=items.filter(e=>timeline==='all'||timeline===e.type)
 const filters=[['all','All activity'],['checks','Invoices'],['store','Store'],['exports','Exports']]
 const feed=visible.slice(0,eventLimit).map(e=>{
  const content=`<span class="tile">${I(e.icon,18)}</span><div class="grow"><strong>${esc(e.title)}</strong><p>${esc(e.description)}</p>
   <small>${stamp(e.time)}</small></div>${e.state?`<span class="state ${e.state==='Paid'?'matched':['Open','Received'].includes(e.state)?'pending':'neutral'}">${esc(e.state)}</span>`:''}${e.key?I('next',16):''}`
  return e.key?btn('order',content,'listrow','data-id="'+esc(e.key)+'"'):`<div class="listrow">${content}</div>`
 }).join('')
 return heading('Activity log',choose(),(active.shop?btn('home','View order'):'')+exports())+`<section class="card timeline">
 <div class="table-tools"><div class="tabs">${filters.map(([k,v])=>btn('timeline',v,timeline===k?'selected':'','aria-pressed="'+(timeline===k)+'" data-tab="'+k+'"')).join('')}</div>
 <small>${visible.length} event${visible.length===1?'':'s'}</small></div>
 ${feed||empty('No exports yet','Download a statement or audit report to add it to this history.',exports())}
 ${visible.length>eventLimit?btn('moreevents','Show more '+I('down',14),'moreevents'):''}
 </section>`
}
function renameDialog(batchId){
 const b=db.batches.find(x=>x.id===batchId)
 dialog('Rename batch',`<label class="field">Batch name<input id="titleInput" maxlength="52" value="${esc(b.name)}"></label>${actionRow(btn('close','Cancel'),btn('renameok','Save name','btn primary','data-batch="'+batchId+'"'))}`)
 $('#titleInput').select()
}
function labView(){
 const cases=[
   ['PO-1084','Missed credit','The buyer paid, but the order still shows no credit.','review','warning'],
   ['PO-1082','Payment on hold','The store has seen the payment. It can still fail.','pending','pause'],
   ['PO-1081','Two payments','Two different invoices were paid for the same order.','review','copy'],
   ['PO-1077','Successful retry','The first invoice was cancelled. The second was paid.','matched','check']
 ]
 const sample=db.batches.find(b=>b.kind==='sample')
 return shopView({config:serverMode||config.cloud?config:{},db,btn,esc,saleBusy,interrupt})+`
 <section class="card scenarios"><div class="table-tools"><h2>Recorded examples</h2>${btn('guide','How it works '+I('arrow',14),'link')}</div>
 ${cases.map(([id,label,hint,style,ico])=>{
  if(sample?.orders.find(o=>o.id===id)?.credits&&id==='PO-1084'){
    label='Credit restored';hint='This order has been corrected. Open it to see the receipt.';style='matched';ico='check'
  }
  return btn('case',`<span class="tile ${style}">${I(ico,20)}</span><div class="grow"><strong>${label}</strong><small>${hint}</small></div><span class="caseid">${id}</span>${I('next',16)}`,'listrow','data-id="'+id+'"')
 }).join('')}</section>${!practice?'<a class="demo-access" href="app.html?demo=1">Explore 96 more orders in the practice ledger</a>':''}`
}
function guideView(){
 return heading('How to use PaidOnce','Start with the order a buyer says they paid for.',btn('lab',I('bag',16)+'Try a checkout','btn primary'))+`
 <section class="card prose"><h2>Did the buyer pay?</h2><p>Search for an order under Overview. Compare the order total with the amount on the receiving Fiber node. Each payment has a reference called a payment hash. Use that hash to check the original invoice.</p>
 <h3>Did the store record it?</h3>
 <p>A credit is the store’s record of a payment against one order. Look for one paid invoice and one credit for the same amount.</p>
 <p>${pill('matched')} The payment and order agree. Open the order to download a receipt.</p>
 <p>${pill('pending')} The invoice is open or the payment is on hold. Check again before asking the buyer to pay.</p>
 <p>${pill('review')} Open the order to see why it was flagged. Only a single paid invoice for the right amount, with no competing attempts or prior credits, can unlock a missing credit.</p>
 <h3>What changes when I record a credit?</h3>
 <p>In the test shop, the server checks the invoice again. It records one credit and unlocks a numbered print. Another notification for the same payment cannot unlock a second print.</p>
 <p>For a CSV import, you’re correcting a statement. Export the corrected CSV and apply the change in your store separately. No credit action moves money.</p>
 <h3>How do I check my own orders?</h3><p>Choose New batch and upload a CSV with one row per attempt. Include cancelled invoices and repeat the same order details for retries. Keep each network separate. Enter amounts in CKB.</p>
 <p>Use Check batch with a local receiving node to look up the hashes. Without a node, PaidOnce can only compare the records you provided. A CSV alone can’t prove payment.</p>
 ${btn('template',I('download',17)+'CSV template')} ${newBatch()}
 <h3>Where is my work saved?</h3><p>${storageText()} Use Export to keep a separate copy of the statement and review history.</p>
 </section>`
}
function storageText(){
 if(config.hosted)return 'The demo server saves your test orders, credits and notes. Return in this browser with cookies enabled to reopen them. Keep personal details out of demo notes.'
 return serverMode?'This computer stores orders, credits and notes in a SQLite database. Browsers connected to this server share those records.':persistent?'This preview saves changes in this browser only. To keep records across browsers, use the local PaidOnce server.':'Your browser blocked storage. Export your changes before closing this tab.'
}
function toast(text){
 const el=$('#toast')
 el.textContent=text;el.classList.add('show')
 clearTimeout(toastTimer)
 toastTimer=setTimeout(()=>el.classList.remove('show'),3500)
}
function dialog(title,html,drawer=false){
 if(!modal.open)sourceBtn=document.activeElement
 modal.className=drawer?'drawer':''
 modal.innerHTML=`<div class="dialoghead"><h2 id="dialogName">${esc(title)}</h2>${closeBtn()}</div>${html}<div class="error" role="alert" hidden></div>`
 if(!modal.open)modal.showModal()
 modal.scrollTop=0
 modal.querySelector('button')?.focus({preventScroll:true})
}
function close(){
 if(modal.open)modal.close()
 if(sourceBtn?.isConnected)sourceBtn.focus({preventScroll:true})
}
function warn(text){
 if(!modal.open){toast(text);return}
 const el=modal.querySelector('.error')
 el.textContent=text;el.hidden=false;el.scrollIntoView({block:'nearest'})
}
function rowData(){return report.rows.find(o=>o.id===focused)}
const line=(l,v)=>`<div class="line"><span>${l}</span><b>${v}</b></div>`
const actionRow=(...buttons)=>`<div class="dialogfoot">${buttons.join('')}</div>`
const canLook=()=>active.shop&&config.lab==='ready'||active.kind==='import'&&config.reader&&config.network===active.network
async function checkBatch(el){
 const batch=active
 if(!canLook()||batch.kind!=='import')return
 const hashes=[...new Set(batch.orders.flatMap(o=>o.attempts.map(a=>a.hash)))]
 if(hashes.includes(''))throw Error('A payment hash is missing. Check individual orders instead.')
 const byHash=new Map()
 el.disabled=true
 try{
  for(let i=0;i<hashes.length;i+=40){
   el.textContent='Checking '+(i+1)+'–'+Math.min(i+40,hashes.length)
   const data=await api('evidence',{hashes:hashes.slice(i,i+40),network:batch.network,source:batch.kind})
   for(const a of data.attempts)if(a.network===batch.network)byHash.set(a.hash,a)
   if(active!==batch)return
  }
  unchanged()
  if(hashes.some(h=>!byHash.has(h)))throw Error('Node results do not match this batch.')
  const time=now()
  const log=[]
  for(const o of batch.orders){
   const before=structuredClone(o.attempts)
   o.attempts.forEach(a=>Object.assign(a,byHash.get(a.hash)))
   log.push({type:'lookup',time,order:o.id,before,after:structuredClone(o.attempts)})
  }
  batch.log.unshift(...log)
  save();toast('Checked '+hashes.length+' invoice'+(hashes.length===1?'':'s')+' on the receiving node')
 }finally{el.disabled=false;el.innerHTML=I('refresh',16)+'Check batch'}
}
function startOrder(key){
 sequence=$('#results')?visibleRows().map(o=>o.id):[key]
 if(!sequence.includes(key))sequence=[key]
 showOrder(key)
}
function stepOrder(delta){
 const idx=sequence.indexOf(focused)+delta
 if(!sequence[idx])return
 showOrder(sequence[idx])
}
function showOrder(key=focused){
 focused=key
 const o=rowData()
 if(!o)return
 const pos=sequence.indexOf(key)
 const linked=overlap(active,o,db.batches)
 const lookupFirst=o.code==='missing'&&canLook()&&!active.log.some(e=>e.type==='lookup'&&e.order===o.id)
 const checked=active.log.find(e=>e.type==='lookup'&&e.order===o.id)
 const corrected=active.log.find(e=>e.type==='credit'&&e.order===o.id)
 const notes=active.log.filter(e=>e.type==='note'&&e.order===o.id)
 dialog('Order '+o.id,`<div class="orderhead"><div class="customer">${avatar(o)}<strong>${esc(o.customer||'Unnamed buyer')}</strong></div>${pill(o.status)}</div>
 <div class="outcome ${o.status}"><h3>${I(o.status==='matched'?'check':o.status==='pending'?'clock':'warning',19)}${linked?'Overlapping records':o.reason}</h3><p>${linked?'A different credit or payment attempt appears in '+esc(linked.name)+'. Compare the two records before making any changes.':lookupFirst?(active.shop?.archived?'Check the original saved receipt before giving the buyer credit.':'Choose Check node to confirm the original invoice before giving the buyer credit.'):active.kind==='import'&&!checked&&o.code==='missing'?'The CSV reports one paid invoice. Verify it on the receiving node, then check the shop ledger for an existing credit.':o.advice}</p></div>
 <div class="details">
   ${line('Order total',ckb(o.due)+' CKB')}
   ${o.code==='short'||o.code==='twice'?line('Settled across invoices',ckb(o.paid.reduce((sum,a)=>sum+BigInt(a.amount||0),0n))+' CKB'):''}
   ${line('Store credit',o.credits===1?(corrected?(active.shop?'Print unlocked':serverMode?'Saved in ledger':'Saved in browser'):'Credited once'):o.credits===0?'None recorded':o.credits+' recorded')}
   ${line('Evidence',active.shop?.archived?'Saved Fiber receipt':checked?'Node lookup':role(active))}
 </div>
 <div class="grouphead"><h3>Payment attempts (${o.attempts.length})</h3>${canLook()&&!lookupFirst?btn('verify',I('refresh',14)+(active.shop?.archived?'Check receipt':'Check node'),'link'):''}</div>
 ${o.attempts.map((a,n)=>`<div class="attempt">
  <div class="grouphead"><strong>Attempt ${n+1}</strong><div class="net">${I('fiber',17)}Fiber ${networks[a.network]}</div></div>
  ${line('Payment hash',hashBtn(a.hash))}
  ${line('Invoice amount',a.amount?ckb(a.amount)+' CKB':'Unknown')}
  ${line('Store’s invoice',`<span class="invoice ${a.state==='Paid'?'paid':''}">${I(a.state==='Paid'?'check':'clock',16)}${a.state}</span>`)}
  ${line('Buyer’s payment',a.sender||'Not supplied')}
  ${a.fee?line('Routing fee',ckb(a.fee)+' CKB'):''}
  <small>${a.checked?'Invoice checked '+stamp(a.checked):'No invoice check time'}</small>
  </div>`).join('')}
 ${active.balances?.after?`<div class="details"><h3>Merchant channel</h3>${line('Before checkout',ckb(active.balances.before)+' CKB')}${line('After settlement',ckb(active.balances.after)+' CKB')}</div>`:''}
 ${corrected?`<div class="correction">${I('check')} Credit saved · ${stamp(corrected.time)}</div>`:''}
 ${notes.map(e=>`<div class="note"><p>${esc(e.text)}</p><small>${stamp(e.time)}</small></div>`).join('')}
 <p class="fine">${active.shop?'One credit unlocks the buyer’s print. No money changes hands during recovery.':origin(active)+'. This changes your statement only.'}</p>
 ${actionRow(btn('note',I('plus',15)+'Add note'),linked?btn('overlap',I('layers',16)+'Compare records','btn primary'):lookupFirst?btn('verify',I('refresh',16)+(active.shop?.archived?'Check receipt':'Check node'),'btn primary'):o.code==='missing'?btn('confirm',I('check',17)+'Record credit','btn primary'):o.code==='ok'?btn('slip',I('file',16)+'View receipt','btn primary'):btn('receipt',I('download',16)+'Save case','btn primary'))}`,true)
 if(sequence.length>1){
  $('.dialoghead h2').insertAdjacentHTML('afterend',`<div class="step">${tool('orderprev','prev','Previous order',pos<=0?'disabled':'')}<span>${pos+1} / ${sequence.length}</span>${tool('ordernext','next','Next order',pos>=sequence.length-1?'disabled':'')}</div>`)
 }
}
function confirmCredit(){
 const o=rowData()
 if(o.code!=='missing')throw Error('This order cannot be credited.')
 dialog(active.shop?'Unlock the buyer’s print?':'Record one credit?',`<p>${active.shop?.archived?'PaidOnce will match the saved Fiber receipt to this order and unlock Tidal Study. This won’t charge the buyer.':active.shop?'PaidOnce will check the invoice again, save one store credit and unlock Tidal Study. The buyer won’t be charged again.':'Mark <b>'+esc(o.id)+'</b> as credited in this statement. Apply the correction in your own store separately.'}</p>
 <div class="details">${active.shop?line('Order',esc(o.id)):''}${line('Customer',esc(o.customer))}${line('Amount',ckb(o.due)+' CKB') }${line('Credit count','0 → 1') }${line('Payment hash',hashBtn(o.paid[0].hash))}</div>
 <label class="checkrow"><input type="checkbox" id="ack">I checked the invoice and the order. The buyer has no credit yet.</label>
 ${actionRow(btn('back','Back'),btn('commit','Confirm credit','btn primary','disabled'))}`)
}

function reportDialog(){
 const list=$('#results')?visibleRows():report.rows
 const narrow=list.length>0&&list.length<report.rows.length
 dialog('Export report',`<p>${esc(active.name)} · ${active.orders.length} order${active.orders.length===1?'':'s'} in this batch${narrow?' · '+list.length+' selected by filters':''}</p>
 <div class="choices">
 ${narrow?choice('filtered','filter','Filtered statement','CSV · '+list.length+' visible order'+(list.length===1?'':'s')+' across all pages'):''}
 ${choice('csv','file','Corrected statement','CSV · Entire batch, one row per attempt')}
 ${choice('audit','history','Audit report','JSON · Entire batch with evidence, notes and changes')}
 </div><p class="fine">The statement repeats order details for retries. Count each order once. Exported files include customer names and payment hashes.</p>`)
}
const choice=(action,icon,title,detail)=>btn(action,`<span class="tile">${I(icon,20)}</span><div class="grow"><strong>${title}</strong><small>${detail}</small></div>${I('next',16)}`,'listrow')

function receiptMarkup(o){
 const attempt=o.paid[0], correction=active.log.find(e=>e.type==='credit'&&e.order===o.id)
 const checked=active.log.some(e=>e.type==='lookup'&&e.order===o.id)
 const network=networks[active.network]
 const note=active.kind==='simulation'?'Practice receipt. Simulated store records and test funds.':active.kind==='sample'?'Recorded Fiber devnet demo with a fictional shop. No real funds.':active.shop?'Offset Press test shop. Edition '+active.shop.edition+'. No real funds.':active.kind==='lab'?'Archived test checkout.':checked?'Receiving invoice checked on the local Fiber node.':'Based on the merchant’s imported records. No independent verification.'
 return `<article class="slip"><div class="seal">${I('check',29)}</div><h2>Payment received</h2><div class="sum">${ckb(o.due)} <small>CKB</small></div>
  <dl><div><dt>Order</dt><dd>${esc(o.id)}</dd></div><div><dt>Customer</dt><dd>${esc(o.customer||'Unnamed buyer')}</dd></div>
  <div><dt>Network</dt><dd>Fiber ${network}</dd></div><div><dt>Invoice</dt><dd>Paid</dd></div><div><dt>Store credit</dt><dd>${correction?'1 recorded':'1 in ledger'}</dd></div>
  <div><dt>Invoice checked</dt><dd>${stamp(attempt.checked)}</dd></div></dl>
  <div class="ref">Payment hash<code>${esc(attempt.hash)}</code></div>
  <footer>${note} This statement does not verify delivery or serve as a signed payment proof.</footer>
  <div class="word">${wordmark()}</div></article>`
}
function receiptPreview(){
 const row=rowData()
 if(row?.code!=='ok')return
 dialog('Customer receipt',receiptMarkup(row)+actionRow(btn('back','Back'),btn('receipt',I('download',16)+'Save receipt','btn primary')))
}
async function saveSlip(o){
 const sheet=await fetch('receipt.css')
 if(!sheet.ok)throw Error('Could not load the receipt design.')
 const css=await sheet.text()
 const data=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'"><title>PaidOnce · ${esc(o.id)}</title><style>body{background:#f7f8fc;font-family:Arial,sans-serif;padding:28px 8px;margin:auto;max-width:460px}*{box-sizing:border-box}${css}</style></head><body>${receiptMarkup(o)}</body></html>`
 download(data,'receipt-'+o.id.replace(/[^a-zA-Z0-9_-]/g,'')+'.html','text/html')
}

function receipt(){
 const o=rowData()
 const data=['PaidOnce  /  '+(o.code==='ok'?'Order receipt':'Review case'),origin(active),
  'Fiber '+networks[active.network],o.id+' · '+o.customer,'Order amount  '+ckb(o.due)+' CKB',
  'Credits recorded  '+o.credits,labels[o.status]+' · '+o.reason,o.advice,
  ...o.attempts.map((a,i)=>['','Attempt '+(i+1),a.hash||'Unknown payment hash','Invoice  '+a.state+' · '+(ckb(a.amount)||'Unknown')+' CKB','Sender  '+(a.sender||'No record'),'Invoice checked  '+(a.checked||'No time supplied')].join('\r\n')),
  '', 'Exported  '+now(),'Local statement only. Delivery is not verified.'].join('\r\n')
 download(data,'order-'+o.id.replace(/[^a-zA-Z0-9_-]/g,'')+'.txt')
}
function openSearch(){
 if($('#q').clientWidth)$('#q').focus()
 else {$('#quickSearch').hidden=false;$('#q2').focus();renderTable()}
}
function filterDialog(){
 const group=(name,title,options)=>`<label class="field">${title}<select id="${name}"><option value="">Any</option>${options.map(k=>{const [value,label]=Array.isArray(k)?k:[k,k];return `<option value="${value}" ${filters[name]===value?'selected':''}>${label}</option>`}).join('')}</select></label>`
 dialog('Filter orders',group('issue','Finding',[...new Set(report.rows.map(o=>o.code))].map(k=>[k,finding[k]]))+group('invoice','Fiber invoice',['Paid','Received','Open','Cancelled','Expired','Unknown'])+group('credit','Store credits',[['0','None'],['1','One'],['2','More than one']])+group('attempts','Payment attempts',['One','Multiple'])+actionRow(btn('removefilters','Reset'),btn('apply','Apply filters','btn primary')))
}
function importDialog(){
 draft=null
 dialog('New batch',`<p>Compare the store ledger with Fiber invoice records. Include all attempts for each order, even cancelled ones.</p>
 <label class="field">Batch name<input id="batchname" maxlength="52" placeholder="Store checkout"></label>
 <input id="file" type="file" accept=".csv,text/csv" hidden>
 <button type="button" id="drop" data-do="file">${I('upload',26)}<strong>Choose a CSV or drop it here</strong><small>Native CKB · Up to 2,000 rows · 2 MB</small></button>
 <div class="importhelps">${btn('template',I('download',16)+'Download template','link') }${btn('guide','Import guide '+I('next',13),'link')}</div>
 <div id="preview" aria-live="polite"></div>
 <p class="fine">Use files from a trusted source. ${serverMode?'This computer saves your orders in its store database.':'This preview saves your orders in this browser.'}</p>
 ${actionRow(btn('close','Cancel'),btn('import','Reconcile batch','btn primary','disabled'))}`)
}
async function preview(file){
 const seq=++lastFind
 draft=null
 const submit=$('[data-do="import"]')
 submit.disabled=true;$('.error').hidden=true;$('#preview').innerHTML=''
 if(!file || file.size>2*1024*1024 || !/\.csv$/i.test(file.name))throw Error('Choose a .csv file up to 2 MB.')
 const data=await file.text()
 if(!submit.isConnected||seq!==lastFind)return
 draft=readBatch(data,'',id(),now())
 const p=reconcile(draft)
 $('#drop').innerHTML=I('file',20)+'<strong>'+esc(file.name)+'</strong><small>Click to replace</small>'
 if(!$('#batchname').value)$('#batchname').value=file.name.slice(0,-4).slice(0,52)
 $('#preview').innerHTML=`<div class="notice">${networks[draft.network]} · ${p.rows.length} orders · ${p.settled} settled · ${p.counts.review} need review</div>`
 submit.disabled=false
}
function sourceDialog(){
 if(view==='lab')return dialog('Test checkout',`<p>${config.ledger&&config.lab==='ready'?'Two Fiber nodes use test CKB. The shop receives a payment notification over HTTP. Switch on the interruption to make the shop return 503 on the first delivery.':'Recorded examples use historical Fiber devnet invoices and fictional store records.'}</p>${actionRow(btn('close','Got it','btn primary'))}`)
 dialog('Evidence source',`<p>${origin(active)}.</p>
 <div class="details">${line('Batch',esc(active.name))}${line('Network','Fiber '+networks[active.network]+' · '+active.network)}${line('Created',stamp(active.created))}${line('Payment hashes',report.unique)}${line('Live lookup',active.shop?.archived?'Saved receipt only':canLook()?'Available':'Unavailable')}</div>
 <p>${active.kind==='simulation'?'We recorded invoice states on two Fiber test nodes. The shops and buyers are fictional. Some records deliberately leave out proof, reuse a hash or contradict the receiving node so you can see when PaidOnce blocks a credit.':active.kind==='sample'?'The sample contains a snapshot from real FNN 0.9.0 nodes on a local devnet. It does not represent current balances or real customers.':active.kind==='lab'?'The test shop saves its order before asking the buyer’s node to pay. Activity shows how the shop handled the payment notification.':'Statuses start as supplied by the CSV. A successful local lookup replaces the receiver evidence for that order.'}</p>
 ${actionRow(btn('lab','Open Fiber lab'),btn('close','Done','btn primary'))}`)
}
function totalsDialog(){
 dialog('Total received',`<p>Each unique native CKB invoice marked Paid contributes once. Two different paid hashes on one order contribute twice and trigger review. Held payments and sender fees are excluded.</p>
 <div class="details">${line('Settled invoices',report.settled)}${line('Received',ckb(report.total)+' CKB')}${line('Known sender fees',ckb(report.fees)+' CKB')}${line('Fee records',report.feeCount+' of '+report.settled)}${line('Unusable hashes',report.excluded)}</div>
 <p class="fine">${origin(active)}. Missing hashes and conflicting invoice records are excluded. This total is per batch and does not indicate revenue or channel balance.</p>${actionRow(btn('close','Done','btn primary'))}`)
}
function storageDialog(){
 if(practice)return dialog('Practice ledger',`<p>These three shops use recorded devnet payments and simulated order histories. Notes and corrections stay in this browser. Reset practice to restore all three shops for another run.</p>${actionRow(btn('close','Close'),btn('restartDemo','Reset practice'))}`)
 dialog('Workspace settings',`<p>${storageText()}</p>
 <div class="details">${line('Saved batches',db.batches.length)}${line('Active batch',esc(active.name))}${line('Network',networks[active.network])}</div>
 <p>${btn('guide',I('book',16)+'How to use PaidOnce','link')}</p><br>
 <p>${active.shop?'The shop keeps live orders and their credit history.':active.kind==='sample'?'Resetting restores the original example in this workspace.':'Deleting this batch removes its notes and history.'+(serverMode?' The store keeps a credit record to prevent double posting.':'')}</p>
 ${config.hosted?'<p><a href="app.html?offline=1">Review CSV files in this browser</a></p>':serverMode?'<p><a href="app.html?offline=1">Open earlier browser-only records</a></p>':''}
 ${actionRow(btn('close','Close'),active.shop?'':btn('forget',active.kind==='sample'?'Reset demo':'Delete batch','btn danger'))}`)
}
function download(data,name,type='text/plain'){
 const url=URL.createObjectURL(new Blob([data],{type:type+';charset=utf-8'}))
 const a=document.createElement('a');a.href=url;a.download='PaidOnce-'+name;document.body.append(a);a.click();a.remove()
 setTimeout(()=>URL.revokeObjectURL(url),5000)
}
function store(){
 if(serverMode){
  try{localStorage.setItem('po-active',db.selected)}catch{}
  return
 }
 unchanged()
 db.rev=id()
 try{localStorage.setItem(key,JSON.stringify(db));persistent=true}
 catch(e){
  if(e.name==='QuotaExceededError'){
   const saved=localStorage.getItem(key)
   if(saved){db=JSON.parse(saved);render();throw Error('Browser storage is full. Export and delete an old batch before saving.')}
  }
  persistent=false
 }
}
function unchanged(){
 if(serverMode||!persistent)return
 let saved
 try{saved=localStorage.getItem(key)}catch{persistent=false;return}
 if(db && saved && JSON.parse(saved).rev!==db.rev){
  db=JSON.parse(saved);close();reset();render()
  throw Error('Another tab changed the workspace. Check the latest records.')
 }
}
function save(){store();render()}
function go(k){
 if(practice&&k==='lab'){location.assign('app.html#lab');return}
 view=k;history.replaceState(null,'',location.pathname+location.search+(k==='overview'?'':'#'+k));timeline='all';eventLimit=12;close();reset();render();window.scrollTo(0,0)
}
function selectBatch(k){db.selected=k;store();go('overview')}
async function settings(){
 try{
  if(practice||params.has('offline')||(location.protocol!=='https:'&&!['127.0.0.1','localhost'].includes(location.hostname)))return
  const r=await fetch('/api/config',{cache:'no-store',signal:AbortSignal.timeout(9000)})
  if(!r.ok)return false
  const next=await r.json()
  if(cloudHost&&(!next.hosted||!next.ledger||!next.session||next.network!=='Fibd'))return false
  config=next
  return true
 }catch{}
}
async function api(path,body){
 if(!config.hosted)await settings()
 const response=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-PaidOnce':config.session},body:JSON.stringify(body)})
 const data=await response.json().catch(()=>{throw Error('The store did not respond. Check the saved order before trying again.')})
 if(!response.ok)throw Error(data.error||'The store is unavailable.')
 return data
}

async function sync(){
 if(!config.hosted)await settings()
 if(config.hosted&&config.lab==='offline')await settings()
 const r=await fetch('/api/workspace',{cache:'no-store',headers:{'X-PaidOnce':config.session},signal:AbortSignal.timeout(18000)})
 if(!r.ok)throw Error(config.hosted&&r.status===403?'Allow cookies for this site and reload to open your guest ledger.':'The store is still connecting. Your saved orders will be here when it reconnects.')
 const snapshot=await r.json()
 let selected=db?.selected
 if(!selected)try{selected=localStorage.getItem('po-active')}catch{}
 if(db&&versionOf(db)===versionOf(snapshot))return
 db={...snapshot,selected:snapshot.batches.some(b=>b.id===selected)?selected:snapshot.batches[0].id}
}
function replaceBatch(b){
 const i=db.batches.findIndex(x=>x.id===b.id)
 if(i<0)db.batches.unshift(b)
 else db.batches[i]=b
}
async function change(op,extra={},batch=active){
 try{
  const data=await api('action',{op,batch:batch.id,rev:batch.rev,...extra})
  if(!data.batch)db.batches=db.batches.filter(b=>b.id!==batch.id)
  else replaceBatch(data.batch)
  render()
  return data.batch
 }catch(e){
  try{await sync();close();render()}catch{}
  throw e
 }
}
async function act(el){
 const d=el.dataset,action=d.do
 if(['batch','sale','commit','import','delete','savenote','verify','audit','csv','filtered'].includes(action))unchanged()
 switch(action){
  case 'reconnect':return location.reload()
  case 'restartDemo':
   if(practice)return dialog('Reset practice?',`<p>Restore the 96 practice orders and clear their notes and corrections in this browser. Your live checkouts and CSV files stay untouched.</p>${actionRow(btn('close','Cancel'),btn('resetPractice','Reset 96 orders','btn primary'))}`)
   return
  case 'resetPractice':
   if(practice){unchanged();db.batches=structuredClone(exercises);selectBatch(exercises[0].id);toast('Practice orders restored')}
   return
  
  case 'orders':return go('batches')
  case 'story':return go('activity')
  case 'shoporder':{
   const row=report.rows[0]
   if(!active.shop)return
   sequence=[row.id];focused=row.id
   return row.code==='ok'?receiptPreview():showOrder()
  }
  case 'checksale':
   await change('check',{order:active.orders[0].id})
   return
  case 'recover':
   focused=active.orders[0].id;sequence=[focused]
   if(overlap(active,rowData(),db.batches))return showOrder()
   return confirmCredit()
  case 'late':{
   const b=await api('redeliver',{batch:active.id})
   replaceBatch(b);render()
   $('#toast').classList.remove('show')
   return
  }
  case 'theme':
   document.documentElement.dataset.theme=currentTheme()?'dark':'light'
   try{localStorage.setItem('po-theme',document.documentElement.dataset.theme)}catch{}
   render();return
  case 'find':openSearch();return
  case 'unfind':
   $('#quickSearch').hidden=true;$('#q2').value=$('#q').value=search='';page=1;renderTable();return
  case 'unfilter':delete filters[d.key];page=1;render();return
  case 'resetfilters':search='';filters={};page=1;render();return
  case 'start':reset();render();return startOrder(visibleRows()[0].id)
  case 'orderprev':case 'ordernext':return stepOrder(action==='orderprev'?-1:1)
  case 'sortmenu':
   return dialog('Sort orders',`<div class="choices">${[['due','Amount'],['id','Order ID'],['customer','Customer'],['status','Status']].map(([k,v])=>btn('mobilesort',v+I(sort===k?'desc':'sort',16),'listrow '+(k===sort&&dir===1?'asc':''),'data-key="'+k+'"')).join('')}</div>`+actionRow(btn('unsort','Default order')))
  case 'unsort':sort='';dir=1;page=1;close();renderTable();return
  case 'mobilesort':
   dir=sort===d.key?-dir:1;sort=d.key;page=1;close();return renderTable()
  case 'view':return go(d.view)
  case 'timeline':timeline=d.tab;eventLimit=12;render();return
  case 'moreevents':eventLimit+=20;render();return
  case 'rename':return renameDialog(d.batch)
  case 'renameok':{
   unchanged()
   const b=db.batches.find(x=>x.id===d.batch)
   const name=$('#titleInput').value.trim()
   if(!name)throw Error('Give this batch a name.')
   if(name!==b.name){
    if(serverMode){await change('rename',{text:name},b);close();return}
    b.log.unshift({type:'rename',time:now(),text:b.name+' → '+name})
    b.name=name;store()
   }
   close();render();return
  }
  case 'case':selectBatch('sample');startOrder(d.id);return
  case 'home':return go('overview')
  case 'lab':return go('lab')
  case 'guide':return go('guide')
  case 'close':return close()
  case 'segment':case 'tab':
   if(action==='segment'){reset();render()}
   tab=d.tab;page=1;renderTable()
   if(action==='segment')$('.transactions').scrollIntoView({block:'nearest'})
   return
  case 'source':return sourceDialog()
  case 'totals':return totalsDialog()
  case 'storage':return storageDialog()
  case 'choose':return dialog('Switch batch','<div class="choices">'+batchRows()+'</div>'+actionRow(newBatch()))
  case 'batch':return selectBatch(d.batch)
  case 'forget':return dialog(active.kind==='sample'?'Reset recorded demo?':'Delete this batch?',`<p>The visible records, notes and corrections for <b>${esc(active.name)}</b> will be removed. Other batches will stay unchanged.</p>${actionRow(btn('close','Cancel'),btn('delete',active.kind==='sample'?'Reset demo':'Delete batch','btn danger'))}`)
  case 'delete':
   if(serverMode)await change('delete')
   else if(active.kind==='sample')db.batches[db.batches.indexOf(active)]=structuredClone(seed)
   else db.batches.splice(db.batches.indexOf(active),1)
   selectBatch('sample');toast('Workspace updated');return
  case 'sort':
   dir=sort===d.key?-dir:1;sort=d.key;page=1;return renderTable()
  case 'page':case 'previous':case 'next':
   page=action==='page'?Number(d.p):page+(action==='next'?1:-1)
   renderTable();$('.transactions').scrollIntoView({block:'start'});return
  case 'clear':reset();return render()
  case 'filter':return filterDialog()
  case 'removefilters':filters={};page=1;close();return render()
  case 'apply':
   filters={}
   for(const k of ['credit','invoice','attempts','issue'])if($('#'+k).value)filters[k]=$('#'+k).value
   page=1;close();return render()
  case 'copy':
   try{await navigator.clipboard.writeText(d.hash)}
   catch{
    const node=el.parentElement.querySelector('code')
    node.textContent=d.hash
    const range=document.createRange()
    range.selectNodeContents(node)
    getSelection().removeAllRanges();getSelection().addRange(range)
    node.title='Copy the selected payment hash'
    return
   }
   el.innerHTML=I('tick',17);setTimeout(()=>el.innerHTML=I('copy'),1500);return
  case 'segmentOrder':
   sequence=report.rows.map(o=>o.id);showOrder(d.id);return
  case 'order':return startOrder(d.id)
  case 'back':return showOrder()
  case 'overlap':{
   const o=rowData()
   const other=overlap(active,o,db.batches)
   if(!other)return showOrder()
   const peer=other.orders.find(x=>x.attempts.some(a=>a.hash===o.paid[0].hash))||other.orders.find(x=>x.id===o.id)
   const block=(b,x)=>`<div class="details"><h3>${esc(b.name)}</h3>${line('Order',esc(x.id))}${line('Customer',esc(x.customer))}${line('Amount',ckb(x.due)+' CKB') }${line('Credit count',x.credits)}${x.attempts.map(a=>line(esc(a.state),hashBtn(a.hash))).join('')}</div>`
   dialog('Compare records',block(active,o)+block(other,peer)+'<p class="fine">Credit blocked. Check the source ledger for the correct order and payment history.</p>'+actionRow(btn('back','Back'),btn('linked','Open other order','btn primary','data-batch="'+esc(other.id)+'" data-id="'+esc(peer.id)+'"')))
   return
  }
  case 'linked':selectBatch(d.batch);startOrder(d.id);return
  case 'confirm':return confirmCredit()
  case 'commit':
   if(!$('#ack')?.checked)return
   if(serverMode){
    const b=await change('credit',{order:focused,confirmed:true})
    if(b.shop){
     close();selectBatch(b.id);return
    }
   }else{markCredit(active,focused,now(),db.batches);save()}
   showOrder();return
  case 'slip':return receiptPreview()
  case 'receipt':return rowData().code==='ok'?saveSlip(rowData()):receipt()
  case 'note':return dialog('Add review note',`<label class="field">Note for ${esc(focused)}<textarea id="notes" maxlength="800" rows="5" placeholder="What did you verify?"></textarea></label>${actionRow(btn('back','Back'),btn('savenote','Save note','btn primary'))}`)
  case 'savenote':{
   const text=$('#notes').value.trim()
   if(!text)throw Error('Enter a note before saving.')
   if(serverMode){await change('note',{order:focused,text});showOrder();return}
   active.log.unshift({type:'note',order:focused,text,time:now()})
   save();showOrder();return
  }
  case 'export':return reportDialog()
  case 'filtered':case 'csv':case 'audit':{
   const subset=action==='filtered'?new Set(visibleRows().map(o=>o.id)):null
   const what=subset?'Filtered CSV · '+subset.size+' orders':action==='csv'?'Corrected CSV':'Audit JSON'
   if(serverMode)await change('export',{text:what})
   else active.log.unshift({time:now(),text:what,type:'export'})
   store()
   const name=active.id+'-'+now().slice(0,10)
   if(action!=='audit')download('\uFEFF'+statement(active,false,subset),name+(subset?'-filtered':'')+'.csv','text/csv')
   else download(JSON.stringify({format:'PaidOnce v1',description:origin(active),exported:now(),batch:active,
    summary:{...report.counts,received_shannons:String(report.total),known_fees_shannons:String(report.fees),settled:report.settled,excluded:report.excluded},
    findings:report.rows.map(({id,status,reason,advice})=>({id,status,reason,advice}))},null,2),name+'.json','application/json')
   close();render();toast(what+' prepared');return
  }
  case 'new':
   if(practice)return dialog('Review your orders',`<p>Your CSV files have their own workspace so you can reset practice safely.</p>${actionRow(btn('close','Close'),'<a class="btn primary" href="app.html?offline=1" target="_blank" rel="noopener">Open CSV workspace</a>')}`)
   if(config.hosted)return dialog('Review a CSV',`<p>Keep your store records separate from the public test shop. Open the browser-only workspace and choose New batch there. Your CSV stays in this browser.</p>${actionRow(btn('close','Cancel'),'<a class="btn primary" href="app.html?offline=1" target="_blank" rel="noopener">Open CSV workspace</a>')}`)
   return importDialog()
  case 'template':return download(statement(seed,true),'template.csv','text/csv')
  case 'file':$('#file').value='';$('#file').click();return
  case 'import':
   if(!draft)return
   draft.name=$('#batchname').value.trim()||'Store checkout'
   if(serverMode)draft=await change('import',{data:draft})
   else db.batches.unshift(draft)
   selectBatch(draft.id);draft=null;toast('Batch reconciled');return
  case 'replay':
   selectBatch('sample');startOrder(report.rows.find(o=>o.code==='missing')?.id||seed.orders[0].id);return
  case 'sale':{
   if(saleBusy||!serverMode||connecting||config.lab!=='ready')return
   let key=id().replaceAll('-','')
   try{const pending=localStorage.getItem('po-pending');if(/^[0-9a-f]{32}$/.test(pending))key=pending}catch{}
   saleBusy=true;el.disabled=true;el.textContent='Waiting for payment…'
   if($('#outage'))$('#outage').disabled=true
   try{
    try{localStorage.setItem('po-pending',key)}catch{}
    const sale=await api('sale',{key,interrupt})
    replaceBatch(sale)
    try{localStorage.removeItem('po-pending')}catch{}
    selectBatch(sale.id)
   }catch(err){
    if(config.cloud){
     if(!await settings())config.lab='starting'
     if(config.lab!=='ready')monitorFiber()
    }
    try{await sync()}catch{throw Error('We couldn’t confirm payment. Reopen this checkout to check the saved order before paying again.')}
    if(db.batches.some(b=>b.id===key)){try{localStorage.removeItem('po-pending')}catch{};selectBatch(key);return}
    throw err
   }finally{
    saleBusy=false
    if(view==='lab')render()
   }
   return
  }
  case 'allnodes':
   if(serverMode){
    el.textContent='Checking invoices…';await change('check');toast('Checked the batch on the receiving node.');return
   }
   return checkBatch(el)
  case 'verify':{
   const row=rowData(), batch=active
   if(serverMode){
    el.textContent='Checking…'
    await change('check',{order:row.id})
    if(active.id===batch.id&&focused===row.id&&modal.open&&el.isConnected)showOrder()
    return
   }
   el.disabled=true;el.textContent='Checking…'
   try{
    const {attempts}=await api('evidence',{hashes:row.attempts.map(a=>a.hash),network:batch.network,source:batch.kind})
    unchanged()
    if(active!==batch || row.id!==focused || !modal.open||!el.isConnected)return
    const before=structuredClone(row.attempts)
    if(attempts.length!==before.length||attempts.some((a,i)=>a.hash!==before[i].hash||a.network!==batch.network))throw Error('Node result does not match this order.')
    row.attempts.forEach((a,i)=>Object.assign(a,attempts[i]))
    active.log.unshift({type:'lookup',time:now(),order:row.id,before,after:structuredClone(row.attempts)})
    save();showOrder()
   }finally{el.disabled=false;el.textContent='Check node'}
   return
  }
 }
}
document.addEventListener('click',e=>{
 if(e.target===modal){
  const r=modal.getBoundingClientRect()
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()
  return
 }
 const el=e.target.closest('[data-do]')
 if(el?.matches('a'))e.preventDefault()
 if(!el||el.disabled||writing)return
 const mutates=serverMode&&['commit','renameok','savenote','sale','verify','allnodes','checksale','late','import','delete','filtered','audit','csv'].includes(el.dataset.do)
 if(mutates){writing=true;el.disabled=true;document.body.setAttribute('aria-busy','true')}
 act(el).catch(err=>warn(err.message)).finally(()=>{
  if(mutates){writing=false;document.body.removeAttribute('aria-busy');if(el.isConnected)el.disabled=false}
 })
})
document.addEventListener('input',e=>{
 if(['q','q2'].includes(e.target.id)){
  search=e.target.value;$(e.target.id==='q'?'#q2':'#q').value=search;page=1;renderTable()
 }
 if(e.target.id==='ack')$('[data-do="commit"]').disabled=!e.target.checked
})
document.addEventListener('change',e=>{
 if(e.target.id==='outage'&&!saleBusy){interrupt=e.target.checked;render();$('#outage')?.focus({preventScroll:true});return}
 if(e.target.id==='file'&&e.target.files.length)preview(e.target.files[0]).catch(err=>warn(err.message))})
for(const ev of ['dragover','dragleave','drop'])document.addEventListener(ev,e=>{
 e.preventDefault()
 const drop=e.target.closest('#drop')
 if(!drop)return
 drop.classList.toggle('over',ev==='dragover')
 if(ev==='drop')preview(e.dataTransfer.files[0]).catch(err=>warn(err.message))
})
function hint(el){
 const tip=$('.maphint')
 if(!tip)return
 const o=report.rows.find(r=>r.id===el?.dataset.id)
 tip.hidden=!o
 if(o){
  tip.textContent=o.id+' · '+findingOf(o)+' · '+ckb(o.due)+' CKB'
  tip.style.top=el.parentElement.offsetTop+'px'
 }
}
for(const event of ['pointerover','focusin','focusout','pointerout'])document.addEventListener(event,e=>{
 const target=e.target.closest('[data-do="segmentOrder"]')
 if(target)hint(event.endsWith('out')?null:target)
})
document.addEventListener('keydown',e=>{
 if(e.target.matches('[data-do="segmentOrder"]')&&['ArrowRight','ArrowLeft'].includes(e.key)){
  e.preventDefault()
  const next=e.key==='ArrowRight'?e.target.nextElementSibling:e.target.previousElementSibling
  if(next){e.target.tabIndex=-1;next.tabIndex=0;next.focus()}
  return
 }
 if((e.key==='Enter'||e.key===' ')&&e.target.matches('tr[data-do]')){e.preventDefault();e.target.click();return}
 if(modal.open&&modal.classList.contains('drawer')&&['ArrowLeft','ArrowRight'].includes(e.key)){
  e.preventDefault();stepOrder(e.key==='ArrowLeft'?-1:1);return
 }
 if(e.key==='Escape'&&!modal.open&&$('#quickSearch')&&!$('#quickSearch').hidden){$('#quickSearch').hidden=true;renderTable()}
 if(e.key==='/'&&!modal.open&&$('#q')&&!e.target.closest('input,textarea,select')){e.preventDefault();openSearch()}
})
window.addEventListener('storage',e=>{if(!connecting&&!serverMode&&e.key===key&&e.newValue){close();db=JSON.parse(e.newValue);reset();render();toast('Updated from another tab')}})
function prepare(paused=false){
 const shop=location.hash==='#lab'
 const intro=shop?shopView({config:{cloud:true,lab:paused?'offline':'starting'},db:{batches:[]},btn,esc,saleBusy:false,interrupt}):
  `<div class="cloud-wake"><img src="assets/mark.svg" alt=""><h1>${paused?'Your ledger is taking longer to open':'Opening your ledger'}</h1>
   <p>${paused?'Allow site cookies and check your connection. Your saved orders stay separate from the practice ledger.':'We’re connecting to the test shop. You can work through a missed payment while it opens.'}</p>
   <a href="app.html?demo=1" target="_blank" rel="noopener">Explore 96 practice orders</a> ${paused?btn('reconnect','Try again','btn primary'):''}</div>`
 root.innerHTML=`<header class="top"><div class="bar"><a class="brand" href="./" aria-label="PaidOnce home">${wordmark()}</a><a class="link" href="app.html?demo=1">Practice ledger</a></div></header><main class="content view-lab">${intro}</main>`
}
const pause=ms=>new Promise(done=>setTimeout(done,ms))
async function connect(){
 connecting=true
 const deadline=Date.now()+180000
 const delay=setTimeout(()=>prepare(),location.hash==='#lab'?0:800)
 try{
  while(Date.now()<deadline){
   if(await settings()){
    serverMode=true
    try{await sync();connecting=false;return true}
    catch(e){if(e.message.includes('Allow cookies'))break}
   }
   await pause(2700)
  }
  paused=true;prepare(true)
  return false
 }finally{clearTimeout(delay)}
}
const versionOf=ledger=>ledger.batches.map(b=>[b.id,b.rev,!!b.shop?.archived].join(':')).join()
function monitorFiber(){
 if(monitoring)return
 monitoring=true
 const deadline=Date.now()+200000
 async function waitForFiber(){
  if(writing||modal.open){setTimeout(waitForFiber,2000);return}
  if(config.lab!=='ready')await settings()
  if(config.lab!=='ready'&&Date.now()<deadline){setTimeout(waitForFiber,3500);return}
  if(config.lab!=='ready')config.lab='offline'
  if(writing||modal.open){setTimeout(waitForFiber,1500);return}
  monitoring=false
  if(view==='lab'||active.shop)render()
  else if(config.lab==='ready')toast('Fiber is ready. Open Checkout to try a payment.')
 }
 setTimeout(waitForFiber,3000)
}
async function boot(){
 const response=await fetch(practice?'scenarios.json':'sample.json')
 seed=await response.json()
 if(practice){
  exercises=seed;seed=exercises[0]
  if(cloudHost)fetch('/healthz',{cache:'no-store',signal:AbortSignal.timeout(12000)}).catch(()=>{})
 }else if(cloudHost&&!params.has('offline')){
  if(!await connect())return
 }else await settings()
 serverMode=!!config.ledger
 if(serverMode){
  if(!db)await sync()
  try{
   const pending=localStorage.getItem('po-pending')
   if(pending&&db.batches.some(b=>b.id===pending)){db.selected=pending;history.replaceState(null,'',location.pathname);store();localStorage.removeItem('po-pending')}
  }catch{}
 }else{
  try{db=JSON.parse(localStorage.getItem(key))}catch{persistent=false}
  if(!db?.batches?.length){db={selected:seed.id,batches:structuredClone(practice?exercises:[seed])};store()}
 }
 const route=location.hash.slice(1)
 if(Object.hasOwn(pages,route)&&!(practice&&route==='lab'))view=route
 if(route==='sample'&&!practice){db.selected='sample';store()}
 render()
 if(route==='sample'&&!practice){startOrder('PO-1084');history.replaceState(null,'',location.pathname+location.search)}
 // Reopening a bookmarked checkout in this tab can change only the fragment.
 // In that case the browser keeps the document and does not run boot again.
 window.addEventListener('hashchange',()=>{
  const next=location.hash.slice(1)||'overview'
  if(writing||saleBusy){
   history.replaceState(null,'',location.pathname+location.search+(view==='overview'?'':'#'+view))
   return
  }
  if(next==='sample'&&!practice){selectBatch('sample');startOrder('PO-1084');return}
  if(Object.hasOwn(pages,next))go(next)
 })
 if(serverMode)window.addEventListener('focus',async()=>{
  if(modal.open||writing||saleBusy)return
  const revision=versionOf(db),was=config.lab
  try{
   if(config.cloud&&!await settings())config.lab='starting'
   if(config.cloud&&config.lab!=='ready')monitorFiber()
   if(!writing&&!modal.open&&was!==config.lab)render()
   await sync()
   if(!writing&&!modal.open&&revision!==versionOf(db))render()
  }catch{toast('Can’t reach the store. Check the server before saving.')}
 })
 if(config.lab==='starting'||config.cloud&&config.lab==='offline')monitorFiber()
}
boot().catch(err=>{root.innerHTML=`<div class="cloud-wake"><h1>Couldn’t load this workspace</h1><p>${esc(err.message)}</p>${btn('reconnect','Try again','btn primary')}</div>`;console.error(err)})
