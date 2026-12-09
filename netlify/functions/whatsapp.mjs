import {env,eq,signatureOK,json} from '../lib/security.mjs';
import {transact} from '../lib/store.mjs';
import {applyMessage} from '../lib/bot.mjs';
import {interpretDelivery} from '../lib/gemini.mjs';
function settings(){
 const problems=[];
 const parseConfig=(key)=>{try{const value=JSON.parse(env(key)||'{}');if(!value||typeof value!=='object'||Array.isArray(value)){problems.push(key+' (debe ser un objeto JSON)');return {};}return value;}catch{problems.push(key+' (JSON inválido)');return {};}};
 const users=parseConfig('WA_USERS');
 const aliases=parseConfig('WA_ALIASES');
 const version=env('WA_GRAPH_VERSION')||'v23.0';
 if(!/^v\d+\.\d+$/.test(version))problems.push('WA_GRAPH_VERSION (formato inválido)');
 if(!/^\d+$/.test(env('WA_PHONE_NUMBER_ID')))problems.push('WA_PHONE_NUMBER_ID (ausente o no numérico)');
 for(const key of ['WA_ACCESS_TOKEN','WA_APP_SECRET','APP_ACCESS_TOKEN'])if(!env(key)||!env(key).trim())problems.push(key+' (ausente o vacío)');
 if(!Object.keys(users).length)problems.push('WA_USERS (lista vacía o ausente)');
 if(problems.length)throw Error('Configuración incompleta: '+problems.join('; '));
 return {users,aliases,version};
}
async function send(to,reply,version){const response=await fetch(`https://graph.facebook.com/${version}/${env('WA_PHONE_NUMBER_ID')}/messages`,{method:'POST',headers:{Authorization:'Bearer '+env('WA_ACCESS_TOKEN').trim(),'Content-Type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',recipient_type:'individual',to,type:'text',text:{body:[...reply].slice(0,3900).join('')}}),signal:AbortSignal.timeout(8000)});if(!response.ok){
 let error;try{error=(await response.json())?.error;}catch{}
 const numeric=value=>Number.isSafeInteger(value)?String(value):'no disponible';
 throw Error('Meta rechazó la respuesta: '+response.status+' | código Meta: '+numeric(error?.code)+' | subcódigo: '+numeric(error?.error_subcode));
 }}
async function processMessage(msg,user,aliases){
 const now=Date.now();
 const apiKey=env('GEMINI_API_KEY').trim();
 const initial=await transact(s=>applyMessage(s,msg,user,aliases,now,{probe:Boolean(apiKey)}));
 if(!initial.assistance)return initial;
 const {input,ticket}=initial.assistance;
 const details=await interpretDelivery(input,apiKey);
 const interpretation=details?{ticket,details}:undefined;
 return transact(s=>applyMessage(s,msg,user,aliases,now,{interpretation}));
}
export default async req=>{
 const url=new URL(req.url);if(req.method==='GET'){const token=env('WA_VERIFY_TOKEN');return token&&url.searchParams.get('hub.mode')==='subscribe'&&eq(url.searchParams.get('hub.verify_token')||'',token)?new Response(url.searchParams.get('hub.challenge')||'',{headers:{'Content-Type':'text/plain','Cache-Control':'no-store'}}):new Response('Forbidden',{status:403});}
 if(req.method!=='POST')return json({error:'Método no permitido'},405);
 const raw=Buffer.from(await req.arrayBuffer());if(!signatureOK(raw,req.headers.get('x-hub-signature-256')||'',env('WA_APP_SECRET')))return json({error:'Firma inválida'},403);
 try{const {users,aliases,version}=settings();const body=JSON.parse(raw.toString());if(body.object!=='whatsapp_business_account')return json({ok:true});for(const e of body.entry||[])for(const c of e.changes||[]){const v=c.value||{};if(c.field!=='messages'||String(v.metadata?.phone_number_id)!==env('WA_PHONE_NUMBER_ID'))continue;for(const msg of v.messages||[]){if(!msg.id||!/^\d{6,20}$/.test(msg.from||''))continue;const user=Object.hasOwn(users,msg.from)?users[msg.from]:null;if(!user||typeof user.name!=='string'||!Array.isArray(user.permissions))continue;const result=await processMessage(msg,user,aliases);if(result.already)continue;await send(msg.from,result.reply,version);await transact(s=>{if(s.events[result.key])s.events[result.key].sent=true;return {};});}}return json({ok:true});}catch(e){console.error('WhatsApp:',e.message);return json({error:'No se pudo procesar; reintentar'},503);}
};
export const config={path:'/api/whatsapp'};
