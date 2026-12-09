import test from 'node:test';import assert from 'node:assert/strict';import {applyMessage} from '../netlify/lib/bot.mjs';import {getAccount,migrate,validate,dateEC} from '../netlify/lib/model.mjs';import {signatureOK} from '../netlify/lib/security.mjs';import {createHmac} from 'node:crypto';
const now=Date.parse('2026-12-06T15:00:00Z');const user={name:'Ana',permissions:['*']},other={name:'Luis',permissions:['*']};const make=()=>({rev:0,data:{cdm_lugares:'["Tienda","Panadería"]',cdm_precios:'{"Tienda":"0.60","Panadería":"0.70"}'},sessions:{},events:{}});let sequence=0;function run(s,text,who=user,from='593111111111',id='msg'+(++sequence)){return applyMessage(s,{id,from,text:{body:text}},who,{'Panadería':['pan']},now);}
test('fecha local Ecuador',()=>assert.equal(dateEC(Date.parse('2026-12-06T02:00:00Z')),'2026-12-05'));
test('entrega, alias y cuenta',()=>{const s=make();assert.match(run(s,'4L tienda').reply,/registrada/);assert.equal(getAccount(s.data,'Tienda').gross,240);run(s,'5 litros pan');assert.equal(getAccount(s.data,'Panadería').gross,350);assert.match(run(s,'cuenta tienda').reply,/\$2.40/);});
test('sesiones de dos familiares independientes',()=>{const s=make();run(s,'4 litros');run(s,'8 litros',other,'593222222222');run(s,'tienda');run(s,'pan',other,'593222222222');assert.equal(getAccount(s.data,'Tienda').gross,240);assert.equal(getAccount(s.data,'Panadería').gross,560);});
test('duplicado y cancelación',()=>{const s=make();run(s,'4L tienda');assert.match(run(s,'4L tienda',other,'593222222222').reply,/Ya hay entregas/);run(s,'cancelar',other,'593222222222');assert.equal(getAccount(s.data,'Tienda').ds.length,1);run(s,'4L tienda');run(s,'nueva');assert.equal(getAccount(s.data,'Tienda').ds.length,2);});
test('confirmación duplicada revalida entregas nuevas',()=>{const s=make();run(s,'4L tienda');run(s,'4L tienda');run(s,'5L tienda',other,'593222222222');run(s,'nueva',other,'593222222222');assert.match(run(s,'nueva').reply,/Ya hay entregas/);assert.equal(getAccount(s.data,'Tienda').ds.length,2);});
test('idempotencia de evento',()=>{const s=make();run(s,'4L tienda',user,'593111111111','unique');run(s,'4L tienda',user,'593111111111','unique');assert.equal(getAccount(s.data,'Tienda').ds.length,1);});
test('pago, crédito y segundo pago',()=>{const s=make();run(s,'10L tienda');run(s,'pagó 7 tienda');assert.equal(getAccount(s.data,'Tienda').gross,600);run(s,'sí');assert.equal(getAccount(s.data,'Tienda').credit,100);run(s,'5L tienda ayer');run(s,'pago 2 tienda');run(s,'si');const a=getAccount(s.data,'Tienda');assert.equal(a.gross,0);assert.equal(a.credit,0);validate(s.data);});
test('abono parcial y anticipo',()=>{const s=make();run(s,'10L tienda');run(s,'abono 2 tienda');run(s,'si');assert.equal(getAccount(s.data,'Tienda').gross,400);run(s,'anticipo 5 pan');run(s,'si');assert.equal(getAccount(s.data,'Panadería').credit,500);});
test('pago requiere nueva confirmación cuando cambia cuenta',()=>{const s=make();run(s,'10L tienda');run(s,'pago 6 tienda');run(s,'5L tienda ayer',other,'593222222222');assert.match(run(s,'si').reply,/cuenta cambió/);assert.equal(getAccount(s.data,'Tienda').gross,900);run(s,'si');assert.equal(getAccount(s.data,'Tienda').gross,300);});
test('permiso denegado',()=>{const s=make();assert.match(run(s,'4L tienda',{name:'Lectura',permissions:['consultas']}).reply,/No tienes permiso/);assert.equal(getAccount(s.data,'Tienda').ds.length,0);});
test('deshacer solo propio y sin pagos',()=>{const s=make();run(s,'4L tienda');assert.match(run(s,'deshacer último',other,'593222222222').reply,/No hay/);run(s,'deshacer último');run(s,'si');assert.equal(getAccount(s.data,'Tienda').ds.length,0);run(s,'4L tienda');run(s,'pago 1 tienda');run(s,'si');run(s,'deshacer último');assert.match(run(s,'si').reply,/tiene un pago/);});
test('migración de rango anterior no paga nuevas entregas retroactivas',()=>{const s=make();s.data.cdm_datos_Tienda='[{"fecha":"2026-12-05","litros":"10","dinero":"6.00","precio":"0.60"}]';s.data.cdm_cortes='{"Tienda":[{"desde":"","hasta":"2026-12-05"}]}';migrate(s.data);assert.equal(getAccount(s.data,'Tienda').gross,0);run(s,'5L tienda ayer');run(s,'nueva');assert.equal(getAccount(s.data,'Tienda').gross,300);validate(s.data);assert.ok(s.data.cdm_backup_auto_migracion);});
test('firma auténtica y rechazo de alteraciones',()=>{const secret='abc',raw=Buffer.from('hola'),sig='sha256='+createHmac('sha256',secret).update(raw).digest('hex');assert.ok(signatureOK(raw,sig,secret));assert.ok(!signatureOK(Buffer.from('otro'),sig,secret));});
import {casUpdate} from '../netlify/lib/cas.mjs';
test('simulación de escrituras concurrentes: una entrega se guarda y otra pide confirmar',async()=>{let state=make(),etag=0;const read=async()=>({data:structuredClone(state),etag:String(etag)});const write=async(s,expected)=>{if(expected!==String(etag))return {modified:false};state=s;etag++;return {modified:true};};const mk=(id,from)=>({id,from,text:{body:'4L tienda'}});const outcomes=await Promise.all([casUpdate(read,write,s=>applyMessage(s,mk('a','593111111111'),user,{},now)),casUpdate(read,write,s=>applyMessage(s,mk('b','593222222222'),other,{},now))]);assert.equal(getAccount(state.data,'Tienda').ds.length,1);assert.equal(outcomes.filter(o=>o.reply.includes('Ya hay entregas')).length,1);});
test('reintentos simultáneos del mismo evento no duplican la entrega',async()=>{let state=make(),etag=0;const read=async()=>({data:structuredClone(state),etag:String(etag)});const write=async(s,expected)=>{if(expected!==String(etag))return {modified:false};state=s;etag++;return {modified:true};};const m={id:'dup',from:'593111111111',text:{body:'4L tienda'}};await Promise.all([casUpdate(read,write,s=>applyMessage(s,m,user,{},now)),casUpdate(read,write,s=>applyMessage(s,m,user,{},now))]);assert.equal(getAccount(state.data,'Tienda').ds.length,1);});
test('frase de pago natural',()=>{const s=make();run(s,'4L tienda');assert.match(run(s,'tienda pagó 25 dólares').reply,/Recibido: \$25.00/);run(s,'si');assert.equal(getAccount(s.data,'Tienda').credit,2260);});
import {cash,reminders,validateV4} from '../netlify/lib/v4.mjs';
test('métodos de pago, caja y gastos confirmados',()=>{const s=make();run(s,'10L tienda');run(s,'pago 6 tienda transferencia');run(s,'si');assert.equal(getAccount(s.data,'Tienda').ps[0].metodo,'transferencia');run(s,'gasto 5 efectivo gasolina');assert.equal(JSON.parse(s.data.cdm_v4_gastos||'[]').length,0);run(s,'si');assert.equal(JSON.parse(s.data.cdm_v4_gastos)[0].monto,500);assert.equal(cash(s.data,'2026-12-06')[0].out,500);assert.equal(cash(s.data,'2026-12-06')[1].in,600);assert.match(run(s,'caja hoy').reply,/transferencia: entradas \$6.00/);validateV4(s.data);});
test('gastos requieren permiso',()=>{const s=make();assert.match(run(s,'gasto 5 efectivo gasolina',{name:'Lectura',permissions:['consultas']}).reply,/No tienes permiso/);});
test('papelera y auditoría conservan la entrega',()=>{const s=make();run(s,'4L tienda');const id=getAccount(s.data,'Tienda').ds[0].id;run(s,'deshacer último');run(s,'si');assert.equal(JSON.parse(s.data.cdm_v4_papelera)[0].entrega.id,id);assert.equal(JSON.parse(s.data.cdm_v4_audit).length,2);assert.ok(Object.keys(s.data).some(k=>k.startsWith('cdm_backup_auto_v4_')));});
test('recordatorios respetan saldo a favor y antigüedad',()=>{const s=make();s.data.cdm_v4_recordatorio='7';s.data.cdm_datos_Tienda=JSON.stringify([{id:'a',fecha:'2026-11-20',litros:'10',dinero:'6.00',precio:'0.60'}]);assert.equal(reminders(s.data,now)[0].net,600);assert.match(run(s,'recordatorios').reply,/Tienda/);run(s,'anticipo 6 tienda');run(s,'si');assert.equal(reminders(s.data,now).length,0);});

