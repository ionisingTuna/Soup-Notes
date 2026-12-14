import assert from 'node:assert/strict';
import { mkdtemp,writeFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import ggwave from 'ggwave';
const temp=await mkdtemp(join(tmpdir(),'soup-sound-'));
const {makeFrames,Assembly}=await import('../src/sound-protocol.ts');
const text='Grüße aus Berlin. '+ 'ö'.repeat(21) + '€ test.\nBike needs oil.\nWorkshop starts Tuesday.';
const frames=makeFrames(text,'123abc');assert.equal(frames.length,2);
const packet=f=>new TextEncoder().encode(f);
const assembly=new Assembly();
assert.equal(assembly.add(packet(frames[0].slice(0,-1)+'!')),null);
assert.equal(assembly.add(packet(frames[1])).received,1);assert.deepEqual(assembly.missing(),[1]);
assert.equal(assembly.add(packet(frames[1])),null);
assert.equal(assembly.add(packet(makeFrames('A different session.','aabbcc')[0])),null);
assert.equal(assembly.add(packet(frames[0])).text,text);assert.deepEqual(assembly.missing(),[]);
const g=await ggwave({print:()=>{},printErr:()=>{}});
const params=g.getDefaultParameters(); params.sampleFormatOut=g.SampleFormat.GGWAVE_SAMPLE_FORMAT_I16; params.operatingMode=g.GGWAVE_OPERATING_MODE_TX;
const instance=g.init(params);
const silence=Buffer.alloc(48_000*2*2);
const gap=Buffer.alloc(48_000*2*0.6);
const encoded=frames.map(frame=>Buffer.from(new Uint8Array(g.encode(instance,frame,g.ProtocolId.GGWAVE_PROTOCOL_AUDIBLE_FAST,18))));
g.free(instance);
const body=Buffer.concat([silence,encoded[1],gap,encoded[0],silence]);
const wav=Buffer.alloc(44);wav.write('RIFF');wav.writeUInt32LE(36+body.length,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(48000,24);wav.writeUInt32LE(96000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(body.length,40);
const file=join(temp,'sound.wav');await writeFile(file,Buffer.concat([wav,body]));
const url=process.env.SOUP_URL ?? 'http://localhost:4173/';
const browser=await chromium.launch({channel:process.env.SOUP_CHROME || 'chrome',args:['--use-fake-device-for-media-stream',`--use-file-for-fake-audio-capture=${file}`]});
try {
 for(const local of ['Local phone A','Local phone B']){
 const ctx=await browser.newContext({permissions:['microphone']});const p=await ctx.newPage();await p.goto(url);await p.waitForFunction(()=>!!navigator.serviceWorker.controller);await p.getByRole('textbox',{name:'New line'}).fill(local);await p.getByRole('button',{name:'ADD',exact:true}).click();await ctx.setOffline(true);await p.reload();
 await p.getByRole('button',{name:'SYNC',exact:true}).click();await p.getByText('Sound options',{exact:true}).click();await p.getByRole('button',{name:'RECEIVE: USES MICROPHONE'}).click();
 const preview=p.getByRole('region',{name:'Preview imported lines'});await preview.waitFor({timeout:18000});assert.equal(await preview.locator('pre').textContent(),text);
 assert.equal(await p.locator('.lines li').count(),1);if(local==='Local phone A')await preview.screenshot({path:'/downloads/soup-sync-merge-preview.png'});await p.getByRole('button',{name:'MERGE NEW LINES'}).click();assert.equal(await p.locator('.lines li').count(),4);assert.equal((await p.locator('.line-text').allTextContents())[0],local);await p.getByText('RECEIVED 2 / 2 CHUNKS').waitFor();
 await p.getByRole('button',{name:'SEND: PLAYS SOUND'}).click();await p.getByText(/Finished playing/).waitFor({timeout:22000});await p.getByText(/SENT (2 \/ 2|3 \/ 3) CHUNKS/).waitFor();await p.getByText('RECEIVED 2 / 2 CHUNKS').waitFor();
 await p.getByLabel('Missing chunk numbers').fill('2');await p.getByRole('button',{name:'REPLAY THESE CHUNKS'}).click();await p.getByText('SENT 1 / 1 CHUNKS').waitFor({timeout:10000});
 if(local==='Local phone A')await p.locator('.transfer').screenshot({path:'/downloads/soup-two-way-progress.png'});await ctx.close();
 }
 console.log('PASS: offline worklet decodes a synthetic WAV through the browser microphone path, previews before applying, and completes sound playback');
} finally {await browser.close();await rm(temp,{recursive:true,force:true});}
