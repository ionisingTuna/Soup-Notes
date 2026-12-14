export type AiStatus = { kind:'idle' } | {kind:'loading';loaded:number;total:number} | {kind:'ready'} | {kind:'error';message:string};
export type Source = { id:string; text:string };
export type AnswerResult = { kind:'ok'; answer:string; sources:Source[] } | {kind:'conflict'; sources:Source[]} | {kind:'low'} | {kind:'empty'};
export type AiRequest = {mode:'setup'|'ask'|'suggest'; question:string; lines:Source[]};
export type AiResult = AnswerResult | {kind:'suggestions';questions:string[]} | null;

type Transformers = typeof import('@huggingface/transformers');
const models = [
  { id: 'Xenova/all-MiniLM-L6-v2', rev: '751bff37182d3f1213fa05d7196b954e230abad9', sizes: [650,366,711661,22972370] },
  { id: 'Xenova/distilbert-base-cased-distilled-squad', rev:'bdbb0a5e9c617c3c7ea9f3cbaf2be3ad871bcd7d', sizes: [569,321,668923,65811627] },
] as const;
const files = ['config.json','tokenizer_config.json','tokenizer.json','onnx/model_quantized.onnx'];
const runtime = [ ['ort/ort-wasm-simd-threaded.mjs',24381], ['ort/ort-wasm-simd-threaded.wasm',14264838] ] as const;
const root = () => new URL('../', self.location.href);
const modelUrl = (model: typeof models[number], file:string) => `https://huggingface.co/${model.id}/resolve/${model.rev}/${file}`;
const cacheKey = (model: typeof models[number], file:string) => new URL(`offline-model/${model.rev}/${file}`,root()).href;
export const EXPECTED_DOWNLOAD_BYTES = models.reduce((sum,m)=>sum + m.sizes.reduce<number>((a,b)=>a+b,0),0) + runtime.reduce((sum,r)=>sum+r[1],0);
const cacheName = 'soup-ai-assets-v2';
const downloads = () => [
  ...runtime.map(([path,size]) => ({ key:new URL(path,root()).href,url:new URL(path,root()).href,size })),
  ...models.flatMap(model => files.map((file,i) => ({key:cacheKey(model,file),url:modelUrl(model,file),size:model.sizes[i]}))),
];

async function prepareCache(install:boolean, progress:(status:AiStatus)=>void) {
  const cache = await caches.open(cacheName);
  let done = 0;
  for (const asset of downloads()) {
    if (!(await cache.match(asset.key))) {
      if (!install) throw new Error('Missing cached AI file');
      const response = await fetch(asset.url,{cache:'no-store',credentials:'omit'});
      if (!response.ok || !response.body || response.status !== 200) throw new Error('Download failed');
      let count = 0;
      const stream = response.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
        transform(chunk,controller) {
          count += chunk.byteLength;
          if (count > asset.size) throw new Error('Unexpected asset length');
          progress({kind:'loading',loaded:done+count,total:EXPECTED_DOWNLOAD_BYTES});
          controller.enqueue(chunk);
        },
        flush() { if (count !== asset.size) throw new Error('Incomplete asset'); },
      }));
      await cache.put(asset.key,new Response(stream,{headers:{'Content-Length':String(asset.size),'Content-Type': response.headers.get('Content-Type') ?? 'application/octet-stream'}}));
      if (!(await cache.match(asset.key))) throw new Error('Unable to save AI asset');
    }
    done += asset.size;
    if (install) progress({kind:'loading',loaded:done,total:EXPECTED_DOWNLOAD_BYTES});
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
  const routes = new Map(models.flatMap(model=>files.flatMap(file=>[[modelUrl(model,file),cacheKey(model,file)],[modelUrl(model,file).replace(model.rev,'main'),cacheKey(model,file)]])));
  env.fetch = async input => {
    const key = routes.get(typeof input === 'string' ? input : String(input));
    if (!key) return new Response(null,{status:404});
    return (await cache.match(key)) ?? new Response(null,{status:404});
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
async function questionAnswer(question:string, lines:Source[]):Promise<AnswerResult> {
  if (!lines.length) return {kind:'empty'};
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
  const candidates=lines.map((source,i)=>({source,sim:previous!.vectors[i].reduce((sum,n,j)=>sum+n*Number(data[j]),0)})).sort((a,b)=>b.sim-a.sim).slice(0,5);
  const hits:{source:Source;answer:string;score:number}[]=[];
  for (const {source,sim} of candidates) {
    if(sim<0.35) continue;
    const context=clean(source.text);
    const r=await qa(question,context);
    const answer=exactSpan(context,r.answer);
    const cleanQuestion = question.toLowerCase();
    const wantsAddress = /\b(address|street address|postal code|zip code)\b/.test(cleanQuestion);
    const addressGiven = /\b(address|postcode|postal code|zip|street|road|avenue|straße|strasse|platz|lane)\b/i.test(context);
    const wantsTime = /^\s*(when|what time|what day)\b/.test(cleanQuestion);
    const timeGiven = /\b(?:\d{1,2}[:.]\d{2}|\d{1,2}\s*[ap]m|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|today|tomorrow|next|noon|midnight)\b/i.test(answer);
    if (r.score>=0.11 && answer && normalized(answer) && (!wantsAddress || addressGiven) && (!wantsTime || timeGiven)) hits.push({source,answer,score:sim*r.score});
  }
  hits.sort((a,b)=>b.score-a.score);
  const best=hits[0];
  if(!best) return {kind:'low'};
  const structured = /^\s*(?:\[[\d-]+\]\s*)?([^:]{2,75}):\s*(.+)$/u;
  const firstFact = best.source.text.match(structured);
  const conflict = hits.slice(1).find(hit=>normalized(hit.answer)!==normalized(best.answer) && frame(best.source.text,best.answer)===frame(hit.source.text,hit.answer));
  // Equal explicit fact labels can be compared even if the model never selects
  // the second value. To-dos and generic prefixes are not factual labels.
  const labeled = firstFact && !/^(?:to-?do|note|fact|task)$/i.test(firstFact[1]) && lines.find(other=>{
    const m=other.text.match(structured);
    return other.id!==best.source.id && m && normalized(m[1])===normalized(firstFact[1]) && normalized(m[2])!==normalized(firstFact[2]);
  });
  if (conflict || labeled) return {kind:'conflict',sources:[best.source,conflict ? conflict.source : labeled as Source]};
  return {kind:'ok',answer:best.answer,sources:[best.source]};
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
  await ensureModels(request.mode==='setup',onStatus);
  if(request.mode==='ask') return questionAnswer(request.question,request.lines);
  if(request.mode==='suggest') return suggest(request.lines);
  return null;
}
