import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const browser=await chromium.launch({channel:'chrome'});
try {
 for(const fault of ['interrupted','missing-runtime','quota']) {
   const c=await browser.newContext({serviceWorkers:'block'});
   if(fault==='interrupted')await c.route('**/models/**',route=>route.abort('connectionreset'));
   if(fault==='missing-runtime')await c.route('**/ort/*.mjs',route=>route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>Missing asset</title>'}));
   if(fault==='quota') await c.route('**/assets/ai-worker-*.js',async route=>{const response=await route.fetch();const source=await response.text();await route.fulfill({response,body:`Cache.prototype.put=async function(){throw new DOMException('Test quota failure','QuotaExceededError');};\n${source}`});});
   const p=await c.newPage();await p.goto('http://localhost:4173/');
   await p.getByRole('button',{name:'ASK MODE',exact:true}).click();
   await p.getByRole('button',{name:'SET UP OFFLINE AI'}).click();
   const expected={interrupted:/Could not reach the AI download server \(retrieval model\)/, 'missing-runtime': /not the expected format \(app runtime module\)/,quota:/ran out of allowed storage.*app runtime module/}[fault];
   const message=p.getByText(expected);await message.waitFor({timeout:15000}); assert.equal(await message.count(),1);
   await p.getByRole('button',{name:'BACK TO NOTES'}).click();
   await p.getByRole('textbox',{name:'New line'}).fill('The note remains usable');await p.getByRole('button',{name:'ADD',exact:true}).click();await p.getByRole('button',{name:'The note remains usable',exact:true}).waitFor();await c.close();
 }
 console.log('PASS: interrupted model download, wrong runtime MIME type, and simulated storage exhaustion produce different messages.');
} finally { await browser.close(); }
