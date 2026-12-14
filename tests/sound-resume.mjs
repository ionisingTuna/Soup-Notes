import assert from 'node:assert/strict';
import {pairSound} from '../src/sound-pair.ts';
const enc=new TextEncoder();const ids={A:'111111',B:'222222'};
const notes={A:'A lines '.repeat(23),B:'B lines '.repeat(23)};
const run=(reopen)=>new Promise((resolve,reject)=>{
 const pair={}, saved={}, result={}, events=[];let interrupted=false, after=false;
 function open(label,resume){
  const other=label==='A'?'B':'A';
  const p=pairSound(notes[label],ids[label],{
   async play(text){events.push({label,text,after});await new Promise(ok=>setTimeout(ok,25));setTimeout(()=>void pair[other]?.receive(enc.encode(text)).catch(reject),20);},
   status(){},progress(dir,n){if(!interrupted&&label===reopen&&dir==='receive'&&n===1){
    interrupted=true;p.stop();pair[label]=null;after=true;
    setTimeout(()=>open(label,structuredClone(saved[label])),1900);
   }},
   checkpoint(value){saved[label]=value;},done(text){result[label]=text;if(Object.keys(result).length===2){clearTimeout(limit);resolve({result,events});}},fail(msg){clearTimeout(limit);reject(new Error(`${label}: ${msg} ${JSON.stringify(events)}`));},
  },()=>label==='A'?.01:.8,{resume});pair[label]=p;p.start();
 }
 const limit=setTimeout(()=>reject(new Error(JSON.stringify(events))),28000);
 open('A');open('B');
});
await Promise.all((process.env.SOUP_SIDE?[process.env.SOUP_SIDE]:['A','B']).map(async who=>{
 const {result,events}=await run(who);assert.deepEqual(result,{A:notes.B,B:notes.A});
 const peer=who==='A'?'B':'A';
 const recovered=events.filter(e=>e.label===peer&&e.after&&e.text.startsWith('SN2')).map(e=>e.text.slice(9,13));
 assert.ok(recovered.includes('0001')||recovered.includes('0002'));
 assert.ok(!recovered.includes('0000'),'already verified chunk was resent');
 console.log('PASS: '+who+' closed after receiving chunk 1; same peer resumed and skipped verified chunk 1.');
}));

process.exit(0);
