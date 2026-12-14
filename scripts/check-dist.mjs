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
