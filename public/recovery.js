// Standalone rescue for a stale shell or an app bundle that does not load.
// It reads the same browser's note on demand; it does not write or delete storage.
const soupRecovery=document.getElementById('recovery-download');
if(soupRecovery){
  soupRecovery.hidden=false;
  soupRecovery.addEventListener('click',()=>{
    const result=document.getElementById('recovery-result');
    try {
      const raw=localStorage.getItem('soup-notes:document:v2');
      const note=raw?JSON.parse(raw):null;
      if(!Array.isArray(note?.lines)||!note.lines.length){result.textContent='No saved note was found in this browser.';return;}
      const text=note.lines.filter(line=>typeof line?.text==='string').map(line=>`${line.date?`[${line.date}] `:''}${line.text}`).join('\n');
      const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
      const a=document.createElement('a');a.href=url;a.download='soup-notes-recovery.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      result.textContent='Backup downloaded. It is plain text.';
    } catch {result.textContent='This browser did not let Soup Notes read its saved note.';}
  });
}
