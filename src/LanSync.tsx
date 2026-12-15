import QRCode from 'qrcode';
import {cleanName,freshNonce,pairedIdentity,readPairSettings,validName,writePairSettings,type PairedDevice,type PairSettings} from './paired-devices';
import {newPairCode,normalizePairCode,privatePair,repeatPair} from './private-pair';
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
 const [settings,setSettings]=useState<PairSettings>({name:'',devices:[]}),[loaded,setLoaded]=useState(false),[name,setName]=useState(''),[named,setNamed]=useState(false),[selected,setSelected]=useState(''),[minutes,setMinutes]=useState(15),[ready,setReady]=useState(false),[addDevice,setAddDevice]=useState(false),[waiting,setWaiting]=useState(false);
 const saved=useRef(settings),latest=useRef({note,meta,complete});latest.current={note,meta,complete};
 const changes=useRef<BroadcastChannel|null>(null);
 const connectedDevice=useRef<string|undefined>(undefined);
 const allow=useRef<(()=>void)|null>(null),used=useRef(new Map<string,number>());
 const video=useRef<HTMLVideoElement>(null),camera=useRef<AbortController|null>(null);
 const [qr,setQR]=useState(''),[scanning,setScanning]=useState(false);
 const qrPrefix='SOUPPAIR1:';
 function stopCamera(){camera.current?.abort();camera.current=null;setScanning(false);}
 async function scanPair(){
  stopCamera();const controller=new AbortController();camera.current=controller;setScanning(true);
  const signal=controller.signal;let stream:MediaStream|undefined;
  try{
   const scanner=(await import('./qr-scan')).qrScanner(false);
   stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'}}});
   if(signal.aborted||!video.current)return;
   const view=video.current;view.srcObject=stream;signal.addEventListener('abort',()=>stream?.getTracks().forEach(t=>t.stop()),{once:true});await view.play();
   while(!signal.aborted){
    const {found}=await scanner(view);
    if(signal.aborted)return;
    if(found?.startsWith(qrPrefix)&&normalizePairCode(found.slice(qrPrefix.length))){
     setInput(found.slice(qrPrefix.length));setStatus('Pairing code scanned. Tap Connect to confirm.');stopCamera();return;
    }
    await new Promise(resolve=>setTimeout(resolve,210));
   }
  }catch{if(!signal.aborted){stopCamera();setStatus('Could not scan the code. You can type it instead.');}}
  finally{stream?.getTracks().forEach(t=>t.stop());}
 }
 async function toggleQR(){
  if(qr){setQR('');return;}
  try{setQR(await QRCode.toDataURL(qrPrefix+code,{width:320,margin:4,errorCorrectionLevel:'M'}));}catch{setStatus('Could not show the QR. Use the pairing code instead.');}
 }
 const peer=useRef<RTCPeerConnection|null>(null),timer=useRef<number|undefined>(undefined),pairing=useRef<AbortController|null>(null);
 const [mode,setMode]=useState<'idle'|'offer'|'answer'|'linked'>('idle'),[input,setInput]=useState(''),[code,setCode]=useState(''),[status,setStatus]=useState(''),[busy,setBusy]=useState(false),[progress,setProgress]=useState({n:0,total:0});
 function clear(){stopCamera();setQR('');allow.current=null;connectedDevice.current=undefined;clearTimeout(timer.current);pairing.current?.abort();pairing.current=null;const pc=peer.current;peer.current=null;pc?.close();}
 useEffect(()=>clear,[]);
 useEffect(()=>{let active=true;void readPairSettings().then(value=>{if(!active)return;saved.current=value;setSettings(value);setName(value.name);setNamed(!!value.name);setSelected(value.devices.length===1?value.devices[0].id:'');setMinutes(value.auto?.minutes??15);setLoaded(true);}).catch(()=>{if(active)setStatus('Could not open saved devices. Reload to try again.');});return()=>{active=false;};},[]);
 useEffect(()=>{
  const updates=new BroadcastChannel('soup-paired-devices');changes.current=updates;
  updates.onmessage=()=>void readPairSettings().then(value=>{
   saved.current=value;setSettings(value);setName(value.name);setNamed(!!value.name);
   if(connectedDevice.current&&!value.devices.some(d=>d.id===connectedDevice.current))reset('Device removed. Connection closed.');
  }).catch(()=>reset('Could not verify saved devices. Connection closed.'));
  return()=>{updates.close();changes.current=null;};
 },[]);
 async function persist(update:(value:PairSettings)=>PairSettings){
  const write=async()=>{const value=update(await readPairSettings());await writePairSettings(value);saved.current=value;setSettings(value);changes.current?.postMessage(null);};
  if(navigator.locks)await navigator.locks.request('soup-paired-device-update',write);else await write();
 }

 async function saveName(){const value=cleanName(name);if(!value)return;try{await persist(current=>({...current,name:value}));setNamed(true);}catch{setStatus('Device name could not be saved.');}}

 function connect(channel:RTCDataChannel,pc:RTCPeerConnection,role:'offer'|'answer',device?:PairedDevice,approved=false){
  let outgoing:Uint8Array<ArrayBuffer>|undefined;
  const parts:Uint8Array<ArrayBuffer>[]=[];
  let expected=-1,received=0,remote='',remoteDone=false,ack=false,finished=false,sent=false,authorized=false,localOK=false,peerOK=false,identifying=false;
  const nonce=freshNonce(),encoder=new TextEncoder();
  channel.binaryType='arraybuffer';
  function fail(msg:string){if(peer.current===pc)reset(msg);}
  function begin(){
   if(!authorized||!localOK||!peerOK||outgoing||peer.current!==pc)return;
   outgoing=encoder.encode(latest.current.meta??'');
   if(outgoing.length>limit){fail('This note is too large to sync. No changes made.');return;}
   send(JSON.stringify({v:4,size:outgoing.length}));
   setReady(false);setStatus('Exchanging notes directly…');
   clearTimeout(timer.current);timer.current=window.setTimeout(()=>{if(!finished)fail('Local transfer timed out. No changes made.');},30000);
   maybeSend();
  }
  function send(value:string|ArrayBuffer){try{if(typeof value==='string')channel.send(value);else channel.send(value);}catch{fail('Could not send data. No changes made.');}}
  function maybeSend(){if(sent||!outgoing||expected<0)return;sent=true;for(let i=0;i<outgoing.length;i+=step)send(outgoing.slice(i,i+step).buffer);send('end');}
  function consent(){if(localOK||peer.current!==pc)return;localOK=true;send('ready');begin();}
  function done(){if(finished||!remoteDone||!ack)return;finished=true;clearTimeout(timer.current);setStatus(latest.current.complete(remote));}
  channel.onopen=()=>{
   if(peer.current!==pc)return;clearTimeout(timer.current);timer.current=window.setTimeout(()=>{if(!finished)fail('Connection expired. No new changes made.');},120000);
   setMode('linked');setCode('');setQR('');setInput('');setBusy(false);setAddDevice(false);
   setStatus('Checking the other device…');
   send(JSON.stringify({device:saved.current.name,nonce}));
  };
  channel.onclose=()=>{if(!finished)fail('Local connection closed. No new changes made.');};
  channel.onerror=()=>{if(!finished)fail('Local transfer failed. No changes made.');};
  channel.onmessage=async({data})=>{if(finished||peer.current!==pc)return;try{
   if(data==='ready'){peerOK=true;begin();return;}
   if(!authorized){
    if(identifying||typeof data!=='string'||data.length>256)throw new Error('Invalid device');
    identifying=true;const remoteDevice=JSON.parse(data);
    if(!validName(remoteDevice.device)||!/^[a-f0-9]{64}$/.test(remoteDevice.nonce))throw new Error('Invalid device');
    const identity=device??await pairedIdentity(role==='offer'?nonce:remoteDevice.nonce,role==='answer'?nonce:remoteDevice.nonce);
    if(peer.current!==pc)return;
    const current=await readPairSettings();
    if(device&&!current.devices.some(d=>d.id===device.id&&d.secret===device.secret))throw new Error('Device removed');
    const known={...identity,role:device?.role??role,name:remoteDevice.device};
    if(!device||device.name!==known.name)await persist(latest=>{if(device&&!latest.devices.some(d=>d.id===known.id))throw new Error('Device removed');return {...latest,devices:[...latest.devices.filter(d=>d.id!==known.id),known]};});
    if(peer.current!==pc)return;
    setSelected(current.devices.some(d=>d.id!==known.id)?'':known.id);authorized=true;
    if(!device||approved){consent();}else{allow.current=consent;setReady(true);setStatus(`Connected to ${known.name}. Tap Sync notes to approve this transfer.`);}
    return;
   }
   if(!outgoing)throw new Error('Transfer not approved');
   if(data==='ack'){ack=true;done();return;}
   if(data==='end'&&expected>=0&&received===expected&&!remoteDone){const joined=new Uint8Array(received);let at=0;for(const part of parts){joined.set(part,at);at+=part.length;}remote=new TextDecoder('utf-8',{fatal:true}).decode(joined);remoteDone=true;send('ack');done();return;}
   if(typeof data==='string'&&expected<0){const {size,v}=JSON.parse(data);if(!Number.isInteger(size)||size<0||size>limit||v!==4)throw new Error('Invalid size');expected=size;setProgress({n:0,total:expected});maybeSend();return;}
   if(data instanceof ArrayBuffer&&expected>=0&&!remoteDone&&data.byteLength>0&&data.byteLength<=step&&received+data.byteLength<=expected){parts.push(new Uint8Array(data));received+=data.byteLength;setProgress({n:received,total:expected});return;}
   throw new Error('Invalid packet');
  }catch{fail('Could not verify the other device or transfer data. No changes made.');}};
 }
 function reset(message:string){clear();setMode('idle');setCode('');setInput('');setBusy(false);setReady(false);setWaiting(false);setStatus(message);}
 function create(){
  clear();setProgress({n:0,total:0});
  const pc=new RTCPeerConnection({iceServers:[],iceTransportPolicy:'all'}), controller=new AbortController();
  peer.current=pc;pairing.current=controller;
  return {pc,controller};
 }
 async function pair(kind:'offer'|'answer',device?:PairedDevice,invited?:string,approved=false){
  if(!saved.current.name)return;
  const room=kind==='offer'?newPairCode():normalizePairCode(invited??input);
  if(!room){setStatus('Enter the full pairing code from the first device.');return;}
  const {pc,controller}=create(),signal=controller.signal;connectedDevice.current=device?.id;
  const timeout=(message:string,ms:number)=>{clearTimeout(timer.current);timer.current=window.setTimeout(()=>{if(peer.current===pc)reset(message);},ms);};
  setBusy(true);setMode(kind);setCode('');setStatus(kind==='offer'?'Preparing a private pairing code…':'Finding the first device…');
  setWaiting(false);timeout('Pairing expired. Start again on both devices.',240_000);
  try{
   if(device&&!(await readPairSettings()).devices.some(d=>d.id===device.id&&d.secret===device.secret)){reset('Device removed. Pair again with a new code.');return;}
   if(signal.aborted)return;const roomApi=await privatePair(room);
   if(kind==='offer'){
    connect(pc.createDataChannel('soup-notes'),pc,kind,device,approved);await pc.setLocalDescription(await pc.createOffer());await gather(pc);
    await roomApi.send('offer',await encode(pc.localDescription!.toJSON()),signal);
    if(signal.aborted)return;
    if(device){const inbox=await repeatPair(device.secret,device.role);await inbox.send('invite',JSON.stringify({room,expires:Date.now()+235_000}),signal);setStatus(`Waiting for ${device.name} to connect…`);}
    else{setCode(room);setStatus('Enter this code on the other device.');}
    let reply:string|undefined;
    while(!signal.aborted&&!reply){await new Promise(resolve=>setTimeout(resolve,2500));if(!signal.aborted)reply=await roomApi.receive('answer',signal);}
    if(!reply||signal.aborted)return;
    setStatus('Pairing confirmed. Connecting directly over Wi-Fi…');
    timeout('Could not connect directly. Check both devices are on the same Wi-Fi or hotspot and that it allows device-to-device traffic.',20_000);
    await pc.setRemoteDescription(await decode(reply,'answer'));
   }else{
    const first=await roomApi.receive('offer',signal);
    if(!first){reset('Code not found or expired. Check the code or start again on the first device.');return;}
    pc.ondatachannel=e=>connect(e.channel,pc,kind,device,approved);await pc.setRemoteDescription(await decode(first,'offer'));await pc.setLocalDescription(await pc.createAnswer());await gather(pc);
    await roomApi.send('answer',await encode(pc.localDescription!.toJSON()),signal);
    if(signal.aborted||pc.connectionState==='connected')return;
    setStatus('Pairing confirmed. Connecting directly over Wi-Fi…');
    timeout('Could not connect directly. Check both devices are on the same Wi-Fi or hotspot and that it allows device-to-device traffic.',20_000);
   }
  }catch{if(!signal.aborted&&peer.current===pc)reset('Could not pair. Check your internet connection and pairing code, then try again.');}
 }
 async function checkInvite(device:PairedDevice,signal:AbortSignal,silent=false,approved=false){
  if(peer.current||!saved.current.devices.some(p=>p.id===device.id))return false;
  try{
   const inbox=await repeatPair(device.secret,device.role==='offer'?'answer':'offer');
   const raw=await inbox.receive('invite',signal);
   if(signal.aborted||peer.current||!saved.current.devices.some(p=>p.id===device.id))return;
   const invite=raw?JSON.parse(raw):null,room=typeof invite?.room==='string'?normalizePairCode(invite.room):'',now=Date.now();
   for(const [code,expires] of used.current)if(expires<=now)used.current.delete(code);
   if(!room||!Number.isSafeInteger(invite?.expires)||invite.expires<=now||invite.expires>now+250_000||used.current.has(room)){
    if(!silent)setStatus(`No new request from ${device.name}. Start a connection on that device first.`);return;
   }
   used.current.set(room,invite.expires);await pair('answer',device,room,approved);return true;
  }catch{if(!signal.aborted&&!silent)setStatus('Could not check for a connection.');}
 }
 useEffect(()=>{
  const auto=settings.auto;if(!auto||mode!=='idle'||waiting)return;
  const device=settings.devices.find(d=>d.id===auto.id);if(device?.role!=='answer')return;
  const controller=new AbortController();
  const timer=window.setInterval(()=>{if(!document.hidden&&navigator.onLine)void checkInvite(device,controller.signal,true);},auto.minutes*60_000);
  return()=>{controller.abort();clearInterval(timer);};
 },[settings,mode,waiting]);
 const chosen=settings.devices.find(d=>d.id===selected);
 async function syncChosen(){
  if(!chosen||peer.current||waiting)return;
  // Stable roles for this pair avoid crossed connection attempts on simultaneous taps.
  if(chosen.role==='offer'){void pair('offer',chosen,undefined,true);return;}
  const ctl=new AbortController();pairing.current=ctl;setWaiting(true);setStatus(`Waiting for ${chosen.name}. Tap Sync there too.`);
  const deadline=Date.now()+60_000;
  while(!ctl.signal.aborted&&Date.now()<deadline){
   if(await checkInvite(chosen,ctl.signal,true,true))return;
   await new Promise(resolve=>setTimeout(resolve,2500));
  }
  if(!ctl.signal.aborted)reset('No connection request arrived. Try Sync on both devices again.');
 }

 async function forget(device:PairedDevice){
  try{await persist(current=>({...current,devices:current.devices.filter(d=>d.id!==device.id),auto:current.auto?.id===device.id?undefined:current.auto}));setSelected('');setStatus(`${device.name} removed on this device. Pair again with a new code to reconnect.`);}catch{setStatus('Could not remove the device.');}
 }
 async function automation(enabled:boolean){
  if(!chosen)return;
  try{await persist(current=>({...current,auto:enabled&&current.devices.some(d=>d.id===chosen.id)?{id:chosen.id,minutes:Math.round(Math.min(60,Math.max(1,minutes||15)))}:undefined}));}catch{setStatus('Could not save the reconnect setting.');}
 }
 return <section className="camera-sync" aria-label="Local Wi-Fi Sync">
 <p>Same Wi-Fi or hotspot. Internet for pairing only. Notes travel directly.</p>
 {loaded&&!named&&<form onSubmit={e=>{e.preventDefault();void saveName();}}><label>DEVICE NAME <input value={name} onChange={e=>setName(e.target.value)} maxLength={32} required placeholder="e.g. My phone"/></label><button type="submit">SAVE NAME</button></form>}
 {named&&mode==='idle'&&<><p className="meta">THIS DEVICE: {settings.name} <button className="secondary" onClick={()=>setNamed(false)}>RENAME</button></p>
 {settings.devices.length>0&&<div className="paired-devices"><label>PAIRED DEVICES <select aria-label="Paired devices" value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Choose a device</option>{settings.devices.map(d=><option value={d.id} key={d.id}>{d.name}</option>)}</select></label>
 {chosen&&<><div className="row wrap small"><button onClick={()=>void syncChosen()} disabled={waiting}>SYNC</button>{waiting?<button className="secondary" onClick={()=>reset('Connection cancelled.')}>CANCEL</button>:<button className="secondary" onClick={()=>void forget(chosen)}>FORGET DEVICE</button>}</div>
 {chosen.role==='answer'&&<details><summary>Reconnect automatically</summary><p>Checks this device’s requests while this app is visible and online. Notes still require approval on both sides. A request expires after four minutes.</p><label>Minutes between checks <input type="number" min={1} max={60} value={minutes} onChange={e=>setMinutes(Number(e.target.value))}/></label><button className="secondary" onClick={()=>void automation(true)}>{settings.auto?.id===chosen.id?'SAVE INTERVAL':'TURN ON'}</button>{settings.auto&&<button className="secondary" onClick={()=>void automation(false)}>TURN OFF</button>}</details>}</>}
 </div>}
 {!addDevice&&<button className={settings.devices.length?'secondary':''} onClick={()=>setAddDevice(true)}>{settings.devices.length?'PAIR ANOTHER DEVICE':'SYNC'}</button>}
 {addDevice&&<div className="pair-actions"><button onClick={()=>void pair('offer')} disabled={typeof RTCPeerConnection==='undefined'}>CREATE PAIRING CODE</button><button className="secondary" onClick={()=>{setMode('answer');setStatus('Enter the code shown on the first device.');}}>ENTER PAIRING CODE</button></div>}</>}
 {mode==='offer'&&code&&<div className="box compact"><p className="meta">PAIRING CODE · EXPIRES IN 4 MINUTES</p><p><output aria-label="Pairing code" style={{overflowWrap:'anywhere'}}>{code}</output></p><button className="secondary" onClick={()=>void navigator.clipboard?.writeText(code).then(()=>setStatus('Pairing code copied.'),()=>setStatus('Select and copy the code above.'))}>COPY CODE</button><button type="button" className="secondary" onClick={()=>void toggleQR()}>{qr?'HIDE QR':'SHOW QR'}</button>{qr&&<figure><img src={qr} alt="Temporary Wi-Fi pairing QR" width="320" height="320"/></figure>}<p className="meta">Only share the code or QR with the device you want to sync.</p></div>}
 {mode==='answer'&&!busy&&<form onSubmit={e=>{e.preventDefault();void pair('answer');}}><label>PAIRING CODE <input aria-label="Pairing code" value={input} onChange={e=>setInput(e.target.value)} autoComplete="off" spellCheck={false} maxLength={36}/></label><button type="submit">CONNECT</button>{typeof navigator.mediaDevices?.getUserMedia==='function'&&<button type="button" className="secondary" onClick={()=>scanning?stopCamera():void scanPair()}>{scanning?'STOP SCAN':'SCAN PAIRING QR'}</button>}<video ref={video} className="local-preview" autoPlay muted playsInline hidden={!scanning}/></form>}
 {mode==='linked'&&ready&&<button onClick={()=>allow.current?.()}>SYNC NOTES</button>}
 {mode==='linked'&&progress.total>0&&<><progress aria-label="Incoming Wi-Fi transfer" max={progress.total} value={progress.n}/><p className="meta">Received {progress.n}/{progress.total} bytes.</p></>}
 {mode!=='idle'&&<button className="secondary" onClick={()=>reset('Connection closed.')}>{mode==='linked'?'CLOSE CONNECTION':'CANCEL'}</button>}
 {status&&<p className="notice" role="status">{status}{status.startsWith('Synced:')&&<> <button className="secondary" onClick={()=>setStatus(undo()?'Sync merge undone.':'The note changed since sync. Use the note’s Undo controls if needed.')}>UNDO SYNC</button></>}</p>}
 </section>;
}
