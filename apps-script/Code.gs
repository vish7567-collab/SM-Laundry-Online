/** SM Laundry Google Apps Script backend. Deploy as Web App, execute as owner. */
const SHEETS = {orders:'Orders', collections:'Collections', institutions:'Institutions', rates:'Rates', users:'Users'};
const DEFAULT_RATES = {
 'Steam Ironing': {'Saree':40,'Blouse':15,'Churidar set':45,'Jeans':25,'T Shirt':20,'Dress long':30,'Skirt':15,'Dhothi':20,'Shirt':20,'Pant':20,'Jubba':20,'Blanket':250,'Curtain (Small)':60,'Curtain (Long)':80,'Bedsheet':100,'Bedsheet King Size':120,'Pillow Cover':20},
 'Laundry': {'Pattusaree':250,'Saree':100,'Blouse':30,'Churidar Set':90,'Jeans':50,'T Shirt':40,'Dress long':50,'Skirt':30,'Dhothi':60,'Shirt':50,'Pant':60,'Jubba':60,'Baniyan':30,'Coat':250,'Blanket':250,'Curtain (Small)':60,'Curtain (Long)':80,'Bedsheet':100,'Bedsheet King Size':120,'Pillow Cover':20},
 'Washing and Ironing': {}
};
function doGet(e){ try { const p=(e&&e.parameter)||{}; const action=p.action||'listOrders'; if(action==='health')return out({result:'success',message:'SM Laundry API is running'}); if(action==='setupStatus')return out({result:'success',needsSetup:!hasAdmin()}); if(!auth(p.token))return out({result:'error',message:'Session expired. Please login again.'}); touch(p.token); return routeGet(action,p); } catch(err){return out({result:'error',message:String(err)});} }
/**
 * Diagnostic logging is buffered in memory and written ONLY when a POST fails.
 * Successful requests perform no DebugLog spreadsheet writes, keeping saves fast.
 */
function writeDebugLog(stage, action, details) {
  try {
    const ss = db();
    let sh = ss.getSheetByName('DebugLog');
    if (!sh) {
      sh = ss.insertSheet('DebugLog');
      sh.getRange(1, 1, 1, 4).setValues([['Timestamp', 'Stage', 'Action', 'Details']]);
      sh.setFrozenRows(1);
    }
    sh.appendRow([new Date(), String(stage || ''), String(action || ''), String(details || '')]);
  } catch (logErr) {
    Logger.log('DEBUG LOG WRITE FAILED: ' + String(logErr));
  }
}

function doPost(e) {
  let action = '';
  let stage = 'ENTERED';
  const trace = [];
  const mark = (name, details) => trace.push(name + (details ? ': ' + details : ''));
  try {
    const raw = (e && e.postData && e.postData.contents) || '{}';
    mark('ENTERED', 'Body length ' + raw.length);

    stage = 'PARSE_JSON';
    const d = JSON.parse(raw);
    action = String(d.action || '');
    mark('PARSE_JSON', 'Success');

    if (action === 'setupAdmin') return setupAdmin(d);
    if (action === 'login') return login(d);

    stage = 'AUTH';
    const token = d._token || '';
    if (!auth(token)) {
      mark('AUTH_FAILED', 'Session token rejected');
      writeDebugLog('AUTH_FAILED', action, trace.join(' | '));
      return out({result:'error', message:'Session expired. Please login again.'});
    }
    mark('AUTH', 'Success');

    stage = 'TOUCH_SESSION';
    touch(token);
    mark('TOUCH_SESSION', 'Success');

    stage = 'ROUTE_POST';
    mark('ROUTE_POST', 'Started');
    const result = routePost(action, d);
    return result;

  } catch (err) {
    const errorText = err && err.stack ? err.stack : String(err);
    mark('ERROR', errorText);
    writeDebugLog('ERROR_AT_' + stage, action, trace.join(' | '));
    Logger.log('DOPOST ERROR at ' + stage + ': ' + errorText);
    return out({result:'error', message:String(err)});
  }
}

