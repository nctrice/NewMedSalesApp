// Basic PWA DB using IndexedDB
const DB_NAME = 'medsales-db';
const DB_VERSION = 1;
let db;

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      db = e.target.result;
      db.createObjectStore('payments', { keyPath: 'id', autoIncrement: true });
      db.createObjectStore('receivables', { keyPath: 'id', autoIncrement: true });
      db.createObjectStore('stockMoves', { keyPath: 'id', autoIncrement: true });
      const settings = db.createObjectStore('settings', { keyPath: 'key' });
      settings.put({ key: 'currency', value: 'NGN' });
      settings.put({ key: 'openingCash', value: 0 });
    };
    req.onsuccess = (e) => { db = e.target.result; resolve(db); };
    req.onerror = (e) => reject(e);
  });
}

function tx(store, mode='readonly') { return db.transaction(store, mode).objectStore(store); }

// Helpers
const fmt = (n) => Number(n||0).toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2});

// Tabs
const tabButtons = document.querySelectorAll('.tabs button');
const sections = document.querySelectorAll('.tab');
tabButtons.forEach(btn => btn.addEventListener('click', () => {
  tabButtons.forEach(b=>b.classList.remove('active')); btn.classList.add('active');
  sections.forEach(s=>s.classList.remove('active')); document.getElementById(btn.dataset.tab).classList.add('active');
}));

// Register SW
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./service-worker.js');
}

// Request persistent storage to reduce eviction risk (iOS 17+)
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persist();
}

// SETTINGS
async function loadSettings(){
  return new Promise((resolve) => {
    const s = tx('settings');
    const out = {}; const keys = ['company','owner','currency','openingCash']; let remain = keys.length;
    keys.forEach(k=>{ const r = s.get(k); r.onsuccess = () => { out[k] = r.result? r.result.value : (k==='currency'? 'NGN':0); if(--remain===0) resolve(out); } });
  });
}

async function saveSetting(key, value){ return new Promise((resolve)=>{ const s = tx('settings','readwrite'); const req = s.put({key,value}); req.onsuccess = ()=>resolve(); }); }

// PAYMENTS
async function addPayment(rec){ return new Promise((resolve)=>{ const s=tx('payments','readwrite'); const req=s.add(rec); req.onsuccess=()=>resolve(); }); }
async function listPayments(){ return new Promise((resolve)=>{ const s=tx('payments'); const res=[]; s.openCursor().onsuccess=(e)=>{ const cur=e.target.result; if(cur){ res.push(cur.value); cur.continue(); } else resolve(res); } }); }
async function delPayment(id){ return new Promise((resolve)=>{ const s=tx('payments','readwrite'); const req=s.delete(id); req.onsuccess=()=>resolve(); }); }

// RECEIVABLES
async function addRecv(rec){ return new Promise((resolve)=>{ const s=tx('receivables','readwrite'); const req=s.add(rec); req.onsuccess=()=>resolve(); }); }
async function listRecv(){ return new Promise((resolve)=>{ const s=tx('receivables'); const res=[]; s.openCursor().onsuccess=(e)=>{ const cur=e.target.result; if(cur){ res.push(cur.value); cur.continue(); } else resolve(res); } }); }
async function delRecv(id){ return new Promise((resolve)=>{ const s=tx('receivables','readwrite'); const req=s.delete(id); req.onsuccess=()=>resolve(); }); }

// STOCK MOVES
async function addMove(rec){ return new Promise((resolve)=>{ const s=tx('stockMoves','readwrite'); const req=s.add(rec); req.onsuccess=()=>resolve(); }); }
async function listMoves(){ return new Promise((resolve)=>{ const s=tx('stockMoves'); const res=[]; s.openCursor().onsuccess=(e)=>{ const cur=e.target.result; if(cur){ res.push(cur.value); cur.continue(); } else resolve(res); } }); }
async function delMove(id){ return new Promise((resolve)=>{ const s=tx('stockMoves','readwrite'); const req=s.delete(id); req.onsuccess=()=>resolve(); }); }

