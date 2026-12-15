import {passphraseHint} from './passphrase-hint';
import {useRef,useState} from 'react';
import {encryptBackup,decryptBackup} from './backup';
export function BackupTools({text,preview,reset,canReset}:{text:string;preview:(text:string)=>void;reset:()=>Promise<void>;canReset:boolean}) {
  const [mode,setMode]=useState<'export'|'import'|'reset'|null>(null), [pass,setPass]=useState(''),[again,setAgain]=useState(''),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false);
  const input=useRef<HTMLInputElement>(null);
  const [encrypted,setEncrypted]=useState('');
  function clear(){setMode(null);setPass('');setAgain('');setEncrypted('');setMsg('');}
  async function submit(){
    setBusy(true);setMsg('');
    try {
      if(mode==='reset'){if(pass!=='RESET SOUP NOTES') return;await reset();clear();return;}
      if(mode==='import'){const note=await decryptBackup(encrypted,pass);clear();preview(note);return;}
      if(pass!==again){setMsg('Passphrases do not match.');return;}
      const result=await encryptBackup(text,pass);
      const url=URL.createObjectURL(new Blob([result],{type:'application/octet-stream'}));
      const a=document.createElement('a');a.href=url;a.download='soup-notes.soup';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);clear();
    } catch {setMsg(mode==='import'?'Could not decrypt. Check the passphrase and file.':mode==='reset'?'Could not clear site data. Try again.':'Could not encrypt the backup.');}
    finally {setBusy(false);}
  }
  return <div className="backup-tools"><div className="row wrap small"><button className="secondary" disabled={busy||!text} onClick={()=>{clear();setMode('export');}}>ENCRYPTED EXPORT</button><button className="secondary" disabled={busy} onClick={()=>input.current?.click()}>OPEN ENCRYPTED BACKUP</button><button className="secondary" disabled={busy||!canReset} onClick={()=>{clear();setMode('reset');}}>START OVER</button></div>
    <input hidden ref={input} type="file" accept=".soup" onChange={async e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(!f)return;clear();if(f.size>700000){setMsg('Backup file is too large.');return;}try{setEncrypted(await f.text());setMode('import');}catch{setMsg('Could not read the backup.');}}}/>
    {mode&&<form className="answer" onSubmit={e=>{e.preventDefault();void submit();}}>
      {mode==='reset'?<p>Export a backup first. This permanently removes the note, undo history, and downloaded AI for this site on this browser. Type RESET SOUP NOTES to confirm.</p>:<p>{mode==='export'?'There is no passphrase recovery. This encrypts the export only.':'Decrypt on this device, then review before replacing the note.'}</p>}
      <label>{mode==='reset'?'Confirmation':'Passphrase'} <input type={mode==='reset'?'text':'password'} aria-label={mode==='reset'?'Reset confirmation':'Backup passphrase'} value={pass} onChange={e=>setPass(e.target.value)} autoComplete={mode==='export'?'new-password':'off'}/></label>
      {mode==='export'&&<p className="meta" aria-live="polite">{passphraseHint(pass)}</p>}
      {mode==='export'&&<label>Repeat <input type="password" aria-label="Repeat passphrase" value={again} onChange={e=>setAgain(e.target.value)} autoComplete="new-password"/></label>}
      <div className="row wrap small"><button disabled={busy||!pass||(mode==='reset'&&pass!=='RESET SOUP NOTES')}>{mode==='export'?'DOWNLOAD ENCRYPTED':mode==='import'?'DECRYPT FOR PREVIEW':'PERMANENTLY RESET'}</button><button type="button" className="secondary" disabled={busy} onClick={clear}>CANCEL</button></div>
    </form>}{msg&&<p role="status">{msg}</p>}</div>;
}
