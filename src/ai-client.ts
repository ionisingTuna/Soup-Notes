import { AiError, type AiFailure } from './ai-errors';
import type { AiRequest,AiResult,AiStatus } from './qa';
let worker:Worker|undefined;
let activeCancel:(()=>void)|undefined;
export function cancelAi() {activeCancel?.();}
export function runAi(onStatus:(status:AiStatus)=>void,request:AiRequest):Promise<AiResult> {
  try {worker ??= new Worker(new URL('./ai-worker.ts',import.meta.url),{type:'module'});} catch {return Promise.reject(new AiError({code:'worker'}));}
  const session=worker;
  return new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>fail({code:'timeout'}),240_000);
    function cleanup() {clearTimeout(timeout); session.onmessage=null; session.onerror=null; activeCancel=undefined;}
    function fail(failure:AiFailure) {cleanup(); session.terminate(); worker=undefined; reject(new AiError(failure));}
    activeCancel=()=>fail({code:'cancelled'});
    session.onerror=()=>fail({code:'worker'});
    session.onmessage=({data}:MessageEvent<{done?:boolean; result?:AiResult; status?:AiStatus; failure?:AiFailure}>)=>{
      if(data.status) onStatus(data.status);
      if(data.done===false) fail(data.failure ?? {code:'answer'});
      if(data.done===true) {cleanup(); resolve(data.result ?? null);}
    };
    session.postMessage(request);
  });
}
