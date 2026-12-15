const pathPattern=/^\/api\/pair\/([0-9a-f]{40})\/(offer|answer|invite)$/;
const ttl=4*60_000,maxBody=50_000;
function response(status,body=null){return new Response(body,{status,headers:{'Cache-Control':'no-store','Content-Type':'text/plain; charset=utf-8','X-Content-Type-Options':'nosniff'}});}
export default {fetch(request,env){
 const url=new URL(request.url),match=pathPattern.exec(url.pathname);
 if(!match)return url.pathname.startsWith('/api/')?response(404):env.ASSETS.fetch(request);
 if(!['GET','PUT'].includes(request.method))return response(405);
 const origin=request.headers.get('Origin');
 if((request.method==='PUT'&&!origin)||(origin&&origin!==url.origin)||request.headers.get('Sec-Fetch-Site')==='cross-site')return response(403);
 return env.PAIRINGS.get(env.PAIRINGS.idFromName(match[1])).fetch(request);
}};
export class PairingRoom {
 constructor(ctx){this.ctx=ctx;}
 async alarm(){await this.ctx.storage.deleteAll();}
 async fetch(request){
  const slot=pathPattern.exec(new URL(request.url).pathname)?.[2];
  if(!slot)return response(404);
  const body=request.method==='PUT'?await this.readCiphertext(request):null;
  if(request.method==='PUT'&&!body)return response(400);
  const store=this.ctx.storage;
  return this.ctx.blockConcurrencyWhile(async()=>{
   if(slot==='invite'){
    const invite=await store.get('invite');
    if(request.method==='GET')return invite&&invite.expires>Date.now()?response(200,invite.body):response(404);
    const deadline=Date.now()+ttl;await store.setAlarm(deadline);await store.put('invite',{expires:deadline,body});return response(204);
   }
   const existing=await store.get(['expires','offer','answer']);
   const expires=existing.get('expires');
   if(typeof expires==='number'&&expires<=Date.now())return response(410);
   if(request.method==='GET')return existing.has(slot)?response(200,existing.get(slot)):response(404);
   if(existing.has(slot))return response(409);
   if(slot==='answer'&&!existing.has('offer'))return response(404);
   if(slot==='offer'){
    const deadline=Date.now()+ttl;
    await store.setAlarm(deadline);
    await store.put({expires:deadline,offer:body});
   }else await store.put('answer',body);
   return response(204);
  });
 }
 async readCiphertext(request){
  if(request.headers.get('Content-Type')!=='text/plain'||!request.body)return null;
  const reader=request.body.getReader(),decoder=new TextDecoder();let text='',size=0;
  try{
   for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxBody)return null;text+=decoder.decode(value,{stream:true});}
   text+=decoder.decode();return /^[A-Za-z0-9_-]{40,50000}$/.test(text)?text:null;
  }finally{await reader.cancel().catch(()=>{});}
 }
}
