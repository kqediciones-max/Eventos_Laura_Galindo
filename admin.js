const $ = (selector, root = document) => root.querySelector(selector);
const loginScreen = $('#loginScreen');
const adminApp = $('#adminApp');
const loginForm = $('#loginForm');
const quoteBuilder = $('#quoteBuilder');
const quoteLines = $('#quoteLines');
const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
const wholePesos = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });
function parseMoneyInput(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits ? Number(digits) : 0;
}
function setMoneyInput(input, value = '') {
  input.type = 'text';
  input.inputMode = 'numeric';
  input.autocomplete = 'off';
  input.dataset.moneyInput = 'true';
  input.value = value === '' || value == null ? '' : wholePesos.format(parseMoneyInput(value));
  input.addEventListener('input', () => {
    const cursor = input.selectionStart ?? input.value.length;
    const digitsBefore = input.value.slice(0, cursor).replace(/\D/g, '').length;
    const digits = input.value.replace(/\D/g, '');
    const formatted = digits ? wholePesos.format(Number(digits)) : '';
    input.value = formatted;
    let nextCursor = 0, seenDigits = 0;
    while (nextCursor < formatted.length && seenDigits < digitsBefore) {
      if (/\d/.test(formatted[nextCursor])) seenDigits++;
      nextCursor++;
    }
    input.setSelectionRange(nextCursor, nextCursor);
  });
}
let requestRows = [];
let quoteRows = [];
let salesRows = [];
let paymentMovements = [];
let activeUser = null;
let lastSavedQuote = null;
let pendingSaleQuoteId = null;
let editingQuoteId = null;
let editingSaleId = null;
let quoteIsDirty = false;
let activeSaleDocument = null;
let activeAttachments = [];
let activePackageAttachments = [];
let activePackageAttachmentQuoteId = null;
let pendingPackagePhotos = new Map();
const packageServices = ['Decoración de techo','Mesas','Mantelería','Centros de mesa','Decoración principal','Sillas','Zona de fotos','Zona de torta','Cristalería','Bebidas','Comida','Fotografía y vídeo','Meseros','Logística','Transporte','Cabina de fotos','Pista led','Pantallas led','Sonido y animación','Dj y animador','Pasabocas','Torta','Zona de fotos de nombre','Espejo de entrada','Pólvora de entrada y vals','Vestido de quinceañera','Decoración de la iglesia','Decoración de ceremonia','Mesa principal de novios','Decoración de carro','Floristería y accesorios','Finca o salón','Hora loca con personajes'];
const weddingQuinceServices = new Set(['Decoración de la iglesia','Decoración de ceremonia','Mesa principal de novios','Decoración de carro','Floristería y accesorios','Finca o salón','Pantalla led','Pista led','Hora loca con personajes']);
let packageEditingId = null;
let packageSaleMode = false;
let packageSaleEditMode = false;
let packageSaleEditingId = null;
let packageCurrentQuote = null;

function isPackageRecord(row) { return Boolean(row?.items?.some(item => item?.package?.kind === 'event-package')); }
function requestPackageType(row) { const id=(row?.items||[]).find(item=>['event-bodas','event-quince','event-sociales','event-corporativos'].includes(item.id))?.id; return id || ''; }
function eventTypeName(id) { return ({'event-bodas':'Boda','event-quince':'Quince años','event-sociales':'Eventos sociales','event-corporativos':'Eventos corporativos'})[id] || ''; }
function depositPercent(value) { const parsed=Number(String(value??'').replace('%','').trim());return Number.isFinite(parsed)&&parsed>=50&&parsed<=100?parsed:50; }
function setFormValue(form,name,value){const field=form?.elements?.namedItem(name);if(field)field.value=value??'';}

function feedback(target, message, isError = false) {
  target.textContent = message;
  target.classList.toggle('is-error', isError);
}

async function api(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) } });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `Error ${response.status}. Revisa la configuración del servidor.`);
  return payload;
}

function showAdmin(user) {
  activeUser = user;
  loginScreen.hidden = true;
  adminApp.hidden = false;
  $('#logoutButton').hidden = false;
  $('#adminName').textContent = user.name;
}

async function checkSession() {
  try {
    const data = await api('/api/admin');
    showAdmin(data.user);
    requestRows = data.requests || [];
    quoteRows = data.quotes || [];
    salesRows = data.salesDocuments || [];
    paymentMovements = data.salesDocumentMovements || [];
    renderLists();
  } catch (error) {
    if (error.message && !error.message.includes('401') && !error.message.includes('404')) {
      feedback($('#loginFeedback'), error.message, true);
    } else if (error.message.includes('404')) {
      feedback($('#loginFeedback'), 'El panel requiere publicar esta página en Vercel y conectar su backend.', true);
    }
  }
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = loginForm.querySelector('[type="submit"]');
  button.disabled = true;
  feedback($('#loginFeedback'), 'Verificando acceso…');
  const data = Object.fromEntries(new FormData(loginForm));
  try {
    const result = await api('/api/login', { method: 'POST', body: JSON.stringify(data) });
    loginForm.reset();
    feedback($('#loginFeedback'), '');
    showAdmin(result.user);
    await loadData();
  } catch (error) {
    feedback($('#loginFeedback'), error.message, true);
  } finally {
    button.disabled = false;
  }
});

$('#logoutButton').addEventListener('click', async () => {
  try { await api('/api/logout', { method: 'POST', body: '{}' }); } catch {}
  activeUser = null;
  requestRows = [];
  quoteRows = [];
  adminApp.hidden = true;
  $('#logoutButton').hidden = true;
  loginScreen.hidden = false;
  feedback($('#loginFeedback'), 'Sesión cerrada.');
});

async function loadData() {
  try {
    const data = await api('/api/admin');
    requestRows = data.requests || [];
    quoteRows = data.quotes || [];
    salesRows = data.salesDocuments || [];
    paymentMovements = data.salesDocumentMovements || [];
    renderLists();
    feedback($('#pageFeedback'), 'Información actualizada.');
  } catch (error) {
    feedback($('#pageFeedback'), error.message, true);
  }
}

$('#refreshButton').addEventListener('click', loadData);

function statusLabel(status) {
  return ({ pending: 'Pendiente', quoted: 'Cotizada', closed: 'Cerrada' })[status] || 'Pendiente';
}

function formatDate(value) {
  if (!value) return 'Por definir';
  const parsed = new Date(`${value.slice(0, 10)}T12:00:00`);
  return Number.isNaN(parsed.valueOf()) ? value : new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium' }).format(parsed);
}

function renderRequests() {
  const list = $('#requestList');
  list.replaceChildren();
  const managementRequests = requestRows.filter(row => !requestPackageType(row));
  $('#pendingCount').textContent = managementRequests.filter((row) => row.status === 'pending').length;
  $('#answeredCount').textContent = managementRequests.filter((row) => row.status === 'quoted').length;
  if (!managementRequests.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-note';
    empty.textContent = 'Todavía no hay solicitudes registradas.';
    list.append(empty);
    return;
  }
  for (const row of managementRequests) {
    const card = document.createElement('article');
    card.className = 'request-card';
    card.dataset.requestId = row.id;
    const head = document.createElement('div');
    head.className = 'request-card-head';
    const title = document.createElement('h3');
    title.textContent = row.customer_name || 'Cliente';
    const badge = document.createElement('span');
    badge.className = `status-badge ${row.status || 'pending'}`;
    badge.textContent = statusLabel(row.status);
    head.append(title, badge);
    const meta = document.createElement('p');
    meta.textContent = `${formatDate(row.event_date)} · ${row.city || 'Ciudad por confirmar'}${row.phone ? ` · WhatsApp ${row.phone}` : ''}`;
    const items = document.createElement('div');
    items.className = 'request-card-items';
    items.textContent = (row.items || []).map((item) => `${item.quantity} × ${item.name}`).join(' · ') || 'Sin ítems indicados';
    const actions = document.createElement('div');
    actions.className = 'request-card-actions';
    const respond = document.createElement('button');
    respond.type = 'button';
    respond.className = 'admin-button admin-button-outline';
    respond.textContent = 'Preparar respuesta';
    respond.addEventListener('click', () => prepareFromRequest(row));
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'admin-button admin-button-quiet';
    close.textContent = row.status === 'closed' ? 'Reabrir' : 'Cerrar';
    close.addEventListener('click', () => updateRequestStatus(row, row.status === 'closed' ? 'pending' : 'closed'));
    actions.append(respond, close);
    card.append(head, meta, items);
    if (row.notes) {
      const notes = document.createElement('p');
      notes.textContent = `Detalle: ${row.notes}`;
      card.append(notes);
    }
    card.append(actions);
    list.append(card);
  }
}

function renderQuotes() {
  const list = $('#quoteList');
  list.replaceChildren();
  const managementQuotes=quoteRows.filter(q=>!isPackageRecord(q));
  $('#quoteCount').textContent = managementQuotes.length;
  if (!managementQuotes.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-note';
    empty.textContent = 'Aún no hay cotizaciones guardadas.';
    list.append(empty);
    renderSales(); renderDashboards(); return;
  }
  const search = ($('#quoteSearch')?.value || '').toLowerCase().trim();
  const visibleQuotes = managementQuotes.filter((q) => [q.quote_number,q.event_name,q.recipient_name,q.phone,q.event_date].join(' ').toLowerCase().includes(search));
  for (const quote of visibleQuotes) {
    const card = document.createElement('article');
    card.className = 'quote-card';
    const copy = document.createElement('div');
    const title = document.createElement('h3');
    title.textContent = quote.recipient_name;
    const details = document.createElement('p');
    details.textContent = `${quote.quote_number} · ${money.format(Number(quote.total) || 0)} · ${formatDate(quote.created_at)}`;
    copy.append(title, details);
    const actions = document.createElement('div');
    actions.className = 'quote-card-actions';
    const sale = salesRows.find((row) => row.quote_id === quote.id);
    if (sale) {
      const saleButton = document.createElement('button'); saleButton.type = 'button'; saleButton.className = 'admin-button admin-button-primary'; saleButton.textContent = `Ver ${sale.sale_number}`; saleButton.addEventListener('click', () => openSalesDocument(sale)); actions.append(saleButton);
    } else {
      const editButton=document.createElement('button');editButton.type='button';editButton.className='admin-button admin-button-outline';editButton.textContent='Ver';editButton.setAttribute('aria-label',`Ver y editar cotización ${quote.quote_number}`);editButton.addEventListener('click',()=>loadQuoteEditor(quote));actions.append(editButton);
    }
    const copyButton = document.createElement('button'); copyButton.type = 'button'; copyButton.className = 'admin-button admin-button-outline'; copyButton.textContent = 'Copiar'; copyButton.addEventListener('click', () => copyQuote(quote)); actions.append(copyButton);
    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.className = 'admin-button admin-button-quiet';
    deleteButton.textContent = 'Eliminar';
    deleteButton.setAttribute('aria-label', `Eliminar cotización ${quote.quote_number}`);
    deleteButton.addEventListener('click', () => deleteQuote(quote));
    if (!sale) actions.append(deleteButton);
    card.append(copy, actions);
    list.append(card);
  }
  renderSales();
  renderDashboards();
}

function renderSales() {
  const list = $('#salesList'); list.replaceChildren();
  const search = ($('#saleSearch')?.value || '').toLowerCase().trim();
  const rows = salesRows.filter((s) => !isPackageRecord(s) && [s.sale_number,s.event_name,s.recipient_name,s.phone,s.event_date].join(' ').toLowerCase().includes(search));
  if (!rows.length) { const p = document.createElement('p'); p.className='empty-note'; p.textContent='No hay documentos que coincidan.'; list.append(p); return; }
  for (const sale of rows) {
    const card = document.createElement('article'); card.className='quote-card';
    const info=document.createElement('div'); const title=document.createElement('h3'); title.textContent=`${sale.recipient_name} · ${sale.event_name || 'Evento'}`;
    const meta=document.createElement('p'); meta.textContent=`${sale.sale_number} · ${formatDate(sale.event_date)} · ${money.format(Number(sale.total)||0)} · ${sale.status==='annulled'?'ANULADO':'Vigente'}`; info.append(title,meta);
    const actions=document.createElement('div'); actions.className='quote-card-actions'; const open=document.createElement('button'); open.type='button'; open.className='admin-button admin-button-primary'; open.textContent='Abrir documento'; open.addEventListener('click',()=>openSalesDocument(sale)); actions.append(open);if(sale.status==='active')actions.append(createSaleEditButton(sale)); card.append(info,actions); list.append(card);
  }
}

function copyQuote(quote) {
  pendingSaleQuoteId = null; resetQuoteBuilder();
  for (const key of ['recipientName','customerDocument','phone','email','eventName','eventDate','city','validityDays','comments','discountPercent','paymentMethod','deposit']) {
    const map={recipientName:'recipient_name',customerDocument:'customer_document',phone:'phone',email:'email',eventName:'event_name',eventDate:'event_date',city:'city',validityDays:'validity_days',comments:'comments',discountPercent:'discount_percent',paymentMethod:'payment_method',deposit:'deposit'};
    quoteBuilder.elements[key].value = quote[map[key]] ?? '';
  }
  quoteBuilder.elements.deposit.value=depositPercent(quote.deposit);
  if (quote.tax_type) { quoteBuilder.elements.includeTaxes.checked=true; $('#taxTypeField').hidden=false; quoteBuilder.elements.taxType.disabled=false; quoteBuilder.elements.taxType.value=quote.tax_type; }
  quoteLines.replaceChildren(); (quote.items||[]).forEach((item)=>addQuoteLine(item,{prepend:false,focus:false})); if (!quote.items?.length) addQuoteLine({},{prepend:false,focus:false});
  $('#quoteTitle').textContent=`Copiar ${quote.quote_number}`; $('#quoteBuilder').scrollIntoView({behavior:'smooth',block:'start'}); updateTotal();
}

