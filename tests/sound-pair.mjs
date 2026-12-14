import assert from 'node:assert/strict';
import {pairSound} from '../src/sound-pair.ts';
const enc=new TextEncoder();
const aNote='A keeps a line.\nShared line\n[ ] Call home';const bNote='B keeps a line.\nShared line\n[x] Call home';
const sent=[];const received=[];
let left,right;
const exchange=(label,note,id,getPeer,noise)=>new Promise((resolve,reject)=>{
 const protocol=pairSound(note,id,{
   play(frame){sent.push([label,frame.slice(0,4)]);return new Promise(ok=>setTimeout(()=>{ok();setTimeout(()=>void getPeer().receive(enc.encode(frame)).catch(reject),30);},50));},
   status(){},progress(dir,n,t){if(n===t)received.push([label,dir,n]);},done:resolve,fail:msg=>reject(new Error(msg)),
 },()=>noise);
 if(label==='A')left=protocol;else right=protocol;
 protocol.start();
});
const [leftResult,rightResult]=await Promise.all([exchange('A',aNote,'1a1a1a',()=>right,.01),exchange('B',bNote,'2b2b2b',()=>left,.8)]);
assert.equal(leftResult,bNote);assert.equal(rightResult,aNote);assert.deepEqual(received.map(([id,dir])=>`${id}:${dir}`).sort(),['A:receive','A:receive','A:send','B:receive','B:receive','B:send']);
assert.equal(sent.filter(([,key])=>key==='SN21').length,1);assert.equal(sent.filter(([,key])=>key==='SN22').length,1);
console.log('PASS: one-button handshake, turn taking, complete exchange and both progress directions');
