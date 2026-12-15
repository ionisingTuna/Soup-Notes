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
  ['bge-ea104da',2,'6c9c6101a956d62dfb5e7190c538226c0c5bb9cb27b651234b6df063ee7dbfe4'],
  ['roberta-6d1aeed',6,'b573474247f705a1d0bd21997e690d8b7f8bc4379066fc11498bcdd08f735b6b'],
]) {
  const digest=createHash('sha256');
  for(let i=0;i<count;i++) digest.update(await readFile(new URL(`models/${id}/model_quantized.part${i}`,dist)));
  if(digest.digest('hex')!==expected) throw new Error(`Model hash mismatch: ${id}`);
}