function loadQuoteEditor(quote) {
  resetQuoteBuilder();
  activeSaleDocument=null;
  editingQuoteId=quote.id;
  quoteIsDirty=false;
  for(const [field,key] of [['recipientName','recipient_name'],['customerDocument','customer_document'],['phone','phone'],['email','email'],['eventName','event_name'],['eventDate','event_date'],['city','city'],['validityDays','validity_days'],['comments','comments'],['discountPercent','discount_percent'],['paymentMethod','payment_method'],['deposit','deposit']]) quoteBuilder.elements[field].value=quote[key]??'';
  quoteBuilder.elements.deposit.value=depositPercent(quote.deposit);
  if(quote.tax_type){quoteBuilder.elements.includeTaxes.checked=true;$('#taxTypeField').hidden=false;quoteBuilder.elements.taxType.disabled=false;quoteBuilder.elements.taxType.value=quote.tax_type;}
  quoteLines.replaceChildren();(quote.items||[]).forEach(item=>addQuoteLine(item,{prepend:false,focus:false}));if(!quote.items?.length)addQuoteLine({},{prepend:false,focus:false});
  lastSavedQuote=quote;$('#quoteActions').hidden=false;$('#sendWhatsAppButton').hidden=!quote.phone;$('#generateSaleButton').hidden=false;$('#quoteActionNote').textContent='Revisa o edita la información. Guarda los cambios antes de generar el documento de venta.';
  $('#saveQuoteButton').textContent='Guardar cambios';$('#quoteTitle').textContent=`Ver / editar ${quote.quote_number}`;$('#quoteBuilder').scrollIntoView({behavior:'smooth',block:'start'});updateTotal();
}

function saleInventoryItems(sale) {
  return (sale.items || []).flatMap((item) => [item, ...(item.subitems || [])]).filter((item) => item.inventoryItem);
}

function renderDashboards() {
  const chosen = (id) => $('#'+id).value || new Date().toISOString().slice(0,10);
  const range = (type,date) => { const d=new Date(`${date}T12:00:00`); let start=new Date(d),end=new Date(d); if(type==='month'){start.setDate(1);end=new Date(d.getFullYear(),d.getMonth()+1,0,12)} else if(type==='week'){const day=(d.getDay()+6)%7;start.setDate(d.getDate()-day);end=new Date(start);end.setDate(start.getDate()+6)} return [start.toISOString().slice(0,10),end.toISOString().slice(0,10)]; };
  const eventType=$('[data-period-for="events"]').value, [es,ee]=range(eventType,chosen('eventsDate'));
  const events=$('#eventsList'); events.replaceChildren(); const dated=salesRows.filter(s=>s.status==='active'&&s.event_date>=es&&s.event_date<=ee);
  if(!dated.length){events.innerHTML='<p class="empty-note">No hay eventos vendidos en este periodo.</p>';} else dated.sort((a,b)=>a.event_date.localeCompare(b.event_date)).forEach(s=>{const card=document.createElement('article');card.className='dashboard-card';const h=document.createElement('h3');h.textContent=s.event_name||'Evento';const p=document.createElement('p');p.textContent=`${formatDate(s.event_date)} · ${s.recipient_name} · ${s.phone||'Sin teléfono'} · ${s.sale_number}`;const b=document.createElement('button');b.type='button';b.className='admin-button admin-button-outline';b.textContent='Abrir documento';b.addEventListener('click',()=>openSalesDocument(s));card.append(h,p,b);if(s.status==='active')card.append(createSaleEditButton(s));events.append(card)});
  const occType=$('[data-period-for="occupancy"]').value,[os,oe]=range(occType,chosen('occupancyDate'));
  const relevant=salesRows.filter(s=>s.status==='active'&&s.reserved_from<=oe&&s.reserved_until>=os);
  const groups=new Map(); for(const s of relevant) for(const item of saleInventoryItems(s)){const key=item.id;const g=groups.get(key)||{name:item.name,quantity:0,docs:[]};g.quantity+=Number(item.quantity)||0;g.docs.push({sale:s,item});groups.set(key,g)}
  const list=$('#occupancyList');list.replaceChildren();if(!groups.size){list.innerHTML='<p class="empty-note">No hay mobiliario ocupado en este periodo.</p>';return;}
  for(const group of groups.values()){const card=document.createElement('article');card.className='dashboard-card';const h=document.createElement('h3');h.textContent=`${group.name} · ${group.quantity} unidades`;const p=document.createElement('p');p.textContent=`Reservado entre ${formatDate(os)} y ${formatDate(oe)}`;card.append(h,p);for(const {sale,item} of group.docs){const b=document.createElement('button');b.type='button';b.className='occupancy-link';b.textContent=`${item.quantity} × ${sale.sale_number} · ${sale.event_name||'Evento'} · ${sale.recipient_name} (${formatDate(sale.reserved_from)}–${formatDate(sale.reserved_until)})`;b.addEventListener('click',()=>openSalesDocument(sale));card.append(b);if(sale.status==='active')card.append(createSaleEditButton(sale))}list.append(card)}
}

function paymentTotals(sale){
  const rows=paymentMovements.filter(row=>row.sales_document_id===sale.id);
  const totals=rows.reduce((acc,row)=>{const value=Number(row.amount)||0;if(row.movement_type==='installment'||row.movement_type==='full_payment')acc.received+=value;else if(row.movement_type==='refund')acc.refunded+=value;else if(row.movement_type==='additional_charge')acc.charges+=value;return acc},{received:0,refunded:0,charges:0});
  totals.netReceived=totals.received-totals.refunded;
  totals.balance=Number(sale.total||0)+totals.charges+totals.refunded-totals.received;
  return {...totals,rows};
}

const movementNames={installment:'Abono',full_payment:'Pago total',refund:'Devolución',additional_charge:'Cobro adicional no considerado'};
function renderPayments(){
  const list=$('#paymentsList');if(!list)return;list.replaceChildren();
  const active=salesRows.filter(s=>s.status==='active');const totals=active.map(paymentTotals);
  $('#paymentsOutstanding').textContent=money.format(totals.reduce((sum,t)=>sum+Math.max(0,t.balance),0));
  $('#paymentsCollected').textContent=money.format(totals.reduce((sum,t)=>sum+t.netReceived,0));
  $('#paymentsPendingCount').textContent=totals.filter(t=>t.balance>0).length;
  $('#paymentsSettledCount').textContent=totals.filter(t=>t.balance<=0).length;
  const search=($('#paymentsSearch').value||'').toLowerCase().trim();
  const rows=salesRows.filter(s=>[s.sale_number,s.recipient_name,s.event_name,s.phone,s.event_date].join(' ').toLowerCase().includes(search)).sort((a,b)=>(b.created_at||'').localeCompare(a.created_at||''));
  if(!rows.length){list.innerHTML='<p class="empty-note">No hay documentos de venta que coincidan.</p>';return;}
  for(const sale of rows){
    const t=paymentTotals(sale);const card=document.createElement('article');card.className='payment-card';
    const header=document.createElement('div');header.className='payment-card-header';const titleWrap=document.createElement('div');const title=document.createElement('h3');title.textContent=`${sale.sale_number} · ${sale.recipient_name}`;const meta=document.createElement('p');meta.textContent=`${sale.event_name||'Evento'} · ${formatDate(sale.event_date)}${sale.phone?` · ${sale.phone}`:''}`;titleWrap.append(title,meta);
    const badge=document.createElement('span');badge.className=`payment-status ${sale.status==='annulled'?'is-annulled':t.balance<=0?'is-settled':'is-pending'}`;badge.textContent=sale.status==='annulled'?'Anulada':t.balance<=0?'Saldada':'Saldo pendiente';header.append(titleWrap,badge);card.append(header);
    const view=document.createElement('button');view.type='button';view.className='admin-button admin-button-quiet payment-view-document';view.textContent='Ver documento de venta';view.addEventListener('click',()=>openSalesDocument(sale));card.append(view);if(sale.status==='active')card.append(createSaleEditButton(sale));
    const metrics=document.createElement('div');metrics.className='payment-metrics';for(const [label,value] of [['Valor documento',money.format(Number(sale.total)||0)],['Cobros adicionales',money.format(t.charges)],['Pagado neto',money.format(t.netReceived)],['Saldo pendiente',money.format(Math.max(0,t.balance))]]){const metric=document.createElement('div');const small=document.createElement('span');small.textContent=label;const strong=document.createElement('strong');strong.textContent=value;metric.append(small,strong);metrics.append(metric)}card.append(metrics);
    if(sale.status==='active'){const add=document.createElement('button');add.type='button';add.className='admin-button admin-button-outline';add.textContent='Registrar movimiento';add.addEventListener('click',()=>openPaymentForm(sale));card.append(add)}
    const history=document.createElement('div');history.className='payment-history';const heading=document.createElement('h4');heading.textContent='Movimientos';history.append(heading);
    if(!t.rows.length){const empty=document.createElement('p');empty.className='empty-note';empty.textContent='Todavía no hay pagos registrados.';history.append(empty)}else{
      const sorted=[...t.rows].sort((a,b)=>b.movement_date.localeCompare(a.movement_date)||b.created_at.localeCompare(a.created_at));
      for(const movement of sorted){const entry=document.createElement('div');entry.className=`payment-movement movement-${movement.movement_type}`;const info=document.createElement('div');const label=document.createElement('strong');label.textContent=movementNames[movement.movement_type]||movement.movement_type;const detail=document.createElement('span');detail.textContent=`${formatDate(movement.movement_date)} · ${movement.created_by}${movement.note?` · ${movement.note}`:''}`;info.append(label,detail);const value=document.createElement('strong');value.textContent=money.format(Number(movement.amount)||0);entry.append(info,value);history.append(entry)}
    }
    card.append(history);list.append(card);
  }
}

function openPaymentForm(sale){
  const select=$('#paymentSaleSelect');select.replaceChildren();const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Selecciona el documento';select.append(placeholder);
  for(const row of salesRows.filter(r=>r.status==='active')){const option=document.createElement('option');option.value=row.id;option.textContent=`${row.sale_number} · ${row.recipient_name} · ${money.format(Number(row.total)||0)}`;select.append(option)}
  select.value=sale?.id||'';$('#paymentDate').value=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);$('#paymentType').value='installment';$('#paymentAmount').value='';$('#paymentForm').elements.note.value='';$('#paymentFeedback').textContent='';$('#paymentFormTitle').textContent=sale?`Movimiento · ${sale.sale_number}`:'Registrar movimiento';$('#paymentFormContainer').hidden=false;updatePaymentForm();$('#paymentFormContainer').scrollIntoView({behavior:'smooth',block:'start'});
}

function updatePaymentForm(){
  const sale=salesRows.find(row=>row.id===$('#paymentSaleSelect').value);const type=$('#paymentType').value;const amount=$('#paymentAmount');
  if(!sale){$('#paymentBalanceHint').textContent='Selecciona un documento para consultar su saldo.';amount.removeAttribute('max');return;}
  const t=paymentTotals(sale);$('#paymentBalanceHint').textContent=`Saldo actual: ${money.format(Math.max(0,t.balance))} · Neto recibido: ${money.format(t.netReceived)} · Cobros adicionales: ${money.format(t.charges)}`;
  if(type==='full_payment'){amount.value=t.balance>0?wholePesos.format(Math.round(t.balance)):'';amount.max=String(Math.max(0,t.balance))}
  else if(type==='installment')amount.max=String(Math.max(0,t.balance));
  else if(type==='refund')amount.max=String(Math.max(0,t.netReceived));
  else amount.removeAttribute('max');
}

async function openSalesDocument(sale) {
  activeSaleDocument=sale; lastSavedQuote=sale; activeAttachments=[];
  renderPrintDocument(sale,true);
  $('#previewToolbarTitle').textContent=`Documento de venta · ${sale.sale_number}`;
  $('#annulSaleButton').hidden=sale.status==='annulled';
  $('#editSaleDocumentButton').hidden=sale.status==='annulled';
  $('#attachmentManager').hidden=false;
  try { const result=await api(`/api/admin?attachmentsFor=${encodeURIComponent(sale.id)}`); activeAttachments=result.attachments||[]; renderAttachments(); }
  catch { activeAttachments=[]; renderAttachments(); }
  $('#quotePreviewDialog').showModal();
}

