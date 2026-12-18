// Checkout is an actual test shop. Never initiate payment on page load.
import {icon as I} from './art.mjs'
import {ckb} from './ledger.mjs'

export function shopView({config,db,btn,esc,saleBusy,interrupt}){
 const live=config.ledger&&config.lab==='ready'
 const starting=config.lab==='starting'
 const available=live||starting||config.cloud
 const recent=db.batches.filter(b=>b.shop)
 const copy=live?'Pay for a print with test CKB. Leave the interruption on to recover the order yourself.':
   starting?'The shop is opening a Fiber channel. Choose how checkout should go. The payment button will turn on automatically.':
   config.lab==='offline'?'The test channel is offline. You can still review a saved payment.':
   'Open a recorded payment from a real Fiber test node. The buyer paid, but the store still shows the order as unpaid.'
 return `<div class="shopintro"><h1>${available?'Test checkout':'Recorded checkout'}</h1><p>${copy}</p></div>
 ${available&&!live?`<aside class="practice" role="status"><div><b>${starting?'Connecting to Fiber':'Checkout paused'}</b><span>${starting?'After a period of inactivity, this can take a minute or two.':'Check your connection and allow site cookies.'}</span></div>
 ${!starting?'<a href="app.html#lab" data-do="reconnect">Try again</a>':''}<a href="app.html?demo=1" target="_blank" rel="noopener">Explore 96 orders</a></aside>`:''}
 ${available?`<div class="counter">
  <div class="artwall"><div class="mount"><img src="assets/tidal.svg" alt="Tidal Study, a vermilion sun above fine green waves"></div></div>
  <div class="sale">
   <span class="press">${I('bag',17)}Offset Press</span>
   <h2>Tidal Study</h2>
   <p>One numbered digital print. Download the original SVG once the shop confirms payment.</p>
   <div class="priceline"><span>Order total</span><b>125 test CKB</b></div>
   <label class="outage"><input id="outage" type="checkbox" ${interrupt?'checked':''} ${saleBusy?'disabled':''}><span><strong>Interrupt the payment notification</strong><small>${interrupt?'Your payment will go through, but the shop will miss it. You’ll fix the order next.':'The shop will accept the notification and unlock the print automatically.'}</small></span></label>
   ${config.hosted&&recent.length>=6?'<p>You’ve used all six test checkouts. Reopen a recent order below to pick up where you left off.</p>':btn('sale',saleBusy?'Waiting for payment…':live?'Pay 125 test CKB '+I('arrow',18):starting?'Connecting to Fiber…':'Checkout paused','btn primary',saleBusy||!live?'disabled':'')}
   <small class="safety">Fiber devnet · Test funds provided. No wallet needed.</small>
  </div></div>`:btn('replay','Review the payment '+I('arrow',16),'btn primary')}
 ${recent.length?`<section class="card scenarios"><div class="table-tools"><h2>Recent checkouts</h2>${btn('orders','All batches '+I('arrow',14),'link')}</div>
 ${recent.slice(0,3).map(b=>btn('batch',`<span class="tile">${I(b.shop.edition?'check':'bag')}</span><div class="grow"><strong>${esc(b.orders[0].id)}</strong><small>${b.shop.edition?'Print unlocked':b.orders[0].attempts[0].state==='Paid'?'Paid, awaiting credit':'Check invoice'} · 125 CKB</small></div>${I('next',16)}`,'listrow','data-batch="'+b.id+'"')).join('')}</section>`:''}`
}

export function orderStatus(batch,{btn,hashBtn,live}){
 const shop=batch.shop, o=batch.orders[0], attempt=o.attempts[0]
 const issued=!!shop.edition,paid=attempt.state==='Paid',duplicate=shop.delivery==='duplicate'
 const missed=shop.delivery==='failed'
 const checked=batch.log.some(e=>e.type==='lookup'), archived=!!shop.archived
 const status=issued?(duplicate?'Late notification ignored':missed?'Order recovered':'Order complete'):paid?'Paid, but the print is locked':'Check the original payment'
 const copy=issued?(duplicate?'The shop recognized the original payment. The buyer still has one credit and the same print.':missed?'The store saved one credit. The buyer can now download their print.':'The payment notification arrived and the shop unlocked the print automatically.'):
 !paid?'The order is saved. Check the receiving node before doing anything else. Don’t pay again.':
 missed?'The shop’s Fiber node received 125 test CKB. Checkout missed the notification, so the order still shows as unpaid.':'The shop has no credit for this payment. Check the invoice to recover it.'
 const check=!issued&&(!checked||!paid)
 return `<section class="recovery card">
 <div class="recovery-info" aria-live="polite"><div class="press">${I('bag',16)}Offset Press <span>/</span> ${o.id}</div>
 <h2>${status}</h2><p>${copy}</p>
 ${archived?'<p class="savedproof">This test channel restarted. We kept the original payment hash and confirmation from both Fiber nodes.</p>':''}
 <div class="mini-edition"><img src="assets/tidal.svg" alt=""><div>Tidal Study<small>${issued?'Edition '+shop.edition:'Waiting for store credit'}</small></div></div>
 <div class="track">
 <div><small>Fiber invoice</small><strong class="${paid?'green':'amber'}">${I(paid?'check':'clock',17)}${paid?'Paid':attempt.state}</strong></div>
 <div><small>Notification</small><strong class="${missed&&!duplicate?'amber':'green'}">${duplicate?'Ignored · 200':missed?'Failed · 503':shop.delivery==='delivered'?'Received · 200':'Unconfirmed'}</strong></div>
 <div><small>Store ledger</small><strong>${issued?'1 credit':'0 credits'}</strong></div>
 </div>
 <div class="recover-actions">
 ${issued?`<a class="btn primary" data-print download href="/api/print/${batch.id}">${I('download',17)}Download print</a>`:
   check?btn('checksale',I('refresh',16)+(archived?'Check saved payment':'Check payment'),'btn primary',live?'':'disabled'):btn('recover',I('check',17)+'Credit order','btn primary',live?'':'disabled')}
 ${issued&&!duplicate&&live?btn('late','Replay notification'):''}
 ${btn('shoporder',issued?'View receipt':'Order details','link')}
 </div>
 ${issued&&!duplicate&&live?'<small>Replay the original notice to test a late delivery. This won’t send CKB.</small>':!live&&!issued?'<small>'+(archived?'Wait for the shop to reconnect before checking the saved payment.':'Wait for the test shop to connect before checking this order.')+'</small>':checked&&!issued&&paid?'<small class="green">'+(archived?'The saved Fiber receipt confirms one payment of 125 test CKB.':'The receiving node confirms one payment for 125 CKB.')+'</small>':''}
 </div>
 <div class="poster"><img alt="" src="assets/tidal.svg"><div><b>Tidal Study</b><small>${issued?'Edition '+shop.edition:'Waiting for store credit'}</small></div></div>
 </section>
 <div class="evidencebar"><div>Payment hash ${hashBtn(attempt.hash)}</div>${batch.balances.after?`<div>Channel balance <b>${ckb(batch.balances.before)} → ${ckb(batch.balances.after)} CKB</b></div>`:''}${btn('story','View activity '+I('arrow',15),'link')}</div>`
}
