// Standalone rescue for a stale shell or an app bundle that does not load.
// It reads the same browser's note on demand; it does not write or delete storage.
const soupRecovery=document.getElementById('recovery-download');
if(soupRecovery){
  soupRecovery.hidden=false;
  soupRecovery.addEventListener('click',()=>{
    const result=document.getElementById('recovery-result');
    try {
      const raw=localStorage.getItem('soup-notes:encrypted:v1');
      if(!raw||!raw.startsWith('SOUPDOC1:')){result.textContent='Open Soup Notes to set a passphrase and create an encrypted backup.';return;}
      const url=URL.createObjectURL(new Blob([raw],{type:'text/plain;charset=utf-8'}));
      const a=document.createElement('a');a.href=url;a.download='soup-notes-recovery.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      result.textContent='Encrypted recovery downloaded. In Soup Notes, import the file using your passphrase.';
    } catch {result.textContent='This browser did not let Soup Notes read its saved note.';}
  });
}