function renderAttachments(){
  const list=$('#attachmentList'),print=$('#attachmentPrintGrid');list.replaceChildren();print.replaceChildren();
  $('#printAttachments').hidden=!activeAttachments.length;
  for(const item of activeAttachments){const wrap=document.createElement('figure');wrap.className='attachment-thumb';const img=document.createElement('img');img.src=item.url;img.alt=item.file_name;const caption=document.createElement('figcaption');caption.textContent=item.file_name;const del=document.createElement('button');del.type='button';del.className='admin-button admin-button-quiet';del.textContent='Eliminar imagen';del.addEventListener('click',async()=>{if(!confirm('¿Eliminar este anexo?'))return;try{await api('/api/admin',{method:'POST',body:JSON.stringify({action:'delete-attachment',attachmentId:item.id})});activeAttachments=activeAttachments.filter(a=>a.id!==item.id);renderAttachments()}catch(e){feedback($('#pageFeedback'),e.message,true)}});wrap.append(img,caption,del);list.append(wrap);const pimg=document.createElement('img');pimg.src=item.url;pimg.alt=item.file_name;pimg.className='print-attachment-image';print.append(pimg)}
}

async function uploadAttachmentFiles(files){for(const file of files){if(!['image/jpeg','image/png','image/webp'].includes(file.type)){feedback($('#pageFeedback'),`${file.name}: formato no permitido.`,true);continue;}try{const blob=await compressAttachment(file);const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=reject;r.readAsDataURL(blob)});const result=await api('/api/admin',{method:'POST',body:JSON.stringify({action:'upload-attachment',saleId:activeSaleDocument.id,fileName:file.name,contentType:blob.type,data})});activeAttachments.push(result.attachment)}catch(e){feedback($('#pageFeedback'),`${file.name}: ${e.message}`,true)}}renderAttachments()}
async function compressAttachment(file){const bitmap=await createImageBitmap(file);let scale=Math.min(1,1800/Math.max(bitmap.width,bitmap.height));const canvas=document.createElement('canvas');let blob;do{canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',0.78));scale*=0.85}while(blob&&blob.size>3*1024*1024&&scale>0.35);bitmap.close();if(!blob||blob.size>3*1024*1024)throw new Error('No se pudo reducir a menos de 3 MB.');return blob}

function startSaleFromQuote(quote){
  if(!window.confirm('Al generar el documento de venta quedará asociado a esta cotización y ya no podrás editarla ni eliminarla. El documento solo podrá anularse; para corregirlo tendrás que iniciar una nueva cotización desde cero. ¿Deseas continuar?'))return;
  pendingSaleQuoteId=quote.id;resetQuoteBuilder();pendingSaleQuoteId=quote.id;
  for(const [field,key] of [['recipientName','recipient_name'],['customerDocument','customer_document'],['phone','phone'],['email','email'],['eventName','event_name'],['eventDate','event_date'],['city','city'],['validityDays','validity_days'],['comments','comments'],['discountPercent','discount_percent'],['paymentMethod','payment_method'],['deposit','deposit']]) quoteBuilder.elements[field].value=quote[key]??'';
  quoteBuilder.elements.deposit.value=depositPercent(quote.deposit);
  if(quote.tax_type){quoteBuilder.elements.includeTaxes.checked=true;$('#taxTypeField').hidden=false;quoteBuilder.elements.taxType.disabled=false;quoteBuilder.elements.taxType.value=quote.tax_type;}
  quoteLines.replaceChildren();(quote.items||[]).forEach(item=>addQuoteLine(item,{prepend:false,focus:false}));
  const eventDate=quote.event_date||new Date().toISOString().slice(0,10);quoteBuilder.elements.reservedFrom.value=eventDate;quoteBuilder.elements.reservedUntil.value=eventDate;
  $('#saleFields').hidden=false;quoteBuilder.elements.reservedFrom.required=true;quoteBuilder.elements.reservedUntil.required=true;
  $('#saveQuoteButton').textContent='Confirmar y generar documento de venta';$('#cancelSaleDraftButton').hidden=false;$('#quoteTitle').textContent=`Generar venta desde ${quote.quote_number}`;$('#quoteBuilder').scrollIntoView({behavior:'smooth',block:'start'});updateTotal();
}

function loadSalesDocumentEditor(sale){
  $('#managementDashboard').hidden=false;
  resetQuoteBuilder(); editingSaleId=sale.id; activeSaleDocument=sale;
  for(const [field,key] of [['recipientName','recipient_name'],['customerDocument','customer_document'],['phone','phone'],['email','email'],['eventName','event_name'],['eventDate','event_date'],['city','city'],['comments','comments'],['discountPercent','discount_percent'],['paymentMethod','payment_method'],['deposit','deposit']]) setFormValue(quoteBuilder,field,sale[key]);
  setFormValue(quoteBuilder,'deposit',depositPercent(sale.deposit));
  const taxToggle=quoteBuilder.elements.namedItem('includeTaxes'),taxSelect=quoteBuilder.elements.namedItem('taxType');
  if(sale.tax_type&&taxToggle&&taxSelect){taxToggle.checked=true;$('#taxTypeField').hidden=false;taxSelect.disabled=false;taxSelect.value=sale.tax_type;}
  quoteLines.replaceChildren();(sale.items||[]).forEach(item=>addQuoteLine(item,{prepend:false,focus:false}));
  setFormValue(quoteBuilder,'reservedFrom',sale.reserved_from||sale.event_date);setFormValue(quoteBuilder,'reservedUntil',sale.reserved_until||sale.event_date);
  const from=quoteBuilder.elements.namedItem('reservedFrom'),until=quoteBuilder.elements.namedItem('reservedUntil');
  $('#saleFields').hidden=false;if(from)from.required=true;if(until)until.required=true;
  $('#quoteActions').hidden=true;$('#saveQuoteButton').textContent='Guardar cambios del documento de venta';$('#cancelSaleDraftButton').hidden=false;$('#quoteTitle').textContent=`Editar documento de venta · ${sale.sale_number}`;$('#quoteBuilder').scrollIntoView({behavior:'auto',block:'start'});quoteBuilder.elements.namedItem('recipientName')?.focus({preventScroll:true});feedback($('#quoteFeedback'),'Modo edición: cambia valores unitarios; el subtotal por producto y el total se actualizarán.');updateTotal();
}

async function startSalesDocumentEdit(sale){
  if(!sale||sale.status==='annulled')return;
  try{
    if($('#quotePreviewDialog').open)$('#quotePreviewDialog').close();
    const tab=isPackageRecord(sale)?'packages':'management';
    document.querySelectorAll('[data-admin-tab]').forEach(button=>button.classList.toggle('is-active',button.dataset.adminTab===tab));
    $('#managementDashboard').hidden=tab!=='management';$('#packagesDashboard').hidden=tab!=='packages';$('#eventsDashboard').hidden=true;$('#occupancyDashboard').hidden=true;$('#paymentsDashboard').hidden=true;
    if(tab==='packages')await openPackageSalesEditor(sale);else loadSalesDocumentEditor(sale);
    feedback($('#pageFeedback'),`Edición abierta: ${sale.sale_number}. Cambia los datos y guarda los cambios.`);
  }catch(error){console.error('[admin] No se pudo abrir editor de venta',error);const location=error?.stack?.split('\n')[1]?.trim();feedback($('#pageFeedback'),`No se pudo abrir el editor: ${error.message||error}${location?` · ${location}`:''}`,true)}
}

function createSaleEditButton(sale,label='Editar documento'){
  const button=document.createElement('button');button.type='button';button.className='admin-button admin-button-outline';button.textContent=label;button.setAttribute('aria-label',`${label} ${sale.sale_number}`);button.addEventListener('click',()=>startSalesDocumentEdit(sale));return button;
}

function renderLists() {
  renderRequests();
  renderQuotes();
  renderPayments();
  renderPackages();
  renderManagementClientSuggestions();
}

function savedClientRows(){return [...quoteRows,...salesRows].sort((a,b)=>(b.created_at||'').localeCompare(a.created_at||''))}
function findSavedClient(value,field){const search=String(value||'').trim().toLocaleLowerCase();if(!search)return null;const rows=savedClientRows();if(field==='customerDocument')return rows.find(row=>String(row.customer_document||'').trim().toLocaleLowerCase()===search)||null;return rows.find(row=>String(row.recipient_name||'').trim().toLocaleLowerCase()===search)||null}
function fillSavedClientFields(form,row){if(!form||!row)return;for(const [field,key] of [['recipientName','recipient_name'],['customerDocument','customer_document'],['phone','phone'],['email','email']])if(form.elements[field]&&row[key])form.elements[field].value=row[key]}
function renderManagementClientSuggestions(){const names=$('#managementClientNames'),documents=$('#managementClientDocuments');if(!names||!documents)return;names.replaceChildren();documents.replaceChildren();const seenNames=new Set(),seenDocuments=new Set();for(const row of savedClientRows()){const name=String(row.recipient_name||'').trim(),document=String(row.customer_document||'').trim();if(name&&!seenNames.has(name.toLocaleLowerCase())){seenNames.add(name.toLocaleLowerCase());names.append(new Option(name,name))}if(document&&!seenDocuments.has(document.toLocaleLowerCase())){seenDocuments.add(document.toLocaleLowerCase());documents.append(new Option(document,document))}}}

function renderPackages() {
  const requests=$('#packageRequests'), quotes=$('#packageQuotes'), sales=$('#packageSales');
  if(!requests||!quotes||!sales)return;
  requests.replaceChildren();quotes.replaceChildren();sales.replaceChildren();
  const pending=requestRows.filter(row=>requestPackageType(row));
  if(!pending.length)requests.innerHTML='<p class="empty-note">No hay solicitudes de paquetes de eventos.</p>';
  for(const row of pending){
    const card=document.createElement('article');card.className='request-card';const h=document.createElement('h3');h.textContent=row.customer_name||'Cliente';const meta=document.createElement('p');meta.textContent=`${eventTypeName(requestPackageType(row))} · ${formatDate(row.event_date)} · ${row.city||'Ciudad por confirmar'}${row.phone?` · ${row.phone}`:''}`;const detail=document.createElement('p');detail.textContent=row.notes||'Sin detalles adicionales.';const selected=document.createElement('p');selected.className='request-card-items';selected.textContent=(row.items||[]).map(item=>`${item.quantity} × ${item.name}`).join(' · ')||'Sin servicios especificados.';const button=document.createElement('button');button.type='button';button.className='admin-button admin-button-outline';button.textContent='Preparar cotización';button.addEventListener('click',()=>preparePackageFromRequest(row));card.append(h,meta,detail,selected,button);requests.append(card);
  }
  const qsearch=($('#packageQuoteSearch')?.value||'').toLowerCase().trim();
  const packageQuotes=quoteRows.filter(isPackageRecord).filter(q=>[q.quote_number,q.event_name,q.recipient_name,q.customer_document,q.phone,q.event_date,q.items?.[0]?.package?.eventType].join(' ').toLowerCase().includes(qsearch));
  if(!packageQuotes.length)quotes.innerHTML='<p class="empty-note">Aún no hay cotizaciones de paquetes.</p>';
  for(const q of packageQuotes){const card=document.createElement('article');card.className='quote-card';const info=document.createElement('div');const h=document.createElement('h3');h.textContent=q.recipient_name||'Cliente';const meta=document.createElement('p');meta.textContent=`${q.quote_number} · ${eventTypeName(q.items?.[0]?.package?.eventType)} · ${formatDate(q.event_date)} · ${money.format(Number(q.total)||0)}`;info.append(h,meta);const actions=document.createElement('div');actions.className='quote-card-actions';const linked=salesRows.find(s=>s.quote_id===q.id);const edit=document.createElement('button');edit.type='button';edit.className='admin-button admin-button-outline';edit.textContent=linked?'Ver cotización':'Ver / editar';edit.addEventListener('click',()=>openPackageQuote(q));actions.append(edit);if(linked){const b=document.createElement('button');b.type='button';b.className='admin-button admin-button-primary';b.textContent=`Ver ${linked.sale_number}`;b.addEventListener('click',()=>openSalesDocument(linked));actions.append(b)}else{const b=document.createElement('button');b.type='button';b.className='admin-button admin-button-primary';b.textContent='Generar venta';b.addEventListener('click',()=>startPackageSale(q));actions.append(b);const del=document.createElement('button');del.type='button';del.className='admin-button admin-button-quiet';del.textContent='Eliminar';del.addEventListener('click',()=>deleteQuote(q));actions.append(del)}const cp=document.createElement('button');cp.type='button';cp.className='admin-button admin-button-quiet';cp.textContent='Copiar';cp.addEventListener('click',()=>openPackageQuote(q,false,true));actions.append(cp);card.append(info,actions);quotes.append(card)}
  const ssearch=($('#packageSaleSearch')?.value||'').toLowerCase().trim();const packageSales=salesRows.filter(isPackageRecord).filter(s=>[s.sale_number,s.event_name,s.recipient_name,s.customer_document,s.phone,s.event_date,s.items?.[0]?.package?.eventType].join(' ').toLowerCase().includes(ssearch));
  if(!packageSales.length)sales.innerHTML='<p class="empty-note">Aún no hay documentos de venta de paquetes.</p>';
  for(const sale of packageSales){const card=document.createElement('article');card.className='quote-card';const info=document.createElement('div');const h=document.createElement('h3');h.textContent=`${sale.recipient_name||'Cliente'} · ${eventTypeName(sale.items?.[0]?.package?.eventType)}`;const meta=document.createElement('p');meta.textContent=`${sale.sale_number} · ${formatDate(sale.event_date)} · ${money.format(Number(sale.total)||0)} · ${sale.status==='annulled'?'ANULADO':'Vigente'}`;const b=document.createElement('button');b.type='button';b.className='admin-button admin-button-primary';b.textContent='Abrir documento';b.addEventListener('click',()=>openSalesDocument(sale));info.append(h,meta);card.append(info,b);if(sale.status==='active')card.append(createSaleEditButton(sale));sales.append(card)}
  const clients=new Map();for(const row of [...quoteRows,...salesRows]){const key=(row.customer_document||row.recipient_name||'').toLowerCase();if(key&&!clients.has(key))clients.set(key,row)}
  const nameList=$('#packageClientNames'),docList=$('#packageClientDocuments');nameList.replaceChildren();docList.replaceChildren();for(const row of clients.values()){for(const [list,value] of [[nameList,row.recipient_name],[docList,row.customer_document]])if(value){const option=document.createElement('option');option.value=value;list.append(option)}}
}

function addPackageLine(item={}, {prepend=true}={}){
  const row=document.createElement('div');row.className='package-line';
  row.dataset.packageItemKey=item.package?.lineKey||crypto.randomUUID();
  const serviceLabel=document.createElement('label');serviceLabel.textContent='Servicio';const service=document.createElement('select');service.required=true;service.dataset.packageField='service';service.append(new Option('Seleccionar servicio',''));for(const name of packageServices){const option=new Option(name,`package-${name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-')}`);if(name==='Vestido de quinceañera'&&$('#packageForm').elements.packageEventType.value!=='event-quince')option.disabled=true;if(weddingQuinceServices.has(name)&&!['event-bodas','event-quince'].includes($('#packageForm').elements.packageEventType.value))option.disabled=true;service.append(option)}service.value=item.id||'';serviceLabel.append(service);
  const modeLabel=document.createElement('label');modeLabel.textContent='Forma de cobro';const mode=document.createElement('select');mode.dataset.packageField='mode';mode.append(new Option('Por persona','per_person'),new Option('Por producto','per_product'));mode.value=item.chargeMode==='per_product'||item.chargeMode==='total'?'per_product':'per_person';modeLabel.append(mode);
  const quantityLabel=document.createElement('label');quantityLabel.className='package-product-quantity';quantityLabel.textContent='Cantidad de productos';quantityLabel.hidden=mode.value!=='per_product';const productQuantity=document.createElement('input');productQuantity.type='number';productQuantity.min='1';productQuantity.max='999';productQuantity.step='1';productQuantity.required=mode.value==='per_product';productQuantity.value=String(mode.value==='per_product'?Math.min(999,Number(item.quantity)||1):1);productQuantity.dataset.packageField='productQuantity';quantityLabel.append(productQuantity);
  const priceLabel=document.createElement('label');priceLabel.className='package-unit-price';priceLabel.textContent=packageSaleEditMode?'Valor por producto editable (COP)':'Valor unitario (COP)';const price=document.createElement('input');price.required=true;price.disabled=false;price.readOnly=false;price.placeholder='Ej. 150.000';setMoneyInput(price,item.unitPrice??item.unit_price??'');price.dataset.packageField='price';priceLabel.append(price);
  const remove=document.createElement('button');remove.type='button';remove.className='remove-line';remove.textContent='×';remove.setAttribute('aria-label','Quitar servicio');remove.addEventListener('click',()=>{row.remove();updatePackageTotal()});
  const descLabel=document.createElement('label');descLabel.className='package-description';descLabel.textContent='Descripción del servicio';const desc=document.createElement('textarea');desc.rows=2;desc.maxLength=500;desc.placeholder='Detalla el servicio a prestar';desc.value=item.comment||'';desc.dataset.packageField='description';descLabel.append(desc);
  const photos=document.createElement('div');photos.className='package-line-photos';const photoTitle=document.createElement('strong');photoTitle.textContent='Fotografías de referencia para este servicio';const photoHint=document.createElement('small');photoHint.textContent='JPG, PNG o WebP · máximo 5 MB por imagen';const photoInputLabel=document.createElement('label');photoInputLabel.className='admin-button admin-button-outline upload-attachment';photoInputLabel.textContent='Agregar fotografías';const photoInput=document.createElement('input');photoInput.type='file';photoInput.accept='image/jpeg,image/png,image/webp';photoInput.multiple=true;photoInput.dataset.packageField='photos';photoInputLabel.append(photoInput);const photoList=document.createElement('div');photoList.className='package-line-photo-list';photos.append(photoTitle,photoHint,photoInputLabel,photoList);
  mode.addEventListener('change',()=>{quantityLabel.hidden=mode.value!=='per_product';productQuantity.required=mode.value==='per_product';updatePackageTotal()});service.addEventListener('change',updatePackageTotal);row.append(serviceLabel,modeLabel,priceLabel,remove,descLabel,quantityLabel,photos);row.addEventListener('input',updatePackageTotal);row.addEventListener('change',updatePackageTotal);if(prepend)$('#packageLines').prepend(row);else $('#packageLines').append(row);renderPackageLinePhotos(row);updatePackageTotal();
}

function updatePackageTotal(){const form=$('#packageForm');if(!form)return;const guests=Number(form.elements.guestCount.value)||0;let subtotal=0;for(const row of $('#packageLines').querySelectorAll('.package-line')){const mode=row.querySelector('[data-package-field="mode"]').value;const quantity=mode==='per_person'?guests:Number(row.querySelector('[data-package-field="productQuantity"]').value)||0;subtotal+=quantity*parseMoneyInput(row.querySelector('[data-package-field="price"]').value)}const discount=Math.round(subtotal*(Number(form.elements.discountPercent.value)||0)/100);const rates={iva_5:5,iva_19:19,consumo_8:8};const tax=Math.round((subtotal-discount)*(rates[form.elements.taxType.value]||0)/100);const total=money.format(subtotal-discount+tax);$('#packageTotal').textContent=total;$('#packageTotalTop').textContent=total}

function resetPackageForm(){for(const entries of pendingPackagePhotos.values())for(const entry of entries)URL.revokeObjectURL(entry.preview);pendingPackagePhotos=new Map();const form=$('#packageForm');form.reset();form.elements.validityDays.value='30';form.elements.discountPercent.value='0';form.elements.deposit.value='50';form.elements.quoteId.value='';form.elements.requestId.value='';$('#packageLines').replaceChildren();addPackageLine();packageEditingId=null;packageSaleMode=false;packageSaleEditMode=false;packageSaleEditingId=null;packageCurrentQuote=null;activePackageAttachments=[];activePackageAttachmentQuoteId=null;$('.package-reservation').hidden=true;$('#savePackageQuote').textContent='Guardar cotización';$('#savePackageQuote').hidden=false;$('#packageViewButton').hidden=true;$('#packageWhatsAppButton').hidden=true;$('#packageSaleButton').hidden=true;$('#packageEditorTitle').textContent='Nueva cotización de paquete';feedback($('#packageFeedback'),'');renderPackageAttachments();updatePackageTotal()}

function preparePackageFromRequest(row){resetPackageForm();const form=$('#packageForm');form.elements.requestId.value=row.id;form.elements.recipientName.value=row.customer_name||'';form.elements.phone.value=row.phone||'';form.elements.eventDate.value=row.event_date||'';form.elements.city.value=row.city||'';form.elements.packageEventType.value=requestPackageType(row);form.elements.packageEventType.dispatchEvent(new Event('change'));form.elements.eventName.value=eventTypeName(requestPackageType(row));form.elements.comments.value=[row.notes,row.items?.length?`Servicios que solicitó el cliente: ${(row.items||[]).map(item=>`${item.quantity} × ${item.name}`).join(' · ')}`:''].filter(Boolean).join('\n');$('#packageEditor').hidden=false;$('#packageEditor').scrollIntoView({behavior:'smooth',block:'start'})}

async function openPackageQuote(quote,forSale=false,copy=false){resetPackageForm();const form=$('#packageForm'),pkg=quote.items?.[0]?.package||{};for(const [field,key] of [['recipientName','recipient_name'],['customerDocument','customer_document'],['phone','phone'],['email','email'],['eventName','event_name'],['eventDate','event_date'],['city','city'],['validityDays','validity_days'],['comments','comments'],['discountPercent','discount_percent'],['paymentMethod','payment_method'],['deposit','deposit']])form.elements[field].value=quote[key]??'';form.elements.deposit.value=depositPercent(quote.deposit);form.elements.packageEventType.value=pkg.eventType||'';form.elements.guestCount.value=pkg.guestCount||'';form.elements.taxType.value=quote.tax_type||'';packageCurrentQuote=copy?null:quote;$('#packageLines').replaceChildren();for(const item of quote.items||[])addPackageLine(copy?{...item,package:{...item.package,lineKey:undefined}}:item,{prepend:false});packageEditingId=copy?null:quote.id;if(!copy)form.elements.quoteId.value=quote.id;$('#packageEditorTitle').textContent=copy?`Copiar ${quote.quote_number}`:forSale?`Generar venta desde ${quote.quote_number}`:`Ver / editar ${quote.quote_number}`;$('.package-reservation').hidden=!forSale;if(forSale){packageSaleMode=true;const date=quote.event_date||new Date().toISOString().slice(0,10);form.elements.reservedFrom.value=date;form.elements.reservedUntil.value=date;$('#savePackageQuote').textContent='Confirmar y generar documento de venta'}else{packageSaleMode=false;$('#savePackageQuote').textContent=copy?'Guardar copia':'Guardar cambios'}$('#savePackageQuote').hidden=Boolean(salesRows.some(s=>s.quote_id===quote.id)&&!copy&&!forSale);$('#packageViewButton').hidden=copy;$('#packageWhatsAppButton').hidden=copy||!quote.phone;$('#packageSaleButton').hidden=forSale||copy||Boolean(salesRows.some(s=>s.quote_id===quote.id));activePackageAttachmentQuoteId=copy?null:quote.id;if(!copy){try{const result=await api(`/api/admin?quoteAttachmentsFor=${encodeURIComponent(quote.id)}`);activePackageAttachments=result.quoteAttachments||[]}catch(error){feedback($('#packageFeedback'),`No se pudieron cargar las imágenes: ${error.message}`,true)}}renderPackageAttachments();$('#packageEditor').hidden=false;$('#packageEditor').scrollIntoView({behavior:'smooth',block:'start'});updatePackageTotal()}

async function openPackageSalesEditor(sale){$('#packagesDashboard').hidden=false;resetPackageForm();const form=$('#packageForm'),pkg=sale.items?.[0]?.package||{};for(const [field,key] of [['recipientName','recipient_name'],['customerDocument','customer_document'],['phone','phone'],['email','email'],['eventName','event_name'],['eventDate','event_date'],['city','city'],['comments','comments'],['discountPercent','discount_percent'],['paymentMethod','payment_method'],['deposit','deposit']])setFormValue(form,field,sale[key]);setFormValue(form,'deposit',depositPercent(sale.deposit));setFormValue(form,'packageEventType',pkg.eventType);setFormValue(form,'guestCount',pkg.guestCount);setFormValue(form,'taxType',sale.tax_type);setFormValue(form,'reservedFrom',sale.reserved_from||sale.event_date);setFormValue(form,'reservedUntil',sale.reserved_until||sale.event_date);$('.package-reservation').hidden=false;packageSaleEditMode=true;packageSaleEditingId=sale.id;packageCurrentQuote=sale;activePackageAttachmentQuoteId=sale.quote_id;$('#packageLines').replaceChildren();for(const item of sale.items||[])addPackageLine(item,{prepend:false});$('#packageEditorTitle').textContent=`Editar documento de venta · ${sale.sale_number}`;$('#savePackageQuote').textContent='Guardar cambios del documento de venta';$('#savePackageQuote').hidden=false;$('#packageViewButton').hidden=true;$('#packageWhatsAppButton').hidden=true;$('#packageSaleButton').hidden=true;$('#packageEditor').hidden=false;$('#packageEditor').scrollIntoView({behavior:'auto',block:'start'});form.elements.namedItem('recipientName')?.focus({preventScroll:true});feedback($('#packageFeedback'),'Modo edición: puedes ajustar los valores por producto. El PDF seguirá mostrando solo el total general.');try{const result=await api(`/api/admin?quoteAttachmentsFor=${encodeURIComponent(sale.quote_id)}`);activePackageAttachments=result.quoteAttachments||[]}catch{activePackageAttachments=[]}renderPackageAttachments();updatePackageTotal()}

function packageAttachmentsLocked(){return packageSaleMode||packageSaleEditMode||Boolean(activePackageAttachmentQuoteId&&salesRows.some(s=>s.quote_id===activePackageAttachmentQuoteId))}
function packageLinePhotosLocked(row){return packageAttachmentsLocked()}
function renderPackageLinePhotos(row){const list=row.querySelector('.package-line-photo-list'),input=row.querySelector('[data-package-field="photos"]');if(!list||!input)return;const locked=packageLinePhotosLocked(row);input.disabled=locked;const hint=row.querySelector('.package-line-photos small');if(hint)hint.textContent=locked?'Cotización asociada a una venta; las fotografías están bloqueadas.':'JPG, PNG o WebP · máximo 5 MB por imagen';list.replaceChildren();for(const item of activePackageAttachments.filter(a=>a.item_key===row.dataset.packageItemKey)){const card=document.createElement('figure');card.className='attachment-thumb';const img=document.createElement('img');img.src=item.url;img.alt=item.file_name;const caption=document.createElement('figcaption');caption.textContent=item.file_name;card.append(img,caption);if(!locked){const del=document.createElement('button');del.type='button';del.className='admin-button admin-button-quiet';del.textContent='Eliminar';del.addEventListener('click',async()=>{if(!confirm('¿Eliminar esta fotografía de referencia?'))return;try{await api('/api/admin',{method:'POST',body:JSON.stringify({action:'delete-quote-attachment',attachmentId:item.id})});activePackageAttachments=activePackageAttachments.filter(a=>a.id!==item.id);renderPackageLinePhotos(row);renderPackageAttachments()}catch(error){feedback($('#packageFeedback'),error.message,true)}});card.append(del)}list.append(card)}for(const entry of pendingPackagePhotos.get(row.dataset.packageItemKey)||[]){const card=document.createElement('figure');card.className='attachment-thumb is-pending';const img=document.createElement('img');img.src=entry.preview;img.alt=entry.file.name;const caption=document.createElement('figcaption');caption.textContent=`${entry.file.name} · pendiente de guardar`;const del=document.createElement('button');del.type='button';del.className='admin-button admin-button-quiet';del.textContent='Quitar';del.addEventListener('click',()=>{URL.revokeObjectURL(entry.preview);const remaining=(pendingPackagePhotos.get(row.dataset.packageItemKey)||[]).filter(item=>item!==entry);if(remaining.length)pendingPackagePhotos.set(row.dataset.packageItemKey,remaining);else pendingPackagePhotos.delete(row.dataset.packageItemKey);renderPackageLinePhotos(row)});card.append(img,caption,del);list.append(card)}}
function renderPackageAttachments(){const list=$('#packageAttachmentList'),input=$('#packageAttachmentInput'),hint=$('#packageAttachmentHint');if(!list||!input||!hint)return;const locked=packageAttachmentsLocked();input.disabled=locked;hint.textContent=locked?'Cotización asociada a un documento de venta: las fotografías quedan bloqueadas.':'Las fotos se seleccionan desde cada servicio y se guardan con la cotización. JPG, PNG o WebP; máximo 5 MB por imagen.';list.replaceChildren();for(const row of $('#packageLines').querySelectorAll('.package-line'))renderPackageLinePhotos(row)}
function renderPackageAttachmentPrint(quote){const grid=$('#attachmentPrintGrid');grid.replaceChildren();const matches=quote?.id&&activePackageAttachmentQuoteId===quote.id?activePackageAttachments:[];$('#printAttachments').hidden=!matches.length;for(const item of matches){const figure=document.createElement('figure');figure.className='print-attachment-card';const image=document.createElement('img');image.src=item.url;const service=quote.items?.find(line=>line.package?.lineKey===item.item_key);image.alt=service?.name||item.file_name;image.className='print-attachment-image';const caption=document.createElement('figcaption');caption.textContent=service?.name||item.file_name;figure.append(image,caption);grid.append(figure)}}
async function uploadPackageAttachmentFiles(files,input,row){const uploaded=[];if(!activePackageAttachmentQuoteId||packageAttachmentsLocked())return uploaded;input.disabled=true;for(const file of files){if(!['image/jpeg','image/png','image/webp'].includes(file.type)){feedback($('#packageFeedback'),`${file.name}: formato no permitido.`,true);continue}try{const blob=await compressAttachment(file);const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=reject;reader.readAsDataURL(blob)});const result=await api('/api/admin',{method:'POST',body:JSON.stringify({action:'upload-quote-attachment',quoteId:activePackageAttachmentQuoteId,itemKey:row.dataset.packageItemKey,fileName:file.name,contentType:blob.type,data})});activePackageAttachments.push(result.attachment);uploaded.push(file);feedback($('#packageFeedback'),`Fotografía ${file.name} anexada al servicio.`)}catch(error){feedback($('#packageFeedback'),`${file.name}: ${error.message}`,true)}}input.value='';renderPackageLinePhotos(row);return uploaded}
async function handlePackagePhotoSelection(input,row){const files=[...input.files||[]];if(!files.length)return;if(packageAttachmentsLocked()){feedback($('#packageFeedback'),'Las fotografías quedan bloqueadas cuando la cotización ya tiene documento de venta.',true);input.value='';return}const savedKeys=new Set((packageCurrentQuote?.items||[]).map(item=>item.package?.lineKey).filter(Boolean));if(activePackageAttachmentQuoteId&&savedKeys.has(row.dataset.packageItemKey)){await uploadPackageAttachmentFiles(files,input,row);return}const pending=pendingPackagePhotos.get(row.dataset.packageItemKey)||[];for(const file of files){if(!['image/jpeg','image/png','image/webp'].includes(file.type)){feedback($('#packageFeedback'),`${file.name}: formato no permitido.`,true);continue}pending.push({file,preview:URL.createObjectURL(file)})}if(pending.length)pendingPackagePhotos.set(row.dataset.packageItemKey,pending);input.value='';renderPackageLinePhotos(row);feedback($('#packageFeedback'),'Fotografías seleccionadas. Se guardarán al guardar la cotización.')}
async function uploadPendingPackagePhotos(){if(!activePackageAttachmentQuoteId||!pendingPackagePhotos.size)return;for(const [itemKey,entries] of [...pendingPackagePhotos]){const row=[...$('#packageLines').querySelectorAll('.package-line')].find(line=>line.dataset.packageItemKey===itemKey);if(!row)continue;const input=row.querySelector('[data-package-field="photos"]');const uploaded=await uploadPackageAttachmentFiles(entries.map(entry=>entry.file),input,row);const remaining=entries.filter(entry=>!uploaded.includes(entry.file));for(const entry of entries.filter(entry=>uploaded.includes(entry.file)))URL.revokeObjectURL(entry.preview);if(remaining.length)pendingPackagePhotos.set(itemKey,remaining);else pendingPackagePhotos.delete(itemKey)}renderPackageAttachments()}

