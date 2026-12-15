import {newPairCode,normalizePairCode,privatePair} from './private-pair';
import {compactDescription,expandDescription} from './lan-compact';
import {useEffect,useRef,useState} from 'react';
const prefix='SOUPLAN1:', zipped='SOUPLAN2:', slim='SOUPLAN3:';
const limit=360_000, step=8192;
async function encode(x:RTCSessionDescriptionInit){
 const compact=compactDescription(x);if(compact)return compact;
 const raw=JSON.stringify(x), plain=prefix+btoa(raw);
 if(!('CompressionStream' in globalThis))return plain;
 try{const data=new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());const short=zipped+btoa(String.fromCharCode(...data));return short.length<plain.length?short:plain;}catch{return plain;}
}
async function decode(raw:string,type:'offer'|'answer'):Promise<RTCSessionDescriptionInit>{
 const s=raw.trim();if(s.startsWith(slim)&&s.length<1800)return expandDescription(s,type);if((!s.startsWith(prefix)&&!s.startsWith(zipped))||s.length>32000)throw new Error('Invalid pairing code');
 let rawJson=atob(s.slice(prefix.length));
 if(s.startsWith(zipped)){
  const bytes=Uint8Array.from(rawJson,c=>c.charCodeAt(0)),reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const dec=new TextDecoder('utf-8',{fatal:true});let n=0;rawJson='';
  try{while(true){const r=await reader.read();if(r.done)break;n+=r.value.length;if(n>32000)throw new Error('Pairing code too large');rawJson+=dec.decode(r.value,{stream:true});}rawJson+=dec.decode();}finally{await reader.cancel().catch(()=>{});}
 }
 const d=JSON.parse(rawJson);if(d?.type!==type||typeof d.sdp!=='string'||!d.sdp.includes('a=fingerprint:')||!d.sdp.includes('m=application'))throw new Error('Invalid pairing code');
 return {type,sdp:d.sdp};
}
async function gather(pc:RTCPeerConnection){
 if(pc.iceGatheringState==='complete')return;
 await new Promise<void>(yes=>{const done=()=>{clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',check);yes();};const check=()=>{if(pc.iceGatheringState==='complete')done();};const timer=setTimeout(done,4000);pc.addEventListener('icegatheringstatechange',check);});
}

export default function LanSync({note,meta,complete,undo}:{note:string;meta?:string;complete:(note:string)=>string;undo:()=>boolean}){
 const peer=useRef<RTCPeerConnection|null>(null),timer=useRef<number|undefined>(undefined),pairing=useRef<AbortController|null>(null);
 const [mode,setMode]=useState<'idle'|'offer'|'answer'|'linked'>('idle'),[input,setInput]=useState(''),[code,setCode]=useState(''),[status,setStatus]=useState(''),[busy,setBusy]=useState(false),[progress,setProgress]=useState({n:0,total:0});
 function clear(){clearTimeout(timer.current);pairing.current?.abort();pairing.current=null;const pc=peer.current;peer.current=null;pc?.close();}
 useEffect(()=>clear,[]);
 function connect(channel:RTCDataChannel,pc:RTCPeerConnection){
  const encoder=new TextEncoder(),plainBytes=encoder.encode(note),metaBytes=meta===undefined?undefined:encoder.encode(meta);
  const parts:Uint8Array<ArrayBuffer>[]=[];
  let expected=-1,received=0,remote='',remoteDone=false,ack=false,finished=false,peerV=0,opened=false,sent=false;
  channel.binaryType='arraybuffer';
  function fail(msg:string){if(peer.current===pc)reset(msg);}
  function maybeSend(){if(sent||!opened||!peerV)return;sent=true;const outgoing=peerV===3&&metaBytes?metaBytes:plainBytes;for(let i=0;i<outgoing.length;i+=step)channel.send(outgoing.slice(i,i+step));channel.send('end');}
  function done(){if(finished||!remoteDone||!ack)return;finished=true;clearTimeout(timer.current);setStatus(remote?complete(remote):'Local sync finished. No incoming lines.');}
  channel.onopen=()=>{if(peer.current!==pc)return;clearTimeout(timer.current);timer.current=window.setTimeout(()=>{if(!finished)fail('Local transfer timed out. No changes made.');},30000);try{setMode('linked');setCode('');setInput('');setBusy(false);setStatus('Direct connection open. Exchanging notes…');channel.send(JSON.stringify({size:plainBytes.length,...(metaBytes&&metaBytes.length<=limit?{v:3,metaSize:metaBytes.length}:{})}));opened=true;maybeSend();}catch{fail('Could not send the note. No changes made.');}};
  channel.onclose=()=>{if(!finished)fail('Local connection closed before confirmation. No changes made.');};
  channel.onerror=()=>{if(!finished)fail('Local transfer failed. No changes made.');};
  channel.onmessage=({data})=>{if(finished||peer.current!==pc)return;try{
   if(data==='ack'){ack=true;done();return;}
   if(data==='end'&&expected>=0&&received===expected&&!remoteDone){const joined=new Uint8Array(received);let at=0;for(const part of parts){joined.set(part,at);at+=part.length;}remote=new TextDecoder('utf-8',{fatal:true}).decode(joined);remoteDone=true;channel.send('ack');done();return;}
   if(typeof data==='string'&&expected<0){const {size,v,metaSize}=JSON.parse(data);if(!Number.isInteger(size)||size<0||size>limit||v!==3||!metaBytes||metaBytes.length>limit)throw new Error('Incompatible metadata');peerV=3;expected=metaSize;if(!Number.isInteger(expected)||expected<0||expected>limit)throw new Error('Invalid metadata size');setProgress({n:0,total:expected});maybeSend();return;}
   if(data instanceof ArrayBuffer&&expected>=0&&!remoteDone&&data.byteLength>0&&data.byteLength<=step&&received+data.byteLength<=expected){parts.push(new Uint8Array(data));received+=data.byteLength;setProgress({n:received,total:expected});return;}
   throw new Error('Invalid packet');
  }catch{fail('Invalid transfer data. No changes made.');}};
 }
 function reset(message:string){clear();setMode('idle');setCode('');setInput('');setBusy(false);setStatus(message);}
 function create(){
  clear();setProgress({n:0,total:0});
  const pc=new RTCPeerConnection({iceServers:[],iceTransportPolicy:'all'}), controller=new AbortController();
  peer.current=pc;pairing.current=controller;
  return {pc,controller};
 }
 async function pair(kind:'offer'|'answer'){
  const room=kind==='offer'?newPairCode():normalizePairCode(input);
  if(!room){setStatus('Enter the full pairing code from the first device.');return;}
  const {pc,controller}=create(),signal=controller.signal;
  const timeout=(message:string,ms:number)=>{clearTimeout(timer.current);timer.current=window.setTimeout(()=>{if(peer.current===pc)reset(message);},ms);};
  setBusy(true);setMode(kind);setCode('');setStatus(kind==='offer'?'Preparing a private pairing code…':'Finding the first device…');
  timeout('Pairing expired. Start again on both devices.',240_000);
  try{
   const roomApi=await privatePair(room);
   if(kind==='offer'){
    connect(pc.createDataChannel('soup-notes'),pc);await pc.setLocalDescription(await pc.createOffer());await gather(pc);
    await roomApi.send('offer',await encode(pc.localDescription!.toJSON()),signal);
    if(signal.aborted)return;setCode(room);setStatus('Enter this code on the other device.');
    let reply:string|undefined;
    while(!signal.aborted&&!reply){await new Promise(resolve=>setTimeout(resolve,2500));if(!signal.aborted)reply=await roomApi.receive('answer',signal);}
    if(!reply||signal.aborted)return;
    setStatus('Pairing confirmed. Connecting directly over Wi-Fi…');
    timeout('Could not connect directly. Check both devices are on the same Wi-Fi or hotspot and that it allows device-to-device traffic.',20_000);
    await pc.setRemoteDescription(await decode(reply,'answer'));
   }else{
    const first=await roomApi.receive('offer',signal);
    if(!first){reset('Code not found or expired. Check the code or start again on the first device.');return;}
    pc.ondatachannel=e=>connect(e.channel,pc);await pc.setRemoteDescription(await decode(first,'offer'));await pc.setLocalDescription(await pc.createAnswer());await gather(pc);
    await roomApi.send('answer',await encode(pc.localDescription!.toJSON()),signal);
    if(signal.aborted||pc.connectionState==='connected')return;
    setStatus('Pairing confirmed. Connecting directly over Wi-Fi…');
    timeout('Could not connect directly. Check both devices are on the same Wi-Fi or hotspot and that it allows device-to-device traffic.',20_000);
   }
  }catch{if(!signal.aborted&&peer.current===pc)reset('Could not pair. Check your internet connection and pairing code, then try again.');}
 }
 return <section className="camera-sync" aria-label="Local Wi-Fi Sync">
 <p>Put both devices on the same Wi-Fi or hotspot. Internet is needed briefly to pair. Cloudflare passes the encrypted pairing details; your note goes directly between the devices and is never relayed.</p>
 {mode==='idle'&&<div className="row wrap"><button onClick={()=>void pair('offer')} disabled={typeof RTCPeerConnection==='undefined'}>START ON THIS DEVICE</button><button className="secondary" onClick={()=>{setMode('answer');setStatus('Enter the code shown on the first device.');}}>JOIN FROM THIS DEVICE</button></div>}
 {mode==='offer'&&code&&<div className="box compact"><p className="meta">PAIRING CODE · EXPIRES IN 4 MINUTES</p><p><output aria-label="Pairing code" style={{overflowWrap:'anywhere'}}>{code}</output></p><button className="secondary" onClick={()=>void navigator.clipboard?.writeText(code).then(()=>setStatus('Pairing code copied.'),()=>setStatus('Select and copy the code above.'))}>COPY CODE</button><p className="meta">Only share it with the device you want to sync.</p></div>}
 {mode==='answer'&&!busy&&<form onSubmit={e=>{e.preventDefault();void pair('answer');}}><label>PAIRING CODE <input aria-label="Pairing code" value={input} onChange={e=>setInput(e.target.value)} autoComplete="off" spellCheck={false} maxLength={36}/></label><button type="submit">CONNECT</button></form>}
 {mode==='linked'&&progress.total>0&&<><progress aria-label="Incoming Wi-Fi transfer" max={progress.total} value={progress.n}/><p className="meta">Received {progress.n}/{progress.total} bytes.</p></>}
 {mode!=='idle'&&<button className="secondary" onClick={()=>reset('Connection closed.')}>{mode==='linked'?'CLOSE CONNECTION':'CANCEL'}</button>}
 {status&&<p className="notice" role="status">{status}{status.startsWith('Synced:')&&<> <button className="secondary" onClick={()=>setStatus(undo()?'Sync merge undone.':'The note changed since sync. Use the note’s Undo controls if needed.')}>UNDO SYNC</button></>}</p>}
 </section>;
}