// UI binds
window.addEventListener('DOMContentLoaded', async () => {
  await openDB();
  const settingsForm = document.getElementById('settings-form');
  const sVals = await loadSettings();
  settingsForm.owner.value = sVals.owner||'';
  settingsForm.company.value = sVals.company||'';
  settingsForm.currency.value = sVals.currency||'NGN';
  settingsForm.openingCash.value = sVals.openingCash||0;
  settingsForm.addEventListener('input', async (e) => {
    const f = settingsForm; await saveSetting('owner', f.owner.value);
    await saveSetting('company', f.company.value);
    await saveSetting('currency', f.currency.value);
    await saveSetting('openingCash', Number(f.openingCash.value||0));
    refreshDashboard();
  });

  // Payments
  const pForm = document.getElementById('payment-form');
  const pTableBody = document.querySelector('#payments-table tbody');
  pForm.addEventListener('submit', async (e)=>{
    e.preventDefault(); const f = new FormData(pForm);
    await addPayment({date:f.get('date'), ref:f.get('ref'), amount:Number(f.get('amount')), method:f.get('method'), notes:f.get('notes')});
    pForm.reset(); await refreshPayments(); await refreshDashboard();
  });

  // Receivables
  const rForm = document.getElementById('recv-form');
  const rTableBody = document.querySelector('#recv-table tbody');
  rForm.addEventListener('submit', async (e)=>{
    e.preventDefault(); const f = new FormData(rForm);
    const qty = Number(f.get('qty')), unit = Number(f.get('unitPrice'));
    const total = qty*unit; const paid = Number(f.get('paid'));
    const balance = total - paid; const due = f.get('due');
    const status = balance<=0 ? 'Paid' : (new Date() > new Date(due) ? 'Overdue' : 'Part-paid');
    await addRecv({date:f.get('date'), customer:f.get('customer'), invoice:f.get('invoice'), product:f.get('product'), qty, unitPrice:unit, total, paid, balance, due, status});
    rForm.reset(); await refreshReceivables(); await refreshDashboard();
  });

  // Stock
  const sForm = document.getElementById('stock-form');
  const sTableBody = document.querySelector('#stock-table tbody');
  sForm.addEventListener('submit', async (e)=>{
    e.preventDefault(); const f = new FormData(sForm);
    await addMove({date:f.get('date'), product:f.get('product'), sku:f.get('sku'), type:f.get('type'), qtyIn:Number(f.get('qtyIn')), qtyOut:Number(f.get('qtyOut')), unitCost:Number(f.get('unitCost')), notes:f.get('notes')});
    sForm.reset(); await refreshMoves(); await refreshSummary(); await refreshDashboard();
  });

  // Backup
  document.getElementById('export-json').addEventListener('click', async ()=>{
    const payments = await listPayments();
    const receivables = await listRecv();
    const moves = await listMoves();
    const s = await loadSettings();
    const blob = new Blob([JSON.stringify({payments, receivables, moves, settings:s}, null, 2)], {type:'application/json'});
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'med_sales_backup.json'; a.click();
  });

  document.getElementById('import-json').addEventListener('change', async (e)=>{
    const file = e.target.files[0]; if(!file) return; const txt = await file.text(); const data = JSON.parse(txt);
    // Clear and import
    await clearStore('payments'); await clearStore('receivables'); await clearStore('stockMoves');
    for(const p of (data.payments||[])) await addPayment(p);
    for(const r of (data.receivables||[])) await addRecv(r);
    for(const m of (data.moves||[])) await addMove(m);
    const s = data.settings||{}; for(const [k,v] of Object.entries(s)) await saveSetting(k,v);
    await refreshPayments(); await refreshReceivables(); await refreshMoves(); await refreshSummary(); await refreshDashboard();
    alert('Import complete');
  });

  document.getElementById('clear-data').addEventListener('click', async()=>{
    if(confirm('Delete ALL data? This cannot be undone.')){
      await clearStore('payments'); await clearStore('receivables'); await clearStore('stockMoves');
      await refreshPayments(); await refreshReceivables(); await refreshMoves(); await refreshSummary(); await refreshDashboard();
    }
  });

  // Initial renders
  await refreshPayments(); await refreshReceivables(); await refreshMoves(); await refreshSummary(); await refreshDashboard();
});

async function clearStore(name){ return new Promise((resolve)=>{ const s = tx(name,'readwrite'); const req = s.clear(); req.onsuccess = ()=>resolve(); }); }

