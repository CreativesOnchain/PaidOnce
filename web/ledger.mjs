/** All persisted monetary values are base-10 shannon strings. No floating-point CKB. */
const UNIT = 100000000n
export const labels = { review:'Needs review', pending:'Pending', matched:'Matched' }
export const networks = { Fibd:'Devnet', Fibt:'Testnet', Fibb:'Mainnet' }
const terminal = a => ['Cancelled','Expired'].includes(a.state)
const inflight = a => ['Created','Inflight'].includes(a.sender)
const unpaid = a => terminal(a) && (!a.sender || a.sender==='Failed')
const problems = {
  shared:['Reused payment hash','Two orders refer to the same payment. Check the original order mapping before crediting either customer.'],
  conflict:['Conflicting evidence','The records disagree. Compare the original payment hash on both nodes and check the customer’s receipt.'],
  unknown:['Incomplete evidence','Get the receiving node’s invoice status and amount for every attempt. Keep the order open until all records agree.'],
  twice:['Multiple payments','Two or more invoices settled for this order. Check each payment with the buyer before considering a refund.'],
  over:['Duplicate credit','The store ledger recorded more than one credit. Check delivery history before making a manual adjustment.'],
  short:['Amount mismatch','The settled amount differs from the order total. Verify the invoice amount and agree on the difference with the buyer.'],
  race:['Another attempt is open','At least one invoice is paid and another can still settle. Check the other attempt on the node before recording a credit.'],
  missing:['Missing credit','One invoice shows as paid, but the store has no credit for this order. Check the original payment and the order history before adding a credit.'],
  ok:['Reconciled','The invoice matches the order total. The store recorded one credit. You can give the buyer a receipt.'],
  unbacked:['Unconfirmed credit','The store has a credit without a confirmed payment. Check the receiving node before changing the ledger.'],
  held:['Payment held','The payment is on hold. Wait for the store’s node to confirm it has been paid, cancelled or expired.'],
  wait:['Awaiting payment','The invoice can still settle. Check the same payment hash again before asking the customer to pay.'],
  closed:['No settled payment','All invoices are closed. Confirm the order is still due and check for other attempts before considering a new invoice.'],
}
export function shannons(s) {
  if (!/^(0|[1-9]\d{0,11})(\.\d{1,8})?$/.test(s)) throw Error('Use a positive CKB amount with up to 8 decimal places and no commas.')
  const [whole,fraction='']=s.split('.')
  return (BigInt(whole)*UNIT+BigInt(fraction.padEnd(8,'0'))).toString()
}
export function ckb(raw, pretty=true) {
  if(raw==='' || raw==null) return ''
  const val=BigInt(raw), first=val/UNIT
  const frac=String(val%UNIT).padStart(8,'0').replace(/0+$/,'').padEnd(2,'0')
  return (pretty ? first.toLocaleString('en-US') : String(first))+'.'+frac
}
function resolve(order,bad,shared) {
  const list=order.attempts, paid=list.filter(a=>a.state==='Paid')
  if(shared) return 'shared'
  if(bad || list.some(a=>a.sender==='Success' && a.state!=='Paid' || a.state==='Paid' && a.sender && a.sender!=='Success' || terminal(a)&&inflight(a) || a.state==='Received'&&a.sender==='Failed')) return 'conflict'
  if(paid.length>1) return 'twice'
  if(order.credits>1) return 'over'
  if(!list.length || list.some(a=>!a.hash||!a.amount||a.state==='Unknown')) return 'unknown'
  if(paid.length) {
    if(paid[0].amount!==order.due) return 'short'
    if(list.some(a=>a.state!=='Paid'&&!unpaid(a))) return 'race'
    return order.credits===0?'missing':'ok'
  }
  if(order.credits) return 'unbacked'
  if(list.some(a=>a.state==='Received'||inflight(a))) return 'held'
  if(list.every(unpaid)) return 'closed'
  return 'wait'
}
export function reconcile(batch) {
  const seen=new Map(), shared=new Set(), bad=new Set(), counts={matched:0,review:0,pending:0}
  let total=0n, fees=0n, settled=0, feeCount=0, excluded=0
  for(const o of batch.orders) for(const a of o.attempts){
    if(!a.hash) continue
    const old=seen.get(a.hash)
    if(a.network!==batch.network) bad.add(a.hash)
    if(old){
      if(old.id!==o.id) shared.add(a.hash)
      if(['amount','state','network','sender','fee'].some(k=>old.a[k]!==a[k])) bad.add(a.hash)
    }else seen.set(a.hash,{id:o.id,a})
  }
  for(const [hash,{a}] of seen){
    if(bad.has(hash) || a.state==='Paid'&&!a.amount) {excluded++;continue}
    if(a.state==='Paid'){
      settled++
      total+=BigInt(a.amount)
      if(a.fee!=='' && a.fee!=null){fees+=BigInt(a.fee);feeCount++}
    }
  }
  const rows=batch.orders.map(o=>{
    const code=resolve(o,o.attempts.some(a=>bad.has(a.hash)),o.attempts.some(a=>shared.has(a.hash)))
    const status=code==='ok'?'matched':['held','wait'].includes(code)?'pending':'review'
    counts[status]++
    const [reason,advice]=problems[code]
    const paid=o.attempts.filter(a=>a.state==='Paid')
    const invoice=paid.length>1?paid.length+' paid':paid.length?'Paid':o.attempts.find(a=>a.state==='Received')?.state||o.attempts.find(a=>a.state==='Open')?.state||o.attempts.at(-1)?.state||'Unknown'
    return {...o,code,status,reason,advice,invoice,paid}
  })
  return {total,fees,settled,feeCount,rows,counts,excluded,unique:seen.size}
}
export function overlap(batch,row,otherBatches=[]) {
  if(row?.code!=='missing')return
  const id=row.id, hash=row.paid[0].hash
  // A reload can show stale information. A distinct successful attempt for an
  // already credited order is just as dangerous as a reused payment hash.
  return otherBatches.find(b=>b.network===batch.network && b.id!==batch.id && b.orders.some(o=>{
    if(o.id!==id) return o.attempts.some(a=>a.hash===hash)
    if(o.credits>0 || o.due!==row.due || o.customer!==row.customer) return true
    return o.attempts.some(a=>!row.attempts.some(current=>current.hash===a.hash) && !unpaid(a))
  }))
}
export function markCredit(batch,id,time,otherBatches=[]) {
  const row=reconcile(batch).rows.find(o=>o.id===id)
  if(row?.code!=='missing') throw Error('Credit blocked. Review the latest evidence for this order.')
  const hash=row.paid[0].hash
  if(overlap(batch,row,otherBatches)) throw Error('An overlapping batch shows another credit, attempt or assignment. Check Batches before correcting this order.')
  batch.orders.find(o=>o.id===id).credits=1
  batch.log.unshift({type:'credit',order:id,time,hash,amount:row.due,from:0,to:1})
}

