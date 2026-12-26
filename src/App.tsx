import {learnPrompts} from './prompts';
import {PatternLock} from './pattern-lock';
import {categoryLines} from './categories';
import {fixGrammar} from './grammar';
import {passphraseHint} from './passphrase-hint';
import {personNotes,personQuestion} from './person-notes';
import {bornAnswer,bornQuestion,lastTimeAnswer,lastTimeQuestion,relationAnswer,relationQuery,yesNoAnswer,yesNoQuestion} from './relation-notes';
import {closeLock,createLock,lockActive,openTextBackup,sealNote,unlockNote,enrollPasskey,unlockWithPasskey,passkeySlot,rotatePassphrase} from './note-lock';
import SyncBoundary from './SyncBoundary';
import { clearSoundCheckpoint } from './sound-checkpoint';
import { compareIncoming, reconcile, type MetaLine } from './merge';
import { configureSyncSession } from './sync-session';
import { verifyCode } from './sync-verify';
import { readTombstones, recordTombstones, sealedKey, noteRevision, writeNote, migrateNote, finishMigration, eraseNote } from './storage';
import { birthdayAnswer,birthdayEntries,isBirthdayList } from './birthdays';
import release from '../public/release.json';
import { AiError, describeFailure } from './ai-errors';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackupTools } from './BackupTools';
import { LineContent } from './note-tools';
import { dueDate,isDueSoon,lineCount } from './note-rules';
import { matches } from './search';
import { Transfer } from './Transfer';
import { runAi, cancelAi } from './ai-client';
import { downloadBytes, type AiStatus, type AnswerResult } from './qa';
import { tiers } from './model-assets.mjs';
import { changeTick, key, maxChars, maxLines, newLine, parseText, plainLine, rank, readNote, textOf, type Line } from './storage';

function setting(name: string) { try { return localStorage.getItem(name); } catch { return null; } }
function setSetting(name: string, value: string) { try { localStorage.setItem(name, value); } catch { /* still usable this session */ } }
const megabytes = (n: number) => (n / 1_000_000).toFixed(0);
const isTask = (line: Line) => /^\[[xX ]\]\s/.test(line.text);
const done = (line: Line) => /^\[[xX]\]\s/.test(line.text);
const stale = (line: Line, now: number) => !!line.touched && now - Date.parse(line.touched) >= 90 * 86_400_000;
const sampleLines = ['The workshop starts at 10:30 on Tuesday.', '[ ] Email Sam about Friday.', 'The library card is in the red folder.'];
const offlineLink = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;

