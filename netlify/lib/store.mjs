import {getStore} from '@netlify/blobs';
import {migrate} from './model.mjs';
import {casUpdate} from './cas.mjs';
import {prefijo} from './entorno.mjs';
const KEY='estado-wa-v1';
const primary=()=>getStore({name:prefijo+'estado-v1',consistency:'strong'});
export async function load(store=primary()){
 let current=await store.getWithMetadata(KEY,{type:'json',consistency:'strong'});if(current?.data)return current;
 const old=getStore({name:prefijo+'datos',consistency:'strong'});const data={};for await(const page of old.list({paginate:true})){for(const b of page.blobs){if(b.key.startsWith('cdm_')){const v=await old.get(b.key);if(v===null)throw Error('El origen cambió durante la lectura');data[b.key]=v;}}}
 if(prefijo==='cdm-' && !JSON.parse(data.cdm_lugares || '[]').length)throw Error('Almacén original vacío o incompleto');
 const initial={rev:0,data:migrate(data),sessions:{},events:{}};
 const result=await store.setJSON(KEY,initial,{onlyIfNew:true});if(typeof result?.modified!=='boolean')throw Error('SDK sin escritura condicional');
 current=await store.getWithMetadata(KEY,{type:'json',consistency:'strong'});if(!current?.data)throw Error('No se pudo inicializar almacenamiento');return current;
}
export async function transact(fn,store=primary()){
 return casUpdate(()=>load(store),(state,etag)=>store.setJSON(KEY,state,{onlyIfMatch:etag}),fn);
}
