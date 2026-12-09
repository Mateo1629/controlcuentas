import test from 'node:test';
import assert from 'node:assert/strict';
import {applyMessage} from '../netlify/lib/bot.mjs';
import {interpretDelivery,prepareGemini} from '../netlify/lib/gemini.mjs';
import {getAccount} from '../netlify/lib/model.mjs';

const now=Date.parse('2026-12-08T22:00:00Z');
const places=['Negocio Ficticio','Sra Ejemplo'];
const aliases={'Negocio Ficticio':['local azul']};
const user={name:'Operador de prueba',permissions:['entregas']};
const phone='593111111111';
const make=()=>({rev:0,data:{cdm_lugares:JSON.stringify(places)},sessions:{},events:{}});
const message=(id,text)=>({id,from:phone,text:{body:text}});
const prediction=(accion='registrar',litros='LITROS_1',fecha='FECHA_1')=>({accion,cliente:'CLIENTE_1',litros,fecha});
const modelResponse=(value,finishReason='STOP')=>Response.json({
 candidates:[{finishReason,content:{parts:[{text:JSON.stringify(value)}]}}],
});

test('el proveedor solo recibe vocabulario fijo y marcadores anónimos',async()=>{
 const input=prepareGemini('El 07/12/2026 le llevé 2,5 litros a Negocio Ficticio',{mode:'delivery',places,aliases,now});
 assert.equal(input.message,'el FECHA_1 le lleve LITROS_1 a CLIENTE_1');
 assert.deepEqual(input.fields,{FECHA_1:'2026-12-07',LITROS_1:2.5,CLIENTE_1:'Negocio Ficticio'});
 const got=await interpretDelivery(input,'clave-de-prueba',async(url,request)=>{
  const body=JSON.parse(request.body);
  assert.equal(body.contents[0].parts[0].text,input.message);
  assert.doesNotMatch(request.body,/Negocio|Ficticio|2026|2,5|clave-de-prueba/);
  assert.equal(request.headers['x-goog-api-key'],'clave-de-prueba');
  assert.match(url,/^https:\/\/generativelanguage\.googleapis\.com\//);
  return modelResponse(prediction());
 });
 assert.deepEqual(got,{l:'Negocio Ficticio',amount:2.5,date:'2026-12-07'});
});

test('detiene texto desconocido, datos de contacto, dinero, negaciones y varias cantidades',()=>{
 for(const text of [
  'le llevé 2 litros a Negocio Ficticio, habló con Persona Externa',
  'le llevé 2 litros a local azul, su número 593111111111',
  'le llevé 2 litros a local azul, alguien@example.test',
  'pago 2 litros a local azul',
  'no le llevé 2 litros a local azul',
  'le llevé -2 litros a local azul',
  'le llevé 2 litros a local azul y 3 litros a Ejemplo',
  'le llevé 2 litros a local azul el 31/11/2026',
 ]){
  assert.equal(prepareGemini(text,{mode:'delivery',places,aliases,now}),null,text);
 }
});

test('un registro normal sigue usando las reglas sin pedir Gemini',()=>{
 const state=make();
 const result=applyMessage(state,message('manual','2 litros local azul'),user,aliases,now,{probe:true});
 assert.equal(result.assistance,undefined);
 assert.match(result.reply,/Entrega registrada/);
 assert.equal(state.rev,1);
});

test('Gemini propone una entrega y la confirmación es la única que guarda',async()=>{
 const state=make();
 const m=message('delivery','ayer le dejé dos litros a local azul');
 const first=applyMessage(state,m,user,aliases,now,{probe:true});
 assert.equal(first.noWrite,true);
 assert.deepEqual(state.events,{});
 const {input,ticket}=first.assistance;
 const details=await interpretDelivery(input,'prueba',async()=>modelResponse(prediction()));
 const result=applyMessage(state,m,user,aliases,now,{interpretation:{ticket,details}});
 assert.match(result.reply,/Asistencia Gemini.*2026-12-07 · 2 L.*Responde SI/s);
 assert.equal(state.rev,0);
 applyMessage(state,message('confirm','sí'),user,aliases,now,{probe:true});
 assert.equal(getAccount(state.data,'Negocio Ficticio').ds[0].litros,'2');
 assert.equal(state.rev,1);
});

test('la sugerencia de corrección conserva litros y evita aplicar resultados a otro pendiente',async()=>{
 const text='me confundí de cliente, eso era para Ejemplo y fue anteayer';
 for(const cancel of [false,true]){
  const state=make();
  applyMessage(state,message('pending','2 L local azul el 07/12/2026'),user,aliases,now);
  const m=message('correction',text);
  const {input,ticket}=applyMessage(state,m,user,aliases,now,{probe:true}).assistance;
  assert.equal(input.mode,'correction');
  const details=await interpretDelivery(input,'prueba',async()=>modelResponse(prediction('corregir','')));
  if(cancel)applyMessage(state,message('cancel','cancelar'),user,aliases,now+1);
  const result=applyMessage(state,m,user,aliases,now,{interpretation:{ticket,details}});
  if(cancel)assert.doesNotMatch(result.reply,/Asistencia Gemini/);
  else assert.match(result.reply,/Sra Ejemplo · 2026-12-06 · 2 L/);
  assert.equal(state.rev,0);
 }
});

test('una salida incorrecta o incompleta mantiene el comportamiento anterior',async()=>{
 const state=make();
 const m=message('question','ayer le dejé 2 litros a local azul');
 const {input}=applyMessage(state,m,user,aliases,now,{probe:true}).assistance;
 for(const response of [
  modelResponse({...prediction(),fecha:''}),
  modelResponse({...prediction(),cliente:'Otro cliente'}),
  modelResponse(prediction('corregir')),
  modelResponse(prediction(),'MAX_TOKENS'),
 ]){
  assert.equal(await interpretDelivery(input,'prueba',async()=>response),null);
 }
 const result=applyMessage(state,m,user,aliases,now);
 assert.doesNotMatch(result.reply,/Asistencia Gemini/);
 assert.equal(state.rev,0);
});

test('Gemini no cambia permisos ni interviene en un pago pendiente',()=>{
 const state=make();
 const m=message('permission','ayer le dejé dos litros a local azul');
 assert.match(applyMessage(state,m,{...user,permissions:['consultas']},aliases,now,{probe:true}).reply,/No tienes permiso/);
 const cashier={...user,permissions:['pagos','entregas']};
 applyMessage(state,message('payment','pago 1 local azul'),cashier,aliases,now);
 assert.equal(applyMessage(state,message('during-payment',m.text.body),cashier,aliases,now,{probe:true}).assistance,undefined);
});