export default function App() {
  const [clock, setClock] = useState(Date.now);
  const [locked,setLocked]=useState(()=>!!localStorage.getItem(sealedKey)&&!lockActive());
  const [pass,setPass]=useState(''),[repeat,setRepeat]=useState(''),[lockError,setLockError]=useState(''),[locking,setLocking]=useState(false);
  const [unlockPattern,setUnlockPattern]=useState(()=>{
    const method=setting('soup-lock-method');
    return locked&&(method==='pattern'||(method!=='text'&&matchMedia('(max-width:849px)').matches));
  });
  const lockRequest=useRef(false);
  const [changing,setChanging]=useState(false),[currentPass,setCurrentPass]=useState('');
  const [resetText,setResetText]=useState(''),[showEncryption,setShowEncryption]=useState(false),[patternMode,setPatternMode]=useState(false),[showMore,setShowMore]=useState(false),[learn,setLearn]=useState<number|null>(null),[learnAnswer,setLearnAnswer]=useState(''),[mobileTab,setMobileTab]=useState<'ask'|'todos'|'notes'|'settings'>('todos');
  const [hasPasskey,setHasPasskey]=useState(()=>!!localStorage.getItem(passkeySlot));
  const [backupPending,setBackupPending]=useState('');
  const [initial] = useState(readNote);
  const current = useRef(initial);
  const [data, setData] = useState(initial.note);
  const [failure, setFailure] = useState(initial.error);
  const [notice, setNotice] = useState('');
  const [entry, setEntry] = useState('');
  const [duplicate, setDuplicate] = useState<'note'|'todo'|null>(null);
  const [preview, setPreview] = useState<{ mode: 'append' | 'replace' | 'edit' | 'merge'; lines: Line[]; before?:string } | null>(null);
  const [focusId, setFocusId] = useState('');
  const [heatmap] = useState(() => setting('soup-heatmap') !== 'no');
  const [staleSeen,setStaleSeen] = useState(() => Number(setting('soup-stale-seen') ?? 0));
  const [staleOnly,setStaleOnly] = useState(false);
  const [filter, setFilter] = useState('');
  const [dueOnly,setDueOnly]=useState(false);
  const [countAnswer,setCountAnswer]=useState('');
  const [tasksOnly, setTasksOnly] = useState(false);
  const [editing, setEditing] = useState<{ id: string; text: string; date?: string } | null>(null);
  const [size] = useState(() => setting('soup-text-size') ?? 'normal');
  const [aiTier, setAiTier] = useState<'standard'|'strong'>(() => setting('soup-ai-installed-tier') === 'strong' ? 'strong' : 'standard');
  const [setup, setSetup] = useState(() => setting('soup-ai-ready-v4') === 'yes');
  const [newVersion,setNewVersion]=useState('');
  const [shell, setShell] = useState(() => !!navigator.serviceWorker?.controller);
  const [ai, setAi] = useState<AiStatus>({ kind: 'idle' });
  const [busy, setBusy] = useState(false);
  const [question, setQuestion] = useState('');
  const [scope,setScope]=useState('');
  const [multiple,setMultiple]=useState(false);
  const [selected,setSelected]=useState<string[]>([]);
  const answerCache=useRef(new Map<string,AnswerResult>());
  const swipe=useRef<{x:number;y:number}|null>(null);
  const resetSignal=useRef<BroadcastChannel|null>(null);
  const [personList,setPersonList]=useState<{who:string;lines:{id:string;text:string}[]}|null>(null);
  const [birthdayList,setBirthdayList]=useState<ReturnType<typeof birthdayEntries<{id:string;text:string}>>|null>(null);
  const [answer, setAnswer] = useState<AnswerResult | null>(null);
  const [, setSuggestions] = useState<string[]>([]);
  const [target, setTarget] = useState({id:'', delay:0});
  const [rowMenu,setRowMenu] = useState('');
  const [fromAnswer,setFromAnswer] = useState('');
  const entryRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const job = useRef(0);
  const inFlight = useRef(false);
  const version = useRef(0);
  const answerScopeVersion = useRef(0);
  const precomputeJob=useRef(0);
  const precomputeActive=useRef<number|null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 60_000);
    function sync(e: StorageEvent) {
      if(e.key!==key&&e.key!==sealedKey&&e.key!==null)return;
      if(localStorage.getItem(sealedKey)&&!lockActive()){setLocked(true);setData({lines:[],history:[],updated:null});setAnswer(null);return;}
      const next = readNote();
      if(next.error&&localStorage.getItem(sealedKey)){closeLock();setLocked(true);setData({lines:[],history:[],updated:null});return;}
      if(current.current.raw!==next.raw) setNotice('The note changed in another tab. This view has refreshed; try your edit again.');
      answerCache.current.clear();
      current.current = next;
      setData(next.note);
      setFailure(next.error);
      setScope(previous=>previous&&next.note.lines.some(line=>line.id===previous&&!line.archiveDivider)?previous:'');
      setFromAnswer('');setCountAnswer('');
      setBirthdayList(null);setPersonList(null);setAnswer(null);
      setSuggestions([]);
      setEditing(null);
      version.current++;
    }
    function keyboardViewport() {
      const field=document.activeElement;
      if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
      if (field.type==='file') return;
      const viewport=window.visualViewport;
      if(viewport && viewport.height < window.innerHeight - 90) {
        const surface=field.closest('.edit,.capture-row') ?? field;
        const bounds=surface.getBoundingClientRect();
        if(bounds.bottom>viewport.offsetTop+viewport.height-12 || bounds.top<viewport.offsetTop+12) surface.scrollIntoView({block:'center'});
      }
    }
    window.visualViewport?.addEventListener('resize',keyboardViewport);
    async function checkVersion(){
      if(document.hidden||!navigator.onLine)return;
      try {
        const response=await fetch(new URL('release.json',document.baseURI),{cache:'no-store'});
        if(!response.ok)return;
        const {version:remote}=await response.json();
        if(typeof remote==='string' && remote!==release.version){
          const registration=await navigator.serviceWorker?.getRegistration();
          await registration?.update().catch(()=>{});
          setNewVersion(remote);
        }
      } catch { /* Older offline shell or transient network. */ }
    }
    const update=()=>void checkVersion();
    update();
    document.addEventListener('visibilitychange',update);
    function controlled() { setShell(!!navigator.serviceWorker?.controller); }
    window.addEventListener('storage', sync);
    const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('soup-reset'):null;
    resetSignal.current=channel;
    if(channel)channel.onmessage=()=>location.reload();
    navigator.serviceWorker?.addEventListener('controllerchange', controlled);
    let resume=0;
    const rememberScroll=()=>{window.clearTimeout(resume);resume=window.setTimeout(()=>setSetting('soup-scroll',String(scrollY)),200);};
    if (new URLSearchParams(location.search).has('capture')) entryRef.current?.focus();
    else requestAnimationFrame(()=>scrollTo(0,Number(setting('soup-scroll'))||0));
    addEventListener('scroll',rememberScroll,{passive:true});
    const rememberOnHide=()=>{if(document.hidden)setSetting('soup-scroll',String(scrollY));};
    document.addEventListener('visibilitychange',rememberOnHide);
    return () => {
      channel?.close();
      window.removeEventListener('storage', sync);
      window.clearInterval(timer);
      window.clearTimeout(resume);
      removeEventListener('scroll',rememberScroll);
      document.removeEventListener('visibilitychange',rememberOnHide);
      document.removeEventListener('visibilitychange',update);
      window.visualViewport?.removeEventListener('resize',keyboardViewport);

      navigator.serviceWorker?.removeEventListener('controllerchange', controlled);
    };
  }, []);

  useEffect(() => {
    if (!target.id) return;
    const line = document.getElementById(`line-${target.id}`);
    line?.focus({ preventScroll: true });
    line?.scrollIntoView({block: 'center'});
  }, [target]);

  function commit(lines: Line[], kind: 'edit' | 'undo' | 'use' = 'edit') {
    const { note, raw, error } = current.current;
    try {
      if (error || raw !== noteRevision()) throw new Error('Storage changed');
      if (lines.length > maxLines || textOf(lines).length > maxChars) {
        setNotice('This note has reached 500 lines or 120,000 characters. Export a copy before removing anything.');
        return false;
      }
      const history = kind === 'undo' ? note.history.slice(0, -1) : kind === 'edit' ? [...note.history, note.lines].slice(-12) : note.history;
      const updated = kind === 'use' ? note.updated : new Date().toISOString();
      const next = { lines, history, updated };
      const json=writeNote(next);
      current.current = {note: next, raw: json, error: false};
      setData(next);
      setFailure(false);
      if (kind !== 'use') {
        setScope(previous=>previous&&lines.some(line=>line.id===previous&&!line.archiveDivider)?previous:'');
        setFromAnswer('');
        setCountAnswer('');
        answerCache.current.clear();
        version.current++;
        setBirthdayList(null);setPersonList(null);setAnswer(null);
        setSuggestions([]);
      }
      return true;
    } catch {
      setFailure(true);
      setNotice('Change not saved. Your last saved note is intact. If another tab changed it, reload and try again.');
      return false;
    }
  }

  function add(allowDuplicate = false, kind:'note'|'todo'='note') {
    const captured = (entryRef.current?.value ?? entry).replace(/[\u2028\u2029]/g,' ').trim();
    if (!captured) return;
    const text=kind==='todo' && !/^\[[xX ]\]\s/.test(captured)?`[ ] ${captured}`:captured;
    const lines=current.current.note.lines;
    if (!allowDuplicate && lines.some(line => line.text === text)) { setDuplicate(kind); return; }
    const addedLine=newLine(text);
    if (commit([...lines, addedLine])) {
      if(entryRef.current)entryRef.current.value='';
      setEntry(''); setDuplicate(null); setNotice(''); entryRef.current?.focus();
      requestAnimationFrame(()=>{const el=document.getElementById(`line-${addedLine.id}`);if(!el)return;const r=el.getBoundingClientRect();if(r.top<0||r.bottom>window.innerHeight)el.scrollIntoView({block:'center'});});
    }
  }

  function previewText(text: string, mode: 'append' | 'replace' | 'edit' | 'merge',before?:string) {
    try {
      const lines = parseText(text);
      if (!lines.length && mode!=='edit') return setNotice('There are no nonblank lines to import.');
      setPreview({ mode, lines,before }); setNotice('');
    } catch { setNotice('This text is too large. Use no more than 500 lines and 120,000 characters.'); }
  }

  function saveTombstones(entries:Parameters<typeof recordTombstones>[0]){
   if(current.current.raw!==noteRevision())return;
   try{const raw=recordTombstones(entries);if(raw)current.current={...current.current,raw};}catch{setNotice('The note was saved, but deletion sync history could not be saved.');}
  }
  const syncedSnapshot=useRef<Line[]|null>(null);
  function undoSync(){if(current.current.note.lines!==syncedSnapshot.current)return false;undo();syncedSnapshot.current=null;return true;}
  useEffect(()=>{configureSyncSession(()=>textOf(current.current.note.lines),receiveCompleteSync);},[]);
  const syncMeta=()=>{
    const ts=(l:Line)=>Date.parse(l.touched??l.created??'')||0;
    const body=current.current.note.lines.map(l=>`T${ts(l).toString(36)}|${plainLine(l)}`);
    const tombs=readTombstones().filter(t=>!current.current.note.lines.some(l=>plainLine(l)===t.text)).slice(0,200).map(t=>`D${Date.parse(t.ts).toString(36)}|${t.text}`);
    return [...body,...tombs].join('\n');
  };
  function receiveCompleteSync(text:string):string {
    try {
      const local=current.current.note.lines;
      if(text.includes('')){
       const incoming:MetaLine[]=[],tombs:MetaLine[]=[];
       for(const raw of text.split('\n')){const m=/^([TD])([0-9a-z]+)\|(.*)$/.exec(raw);if(!m)continue;const ts=parseInt(m[2],36);(m[1]==='T'?incoming:tombs).push({text:m[3],ts});}
       saveTombstones(tombs.map(t=>({text:t.text,ts:new Date(t.ts).toISOString()})));
       const localTombs=readTombstones().map(t=>({text:t.text,ts:Date.parse(t.ts)||0}));
       const {added,removed,conflicts}=reconcile(local,incoming,tombs,newLine,localTombs);
       if(conflicts.length){setPreview({mode:'merge',lines:incoming.map(i=>newLine(i.text))});requestAnimationFrame(()=>document.querySelector('[aria-label="Preview imported lines"]')?.scrollIntoView({block:'center'}));return 'To-do states disagree. Review before merging. No changes made.';}
       if(!added.length&&!removed.length)return `Already in sync. No lines changed. Final check code: ${verifyCode(textOf(local))}. The same code on both devices means identical.`;
       const next=[...local.filter(l=>!removed.includes(l)),...added];
       if(!commit(next)){setPreview({mode:'merge',lines:incoming.map(i=>newLine(i.text))});return 'Could not save automatically. Review or export before retrying.';}
       syncedSnapshot.current=current.current.note.lines;setPreview(null);
       const parts=[added.length?`added ${added.length}`:'',removed.length?`removed ${removed.length}`:''].filter(Boolean).join(', ');
       const message=`Synced: ${parts}. Undo is available. Final check code: ${verifyCode(textOf(next))}. The same code on both devices means identical.`;
       setNotice(message);return message;
      }
      const incoming=parseText(text);
      const {added,duplicates,conflicts}=compareIncoming(local,incoming);
      if(conflicts.length){setPreview({mode:'merge',lines:incoming});requestAnimationFrame(()=>document.querySelector('[aria-label="Preview imported lines"]')?.scrollIntoView({block:'center'}));return 'To-do states disagree. Review before merging. No changes made.';}
      if(!added.length)return `Already in sync. No lines changed. Final check code: ${verifyCode(textOf(local))}. The same code on both devices means identical.`;
      if(!commit([...local,...added])){setPreview({mode:'merge',lines:incoming});return 'Could not save automatically. Review or export before retrying.';}
      syncedSnapshot.current=current.current.note.lines;setPreview(null);
      const message=`Synced: added ${added.length} ${added.length===1?'line':'lines'}, skipped ${duplicates} ${duplicates===1?'duplicate':'duplicates'}. Undo is available. Final check code: ${verifyCode(textOf([...local,...added]))}. The same code on both devices means identical.`;
      setNotice(message);return message;
    }catch{return 'Incoming note is too large. Nothing was changed.';}
  }

  function bump(ids: string[]) {
    const all = current.current.note.lines;
    if (all.some(line => ids.includes(line.id))) commit(all.map(line => ids.includes(line.id) ? {...line, uses: line.uses + 1, touched:new Date().toISOString()} : line), 'use');
  }
  function jump(id: string) { setFromAnswer(id); bump([id]); const target=data.lines.find(l=>l.id===id); if(target)setMobileTab(isTask(target)?'todos':'notes'); setFilter(''); setTasksOnly(false); setDueOnly(false); setStaleOnly(false); setFocusId(''); setTarget({id,delay:Date.now()}); }
  function undo() {
    const note = current.current.note;
    const snapshot = note.history.at(-1);
    if (!snapshot) return;
    const before = new Map(note.lines.map(line => [line.id,line]));
    const now = new Date().toISOString();
    const restored = snapshot.map(line => {
      const live=before.get(line.id);
      return {...line,uses:live?.uses??line.uses,touched:live&&plainLine(live)===plainLine(line)?live.touched:now};
    });
    if (commit(restored, 'undo')) {
      const kept=new Set(restored.map(plainLine));
      saveTombstones(note.lines.filter(line=>!kept.has(plainLine(line))).map(line=>({text:plainLine(line),ts:now})));
      setEditing(null);setNotice('Last note change undone.');
    }
  }
  function deleteLine(line:Line){
    const remaining=current.current.note.lines.filter(l=>l.id!==line.id);
    if(commit(remaining)){
      if(!remaining.some(l=>plainLine(l)===plainLine(line)))saveTombstones([{text:plainLine(line),ts:new Date().toISOString()}]);
      setRowMenu('');setNotice('Line deleted.');
    }
  }
  function fixAllGrammar(){
   let changed=0;
   const next=data.lines.map(line=>{if(line.archiveDivider)return line;const fixed=fixGrammar(line.text);if(fixed!==line.text)changed++;return fixed===line.text?line:{...line,text:fixed};});
   if(!changed){setNotice('Grammar already looks tidy.');return;}
   if(commit(next))setNotice(`Grammar fixed on ${changed} ${changed===1?'line':'lines'}. Undo is available.`);
  }
  function download(){
   if(!lockActive())return;
   const data=sealNote(textOf(current.current.note.lines),'SOUPTXT1');
   const url=URL.createObjectURL(new Blob([data],{type:'text/plain;charset=utf-8'}));
   const a=document.createElement('a');a.href=url;a.download='soup-notes-encrypted.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function saveLockedBackup(){
   try{
    const raw=localStorage.getItem(sealedKey);if(!raw)throw new Error();
    const url=URL.createObjectURL(new Blob([raw],{type:'text/plain;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download='soup-notes-recovery.txt';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   }catch{setLockError('Could not download the encrypted copy. The note was not changed.');}
  }
  function wipeLockedNote(){
   if(!locked||resetText!=='DELETE LOCAL NOTE')return;
   try{eraseNote();closeLock();resetSignal.current?.postMessage('reset');location.reload();}
   catch{setLockError('Could not finish starting over. Try reloading the app.');}
  }
  async function handleLock(byPasskey=false,phrase=pass,confirm=repeat){
   if(lockRequest.current)return;
   lockRequest.current=true;
   setLockError('');setLocking(true);
   try{
    if(locked){const raw=localStorage.getItem(sealedKey);if(!raw)throw new Error('Missing note');if(byPasskey)await unlockWithPasskey(raw);else await unlockNote(raw,phrase);finishMigration();}
    else{
     if(phrase!==confirm)throw new Error('Passphrases do not match.');
     if(!phrase)throw new Error('Enter a non-empty passphrase.');
     await createLock(phrase);migrateNote(current.current.raw);
    }
    if(!locked)void navigator.storage?.persist?.().catch(()=>{});
    const opened=readNote();if(opened.error)throw new Error('Unreadable note');
    if(!byPasskey)setSetting('soup-lock-method',(locked?unlockPattern:patternMode)?'pattern':'text');
    setPatternMode(false);
    current.current=opened;setData(opened.note);setFailure(false);setLocked(false);setPass('');setRepeat('');setNotice(locked?'':'Note is encrypted in this browser.');
   }catch(e){closeLock();setLockError(locked?(byPasskey?'Passkey could not unlock this note. Use your passphrase.':'Could not unlock. Check your passphrase.'):e instanceof Error&&['Passphrases do not match.','Enter a non-empty passphrase.'].includes(e.message)?e.message:'Could not enable encryption. The previous note was kept.');}
   finally{lockRequest.current=false;setLocking(false);}
  }
  async function addPasskey(){
   setLocking(true);setLockError('');try{const raw=localStorage.getItem(sealedKey);if(!raw)throw new Error();await enrollPasskey(raw);setHasPasskey(true);setNotice('Passkey added on this browser. Keep your passphrase for backups and recovery.');}
   catch{setLockError('Passkey encryption could not be enabled. Your passphrase still works.');}finally{setLocking(false);}
  }
  async function changePassphrase(oldPass=currentPass,newPass=pass,confirmPass=repeat){
   setLockError('');
   if(!newPass||newPass!==confirmPass){setLockError('Enter and repeat the new passphrase.');return;}
   setLocking(true);
   try{
    const raw=localStorage.getItem(sealedKey);if(!raw)throw new Error('Missing encrypted note');
    await rotatePassphrase(raw,oldPass,newPass,sealed=>{if(localStorage.getItem(sealedKey)!==raw)throw new Error('Note changed');localStorage.setItem(sealedKey,sealed);});
    setSetting('soup-lock-method',patternMode?'pattern':'text');
    setPatternMode(false);
    if(hasPasskey)localStorage.removeItem(passkeySlot);
    setHasPasskey(false);current.current=readNote();setChanging(false);setPass('');setRepeat('');setCurrentPass('');
    setNotice('Passphrase changed on this browser. Existing backups still use their original passphrase.');
   }catch(e){setLockError(e instanceof Error&&e.message==='Current passphrase did not match.'?e.message:'Could not change the passphrase. Reload to check the note.');}
   finally{setLocking(false);}
  }
  async function restoreBackup(){
   setLockError('');setLocking(true);try{const text=await openTextBackup(backupPending,pass);setBackupPending('');setPass('');previewText(text,'merge');requestAnimationFrame(()=>document.querySelector('[aria-label="Preview imported lines"]')?.scrollIntoView({block:'center'}));}
   catch{setLockError('Could not decrypt. Check the backup and its passphrase.');}finally{setLocking(false);}
  }
  function cancel() {
    ++job.current; inFlight.current = false; cancelAi(); setBusy(false); setAi({kind: 'idle'}); setNotice('Stopped. Your note is unchanged.');
  }
  const noteLines=useMemo(()=>data.lines.filter(line=>!line.archiveDivider),[data.lines]);
  const activeScope=scope&&noteLines.some(line=>line.id===scope)?scope:'';
  const askableLines=useMemo(()=>activeScope?noteLines.filter(line=>line.id===activeScope):noteLines,[noteLines,activeScope]);
  const birthdayFromNote=(q:string)=>birthdayAnswer(q,askableLines.map(line=>({id:line.id,text:plainLine(line)})));
  const retirePrecompute=useCallback((id?:number)=>{
    if(id!==undefined&&precomputeJob.current!==id)return;
    precomputeJob.current++;
    if(precomputeActive.current!==null){precomputeActive.current=null;cancelAi();}
  },[]);
  async function ask(mode: 'setup' | 'ask' | 'suggest', q = question.trim(), tierOverride?: 'standard'|'strong') {
    const tier = tierOverride ?? aiTier;
    setBirthdayList(null);setPersonList(null);
    if(mode==='ask'){
      const who=personQuestion(q);
      if(who){setAnswer(null);setCountAnswer('');setFromAnswer('');
        const sources=askableLines.map(line=>({id:line.id,text:plainLine(line)}));
        const category=categoryLines(who,askableLines);
        setPersonList({who,lines:category?category.map(line=>({id:line.id,text:plainLine(line)})):personNotes(who,sources)});return;}
      if(isBirthdayList(q)){
        const entries=birthdayEntries(askableLines.map(line=>({id:line.id,text:plainLine(line)})));
        setCountAnswer('');setFromAnswer('');setAnswer(null);setBirthdayList(entries);return;
      }
      const category=categoryLines(q,askableLines);
      if(category){
        setCountAnswer('');setFromAnswer('');
        const sources=category.map(line=>({id:line.id,text:plainLine(line)}));
        bump(sources.map(s=>s.id));setAnswer({kind:'related',sources});return;
      }
      const lastTime=lastTimeAnswer(q,askableLines.map(line=>({id:line.id,text:plainLine(line),date:line.date,created:line.created})));
      if(lastTimeQuestion(q)){
        setCountAnswer('');setFromAnswer('');
        if(lastTime&&lastTime.kind==='ok'){const result:AnswerResult={kind:'ok',answer:lastTime.answer,sources:[lastTime.source]};bump([lastTime.source.id]);setAnswer(result);return;}
        setAnswer({kind:'low'});return;
      }
      const yesNo=yesNoAnswer(q,askableLines.map(line=>({id:line.id,text:plainLine(line)})));
      if(yesNoQuestion(q)&&(!yesNo||yesNo.kind==='none')){setCountAnswer('');setFromAnswer('');setAnswer({kind:'low'});return;}
      if(yesNo&&(yesNo.kind==='ok'||yesNo.kind==='conflict')){
        setCountAnswer('');setFromAnswer('');
        const result:AnswerResult=yesNo.kind==='ok'?{kind:'ok',answer:yesNo.answer,sources:[yesNo.hits[0]]}:{kind:'conflict',sources:yesNo.hits};
        bump(result.sources.map(s=>s.id));setAnswer(result);return;
      }
      const born=bornAnswer(q,askableLines.map(line=>({id:line.id,text:plainLine(line)})));
      if(born&&(born.kind==='ok'||born.kind==='conflict')){
        setCountAnswer('');setFromAnswer('');
        const result:AnswerResult=born.kind==='ok'?{kind:'ok',answer:born.answer,sources:[born.hits[0].source]}:{kind:'conflict',sources:born.hits.map(h=>h.source)};
        bump(result.sources.map(s=>s.id));setAnswer(result);return;
      }
      const found=birthdayFromNote(q);
      if(found){
        setCountAnswer('');setFromAnswer('');
        const first=found[0], conflict=first && found.find(l=>(l.key!==first.key||(l.year!==undefined&&first.year!==undefined&&l.year!==first.year)));
        const result:AnswerResult=!first?{kind:'low'}:conflict?{kind:'conflict',sources:[first.source,conflict.source]}:{kind:'ok',answer:first.answer,sources:[first.source]};
        if(result.kind==='ok'||result.kind==='conflict')bump(result.sources.map(s=>s.id));
        setAnswer(result);return;
      }
      const relation=relationAnswer(q,askableLines.map(line=>({id:line.id,text:plainLine(line)})));
      if(relation&&(relation.kind==='ok'||relation.kind==='conflict')){
        setCountAnswer('');setFromAnswer('');
        const result:AnswerResult=relation.kind==='ok'?{kind:'ok',answer:relation.hits[0].answer,sources:[relation.hits[0].source]}:{kind:'conflict',sources:relation.hits.map(h=>h.source)};
        bump(result.sources.map(s=>s.id));setAnswer(result);return;
      }
      const counted=lineCount(q,askableLines.map(line=>line.text));
      if(counted){setAnswer(null);setCountAnswer(counted);return;}
    }
    setCountAnswer('');
    if (inFlight.current || (mode !== 'setup' && !setup) || (mode === 'ask' && !q)) return;
    if (mode !== 'setup' && !(mode==='ask'?askableLines:noteLines).length) { setAnswer({kind:'empty'}); return; }
    inFlight.current = true;
    // The worker has one reply handler. Stop background work before asking it anything else.
    retirePrecompute();
    const id = ++job.current;
    const started = version.current;
    const startedScope = answerScopeVersion.current;
    const scopeChanged = () => mode === 'ask' && startedScope !== answerScopeVersion.current;
    const lines = mode==='setup' ? [] : mode==='ask' ? askableLines : noteLines;
    const cacheKey=JSON.stringify([activeScope,q]);
    setBusy(true); setAnswer(null); setFromAnswer(''); setNotice('');
    if (mode === 'setup') {setAi({ kind:'loading', loaded:0, total:downloadBytes(tiers[aiTier].models) }); void navigator.storage?.persist?.().catch(()=>{});}
    try {
      const result = mode==='ask' && answerCache.current.has(cacheKey) ? answerCache.current.get(cacheKey)! : await runAi(status => { if (job.current === id) setAi(status); }, {mode, question: q, lines: lines.map(line => ({id:line.id,text:plainLine(line)})), tier});
      if (job.current !== id) return;
      setAi({kind:'ready'});
      if (mode === 'setup') { setSetup(true); setSetting('soup-ai-ready-v4','yes'); setSetting('soup-ai-installed-tier',aiTier); }
      if (started !== version.current || scopeChanged()) return;
      if (result?.kind === 'suggestions') {setSuggestions(result.questions); if(!result.questions.length) setNotice('No reliable suggested questions found in these lines yet.');}
      else if (result) {
        if (result.kind === 'ok' || result.kind === 'conflict') bump(result.sources.map(s => s.id));
        setAnswer(result);
        if(mode==='ask'){
          if(answerCache.current.size>=30)answerCache.current.delete(answerCache.current.keys().next().value!);
          answerCache.current.set(cacheKey,result);
        }
      }
    } catch (error) {
      if (job.current !== id) return;
      if (scopeChanged()) {setAi({kind:'idle'});return;}
      setAi({ kind:'error', message: describeFailure(error instanceof AiError ? error.failure : {code:'answer'}, navigator.onLine) });
    } finally {
      if (job.current === id) { inFlight.current = false; setBusy(false); }
    }
  }

  const open = useMemo(() => data.lines.filter(line => /^\[ \]\s/.test(line.text)), [data.lines]);
  const displayed = clock;
  const filterTerm = filter.trim();
  const filterClock = dueOnly || staleOnly ? clock : 0;
  const staleLines = useMemo(() => data.lines.filter(line => stale(line, clock)), [data.lines, clock]);
  const visible = useMemo(() => {
    if (focusId) return rank(open.filter(line => line.id === focusId));
    const openLines = tasksOnly ? new Set(open) : null;
    return rank(data.lines.filter(line =>
      !line.archiveDivider &&
      (!dueOnly || isDueSoon(line.text, filterClock)) &&
      (!staleOnly || stale(line, filterClock)) &&
      (!openLines || openLines.has(line)) &&
      (!filterTerm || matches(plainLine(line), filterTerm))));
  }, [data.lines, open, focusId, dueOnly, staleOnly, tasksOnly, filterTerm, filterClock]);
  const moveTop = (line: Line) => {
    const rest=data.lines.filter(l=>l.id!==line.id);
    const pins=rest.filter(l=>l.pinned);
    if (!line.pinned) commit([...pins,line,...rest.filter(l=>!l.pinned)]);
  };
  const togglePin = (line:Line) => {
    const rest=data.lines.map(l=>l.id===line.id?{...l,pinned:!l.pinned}:l);
    if(!line.pinned && rest.filter(l=>l.pinned).length>3) {setNotice('You can pin up to three lines.');return;}
    commit([...rest.filter(l=>l.pinned),...rest.filter(l=>!l.pinned)]);
  };
  const toggleDone = (line: Line) => {
    const next = changeTick(line.text);
    const now = new Date().toISOString();
    commit(data.lines.map(l=>l.id===line.id?{...l,text:next,touched:now,doneAt:/^\[[xX]\]\s/.test(next)?now:undefined}:l));
  };
  const sourceAge = (id:string) => {
    const line=data.lines.find(l=>l.id===id);
    if(!line?.date && !line?.created) return 'Age unavailable';
    let age:number;
    if(line.date){
      const dated=new Date(`${line.date}T00:00:00Z`);
      if(!Number.isFinite(+dated)||dated.toISOString().slice(0,10)!==line.date) return 'Age unavailable';
      const today=new Date(displayed);
      today.setTime(displayed-today.getTimezoneOffset()*60_000);
      const todayStamp=Date.parse(`${today.toISOString().slice(0,10)}T00:00:00Z`);
      age=(todayStamp-+dated)/86_400_000;
    }else{
      age=Math.floor(Math.max(0,displayed-Date.parse(line.created!))/86_400_000);
      if(!Number.isFinite(age)) return 'Age unavailable';
    }
    return age<0 ? `Dated ${line.date}` : age===0 ? 'Today' : `${age} day${age===1?'':'s'} old`;
  };
  function answerText(result:AnswerResult){
    if(result.kind==='ok')return `${result.answer}\n\nSources:\n${result.sources.map(s=>s.text).join('\n')}`;
    if(result.kind==='related')return result.sources.map(s=>s.text).join('\n');
    if(result.kind==='conflict')return `These lines may disagree:\n${result.sources.map(s=>s.text).join('\n')}`;
    return result.kind==='empty'?'No lines to ask about.':'Not found in the note.';
  }
  async function copyAnswer(){if(!answer)return;try{await navigator.clipboard.writeText(answerText(answer));setNotice('Answer and sources copied.');}catch{setNotice('Could not copy the answer.');}}
  function saveAnswer(){
    if(answer?.kind!=='ok')return;
    const local=new Date();local.setMinutes(local.getMinutes()-local.getTimezoneOffset());
    const line={...newLine(answer.answer.trim()),date:local.toISOString().slice(0,10)};
    if(commit([...data.lines,line]))setNotice('Answer saved as a dated line.');
  }
  function batch(mode:'move'|'delete'|'archive'){
    let candidates=data.lines.filter(line=>selected.includes(line.id));
    if(mode==='archive')candidates=candidates.filter(line=>done(line)&&!line.pinned);
    if(mode==='move')candidates=candidates.filter(line=>!line.pinned);
    if(!candidates.length){setNotice('No selected lines can use that action.');return;}
    let rest=data.lines.filter(line=>!candidates.includes(line));
    if(mode==='move')rest=[...rest.filter(l=>l.pinned),...candidates,...rest.filter(l=>!l.pinned)];
    if(mode==='archive'){
      const divider=rest.findIndex(l=>l.archiveDivider);
      if(divider<0)rest.push({...newLine('---'),archiveDivider:true});
      rest.push(...candidates);
    }
    if(commit(rest)){setSelected([]);setMultiple(false);setNotice('Selection updated. Undo is available.');}
  }
  async function reset(){
    cancel();clearSoundCheckpoint();
    await Promise.all(['soup-ai-assets-v2','soup-ai-assets-v3','soup-ai-assets-v4'].map(name=>caches.delete(name)));
    localStorage.removeItem('soup-ai-ready-v2');
    localStorage.removeItem('soup-ai-ready-v3');
    localStorage.removeItem('soup-ai-ready-v4');
    eraseNote();closeLock();
    resetSignal.current?.postMessage('reset');
    location.reload();
  }
  const merge=preview?.mode==='merge'?compareIncoming(data.lines,preview.lines):null;
  const filterLabel = focusId ? 'Showing one open to-do' : staleOnly ? 'Showing lines untouched for 90 days' : [dueOnly ? 'due soon or overdue' : '', tasksOnly ? 'open to-dos' : '', filter.trim() ? `matches for “${filter.trim()}”` : ''].filter(Boolean).join(' · ');
  function showAll(){setFilter('');setTasksOnly(false);setFocusId('');setStaleOnly(false);setDueOnly(false);}
  function changeAnswerScope(next:string){
    if(next===scope)return;
    answerScopeVersion.current++;
    setScope(next);
    setAnswer(null);setBirthdayList(null);setPersonList(null);setCountAnswer('');setFromAnswer('');
  }
  function openAsk(focus=false){setMobileTab('ask');requestAnimationFrame(()=>{const el=document.querySelector<HTMLElement>(focus?'[aria-label="Question"]':'#ask');el?.focus({preventScroll:true});el?.scrollIntoView({block:'center'});});}
  function nextPrompt(){
   const all=learnPrompts.map((_,i)=>i);
   let stored:unknown;
   try{stored=JSON.parse(setting('soup-learn-asked')||'[]');}catch{stored=[];}
   const valid=Array.isArray(stored)?stored.filter((i):i is number=>Number.isInteger(i)&&i>=0&&i<all.length):[];
   const asked=[...new Set(valid)];
   const open=all.filter(i=>!asked.includes(i));
   const pool=open.length ? open : all.length<2 ? all : all.filter(i=>i!==valid.at(-1));
   const pick=pool[Math.floor(Math.random()*pool.length)];
   setSetting('soup-learn-asked',JSON.stringify(open.length?[...asked,pick]:[pick]));
   return pick;
  }
  function savePromptAnswer(){
    if(learn===null)return;
    const response=learnAnswer.replace(/[\u2028\u2029]/g,' ').trim();
    if(!response)return;
    const prompt=learnPrompts[learn];
    const text=/^(?:no|nope|nah|none|nothing)$/i.test(response)&&prompt[3]?prompt[3]:prompt[2].replace('{a}',()=>response[0].toUpperCase()+response.slice(1));
    const lines=current.current.note.lines;
    if(lines.some(line=>line.text===text))setNotice('That answer is already in your note.');
    else {
      if(!commit([...lines,newLine(text)]))return;
      setNotice('');
    }
    setLearnAnswer('');
    setLearn(nextPrompt());
    requestAnimationFrame(()=>document.querySelector<HTMLInputElement>('[aria-label="Your answer"]')?.focus());
  }
  function backToNotes(focus=false){requestAnimationFrame(()=>{const el=focus?entryRef.current:document.querySelector<HTMLElement>('#note');el?.focus({preventScroll:true});el?.scrollIntoView({block:'nearest'});});}
  function backToAnswer(id:string){setMobileTab('ask');requestAnimationFrame(()=>{const source=document.getElementById(`source-${id}`);source?.focus({preventScroll:true});source?.scrollIntoView({block:'center'});});setFromAnswer('');}
  const formatBytes=(n:number)=>n<1000?`${n} B`:n<1_000_000?`${(n/1000).toFixed(1)} KB`:`${(n/1_000_000).toFixed(1)} MB`;
  useEffect(()=>{if(!notice)return;const t=setTimeout(()=>setNotice(''),5000);return()=>clearTimeout(t);},[notice]);
  useEffect(()=>{
   if(!setup||busy||!data.lines.length)return;
   answerCache.current.clear();
   const id=++precomputeJob.current;
   const scoped=()=>data.lines.filter(line=>!line.archiveDivider).map(line=>({id:line.id,text:plainLine(line)}));
   const t=setTimeout(async()=>{
    if(inFlight.current||id!==precomputeJob.current)return;
    precomputeActive.current=id;
    try{
     const suggestion=await runAi(()=>{},{mode:'suggest',question:'',lines:scoped(),tier:aiTier});
     if(id!==precomputeJob.current||!suggestion||suggestion.kind!=='suggestions')return;
     for(const q of suggestion.questions.slice(0,5)){
      if(id!==precomputeJob.current)return;
      const key=JSON.stringify(['',q]);
      if(answerCache.current.has(key))continue;
      const result=await runAi(()=>{},{mode:'ask',question:q,lines:scoped(),tier:aiTier});
      if(id!==precomputeJob.current)return;
      if(result&&result.kind!=='suggestions'){if(answerCache.current.size>=30)answerCache.current.delete(answerCache.current.keys().next().value!);answerCache.current.set(key,result);}
     }
    }catch{/* pre-caching is best effort */}
    finally{if(precomputeActive.current===id)precomputeActive.current=null;}
   },5000);
   return()=>{clearTimeout(t);retirePrecompute(id);};
  },[setup,busy,data.updated,aiTier,retirePrecompute]);
  const saveLabel = failure ? 'SAVE UNAVAILABLE' : 'ENCRYPTED ON THIS DEVICE';
  const renderLines=(rows:Line[])=>(
        <ol className="lines">
          {rows.map(line => <li tabIndex={-1} id={`line-${line.id}`} key={line.id} onTouchStart={e=>{const t=e.touches[0];swipe.current=t?{x:t.clientX,y:t.clientY}:null;}} onTouchEnd={e=>{const start=swipe.current,t=e.changedTouches[0];swipe.current=null;if(!start||!t||multiple||editing)return;const dx=t.clientX-start.x,dy=t.clientY-start.y;if(Math.abs(dx)<75||Math.abs(dy)>35)return;if(dx>0&&/^\[[xX ]\]\s/.test(line.text))toggleDone(line);else if(dx<0)setRowMenu(line.id);}} className={`${line.pinned?'pinned':''} ${done(line)?'done':''} ${staleOnly?'stale':''} ${fromAnswer===line.id?'cited':''} ${editing?.id===line.id?'editing':''}`}>
            {multiple && <label className="select-line"><input type="checkbox" aria-label={`Select line: ${line.text}`} checked={selected.includes(line.id)} onChange={e=>setSelected(e.target.checked?[...selected,line.id]:selected.filter(id=>id!==line.id))}/> SELECT</label>}
            {editing?.id === line.id ? <form className="edit" onSubmit={e=>{e.preventDefault();const text=editing.text.trim();if(text===line.text&&(editing.date||undefined)===line.date){setEditing(null);return;}if(text && commit(data.lines.map(l=>l.id===line.id?{...l,text,archiveDivider:text==='---' && l.archiveDivider,date:editing.date || undefined,touched:new Date().toISOString(),doneAt:/^\[[xX]\]\s/.test(text) ? l.doneAt ?? new Date().toISOString() : undefined}:l))) setEditing(null);}}>
              <input aria-label="Edit line" value={editing.text} ref={field=>{if(field && document.activeElement?.closest('.edit')===null)field.focus();}} onChange={e=>setEditing({...editing,text:e.target.value.replace(/[\u2028\u2029]/g,' ')})} autoComplete="off" spellCheck={false} required />
              <div className="row wrap small"><label>DATE <input aria-label="Line date" type="date" value={editing.date ?? ''} onChange={e=>setEditing({...editing,date:e.target.value})}/></label><button aria-label="Save">DONE</button><button type="button" className="secondary" onClick={()=>setEditing(null)}>CANCEL</button></div>
            </form> : <>
              <div>{/(?:https?:\/\/|#[\p{L}\p{N}_-])/u.test(line.text) ? <div className="line-text"><LineContent text={plainLine(line)} tag={tag=>{showAll();setFilter(tag);}}/></div> : <button className="line-text" title="Edit line" onClick={()=>{setRowMenu('');setEditing({id:line.id,text:line.text,date:line.date});}}>{plainLine(line)}</button>}{line.created&&<small className="line-meta">Added {new Date(line.created).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'})}</small>}</div>
              <div className="line-actions small"><button className="secondary edit-quick" aria-label={`Edit line: ${line.text}`} onClick={()=>{setRowMenu('');setEditing({id:line.id,text:line.text,date:line.date});}}>EDIT</button>{isTask(line)&&<button className="secondary" onClick={()=>toggleDone(line)} aria-label={`Toggle to-do: ${line.text}`}>{/^\[[xX]\]\s/.test(line.text)?'REOPEN':/^\[ \]\s/.test(line.text)?'DONE':'TO-DO'}</button>}<button type="button" className="secondary delete-line" aria-label={`Delete line: ${line.text}`} title="Delete line" onClick={()=>deleteLine(line)}><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/></svg></button><button className="secondary row-menu" aria-label={`Actions for: ${line.text}`} aria-expanded={rowMenu===line.id} onClick={()=>setRowMenu(rowMenu===line.id?'':line.id)}>•••</button>{dueOnly&&dueDate(line.text)&&<span>DUE {dueDate(line.text)}</span>}{heatmap && <span title="AI citations and explicit jumps" className="uses" aria-label={`${line.uses} uses`}>{line.uses ? `${'■'.repeat(Math.min(5,line.uses))} ${line.uses}` : '0 USES'}</span>}</div>
              {rowMenu===line.id && <div className="row wrap small row-options">{!isTask(line)&&<button className="secondary" onClick={()=>{toggleDone(line);setRowMenu('');}}>MAKE TO-DO</button>}<button className="secondary" aria-label={`Move to top: ${line.text}`} disabled={!!line.pinned} onClick={()=>{moveTop(line);setRowMenu('');}}>MOVE TO TOP</button><button className="secondary" aria-label={`${line.pinned?'Unpin':'Pin'}: ${line.text}`} aria-pressed={!!line.pinned} onClick={()=>{togglePin(line);setRowMenu('');}}>{line.pinned?'UNPIN':'PIN'}</button><button className="secondary" onClick={()=>{changeAnswerScope(line.id);setRowMenu('');openAsk(true);}}>ASK ABOUT THIS LINE</button></div>}
              {fromAnswer===line.id && <button className="secondary back-answer" onClick={()=>backToAnswer(line.id)}>BACK TO ANSWER</button>}

            </>}
          </li>)}
        </ol>
  );
  const drawMode=locked?unlockPattern:patternMode;
  const lockPanel=<section className="box" id="note-lock" aria-label="Note encryption">
   {locked?<h2>Unlock Soup Notes</h2>:<h2>Encrypt your note</h2>}
   <p>{locked?'Unlock the notes on this device.':'Choose a passphrase. This encrypts notes, undo history and deletions in this browser, and lets you download encrypted backups. Keep the passphrase somewhere safe. There is no reset that retains the notes.'}</p>
   {locked&&<details className="lock-recovery" aria-label="Start over">
    <summary>Forgot passphrase? Start over</summary>
    <p>{hasPasskey?'Try your passkey first. ':''}Starting over permanently deletes this browser’s note and undo history. Other devices and downloaded backups are unchanged. You can keep an encrypted copy first; opening it still requires the old passphrase.</p>
    <button type="button" className="secondary" onClick={saveLockedBackup}>KEEP ENCRYPTED COPY</button>
    <form onSubmit={e=>{e.preventDefault();if(!locking)wipeLockedNote();}}><label>Type DELETE LOCAL NOTE to confirm<input aria-label="Start over confirmation" autoComplete="off" value={resetText} onChange={e=>setResetText(e.target.value)}/></label><button type="submit" disabled={locking||resetText!=='DELETE LOCAL NOTE'}>DELETE LOCAL NOTE</button></form>
   </details>}
   <div className="lock-dock">
   {lockError&&<p role="status">{lockError}</p>}
   <div className="row wrap small"><button type="button" className="secondary" aria-pressed={drawMode} disabled={locking} onClick={()=>{if(locked)setUnlockPattern(!drawMode);else setPatternMode(!drawMode);setPass('');setRepeat('');setLockError('');}}>{drawMode?'USE PASSPHRASE':'USE PATTERN'}</button>
    {locked&&hasPasskey&&<button type="button" className="secondary" disabled={locking} onClick={()=>void handleLock(true)}>UNLOCK WITH PASSKEY</button>}
   </div>
   {drawMode?<><p className="meta">{locked?'Draw your pattern to unlock.':'Draw a pattern twice. Patterns are quick but much easier to guess than a passphrase, and anyone who sees you draw it can open your notes.'}</p>
    <PatternLock label={locked?'Unlock pattern':'Set pattern'} onDraw={pattern=>{if(locked){void handleLock(false,pattern,pattern);}else if(!pass){setPass(pattern);setNotice('Draw the same pattern again to confirm.');}else{setRepeat(pattern);void handleLock(false,pass,pattern);}}}/>
    {pass&&!locked&&<p className="meta">Pattern drawn once. Draw it again to confirm.</p>}
   </>:<form onSubmit={e=>{e.preventDefault();void handleLock();}}>
    <label>Passphrase <input type="password" aria-label="Note passphrase" autoComplete={locked?'current-password':'new-password'} value={pass} aria-describedby={locked?undefined:'passphrase-hint'} onChange={e=>setPass(e.target.value)} required/></label>
    {!locked&&<p id="passphrase-hint" className="meta" aria-live="polite">{passphraseHint(pass)} Length is only a guide to how hard it is to guess. The encryption is the same at every length.</p>}
    {!locked&&<label>Repeat passphrase <input type="password" aria-label="Repeat note passphrase" autoComplete="new-password" value={repeat} onChange={e=>setRepeat(e.target.value)} required/></label>}
    <button disabled={locking}>{locked?'UNLOCK':'ENCRYPT NOTE'}</button>
   </form>}
   </div>

  </section>;
  if(locked||!lockActive())return <main className={locked?"page lock-page":"page"}><header className="app-header"><div className="app-title"><h1>Soup Notes</h1><span className="app-version">V.{release.version.split('.').at(-1)}</span></div></header>{lockPanel}</main>;
  return (
    <main className={`page text-${size} tab-${mobileTab}`} onKeyDown={e=>{ if(!e.altKey || e.ctrlKey || e.metaKey) return; const keys:Record<string,()=>void>={a:()=>backToNotes(true),f:()=>document.querySelector<HTMLInputElement>('[aria-label="Find in note"]')?.focus(),q:()=>openAsk(true),u:undo,s:download};if(keys[e.key.toLowerCase()]){e.preventDefault();keys[e.key.toLowerCase()]();}}}>
      {notice&&notice!=='Line deleted.'&&<p className="notice app-toast" role="status">{notice}</p>}
      <nav className="mobile-tabs" role="tablist" aria-label="Sections">
       {(['todos','notes','ask','settings'] as const).map(tab=><button key={tab} role="tab" aria-selected={mobileTab===tab} className={mobileTab===tab?'active':''} onClick={()=>setMobileTab(tab)}>{tab==='ask'?'AI CHAT':tab==='todos'?'TO-DOS':tab==='notes'?'NOTES':'SETTINGS'}</button>)}
      </nav>
      <header className="app-header"><div className="app-title"><h1>Soup Notes</h1><span className="app-version">{data.lines.filter(l=>!l.archiveDivider).length} {data.lines.filter(l=>!l.archiveDivider).length===1?'note':'notes'} · {formatBytes(new Blob([textOf(data.lines)]).size)}</span><span className="app-version" title={`Release ${release.version}${shell?' · Available offline':''}`}>V.{release.version.split('.').at(-1)}</span></div>
      </header>
      {newVersion&&<p className="notice" role="status">New version available. <button className="secondary" onClick={()=>location.reload()}>RELOAD APP</button></p>}
      <div className="top-controls no-print">
      <section className="box capture-box" aria-label="Add to your note">
        <form className="capture-row capture-inline" onSubmit={e=>{e.preventDefault();add(false,mobileTab==='todos'&&matchMedia('(max-width:849px)').matches?'todo':'note');}}>
          <input aria-label="New line" ref={entryRef} value={entry} onChange={e=>{setEntry(e.target.value);setDuplicate(null);}} onPaste={e=>{const text=e.clipboardData.getData('text/plain');if (/\r|\n|\u2028|\u2029/u.test(text.trim())) {e.preventDefault();previewText(text,'append');}}} maxLength={240} autoComplete="off" spellCheck={false} placeholder="Write a line" />
          <button type="submit" className="add-note">ADD NOTE</button><button type="button" className="secondary add-todo" onClick={()=>add(false,'todo')}>ADD TO-DO</button>
        </form>
        {duplicate&&<p role="status">This line already exists. <button onClick={()=>add(true,duplicate)}>ADD ANYWAY</button></p>}
      </section>
      <section className="box ask-box" aria-labelledby="ask">
        <h2 id="ask" tabIndex={-1}>ASK YOUR NOTE</h2>
        <form className="row capture-row" onSubmit={e=>{e.preventDefault();void ask('ask');}}><input aria-label="Question" value={question} onChange={e=>setQuestion(e.target.value)} placeholder="Ask a question…" autoComplete="off" spellCheck={false} maxLength={240}/><button type="submit" disabled={busy || (!setup && !lineCount(question,[]) && !birthdayFromNote(question) && !isBirthdayList(question) && !personQuestion(question) && !relationQuery(question) && !bornQuestion(question) && !categoryLines(question,askableLines) && !yesNoQuestion(question) && !lastTimeQuestion(question))}>ASK</button></form>
        {activeScope && <div className="row wrap small"><span>Asking about one line.</span><button className="secondary" onClick={()=>changeAnswerScope('')}>ASK WHOLE NOTE</button></div>}

        <div className="row wrap small">{(['standard','strong'] as const).map(t=><button key={t} className="secondary" aria-pressed={aiTier===t} onClick={()=>{setAiTier(t);if(!(setup&&setting('soup-ai-installed-tier')===t))void ask('setup',undefined,t);}} disabled={busy||(setup&&setting('soup-ai-installed-tier')===t)}>{t==='standard'?`STANDARD · ${megabytes(downloadBytes(tiers.standard.models))} MB`:`STRONGER · ${megabytes(downloadBytes(tiers.strong.models))} MB`}{setup&&setting('soup-ai-installed-tier')===t?' ✓':''}</button>)}{busy&&<button className="secondary" onClick={cancel}>STOP AI</button>}</div>
        <div className="row wrap small"><button className="secondary" aria-pressed={learn!==null} onClick={()=>{setLearn(learn===null?nextPrompt():null);setLearnAnswer('');}}>ASK ME SOMETHING</button></div>
        {learn!==null&&<form onSubmit={e=>{e.preventDefault();savePromptAnswer();}}>
         <p><strong>{learnPrompts[learn][1]}</strong></p>
         <div className="row capture-row"><input aria-label="Your answer" value={learnAnswer} onChange={e=>setLearnAnswer(e.target.value)} autoComplete="off" maxLength={240}/><button type="submit" disabled={!learnAnswer.trim()}>SAVE ANSWER</button></div>
         <div className="row wrap small"><button type="button" className="secondary" onClick={()=>{setLearnAnswer('');setLearn(nextPrompt());}}>SKIP</button><button type="button" className="secondary" onClick={()=>{setLearn(null);setLearnAnswer('');}}>DONE</button></div>
        </form>}
        {!setup && !busy && <p className="meta">One-time download kept on this device. Standard is recommended; Stronger has a bigger retriever but is slower per question.</p>}
        {setup && !busy && ai.kind !== 'error' && <p className="meta">ON-DEVICE AI SET UP · {tiers[aiTier].label} · Works offline while this browser keeps its files.</p>}
        {busy && (ai.kind === 'loading' ? <><progress aria-label="AI setup progress" value={Math.min(ai.loaded,ai.total)} max={ai.total}/><p className="meta">Preparing AI · {megabytes(ai.loaded)} / {megabytes(ai.total)} MB</p></> : <p role="status">{ai.kind==='scanning'?`Checking ${ai.checked} of ${ai.total} lines…`:'Working on this device…'}</p>)}
        {ai.kind==='error' && !busy && <p className="notice app-error" role="status">{ai.message}</p>}
        {countAnswer&&<p className="answer" role="status">{countAnswer} <small>Counted from the note without AI.</small></p>}
        {personList&&<div className="answer" aria-live="polite">
          <p className="answer-label">{personList.lines.length} {personList.lines.length===1?'LINE':'LINES'} ABOUT {personList.who}</p>
          {personList.lines.length===0?<p>No lines explicitly mention that name. Try the name or nickname as written in your note.</p>:personList.lines.map(source=><button key={source.id} id={`source-${source.id}`} className="source-line" onClick={()=>jump(source.id)} aria-label={`Jump to source: ${source.text}`}>{source.text}</button>)}
        </div>}
        {birthdayList&&<div className="answer" aria-live="polite">
          <p className="answer-label">{birthdayList.length?`${birthdayList.length} ${birthdayList.length===1?'BIRTHDAY ENTRY':'BIRTHDAY ENTRIES'}`:'NO BIRTHDAY DATES FOUND'}</p>
          {birthdayList.length===0?<p>No lines in your note match a recorded birthday or birth date.</p>:birthdayList.map(({source,answer:recorded})=><button key={source.id} id={`source-${source.id}`} className="source-line" onClick={()=>jump(source.id)} aria-label={`Jump to source: ${source.text}`}>{source.text}{recorded.includes('day/month order is unclear')&&<small>Day/month order is unclear.</small>}</button>)}
        </div>}
        {answer && <div className={`answer ${answer.kind==='low'?'no-evidence':''}`} aria-live="polite">
          {answer.kind==='ok' && <><p className="answer-label">FROM YOUR NOTE</p><p className="answer-text">{answer.answer}</p></>}
          {answer.kind==='conflict' && <p className="answer-text">These lines may disagree. Check both before relying on either.</p>}
          {answer.kind==='low' && (answer.sources?.length ? <><p className="answer-label">NO DIRECT ANSWER FOUND</p><p>The related lines below might have it.</p></> : <><p className="answer-label">NOT IN YOUR NOTE YET</p><p>Nothing in your note answers this. Add a line about it, then ask again.</p></>)}
          {answer.kind==='empty' && <p>Add a line first.</p>}
          {('sources' in answer) && !!answer.sources?.length && <p className="answer-label">{answer.sources.length===1?'RELATED LINE':`${answer.sources.length} RELATED LINES`}</p>}
          {('sources' in answer) && answer.sources?.map(s=><button key={s.id} id={`source-${s.id}`} className="source-line" onClick={()=>jump(s.id)} aria-label={`Jump to source: ${s.text}`}>{s.text}<small>{sourceAge(s.id)}</small></button>)}
          {(answer.kind==='ok'||answer.kind==='conflict'||answer.kind==='related') && <div className="row wrap small"><button className="secondary" onClick={()=>void copyAnswer()}>COPY ANSWER</button>{answer.kind==='ok' && <button className="secondary" onClick={saveAnswer}>SAVE ANSWER TO NOTE</button>}</div>}
        </div>}
      </section>
      <section className="box" aria-label="Sync"><SyncBoundary><Transfer note={textOf(data.lines)} meta={syncMeta()} receiveComplete={receiveCompleteSync} undoSync={undoSync} preview={text=>{previewText(text,'merge');requestAnimationFrame(()=>document.querySelector('[aria-label="Preview imported lines"]')?.scrollIntoView({block:'center'}));}} download={download}/></SyncBoundary></section>
      </div>
      <section className="box tools-strip" aria-label="Note and backup tools"><section className="more-tools" aria-label="Note tools"><div className="row wrap small"></div>
        <div className="row wrap small"><button className="secondary" disabled={!data.lines.length} onClick={fixAllGrammar}>FIX GRAMMAR</button></div>
        {staleLines.length>0 && <p className="meta">{staleLines.length} untouched for 90+ days. {clock-staleSeen>=7*86_400_000 && <strong>WEEKLY REVIEW · </strong>}<button className="secondary" aria-pressed={staleOnly} onClick={()=>{setFilter('');setFocusId('');setTasksOnly(false);setStaleOnly(!staleOnly);const now=Date.now();setStaleSeen(now);setSetting('soup-stale-seen',String(now));}}>{staleOnly?'SHOW ALL':'REVIEW STALE LINES'}</button></p>}

        </section><section aria-label="Backup and lock">
        <div className="row wrap small">
         <button className="secondary" onClick={download}>ENCRYPTED BACKUP</button><button className="secondary" onClick={()=>location.reload()}>LOCK NOTES</button>
         <button className="secondary" aria-expanded={showMore} onClick={()=>setShowMore(!showMore)}>MORE</button>
         {showMore&&<>{!hasPasskey&&typeof PublicKeyCredential!=='undefined'&&<button className="secondary" disabled={locking} onClick={()=>void addPasskey()}>ADD PASSKEY</button>}

         <button className="secondary" onClick={()=>{setChanging(!changing);setBackupPending('');setPass('');setRepeat('');setCurrentPass('');setLockError('');}}>CHANGE PASSPHRASE</button>
         <button className="secondary" onClick={()=>importRef.current?.click()}>IMPORT .TXT</button></>}
         <input hidden type="file" ref={importRef} accept="text/plain,.txt" onChange={async e=>{const el=e.currentTarget;const f=el.files?.[0];el.value='';if(!f)return;if(f.size>8000000)return setNotice('This backup is too large.');try{const text=await f.text();if(text.startsWith('SOUPTXT1:')||text.startsWith('SOUPDOC1:')){setChanging(false);setCurrentPass('');setRepeat('');setPass('');setLockError('');setBackupPending(text);}else previewText(text,'merge');}catch{setNotice('Could not read the backup.');}}}/>
        </div>
        {changing&&<form className="pass-change" onSubmit={e=>{e.preventDefault();void changePassphrase();}}>
         <p className="meta">This changes the passphrase on this browser only. Older backups keep their original passphrase.{hasPasskey?' Add your passkey again after changing it.':''}</p>
         <label>Current passphrase <input type="password" aria-label="Current passphrase" autoComplete="current-password" value={currentPass} onChange={e=>setCurrentPass(e.target.value)} required/></label>
         <div className="row wrap small"><button type="button" className="secondary" aria-pressed={patternMode} onClick={()=>{setPatternMode(!patternMode);setPass('');setRepeat('');}}>{patternMode?'USE TEXT INSTEAD':'USE PATTERN INSTEAD'}</button></div>
         {patternMode?<><p className="meta">Draw the new pattern twice. Patterns are quicker but easier to guess than words.</p>
          <PatternLock label="New pattern" onDraw={pattern=>{if(!pass){setPass(pattern);}else{setRepeat(pattern);void changePassphrase(currentPass,pass,pattern);}}}/>
          {pass&&<p className="meta">Pattern drawn once. Draw it again to confirm.</p>}
         </>:<>
         <label>New passphrase <input type="password" aria-label="New passphrase" autoComplete="new-password" value={pass} onChange={e=>setPass(e.target.value)} required/></label>
         <p className="meta" aria-live="polite">{passphraseHint(pass)}</p>
         <label>Repeat new passphrase <input type="password" aria-label="Repeat new passphrase" autoComplete="new-password" value={repeat} onChange={e=>setRepeat(e.target.value)} required/></label>
         <button disabled={locking}>SAVE NEW PASSPHRASE</button></>}
        </form>}
        {backupPending&&<form onSubmit={e=>{e.preventDefault();void restoreBackup();}}><label>Backup passphrase <input type="password" aria-label="Encrypted text passphrase" autoComplete="off" value={pass} onChange={e=>setPass(e.target.value)} required/></label><button disabled={locking}>DECRYPT FOR PREVIEW</button><button type="button" className="secondary" onClick={()=>{setBackupPending('');setPass('');setLockError('');}}>CANCEL</button>{lockError&&<p role="status">{lockError}</p>}</form>}
      {lockError&&!backupPending&&<p role="status">{lockError}</p>}</section>
      {showMore&&<><div className="row wrap small"><button className="secondary" aria-expanded={showEncryption} onClick={()=>setShowEncryption(!showEncryption)}>ABOUT ENCRYPTION</button></div>
        {showEncryption&&<p className="meta">Notes, undo history and deletion history are encrypted in this browser. New backups are encrypted and need their passphrase. Wi-Fi sync encrypts pairing details and sends notes over an encrypted direct connection. Display settings and files already exported as plain text are not passphrase-encrypted.</p>}
      <BackupTools text={lockActive()?'':textOf(data.lines)} preview={text=>{previewText(text,'replace');requestAnimationFrame(()=>document.querySelector('[aria-label="Preview imported lines"]')?.scrollIntoView({block:'center'}));}} reset={reset} canReset={!!(data.lines.length||setup)}/></>}
      <section aria-label="More tools">
      {offlineLink && <p className="meta">Use your browser's install or add-to-home-screen menu. The installed icon opens in quick capture. Offline use needs the first online visit; AI needs its separate setup.</p>}<p className="meta">Version {release.version}</p></section>
      </section>
      <section className="box note-box" aria-label="Your note">
        <div className="row wrap"><input aria-label="Find in note" placeholder="Find a line" value={filter} onChange={e=>{setFilter(e.target.value);setFocusId('');}} autoComplete="off" spellCheck={false}/></div>
        <p className="meta" role="status">{visible.length} {visible.length===1?'line':'lines'} · {saveLabel}</p>
        {filterLabel && <div className="row wrap small active-filter"><span>{focusId||staleOnly?filterLabel:`Showing ${filterLabel}`}</span><button className="secondary" onClick={showAll}>SHOW ALL LINES</button></div>}

        {multiple&&<div className="row wrap small"><button disabled={!selected.length} onClick={()=>batch('move')}>MOVE SELECTED UP</button><button disabled={!selected.length} onClick={()=>batch('archive')}>ARCHIVE SELECTED DONE</button><button className="secondary" disabled={!selected.length} onClick={()=>batch('delete')}>DELETE SELECTED</button><button className="secondary" onClick={()=>{setMultiple(false);setSelected([]);}}>EXIT SELECTION</button></div>}
        <div className="line-groups"><section aria-labelledby="note-lines"><h3 id="note-lines">Notes</h3>{renderLines(visible.filter(line=>!isTask(line)))}{!visible.some(line=>!isTask(line))&&<p className="meta">No notes to show.</p>}</section><section aria-labelledby="todo-lines"><h3 id="todo-lines">To-dos</h3>{renderLines(visible.filter(isTask))}{!visible.some(isTask)&&<p className="meta">No to-dos to show.</p>}</section></div>
        {!data.lines.length && <button className="secondary no-print" onClick={()=>{if(commit(sampleLines.map(text=>({...newLine(text),sample:true}))))setNotice('Sample note added. Remove it any time.');}}>TRY A SAMPLE NOTE</button>}
        {data.lines.some(l=>l.sample) && <button className="secondary no-print" onClick={()=>commit(data.lines.filter(l=>!l.sample))}>REMOVE SAMPLE LINES</button>}
        {!!data.lines.length&&!visible.length && <div className="empty"><p>{!data.lines.length ? '' : filter.trim() ? 'No matching lines. Try another search.' : focusId || tasksOnly || dueOnly ? 'No open to-dos in this view.' : 'No lines in this view.'}</p>{data.lines.length ? <button className="secondary" onClick={showAll}>CLEAR VIEW</button> : <button className="secondary" onClick={()=>entryRef.current?.focus()}>ADD THE FIRST LINE</button>}</div>}

        {preview && <div className="answer" role="region" aria-label="Preview imported lines"><strong>{preview.mode==='merge'?'REVIEW MERGE':preview.mode==='edit'?'REVIEW TEXT CHANGES':preview.mode==='replace' ? 'REPLACE THE NOTE?' : 'ADD THESE LINES?'}</strong><p>{merge?`${merge.added.length} new, ${merge.duplicates} exact duplicates skipped. Existing lines stay.`:<>{preview.lines.length} lines. {preview.mode!=='append'?'Your current note stays unchanged until you confirm.':'Each pasted item will be a separate line.'}</>}</p>{!!merge?.conflicts.length&&<p>Both open and completed versions will be kept: {merge.conflicts.join('; ')}.</p>}{preview.before!==undefined&&<><strong>BEFORE</strong><pre>{preview.before}</pre><strong>AFTER</strong></>}<pre>{textOf(merge?.added ?? preview.lines)}</pre><div className="row wrap"><button disabled={!!merge&&!merge.added.length} onClick={()=>{if(preview.before!==undefined&&preview.before!==textOf(data.lines)){setNotice('The note changed. Preview the edit again.');return;}
          let next=merge?[...data.lines,...merge.added]:preview.mode==='append'?[...data.lines,...preview.lines]:preview.lines;
          if(preview.mode==='edit'){
            const old=new Map<string,Line[]>();for(const l of data.lines){const text=plainLine(l);old.set(text,[...(old.get(text)??[]),l]);}
            next=next.map(l=>old.get(plainLine(l))?.shift()??l);
            next=[...next.filter(l=>l.pinned),...next.filter(l=>!l.pinned)];
          }
          if(commit(next)){setPreview(null);setNotice(merge?'Incoming lines merged. Undo is available.':preview.mode==='replace'?'Note restored. Undo brings back the previous note.':'Lines added.');}}}>{merge?'MERGE NEW LINES':preview.mode==='edit'?'APPLY TEXT CHANGES':preview.mode==='replace'?'REPLACE NOTE':'ADD LINES'}</button>{merge&&<button className="secondary" onClick={()=>setPreview({...preview,mode:'replace'})}>CHOOSE REPLACE INSTEAD</button>}<button className="secondary" onClick={()=>setPreview(null)}>CANCEL IMPORT</button></div></div>}
      </section>
      {notice==='Line deleted.'&&<div className="delete-undo no-print"><span role="status">Line deleted.</span><button type="button" className="secondary" onClick={undo}>UNDO DELETE</button></div>}
      <pre className="print-note">{textOf(data.lines)}</pre>

    </main>
  );
}
