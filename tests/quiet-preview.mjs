import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const browser=await chromium.launch({channel:'chrome'});
try {
 const page=await browser.newPage({viewport:{width:390,height:844}});
 await page.addInitScript(()=>{
  const realTimeout=setTimeout;
  window.setTimeout=(fn,delay,...args)=>realTimeout(fn,[25000,27000].includes(delay)?6000:delay,...args);
  const Native=AudioContext;
  window.AudioContext=class extends Native{
   constructor(...args){super(...args);window.testAudio=this;}
   createOscillator(){const osc=super.createOscillator(),start=osc.start.bind(osc);osc.start=(...args)=>{window.testPingHz=osc.frequency.value;start(...args);};return osc;}
   createBufferSource(){const node=super.createBufferSource(),start=node.start.bind(node);node.start=(...args)=>{if(node.buffer){
    const x=node.buffer.getChannelData(0), n=1024;
    // Power in the first stable modem symbol, away from the startup envelope.
    const offset=Math.round(.1*node.buffer.sampleRate);
    if(x.length>=offset+n){const power=[];for(let k=1;k<n/2;k++){const w=2*Math.PI*k/n;let a=0,b=0;for(let j=0;j<n;j++){a+=x[offset+j]*Math.cos(w*j);b+=x[offset+j]*Math.sin(w*j);}power.push([a*a+b*b,k*node.buffer.sampleRate/n]);}window.testBands??=[];window.testBands.push(power.sort((a,b)=>b[0]-a[0])[0][1]);}
   }start(...args)};return node;}
  };
  Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>window.testAudio.createMediaStreamDestination().stream});
 });
 await page.goto('http://localhost:4173/');
 await page.getByRole('button',{name:'SYNC',exact:true}).click();await page.getByText('Sound options',{exact:true}).click();await page.getByLabel('QUIET MODE',{exact:true}).check();
 await page.getByRole('button',{name:'PLAY TEST PING'}).click();await page.getByText('Played a one-second high tone.',{exact:false}).waitFor();assert.equal(await page.evaluate(()=>window.testPingHz),18000);
 await page.screenshot({path:'/downloads/soup-quiet-mode-mobile.png'});
 await page.getByRole('button',{name:'SYNC BOTH DEVICES'}).click();
 const retry=page.getByRole('button',{name:'RETRY WITH AUDIBLE SOUND'});await retry.waitFor();
 const quiet=await page.evaluate(()=>window.testBands.at(-1));
 assert.ok(quiet>=16900&&quiet<=19500,`Unexpected quiet peak: ${quiet}`);
 await retry.scrollIntoViewIfNeeded();await page.screenshot({path:'/downloads/soup-quiet-fallback-mobile.png'});
 await retry.click();assert.equal(await page.getByLabel('QUIET MODE',{exact:true}).isChecked(),false);
 await page.waitForFunction(()=>window.testBands.at(-1)<4000);
 console.log('PASS: 18 kHz ping, quiet handshake peak '+quiet+' Hz; no peer causes an explicit fallback; audible retry verified. No automatic audible tone.');
}finally{await browser.close();}