async function refreshPayments(){
  const rows = await listPayments();
  const tbody = document.querySelector('#payments-table tbody'); tbody.innerHTML = '';
  let total = 0;
  rows.forEach(r=>{
    total += Number(r.amount||0);
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${r.date||''}</td><td>${r.ref||''}</td><td>${fmt(r.amount)}</td><td>${r.method||''}</td><td>${r.notes||''}</td><td><button data-del="${r.id}">Delete</button></td>`;
    tbody.appendChild(tr);
  });
  document.getElementById('payments-total').textContent = fmt(total);
  tbody.querySelectorAll('button[data-del]').forEach(btn=>btn.addEventListener('click', async()=>{ await delPayment(Number(btn.dataset.del)); await refreshPayments(); await refreshDashboard(); }));
}

async function refreshReceivables(){
  const rows = await listRecv();
  const tbody = document.querySelector('#recv-table tbody'); tbody.innerHTML='';
  let outstanding = 0;
  rows.forEach(r=>{
    outstanding += Number(r.balance||0);
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${r.date||''}</td><td>${r.customer||''}</td><td>${r.invoice||''}</td><td>${r.product||''}</td><td>${r.qty||0}</td><td>${fmt(r.unitPrice)}</td><td>${fmt(r.total)}</td><td>${fmt(r.paid)}</td><td>${fmt(r.balance)}</td><td>${r.due||''}</td><td>${r.status||''}</td><td><button data-del="${r.id}">Delete</button></td>`;
    tbody.appendChild(tr);
  });
  document.getElementById('recv-outstanding').textContent = fmt(outstanding);
  tbody.querySelectorAll('button[data-del]').forEach(btn=>btn.addEventListener('click', async()=>{ await delRecv(Number(btn.dataset.del)); await refreshReceivables(); await refreshDashboard(); }));
}

async function refreshMoves(){
  const rows = await listMoves();
  const tbody = document.querySelector('#stock-table tbody'); tbody.innerHTML='';
  rows.forEach(r=>{
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${r.date||''}</td><td>${r.product||''}</td><td>${r.sku||''}</td><td>${r.type||''}</td><td>${r.qtyIn||0}</td><td>${r.qtyOut||0}</td><td>${fmt(r.unitCost)}</td><td>${r.notes||''}</td><td><button data-del="${r.id}">Delete</button></td>`;
    tbody.appendChild(tr);
  });
  tbody.querySelectorAll('button[data-del]').forEach(btn=>btn.addEventListener('click', async()=>{ await delMove(Number(btn.dataset.del)); await refreshMoves(); await refreshSummary(); await refreshDashboard(); }));
}

async function refreshSummary(){
  const rows = await listMoves();
  const map = new Map(); // product => {sku, in, out, lastCost}
  rows.forEach(r=>{
    const key = r.product;
    const cur = map.get(key) || {sku:r.sku||'', in:0, out:0, lastCost:0};
    cur.in += Number(r.qtyIn||0); cur.out += Number(r.qtyOut||0);
    if(r.type==='Purchase' && Number(r.unitCost||0)>0){ cur.lastCost = Number(r.unitCost); }
    map.set(key, cur);
  });
  const tbody = document.querySelector('#summary-table tbody'); tbody.innerHTML='';
  let totalValue = 0;
  for(const [product, v] of map.entries()){
    const qty = (v.in - v.out);
    const val = qty * v.lastCost;
    totalValue += val;
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${product}</td><td>${v.sku}</td><td>${v.in}</td><td>${v.out}</td><td>${qty}</td><td>${fmt(v.lastCost)}</td><td>${fmt(val)}</td>`;
    tbody.appendChild(tr);
  }
  document.getElementById('summary-total').textContent = fmt(totalValue);
}

async function refreshDashboard(){
  const payments = await listPayments();
  const receivables = await listRecv();
  const moves = await listMoves();
  const s = await loadSettings();
  const totPayments = payments.reduce((a,b)=>a+Number(b.amount||0),0);
  const outstanding = receivables.reduce((a,b)=>a+Number(b.balance||0),0);
  // compute stock value like summary
  const map = new Map();
  moves.forEach(r=>{
    const key = r.product; const cur = map.get(key) || {in:0,out:0,lastCost:0};
    cur.in += Number(r.qtyIn||0); cur.out += Number(r.qtyOut||0);
    if(r.type==='Purchase' && Number(r.unitCost||0)>0){ cur.lastCost = Number(r.unitCost); }
    map.set(key, cur);
  });
  let stockVal = 0; for(const v of map.values()){ stockVal += (v.in - v.out) * v.lastCost; }
  const net = Number(s.openingCash||0) - totPayments + stockVal - outstanding;
  document.getElementById('dash-total-payments').textContent = (s.currency||'NGN')+ ' ' + fmt(totPayments);
  document.getElementById('dash-outstanding').textContent = (s.currency||'NGN')+ ' ' + fmt(outstanding);
  document.getElementById('dash-stock-value').textContent = (s.currency||'NGN')+ ' ' + fmt(stockVal);
  document.getElementById('dash-net').textContent = (s.currency||'NGN')+ ' ' + fmt(net);
}
