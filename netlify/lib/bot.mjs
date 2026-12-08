import {parse,cents,money,norm,dateEC,uid,getAccount,accountText,validate} from './model.mjs';
import {audit,validateV4,cash,reminders} from './v4.mjs';
const HELP='Comandos:\n4 litros tienda o tienda 4 litros\n4L tienda ayer\nCuenta tienda o tienda cuenta\nInforme tienda\nPagó 25 tienda\nAnticipo 10 tienda\nEntregas de hoy\nDeudas\nDeshacer último\nRecordatorios\nCaja hoy\nGasto 5 efectivo gasolina\nPago 25 tienda transferencia\nLugares\nCancelar';
const num=s=>Number(s.replace(',','.'));
const clientKey = value => norm(value).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const withoutTitle = value => value.replace(/^(?:sr|sra|senor|senora|don|dona)\s+/, '');

function oneTypo(a, b) {
 if (a === b) return true;
 if (Math.abs(a.length - b.length) > 1) return false;
 if (a.length > b.length) return oneTypo(b, a);
 let index = 0;
 while (index < a.length && a[index] === b[index]) index++;
 if (a.length !== b.length) return a.slice(index) === b.slice(index + 1);
 return a.slice(index + 1) === b.slice(index + 1) ||
  (a[index] === b[index + 1] && a[index + 1] === b[index] && a.slice(index + 2) === b.slice(index + 2));
}

function findPlaces(places, term, aliases) {
 const query = clientKey(term || '');
 const names = place => [place, ...(Array.isArray(aliases[place]) ? aliases[place] : [])]
  .filter(value => typeof value === 'string').map(clientKey);
 const exact = places.filter(place => names(place).includes(query));
 if (exact.length || !query) return {exact, suggestions:[]};
 const short = withoutTitle(query);
 const suggestions = places.filter(place => names(place).some(name => {
  const candidate = withoutTitle(name);
  if (short === candidate) return true;
  if (short.length >= 3 && (' ' + candidate + ' ').includes(' ' + short)) return true;
  return short.length >= 4 && candidate.length >= 4 && short.length <= 80 && oneTypo(short, candidate);
 }));
 return {exact, suggestions};
}

const payments = ['pago','pagar','pague','abono','abone','anticipo'];
const queries = ['cuenta','informe','precio'];
const paymentMethods = ['efectivo','transferencia','otro'];
const deliveryUnits = ['litro','litros'];
const amountPattern = /^\$?(\d+(?:[.,]\d{1,3})?)$/;
const attachedUnit = /^(\d+(?:[.,]\d{1,3})?)([a-z]+)$/;
const currency = new Set(['$','usd','dolar','dolares']);
const dateWords = ['hoy','ayer'];

function keyword(word, choices) {
 if (choices.includes(word)) return word;
 if (word.length < 4) return '';
 const matches = choices.filter(choice => oneTypo(word, choice));
 return matches.length === 1 ? matches[0] : '';
}

const exactUnit = word => word === 'l' || deliveryUnits.includes(word);
function deliveryUnit(word) {
 return exactUnit(word) || (word.length >= 4 && deliveryUnits.some(unit => oneTypo(word,unit)));
}

function readQuantities(words) {
 return words.flatMap((word,index) => {
  const attached = word.match(attachedUnit);
  if (attached && deliveryUnit(attached[2])) return [{index, size:1, value:attached[1], liters:true, corrected:!exactUnit(attached[2])}];
  const amount = word.match(amountPattern);
  if (!amount) return [];
  const unit = words[index + 1] || '';
  const liters = deliveryUnit(unit);
  return [{index, size:liters ? 2 : 1, value:amount[1], liters, corrected:liters && !exactUnit(unit)}];
 });
}

function clientTerm(words) {
 return words.join(' ').trim().replace(/^(?:a|al|para|de|del)\s+/,'').replace(/\s+(?:por favor|gracias)$/,'');
}

