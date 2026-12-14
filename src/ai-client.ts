import type { AiRequest,AiResult,AiStatus } from './qa';
let worker:Worker|undefined;
let activeCancel:(()=>void)|undefined;
export function cancelAi() {activeCancel?.();}
export function runAi(onStatus:(status:AiStatus)=>void,request:AiRequest):Promise<AiResult> {
  worker ??= new Worker(new URL('./ai-worker.ts',import.meta.url),{type:'module'});
  const session=worker;
  return new Promise((resolve,reject)=>{
    const timeout=setTimeout(fail,240_000);
    function cleanup() {clearTimeout(timeout); session.onmessage=null; session.onerror=null; activeCancel=undefined;}
    function fail() {cleanup(); session.terminate(); worker=undefined; reject(new Error('Local AI stopped or unavailable'));}
    activeCancel=fail;
    session.onerror=fail;
    session.onmessage=({data}:MessageEvent<{done?:boolean; result?:AiResult; status?:AiStatus}>)=>{
      if(data.status) onStatus(data.status);
      if(data.done===false) fail();
      if(data.done===true) {cleanup(); resolve(data.result ?? null);}
    };
    session.postMessage(request);
  });
}
