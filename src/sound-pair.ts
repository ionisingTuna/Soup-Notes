import { Assembly, makeFrames } from './sound-protocol.ts';

type Frame = {text:string; sent?:number; incoming?:number};
type Hooks = {play:(text:string)=>Promise<void>;status:(text:string)=>void; progress:(dir:'send'|'receive',n:number,total:number)=>void; done:(text:string)=>void; fail:(msg:string)=>void};
const safeId=/^[0-9a-f]{6}$/;
export function pairSound(note:string,id:string,h:Hooks,random=Math.random) {
  const frames=note?makeFrames(note,id):[];
  const stageNames=['seek','wait-first','sending-first','wait-reply','sending-reply','wait-ack','done'] as const;
  let stage:typeof stageNames[number]='seek', peer='', playing=false, stopped=false;
  let timer:ReturnType<typeof setTimeout>|undefined, deadline:ReturnType<typeof setTimeout>|undefined;
  const received=new Assembly();
  let incoming='';
  function clear(){clearTimeout(timer);clearTimeout(deadline);}
  function stop(){stopped=true;clear();}
  function fail(message:string){if(stopped)return;stop();h.fail(message);}
  function timeout(ms:number){clearTimeout(deadline);deadline=setTimeout(()=>fail('The other device stopped responding. No changes made. Start Sync again on both devices.'),ms);}
  async function play(f:Frame){if(stopped)return;playing=true;try{await h.play(f.text);if(!stopped&&f.sent!==undefined)h.progress('send',f.sent,frames.length);}finally{playing=false;}}
  const pause=(ms:number)=>new Promise<void>(yes=>setTimeout(yes,ms));
  const control=(kind:string,to=peer)=>`SP1${kind}${id}${to}${frames.length.toString(16).padStart(4,'0')}`;
  async function send(first:boolean){
    stage=first?'sending-first':'sending-reply';
    clearTimeout(deadline);
    h.status('Sending your lines…');h.progress('send',0,frames.length);
    await pause(850);
    for(const [i,text] of frames.entries()){if(stopped)return;await play({text,sent:i+1});await pause(550);}
    if(stopped)return;
    // Switch to the receive state as soon as the end packet finishes.
    await play({text:control('E')});
    if(stopped)return;
    stage=first?'wait-reply':'wait-ack';
    h.status(first?'Receiving the other note…':'Waiting for confirmation…');timeout(35_000);
  }
  function seek(afterHello=false){timer=setTimeout(async()=>{
    if(stage!=='seek'||stopped)return;
    try{await play({text:control('H','000000')});if(stage==='seek'&&!stopped)seek(true);}catch{fail('Could not play the pairing tone.');}
  },(afterHello?5000:650)+random()*3800);}
  async function receive(packet: Int8Array|Uint8Array){
    if(stopped||playing)return;
    const text=new TextDecoder().decode(packet);
    const c=text.match(/^SP1([HYEA])([0-9a-f]{6})([0-9a-f]{6})([0-9a-f]{4})$/);
    if(c){
      const [,kind,from,to,count]=c;if(!safeId.test(from)||from===id||parseInt(count,16)>6000)return;
      if(kind==='H'&&stage==='seek'&&to==='000000'){
        peer=from;stage='wait-first';clearTimeout(timer);timeout(35_000);h.status('Paired. Receiving the other note…');
        await pause(850);await play({text:control('Y')});return;
      }
      if(kind==='Y'&&stage==='seek'&&to===id){peer=from;clearTimeout(timer);await send(true);return;}
      if(to!==id||from!==peer)return;
      if(kind==='E'&&(stage==='wait-first'||stage==='wait-reply')){
        const total=parseInt(count,16);
        if(total===0)incoming='';else if(!incoming||received.missing().length)return fail('Some sound chunks did not arrive. No changes made. Try Sync again or use text transfer.');
        h.progress('receive',total,total);
        if(stage==='wait-first'){await send(false);return;}
        stage='done';clear();await pause(850);await play({text:control('A')});if(!stopped){stop();h.done(incoming);}return;
      }
      if(kind==='A'&&stage==='wait-ack'){stage='done';stop();h.done(incoming);}
      return;
    }
    if((stage==='wait-first'||stage==='wait-reply')&&text.startsWith(`SN2${peer}`)){
      const part=received.add(packet);if(!part)return;
      h.progress('receive',part.received,part.total);timeout(35_000);
      if(part.text!==undefined)incoming=part.text;
    }
  }
  function start(){h.status('Looking for another device…');timeout(45_000);seek();}
  return { start,stop,receive };
}
