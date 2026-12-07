export async function casUpdate(read,write,fn){
 for(let attempt=0;attempt<6;attempt++){const current=await read();if(!current?.etag||!current.data)throw Error('Sin ETag');const state=structuredClone(current.data);const result=fn(state);if(result.noWrite)return result;const commit=await write(state,current.etag);if(typeof commit?.modified!=='boolean')throw Error('SDK sin escritura condicional');if(commit.modified)return result;}throw Error('Conflicto de escritura; reintentar');
}