function out(o){return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON)}
function db(){return SpreadsheetApp.getActiveSpreadsheet()||SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('DB_ID'));}
function setupDatabase(){const ss=SpreadsheetApp.getActiveSpreadsheet();if(!ss)throw new Error('Create or open a Google Spreadsheet, then run setupDatabase from its bound Apps Script.');PropertiesService.getScriptProperties().setProperty('DB_ID',ss.getId());const defs={Orders:['id','date','isoDate','time','name','phone','count','service','items','extraCharge','collection','details','amount','status','created_at'],Collections:['id','order_id','phone','received_amount','received_date','instrument_type','created_at'],Institutions:['id','institution_name','mobile_number','status','created_at','updated_at'],Rates:['id','service_type','item_name','rate','created_at','updated_at'],Users:['id','username','salt','password_hash','created_at']};Object.keys(defs).forEach(n=>{let sh=ss.getSheetByName(n)||ss.insertSheet(n);if(sh.getLastRow()===0)sh.appendRow(defs[n]);});const sh=ss.getSheetByName('Rates');if(sh.getLastRow()===1){let rows=[];Object.keys(DEFAULT_RATES).forEach(s=>Object.keys(DEFAULT_RATES[s]).forEach(i=>rows.push([uid(),s,i,DEFAULT_RATES[s][i],new Date(),new Date()])));if(rows.length)sh.getRange(2,1,rows.length,6).setValues(rows);}return 'Database sheets initialized';}
function hasAdmin(){try{return rows('Users').length>0}catch(e){return false}}
function setupAdmin(d){
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(10000)) return out({result:'error',message:'Setup is busy. Please try again.'});
  try {
    if(hasAdmin()) return out({result:'error',message:'Admin already configured. Use login.'});
    const username=String(d.username||'').trim(),password=String(d.password||'');
    if(username.length<4||password.length<10) return out({result:'error',message:'Username must be at least 4 characters and password at least 10 characters.'});
    const sh=db().getSheetByName('Users');
    if(!sh) return out({result:'error',message:'Run setupDatabase() first.'});
    const salt=uid();
    sh.appendRow([uid(),username,salt,hash(password,salt),new Date()]);
    return out({result:'success',message:'Admin created'});
  } finally { lock.releaseLock(); }
}
function login(d){const username=String(d.username||''),password=String(d.password||'');const u=rows('Users').find(x=>x.username===username);if(!u||u.password_hash!==hash(password,u.salt))return out({result:'error',message:'Invalid username or password'});const token=uid()+uid();CacheService.getScriptCache().put('sess_'+token,username,600);return out({result:'success',token:token,username:username});}
function auth(t){return !!t&&!!CacheService.getScriptCache().get('sess_'+t)}function touch(t){const c=CacheService.getScriptCache(),u=c.get('sess_'+t);if(u)c.put('sess_'+t,u,600)}function hash(p,s){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,s+p).map(b=>(b<0?b+256:b).toString(16).padStart(2,'0')).join('')}
function uid(){return Utilities.getUuid()}function sheet(n){const s=db().getSheetByName(n);if(!s)throw new Error('Missing sheet '+n+'; run setupDatabase().');return s}
function rows(n){const sh=sheet(n),v=sh.getDataRange().getValues();if(v.length<2)return[];const h=v[0].map(String);return v.slice(1).filter(r=>r.some(x=>x!==''&&x!==null)).map(r=>{let o={};h.forEach((k,i)=>o[k]=r[i]);return o;});}
function save(n,o,key){const sh=sheet(n),v=sh.getDataRange().getValues(),h=v[0].map(String),idx=h.indexOf(key),id=String(o[key]||'');for(let i=1;i<v.length;i++){if(String(v[i][idx])===id){h.forEach((k,j)=>{if(o[k]!==undefined)sh.getRange(i+1,j+1).setValue(o[k]);});return;}}sh.appendRow(h.map(k=>o[k]===undefined?'':o[k]));}
function routeGet(a,p){if(a==='verifyOrder'){
  const id=String(p.id||'').trim(), sh=sheet('Orders'), lastRow=sh.getLastRow(), lastCol=sh.getLastColumn();
  if(!id||lastRow<2)return out({result:'success',records:[]});
  const headers=sh.getRange(1,1,1,lastCol).getValues()[0].map(String), idCol=headers.indexOf('id')+1;
  if(idCol<1)return out({result:'error',message:'Orders sheet is missing id column'});
  const ids=sh.getRange(2,idCol,lastRow-1,1).getDisplayValues(), records=[];
  for(let i=0;i<ids.length;i++){if(String(ids[i][0]).trim()===id){const v=sh.getRange(i+2,1,1,lastCol).getValues()[0],o={};headers.forEach((h,j)=>o[h]=v[j]);records.push(o);}}
  return out({result:'success',records:records});
}if(a==='sessionCheck')return out({result:'success',message:'Session active'});if(a==='listInstitutions')return out({result:'success',records:rows('Institutions').filter(x=>x.status==='Active').sort((x,y)=>String(x.institution_name).localeCompare(String(y.institution_name)))});if(a==='getInstitutionMobile'){let x=rows('Institutions').find(x=>x.institution_name===p.name);return out({result:'success',mobile_number:x?x.mobile_number:''});}if(a==='listRates'){let r=rows('Rates');if(p.service_type)r=r.filter(x=>x.service_type===p.service_type);return out({result:'success',records:r});}if(a==='dcbReport')return out(dcb(p.phone));if(a==='institutionDailyItemReport')return out(institutionReport(p));if(a==='listOrders'||a==='orders'){
  // Aggregate all collections once rather than filtering the entire collection sheet per order.
  const cs=rows('Collections'); const byOrder={};
  cs.forEach(c=>{const key=String(c.order_id); if(!byOrder[key])byOrder[key]=[]; byOrder[key].push(c);});
  const os=rows('Orders').sort((a,b)=>new Date(b.created_at)-new Date(a.created_at));
  os.forEach(o=>{const es=byOrder[String(o.id)]||[]; o.items=parseItems(o.items); o.collection_entries=es; o.received_total=es.reduce((s,x)=>s+Number(x.received_amount||0),0); o.received_amount=o.received_total; o.received_date=es.length?es[es.length-1].received_date:''; o.instrument_type=es.length?es[es.length-1].instrument_type:'';});
  return out(os);
}return out({result:'error',message:'Unknown GET action: '+a});}
function parseItems(v){if(Array.isArray(v))return v;try{return JSON.parse(v||'[]')}catch(e){return[]}}
function normalizeOrderIsoDate(value){
  if(value instanceof Date && !isNaN(value.getTime())) return Utilities.formatDate(value, 'Asia/Kolkata', 'yyyy-MM-dd');
  const raw=String(value==null?'':value).trim();
  if(!raw) return Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
  let m=raw.match(/^(\d{4}-\d{2}-\d{2})/); if(m) {
    if(/[T ]\d{2}:\d{2}/.test(raw)){const dt=new Date(raw);if(!isNaN(dt.getTime()))return Utilities.formatDate(dt,'Asia/Kolkata','yyyy-MM-dd');}
    return m[1];
  }
  m=raw.match(/^(\d{1,2})[\\/.-](\d{1,2})[\\/.-](\d{4})$/);
  if(m) return m[3]+'-'+String(m[2]).padStart(2,'0')+'-'+String(m[1]).padStart(2,'0');
  const dt=new Date(raw); if(!isNaN(dt.getTime()))return Utilities.formatDate(dt,'Asia/Kolkata','yyyy-MM-dd');
  throw new Error('Invalid order date: '+raw);
}
function normalizeOrderDisplayDate(iso){const p=iso.split('-');return p[2]+'/'+p[1]+'/'+p[0];}
function normalizeOrderTime(value){
  const raw=String(value==null?'':value).trim(); if(!raw)return Utilities.formatDate(new Date(),'Asia/Kolkata','HH:mm:ss');
  if(/^\d{1,2}:\d{2}(:\d{2})?$/.test(raw))return raw.length===5?raw+':00':raw;
  if(/^\d{4}-\d{2}-\d{2}T/.test(raw)){const dt=new Date(raw);if(!isNaN(dt.getTime()))return Utilities.formatDate(dt,'Asia/Kolkata','HH:mm:ss');}
  return raw;
}
function writeOrderDateFields(sh,row,isoDate,displayDate,time){
  // Store date / isoDate / time as text, preventing Sheets locale auto-conversion.
  sh.getRange(row,2,1,3).setNumberFormat('@');
  sh.getRange(row,2,1,3).setValues([[String(displayDate),String(isoDate),String(time)]]);
}
function routePost(a,d){const now=new Date();if(a==='saveRate'||a==='saveRates'){let list=a==='saveRate'?[d]:(d.rates||[]);list.forEach(r=>{let old=rows('Rates').find(x=>x.service_type===r.service_type&&x.item_name===r.item_name);let obj={id:old?old.id:uid(),service_type:r.service_type,item_name:r.item_name,rate:Number(r.rate)||0,created_at:old?old.created_at:now,updated_at:now};save('Rates',obj,'id');});return out({result:'success',message:'Rates saved',saved:list.length});}
if(a==='addInstitution'||a==='updateInstitution'){if(!d.institution_name||!d.mobile_number)return out({result:'error',message:'Institution name and mobile number are required'});let old=d.id?rows('Institutions').find(x=>String(x.id)===String(d.id)):null;save('Institutions',{id:old?old.id:uid(),institution_name:d.institution_name,mobile_number:d.mobile_number,status:d.status||'Active',created_at:old?old.created_at:now,updated_at:now},'id');return out({result:'success',message:'Institution saved'});}
if(a==='deleteInstitution'){let x=rows('Institutions').find(x=>String(x.id)===String(d.id));if(x){x.status='Inactive';x.updated_at=now;save('Institutions',x,'id')}return out({result:'success',message:'Institution deleted'});}
if(a==='deleteOrder'){remove('Orders','id',d.id);return out({result:'success',message:'Order Deleted'});}
if(a==='updateStatus'){let o=findOrder(d.id);const locked=['delivered','part bill','part payment','payment completed'];if(!o||locked.includes(String(o.status||'').trim().toLowerCase())||!['Pending','Completed'].includes(d.status))return out({result:'error',message:'This order status is locked or the requested status is invalid.'});o.status=d.status;save('Orders',o,'id');return out({result:'success',message:'Status Updated'});}
if(a==='updateDelivery'){let o=findOrder(d.id);if(!o)return out({result:'error',message:'Order not found'});if(d.delivered)o.status='Delivered';save('Orders',o,'id');return out({result:'success',message:'Delivery status saved'});}
if(a==='updateDeliveryCollection'){(d.updates||[]).forEach(u=>{let o=findOrder(u.id);if(o&&String(o.status||'').toLowerCase()==='completed'&&u.delivered===true){o.status='Delivered';save('Orders',o,'id');}});return out({result:'success',message:'Delivery status മാത്രം വിജയകരമായി അപ്ഡേറ്റ് ചെയ്തു'});}
if(a==='updateCollection'){let o=findOrder(d.id);if(!o)return out({result:'error',message:'Order not found'});o.collection=Number(d.collection||0);save('Orders',o,'id');return out({result:'success',message:'Collection updated'});}
if(a==='addBulkCollection'||a==='addReconciliation'||a==='updateReconciliation'){
  const amount=Number(d.received_amount),date=String(d.received_date||''),mode=String(d.instrument_type||'');
  if(!(amount>0)||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!['Cash','UPI'].includes(mode)) return out({result:'error',message:'Invalid collection details'});
  let phone=String(d.phone||''),order=null;
  if(a!=='addBulkCollection'){
    order=findOrder(d.id);
    if(!order) return out({result:'error',message:'Order not found'});
    const orderStatus=String(order.status||'').trim().toLowerCase();
    if(!['completed','delivered','part bill'].includes(orderStatus)) return out({result:'error',message:'Only completed or delivered orders can receive reconciliation collections.'});
    const alreadyPaid=rows('Collections').filter(c=>String(c.order_id)===String(order.id)).reduce((sum,c)=>sum+Number(c.received_amount||0),0);
    const billAmount=Number(order.amount||0)+Number(order.extraCharge||0);
    if(alreadyPaid>=billAmount-0.009) return out({result:'error',message:'This order is already fully paid.'});
    if(amount>billAmount-alreadyPaid+0.009) return out({result:'error',message:'Collection amount exceeds the outstanding balance.'});
    phone=phone||String(order.phone||'');
  }
  if(!phone) return out({result:'error',message:'Phone number required'});
  if(a==='addBulkCollection'){
    const phoneKey=phone.replace(/\D/g,'');
    const exists=rows('Orders').some(o=>String(o.phone||'').replace(/\D/g,'')===phoneKey);
    if(!exists) return out({result:'error',message:'Customer not found for this phone number.'});
  }
  const id=uid();
  sheet('Collections').appendRow([id,a==='addBulkCollection'?'':String(d.id||''),phone,amount,date,mode,now]);
  let message='Collection saved. Existing order balances were not changed.';
  if(order){
    const paid=rows('Collections').filter(c=>String(c.order_id)===String(order.id)).reduce((sum,c)=>sum+Number(c.received_amount||0),0);
    const bill=Number(order.amount||0)+Number(order.extraCharge||0);
    order.status=paid+0.00001>=bill?'Payment Completed':'Part Bill';
    save('Orders',order,'id');
    message=order.status==='Payment Completed'?'Payment completed. Collection entry saved.':'Part payment saved. Collection entry saved.';
  }
  return out({result:'success',message:message,collection_id:id});
}
// Fast and idempotent order save/update paths. Search only the ID column, not the full Orders sheet.
if(a==='newOrder'){
  const id=String(d.id||'').trim();
  if(!id||!d.name)return out({result:'error',message:'Order ID and customer name are required'});
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(3000))return out({result:'error',message:'Order save is busy. Please try again.'});
  try {
    const sh=sheet('Orders'), lastCol=sh.getLastColumn();
    const headers=sh.getRange(1,1,1,lastCol).getValues()[0].map(String), idCol=headers.indexOf('id')+1;
    if(idCol<1)throw new Error('Orders sheet is missing id column');
    const lastRow=sh.getLastRow();
    if(lastRow>1){
      const ids=sh.getRange(2,idCol,lastRow-1,1).getDisplayValues();
      const nameCol=headers.indexOf('name')+1, phoneCol=headers.indexOf('phone')+1;
      const amountCol=headers.indexOf('amount')+1, serviceCol=headers.indexOf('service')+1;
      for(let i=0;i<ids.length;i++){
        if(String(ids[i][0]).trim()!==id)continue;
        const v=sh.getRange(i+2,1,1,lastCol).getValues()[0];
        const same=String(v[nameCol-1]||'').trim().toLowerCase()===String(d.name||'').trim().toLowerCase()
          && String(v[phoneCol-1]||'')===String(d.phone||'')
          && String(v[serviceCol-1]||'').trim().toLowerCase()===String(d.service||'').trim().toLowerCase()
          && Math.abs(Number(v[amountCol-1]||0)-Number(d.amount||0))<0.001;
        if(same)return out({result:'success',message:'Order already saved',id:id,duplicate:true});
        return out({result:'error',message:'Duplicate Order ID conflict. Generate a new Order ID and retry.'});
      }
    }
    const isoDate=normalizeOrderIsoDate(d.isoDate||d.date), displayDate=normalizeOrderDisplayDate(isoDate), time=normalizeOrderTime(d.time);
    const order={id:id,date:displayDate,isoDate:isoDate,time:time,name:d.name,phone:d.phone||'',count:Number(d.count||0),service:d.service||'',items:JSON.stringify(d.items||[]),extraCharge:Number(d.extraCharge||0),collection:0,details:d.details||d.detail||'',amount:Number(d.amount||0),status:d.status||'Pending',created_at:now};
    const row=sh.getLastRow()+1;
    sh.getRange(row,1,1,4).setNumberFormat('@');
    sh.getRange(row,1,1,headers.length).setValues([headers.map(k=>order[k]===undefined?'':order[k])]);
    return out({result:'success',message:'Order saved',id:id});
  } finally { lock.releaseLock(); }
}
if(a===''||a==='saveOrder'||a==='editOrder'){
  const id=String(d.id||'');
  if(!id||!d.name)return out({result:'error',message:'Order ID and customer name are required'});
  const sh=sheet('Orders'), lastCol=sh.getLastColumn(), headers=sh.getRange(1,1,1,lastCol).getValues()[0].map(String), idCol=headers.indexOf('id')+1;
  if(idCol<1)throw new Error('Orders sheet is missing id column');
  const match=sh.getRange(2,idCol,Math.max(sh.getLastRow()-1,1),1).createTextFinder(id).matchEntireCell(true).findNext();
  const rowIndex=match?match.getRow():-1;
  const oldValues=match?sh.getRange(rowIndex,1,1,lastCol).getValues()[0]:null;
  let old=null;
  if(oldValues){old={};headers.forEach((h,j)=>old[h]=oldValues[j]);}
  if(old && ['delivered','part bill','part payment','payment completed'].includes(String(old.status||'').trim().toLowerCase())) return out({result:'error',message:'ഈ സ്റ്റാറ്റസിലുള്ള ഓർഡറുകൾ തിരുത്താൻ കഴിയില്ല'});
  const isoDate=normalizeOrderIsoDate(d.isoDate||d.date||(old&&(old.isoDate||old.date)));
  const displayDate=normalizeOrderDisplayDate(isoDate), time=normalizeOrderTime(d.time||(old&&old.time));
  const order={id:id,date:displayDate,isoDate:isoDate,time:time,name:d.name,phone:d.phone||'',count:Number(d.count||0),service:d.service||'',items:JSON.stringify(d.items||[]),extraCharge:Number(d.extraCharge||0),collection:old?Number(old.collection||0):0,details:d.details||d.detail||'',amount:Number(d.amount||0),status:old?old.status:(d.status||'Pending'),created_at:old?old.created_at:now};
  const rowValues=headers.map(k=>order[k]!==undefined?order[k]:(old&&old[k]!==undefined?old[k]:''));
  if(rowIndex>0){sh.getRange(rowIndex,1,1,headers.length).setValues([rowValues]);writeOrderDateFields(sh,rowIndex,isoDate,displayDate,time);}
  else {const r=sh.getLastRow()+1;sh.getRange(r,1,1,headers.length).setValues([rowValues]);writeOrderDateFields(sh,r,isoDate,displayDate,time);}
  return out({result:'success',message:old?'Order updated':'Order saved',id:id});
}
return out({result:'error',message:'Unknown action: '+a});}
function findOrder(id){return rows('Orders').find(x=>String(x.id)===String(id))}function remove(n,k,id){const sh=sheet(n),v=sh.getDataRange().getValues(),idx=v[0].indexOf(k);for(let i=v.length-1;i>=1;i--)if(String(v[i][idx])===String(id)){sh.deleteRow(i+1);return;}}
function dcb(phone){const p=String(phone||'').replace(/[^0-9]/g,'');if(!p)return{result:'error',message:'Valid phone number required'};const os=rows('Orders').filter(o=>String(o.phone||'').replace(/[^0-9]/g,'')===p);if(!os.length)return{result:'error',message:'Customer not found'};const cs=rows('Collections').filter(c=>String(c.phone||'').replace(/[^0-9]/g,'')===p);let t=[];os.forEach(o=>t.push({ref:o.id,txn_date:o.isoDate||o.date,txn_type:'Debit',debit:Number(o.amount||0)+Number(o.extraCharge||0),credit:0,particulars:'Order '+o.id}));cs.forEach(c=>t.push({ref:c.id,txn_date:c.received_date,txn_type:'Credit',debit:0,credit:Number(c.received_amount||0),particulars:'Payment - '+c.instrument_type}));t.sort((a,b)=>String(a.txn_date).localeCompare(String(b.txn_date)));let debit=t.reduce((s,x)=>s+x.debit,0),credit=t.reduce((s,x)=>s+x.credit,0);return{result:'success',customer:{name:os[0].name,phone:os[0].phone},transactions:t,total_debit:debit,total_credit:credit,balance:debit-credit};}
function normalizeInstitutionKey(value){
  return String(value == null ? '' : value)
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase();
}
function normalizeReportDate(value){
  if(value instanceof Date && !isNaN(value.getTime())){
    return Utilities.formatDate(value, 'Asia/Kolkata', 'yyyy-MM-dd');
  }
  if(value === null || value === undefined || value === '') return '';
  if(typeof value === 'number' && isFinite(value)){
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000);
    return Utilities.formatDate(dt, 'UTC', 'yyyy-MM-dd');
  }
  const raw = String(value).trim();
  if(!raw) return '';
  let m = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
  if(m) return m[1] + '-' + String(m[2]).padStart(2,'0') + '-' + String(m[3]).padStart(2,'0');
  m = raw.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
  if(m) return m[3] + '-' + String(m[2]).padStart(2,'0') + '-' + String(m[1]).padStart(2,'0');
  const dt = new Date(raw);
  if(!isNaN(dt.getTime())) return Utilities.formatDate(dt, 'Asia/Kolkata', 'yyyy-MM-dd');
  return '';
}
function institutionReport(p){
  const start = normalizeReportDate(p.start);
  const end = normalizeReportDate(p.end);
  const requestedName = normalizeInstitutionKey(p.institution);
  if(!requestedName || !start || !end || start > end){
    return {result:'error', message:'Invalid institution or date range'};
  }
  const matchedOrders = rows('Orders').filter(o => {
    const orderName = normalizeInstitutionKey(o.name);
    const orderDate = normalizeReportDate(o.isoDate || o.date);
    return orderName === requestedName && !!orderDate && orderDate >= start && orderDate <= end;
  });
  const itemMap = {};
  matchedOrders.forEach(o => {
    const orderDate = normalizeReportDate(o.isoDate || o.date);
    parseItems(o.items).forEach(item => {
      const itemName = String(item.name || item.item_name || item.item || '').trim();
      if(!itemName) return;
      const qty = Number(item.qty ?? item.quantity ?? 0) || 0;
      const amount = Number(item.amount ?? (qty * Number(item.rate || 0))) || 0;
      if(!itemMap[itemName]) itemMap[itemName] = {item:itemName, total:0, amount:0, days:{}};
      itemMap[itemName].total += qty;
      itemMap[itemName].amount += amount;
      itemMap[itemName].days[orderDate] = (itemMap[itemName].days[orderDate] || 0) + qty;
    });
  });
  const reportRows = Object.values(itemMap).map(x => ({...x, rate:x.total ? x.amount / x.total : 0}));
  const dates = [];
  const cursor = new Date(start + 'T12:00:00Z');
  const last = new Date(end + 'T12:00:00Z');
  while(cursor <= last && dates.length < 370){
    dates.push(Utilities.formatDate(cursor, 'UTC', 'yyyy-MM-dd'));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return {
    result:'success', institution:String(p.institution || '').trim(), start, end, dates,
    rows:reportRows,
    totalQty:reportRows.reduce((sum,x) => sum + x.total, 0),
    grandTotal:reportRows.reduce((sum,x) => sum + x.amount, 0),
    matchedOrderCount:matchedOrders.length
  };
}