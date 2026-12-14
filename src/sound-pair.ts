import { Assembly, makeFrames,chunkBytes,pairedChunkBytes } from './sound-protocol.ts';
import {noteFingerprint,type SoundCheckpoint} from './sound-checkpoint.ts';

type Hooks = {readyToPlay?:()=>Promise<void>;play:(text:string,fast?:boolean,audible?:boolean,turbo?:boolean,level?:number)=>Promise<void>;status:(text:string)=>void; progress:(dir:'send'|'receive',n:number,total:number)=>void; done:(text:string)=>void; fail:(msg:string)=>void; checkpoint?:(value:SoundCheckpoint)=>void;quality?:(verified:number,total:number)=>void};
const hex=(n:number)=>n.toString(16).padStart(4,'0');
export function pairSound(note:string,id:string,h:Hooks,random=Math.random,options:{resume?:SoundCheckpoint;quiet?:boolean;slow?:boolean;wireNote?:string;wireVersion?:3|4|5|6|7}={}) {
  const wire=options.wireNote??note, version=options.wireVersion??2;
  const size=version>=6?pairedChunkBytes:chunkBytes;
  const frames=wire?makeFrames(wire,id,size):[], outgoing=noteFingerprint(note), wireFingerprint=noteFingerprint(wire), resume=options.resume;
  const stageNames=['seek','wait-first','sending-first','wait-reply','sending-reply','wait-feedback','linger','done'] as const;
  let stage:typeof stageNames[number]='seek', peer='', lastAnswer=0, playing=false, stopped=false, isFirst=false, resuming=false, remoteFingerprint='';
  const audibleFlag=0x8000;
  let audible=options.quiet===false;
  const switchAudible=()=>{if(!audible){audible=true;h.status('Quiet data stalled. Switching this sync to audible…');}};
  let turn=0, firstPass=false, cleanIncoming=0, payloadLevel=9, pairingLevel=9, controlRetries=0, sameNote=false;
  let retryTimer:ReturnType<typeof setTimeout>|undefined;
  let timer:ReturnType<typeof setTimeout>|undefined, deadline:ReturnType<typeof setTimeout>|undefined;
  let received=new Assembly(size), incoming='';
  const receivedFrames=new Map<number,string>(),sent=new Set<number>(resume?.sent);
  function clear(){clearTimeout(timer);clearTimeout(deadline);clearTimeout(retryTimer);}
  function stop(){stopped=true;clear();}
  function fail(message:string){if(stopped)return;stop();h.fail(message);}
  function timeout(ms:number){clearTimeout(deadline);deadline=setTimeout(()=>fail('The other device stopped responding. No changes made.'),ms);}
  function checkpoint(){if(peer)h.checkpoint?.({id,peer,outgoing,quiet:!!options.quiet,slow:!!options.slow,role:isFirst?'first':'second',received:[...receivedFrames.values()],sent:[...sent],touched:Date.now()});}
  async function play(text:string,fast=false,turbo=false,level=12){const slot=turn;if(stopped)return;await h.readyToPlay?.();if(stopped||slot!==turn||playing)return;playing=true;try{await h.play(text,fast,audible,turbo,level);}finally{playing=false;}}
  const pause=(ms:number)=>new Promise<void>(yes=>setTimeout(yes,ms));
  const control=(kind:string,to=peer,a=frames.length,b=0)=>`SP${version}${kind}${id}${to}${hex(a)}${hex(b)}${wireFingerprint}`;
  async function send(first:boolean,from:number,to:number,repair=false){
    stage=first?'sending-first':'sending-reply';const slot=++turn;clearTimeout(deadline);clearTimeout(retryTimer);
    h.status(from===to&&resuming?'Checking which chunks the other device still needs…':audible&&options.quiet?'Sending audible data: keep devices close…':'Sending: keep devices close…');h.progress('send',sent.size,frames.length);
    await pause(850);
    const cleanReturn=version>=5&&!first&&!repair&&!audible&&cleanIncoming>=2;
    for(let i=from;i<to;i++){
      if(stopped||slot!==turn)return;
      await play(frames[i],!repair,cleanReturn,cleanReturn?Math.max(10,payloadLevel-2):payloadLevel);
      if(stopped||slot!==turn)return;
      sent.add(i);checkpoint();h.progress('send',sent.size,frames.length);
      // Keep the full guard before exchanging control, and throughout repairs.
      // Save airtime only between consecutive payloads on a proven clean turn.
      await pause(cleanReturn&&i+1<to?325:550);
    }
    if(stopped||slot!==turn)return;
    await play(control('E'));
    if(stopped||slot!==turn)return;
    stage='wait-feedback';h.status('Waiting for the other device to acknowledge…');timeout(45_000);
    const resend=()=>{retryTimer=setTimeout(async()=>{if(stopped||slot!==turn||stage!=='wait-feedback')return;try{await play(control('E'),false,false,Math.min(22,12+4*++controlRetries));if(!stopped&&slot===turn&&stage==='wait-feedback')resend();}catch{fail('Could not retry sound. No changes made.');}},12_000+random()*1600);};
    resend();
  }
  function seek(afterHello=false){timer=setTimeout(async()=>{
    if(stage!=='seek'||stopped)return;
    h.status('Waiting for a clear channel to pair…');
    try{if(afterHello)pairingLevel=Math.min(22,pairingLevel+4);await play(control(resume?'R':'H',resume?.peer??'000000'),false,false,pairingLevel);if(stage==='seek'&&!stopped)seek(true);}catch{fail('Could not play the pairing tone.');}
  },(afterHello?(resume?11_000:options.quiet?8500:4000):650)+random()*(afterHello?5300:3800));}
  function takeFrame(text:string,report:boolean){
    if(!text.startsWith(`SN2${peer}`)||text.slice(17,25)!==remoteFingerprint)return;
    const part=received.add(new TextEncoder().encode(text));if(!part)return;
    receivedFrames.set(parseInt(text.slice(9,13),16),text);
    if(part.text!==undefined)incoming=part.text;
    if(report){checkpoint();h.progress('receive',part.received,part.total);timeout(45_000);
      if(stage==='wait-reply'&&incoming&&version>=4){clearTimeout(deadline);deadline=setTimeout(()=>void confirmReply().catch(()=>fail('Could not finish sound sync. No changes made.')),9500);}
    }
  }
  function paired(from:string,fingerprint:string,first:boolean,retry:boolean,remoteTotal:number){
    turn++;
    const kept=peer===from?[...receivedFrames.values()]:resume?.peer===from?resume.received:[];
    peer=from;controlRetries=0;remoteFingerprint=fingerprint;isFirst=first;resuming=retry;
    incoming='';firstPass=false;cleanIncoming=0;received=new Assembly(size);receivedFrames.clear();
    for(const frame of kept)takeFrame(frame,false);
    h.progress('send',sent.size,frames.length);h.progress('receive',receivedFrames.size,remoteTotal);
    sameNote=version>=6&&fingerprint===outgoing;
    clearTimeout(timer);clearTimeout(retryTimer);checkpoint();h.status('Listening: waiting for the other device…');if(!options.quiet)timeout(45_000);
    else{clearTimeout(deadline);deadline=setTimeout(()=>fail('Quiet tones did not get a reply.'),15_000);}
  }
  function finish(){stage='done';stop();h.done(incoming);}
  async function confirmReply(){
    if(stage!=='wait-reply'||stopped)return;
    stage='linger';clearTimeout(deadline);h.status('Note verified. Confirming with the other device…');await pause(850);
    await play(control('A'));if(!stopped&&stage==='linger')deadline=setTimeout(finish,22_000);
  }
  async function receive(packet: Int8Array|Uint8Array){
    if(stopped||playing)return;
    const text=new TextDecoder().decode(packet);
    const c=text.startsWith(`SP${version}`)?text.slice(3).match(/^([HRYEQKADP])([0-9a-f]{6})([0-9a-f]{6})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{8})$/):null;
    if(c){
      const [,kind,from,to,firstField,lastField,fingerprint]=c,a=parseInt(firstField,16), field=parseInt(lastField,16), b=version>=5?field&~audibleFlag:field;
      const useAudible=version>=5&&!!(field&audibleFlag);
      if(from===id||a>6000||b>6000||resume&&from!==resume.peer)return;
      if((stage==='seek'&&kind==='H'&&!resume&&to==='000000')||(kind==='R'&&to===id&&((stage==='seek'&&!!resume)||from===peer))){
        const retry=kind==='R'||!!resume;
        if(retry&&peer===from&&Date.now()-lastAnswer<15_000)return;
        if(retry)lastAnswer=Date.now();
        paired(from,fingerprint,false,retry,a);stage='wait-first';
        const offer=turn;
        // No common wall clock is needed. Acknowledgement and quiet guards
        // define turn boundaries. Stagger crossed replies by stable device ID.
        await pause(id<from?4600:850);if(stopped||offer!==turn||stage!=='wait-first')return;
        await play(control('Y',peer,frames.length,resuming?1:0));
        if(stopped||offer!==turn)return;
        if(sameNote){stage='linger';clearTimeout(deadline);h.status('Already in sync. Confirming…');await pause(700);await play(control('D'));if(!stopped)deadline=setTimeout(finish,18_000);return;}
        if(id<from){isFirst=true;checkpoint();await send(true,0,resuming?0:frames.length);}
        return;
      }
      if(kind==='H'&&stage==='wait-first'&&!resuming&&from===peer&&to==='000000'&&!receivedFrames.size&&id>from){timeout(45_000);await pause(850);pairingLevel=Math.min(22,pairingLevel+4);await play(control('Y'),false,false,pairingLevel);return;}
      if(kind==='Y'&&to===id&&(stage==='seek'||(stage==='wait-first'&&from===peer&&!receivedFrames.size))){
        paired(from,fingerprint,id<from,b===1||resuming||!!resume,a);
        if(sameNote){stage='linger';clearTimeout(deadline);h.status('Already in sync. Confirming…');await pause(700);await play(control('D'));if(!stopped)deadline=setTimeout(finish,18_000);return;}
        if(isFirst)await send(true,0,resuming?0:frames.length);else stage='wait-first';
        return;
      }
      if(to!==id||from!==peer||fingerprint!==remoteFingerprint)return;
      if(kind==='Q'&&stage==='wait-feedback'&&a<b&&b<=frames.length){if(useAudible)switchAudible();payloadLevel=Math.min(24,payloadLevel+4);await send(isFirst,a,b,true);return;}
      if(kind==='P'&&version===7&&stage==='wait-feedback'){finish();return;}
      if(kind==='E'&&stage==='linger'){await pause(1050);await play(control(version===7&&!frames.length?'P':'A'));return;}
      if(kind==='E'&&(stage==='wait-first'||stage==='wait-reply')){
        const initial=stage==='wait-first';
        if(a&&!firstPass&&!resuming){firstPass=true;if(receivedFrames.size===a)cleanIncoming=a;h.quality?.(receivedFrames.size,a);}
        if(a&&!incoming){
          const start=Array.from({length:a},(_,i)=>i).find(i=>!receivedFrames.has(i));
          if(start===undefined)return fail('Some sound chunks could not be verified. No changes made.');
          let end=start+1;while(end<a&&!receivedFrames.has(end))end++;
          // Only the receiving side can request a switch. The audible repair
          // packet carries the mode and range together, at a safe turn boundary.
          if(version>=5&&options.quiet)switchAudible();
          timeout(45_000);await pause(850);await play(control('Q',peer,start,end|(version>=5&&audible?audibleFlag:0)));return;
        }
        h.progress('receive',a,a);clearTimeout(deadline);
        if(version===7&&!frames.length&&a&&incoming){
          stage='linger';h.status('Code verified. Confirming receipt…');
          await pause(850);await play(control('P'));await pause(1200);await play(control('P'),false,false,16);
          if(!stopped)finish();return;
        }
        if(initial){await pause(850);await play(control('K',peer,frames.length,version>=5&&audible?audibleFlag:0));if(!stopped)await send(false,0,resuming?0:frames.length);return;}
        await confirmReply();return;
      }
      if(kind==='K'&&stage==='wait-feedback'&&isFirst){if(useAudible)switchAudible();clearTimeout(retryTimer);stage='wait-reply';h.status('Listening: receiving the other note…');timeout(45_000);return;}
      if(kind==='D'&&version>=4&&stage==='linger'){finish();return;}
      if(kind==='A'&&stage==='wait-feedback'&&!isFirst){
        if(version>=4){stage='done';clear();await pause(850);await play(control('D'));}
        if(!stopped)finish();
      }
      return;
    }
    if(version>=4&&stage==='wait-feedback'&&isFirst&&text.startsWith(`SN2${peer}`)&&text.slice(17,25)===remoteFingerprint){clearTimeout(retryTimer);stage='wait-reply';h.status('Listening: receiving the other note…');}
    if(stage==='wait-first'||stage==='wait-reply')takeFrame(text,true);
  }
  function start(){h.status(resume?'Looking for the same device…':'Looking for another device…');if(options.quiet){deadline=setTimeout(()=>fail('Quiet tones did not pair. Retry with audible sound on both devices.'),25_000);}else timeout(45_000);seek();}
  return { start,stop,receive };
}
