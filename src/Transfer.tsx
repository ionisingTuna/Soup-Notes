import LanSync from './LanSync';
import ColourSync from './ColourSync';
import { lazy,Suspense,useEffect,useState } from 'react';
import QRCode from 'qrcode';
import { testPing } from './sound';
import { testBands } from './sound-test';
import {clearSoundCheckpoint,loadSoundCheckpoint,resumeLifetime} from './sound-checkpoint';
import {subscribeSync,getSyncState,startSoundSync,stopSoundSync,dismissSyncResult,startAutoSync,stopAutoSync} from './sync-session';
import { pairedChunkBytes as chunkBytes } from './sound-protocol';


const CameraSync=lazy(()=>import('./CameraSync'));

export function Transfer({note,meta,preview,receiveComplete,undoSync,download}:{note:string;meta?:string;undoSync:()=>boolean;preview:(text:string)=>void;receiveComplete:(text:string)=>string;download:()=>void}) {
  const [mode,setMode]=useState<'sound'|'camera'|'mixed'|'colour'|'wifi'|'grid'|'turns'|'cqr'|'colourgrid'>('turns');
  function changeMode(next:'sound'|'camera'|'mixed'|'colour'|'wifi'|'grid'|'turns'|'cqr'|'colourgrid'){setMode(next);}
  const [saved,setSaved]=useState(loadSoundCheckpoint);
  const [localStatus,setLocalStatus]=useState('');
  const [sync,setSync]=useState(getSyncState());
  useEffect(()=>subscribeSync(setSync),[]);
  const active=sync.phase==='pairing'||sync.phase==='syncing';
  const progress=sync.phase==='idle'?{}:{send:sync.send,receive:sync.receive};
  const quality=sync.quality, pace=sync.pace;
  const totalsKnown=sync.send.total>0&&sync.receive.total>0;
  const total=sync.send.total+sync.receive.total;
  const done=Math.min(total,sync.send.count+sync.receive.count);
  const eta=pace!==undefined&&total>done?Math.max(5,Math.ceil((total-done)*pace/5)*5):undefined;
  const offerAudible=sync.phase==='error';
  const status=sync.phase!=='idle'&&sync.status?sync.status:localStatus;
  const setStatus=(text:string)=>{setLocalStatus(text);if(sync.phase==='done'||sync.phase==='error')dismissSyncResult();};
  const [qr,setQr]=useState<{note:string;url:string}|null>(null);
  const [diag,setDiag]=useState('');
  const [paste,setPaste]=useState('');
  const [autoSecs,setAutoSecs]=useState(30);
  const bytes=new TextEncoder().encode(note).length;
  const seconds=Math.ceil(bytes/chunkBytes)*9;
  const estimate=seconds<60?`about ${seconds} sec`:`about ${Math.ceil(seconds/60)} min`;
  useEffect(()=>{if(!saved||active)return;const timer=setTimeout(()=>{clearSoundCheckpoint();setSaved(null);},Math.max(0,saved.touched+resumeLifetime-Date.now()));return ()=>clearTimeout(timer);},[active,saved]);
  const both=(startIndex?:number,quietOnly=false)=>{setLocalStatus('');startSoundSync(startIndex,quietOnly);};
  function discard(){clearSoundCheckpoint();setSaved(null);}
  function stop(){stopSoundSync();}
  async function share(){
    const file=new File([note],'soup-notes.txt',{type:'text/plain'});
    if(!navigator.share || !navigator.canShare?.({files:[file]})){download();setStatus('Share sheet unavailable. Downloaded the text file instead.');return;}
    try {await navigator.share({files:[file],title:'Soup Notes'});}catch(e){if(!(e instanceof Error && e.name==='AbortError'))setStatus('Could not share. Download the text file instead.');}
  }
  const modesRow=<div className="row wrap">{(['turns','colourgrid','wifi'] as const).map(option=><button key={option} className="secondary" aria-pressed={mode===option} onClick={()=>changeMode(option)}>{option==='wifi'?'WI-FI':option==='colourgrid'?'COLOUR GRID':'TAKE TURNS'}</button>)}</div>;
  const statusLine=status&&<p className="notice" role="status">{status}{status.startsWith('Synced: added')&&<> <button className="secondary" onClick={()=>setStatus(undoSync()?'Sync merge undone.':'The note changed since sync. Use the note’s Undo controls if needed.')}>UNDO SYNC</button></>}</p>;
  const textAndQr=<details><summary>Text and QR</summary><div className="row wrap small"><button className="secondary" disabled={!note} onClick={()=>void share()}>SHARE .TXT</button><button className="secondary" disabled={!note || bytes>600} onClick={()=>{if(qr?.note===note){setQr(null);return;}void QRCode.toDataURL(note,{errorCorrectionLevel:'M',width:300,margin:4}).then(url=>setQr({note,url})).catch(()=>setStatus('Could not make a QR code. Use Share .txt instead.'));}}>{qr?.note===note?'HIDE QR':'SHOW QR'}</button></div>
    {qr?.note===note && <figure><img src={qr.url} width="300" height="300" alt="QR code containing the note as plain text"/><figcaption>Scan with a reader that supports plain-text QR, then paste the text on the other device. Anyone who scans it can read the note.</figcaption></figure>}
    <label>PASTE FROM ANOTHER DEVICE<textarea aria-label="Paste transferred note" value={paste} onChange={e=>setPaste(e.target.value)} maxLength={120000} spellCheck={false} autoComplete="off"/></label><button className="secondary" disabled={!paste.trim()} onClick={()=>preview(paste)}>PREVIEW PASTED NOTE</button></details>;
  return <section className="transfer no-print" aria-labelledby="transfer"><h2 id="transfer">SYNC</h2>
    {mode==='sound'?<>
    <p className="meta">Press Sync on both devices and keep them close. New lines are added, duplicates skipped, nothing deleted. The app picks the tones itself. Sync keeps running while you use Notes or Ask; it pauses if you switch apps or lock the screen. Background Sync uses only the highest tones (17–19 kHz). Some people and some pets can still hear these; they are the quietest the app has.</p>
    <div className="row wrap"><button className="sync-big" disabled={active||!navigator.mediaDevices?.getUserMedia} onClick={()=>both()}>{active?'SYNCING…':'SYNC'}</button>{saved&&!active&&<><button onClick={()=>{const checkpoint=loadSoundCheckpoint();if(checkpoint?.quiet)startSoundSync(undefined,false,checkpoint);else if(checkpoint){discard();setStatus('That audible-only attempt ended. Start a new Sync on both devices.');}else{discard();setStatus('Saved progress expired. Start a new sync.');}}}>RESUME SYNC</button><button className="secondary" onClick={()=>{discard();setStatus('Saved sync discarded. No changes made.');}}>DISCARD PROGRESS</button></>}{active&&<button className="secondary" onClick={stop}>CANCEL</button>}{!active&&<button className="secondary" disabled={!navigator.mediaDevices?.getUserMedia} onClick={()=>both(undefined,true)}>BACKGROUND SYNC</button>}</div>
    {!active&&<div className="row wrap small">{sync.auto?<button className="secondary" onClick={()=>{stopAutoSync();stopSoundSync('Auto-sync stopped.');}}>STOP AUTO-SYNC · EVERY {sync.auto}S</button>:<><input type="number" min={10} max={3600} value={autoSecs} onChange={e=>setAutoSecs(Math.max(10,Number(e.target.value)||10))} aria-label="Auto-sync interval in seconds" style={{width:90}}/><button className="secondary" disabled={!navigator.mediaDevices?.getUserMedia} onClick={()=>startAutoSync(autoSecs)}>START AUTO-SYNC</button></>}</div>}
    {!active&&<p className="meta">Auto-sync uses high tones only, while the app is open. When both notes already match, a cycle ends in a few seconds. It skips a cycle if a sync is already running.</p>}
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
      <p>Note data starts with high tones (17–19 kHz) and steps down to mid (14–17 kHz), then audible, on its own until the other device hears it. The high and mid bands are quiet, not silent: many people can faintly hear them. The band that worked is remembered. Tones start soft and get louder only if a retry is needed. Sound is unencrypted.</p>
      <button className="secondary" disabled={active} onClick={()=>void testPing(true).then(()=>setStatus('Played a one-second high tone. Use Sync to test decoding on both devices.')).catch(()=>setStatus('Could not play the test tone.'))}>PLAY TEST PING</button>
      <button className="secondary" disabled={active} onClick={()=>{setDiag('');void testBands(setDiag).then(setDiag).catch(()=>setDiag('Connection test needs microphone permission. Nothing was measured.'));}}>TEST CONNECTION</button>
      {diag&&<><pre className="meta" style={{whiteSpace:'pre-wrap'}}>{diag}</pre>{diag.includes('kHz:')&&<button className="secondary" onClick={()=>void navigator.clipboard?.writeText(diag).then(()=>setStatus('Test report copied. Paste it anywhere.')).catch(()=>setStatus('Could not copy. Select the report text and copy it by hand.'))}>COPY REPORT</button>}</>}
      <p className="meta">Test Connection plays short tones in each sync band and checks what this device hears. Run it on both devices and compare.</p>
    </details>
    {textAndQr}
    </details>
    <p className="meta">{bytes ? `${bytes.toLocaleString()} bytes · ${estimate} of sound per device before compression, plus pairing and retries. ` : ''}QR supports up to 600 bytes. For long notes, text transfer is faster.</p>
    </>:<>
    <p className="meta">Take Turns is silent: one phone shows, the other scans, then they swap. Update both devices to sync timestamped changes and deletions. Wi-Fi needs both devices on the same network.</p>
    {modesRow}
    <Suspense fallback={<p>Opening camera tools…</p>}>{mode==='wifi'?<LanSync note={note} meta={meta} complete={receiveComplete} undo={undoSync}/>:mode==='colour'?<ColourSync note={note} complete={receiveComplete} undo={undoSync}/>:<CameraSync key={mode} grid={mode==='grid'||mode==='turns'||mode==='colourgrid'} simultaneous={mode==='colourgrid'} turns={mode==='turns'} colour={mode==='cqr'} mixed={mode==='mixed'} note={note} meta={meta} complete={receiveComplete} undo={undoSync}/>}</Suspense>

    {textAndQr}
    {statusLine}
    </>}
  </section>;
}
