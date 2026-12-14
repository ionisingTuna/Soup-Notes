import LanSync from './LanSync';
import ColourSync from './ColourSync';
import { lazy,Suspense,useEffect,useRef,useState } from 'react';
import QRCode from 'qrcode';
import { testPing,syncSound,type SoundBand } from './sound';
import { testBands } from './sound-test';
import {clearSoundCheckpoint,loadSoundCheckpoint,noteFingerprint,resumeLifetime,saveSoundCheckpoint,type SoundCheckpoint} from './sound-checkpoint';
import { pairedChunkBytes as chunkBytes } from './sound-protocol';


const CameraSync=lazy(()=>import('./CameraSync'));

export function Transfer({note,preview,receiveComplete,undoSync,download}:{note:string;undoSync:()=>boolean;preview:(text:string)=>void;receiveComplete:(text:string)=>string;download:()=>void}) {
  const [mode,setMode]=useState<'sound'|'camera'|'mixed'|'colour'|'wifi'|'grid'|'turns'|'cqr'>('sound');
  function changeMode(next:'sound'|'camera'|'mixed'|'colour'|'wifi'|'grid'|'turns'|'cqr'){if(current.current){current.current.stop();current.current=null;setActive(false);setStatus('Sound paused.');}setMode(next);}
  const [saved,setSaved]=useState(loadSoundCheckpoint);
  const [offerAudible,setOfferAudible]=useState(false);
  const [status,setStatus]=useState('');
  const [active,setActive]=useState(false);
  const [progress,setProgress]=useState<Partial<Record<'send'|'receive',{count:number;total:number}>>>({});
  const lastChunk=useRef<Partial<Record<'send'|'receive',{count:number;at:number}>>>({});
  const [quality,setQuality]=useState<{verified:number;total:number}>();
  const [pace,setPace]=useState<number>();
  function trackChunk(dir:'send'|'receive',count:number,total:number){
    const prior=lastChunk.current[dir], now=performance.now();
    if(prior&&count===prior.count+1&&count>1){const elapsed=(now-prior.at)/1000;if(elapsed>=1&&elapsed<=35)setPace(old=>old===undefined?elapsed:old*.65+elapsed*.35);}
    if(!prior||count>prior.count)lastChunk.current[dir]={count,at:now};
    setProgress(old=>({...old,[dir]:{count,total}}));
  }
  const totalsKnown=!!(progress.send&&progress.receive);
  const total=(progress.send?.total??0)+(progress.receive?.total??0);
  const done=Math.min(total,(progress.send?.count??0)+(progress.receive?.count??0));
  const eta=pace!==undefined&&total>done?Math.max(5,Math.ceil((total-done)*pace/5)*5):undefined;
  const [qr,setQr]=useState<{note:string;url:string}|null>(null);
  const [diag,setDiag]=useState('');
  const [paste,setPaste]=useState('');
  const current=useRef<{stop:()=>void;ready:Promise<void>}|null>(null);
  const bytes=new TextEncoder().encode(note).length;
  const seconds=Math.ceil(bytes/chunkBytes)*9;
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
  const bands:SoundBand[]=['high','mid','audible'];
  const bandKey='soup-notes:sound-band';
  const bandName=(band:SoundBand)=>band==='high'?'Quiet high':band==='mid'?'Quiet mid':'Audible';
  function both(startIndex?:number, resume?:SoundCheckpoint){
    if(current.current)return;
    if(resume&&resume.outgoing!==noteFingerprint(note)){discard();setStatus('Your note changed since this sync. Start a new sync to send the latest lines.');return;}
    if(!resume)discard();
    let stored:string|null=null;try{stored=localStorage.getItem(bandKey);}catch{/* default band */}
    const index=startIndex??Math.max(0,bands.indexOf(stored==='mid'||stored==='audible'?stored:'high'));
    const band=bands[index];
    setOfferAudible(false);setProgress({});setQuality(undefined);setPace(undefined);lastChunk.current={};setActive(true);setStatus(`Opening microphone… ${bandName(band)} tones.`);
    const complete=(msg:string)=>{current.current=null;setActive(false);setStatus(msg);};
    try {
      const op=syncSound(note,setStatus,trackChunk,text=>{
        discard();try{localStorage.setItem(bandKey,band);}catch{/* cache is optional */}
        complete(text?receiveComplete(text):'Both transfers finished. No incoming lines.');
      },message=>{complete(message);
        const moved=(lastChunk.current.send?.count??0)+(lastChunk.current.receive?.count??0);
        if(!moved&&index<bands.length-1){setStatus(`${bandName(band)} tones got no reply. Trying ${bandName(bands[index+1])} tones…`);setTimeout(()=>{if(!current.current)both(index+1);},1000);}
        else if(band!=='audible')setOfferAudible(true);
      },false,band,resume,checkpoint=>{if(saveSoundCheckpoint(checkpoint))setSaved(checkpoint);},(verified,total)=>setQuality({verified,total}));
      current.current=op;void op.ready.catch(()=>{if(current.current===op){complete('Could not open sound sync. Check microphone permission or use text.');if(band!=='audible')setOfferAudible(true);}});
    } catch {complete('This sound mode is unavailable in this browser.');if(band!=='audible')setOfferAudible(true);}
  }
  async function share(){
    const file=new File([note],'soup-notes.txt',{type:'text/plain'});
    if(!navigator.share || !navigator.canShare?.({files:[file]})){download();setStatus('Share sheet unavailable. Downloaded the text file instead.');return;}
    try {await navigator.share({files:[file],title:'Soup Notes'});}catch(e){if(!(e instanceof Error && e.name==='AbortError'))setStatus('Could not share. Download the text file instead.');}
  }
  const modesRow=<div className="row wrap">{(['sound','camera','mixed','colour','wifi','grid','turns','cqr'] as const).map(option=><button key={option} className="secondary" aria-pressed={mode===option} onClick={()=>changeMode(option)}>{option==='wifi'?'WI-FI':option==='grid'?'CAMERA ×4':option==='turns'?'TAKE TURNS':option==='cqr'?'COLOUR+':option.toUpperCase()}</button>)}</div>;
  const statusLine=status&&<p className="notice" role="status">{status}{status.startsWith('Synced: added')&&<> <button className="secondary" onClick={()=>setStatus(undoSync()?'Sync merge undone.':'The note changed since sync. Use the note’s Undo controls if needed.')}>UNDO SYNC</button></>}</p>;
  const textAndQr=<details><summary>Text and QR</summary><div className="row wrap small"><button className="secondary" disabled={!note} onClick={()=>void share()}>SHARE .TXT</button><button className="secondary" disabled={!note || bytes>600} onClick={()=>{if(qr?.note===note){setQr(null);return;}void QRCode.toDataURL(note,{errorCorrectionLevel:'M',width:300,margin:4}).then(url=>setQr({note,url})).catch(()=>setStatus('Could not make a QR code. Use Share .txt instead.'));}}>{qr?.note===note?'HIDE QR':'SHOW QR'}</button></div>
    {qr?.note===note && <figure><img src={qr.url} width="300" height="300" alt="QR code containing the note as plain text"/><figcaption>Scan with a reader that supports plain-text QR, then paste the text on the other device. Anyone who scans it can read the note.</figcaption></figure>}
    <label>PASTE FROM ANOTHER DEVICE<textarea aria-label="Paste transferred note" value={paste} onChange={e=>setPaste(e.target.value)} maxLength={120000} spellCheck={false} autoComplete="off"/></label><button className="secondary" disabled={!paste.trim()} onClick={()=>preview(paste)}>PREVIEW PASTED NOTE</button></details>;
  return <section className="transfer no-print" aria-labelledby="transfer"><h2 id="transfer">SYNC</h2>
    {mode==='sound'?<>
    <p className="meta">Press Sync on both devices and keep them close. New lines are added, duplicates skipped, nothing deleted. The app picks the tones itself.</p>
    <div className="row wrap"><button className="sync-big" disabled={active||!navigator.mediaDevices?.getUserMedia} onClick={()=>both()}>{active?'SYNCING…':'SYNC'}</button>{saved&&!active&&<><button onClick={()=>{const checkpoint=loadSoundCheckpoint();if(checkpoint?.quiet)both(undefined,checkpoint);else if(checkpoint){discard();setStatus('That audible-only attempt ended. Start a new Sync on both devices.');}else{discard();setStatus('Saved progress expired. Start a new sync.');}}}>RESUME SYNC</button><button className="secondary" onClick={()=>{discard();setStatus('Saved sync discarded. No changes made.');}}>DISCARD PROGRESS</button></>}{active&&<button className="secondary" onClick={stop}>CANCEL</button>}</div>
    {active&&<section aria-label="Overall sync progress" className="sync-live">
      <p className="meta">Connection: {quality?`${Math.round(100*quality.verified/quality.total)}% · ${quality.verified} of ${quality.total} incoming chunks received on first pass`:'measuring incoming chunks…'}</p>
      <progress aria-label="Sync progress" max={Math.max(1,total)} value={totalsKnown?(total?done:1):undefined}/>
      <p className="meta">{!totalsKnown?'Pairing… No time estimate yet.':total===done?'All chunks transferred. Waiting for confirmation…':<>{done} / {total} chunks transferred{eta===undefined?' · Measuring transfer speed…':` · About ${eta<60?`${eta} sec`:`${Math.floor(eta/60)} min${eta%60?` ${eta%60} sec`:''}`} of transfer left`}</>}</p>
    </section>}
    {(['send','receive'] as const).map(dir=>{const pr=progress[dir];return pr&&<div key={dir} role="group" aria-label={`Sound ${dir} progress`}><progress aria-label={`Sound ${dir} progress`} value={pr.count} max={pr.total}/><p className="meta">{dir==='send'?'SENT':'RECEIVED'} {pr.count} / {pr.total} CHUNKS</p></div>;})}
    {statusLine}
    {offerAudible&&!active&&<div><p>Sound did not get through on this pair. Try another way:</p><div className="row wrap"><button onClick={()=>both(2)}>RETRY AUDIBLE</button><button className="secondary" onClick={()=>changeMode('camera')}>USE CAMERA</button><button className="secondary" onClick={()=>changeMode('wifi')}>USE WI-FI</button></div></div>}
    <details><summary>More ways to sync</summary>
    {modesRow}
    <details><summary>Sound options</summary>
      <p className="meta">Interrupted sync keeps verified chunks on this device for 30 minutes. Reopen and tap Resume Sync. If the other device stopped too, tap Resume there as well. Incomplete transfers never change your note.</p>
      <p>Note data starts with high quiet tones and steps down to mid, then audible, on its own until the other device hears it. The band that worked is remembered. Tones start soft and get louder only if a retry is needed. Sound is unencrypted.</p>
      <button className="secondary" disabled={active} onClick={()=>void testPing(true).then(()=>setStatus('Played a one-second high tone. Use Sync to test decoding on both devices.')).catch(()=>setStatus('Could not play the test tone.'))}>PLAY TEST PING</button>
      <button className="secondary" disabled={active} onClick={()=>{setDiag('');void testBands(setDiag).then(setDiag).catch(()=>setDiag('Connection test needs microphone permission. Nothing was measured.'));}}>TEST CONNECTION</button>
      {diag&&<><pre className="meta" style={{whiteSpace:'pre-wrap'}}>{diag}</pre>{diag.includes('kHz:')&&<button className="secondary" onClick={()=>void navigator.clipboard?.writeText(diag).then(()=>setStatus('Test report copied. Paste it anywhere.')).catch(()=>setStatus('Could not copy. Select the report text and copy it by hand.'))}>COPY REPORT</button>}</>}
      <p className="meta">Test Connection plays short tones in each sync band and checks what this device hears. Run it on both devices and compare.</p>
    </details>
    {textAndQr}
    </details>
    <p className="meta">{bytes ? `${bytes.toLocaleString()} bytes · ${estimate} of sound per device before compression, plus pairing and retries. ` : ''}QR supports up to 600 bytes. For long notes, text transfer is faster.</p>
    </>:<>
    {modesRow}
    <Suspense fallback={<p>Opening camera tools…</p>}>{mode==='wifi'?<LanSync note={note} complete={receiveComplete} undo={undoSync}/>:mode==='colour'?<ColourSync note={note} complete={receiveComplete} undo={undoSync}/>:<CameraSync key={mode} grid={mode==='grid'||mode==='turns'} turns={mode==='turns'} colour={mode==='cqr'} mixed={mode==='mixed'} note={note} complete={receiveComplete} undo={undoSync}/>}</Suspense>
    <button className="secondary" onClick={()=>changeMode('sound')}>BACK TO SOUND SYNC</button>
    {textAndQr}
    {statusLine}
    </>}
  </section>;
}