function parseFlexible(q, today, yesterday) {
 if (q.length > 240) return null;
 const words = q.replace(/[!?¿¡:;]+/g,' ').replace(/[.,]+(?=\s|$)/g,'')
  .replace(/\b(pago|pagar|pague|abono|abone|anticipo)(?=\$?\d)/g,'$1 ')
  .replace(/(\d)(usd|dolares?|dolar)\b/g,'$1 $2').trim().split(/\s+/);
 const numeric = readQuantities(words);
 const withLiters = numeric.filter(amount => amount.liters);
 const payment = words.map(word => keyword(word,payments)).map((value,index) => ({value,index})).filter(item => item.value);
 const asQuery = [...new Set([0,words.length-1])].map(index => ({index, value:keyword(words[index] || '',queries)}))
  .find(item => item.value);
 if ((withLiters.length || payment.length) && words.some(word => /^(?:no|nunca|sin|[+\x2d\u2212])$/.test(word) || /^[+\x2d\u2212]\$?\d/.test(word))) {
  return {error:'Escribe la operación con un importe o cantidad positiva y sin negaciones.'};
 }
 if (withLiters.length) {
  if (withLiters.length !== 1 || payment.length || asQuery) return {error:'Escribe una sola entrega. Ejemplo: Vivero 2 litros ayer.'};
  const amount = withLiters[0];
  const left = words.slice(0,amount.index).concat(words.slice(amount.index+amount.size));
  const dates = left.filter(word => dateWords.includes(word));
  if (dates.length > 1) return {error:'Indica una sola fecha: hoy o ayer.'};
  const rest = left.filter(word => !dateWords.includes(word));
  if (['entrega','entregue','registrar','registra'].includes(rest[0])) rest.shift();
  return {action:'delivery', amount:num(amount.value), date:dates[0] === 'ayer' ? yesterday : today, correctedUnit:amount.corrected, term:clientTerm(rest)};
 }
 if (payment.length) {
  if (!numeric.length) return null;
  if (payment.length !== 1 || numeric.length !== 1) return {error:'Indica un solo pago con su importe y cliente.'};
  if (asQuery) return {error:'Escribe el pago por separado, con un importe positivo.'};
  const amount = numeric[0];
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(amount.value)) return {error:'Usa un importe con hasta dos decimales.'};
  const rest = words.filter((word,index) => index !== amount.index && index !== payment[0].index && !currency.has(word));
  if (rest.some(word => /^(?:\$|\d)[\d.,]*[.,][\d.,]+$/.test(word))) return {error:'Envía un solo importe con hasta dos decimales.'};
  const methods = rest.filter(word => paymentMethods.includes(word));
  if (methods.length > 1) return {error:'Indica un solo método de pago.'};
  return {action:payment[0].value === 'anticipo' ? 'advance' : 'pay', amount:num(amount.value), method:methods[0],
   term:clientTerm(rest.filter(word => !paymentMethods.includes(word)))};
 }
 if (asQuery) {
  const action = {cuenta:'account',informe:'report',precio:'price'}[asQuery.value];
  return {action, term:clientTerm(words.filter((_,index) => index !== asQuery.index))};
 }
 return null;
}
const menu=(places)=>places.slice(0,40).map((l,i)=>`${i+1}. ${l}`).join('\n');
const SESSION_MS=10*60*1000;
export function handle(s,msg,user,aliases={},now=Date.now()){
 const {data}=s;const from=msg.from;const text=msg.text?.body?.trim()||'';const q=norm(text);const today=dateEC(now);const places=parse(data.cdm_lugares,[]);let p=s.sessions[from];if(p&&p.expires<now){delete s.sessions[from];p=null;}
 const set=(next)=>{s.sessions[from]={...next,expires:now+SESSION_MS};};const clear=()=>{delete s.sessions[from];};const can=perm=>user.permissions.includes(perm)||user.permissions.includes('*');const finish=(r,changed=false)=>({reply:r,changed});
 const deny=()=>finish('No tienes permiso para esa operación.');
 function deliver(l,amount,date,force=false){if(!can('entregas'))return deny();const a=getAccount(data,l);const same=a.ds.filter(d=>d.fecha===date);if(same.length&&!force){set({kind:'duplicate',l,amount,date,seen:same.map(d=>d.id).sort()});return finish(`Ya hay entregas en ${l} el ${date}:\n${same.map(d=>`${d.litros} L${d.registradoPor?' · '+d.registradoPor:''}`).join('\n')}\n¿Es otra entrega? Responde NUEVA o CANCELAR. Si es corrección, hazla en la web.`);}const price=num(String(parse(data.cdm_precios,{})[l]??'0.60'));const total=cents(amount*price);if(!Number.isSafeInteger(total)||total<0||!Number.isFinite(price)||price<0)return finish('Precio inválido. Revísalo en la página.');if(!places.includes(l))return finish('Ese cliente ya no existe.');a.ds.push({id:'wa-'+uid(msg.id),fecha:date,litros:String(amount),precio:price.toFixed(2),dinero:(total/100).toFixed(2),registradoPor:user.name,registradoPorId:uid(from),origen:'WhatsApp',registradoEn:new Date(now).toISOString()});data['cdm_datos_'+l]=JSON.stringify(a.ds);clear();return finish(`✓ Entrega registrada: ${amount} L — ${l}\nImporte: ${money(total)}\n${accountText(data,l)}`,true);}
 function pay(l,amount,advance=false,confirmed=false,expected=null,method='sin_especificar'){if(!can('pagos'))return deny();if(!places.includes(l))return finish('Cliente no disponible.');const a=getAccount(data,l);const received=cents(amount);const liquid=advance?0:Math.min(a.gross,a.credit+received);const fingerprint=JSON.stringify([a.ds,a.ps]);if(!confirmed||fingerprint!==expected){set({kind:'pay',l,amount,advance,fingerprint,method});return finish(`${confirmed?'La cuenta cambió. Revisa el nuevo importe.\n':''}${advance?'Anticipo':'Cobro'} — ${l}\nRecibido: ${money(received)} · ${method}\nAplicado: ${money(liquid)}\nPendiente: ${money(a.gross-liquid)}\nCrédito: ${money(a.credit+received-liquid)}\nResponde SI o CANCELAR.`);}let left=liquid;const applications=[],detail=[];for(const d of a.pending.filter(d=>d.fecha).sort((x,y)=>x.fecha.localeCompare(y.fecha)||x.id.localeCompare(y.id))){const m=Math.min(left,d.pending);if(m>0){applications.push({id:d.id,monto:m});detail.push({fecha:d.fecha,litros:d.litros,monto:m});left-=m;}}if(left!==0)return finish('Hay entregas sin fecha. Corrígelas en la web antes de cobrar.');const record={id:'wa-'+uid(msg.id),fecha:today,ids:applications.map(x=>x.id),aplicaciones:applications,detalle:detail,liquidado:liquid,recibido:received,metodo:method,tipo:advance?'anticipo':liquid<a.gross?'abono':'pago',saldoPosterior:a.credit+received-liquid,deudaSeleccion:a.gross-liquid,registradoPor:user.name,registradoPorId:uid(from),origen:'WhatsApp',registradoEn:new Date(now).toISOString()};a.ps.push(record);a.cuts[l]=a.ps;data.cdm_cortes=JSON.stringify(a.cuts);data['cdm_datos_'+l]=JSON.stringify(a.ds);clear();return finish(`✓ Pago registrado. Ref. ${record.id}\nRecibido: ${money(received)}\n${accountText(data,l)}`,true);}
 function execute(c,l){if(!places.includes(l))return finish('Cliente no disponible. Escribe LUGARES.');if(c.action==='delivery')return deliver(l,c.amount,c.date);if(c.action==='pay'||c.action==='advance')return pay(l,c.amount,c.action==='advance',false,null,c.method);if(!can('consultas'))return deny();clear();if(c.action==='price')return finish(l+': $'+(parse(data.cdm_precios,{})[l]??'0.60')+'/L');return finish(accountText(data,l,c.action==='report'));}
 function target(c, term) {
  const {exact,suggestions} = findPlaces(places,term,aliases);
  if (exact.length === 1 && !c.correctedUnit) return execute(c,exact[0]);
  if (c.action === 'delivery' && /\d/.test(term) && !exact.length) {
   return finish('Encontré varios números. Envía una entrega por mensaje e indica el cliente.');
  }
  const options = exact.length ? exact : suggestions.length ? suggestions : places;
  if (!options.length) return finish('No hay clientes. Créalos desde la web.');
  const suggested = options.length === 1 && (Boolean(c.correctedUnit) || (suggestions.length === 1 && !exact.length));
  set({kind:'place',command:c,options:options.slice(0,40),suggested});
  if (suggested) {
   if (c.correctedUnit) return finish('¿Registrar ' + c.amount + ' L para ' + options[0] + ' el ' + c.date + '? Responde SI o CANCELAR.');
   const detail = c.action === 'delivery' ? ' para registrar ' + c.amount + ' L el ' + c.date : '';
   return finish('¿Te refieres a ' + options[0] + detail + '? Responde SI o CANCELAR.');
  }
  return finish((term ? '¿Cuál de estos lugares quisiste decir?' : '¿A qué lugar corresponde?') +
   '\n' + menu(options) + '\nResponde con el número o nombre. CANCELAR para salir.');
 }
 if(q==='cancelar'){clear();return finish('Operación cancelada.');}if(!text)return finish('Por ahora solo entiendo mensajes de texto. Escribe AYUDA.');
 if(p?.kind==='duplicate'&&q==='nueva'){const current=getAccount(data,p.l).ds.filter(d=>d.fecha===p.date).map(d=>d.id).sort();return deliver(p.l,p.amount,p.date,JSON.stringify(current)===JSON.stringify(p.seen));}
 if(p?.kind==='pay'&&q==='si')return pay(p.l,p.amount,p.advance,true,p.fingerprint,p.method);
 if(p?.kind==='undo'&&q==='si'){if(!can('entregas'))return deny();const a=getAccount(data,p.l);const d=a.ds.find(d=>d.id===p.id&&d.registradoPorId===uid(from));if(!d||a.ps.some(x=>!x.anulado&&x.ids.includes(p.id))||JSON.stringify(d)!==p.fingerprint){clear();return finish('La entrega cambió o tiene un pago; revísala en la web.');}data['cdm_datos_'+p.l]=JSON.stringify(a.ds.filter(d=>d.id!==p.id));const trash=parse(data.cdm_v4_papelera,[]);trash.push({id:'wa-'+uid(msg.id),l:p.l,entrega:d,fecha:new Date(now).toISOString(),actor:user.name});data.cdm_v4_papelera=JSON.stringify(trash);clear();return finish('✓ Última entrega revertida. Se conserva el evento en el registro técnico.',true);}
 if(p?.kind==='expense'&&q==='si'){if(!can('gastos'))return deny();const expenses=parse(data.cdm_v4_gastos,[]);expenses.push({id:'wa-'+uid(msg.id),fecha:p.date,detalle:p.detail,categoria:'Otros',monto:p.amount,metodo:p.method,actor:user.name,creado:new Date(now).toISOString()});data.cdm_v4_gastos=JSON.stringify(expenses);clear();return finish('✓ Gasto registrado: '+money(p.amount),true);}
 if(q==='recordatorios'){if(!can('consultas'))return deny();return finish(reminders(data,now).slice(0,60).map(a=>`${a.l}: ${money(a.net)} · ${a.age} días`).join('\n')||'Sin alertas de cobro.');}
 if(q==='caja hoy'){if(!can('caja'))return deny();return finish('Caja de hoy (sin fondo inicial):\n'+cash(data,today).map(x=>`${x.m}: entradas ${money(x.in)} · salidas ${money(x.out)} · neto ${money(x.in-x.out)}`).join('\n'));}
 const expense=q.match(/^gasto\s*\$?\s*(\d+(?:[.,]\d{1,2})?)\s+(efectivo|transferencia|otro)\s+(.+)$/);if(expense){if(!can('gastos'))return deny();const amount=cents(num(expense[1]));if(!Number.isSafeInteger(amount)||amount<=0||amount>10000000)return finish('Importe inválido.');set({kind:'expense',date:today,amount,method:expense[2],detail:expense[3].slice(0,160)});return finish(`¿Registrar gasto ${expense[3]} por ${money(amount)} (${expense[2]})? SI o CANCELAR.`);}
 if(q==='ayuda')return finish(HELP);if(q==='lugares')return can('consultas')?finish(menu(places)||'Sin clientes'):deny();
 if(q==='deudas')return can('consultas')?finish(places.slice(0,60).map(l=>{const a=getAccount(data,l);return `${l}: ${money(Math.max(0,a.gross-a.credit))}`;}).join('\n')||'Sin clientes'):deny();
 if(q==='entregas de hoy')return can('consultas')?finish(places.flatMap(l=>getAccount(data,l).ds.filter(d=>d.fecha===today).map(d=>`${l}: ${d.litros} L${d.registradoPor?' · '+d.registradoPor:''}`)).slice(0,60).join('\n')||'No hay entregas hoy.'):deny();
 if(q==='deshacer ultimo'){if(!can('entregas'))return deny();const rows=places.flatMap(l=>getAccount(data,l).ds.filter(d=>d.origen==='WhatsApp'&&d.registradoPorId===uid(from)).map(d=>({l,d}))).sort((a,b)=>b.d.registradoEn.localeCompare(a.d.registradoEn));if(!rows.length)return finish('No hay entregas propias para deshacer.');const {l,d}=rows[0];set({kind:'undo',l,id:d.id,fingerprint:JSON.stringify(d)});return finish(`¿Revertir ${d.litros} L de ${l}, ${d.fecha}? SI o CANCELAR.`);}
 if (p?.kind === 'place') {
  const exact = findPlaces(places,q,aliases).exact;
  const selected = /^\d+$/.test(q) ? p.options[Number(q)-1] :
   q === 'si' && p.suggested ? p.options[0] : exact.length === 1 ? exact[0] : undefined;
  if (selected) {
   clear();
   return execute(p.command,selected);
  }
 }
 const command = parseFlexible(q,today,dateEC(now-86400000));
 if (command?.error) return finish(command.error);
 if (command) {
  const {term,...action} = command;
  const delivery = action.action === 'delivery';
  const permit = delivery ? 'entregas' : ['pay','advance'].includes(action.action) ? 'pagos' : 'consultas';
  if (!can(permit)) return deny();
  if (action.amount !== undefined && (action.amount <= 0 || action.amount > 100000)) {
   return finish(delivery ? 'Cantidad inválida.' : 'Importe inválido.');
  }
  return target(action,term);
 }
 if (p?.kind === 'place') return finish('No encontré ese lugar. Elige de la lista o escribe CANCELAR.');
 if(p)return finish('Hay una operación pendiente. Responde a la confirmación o CANCELAR.');return finish(HELP);
}
export function applyMessage(s,msg,user,aliases,now){const key=uid(msg.id);if(s.events[key])return {reply:s.events[key].reply,key,already:s.events[key].sent===true,noWrite:true};const previous=Object.fromEntries(Object.entries(s.data).filter(([k])=>!k.startsWith('cdm_backup_auto_')));const out=handle(s,msg,user,aliases,now);if(out.changed){validate(s.data);validateV4(s.data);s.rev++;audit(s.data,previous,user.name,'WhatsApp',now,s.rev);const key='cdm_backup_auto_wa_'+new Date(now).toISOString().replace(/[:.]/g,'-')+'_'+s.rev;s.data[key]=JSON.stringify(previous);const backups=Object.keys(s.data).filter(k=>k.startsWith('cdm_backup_auto_wa_')).sort();for(const k of backups.slice(0,-4))delete s.data[k];}s.events[key]={reply:out.reply,from:msg.from,at:now,sent:false,changed:out.changed,actor:user.name};return {key,reply:out.reply,already:false};}
