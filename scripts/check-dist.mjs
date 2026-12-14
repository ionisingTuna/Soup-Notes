import { readdir, rm, stat } from 'node:fs/promises';
const dist = new URL('../dist/', import.meta.url);
// The application explicitly supplies the pinned single-thread WASM runtime.
// The dependency also bundles an unused asyncify fallback above Cloudflare's limit.
for (const name of await readdir(new URL('assets/',dist))) {
  if (/^ort-wasm-simd-threaded\.asyncify-[\w-]+\.wasm$/.test(name)) await rm(new URL(`assets/${name}`,dist));
}
for (const name of await readdir(dist,{recursive:true})) {
  const asset=await stat(new URL(name,dist));
  if (asset.isFile() && asset.size>25*1024*1024) throw new Error(`Static asset too large: ${name}`);
}
// Fail the build if any pinned model chunk was corrupted or omitted.
const { createHash } = await import('node:crypto');
const { readFile } = await import('node:fs/promises');
for (const [id,count,expected] of [
  ['minilm-751bff3',1,'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1'],
  ['qa-distilbert-int8-v1',3,'3bef397055212f96f89789c57fbd24dda360343fde01820c988e0f2d964f2cc9'],
]) {
  const digest=createHash('sha256');
  for(let i=0;i<count;i++) digest.update(await readFile(new URL(`models/${id}/model_quantized.part${i}`,dist)));
  if(digest.digest('hex')!==expected) throw new Error(`Model hash mismatch: ${id}`);
}
