import { birthdayAnswer, hasCalendarDate } from './birthdays';
import { files, tiers, modelUrl, type Model } from './model-assets.mjs';
import { AiError, storageFailure } from './ai-errors';
export type AiStatus = { kind:'idle' } | {kind:'loading';loaded:number;total:number} | {kind:'scanning';checked:number;total:number} | {kind:'ready'} | {kind:'error';message:string};
export type Source = { id:string; text:string };
export type AnswerResult = { kind:'ok'; answer:string; sources:Source[] } | {kind:'conflict'; sources:Source[]} | {kind:'related'; sources:Source[]} | {kind:'low'; sources?:Source[]} | {kind:'empty'};
export type AiRequest = {mode:'setup'|'ask'|'suggest'; question:string; lines:Source[]; tier?:'standard'|'strong'};
export type AiResult = AnswerResult | {kind:'suggestions';questions:string[]} | null;

type Transformers = typeof import('@huggingface/transformers');
const runtime = [ ['ort/ort-wasm-simd-threaded.mjs',24381], ['ort/ort-wasm-simd-threaded.wasm',14264838] ] as const;
const root = () => new URL('../', self.location.href);
const cacheKey = (model: Model, file:string) => new URL(`offline-model/${model.rev}/${file}`,root()).href;
let models:Model[] = tiers.standard.models;
export const downloadBytes = (list:Model[]) => list.reduce((sum,m)=>sum + [...m.sizes,...m.chunks].reduce<number>((a,b)=>a+b,0),0) + runtime.reduce((sum,r)=>sum+r[1],0);
export const EXPECTED_DOWNLOAD_BYTES = downloadBytes(models);
const cacheName = 'soup-ai-assets-v4';
const downloads = () => [
  ...runtime.map(([path,size]) => ({ key:new URL(path,root()).href,url:new URL(path,root()).href,size, name:path.endsWith('.wasm')?'app WASM runtime':'app runtime module' })),
  ...models.flatMap((model,i) => {
    const name=i===0 ? 'retrieval model' : 'answer model';
    return [
      ...files.slice(0,3).map((file,j)=>({key:cacheKey(model,file),url:new URL(`models/${model.dir}/${file}`,root()).href,size:model.sizes[j],name})),
      ...model.chunks.map((size,j)=>{const url=new URL(`models/${model.dir}/model_quantized.part${j}`,root()).href;return {key:url,url,size,name};}),
    ];
  }),
];

async function prepareCache(install:boolean, progress:(status:AiStatus)=>void) {
  const cache = await caches.open(cacheName).catch(error => { throw storageFailure(error); });
  let done = 0;
  for (const asset of downloads()) {
    const {name} = asset;
    if (!(await cache.match(asset.key).catch(error => { throw storageFailure(error, name); }))) {
      if (!install) throw new AiError({code:'setup-offline',asset:name});
      const response = await fetch(asset.url,{cache:'no-store',credentials:'omit'}).catch(() => { throw new AiError({code:'download-network',asset:name}); });
      if (!response.ok || !response.body || response.status !== 200) throw new AiError({code:'download-http',asset:name,status:response.status});
      if (/text\/html/i.test(response.headers.get('content-type')??'')) throw new AiError({code:'asset-content',asset:name});
      let count = 0, mismatch=false;
      let reported=0;
      const stream = response.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
        transform(chunk,controller) {
          count += chunk.byteLength;
          if (count > asset.size) {mismatch=true;throw new Error('Unexpected asset length');}
          if(count-reported>=256*1024){reported=count;progress({kind:'loading',loaded:done+count,total:downloadBytes(models)});}
          controller.enqueue(chunk);
        },
        flush() { if (count !== asset.size) {mismatch=true;throw new Error('Incomplete asset');} },
      }));
      await cache.put(asset.key,new Response(stream,{headers:{'Content-Length':String(asset.size),'Content-Type': response.headers.get('Content-Type') ?? 'application/octet-stream'}})).catch(error=>{
        if(mismatch)throw new AiError({code:'asset-content',asset:name});
        if(error instanceof Error && error.name==='TypeError')throw new AiError({code:'download-network',asset:name});
        throw storageFailure(error,name);
      });
      if (!(await cache.match(asset.key))) throw new AiError({code:'storage-unavailable',asset:name});
    }
    done += asset.size;
    if (install) progress({kind:'loading',loaded:done,total:downloadBytes(models)});
  }
  return cache;
}