$('#packageForm').addEventListener('input',updatePackageTotal);$('#packageForm').addEventListener('change',updatePackageTotal);
$('#packageForm').elements.packageEventType.addEventListener('change',()=>{const eventType=$('#packageForm').elements.packageEventType.value,dressId='package-vestido-de-quinceanera';for(const select of $('#packageLines').querySelectorAll('[data-package-field="service"]')){const dress=select.querySelector(`option[value="${dressId}"]`);dress.disabled=eventType!=='event-quince';if(dress.disabled&&select.value===dressId)select.value='';for(const name of weddingQuinceServices){const id=`package-${name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-')}`,option=select.querySelector(`option[value="${id}"]`);if(option)option.disabled=!['event-bodas','event-quince'].includes(eventType);if(option?.disabled&&select.value===id)select.value=''}}});
$('#newPackageQuote').addEventListener('click',()=>{resetPackageForm();$('#packageEditor').hidden=false;$('#packageEditor').scrollIntoView({behavior:'smooth',block:'start'})});
$('#closePackageEditor').addEventListener('click',()=>{$('#packageEditor').hidden=true});$('#addPackageLine').addEventListener('click',()=>addPackageLine());
$('#packageViewButton').addEventListener('click',()=>{if(!packageCurrentQuote)return;if(packageCurrentQuote.sale_number)openSalesDocument(packageCurrentQuote);else printQuote(packageCurrentQuote)});
$('#packageWhatsAppButton').addEventListener('click',()=>{if(packageCurrentQuote)sendDocumentToWhatsApp(packageCurrentQuote)});
function startPackageSale(quote){if(!confirm('Al generar el documento de venta, esta cotización quedará bloqueada. El documento de venta solo podrá anularse y, para corregirlo, tendrás que crear una cotización nueva. ¿Continuar?'))return;openPackageQuote(quote,true)}
$('#packageSaleButton').addEventListener('click',()=>{if(packageCurrentQuote)startPackageSale(packageCurrentQuote)});
$('#packageQuoteSearch').addEventListener('input',renderPackages);$('#packageSaleSearch').addEventListener('input',renderPackages);
for(const field of ['recipientName','customerDocument'])$('#packageForm').elements[field].addEventListener('change',()=>fillSavedClientFields($('#packageForm'),findSavedClient($('#packageForm').elements[field].value,field)));
for(const field of ['recipientName','customerDocument'])quoteBuilder.elements[field].addEventListener('change',()=>fillSavedClientFields(quoteBuilder,findSavedClient(quoteBuilder.elements[field].value,field)));