export const fields=['order_id','customer','expected_ckb','credit_count','payment_hash','invoice_ckb','invoice_status','sender_status','fee_ckb','network','checked_utc']
export function parseCSV(source) {
  const data=source.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')+'\n'
  const rows=[]
  let field='',row=[],quoted=false,ended=false
  for(let i=0;i<data.length;i++){
    const c=data[i]
    if(quoted){
      if(c!=='"') field+=c
      else if(data[i+1]==='"') {field+='"';i++}
      else {quoted=false;ended=true}
    }else if(c===','||c==='\n'){
      row.push(field.trim());field='';ended=false
      if(c==='\n'){if(row.some(Boolean)) rows.push(row);row=[]}
    }else if(c==='"' && !field && !ended) quoted=true
    else if(c==='"'||ended) throw Error('Invalid quotation marks in CSV.')
    else field+=c
  }
  if(quoted) throw Error('Unclosed CSV quote.')
  return rows
}
function safeText(s,max) {
  return s.length<=max && !/^[=+@\-\uFF1D\uFF0B\uFF0D\uFF20]|[\x00-\x1f\x7f]/.test(s)
}
export function readBatch(source,name,id,time) {
  const [header,...lines]=parseCSV(source)
  if(!header||!lines.length||lines.length>2000) throw Error('Choose a CSV with headers and 1 to 2,000 attempts.')
  if(new Set(header).size!==header.length || [...fields.slice(0,5),'network'].some(k=>!header.includes(k))) throw Error('Use the CSV template. Include order_id, customer, expected_ckb, credit_count, payment_hash and network.')
  const bag=new Map()
  let network=''
  for(const [pos,line] of lines.entries()){
    const fail=msg=>{throw Error('Row '+(pos+2)+' · '+msg)}
    if(line.length!==header.length) fail('Wrong number of columns.')
    const get=k=>line[header.indexOf(k)]||''
    const value=k=>{try{return shannons(get(k))}catch(e){fail(e.message)}}
    const key=get('order_id'),customer=get('customer'),due=value('expected_ckb'),n=get('credit_count')
    if(!key||!safeText(key,48)||!safeText(customer,80)) fail('Check order ID and customer. Avoid formulas and control characters.')
    if(!/^(0|[1-9]\d{0,4})$/.test(n)||due==='0') fail('Expected amount must be positive. Credit count must be a whole number.')
    network ||= get('network')
    if(!Object.hasOwn(networks,network)||network!==get('network')) fail('Use one network per file. Choose Fibd, Fibt or Fibb.')
    if(get('asset') && get('asset')!=='CKB') fail('Only native CKB is supported.')
    const hash=get('payment_hash').toLowerCase()
    if(hash && !/^0x[0-9a-f]{64}$/.test(hash)) fail('Use 0x followed by 64 hex characters for the payment hash.')
    const state=get('invoice_status')||'Unknown',sender=get('sender_status')
    if(!['Paid','Open','Received','Cancelled','Expired','Unknown'].includes(state)) fail('Unrecognized Fiber invoice status.')
    if(!['','Success','Failed','Inflight','Created'].includes(sender)) fail('Unrecognized sender status.')
    const amount=get('invoice_ckb')?value('invoice_ckb'):'',fee=get('fee_ckb')?value('fee_ckb'):''
    if(amount==='0') fail('Invoice amounts must be positive.')
    const checked=get('checked_utc')
    if(checked&&(!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/.test(checked)||isNaN(Date.parse(checked)))) fail('Use an ISO timestamp with timezone for checked_utc.')
    if(!bag.has(key)) bag.set(key,{id:key,customer,due,credits:Number(n),attempts:[]})
    const o=bag.get(key)
    if(o.due!==due||o.credits!==Number(n)||o.customer!==customer) fail('Conflicting order details. Repeat the same customer, due amount and credit count for each attempt.')
    const a={hash,amount,state,sender,fee,network,checked}
    const duplicate=hash && o.attempts.find(x=>x.hash===hash)
    if(duplicate){
      if(['amount','state','sender','fee'].some(k=>duplicate[k]!==a[k])) fail('Conflicting snapshots of one hash. Keep the latest verified record.')
    }else o.attempts.push(a)
  }
  return {name,id,kind:'import',created:time,orders:[...bag.values()],network,log:[]}
}
const csvLine=values=>values.map(s=>'"'+String(s??'').replace(/"/g,'""')+'"').join(',')
export function statement(batch,template=false,subset=null) {
  const head=template?fields:[...fields,'status','finding','local_credit_utc','source']
  const lines=[csvLine(head)]
  for(const o of reconcile(batch).rows) if(!subset||subset.has(o.id)) for(const a of o.attempts){
    const vals=[o.id,o.customer,ckb(o.due,false),o.credits,a.hash,ckb(a.amount,false),a.state,a.sender,ckb(a.fee,false),batch.network,a.checked]
    if(!template) vals.push(labels[o.status],o.reason,batch.log.find(e=>e.type==='credit'&&e.order===o.id)?.time||'',batch.kind)
    lines.push(csvLine(vals))
  }
  return lines.join('\r\n')+'\r\n'
}
