import { useEffect,useRef,useState } from 'react';
import QRCode from 'qrcode';
import { sendSound,receiveSound,testPing } from './sound';
import { Assembly, chunkBytes, makeFrames } from './sound-protocol';

export function Transfer({note,preview,download}:{note:string;preview:(text:string)=>void;download:()=>void}) {
  const sent=useRef<{note:string;frames:string[]}|null>(null);
  const assembly=useRef(new Assembly());
  const [missing,setMissing]=useState<number[]>([]);
  const [replay,setReplay]=useState('');
  const [lastSend,setLastSend]=useState('');
  const [slow,setSlow]=useState(false);
  const [status,setStatus]=useState('');
  const [active,setActive]=useState(false);
  const [progress,setProgress]=useState<{count:number;total:number;mode:'send'|'receive'}|null>(null);
  const [qr,setQr]=useState<{note:string;url:string}|null>(null);
  const [paste,setPaste]=useState('');
  const current=useRef<{stop:()=>void;ready:Promise<void>}|null>(null);
  const bytes=new TextEncoder().encode(note).length;
  const seconds=Math.ceil(bytes/chunkBytes)*(slow?12:8);
  const estimate=seconds<60?`about ${seconds} sec`:`about ${Math.ceil(seconds/60)} min`;
  useEffect(()=>{
    function stopOnHide(){
      if(!document.hidden || !current.current)return;
      current.current.stop();current.current=null;setActive(false);setStatus('Sound stopped when the app was hidden.');
    }
    document.addEventListener('visibilitychange',stopOnHide);
    return ()=>{document.removeEventListener('visibilitychange',stopOnHide);current.current?.stop();};
  },[]);
  function stop(){current.current?.stop();current.current=null;setActive(false);setStatus('Sound stopped.');}
  function audio(mode:'send'|'receive',repair=false) {
    if(current.current)return;
    setProgress(null);setActive(true);setStatus(mode==='send'?'Playing audible tones. Keep devices close.':'Waiting for microphone permission.');
    try {
      const update=(count:number,total:number)=>setProgress({count,total,mode});
      const failed=()=>{current.current=null;setActive(false);setStatus('Sound stopped before it finished. Try again or use text transfer.');};
      let frames:string[]=[];
      if(mode==='send'){
        if(repair){
          const saved=sent.current;
          const numbers=[...new Set(replay.split(',').map(s=>Number(s.trim())))];
          if(!saved||saved.note!==note||!numbers.length||numbers.some(n=>!Number.isInteger(n)||n<1||n>saved.frames.length))throw new Error('Invalid repair selection');
          frames=numbers.map(n=>saved.frames[n-1]);
        } else {frames=makeFrames(note);sent.current={note,frames};setLastSend(note);setReplay('');}
      } else if(!repair){assembly.current=new Assembly();setMissing([]);}
      const op=mode==='send' ? sendSound(frames,update,()=>{current.current=null;setActive(false);setStatus('Finished playing. Check the receiving device for a complete preview.');},failed,slow) : receiveSound(text=>{current.current=null;setActive(false);setStatus('Received the complete note. Review the text before replacing yours.');preview(text);setMissing([]);},update,numbers=>{current.current=null;setActive(false);setMissing(numbers);setStatus(numbers.length?'Transfer incomplete. Resume listening and ask the sender to replay the missing chunks.':'No chunks received. Start again or use text transfer.');},assembly.current);
      current.current=op;
      void op.ready.then(()=>{if(current.current===op && mode==='receive')setStatus('Listening. Press Play on the other device within 45 seconds.');}).catch(()=>{if(current.current===op){current.current=null;setActive(false);setStatus('Sound could not start. Check playback or microphone permission, or use text transfer.');}});
    } catch {setActive(false);setStatus(repair?'Check the comma-separated chunk numbers and try again.':'Sound is unavailable here. Use text transfer instead.');}
  }
  async function share(){
    const file=new File([note],'soup-notes.txt',{type:'text/plain'});
    if(!navigator.share || !navigator.canShare?.({files:[file]})){download();setStatus('Share sheet unavailable. Downloaded the text file instead.');return;}
    try {await navigator.share({files:[file],title:'Soup Notes'});}catch(e){if(!(e instanceof Error && e.name==='AbortError'))setStatus('Could not share. Download the text file instead.');}
  }
  return <section className="transfer no-print" aria-labelledby="transfer"><h2 id="transfer">04 / MOVE BETWEEN DEVICES</h2>
    <p className="meta">1. Choose a method. 2. Preview on the receiver. 3. Apply. No background sync.</p>
    <div className="row wrap small"><button className="secondary" disabled={!note} onClick={()=>void share()}>SHARE .TXT</button><button className="secondary" disabled={!note || bytes>600} onClick={()=>{if(qr?.note===note){setQr(null);return;}void QRCode.toDataURL(note,{errorCorrectionLevel:'M',width:300,margin:4}).then(url=>setQr({note,url})).catch(()=>setStatus('Could not make a QR code. Use Share .txt instead.'));}}>{qr?.note===note?'HIDE QR':'SHOW QR'}</button></div>
    {qr?.note===note && <figure><img src={qr.url} width="300" height="300" alt="QR code containing the note as plain text"/><figcaption>Scan with a reader that supports plain-text QR, then paste the text on the other device. Anyone who scans it can read the note.</figcaption></figure>}
    <label>PASTE FROM ANOTHER DEVICE<textarea aria-label="Paste transferred note" value={paste} onChange={e=>setPaste(e.target.value)} maxLength={120000} spellCheck={false} autoComplete="off"/></label><button className="secondary" disabled={!paste.trim()} onClick={()=>preview(paste)}>PREVIEW PASTED NOTE</button>
    <details onToggle={e=>{if(!e.currentTarget.open && current.current)stop();}}><summary>Sound transfer (experimental)</summary><p>Put devices close together in a quiet room. Listen on the receiving device, then play on the sender. The whole note is sent as a series of chunks. Keep both apps open. Tones are audible and unencrypted. Anyone listening nearby could decode them. Nothing is recorded or uploaded.</p>
    <div className="row wrap small"><label><input type="checkbox" checked={slow} disabled={active} onChange={e=>setSlow(e.target.checked)}/> SLOW MODE</label><button className="secondary" disabled={active} onClick={()=>void testPing().then(()=>setStatus('One-second speaker test. Confirm the other device can hear it; this does not verify decoding.')).catch(()=>setStatus('Could not play the test tone.'))}>PLAY TEST PING</button></div><div className="row wrap small"><button disabled={active||!note} onClick={()=>audio('send')}>SEND: PLAYS SOUND</button><button className="secondary" disabled={active||!navigator.mediaDevices?.getUserMedia||!('AudioContext'in window)} onClick={()=>audio('receive')}>RECEIVE: USES MICROPHONE</button>{active&&<button className="secondary" onClick={stop}>STOP SOUND</button>}</div><p className="meta">{bytes ? `${bytes.toLocaleString()} bytes · ${estimate} of sound. ` : ''}QR supports up to 600 bytes. For long notes, text transfer is faster.</p>{missing.length>0 && <p>Missing chunks: {missing.join(', ')}. <button disabled={active} onClick={()=>audio('receive',true)}>RESUME LISTENING</button></p>}{lastSend===note && !active && <div className="row wrap small"><input maxLength={35000} aria-label="Missing chunk numbers" placeholder="e.g. 2, 5" value={replay} onChange={e=>setReplay(e.target.value)}/><button className="secondary" disabled={!replay.trim()} onClick={()=>audio('send',true)}>REPLAY THESE CHUNKS</button></div>}{progress&&<div role="group" aria-label="Sound transfer progress"><progress aria-label={progress.mode==='send'?'Sound send progress':'Sound receive progress'} value={progress.count} max={progress.total}/><p className="meta">{progress.mode==='send'?'SENT':'RECEIVED'} {progress.count} / {progress.total} CHUNKS</p></div>}</details>
    {status&&<p className="notice" role="status">{status}</p>}</section>;
}
