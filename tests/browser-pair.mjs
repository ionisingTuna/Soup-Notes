import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({channel:'chrome'});
const url='http://localhost:4173/';
try {
 const [ca,cb]=await Promise.all([browser.newContext(),browser.newContext()]);
 const big=process.env.SOUP_REOPEN;const conflicts=process.env.SOUP_CONFLICT;
 const sample=conflicts?['[ ] Call home','[x] Call home']:big?['A '.repeat(76).trim(),'B '.repeat(76).trim()]:['A keeps a note.','B keeps a note.'];
 const [a,b]=await Promise.all([ca.newPage(),cb.newPage()]);
 for(const [page,peer,initial] of [[a,b,sample[0]],[b,a,sample[1]]]){
   if(process.env.SOUP_DEBUG)await page.exposeFunction('traceSync', (...args)=>console.log(initial,...args));
   await page.exposeFunction('relayPcm', async pcm=>{try{await peer.evaluate(samples=>window.enqueueRemoteAudio?.(samples),pcm);}catch{/* peer navigated or closed before the tone reached it */}} );
   await page.addInitScript(()=>{
     const NativeAudioContext=AudioContext;
     window.AudioContext=class extends NativeAudioContext {
       createBufferSource(){const source=super.createBufferSource(),start=source.start.bind(source);
         source.start=(...args)=>{start(...args);if(source.buffer && !source.__remote){void window.traceSync?.('tone',source.buffer.duration);void window.relayPcm(Array.from(source.buffer.getChannelData(0)));}};return source;
       }
       constructor(...args){super(...args);window.syncTestContext=this;}
     };
     Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
       const context=window.syncTestContext,destination=context.createMediaStreamDestination();let scheduled=0;
       window.enqueueRemoteAudio=samples=>{
         const buffer=context.createBuffer(1,samples.length,context.sampleRate);buffer.copyToChannel(Float32Array.from(samples),0);
         const source=context.createBufferSource();source.__remote=true;source.buffer=buffer;source.connect(destination);
         const start=Math.max(scheduled,context.currentTime+.04);source.start(start);scheduled=start+buffer.duration;
       };
       return destination.stream;
     }});
   });
   await page.goto(url);await page.evaluate(()=>{if(!window.traceSync)return;let last='';new MutationObserver(()=>{const now=document.querySelector('.transfer [role=status]')?.textContent;if(now&&now!==last){last=now;void window.traceSync('status',now);}}).observe(document.body,{subtree:true,childList:true,characterData:true});});await page.getByRole('textbox',{name:'New line'}).fill(initial);await page.getByRole('button',{name:'ADD',exact:true}).click();await page.getByRole('button',{name:'SYNC',exact:true}).click();
 }
 if(process.env.SOUP_QUIET)for(const page of [a,b]){await page.getByText('Sound options',{exact:true}).click();await page.getByLabel('QUIET MODE',{exact:true}).check();if(page===a)await page.locator('.transfer').screenshot({path:'/downloads/soup-quiet-mode.png'});}
 if(process.env.SOUP_STAGGER){await a.getByRole('button',{name:'SYNC BOTH DEVICES'}).click();await new Promise(ok=>setTimeout(ok,Number(process.env.SOUP_STAGGER)));await b.getByRole('button',{name:'SYNC BOTH DEVICES'}).click();}
 else await Promise.all([a.getByRole('button',{name:'SYNC BOTH DEVICES'}).click(),b.getByRole('button',{name:'SYNC BOTH DEVICES'}).click()]);
 if(big){const target=big==='A'?a:b;await target.waitForFunction(()=>JSON.parse(localStorage.getItem('soup-sound-checkpoint:v1')??'null')?.received?.length>=1,{},{timeout:90000});await target.reload();const note=target===a?sample[0]:sample[1];assert.deepEqual(await target.locator('.line-text').allTextContents(),[note]);await target.getByRole('button',{name:'SYNC',exact:true}).click();await target.getByRole('button',{name:'RESUME SYNC',exact:true}).click();}
 if(conflicts){for(const [i,page] of [a,b].entries()){await page.getByText('To-do states disagree.',{exact:false}).waitFor({timeout:85000});await page.getByRole('button',{name:'TODOS',exact:true}).click();assert.deepEqual(await page.locator('.line-text').allTextContents(),[sample[i]]);await page.getByRole('button',{name:'MERGE NEW LINES',exact:true}).waitFor();} console.log('PASS: conflicting to-dos require review; nothing auto-applied.');}
 else {
 try{await Promise.all([a,b].map(p=>p.locator('.transfer').getByText(/Synced: added 1 line/).waitFor({timeout:Number(process.env.SOUP_TIMEOUT??85000)})));}
 catch(e){for(const p of [a,b])console.log(await p.locator('.transfer').innerText());throw e;}
 for(const p of [a,b])assert.deepEqual((await p.locator('.line-text').allTextContents()).sort(),sample);
 if(!big){await a.getByRole('button',{name:'UNDO SYNC',exact:true}).click();assert.deepEqual(await a.locator('.line-text').allTextContents(),[sample[0]]);}
 console.log('PASS: two Chromium sessions exchange actual encoded audio over a virtual microphone bridge; both safely append the new line.');
 }
}finally{await browser.close();}