$('#packageForm').addEventListener('submit',async event=>{
  event.preventDefault();const form=event.currentTarget;const guestCount=Number(form.elements.guestCount.value);const rows=[...$('#packageLines').querySelectorAll('.package-line')];if(!rows.length){feedback($('#packageFeedback'),'Agrega al menos un servicio.',true);return}
  const items=rows.map(row=>{const service=row.querySelector('[data-package-field="service"]'),mode=row.querySelector('[data-package-field="mode"]'),name=packageServices.find(x=>`package-${x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-')}`===service.value);return{id:service.value,name,category:'Paquete de eventos',quantity:mode.value==='per_person'?guestCount:Number(row.querySelector('[data-package-field="productQuantity"]').value),unitPrice:parseMoneyInput(row.querySelector('[data-package-field="price"]').value),chargeMode:mode.value,comment:row.querySelector('[data-package-field="description"]').value,inventoryItem:false,package:{kind:'event-package',eventType:form.elements.packageEventType.value,guestCount,lineKey:row.dataset.packageItemKey}}});
  if(items.some(item=>!item.name||!Number.isFinite(item.unitPrice)||item.unitPrice<0)){feedback($('#packageFeedback'),'Revisa los servicios, descripciones y valores.',true);return}
  const data={action:packageSaleEditMode?'update-sale':packageSaleMode?'create-sale':packageEditingId?'update-quote':'create-quote',saleId:packageSaleEditingId||undefined,quoteId:packageSaleMode?packageCurrentQuote.id:packageEditingId||undefined,requestId:form.elements.requestId.value||null,reservedFrom:form.elements.reservedFrom.value,reservedUntil:form.elements.reservedUntil.value,recipientName:form.elements.recipientName.value,customerDocument:form.elements.customerDocument.value,phone:form.elements.phone.value,email:form.elements.email.value,eventName:form.elements.eventName.value||eventTypeName(form.elements.packageEventType.value),eventDate:form.elements.eventDate.value,city:form.elements.city.value,validityDays:Number(form.elements.validityDays.value),comments:form.elements.comments.value,discountPercent:Number(form.elements.discountPercent.value),taxType:form.elements.taxType.value,paymentMethod:form.elements.paymentMethod.value,deposit:form.elements.deposit.value,items};
  if((packageSaleMode||packageSaleEditMode)&&(!data.reservedFrom||!data.reservedUntil||data.reservedUntil<data.reservedFrom)){feedback($('#packageFeedback'),'Indica un periodo válido para el evento.',true);return}
  const button=$('#savePackageQuote');button.disabled=true;feedback($('#packageFeedback'),packageSaleEditMode?'Guardando cambios del documento de venta…':packageSaleMode?'Generando documento de venta…':'Guardando cotización…');
  try{const result=await api('/api/admin',{method:'POST',body:JSON.stringify(data)});const saved=result.quote||result.salesDocument;const wasEditingSale=packageSaleEditMode;packageCurrentQuote=saved;if(wasEditingSale){await loadData();const updated=salesRows.find(row=>row.id===saved.id)||saved;resetPackageForm();$('#packageEditor').hidden=true;feedback($('#pageFeedback'),`Documento ${updated.sale_number} actualizado.`);await openSalesDocument(updated);return}if(result.quote){if(activePackageAttachmentQuoteId!==saved.id)activePackageAttachments=[];activePackageAttachmentQuoteId=saved.id;packageEditingId=saved.id;form.elements.quoteId.value=saved.id;$('#packageEditorTitle').textContent=`Ver / editar ${saved.quote_number}`;$('#savePackageQuote').textContent='Guardar cambios';$('#packageViewButton').hidden=false;$('#packageWhatsAppButton').hidden=!saved.phone;$('#packageSaleButton').hidden=false;feedback($('#packageFeedback'),`Cotización ${saved.quote_number} guardada.`);renderPackageAttachments()}else{packageSaleMode=false;$('.package-reservation').hidden=true;$('#savePackageQuote').hidden=true;$('#packageSaleButton').hidden=true;$('#packageViewButton').hidden=false;$('#packageWhatsAppButton').hidden=!saved.phone;feedback($('#packageFeedback'),`Documento de venta ${saved.sale_number} generado.`)}await loadData();if(result.quote)await uploadPendingPackagePhotos();renderPrintDocument(saved,Boolean(result.salesDocument));if(result.salesDocument)await openSalesDocument(saved)}catch(error){feedback($('#packageFeedback'),error.message,true)}finally{button.disabled=false}
});

async function deleteQuote(quote) {
  if (!window.confirm(`¿Eliminar la cotización ${quote.quote_number} de ${quote.recipient_name}?`)) return;
  try {
    await api('/api/admin', { method: 'POST', body: JSON.stringify({ action: 'delete-quote', quoteId: quote.id }) });
    quoteRows = quoteRows.filter((row) => row.id !== quote.id);
    renderQuotes();
    feedback($('#pageFeedback'), `Se eliminó la cotización ${quote.quote_number}.`);
  } catch (error) {
    feedback($('#pageFeedback'), error.message, true);
  }
}

