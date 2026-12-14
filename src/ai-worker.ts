import { runLocal, type AiRequest } from './qa';
self.addEventListener('message', async ({data}:MessageEvent<AiRequest>) => {
  try {
    const result=await runLocal(data,status=>self.postMessage({status}));
    self.postMessage({done:true,result});
  } catch (error) {
    // Do not log private input or provider response bodies.
    self.postMessage({done:false,diagnostic:error instanceof Error ? error.name : 'Error'});
  }
});
