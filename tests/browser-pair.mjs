import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({channel:'chrome'});
const url='http://localhost:4173/';
try {
 const [ca,cb]=await Promise.all([browser.newContext(),browser.newContext()]);
 const [a,b]=await Promise.all([ca.newPage(),cb.newPage()]);
 for(const [page,peer,initial] of [[a,b,'A keeps a note.'],[b,a,'B keeps a note.']]){
   await page.exposeFunction('relayPcm', async pcm=>peer.evaluate(samples=>window.enqueueRemoteAudio?.(samples),pcm));
   await page.addInitScript(()=>{
     const NativeAudioContext=AudioContext;
     window.AudioContext=class extends NativeAudioContext {
       createBufferSource(){const source=super.createBufferSource(),start=source.start.bind(source);
         source.start=(...args)=>{start(...args);if(source.buffer && !source.__remote)void window.relayPcm(Array.from(source.buffer.getChannelData(0)));};return source;
       }
       constructor(...args){super(...args);window.syncTestContext=this;}
     };
     Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
       const context=window.syncTestContext,destination=context.createMediaStreamDestination();let scheduled=0;
       window.enqueueRemoteAudio=samples=>{
         const buffer=context.createBuffer(1,samples.length,48000);buffer.copyToChannel(Float32Array.from(samples),0);
         const source=context.createBufferSource();source.__remote=true;source.buffer=buffer;source.connect(destination);
         const start=Math.max(scheduled,context.currentTime+.04);source.start(start);scheduled=start+buffer.duration;
       };
       return destination.stream;
     }});
   });
   await page.goto(url);await page.getByRole('textbox',{name:'New line'}).fill(initial);await page.getByRole('button',{name:'ADD',exact:true}).click();await page.getByRole('button',{name:'SYNC',exact:true}).click();
 }
 await Promise.all([a.getByRole('button',{name:'SYNC BOTH DEVICES'}).click(),b.getByRole('button',{name:'SYNC BOTH DEVICES'}).click()]);
 try{await Promise.all([a,b].map(p=>p.getByRole('button',{name:'MERGE NEW LINES'}).waitFor({timeout:85000})));}
 catch(e){for(const p of [a,b])console.log(await p.locator('.transfer').innerText());throw e;}
 assert.deepEqual(await a.locator('.line-text').allTextContents(),['A keeps a note.']);assert.deepEqual(await b.locator('.line-text').allTextContents(),['B keeps a note.']);
 for(const p of [a,b]){await p.getByRole('button',{name:'MERGE NEW LINES'}).click();assert.deepEqual((await p.locator('.line-text').allTextContents()).sort(),['A keeps a note.','B keeps a note.']);}
 console.log('PASS: two Chromium sessions exchange actual encoded audio over a virtual microphone bridge and each merges the union after confirmation.');
}finally{await browser.close();}
