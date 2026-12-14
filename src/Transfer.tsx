import { useEffect,useRef,useState } from 'react';
import QRCode from 'qrcode';
import { sendSound,receiveSound,testPing,syncSound } from './sound';
import {clearSoundCheckpoint,loadSoundCheckpoint,noteFingerprint,resumeLifetime,saveSoundCheckpoint,type SoundCheckpoint} from './sound-checkpoint';
import { Assembly, chunkBytes, makeFrames } from './sound-protocol';

export function Transfer({note,preview,receiveComplete,undoSync,download}:{note:string;undoSync:()=>boolean;preview:(text:string)=>void;receiveComplete:(text:string)=>string;download:()=>void}) {
  const sent=useRef<{note:string;frames:string[]}|null>(null);
  const assembly=useRef(new Assembly());
  const [missing,setMissing]=useState<number[]>([]);
  const [replay,setReplay]=useState('');
  const [lastSend,setLastSend]=useState('');
  const [saved,setSaved]=useState(loadSoundCheckpoint);
  const [quiet,setQuiet]=useState(()=>!!loadSoundCheckpoint()?.quiet);
  const [offerAudible,setOfferAudible]=useState(false);
  const activeQuiet=useRef(false);
  const [slow,setSlow]=useState(false);
  const [status,setStatus]=useState('');
  const [active,setActive]=useState(false);
  const [progress,setProgress]=useState<Partial<Record<'send'|'receive',{count:number;total:number}>>>({});
  const [qr,setQr]=useState<{note:string;url:string}|null>(null);
  const [paste,setPaste]=useState('');
  const current=useRef<{stop:()=>void;ready:Promise<void>}|null>(null);
  const bytes=new TextEncoder().encode(note).length;
  const seconds=Math.ceil(bytes/chunkBytes)*(quiet||slow?13:8);
  const estimate=seconds<60?`about ${seconds} sec`:`about ${Math.ceil(seconds/60)} min`;
  useEffect(()=>{
    function stopOnHide(){
      if(!document.hidden || !current.current)return;
      current.current.stop();current.current=null;setActive(false);setStatus('Sound paused when the app was hidden. Reopen Sync to resume.');
    }
    document.addEventListener('visibilitychange',stopOnHide);
    return ()=>{document.removeEventListener('visibilitychange',stopOnHide);current.current?.stop();};
  },[]);
  useEffect(()=>{if(!saved||active)return;const timer=setTimeout(()=>{clearSoundCheckpoint();setSaved(null);},Math.max(0,saved.touched+resumeLifetime-Date.now()));return ()=>clearTimeout(timer);},[active,saved]);
  function discard(){clearSoundCheckpoint();setSaved(null);setOfferAudible(false);}
  function stop(){current.current?.stop();current.current=null;discard();setActive(false);setStatus('Sound canceled. No changes made.');}
  function audio(mode:'send'|'receive',repair=false) {
    if(current.current)return;
    setProgress(p=>({...p,[mode]:undefined}));setActive(true);setStatus(mode==='send'?'Playing audible tones. Keep devices close.':'Waiting for microphone permission.');
    try {
      const update=(count:number,total:number)=>setProgress(p=>({...p,[mode]:{count,total}}));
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
      const op=mode==='send' ? sendSound(frames,update,()=>{current.current=null;setActive(false);setStatus('Finished playing. Ask the receiver to verify and merge, then swap roles.');},failed,slow) : receiveSound(text=>{current.current=null;setActive(false);setStatus('Received the complete note. Review the new lines and merge. Swap roles to give the other device your lines.');preview(text);setMissing([]);},update,numbers=>{current.current=null;setActive(false);setMissing(numbers);setStatus(numbers.length?'Transfer incomplete. Resume listening and ask the sender to replay the missing chunks.':'No chunks received. Start again or use text transfer.');},assembly.current);
      current.current=op;
      void op.ready.then(()=>{if(current.current===op && mode==='receive')setStatus('Listening. Press Play on the other device within 45 seconds.');}).catch(()=>{if(current.current===op){current.current=null;setActive(false);setStatus('Sound could not start. Check playback or microphone permission, or use text transfer.');}});
    } catch {setActive(false);setStatus(repair?'Check the comma-separated chunk numbers and try again.':'Sound is unavailable here. Use text transfer instead.');}
  }
  function both(audible=false, resume?:SoundCheckpoint){
    if(current.current)return;
    if(resume&&resume.outgoing!==noteFingerprint(note)){discard();setStatus('Your note changed since this sync. Start a new sync to send the latest lines.');return;}
    if(!resume)discard();
    const useQuiet=(resume?.quiet??quiet)&&!audible, useSlow=resume?.slow??slow;
    if(useQuiet!==quiet)setQuiet(useQuiet);
    activeQuiet.current=useQuiet;
    setOfferAudible(false);setProgress({});setActive(true);setStatus('Opening microphone…');
    const complete=(msg:string)=>{current.current=null;setActive(false);setStatus(msg);};
    try {
      const op=syncSound(note,setStatus,(dir,count,total)=>setProgress(old=>({...old,[dir]:{count,total}})),text=>{
        discard();complete(text?receiveComplete(text):'Both transfers finished. No incoming lines.');
      },message=>{complete(message);if(useQuiet)setOfferAudible(true);},useSlow,useQuiet,resume,checkpoint=>{if(saveSoundCheckpoint(checkpoint))setSaved(checkpoint);});
      current.current=op;void op.ready.catch(()=>{if(current.current===op){complete('Could not open sound sync. Check microphone permission or use text.');if(useQuiet)setOfferAudible(true);}});
    } catch {complete('This sound mode is unavailable in this browser.');if(useQuiet)setOfferAudible(true);}
  }
  async function share(){
    const file=new File([note],'soup-notes.txt',{type:'text/plain'});
    if(!navigator.share || !navigator.canShare?.({files:[file]})){download();setStatus('Share sheet unavailable. Downloaded the text file instead.');return;}
    try {await navigator.share({files:[file],title:'Soup Notes'});}catch(e){if(!(e instanceof Error && e.name==='AbortError'))setStatus('Could not share. Download the text file instead.');}
  }
  return <section className="transfer no-print" aria-labelledby="transfer"><h2 id="transfer">SYNC NOTES</h2>
    <p className="meta">Sound Sync adds new lines and skips duplicates. It never deletes yours. Conflicting to-dos need review. No background sync.</p>
    <details><summary>Text and QR</summary><div className="row wrap small"><button className="secondary" disabled={!note} onClick={()=>void share()}>SHARE .TXT</button><button className="secondary" disabled={!note || bytes>600} onClick={()=>{if(qr?.note===note){setQr(null);return;}void QRCode.toDataURL(note,{errorCorrectionLevel:'M',width:300,margin:4}).then(url=>setQr({note,url})).catch(()=>setStatus('Could not make a QR code. Use Share .txt instead.'));}}>{qr?.note===note?'HIDE QR':'SHOW QR'}</button></div>
    {qr?.note===note && <figure><img src={qr.url} width="300" height="300" alt="QR code containing the note as plain text"/><figcaption>Scan with a reader that supports plain-text QR, then paste the text on the other device. Anyone who scans it can read the note.</figcaption></figure>}
    <label>PASTE FROM ANOTHER DEVICE<textarea aria-label="Paste transferred note" value={paste} onChange={e=>setPaste(e.target.value)} maxLength={120000} spellCheck={false} autoComplete="off"/></label><button className="secondary" disabled={!paste.trim()} onClick={()=>preview(paste)}>PREVIEW PASTED NOTE</button></details>
    <details open onToggle={e=>{if(!e.currentTarget.open && current.current){current.current.stop();current.current=null;setActive(false);setStatus('Sound paused. Resume Sync to reconnect.');}}}><summary>Sound</summary><p>Put the devices close together and press Sync on both. Each takes a turn sending. Standard tones are audible; quiet mode can still be heard on some devices. Both are unencrypted.</p>
    <div className="row wrap"><button disabled={active||!navigator.mediaDevices?.getUserMedia} onClick={()=>both()}>SYNC BOTH DEVICES</button>{saved&&!active&&<><button onClick={()=>{const checkpoint=loadSoundCheckpoint();if(checkpoint)both(false,checkpoint);else{discard();setStatus('Saved progress expired. Start a new sync.');}}}>RESUME SYNC</button><button className="secondary" onClick={()=>{discard();setStatus('Saved sync discarded. No changes made.');}}>DISCARD PROGRESS</button></>}{active&&<button className="secondary" onClick={stop}>CANCEL SOUND</button>}{active&&activeQuiet.current&&<button className="secondary" onClick={()=>{current.current?.stop();current.current=null;setActive(false);setOfferAudible(true);setStatus('Quiet sync stopped. Retry with audible sound on both devices when ready.');}}>SWITCH TO AUDIBLE</button>}</div><details><summary>Sound options</summary><p className="meta">Interrupted sync keeps verified chunks on this device for 30 minutes. Reopen and tap Resume Sync. If the other device stopped too, tap Resume there as well. Incomplete transfers never change your note.</p><p>Quiet mode uses high tones, around 17–19 kHz. Mostly inaudible, less reliable. Test first; some people or devices can still hear it. Turn it on on both devices.</p><label><input type="checkbox" checked={quiet} disabled={active} onChange={e=>{setQuiet(e.target.checked);setOfferAudible(false);}}/> QUIET MODE</label><div className="row wrap small"><label><input type="checkbox" checked={slow} disabled={active} onChange={e=>setSlow(e.target.checked)}/> SLOW AUDIBLE MODE</label><button className="secondary" disabled={active} onClick={()=>void testPing(quiet).then(()=>setStatus(quiet?'Played a one-second high tone. Use Sync to test decoding on both devices.':'Played a one-second audible tone. It does not verify decoding.')).catch(()=>setStatus('Could not play the test tone.'))}>PLAY TEST PING</button></div><p className="meta">Manual send and receive always use audible tones.</p><div className="row wrap small"><button disabled={active||!note} onClick={()=>audio('send')}>SEND: PLAYS SOUND</button><button className="secondary" disabled={active||!navigator.mediaDevices?.getUserMedia||!('AudioContext'in window)} onClick={()=>audio('receive')}>RECEIVE: USES MICROPHONE</button></div></details><p className="meta">{bytes ? `${bytes.toLocaleString()} bytes · ${estimate} of sound per device, plus pairing and retries. ` : ''}QR supports up to 600 bytes. For long notes, text transfer is faster.</p>{missing.length>0 && <p>Missing chunks: {missing.join(', ')}. <button disabled={active} onClick={()=>audio('receive',true)}>RESUME LISTENING</button></p>}{lastSend && lastSend===note && !active && <div className="row wrap small"><input maxLength={35000} aria-label="Missing chunk numbers" placeholder="e.g. 2, 5" value={replay} onChange={e=>setReplay(e.target.value)}/><button className="secondary" disabled={!replay.trim()} onClick={()=>audio('send',true)}>REPLAY THESE CHUNKS</button></div>}{(['send','receive'] as const).map(mode=>{const p=progress[mode];return p&&<div key={mode} role="group" aria-label={`Sound ${mode} progress`}><progress aria-label={`Sound ${mode} progress`} value={p.count} max={p.total}/><p className="meta">{mode==='send'?'SENT':'RECEIVED'} {p.count} / {p.total} CHUNKS</p></div>;})}</details>
    {status&&<p className="notice" role="status">{status}{status.startsWith('Synced: added')&&<> <button className="secondary" onClick={()=>setStatus(undoSync()?'Sync merge undone.':'The note changed since sync. Use the note’s Undo controls if needed.')}>UNDO SYNC</button></>}</p>}{offerAudible&&!active&&<div><p>Some speakers or microphones filter quiet tones. On both devices, choose audible to start a fresh sync.</p><button onClick={()=>{setQuiet(false);both(true);}}>RETRY WITH AUDIBLE SOUND</button></div>}</section>;
}
