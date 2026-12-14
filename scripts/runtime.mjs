import { copyFile, mkdir } from 'node:fs/promises';

await mkdir('public/ort', { recursive: true });
for (const ext of ['mjs', 'wasm']) {
  const name = `ort-wasm-simd-threaded.${ext}`;
  await copyFile(`node_modules/onnxruntime-web/dist/${name}`, `public/ort/${name}`);
}