test('reconoce litros, lugar y fecha en distinto orden', () => {
  for (const text of ['Panadería 2,5 litros ayer', 'Ayer 2,5L a PANADERIA.', 'entregué ayer 2,5 litros Panadería']) {
    const s = make();
    assert.match(run(s, text).reply, /Entrega registrada/);
    const [row] = getAccount(s.data, 'Panadería').ds;
    assert.equal(row.fecha, '2026-12-05');
    assert.equal(Number(row.litros), 2.5);
    assert.equal(row.dinero, '1.75');
  }
});

test('una letra cambiada o invertida requiere confirmar la entrega', () => {
  for (const text of ['2 litros Teinda', '2 litors Tienda', '2 liros Tiendaa']) {
    const s = make();
    assert.match(run(s, text).reply, /Tienda.*Responde SI/);
    assert.equal(getAccount(s.data, 'Tienda').ds.length, 0);
    assert.match(run(s, 'sí').reply, /Entrega registrada/);
    assert.equal(getAccount(s.data, 'Tienda').gross, 120);
  }
});

test('si hay clientes parecidos, exige elegir y conserva la detección de duplicados', () => {
  const s = make();
  s.data.cdm_lugares = '["Villa","Vilas"]';
  assert.match(run(s, '2 litros Vila').reply, /1\. Villa\n2\. Vilas/);
  assert.doesNotMatch(run(s, 'sí').reply, /registrada/);
  assert.equal(s.rev, 0);
  assert.match(run(s, '2').reply, /Entrega registrada/);
  assert.match(run(s, '2 litros Vila').reply, /1\. Villa\n2\. Vilas/);
  assert.match(run(s, '2').reply, /Ya hay entregas/);
  assert.equal(getAccount(s.data, 'Vilas').ds.length, 1);
});

