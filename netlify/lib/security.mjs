import {timingSafeEqual,createHmac} from 'node:crypto';
export const env=k=>process.env[k]||'';
export function eq(a,b){const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&timingSafeEqual(x,y);}
export const signatureOK=(raw,sig,secret)=>!!secret&&eq(sig,'sha256='+createHmac('sha256',secret).update(raw).digest('hex'));
export const json=(o,status=200,extra={})=>Response.json(o,{status,headers:{'Cache-Control':'no-store',...extra}});