let ready = false;
let embedder: import('@huggingface/transformers').FeatureExtractionPipeline;
let qa: import('@huggingface/transformers').QuestionAnsweringPipeline;
async function ensureModels(install:boolean, progress:(status:AiStatus)=>void) {
  if (ready) return;
  const cache = await prepareCache(install,progress);
  const { pipeline, env }:Transformers = await import('@huggingface/transformers');
  // Only the explicit installer has network access. The library can read only
  // the four pinned files per model and the two locally cached runtime assets.
  env.allowLocalModels = false;
  env.useBrowserCache = false;
  const routes=new Map(models.flatMap(model=>files.flatMap(file=>[[modelUrl(model,file),{model,file}],[modelUrl(model,file).replace(model.rev,'main'),{model,file}]] as const)));
  env.fetch=async input=>{
    const entry=routes.get(typeof input==='string'?input:String(input));
    if(!entry)return new Response(null,{status:404});
    const {model,file}=entry;
    if(file!==files[3])return (await cache.match(cacheKey(model,file)))??new Response(null,{status:404});
    const parts=await Promise.all(model.chunks.map((_,i)=>cache.match(new URL(`models/${model.dir}/model_quantized.part${i}`,root()))));
    if(parts.some(part=>!part?.body))return new Response(null,{status:404});
    let index=0;
    let reader:ReadableStreamDefaultReader<Uint8Array>|undefined;
    const stream=new ReadableStream<Uint8Array>({async pull(controller){
      while(index<parts.length){reader??=parts[index]!.body!.getReader();const {done,value}=await reader.read();if(!done){controller.enqueue(value);return;}reader.releaseLock();reader=undefined;index++;}
      controller.close();
    },cancel(){return reader?.cancel();}});
    return new Response(stream,{headers:{'Content-Type':'application/octet-stream','Content-Length':String(model.chunks.reduce((a,b)=>a+b,0))}});
  };
  const wasm = env.backends.onnx.wasm;
  if (!wasm) throw new Error('WASM is not supported');
  const runtimeResponse = await cache.match(new URL(runtime[1][0],root()));
  const runtimeModule = await cache.match(new URL(runtime[0][0],root()));
  if (!runtimeResponse || !runtimeModule) throw new Error('Runtime assets unavailable');
  wasm.numThreads = 1;
  wasm.wasmBinary = await runtimeResponse.arrayBuffer();
  wasm.wasmPaths = {mjs:new URL(runtime[0][0],root()).href};
  const options = {dtype:'q8', device:'wasm'} as const;
  embedder = await pipeline('feature-extraction',models[0].id,{...options,revision:models[0].rev});
  qa = await pipeline('question-answering',models[1].id,{...options,revision:models[1].rev});
  ready = true;
}
const clean = (s:string) => s.slice(0,550);
function exactSpan(line:string, answer:string) {
  const tokens = answer.trim().match(/[\p{L}\p{N}]+|[^\s]/gu);
  if (!tokens?.length || tokens.length > 25) return '';
  const pattern = tokens.map(t=>t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('\\s*');
  return line.match(new RegExp(pattern,'iu'))?.[0] ?? '';
}
const normalized = (text:string) => text.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function frame(line:string, value:string) {
  return line.replace(/^\[[\d-]+\]\s*/, '').replace(value,' @ ').toLocaleLowerCase().replace(/[^@\p{L}\p{N}]+/gu,' ').trim();
}
let previous: {signature:string; vectors:Float32Array[]} | undefined;
async function questionAnswer(question:string, lines:Source[], progress?:(status:AiStatus)=>void):Promise<AnswerResult> {
  if (!lines.length) return {kind:'empty'};
  const birthdays=birthdayAnswer(question,lines);
  if(birthdays?.length){
    const first=birthdays[0];
    const conflict=birthdays.find(hit=>normalized(hit.answer)!==normalized(first.answer));
    return conflict ? {kind:'conflict',sources:[first.source,conflict.source]} : {kind:'ok',answer:first.answer,sources:[first.source]};
  }
  if(birthdays) return {kind:'low'};
  const signature = JSON.stringify(lines);
  if (previous?.signature !== signature) {
    const vectors:Float32Array[] = [];
    for (let i=0;i<lines.length;i+=8) {
      const batch = lines.slice(i,i+8);
      const output = await embedder(batch.map(l=>clean(l.text)),{pooling:'mean',normalize:true});
      const values=output.data as Float32Array;
      const width=output.dims.at(-1)!;
      batch.forEach((_,j)=>vectors.push(values.slice(j*width,(j+1)*width)));
    }
    previous={signature,vectors};
  }
  const {data} = await embedder(question,{pooling:'mean',normalize:true});
  const candidates=lines.map((source,i)=>({source,sim:previous!.vectors[i].reduce((sum,n,j)=>sum+n*Number(data[j]),0)})).sort((a,b)=>b.sim-a.sim)
  // Only lines the retriever scores at or above the hit threshold can ever
  // become answers, so the answer model reads just those, not the whole note.
  // Past the top 24 ranked lines the odds of holding the answer are negligible,
  // so larger notes cap there; lower-ranked lines still appear as related lines.
  const pool=candidates.filter(({sim})=>sim>=0.35).slice(0,24);
  const hits:{source:Source;answer:string;score:number}[]=[];
  for(let offset=0;offset<pool.length;offset+=8){
    const batch=pool.slice(offset,offset+8);
    const results=[]; for(const {source} of batch) results.push(await qa(question,clean(source.text)));
    for(const [index,{source,sim}] of batch.entries()){
    const context=clean(source.text);
    const r=results[index];
    const answer=exactSpan(context,r.answer);
    const cleanQuestion = question.toLowerCase();
    const wantsAddress = /\b(address|street address|postal code|zip code)\b/.test(cleanQuestion);
    const addressGiven = /\b(address|postcode|postal code|zip|street|road|avenue|straße|strasse|platz|lane)\b/i.test(context);
    const wantsTime = /^\s*(when|what time|what day)\b/.test(cleanQuestion);
    const timeGiven = hasCalendarDate(answer) || /\b(?:\d{1,2}[:.]\d{2}|\d{1,2}\s*[ap]m|Mondays?|Tuesdays?|Wednesdays?|Thursdays?|Fridays?|Saturdays?|Sundays?|today|tomorrow|next|noon|midnight)s?\b/i.test(answer);
    if (sim>=0.35 && r.score>=0.11 && answer && normalized(answer) && (!wantsAddress || addressGiven) && (!wantsTime || timeGiven)) hits.push({source,answer,score:sim*r.score});
  }
    if(progress)progress({kind:'scanning',checked:Math.min(offset+batch.length,pool.length),total:pool.length});
  }
  hits.sort((a,b)=>b.score-a.score);
  const best=hits[0];
  const evidence=new Set(hits.map(hit=>hit.source.id));
  const related=candidates.filter(({source,sim})=>evidence.has(source.id)||sim>=0.50).map(({source})=>source);
  const sources=(...first:Source[])=>[...new Map([...first,...related].map(source=>[source.id,source])).values()];
  if(!best) return {kind:'low',sources:related};
  if(related.length>1&&/^\s*(?:how (?:should|can|do) (?:i|we)|what (?:should|can) (?:i|we) do)\b/i.test(question))return {kind:'related',sources:related};
  const structured = /^\s*(?:\[[\d-]+\]\s*)?([^:]{2,75}):\s*(.+)$/u;
  const firstFact = best.source.text.match(structured);
  const conflict = hits.slice(1).find(hit=>normalized(hit.answer)!==normalized(best.answer) && frame(best.source.text,best.answer)===frame(hit.source.text,hit.answer));
  // Equal explicit fact labels can be compared even if the model never selects
  // the second value. To-dos and generic prefixes are not factual labels.
  const labeled = firstFact && !/^(?:to-?do|note|fact|task)$/i.test(firstFact[1]) && lines.find(other=>{
    const m=other.text.match(structured);
    return other.id!==best.source.id && m && normalized(m[1])===normalized(firstFact[1]) && normalized(m[2])!==normalized(firstFact[2]);
  });
  if (conflict || labeled) return {kind:'conflict',sources:sources(best.source,conflict ? conflict.source : labeled as Source)};
  return {kind:'ok',answer:best.answer,sources:sources(best.source)};
}

async function suggest(lines:Source[]):Promise<AiResult> {
  const candidates=new Set<string>();
  for (const {text} of lines.slice(0,10)) {
    const line=text.replace(/^\[\d{4}-\d{2}-\d{2}\]\s*/, '').replace(/^\[[xX ]\]\s*/, '');
    const named=line.match(/^([^:?.]{2,56}):\s+(.+)$/u);
    const located=line.match(/^(.+?)\s+(?:is|are|was|were)\s+(?:in|at|near|on|under)\s+/iu);
    const scheduled=line.match(/^(.+?)\s+(starts?|ends?|opens?|closes?|begins?)\s+(?:at|on|by)\s+/iu);
    if (located) candidates.add(`Where is ${located[1].toLowerCase()}?`);
    if (scheduled) candidates.add(`When does ${scheduled[1].toLowerCase()} ${scheduled[2].replace(/s$/,'')}?`);
    if (named && !/^(todo|to-do|note|fact|task)$/i.test(named[1])) candidates.add(`What is ${named[1].toLowerCase()}?`);
    if (/\bemail\b/i.test(line)) candidates.add('Who should I email?');
  }
  const questions:string[]=[];
  for(const q of [...candidates].slice(0,6)) {
    if((await questionAnswer(q,lines)).kind==='ok') questions.push(q);
    if(questions.length===2) break;
  }
  return {kind:'suggestions', questions};
}
export async function runLocal(request: AiRequest,onStatus:(status:AiStatus)=>void):Promise<AiResult> {
  const chosen = tiers[request.tier ?? 'standard']?.models ?? tiers.standard.models;
  if (chosen !== models) { models = chosen; ready = false; previous = undefined; }
  try {await ensureModels(request.mode==='setup',onStatus);} catch(error){if(error instanceof AiError)throw error;throw new AiError({code:'runtime'});}
  if(request.mode==='ask') return questionAnswer(request.question,request.lines,onStatus);
  if(request.mode==='suggest') return suggest(request.lines);
  return null;
}