test('interpreta pagos en distinto orden y pide aprobación antes de guardarlos', () => {
  const s = make();
  run(s, '10 L Tienda');
  assert.match(run(s, 'transferencia 2,35 dólares pagué a tienda').reply, /\$2\.35.*transferencia/);
  assert.equal(getAccount(s.data, 'Tienda').ps.length, 0);
  run(s, 'sí');
  assert.equal(getAccount(s.data, 'Tienda').gross, 365);
  assert.match(run(s, 'abno tienda $1').reply, /\$1\.00/);
  assert.equal(getAccount(s.data, 'Tienda').ps.length, 1);
  run(s, 'cancelar');
  assert.equal(getAccount(s.data, 'Tienda').gross, 365);
});

test('tolera errores de escritura en consultas simples', () => {
  const s = make();
  run(s, '2 L Tienda');
  assert.match(run(s, 'tienda cuetna').reply, /\$1\.20/);
  assert.match(run(s, 'preico panadéria').reply, /\$0\.70\/L/);
});

test('rechaza montos mezclados, negaciones y fechas múltiples', () => {
  const s = make();
  for (const text of [
    '2 litros tienda 3 litros pan',
    '1.000,25 2 litros tienda',
    'pago 2 litros tienda',
    'pago 2,355 tienda',
    'no registrar 2 litros tienda',
    'tienda - 2 litros',
    'ayer tienda 2 litros hoy',
    'pagué 4 dólares 2 tienda',
  ]) {
    run(s, text);
    assert.equal(s.rev, 0, text);
    assert.deepEqual(s.sessions, {}, text);
  }
});

test('cancela el duplicado pendiente y propone la nueva entrega del mismo mensaje', () => {
  const s = make();
  run(s, '2 L Tienda');
  assert.match(run(s, '2 L Tienda').reply, /Ya hay entregas/);
  const next = run(s, 'cancelar, dos litros a pan ayer');
  assert.match(next.reply, /^Operación cancelada/);
  assert.match(next.reply, /Panadería · 2026-12-05 · 2 L/);
  assert.equal(s.rev, 1);
  assert.match(run(s, 'NUEVA').reply, /responde SI/i);
  run(s, 'sí');
  assert.equal(getAccount(s.data, 'Tienda').ds.length, 1);
  assert.equal(getAccount(s.data, 'Panadería').gross, 140);
});

