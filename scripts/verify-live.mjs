import {readFile} from 'node:fs/promises';
const site=new URL(process.env.SOUP_URL??'https://soup-notes.bman3210.workers.dev/');
const expected=JSON.parse(await readFile(new URL('../public/release.json',import.meta.url),'utf8')).version;
const local=await readFile(new URL('../dist/index.html',import.meta.url),'utf8');
const entry=html=>html.match(/<script\b[^>]*\btype="module"[^>]*\bsrc="\.\/([^" ]+)"/)?.[1];
const wanted=entry(local);
if(!wanted)throw new Error('Build the current release first (npm run build).');
const start=Date.now();
const response=(path)=>fetch(new URL(path,site),{cache:'no-store',signal:AbortSignal.timeout(8000),headers:{Accept:path?'*/*':'text/html'}});
const [manifest,root,asset]=await Promise.all([response('release.json'),response(''),response(wanted)]);
const actual=await manifest.json().then(x=>x.version,()=>undefined);
const served=entry(await root.text());
const content=asset.headers.get('Content-Type')??'';
if(!manifest.ok||!root.ok||!asset.ok||actual!==expected||served!==wanted||!/(javascript|ecmascript)/i.test(content)){
 console.error(`Not confirmed: expected ${expected} / ${wanted}; production returned ${actual??'no manifest version'} / ${served??'no main bundle'}; requested asset ${asset.status} (${content}).`);process.exitCode=1;
}else console.log(`Confirmed ${actual} / ${served} at ${site.href} in ${Date.now()-start} ms.`);