async function updateRequestStatus(row, status) {
  try {
    await api('/api/admin', { method: 'POST', body: JSON.stringify({ action: 'status', requestId: row.id, status }) });
    await loadData();
  } catch (error) {
    feedback($('#pageFeedback'), error.message, true);
  }
}

function productOptions(selectedId = '', includeEvents = true) {
  const options = [...products, ...(includeEvents ? eventOptions : [])].map((item) => {
    const option = document.createElement('option');
    option.value = item.id;
    option.textContent = `${item.name} · ${item.category}`;
    if (item.id === selectedId) option.selected = true;
    return option;
  });
  const customOption = document.createElement('option');
  customOption.value = 'outside-inventory';
  customOption.textContent = 'Producto fuera del inventario';
  options.unshift(customOption);
  return options;
}

function addQuoteLine(item = {}, { prepend = true, focus = true } = {}) {
  const row = document.createElement('div');
  row.className = 'quote-line';
  const itemLabel = document.createElement('label');
  itemLabel.className = 'item-select';
  itemLabel.textContent = 'Ítem';
  const select = document.createElement('select');
  select.dataset.field = 'product';
  select.required = true;
  const initial = document.createElement('option');
  initial.value = '';
  initial.textContent = 'Seleccionar del catálogo';
  select.append(initial, ...productOptions(item.id || ''));
  itemLabel.append(select);

  const customNameLabel = document.createElement('label');
  customNameLabel.className = 'custom-item-name';
  customNameLabel.textContent = 'Nombre del producto fuera del inventario';
  customNameLabel.hidden = true;
  const customName = document.createElement('input');
  customName.type = 'text';
  customName.maxLength = 180;
  customName.placeholder = 'Escribe el nombre para esta cotización';
  customName.dataset.field = 'customName';
  customName.disabled = true;
  customNameLabel.append(customName);
  select.addEventListener('change', () => {
    const isCustom = select.value === 'outside-inventory';
    row.classList.toggle('has-custom-item', isCustom);
    customNameLabel.hidden = !isCustom;
    customName.disabled = !isCustom;
    customName.required = isCustom;
    if (isCustom) customName.focus();
    else customName.value = '';
    updateTotal();
  });
  if (item.id === 'outside-inventory') { select.value='outside-inventory'; row.classList.add('has-custom-item'); customNameLabel.hidden=false; customName.disabled=false; customName.required=true; customName.value=item.name||''; }

  const quantityLabel = document.createElement('label');
  quantityLabel.className = 'quantity-label';
  quantityLabel.textContent = 'Cantidad';
  const quantity = document.createElement('input');
  quantity.type = 'number';
  quantity.min = '1';
  quantity.step = '1';
  quantity.value = String(item.quantity || 1);
  quantity.dataset.field = 'quantity';
  quantity.required = true;
  quantityLabel.append(quantity);

  const priceLabel = document.createElement('label');
  priceLabel.className = 'unit-label';
  const priceCaption=document.createElement('span');
  priceCaption.textContent = editingSaleId ? 'Valor por producto editable (COP)' : 'Valor unitario (COP)';
  priceLabel.append(priceCaption);
  const price = document.createElement('input');
  setMoneyInput(price, item.unitPrice === undefined ? (item.unit_price === undefined ? '' : item.unit_price) : item.unitPrice);
  price.disabled=false;price.readOnly=false;
  price.placeholder = editingSaleId ? 'Ej. 150.000' : 'Ej. 150.000';
  price.dataset.field = 'price';
  price.required = true;
  priceLabel.append(price);
  const lineTotal=document.createElement('output');lineTotal.className='line-total-inline';lineTotal.dataset.field='lineTotal';priceLabel.append(lineTotal);
  const syncPriceLabel = () => {
    const eventItem = select.value.startsWith('event-');
    priceCaption.textContent = editingSaleId ? (eventItem ? 'Valor base editable (COP)' : 'Valor por producto editable (COP)') : eventItem ? 'Valor base del evento (COP)' : 'Valor unitario (COP)';
    price.placeholder = eventItem ? '0 si cotizas solo subítems' : 'Por definir';
  };
  select.addEventListener('change', syncPriceLabel);
  syncPriceLabel();

  const noteLabel = document.createElement('label');
  noteLabel.className = 'line-comment';
  noteLabel.textContent = 'Comentario del ítem';
  const note = document.createElement('input');
  note.type = 'text';
  note.maxLength = 500;
  note.value = item.comment || '';
  note.placeholder = 'Opcional';
  note.dataset.field = 'comment';
  noteLabel.append(note);

  const eventSubitems = document.createElement('section');
  eventSubitems.className = 'event-subitems';
  eventSubitems.hidden = !String(item.id || '').startsWith('event-');
  const subitemHeader = document.createElement('div');
  subitemHeader.className = 'event-subitems-header';
  const subitemTitle = document.createElement('strong');
  subitemTitle.textContent = 'Complementos del evento';
  const addSubitemButton = document.createElement('button');
  addSubitemButton.type = 'button';
  addSubitemButton.className = 'admin-button admin-button-outline add-subitem';
  addSubitemButton.textContent = '+ Agregar subítem';
  const subitemHint = document.createElement('span');
  subitemHint.className = 'event-subitems-hint';
  subitemHint.textContent = 'Escribe un servicio o selecciónalo del mobiliario. Su valor se sumará al evento.';
  const subitemList = document.createElement('div');
  subitemList.className = 'event-subitems-list';
  subitemHeader.append(subitemTitle, addSubitemButton);
  eventSubitems.append(subitemHeader, subitemHint, subitemList);
  addSubitemButton.addEventListener('click', () => {
    addQuoteSubitem(subitemList);
    if (editingQuoteId) quoteIsDirty = true;
    updateTotal();
  });
  (item.subitems || []).forEach((subitem) => addQuoteSubitem(subitemList, subitem));
  const syncSubitemsAvailability = () => {
    const enabled = select.value.startsWith('event-');
    eventSubitems.hidden = !enabled;
    row.classList.toggle('has-event-subitems', enabled);
    subitemList.querySelectorAll('input,select').forEach((control) => { control.disabled = !enabled; });
  };
  select.addEventListener('change', () => {
    syncSubitemsAvailability();
  });
  if (String(item.id || '').startsWith('event-')) row.classList.add('has-event-subitems');
  else subitemList.querySelectorAll('input,select').forEach((control) => { control.disabled = true; });

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'remove-line';
  remove.textContent = '×';
  remove.setAttribute('aria-label', 'Quitar este ítem');
  remove.addEventListener('click', () => { row.remove(); if(editingQuoteId)quoteIsDirty=true; updateTotal(); });
  row.append(itemLabel, customNameLabel, quantityLabel, priceLabel, noteLabel, eventSubitems, remove);
  for (const control of row.querySelectorAll('input,select')) control.addEventListener('input', updateTotal);
  if (prepend) quoteLines.prepend(row);
  else quoteLines.append(row);
  updateTotal();
  if (focus) {
    select.focus({ preventScroll: true });
    row.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  return row;
}

function addQuoteSubitem(list, item = {}) {
  const row = document.createElement('div');
  row.className = 'quote-subitem';
  const productLabel = document.createElement('label');
  productLabel.textContent = 'Servicio / mobiliario';
  const select = document.createElement('select');
  select.dataset.subfield = 'product';
  select.required = true;
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = 'Seleccionar del mobiliario';
  select.append(placeholder, ...productOptions(item.id || '', false));
  productLabel.append(select);

  const manualLabel = document.createElement('label');
  manualLabel.className = 'subitem-manual-name';
  manualLabel.textContent = 'Nombre del servicio fuera del inventario';
  manualLabel.hidden = true;
  const manualName = document.createElement('input');
  manualName.type = 'text'; manualName.maxLength = 180;
  manualName.placeholder = 'Ej. Decoración de techo, luces básicas';
  manualName.dataset.subfield = 'manualName'; manualName.disabled = true;
  manualLabel.append(manualName);

  const quantityLabel = document.createElement('label');
  quantityLabel.textContent = 'Cantidad';
  const quantity = document.createElement('input');
  quantity.type = 'number'; quantity.min = '1'; quantity.step = '1';
  quantity.value = String(item.quantity || 1); quantity.required = true;
  quantity.dataset.subfield = 'quantity'; quantityLabel.append(quantity);

  const priceLabel = document.createElement('label');
  priceLabel.textContent = 'Valor unitario (COP)';
  const price = document.createElement('input');
  setMoneyInput(price, item.unitPrice === undefined ? (item.unit_price === undefined ? '' : item.unit_price) : item.unitPrice);
  price.placeholder = editingSaleId ? 'Ej. 150.000' : 'Por definir'; price.required = true; price.disabled=false;price.readOnly=false;price.dataset.subfield = 'price';
  priceLabel.append(price);
  const lineTotal=document.createElement('output');lineTotal.className='line-total-inline';lineTotal.dataset.subfield='lineTotal';priceLabel.append(lineTotal);

  const remove = document.createElement('button');
  remove.type = 'button'; remove.className = 'remove-subitem'; remove.textContent = 'Quitar';
  remove.addEventListener('click', () => { row.remove(); if (editingQuoteId) quoteIsDirty = true; updateTotal(); });
  select.addEventListener('change', () => {
    const manual = select.value === 'outside-inventory';
    row.classList.toggle('has-manual-subitem', manual);
    manualLabel.hidden = !manual; manualName.disabled = !manual; manualName.required = manual;
    if (manual) manualName.focus(); else manualName.value = '';
    updateTotal();
  });
  if (item.id === 'outside-inventory') {
    select.value = 'outside-inventory'; row.classList.add('has-manual-subitem');
    manualLabel.hidden = false; manualName.disabled = false; manualName.required = true; manualName.value = item.name || '';
  } else if (item.id) select.value = item.id;
  row.append(productLabel, manualLabel, quantityLabel, priceLabel, remove);
  row.querySelectorAll('input,select').forEach((control) => control.addEventListener('input', updateTotal));
  list.append(row);
  return row;
}

function selectedCatalogItem(select) {
  return [...products, ...eventOptions].find((item) => item.id === select.value);
}

function updateTotal() {
  let subtotal = 0;
  for (const line of quoteLines.querySelectorAll('.quote-line')) {
    const quantityField=$('[data-field="quantity"]',line),priceField=$('[data-field="price"]',line);
    const lineAmount=Math.max(0, Number(quantityField?.value) || 0) * parseMoneyInput(priceField?.value);
    subtotal += lineAmount;
    const lineTotal=$('[data-field="lineTotal"]',line);if(lineTotal)lineTotal.textContent=`Total del producto: ${money.format(lineAmount)}`;
    for (const subitem of line.querySelectorAll('.quote-subitem')) {
      const childQuantity=$('[data-subfield="quantity"]',subitem),childPrice=$('[data-subfield="price"]',subitem);
      const childAmount=Math.max(0, Number(childQuantity?.value) || 0) * parseMoneyInput(childPrice?.value);
      subtotal += childAmount;
      const childTotal=$('[data-subfield="lineTotal"]',subitem);if(childTotal)childTotal.textContent=`Total del complemento: ${money.format(childAmount)}`;
    }
  }
  const discount = Math.round(subtotal * (Number(quoteBuilder.elements.namedItem('discountPercent')?.value) || 0) / 100);
  const taxable = Math.max(0, subtotal - discount);
  const taxRates = { iva_5: 5, iva_19: 19, consumo_8: 8 };
  const taxPercent = quoteBuilder.elements.namedItem('includeTaxes')?.checked ? (taxRates[quoteBuilder.elements.namedItem('taxType')?.value] || 0) : 0;
  const taxAmount = Math.round(taxable * taxPercent / 100);
  $('#quoteTotal').textContent = money.format(taxable + taxAmount);
}

quoteBuilder.elements.includeTaxes.addEventListener('change', () => {
  const enabled = quoteBuilder.elements.includeTaxes.checked;
  $('#taxTypeField').hidden = !enabled;
  quoteBuilder.elements.taxType.disabled = !enabled;
  if (!enabled) quoteBuilder.elements.taxType.value = '';
  updateTotal();
});
quoteBuilder.elements.taxType.addEventListener('change', updateTotal);

$('#addLineButton').addEventListener('click', () => { addQuoteLine(); if(editingQuoteId)quoteIsDirty=true; });
$('#newQuoteButton').addEventListener('click', () => resetQuoteBuilder());

function resetQuoteBuilder() {
  quoteBuilder.reset();
  $('#taxTypeField').hidden = true;
  quoteBuilder.elements.taxType.disabled = true;
  quoteLines.replaceChildren();
  quoteBuilder.elements.requestId.value = '';
  editingQuoteId=null;
  editingSaleId=null;
  quoteIsDirty=false;
  activeSaleDocument=null;
  addQuoteLine();
  lastSavedQuote = null;
  $('#quoteActions').hidden = true;
  $('#quoteTitle').textContent = 'Preparar cotización';
  $('#quoteActionNote').textContent='Abre la vista formal y descarga el PDF desde allí.';
  $('#saleFields').hidden=true;quoteBuilder.elements.reservedFrom.required=false;quoteBuilder.elements.reservedUntil.required=false;
  $('#saveQuoteButton').textContent='Guardar cotización';$('#cancelSaleDraftButton').hidden=true;pendingSaleQuoteId=null;
  feedback($('#quoteFeedback'), '');
}

function prepareFromRequest(row) {
  resetQuoteBuilder();
  quoteBuilder.elements.requestId.value = row.id;
  quoteBuilder.elements.recipientName.value = row.customer_name || '';
  quoteBuilder.elements.phone.value = row.phone || '';
  quoteBuilder.elements.eventDate.value = row.event_date || '';
  quoteBuilder.elements.city.value = row.city || '';
  quoteBuilder.elements.comments.value = row.notes ? `Solicitud del cliente: ${row.notes}` : '';
  quoteLines.replaceChildren();
  for (const item of row.items || []) addQuoteLine({ id: item.id, quantity: item.quantity, unitPrice: '' }, { prepend: false, focus: false });
  if (!row.items?.length) addQuoteLine();
  $('#quoteTitle').textContent = `Responder a ${row.customer_name || 'cliente'}`;
  $('#quoteBuilder').scrollIntoView({ behavior: 'smooth', block: 'start' });
  document.querySelectorAll('.request-card').forEach((card) => card.classList.toggle('is-active', card.dataset.requestId === row.id));
}

quoteBuilder.addEventListener('input', updateTotal);
quoteBuilder.addEventListener('change', updateTotal);
quoteBuilder.addEventListener('input',()=>{if(editingQuoteId)quoteIsDirty=true});
quoteBuilder.addEventListener('change',()=>{if(editingQuoteId)quoteIsDirty=true});
quoteBuilder.addEventListener('submit', async (event) => {
  event.preventDefault();
  const items = [...quoteLines.querySelectorAll('.quote-line')].map((line) => {
    const select = $('[data-field="product"]', line);
    const subitems = select.value.startsWith('event-') ? [...line.querySelectorAll('.quote-subitem')].map((subitem) => {
      const childSelect = $('[data-subfield="product"]', subitem);
      if (childSelect.value === 'outside-inventory') {
        const name = $('[data-subfield="manualName"]', subitem).value.trim();
        return name ? { id: 'outside-inventory', name, category: 'Servicio fuera del inventario', quantity: Number($('[data-subfield="quantity"]', subitem).value), unitPrice: parseMoneyInput($('[data-subfield="price"]', subitem).value), inventoryItem: false } : null;
      }
      const child = products.find((product) => product.id === childSelect.value);
      return child ? { id: child.id, name: child.name, category: child.category, quantity: Number($('[data-subfield="quantity"]', subitem).value), unitPrice: parseMoneyInput($('[data-subfield="price"]', subitem).value), inventoryItem: true } : null;
    }) : [];
    if (subitems.some((subitem) => !subitem)) return null;
    if (select.value === 'outside-inventory') {
      const name = $('[data-field="customName"]', line).value.trim();
      return name ? {
        id: 'outside-inventory',
        name,
        category: 'Producto fuera del inventario',
        quantity: Number($('[data-field="quantity"]', line).value),
        unitPrice: parseMoneyInput($('[data-field="price"]', line).value),
        comment: $('[data-field="comment"]', line).value,
        inventoryItem: false,
        subitems: []
      } : null;
    }
    const item = selectedCatalogItem(select);
    return item ? {
      id: item.id,
      name: item.name,
      category: item.category,
      quantity: Number($('[data-field="quantity"]', line).value),
      unitPrice: parseMoneyInput($('[data-field="price"]', line).value),
      comment: $('[data-field="comment"]', line).value,
      inventoryItem: products.some((product) => product.id === item.id),
      subitems
    } : null;
  }).filter(Boolean);
  if (items.length !== quoteLines.querySelectorAll('.quote-line').length || !items.length) {
    feedback($('#quoteFeedback'), 'Elige un producto para cada línea.', true);
    return;
  }
  if (quoteBuilder.elements.includeTaxes.checked && !quoteBuilder.elements.taxType.value) {
    feedback($('#quoteFeedback'), 'Selecciona IVA 5%, IVA 19% o impuesto al consumo 8%.', true);
    return;
  }
  const data = {
    action: editingSaleId ? 'update-sale' : pendingSaleQuoteId ? 'create-sale' : editingQuoteId ? 'update-quote' : 'create-quote',
    quoteId: pendingSaleQuoteId || editingQuoteId,
    saleId: editingSaleId || undefined,
    reservedFrom: quoteBuilder.elements.reservedFrom.value,
    reservedUntil: quoteBuilder.elements.reservedUntil.value,
    requestId: quoteBuilder.elements.requestId.value || null,
    recipientName: quoteBuilder.elements.recipientName.value,
    phone: quoteBuilder.elements.phone.value,
    customerDocument: quoteBuilder.elements.customerDocument.value,
    email: quoteBuilder.elements.email.value,
    eventName: quoteBuilder.elements.eventName.value,
    eventDate: quoteBuilder.elements.eventDate.value,
    city: quoteBuilder.elements.city.value,
    validityDays: Number(quoteBuilder.elements.validityDays.value),
    comments: quoteBuilder.elements.comments.value,
    discountPercent: Number(quoteBuilder.elements.discountPercent.value),
    taxType: quoteBuilder.elements.includeTaxes.checked ? quoteBuilder.elements.taxType.value : '',
    paymentMethod: quoteBuilder.elements.paymentMethod.value,
    deposit: quoteBuilder.elements.deposit.value,
    items
  };
  const button = $('#saveQuoteButton');
  button.disabled = true;
  feedback($('#quoteFeedback'), editingSaleId ? 'Guardando cambios del documento de venta…' : pendingSaleQuoteId ? 'Generando el documento de venta…' : editingQuoteId ? 'Guardando cambios…' : 'Guardando la cotización…');
  try {
    const result = await api('/api/admin', { method: 'POST', body: JSON.stringify(data) });
    const saved = result.quote || result.salesDocument;
    const wasEditingSale=Boolean(editingSaleId);
    if(wasEditingSale){await loadData();resetQuoteBuilder();const updated=salesRows.find(row=>row.id===saved.id)||saved;feedback($('#pageFeedback'),`Documento ${updated.sale_number} actualizado.`);await openSalesDocument(updated);return;}
    lastSavedQuote = saved;
    if(result.quote){editingQuoteId=saved.id;quoteIsDirty=false;$('#saveQuoteButton').textContent='Guardar cambios';}
    $('#quoteActions').hidden = false;
    $('#sendWhatsAppButton').hidden = !saved.phone;
    $('#generateSaleButton').hidden=Boolean(result.salesDocument)||salesRows.some(s=>s.quote_id===saved.id);
    $('#quoteActionNote').textContent=result.salesDocument?'Documento de venta generado y asociado a la cotización.':'Revisa o edita los datos. Guarda los cambios antes de generar la venta.';
    renderPrintDocument(saved);
    if (result.salesDocument) { pendingSaleQuoteId=null; $('#saleFields').hidden=true; quoteBuilder.elements.reservedFrom.required=false; quoteBuilder.elements.reservedUntil.required=false; $('#saveQuoteButton').textContent='Guardar cotización'; $('#cancelSaleDraftButton').hidden=true; feedback($('#quoteFeedback'), `Documento de venta ${saved.sale_number} generado.`); }
    else feedback($('#quoteFeedback'), `Cotización ${saved.quote_number} guardada.`);
    await loadData();
    if (result.salesDocument) await openSalesDocument(saved);
  } catch (error) {
    feedback($('#quoteFeedback'), error.message, true);
  } finally {
    button.disabled = false;
  }
});

function renderPrintDocument(quote, isSale = false) {
  const number = isSale ? quote.sale_number : quote.quote_number;
  $('#printQuoteNumber').textContent = number || '';
  document.querySelector('.print-info-grid .print-info-box:nth-child(2) dt').textContent = isSale ? 'N.º documento:' : 'N.º cotización:';
  $('.print-title h2').textContent = isSale ? 'DOCUMENTO DE VENTA' : 'COTIZACIÓN';
  $('#printAnnulled').hidden = !isSale || quote.status !== 'annulled';
  $('#printAnnulmentReason').textContent = quote.annulment_reason || '';
  $('#previewToolbarTitle').textContent = isSale ? `Documento de venta · ${number}` : 'Vista previa · Cotización formal';
  $('#editSaleDocumentButton').hidden=!isSale||quote.status==='annulled';
  $('#printCreatedAt').textContent = `Fecha de emisión: ${formatDate(quote.created_at || new Date().toISOString())}`;
  $('#printRecipient').textContent = quote.recipient_name || '';
  $('#printCustomerDocument').textContent = quote.customer_document || '—';
  $('#printPhone').textContent = quote.phone || '—';
  $('#printEmail').textContent = quote.email || '—';
  const packageInfo=quote.items?.find(item=>item?.package?.kind==='event-package')?.package;
  $('#printEventName').textContent = quote.event_name || '—';
  $('#printPackageTypeLabel').hidden=!packageInfo;$('#printPackageType').hidden=!packageInfo;$('#printGuestCountLabel').hidden=!packageInfo;$('#printGuestCount').hidden=!packageInfo;
  $('#printPackageType').textContent=packageInfo?eventTypeName(packageInfo.eventType):'';$('#printGuestCount').textContent=packageInfo?String(packageInfo.guestCount):'';
  $('#printEventDate').textContent = formatDate(quote.event_date);
  $('#printAvailabilityNote').textContent=isSale?'Documento interno de control de venta. La reserva del mobiliario corresponde al periodo indicado y queda sujeta a la confirmación del anticipo o abono acordado.':'Durante la vigencia indicada se respetan los valores cotizados. La disponibilidad de los productos no queda reservada por esta cotización y se confirma al formalizar la reserva con el anticipo o abono acordado.';
  $('#printReservedFromLabel').hidden=!isSale;$('#printReservedFrom').hidden=!isSale;$('#printReservedUntilLabel').hidden=!isSale;$('#printReservedUntil').hidden=!isSale;
  $('#printReservedFrom').textContent=formatDate(quote.reserved_from);$('#printReservedUntil').textContent=formatDate(quote.reserved_until);
  $('#printCity').textContent = quote.city || 'Por confirmar';
  const validityDays = Number(quote.validity_days) || 30;
  $('#printValidity').textContent = isSale ? 'No aplica' : `${validityDays} días`;
  const issued = new Date(`${(quote.created_at || new Date().toISOString()).slice(0, 10)}T12:00:00`);
  issued.setDate(issued.getDate() + validityDays);
  $('#printValidUntil').textContent = isSale ? 'No aplica' : formatDate(issued.toISOString().slice(0, 10));
  const computedSubtotal=(quote.items||[]).reduce((sum,item)=>sum+(Number(item.quantity)||0)*(Number(item.unitPrice)||0)+(item.subitems||[]).reduce((childSum,child)=>childSum+(Number(child.quantity)||0)*(Number(child.unitPrice)||0),0),0);
  $('#printSubtotal').textContent=money.format(Number(quote.subtotal)||computedSubtotal);
  $('#printDiscountPercent').textContent=String(Number(quote.discount_percent)||0);
  $('#printDiscount').textContent=money.format(Number(quote.discount_amount)||0);
  const legacyIvaPercent=Number(quote.iva_percent)||0;const taxType=quote.tax_type||(legacyIvaPercent?'iva_legacy':'');const taxNames={iva_5:'IVA 5%',iva_19:'IVA 19%',consumo_8:'Impuesto al consumo 8%'};
  $('#printTaxRow').hidden=!taxType;$('#printTaxAmount').hidden=!taxType;$('#printTaxLabel').textContent=taxNames[taxType]||(taxType==='iva_legacy'?`IVA ${legacyIvaPercent}%`:'');$('#printTaxAmount').textContent=money.format(Number(quote.tax_amount??quote.iva_amount)||0);
  $('#printTotal').textContent = money.format(Number(quote.total) || 0);
  $('#printPaymentMethod').textContent = quote.payment_method || 'Por acordar';
  $('#printDeposit').textContent = `${depositPercent(quote.deposit)}%`;
  const paymentSection=$('#printPaymentStatus');
  paymentSection.hidden=!isSale;
  const paymentRows=$('#printPaymentRows');
  paymentRows.replaceChildren();
  if(isSale){
    const totals=paymentTotals(quote);
    $('#printSaleTotal').textContent=money.format(Number(quote.total)||0);
    $('#printSaleCharges').textContent=money.format(totals.charges);
    $('#printSaleRefunds').textContent=money.format(totals.refunded);
    $('#printSalePaid').textContent=money.format(totals.netReceived);
    $('#printSaleBalance').textContent=money.format(Math.max(0,totals.balance));
    const movements=[...totals.rows].sort((a,b)=>a.movement_date.localeCompare(b.movement_date)||(a.created_at||'').localeCompare(b.created_at||''));
    $('#printNoPayments').hidden=movements.length>0;
    $('#printPaymentTable').hidden=!movements.length;
    for(const movement of movements){
      const row=document.createElement('tr');
      const date=document.createElement('td');date.textContent=formatDate(movement.movement_date);
      const type=document.createElement('td');type.textContent=movementNames[movement.movement_type]||movement.movement_type;
      const detail=document.createElement('td');detail.textContent=[movement.note,movement.created_by].filter(Boolean).join(' · ')||'—';
      const amount=document.createElement('td');amount.textContent=money.format(Number(movement.amount)||0);
      row.append(date,type,detail,amount);paymentRows.append(row);
    }
  }
  $('#printSignatureName').textContent = quote.recipient_name || 'Nombre, firma y fecha';
  $('#printComments').textContent = quote.comments || '';
  $('#printCommentsSection').hidden = !quote.comments;
  $('.print-bottom-grid').classList.toggle('no-comments',!quote.comments);
  const tbody = $('#printItems');
  tbody.replaceChildren();
  const showItemValues=!packageInfo;
  $('#printItemHead').innerHTML=showItemValues
    ? '<tr><th>Producto</th><th>Cantidad</th><th>Valor unitario</th><th>Valor total</th><th>Descripción</th></tr>'
    : '<tr><th>Servicio</th><th>Cantidad</th><th>Descripción</th></tr>';
  const printableItems = [];
  for (const [index, item] of (quote.items || []).entries()) {
    printableItems.push({ item, number: String(index + 1), parent: null });
    for (const [childIndex, child] of (item.subitems || []).entries()) printableItems.push({ item: child, number: `${index + 1}.${childIndex + 1}`, parent: item });
  }
  for (const { item, number: itemNumber, parent } of printableItems) {
    const tr = document.createElement('tr');
    if (parent) tr.className = 'print-subitem-row';
    const service = document.createElement('td'); service.textContent = item.name || '';
    const quantity = document.createElement('td');
    const quantityUnit=item.chargeMode==='per_person'?'personas':item.chargeMode==='per_product'?'productos':'unid.';
    quantity.textContent = `${item.quantity} ${quantityUnit}`;
    if(showItemValues){
      const rawPrice=item.unitPrice??item.unit_price;
      const unitPrice=document.createElement('td');unitPrice.textContent=rawPrice===undefined||rawPrice===null?'—':money.format(Number(rawPrice)||0);
      const lineTotal=document.createElement('td');lineTotal.textContent=rawPrice===undefined||rawPrice===null?'—':money.format((Number(item.quantity)||0)*(Number(rawPrice)||0));
      tr.append(service,quantity,unitPrice,lineTotal);
    }else tr.append(service,quantity);
    const description = document.createElement('td');
    description.className = 'line-description';
    description.textContent = item.comment || (item.category==='Paquete de eventos'?'—':item.category) || '—';
    if (parent) description.textContent = `Complemento de ${parent.name}. ${description.textContent}`;
    tr.append(description); tbody.append(tr);
  }
}

function printQuote(quote) {
  lastSavedQuote = quote;
  activeSaleDocument=null;
  $('#attachmentManager').hidden=true;$('#annulSaleButton').hidden=true;$('#previewToolbarTitle').textContent='Vista previa · Cotización formal';
  $('#printAttachments').hidden=true;
  renderPrintDocument(quote);
  renderPackageAttachmentPrint(quote);
  $('#quotePreviewDialog').showModal();
}

$('#viewQuoteButton').addEventListener('click', () => { if (lastSavedQuote) printQuote(lastSavedQuote); });
$('#generateSaleButton').addEventListener('click',()=>{
  if(!editingQuoteId||!lastSavedQuote)return;
  if(quoteIsDirty){feedback($('#quoteFeedback'),'Guarda primero los cambios para que el documento de venta se genere con la información actual.',true);$('#quoteBuilder').scrollIntoView({behavior:'smooth',block:'start'});return;}
  const quote=quoteRows.find(row=>row.id===editingQuoteId)||lastSavedQuote;
  startSaleFromQuote(quote);
});
$('#closeQuotePreview').addEventListener('click', () => $('#quotePreviewDialog').close());
$('#quotePreviewDialog').addEventListener('click', (event) => { if (event.target === $('#quotePreviewDialog')) $('#quotePreviewDialog').close(); });
$('#downloadPdfButton').addEventListener('click', () => { if (lastSavedQuote) window.print(); });
$('#shareDocumentButton').addEventListener('click',()=>sendDocumentToWhatsApp(lastSavedQuote));
$('#cancelSaleDraftButton').addEventListener('click', resetQuoteBuilder);
$('#quoteSearch').addEventListener('input',renderQuotes);$('#saleSearch').addEventListener('input',renderSales);
document.querySelectorAll('[data-period-for],#eventsDate,#occupancyDate').forEach(el=>el.addEventListener('change',renderDashboards));
document.querySelectorAll('[data-admin-tab]').forEach(button=>button.addEventListener('click',()=>{document.querySelectorAll('[data-admin-tab]').forEach(x=>x.classList.toggle('is-active',x===button));$('#managementDashboard').hidden=button.dataset.adminTab!=='management';$('#packagesDashboard').hidden=button.dataset.adminTab!=='packages';$('#eventsDashboard').hidden=button.dataset.adminTab!=='events';$('#occupancyDashboard').hidden=button.dataset.adminTab!=='occupancy';$('#paymentsDashboard').hidden=button.dataset.adminTab!=='payments';if(button.dataset.adminTab==='events'||button.dataset.adminTab==='occupancy')renderDashboards();if(button.dataset.adminTab==='payments')renderPayments();if(button.dataset.adminTab==='packages')renderPackages()}));
$('#refreshPaymentsButton').addEventListener('click',loadData);
$('#paymentsSearch').addEventListener('input',renderPayments);
$('#paymentSaleSelect').addEventListener('change',updatePaymentForm);
$('#paymentType').addEventListener('change',updatePaymentForm);
$('#closePaymentForm').addEventListener('click',()=>{$('#paymentFormContainer').hidden=true});
setMoneyInput($('#paymentAmount'));
$('#paymentForm').addEventListener('submit',async(event)=>{
  event.preventDefault();const form=event.currentTarget;const button=$('#savePaymentButton');button.disabled=true;feedback($('#paymentFeedback'),'Guardando movimiento…');
  const amount=parseMoneyInput(form.elements.amount.value);const hasMax=form.elements.amount.hasAttribute('max');const max=Number(form.elements.amount.max);if(!amount||(hasMax&&!Number.isNaN(max)&&amount>max)){button.disabled=false;feedback($('#paymentFeedback'),!amount?'Ingresa un valor válido.':'El valor supera el saldo disponible.',true);return}const data={action:'create-payment-movement',saleId:form.elements.saleId.value,movementType:form.elements.movementType.value,amount,movementDate:form.elements.movementDate.value,note:form.elements.note.value};
  try{await api('/api/admin',{method:'POST',body:JSON.stringify(data)});$('#paymentFormContainer').hidden=true;form.reset();await loadData();feedback($('#pageFeedback'),'Movimiento de pago registrado.');}
  catch(error){feedback($('#paymentFeedback'),error.message,true)}
  finally{button.disabled=false}
});
$('#attachmentInput').addEventListener('change',async(event)=>{if(activeSaleDocument&&event.target.files?.length)await uploadAttachmentFiles([...event.target.files]);event.target.value=''});
$('#packageLines').addEventListener('change',async(event)=>{const input=event.target.closest('[data-package-field="photos"]');if(input?.files?.length)await handlePackagePhotoSelection(input,input.closest('.package-line'))});
$('#annulSaleButton').addEventListener('click',async()=>{if(!activeSaleDocument||activeSaleDocument.status==='annulled')return;const reason=window.prompt('Indica el motivo de anulación del documento:');if(!reason||reason.trim().length<3)return;try{await api('/api/admin',{method:'POST',body:JSON.stringify({action:'annul-sale',saleId:activeSaleDocument.id,reason:reason.trim()})});await loadData();const updated=salesRows.find(s=>s.id===activeSaleDocument.id);if(updated)await openSalesDocument(updated)}catch(e){feedback($('#pageFeedback'),e.message,true)}});
$('#editSaleDocumentButton').addEventListener('click',()=>startSalesDocumentEdit(activeSaleDocument));
$('#sendWhatsAppButton').addEventListener('click', () => sendDocumentToWhatsApp(lastSavedQuote));

async function sendDocumentToWhatsApp(documentData) {
  if (!documentData) return;
  if (!documentData.sale_number && quoteIsDirty) {
    feedback($('#quoteFeedback'),'Guarda primero los cambios para compartir el PDF actualizado.',true);
    return;
  }
  if (!activeSaleDocument && !$('#quotePreviewDialog').open) {
    if (documentData.sale_number) await openSalesDocument(documentData);
    else printQuote(documentData);
  }
  if (!documentData.phone) { feedback($('#pageFeedback'),'Agrega el teléfono del cliente antes de abrir WhatsApp.',true); return; }
  const isSale=Boolean(documentData.sale_number);
  const number=isSale?documentData.sale_number:documentData.quote_number;
  const kind=isSale?'documento de venta':'cotización';
  const fileName=`${(number||'Laura-Galindo').replace(/[^a-z0-9_-]/gi,'_')}.pdf`;
  const phone=whatsAppPhone(documentData.phone);
  const message=`Hola ${documentData.recipient_name}, te compartimos el PDF de tu ${kind} ${number}.`;
  const directUrl=`https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
  let nativeShare=false;
  try { nativeShare=Boolean(navigator.share&&navigator.canShare&&navigator.canShare({files:[new File([''],fileName,{type:'application/pdf'})]})); } catch {}
  const fallbackWindow=nativeShare?null:window.open('about:blank','_blank');
  const controls=[$('#sendWhatsAppButton'),$('#shareDocumentButton')];controls.forEach(button=>button.disabled=true);
  feedback($('#pageFeedback'),'Preparando el PDF…');
  try {
    const pdf=await buildDocumentPdf(fileName);
    const file=new File([pdf],fileName,{type:'application/pdf'});
    if(nativeShare&&navigator.canShare({files:[file]})) {
      if(fallbackWindow&&!fallbackWindow.closed)fallbackWindow.close();
      await navigator.share({files:[file],title:`${kind} ${number}`,text:`${message} Destinatario: ${documentData.phone}`});
      feedback($('#pageFeedback'),'Selecciona WhatsApp en el menú para compartir el PDF.');
      return;
    }
    downloadBlob(pdf,fileName);
    if(fallbackWindow&&!fallbackWindow.closed)fallbackWindow.location.href=directUrl;
    else window.location.assign(directUrl);
    feedback($('#pageFeedback'),'PDF descargado y chat de WhatsApp abierto. Adjunta el archivo descargado al mensaje.');
  } catch(error) {
    if(fallbackWindow&&!fallbackWindow.closed)fallbackWindow.close();
    if(error?.name==='AbortError')return;
    feedback($('#pageFeedback'),`No se pudo preparar el PDF. Puedes usar “Imprimir / Guardar PDF” y adjuntarlo en WhatsApp. ${error.message||''}`,true);
  } finally { controls.forEach(button=>button.disabled=false); }
}

async function buildDocumentPdf(fileName) {
  if(typeof window.html2pdf!=='function')throw new Error('No cargó el generador de PDF.');
  const documentElement=$('#printDocument');
  const images=[...documentElement.querySelectorAll('img')];
  await Promise.all(images.map(img=>img.complete?Promise.resolve():new Promise(resolve=>{img.addEventListener('load',resolve,{once:true});img.addEventListener('error',resolve,{once:true});setTimeout(resolve,8000)})));
  const setExportLayout=(article)=>{
    article.style.setProperty('display','block','important');
    article.style.setProperty('visibility','visible','important');
    article.style.setProperty('position','static','important');
    article.style.setProperty('width','200mm','important');
    article.style.setProperty('max-width','200mm','important');
    article.style.setProperty('padding','8mm','important');
    article.style.setProperty('min-height','0','important');
    article.style.setProperty('height','auto','important');
    article.style.setProperty('margin','0 auto','important');
    article.style.setProperty('box-shadow','none','important');
    article.style.setProperty('background','#fff','important');
    article.querySelector('.print-signatures')?.style.setProperty('margin-top','18px','important');
    article.querySelector('.print-footer')?.style.setProperty('margin-top','10px','important');
  };
  const exportStage=document.createElement('div');
  exportStage.setAttribute('aria-hidden','true');
  exportStage.style.cssText='position:fixed;left:0;top:0;width:200mm;z-index:-1;pointer-events:none;background:#fff;overflow:visible';
  const exportDocument=documentElement.cloneNode(true);
  setExportLayout(exportDocument);
  exportStage.append(exportDocument);
  document.body.append(exportStage);
  const options={margin:[5,5,7,5],filename:fileName,image:{type:'jpeg',quality:0.96},html2canvas:{scale:2,useCORS:true,backgroundColor:'#ffffff',imageTimeout:12000,onclone:(clonedDocument)=>{const article=clonedDocument.querySelector('#printDocument');if(article)setExportLayout(article)}},jsPDF:{unit:'mm',format:'a4',orientation:'portrait'},pagebreak:{mode:['css'],avoid:['.print-info-box','.print-totals','.print-commercial','.print-payment-summary','.print-payment-table tr','.print-availability-note','.print-signatures','.print-footer','.print-attachments figure']}};
  try {
    const blob=await window.html2pdf().set(options).from(exportDocument).outputPdf('blob');
    if(!blob||blob.size<1500)throw new Error('El PDF generado no contiene el documento. Vuelve a abrir la vista previa e inténtalo otra vez.');
    return blob;
  } finally {
    exportStage.remove();
  }
}

function downloadBlob(blob,fileName){const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=fileName;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
function whatsAppPhone(value){const digits=String(value||'').replace(/\D/g,'');return digits.length===10?`57${digits}`:digits}

addQuoteLine();
const today = new Date().toISOString().slice(0,10); $('#eventsDate').value=today; $('#occupancyDate').value=today;
checkSession();
