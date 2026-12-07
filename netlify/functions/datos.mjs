import {load,transact} from '../lib/store.mjs';
import {auth,json} from '../lib/security.mjs';
import {validate} from '../lib/model.mjs';
import {audit,validateV4} from '../lib/v4.mjs';
export default async(req)=>{
 if(!auth(req))return json({error:'Acceso no autorizado'},401);
 try{
 if(req.method==='GET'){const s=(await load()).data;const k=new URL(req.url).searchParams.get('key');return json(k?{key:k,value:s.data[k]??null}:s.data,200,{'X-CDM-Revision':String(s.rev)});}
 if(req.method!=='POST')return json({error:'Actualiza la aplicación'},426);
 const body=await req.json();if(!Number.isInteger(body.rev)||!Array.isArray(body.ops)||body.ops.length>300)return json({error:'Actualiza la aplicación; protocolo antiguo bloqueado'},426);
 const result=await transact(s=>{if(s.rev!==body.rev)return {noWrite:true,status:409,rev:s.rev};const before=structuredClone(s.data);for(const op of body.ops){if(typeof op.key!=='string'||!/^cdm_[\w\W]{1,240}$/.test(op.key)||!['set','delete'].includes(op.tipo)||(op.tipo==='set'&&typeof op.valor!=='string'))return {noWrite:true,status:400};if(op.key==='cdm_v4_audit')continue;if(op.tipo==='set')s.data[op.key]=op.valor;else delete s.data[op.key];}try{validate(s.data);validateV4(s.data);}catch(e){return {noWrite:true,status:422,error:e.message};}s.rev++;const meta=audit(s.data,before,body.actor,'Web',Date.now(),s.rev);return {status:200,rev:s.rev,meta};});return json(result,result.status);
 }catch(e){console.error('datos:',e.message);return json({error:'Error de almacenamiento'},503);}
};
export const config={path:'/api/datos'};