test('corrige la propuesta sin editar la entrega existente', () => {
  const s = make();
  run(s, '2 L Tienda ayer');
  run(s, '2 L Tienda ayer');
  assert.match(run(s, 'eran tres litros, fue hoy').reply, /Tienda · 2026-12-06 · 3 L/);
  assert.match(run(s, 'cambia a Panadería').reply, /Panadería · 2026-12-06 · 3 L · \$2\.10/);
  assert.equal(s.rev, 1);
  run(s, 'sí');
  const [original] = getAccount(s.data, 'Tienda').ds;
  assert.equal(original.fecha, '2026-12-05');
  assert.equal(original.litros, '2');
  assert.equal(getAccount(s.data, 'Panadería').gross, 210);
});

test('acepta las tres fechas del ejemplo en un solo mensaje y confirma como lote', () => {
  const s = make();
  const plan = run(s, 'En Tienda se entrega 1l el 27/11/2026, 2l 29/11/2026 1l 03/12/2026');
  assert.match(plan.reply, /2026-11-27 · 1 L/);
  assert.match(plan.reply, /2026-11-29 · 2 L/);
  assert.match(plan.reply, /2026-12-03 · 1 L/);
  assert.match(plan.reply, /Total \$2\.40/);
  assert.equal(s.rev, 0);
  const applied = run(s, 'si', user, '593111111111', 'confirm-lote');
  assert.match(applied.reply, /Entregas registradas: 3/);
  run(s, 'si', user, '593111111111', 'confirm-lote');
  const rows = getAccount(s.data, 'Tienda').ds;
  assert.equal(new Set(rows.map(row => row.id)).size, 3);
  assert.equal(s.rev, 1);
});

test('acepta distintas cuentas y separa la coma decimal de los separadores', () => {
  const s = make();
  assert.match(run(s, 'dos litros y medio a Tienda y 1,5 litros a Panadería').reply, /Tienda.+2.5 L/);
  run(s, 'si');
  assert.equal(getAccount(s.data,'Tienda').gross,150);
  assert.equal(getAccount(s.data,'Panadería').gross,105);
});

test('un lote con duplicados exige NUEVA y se actualiza si cambian precio o entregas', () => {
  const s = make();
  run(s, '2 L Tienda ayer');
  assert.match(run(s, 'Tienda 1 L el 05/12/2026; 3 L el 06/12/2026').reply, /ya hay 2 L.+NUEVA/s);
  assert.match(run(s, 'SI').reply, /responde NUEVA/i);
  assert.equal(getAccount(s.data, 'Tienda').ds.length, 1);
  s.data.cdm_precios = '{"Tienda":"0.80","Panadería":"0.70"}';
  assert.match(run(s, 'NUEVA').reply, /Cambió un precio.*Total \$3\.20/s);
  assert.equal(getAccount(s.data, 'Tienda').ds.length, 1);
  run(s, 'NUEVA');
  const rows = getAccount(s.data, 'Tienda').ds;
  assert.deepEqual(rows.map(row => row.precio), ['0.60','0.80','0.80']);
});

test('rechaza el lote completo si una fecha o fila es inválida', () => {
  for (const message of [
    'Lote: Tienda 1 L el 27/11/2026; 2 L el 31/11/2026',
    'Lote: Tienda 1 L el 27/11/2026; 2 L el 07/12/2026',
    'Lote: Tienda 1 L el 27/11/2026; 2 L el 27/11/2026',
    'Lote: Tienda 1 L el 27/11/2026; 2 L a SinCliente el 29/11/2026',
  ]) {
    const s=make();
    run(s,message);
    run(s,'si');
    assert.equal(s.rev,0,message);
    assert.deepEqual(s.sessions,{},message);
  }
});

test('cancelar un lote o revocar permiso antes de confirmar evita cualquier escritura', () => {
  const s = make();
  run(s, 'Tienda 1 L el 27/11/2026; 2 L el 29/11/2026');
  run(s, 'cancelar');
  run(s, 'si');
  assert.equal(s.rev, 0);
  run(s, 'Tienda 1 L el 27/11/2026; 2 L el 29/11/2026');
  assert.match(run(s, 'si', {name:'Ana',permissions:['consultas']}).reply, /No tienes permiso/);
  assert.equal(s.rev, 0);
});
