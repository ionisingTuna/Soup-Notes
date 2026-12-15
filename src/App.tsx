import SyncBoundary from './SyncBoundary';
import { clearSoundCheckpoint } from './sound-checkpoint';
import { compareIncoming, reconcile, type MetaLine } from './merge';
import { configureSyncSession, subscribeSync, getSyncState } from './sync-session';
import { verifyCode } from './sync-verify';
import { readTombstones, recordTombstones } from './storage';
import { birthdayAnswer } from './birthdays';
import release from '../public/release.json';
import { AiError, describeFailure } from './ai-errors';
import { useEffect, useRef, useState } from 'react';
import { BackupTools } from './BackupTools';
import { LineContent,NoteTools } from './note-tools';
import { dueDate,isDueSoon,lineCount } from './note-rules';
import { matches } from './search';
import { Transfer } from './Transfer';
import { runAi, cancelAi } from './ai-client';
import { EXPECTED_DOWNLOAD_BYTES, type AiStatus, type AnswerResult } from './qa';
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
  const [initial] = useState(readNote);
  const current = useRef(initial);
  const [data, setData] = useState(initial.note);
  const [failure, setFailure] = useState(initial.error);
  const [notice, setNotice] = useState('');
  const [entry, setEntry] = useState('');
  const [duplicate, setDuplicate] = useState(false);
  const [preview, setPreview] = useState<{ mode: 'append' | 'replace' | 'edit' | 'merge'; lines: Line[]; before?:string } | null>(null);
  const [focusId, setFocusId] = useState('');
  const [heatmap,setHeatmap] = useState(() => setting('soup-heatmap') === 'yes');
  const [staleSeen,setStaleSeen] = useState(() => Number(setting('soup-stale-seen') ?? 0));
  const [staleOnly,setStaleOnly] = useState(false);
  const [filter, setFilter] = useState('');
  const [dueOnly,setDueOnly]=useState(false);
  const [countAnswer,setCountAnswer]=useState('');
  const [view,setView]=useState<'notes'|'todos'>('notes');
  const [tasksOnly, setTasksOnly] = useState(false);
  const [editing, setEditing] = useState<{ id: string; text: string; date?: string } | null>(null);
  const [size, setSize] = useState(() => setting('soup-text-size') ?? 'normal');
  const [setup, setSetup] = useState(() => setting('soup-ai-ready-v3') === 'yes');
  const [newVersion,setNewVersion]=useState('');
  const [shell, setShell] = useState(() => !!navigator.serviceWorker?.controller);
  const [ai, setAi] = useState<AiStatus>({ kind: 'idle' });
  const [busy, setBusy] = useState(false);
  const [question, setQuestion] = useState('');
  const [scope,setScope]=useState('');
  const [multiple,setMultiple]=useState(false);
  const [selected,setSelected]=useState<string[]>([]);
  const [answerLog,setAnswerLog]=useState<{q:string;body:string}[]>([]);
  const answerCache=useRef(new Map<string,AnswerResult>());
  const swipe=useRef<{x:number;y:number}|null>(null);
  const resetSignal=useRef<BroadcastChannel|null>(null);
  const [answer, setAnswer] = useState<AnswerResult | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [target, setTarget] = useState({id:'', delay:0});
  const [copied, setCopied] = useState(false);
  const [showSync,setShowSync]=useState(false);
  const [composer,setComposer]=useState<'add'|'ask'>('add');
  const [showMore,setShowMore] = useState(false);
  const [rowMenu,setRowMenu] = useState('');
  const [fromAnswer,setFromAnswer] = useState('');
  const [showHelp, setShowHelp] = useState(false);
  const entryRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const job = useRef(0);
  const inFlight = useRef(false);
  const version = useRef(0);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 60_000);
    function sync(e: StorageEvent) {
      if (e.key !== key && e.key !== null) return;
      const next = readNote();
      if(current.current.raw!==next.raw) setNotice('The note changed in another tab. This view has refreshed; try your edit again.');
      answerCache.current.clear();
      current.current = next;
      setData(next.note);
      setFailure(next.error);
      setAnswer(null);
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
      if (error || raw !== localStorage.getItem(key)) throw new Error('Storage changed');
      if (lines.length > maxLines || textOf(lines).length > maxChars) {
        setNotice('This note has reached 500 lines or 120,000 characters. Export a copy before removing anything.');
        return false;
      }
      const history = kind === 'undo' ? note.history.slice(0, -1) : kind === 'edit' ? [...note.history, note.lines].slice(-12) : note.history;
      const updated = kind === 'use' ? note.updated : new Date().toISOString();
      const next = { lines, history, updated };
      const json = JSON.stringify(next);
      localStorage.setItem(key, json);
      current.current = {note: next, raw: json, error: false};
      setData(next);
      setFailure(false);
      if (kind !== 'use') {
        setFromAnswer('');
        setCountAnswer('');
        answerCache.current.clear();
        version.current++;
        setAnswer(null);
        setSuggestions([]);
      }
      return true;
    } catch {
      setFailure(true);
      setNotice('Change not saved. Your last saved note is intact. If another tab changed it, reload and try again.');
      return false;
    }
  }

  function add(allowDuplicate = false) {
    const captured = entry.replace(/[\u2028\u2029]/g,' ').trim();
    if (!captured) return;
    const text=view==='todos' && !/^\[[xX ]\]\s/.test(captured)?`[ ] ${captured}`:captured;
    if (!allowDuplicate && data.lines.some(line => line.text === text)) { setDuplicate(true); return; }
    if (commit([...data.lines, newLine(text)])) {
      setEntry(''); setDuplicate(false); setNotice(''); entryRef.current?.focus();
    }
  }

  function previewText(text: string, mode: 'append' | 'replace' | 'edit' | 'merge',before?:string) {
    try {
      const lines = parseText(text);
      if (!lines.length && mode!=='edit') return setNotice('There are no nonblank lines to import.');
      setPreview({ mode, lines,before }); setNotice('');
    } catch { setNotice('This text is too large. Use no more than 500 lines and 120,000 characters.'); }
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
       recordTombstones(tombs.map(t=>({text:t.text,ts:new Date(t.ts).toISOString()})));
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
  function jump(id: string) { setComposer('add');const line=data.lines.find(l=>l.id===id);if(line)setView(isTask(line)?'todos':'notes');setFromAnswer(id); bump([id]); setFilter(''); setTasksOnly(false); setDueOnly(false); setStaleOnly(false); setFocusId(''); setTarget({id,delay:Date.now()}); }
  function undo() {
    const snapshot = data.history.at(-1);
    if (snapshot) {
      const uses = new Map(data.lines.map(line => [line.id, line.uses]));
      if (commit(snapshot.map(line => ({...line, uses: uses.get(line.id) ?? line.uses})), 'undo')) {
        setEditing(null); setNotice('Last note change undone.');
      }
    }
  }
  function rankNote() {
    const sorted = rank(data.lines);
    if (sorted.every((line,i) => line.id === data.lines[i].id)) { setNotice('Already ordered by use.'); return; }
    if (commit(sorted)) setNotice('Reordered by use. Undo restores the previous order.');
  }
  function download() {
    const url = URL.createObjectURL(new Blob([textOf(data.lines)], {type:'text/plain;charset=utf-8'}));
    const a = document.createElement('a');
    a.href = url; a.download = 'soup-notes.txt'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function copy() {
    try {await navigator.clipboard.writeText(textOf(data.lines)); setCopied(true); setTimeout(() => setCopied(false), 1200);}
    catch {setNotice('Could not copy. Use Download .txt instead.');}
  }
  function cancel() {
    ++job.current; inFlight.current = false; cancelAi(); setBusy(false); setAi({kind: 'idle'}); setNotice('Stopped. Your note is unchanged.');
  }
  const askableLines=data.lines.filter(line=>!line.archiveDivider && (!scope || !data.lines.some(l=>l.id===scope) || line.id===scope));
  const birthdayFromNote=(q:string)=>birthdayAnswer(q,askableLines.map(line=>({id:line.id,text:plainLine(line)})));
  async function ask(mode: 'setup' | 'ask' | 'suggest', q = question.trim()) {
    if(mode==='ask'){
      const found=birthdayFromNote(q);
      if(found){
        setCountAnswer('');setFromAnswer('');
        const first=found[0], conflict=first && found.find(l=>l.answer.toLowerCase()!==first.answer.toLowerCase());
        const result:AnswerResult=!first?{kind:'low'}:conflict?{kind:'conflict',sources:[first.source,conflict.source]}:{kind:'ok',answer:first.answer,sources:[first.source]};
        if(result.kind==='ok'||result.kind==='conflict')bump(result.sources.map(s=>s.id));
        setAnswer(result);setAnswerLog(old=>[{q,body:answerText(result)},...old].slice(0,5));return;
      }
      const counted=lineCount(q,data.lines.filter(line=>!line.archiveDivider&&(!scope||line.id===scope)).map(line=>line.text));
      if(counted){setAnswer(null);setCountAnswer(counted);return;}
    }
    setCountAnswer('');
    if (inFlight.current || (mode !== 'setup' && !setup) || (mode === 'ask' && !q)) return;
    if (mode !== 'setup' && !data.lines.some(line=>!scope || !data.lines.some(l=>l.id===scope) || line.id===scope)) { setAnswer({kind:'empty'}); return; }
    inFlight.current = true;
    const id = ++job.current;
    const started = version.current;
    const lines = mode==='setup' ? [] : data.lines.filter(line=>!line.archiveDivider && (mode!=='ask'||!scope||!data.lines.some(l=>l.id===scope)||line.id===scope));
    const cacheKey=JSON.stringify([scope,q]);
    setBusy(true); setAnswer(null); setFromAnswer(''); setNotice('');
    if (mode === 'setup') {setAi({ kind:'loading', loaded:0, total:EXPECTED_DOWNLOAD_BYTES }); void navigator.storage?.persist?.().catch(()=>{});}
    try {
      const result = mode==='ask' && answerCache.current.has(cacheKey) ? answerCache.current.get(cacheKey)! : await runAi(status => { if (job.current === id) setAi(status); }, {mode, question: q, lines: lines.map(line => ({id:line.id,text:plainLine(line)}))});
      if (job.current !== id) return;
      setAi({kind:'ready'});
      if (mode === 'setup') { setSetup(true); setSetting('soup-ai-ready-v3','yes'); }
      if (started !== version.current) return;
      if (result?.kind === 'suggestions') {setSuggestions(result.questions); if(!result.questions.length) setNotice('No reliable suggested questions found in these lines yet.');}
      else if (result) {
        if (result.kind === 'ok' || result.kind === 'conflict') bump(result.sources.map(s => s.id));
        setAnswer(result);
        if(mode==='ask'){
          if(answerCache.current.size>=30)answerCache.current.delete(answerCache.current.keys().next().value!);
          answerCache.current.set(cacheKey,result);
          setAnswerLog(old=>[{q,body:answerText(result)},...old].slice(0,5));
        }
      }
    } catch (error) {
      if (job.current !== id) return;
      setAi({ kind:'error', message: describeFailure(error instanceof AiError ? error.failure : {code:'answer'}, navigator.onLine) });
    } finally {
      if (job.current === id) { inFlight.current = false; setBusy(false); }
    }
  }

  const open = data.lines.filter(line => /^\[ \]\s/.test(line.text));
  const staleLines = data.lines.filter(line => stale(line, clock));
  const displayed = clock;
  const weekStart = new Date(clock);
  weekStart.setHours(0,0,0,0);
  weekStart.setDate(weekStart.getDate() - (weekStart.getDay()+6)%7);
  const doneThisWeek = data.lines.filter(line=>done(line) && !!line.doneAt && Date.parse(line.doneAt)>=weekStart.getTime()).length;
  const visible = focusId ? open.filter(line=>line.id===focusId) : data.lines.filter(line => (view==='todos'?isTask(line):!isTask(line)&&!line.archiveDivider) && (!dueOnly || isDueSoon(line.text,clock)) && (!staleOnly || stale(line, clock)) && (!tasksOnly || open.includes(line)) && (!filter.trim() || matches(plainLine(line),filter)));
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
  const archive = () => {
    const pins=data.lines.filter(l=>l.pinned);
    const separator=data.lines.find(l=>l.archiveDivider && !l.pinned);
    const rest=data.lines.filter(l=>!l.pinned && l.id!==separator?.id);
    const completed=rest.filter(done);
    if(completed.length) commit([...pins,...rest.filter(l=>!done(l)),separator ?? {...newLine('---'),archiveDivider:true},...completed]);
  };
  const sourceAge = (id:string) => {
    const line=data.lines.find(l=>l.id===id);
    if(!line?.date && !line?.created) return 'Age unavailable';
    const stamp=line.date ? new Date(`${line.date}T00:00:00`).getTime() : Date.parse(line.created!);
    const age=Math.floor((line.date ? displayed-stamp : Math.max(0,displayed-stamp))/86_400_000);
    if(!Number.isFinite(age)) return 'Age unavailable';
    return age<0 ? `Dated ${line.date}` : age===0 ? 'Today' : `${age} day${age===1?'':'s'} old`;
  };
  function focusTask() {
    if(focusId) {setFocusId('');return;}
    if(!open.length) return;
    const selected=open[Math.floor(Math.random()*open.length)];
    setTasksOnly(false);setStaleOnly(false);setDueOnly(false);setFilter('');setView('todos');setFocusId(selected.id);
  }
  function answerText(result:AnswerResult){
    if(result.kind==='ok')return `${result.answer}\n\nSource: ${result.sources[0].text}`;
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
    await Promise.all(['soup-ai-assets-v2','soup-ai-assets-v3'].map(name=>caches.delete(name)));
    localStorage.removeItem('soup-ai-ready-v2');
    localStorage.removeItem('soup-ai-ready-v3');
    localStorage.removeItem(key);
    resetSignal.current?.postMessage('reset');
    location.reload();
  }
  const merge=preview?.mode==='merge'?compareIncoming(data.lines,preview.lines):null;
  const filterLabel = focusId ? 'Showing one open to-do' : staleOnly ? 'Showing lines untouched for 90 days' : [dueOnly ? 'due soon or overdue' : '', tasksOnly ? 'open to-dos' : '', filter.trim() ? `matches for “${filter.trim()}”` : ''].filter(Boolean).join(' · ');
  function showAll(){setFilter('');setTasksOnly(false);setFocusId('');setStaleOnly(false);setDueOnly(false);}
  function openAsk(focus=false){setShowSync(false);setComposer('ask');requestAnimationFrame(()=>{window.scrollTo(0,0);document.querySelector<HTMLElement>(focus?'[aria-label="Question"]':'#ask')?.focus({preventScroll:true});});}
  function backToNotes(focus=false){setComposer('add');requestAnimationFrame(()=>{window.scrollTo(0,0);if(focus)entryRef.current?.focus({preventScroll:true});else document.querySelector<HTMLElement>('#note')?.focus({preventScroll:true});});}
  function backToAnswer(id:string){openAsk();requestAnimationFrame(()=>{const source=document.getElementById(`source-${id}`);source?.focus({preventScroll:true});source?.scrollIntoView({block:'center'});});setFromAnswer('');}
  function changeView(next:'notes'|'todos'){showAll();setView(next);setRowMenu('');setSelected([]);setMultiple(false);}
  const saveLabel = failure ? 'BROWSER SAVE UNAVAILABLE' : data.updated ? 'SAVED ON THIS DEVICE' : 'NO LINES SAVED YET';
  return (
    <main className={`page text-${size}`} onKeyDown={e=>{ if(!e.altKey || e.ctrlKey || e.metaKey) return; const keys:Record<string,()=>void>={a:()=>backToNotes(true),f:()=>document.querySelector<HTMLInputElement>('[aria-label="Find in note"]')?.focus(),q:()=>openAsk(true),r:rankNote,u:undo,p:()=>window.print(),s:download};if(keys[e.key.toLowerCase()]){e.preventDefault();keys[e.key.toLowerCase()]();}}}>
      <header><div className="header-strip"><span title={`Release ${release.version}`}>V.{release.version.split('.').at(-1)}</span><span>{shell ? 'OFFLINE SHELL READY' : 'BROWSER EDITION'}</span></div><h1>{composer==='ask'?'ASK':'SOUP NOTES'}</h1></header>
      {composer==='add'&&showSync&&<section className="box" aria-label="Sync"><SyncBoundary><Transfer note={textOf(data.lines)} meta={syncMeta()} receiveComplete={receiveCompleteSync} undoSync={undoSync} preview={text=>{previewText(text,'merge');requestAnimationFrame(()=>document.querySelector('[aria-label="Preview imported lines"]')?.scrollIntoView({block:'center'}));}} download={download}/></SyncBoundary></section>}
      {newVersion&&<p className="notice" role="status">New version available. <button className="secondary" onClick={()=>location.reload()}>RELOAD APP</button></p>}
      {composer==='add'&&<>
      <section className="box compact" aria-labelledby="capture"><h2 id="capture">CAPTURE</h2>
        <div className="view-tabs" role="group" aria-label="View"><button className="secondary" aria-pressed={view==='notes'} onClick={()=>changeView('notes')}>NOTES</button><button className="secondary" aria-pressed={view==='todos'} onClick={()=>changeView('todos')}>TODOS</button></div>
      </section>
      <section className="box note-box" aria-labelledby="note"><h2 id="note" tabIndex={-1}>{view==='todos'?'TODOS':'NOTES'}</h2>
        <div className="row wrap"><input aria-label="Find in note" placeholder="Search" value={filter} onChange={e=>{setFilter(e.target.value);setFocusId('');}} autoComplete="off" spellCheck={false}/></div>
        <p className="meta" role="status">{visible.length} {view==='todos'?(visible.length===1?'to-do':'to-dos'):(visible.length===1?'line':'lines')} · {saveLabel}</p>
        {filterLabel && <div className="row wrap small active-filter"><span>{focusId||staleOnly?filterLabel:`Showing ${filterLabel}`}</span><button className="secondary" onClick={showAll}>SHOW ALL LINES</button></div>}
        {notice && <p className="notice" role="status">{notice}</p>}
        {multiple&&<div className="row wrap small"><button disabled={!selected.length} onClick={()=>batch('move')}>MOVE SELECTED UP</button><button disabled={!selected.length} onClick={()=>batch('archive')}>ARCHIVE SELECTED DONE</button><button className="secondary" disabled={!selected.length} onClick={()=>batch('delete')}>DELETE SELECTED</button><button className="secondary" onClick={()=>{setMultiple(false);setSelected([]);}}>EXIT SELECTION</button></div>}
        <ol className="lines">
          {visible.map(line => <li tabIndex={-1} id={`line-${line.id}`} key={line.id} onTouchStart={e=>{const t=e.touches[0];swipe.current=t?{x:t.clientX,y:t.clientY}:null;}} onTouchEnd={e=>{const start=swipe.current,t=e.changedTouches[0];swipe.current=null;if(!start||!t||multiple||editing)return;const dx=t.clientX-start.x,dy=t.clientY-start.y;if(Math.abs(dx)<75||Math.abs(dy)>35)return;if(dx>0&&/^\[[xX ]\]\s/.test(line.text))toggleDone(line);else if(dx<0)setRowMenu(line.id);}} className={`${line.pinned?'pinned':''} ${done(line)?'done':''} ${staleOnly?'stale':''} ${fromAnswer===line.id?'cited':''} ${editing?.id===line.id?'editing':''}`}>
            {multiple && <label className="select-line"><input type="checkbox" aria-label={`Select line: ${line.text}`} checked={selected.includes(line.id)} onChange={e=>setSelected(e.target.checked?[...selected,line.id]:selected.filter(id=>id!==line.id))}/> SELECT</label>}
            {editing?.id === line.id ? <form className="edit" onSubmit={e=>{e.preventDefault();const text=editing.text.trim();if(text && commit(data.lines.map(l=>l.id===line.id?{...l,text,archiveDivider:text==='---' && l.archiveDivider,date:editing.date || undefined,touched:new Date().toISOString(),doneAt:/^\[[xX]\]\s/.test(text) ? l.doneAt ?? new Date().toISOString() : undefined}:l))) setEditing(null);}}>
              <input aria-label="Edit line" value={editing.text} ref={field=>{if(field && document.activeElement?.closest('.edit')===null)field.focus();}} onChange={e=>setEditing({...editing,text:e.target.value.replace(/[\u2028\u2029]/g,' ')})} autoComplete="off" spellCheck={false} required />
              <div className="row wrap small"><label>DATE <input aria-label="Line date" type="date" value={editing.date ?? ''} onChange={e=>setEditing({...editing,date:e.target.value})}/></label><button aria-label="Save">DONE</button><button type="button" className="secondary" onClick={()=>setEditing(null)}>CANCEL</button></div>
            </form> : <>
              {/(?:https?:\/\/|#[\p{L}\p{N}_-])/u.test(line.text) ? <div className="line-text"><LineContent text={plainLine(line)} tag={tag=>{showAll();setFilter(tag);}}/><button className="secondary inline-edit" onClick={()=>{setRowMenu('');setEditing({id:line.id,text:line.text,date:line.date});}}>EDIT LINE</button></div> : <button className="line-text" title="Edit line" onClick={()=>{setRowMenu('');setEditing({id:line.id,text:line.text,date:line.date});}}>{plainLine(line)}</button>}
              <div className="line-actions small"><button className="secondary edit-quick" aria-label={`Edit line: ${line.text}`} onClick={()=>{setRowMenu('');setEditing({id:line.id,text:line.text,date:line.date});}}>EDIT</button>{isTask(line)&&<button className="secondary" onClick={()=>toggleDone(line)} aria-label={`Toggle to-do: ${line.text}`}>{/^\[[xX]\]\s/.test(line.text)?'REOPEN':/^\[ \]\s/.test(line.text)?'DONE':'TO-DO'}</button>}<button className="secondary row-menu" aria-label={`Actions for: ${line.text}`} aria-expanded={rowMenu===line.id} onClick={()=>setRowMenu(rowMenu===line.id?'':line.id)}>•••</button>{dueOnly&&dueDate(line.text)&&<span>DUE {dueDate(line.text)}</span>}{heatmap && <span title="AI citations and explicit jumps" aria-label={`${line.uses} uses`}>{line.uses ? `${'■'.repeat(Math.min(5,line.uses))} ${line.uses}` : '0 USES'}</span>}</div>
              {rowMenu===line.id && <div className="row wrap small row-options">{!isTask(line)&&<button className="secondary" onClick={()=>{toggleDone(line);setRowMenu('');}}>MAKE TO-DO</button>}<button className="secondary" aria-label={`Move to top: ${line.text}`} disabled={!!line.pinned} onClick={()=>{moveTop(line);setRowMenu('');}}>MOVE TO TOP</button><button className="secondary" aria-label={`${line.pinned?'Unpin':'Pin'}: ${line.text}`} aria-pressed={!!line.pinned} onClick={()=>{togglePin(line);setRowMenu('');}}>{line.pinned?'UNPIN':'PIN'}</button><button className="secondary" onClick={()=>{setScope(line.id);setRowMenu('');openAsk(true);}}>ASK ABOUT THIS LINE</button><button className="secondary" aria-label={`Delete line: ${line.text}`} onClick={()=>{if(commit(data.lines.filter(l=>l.id!==line.id))){recordTombstones([{text:plainLine(line),ts:new Date().toISOString()}]);setRowMenu('');setNotice('Line deleted. Undo brings it back.');}}}>DELETE LINE</button></div>}
              {fromAnswer===line.id && <button className="secondary back-answer" onClick={()=>backToAnswer(line.id)}>BACK TO ANSWER</button>}

            </>}
          </li>)}
        </ol>
        {!data.lines.length && <button className="secondary no-print" onClick={()=>{if(commit(sampleLines.map(text=>({...newLine(text),sample:true}))))setNotice('Sample note added. Remove it any time.');}}>TRY A SAMPLE NOTE</button>}
        {data.lines.some(l=>l.sample) && <button className="secondary no-print" onClick={()=>commit(data.lines.filter(l=>!l.sample))}>REMOVE SAMPLE LINES</button>}
        {!visible.length && <div className="empty"><p>{!data.lines.length ? 'Empty for now. Add the first line above.' : filter.trim() ? 'No matching lines. Try another search.' : focusId || tasksOnly || dueOnly ? 'No open to-dos in this view.' : 'No lines in this view.'}</p>{data.lines.length ? <button className="secondary" onClick={showAll}>CLEAR VIEW</button> : <button className="secondary" onClick={()=>entryRef.current?.focus()}>ADD THE FIRST LINE</button>}</div>}

        {preview && <div className="answer" role="region" aria-label="Preview imported lines"><strong>{preview.mode==='merge'?'REVIEW MERGE':preview.mode==='edit'?'REVIEW TEXT CHANGES':preview.mode==='replace' ? 'REPLACE THE NOTE?' : 'ADD THESE LINES?'}</strong><p>{merge?`${merge.added.length} new, ${merge.duplicates} exact duplicates skipped. Existing lines stay.`:<>{preview.lines.length} lines. {preview.mode!=='append'?'Your current note stays unchanged until you confirm.':'Each pasted item will be a separate line.'}</>}</p>{!!merge?.conflicts.length&&<p>Both open and completed versions will be kept: {merge.conflicts.join('; ')}.</p>}{preview.before!==undefined&&<><strong>BEFORE</strong><pre>{preview.before}</pre><strong>AFTER</strong></>}<pre>{textOf(merge?.added ?? preview.lines)}</pre><div className="row wrap"><button disabled={!!merge&&!merge.added.length} onClick={()=>{if(preview.before!==undefined&&preview.before!==textOf(data.lines)){setNotice('The note changed. Preview the edit again.');return;}
          let next=merge?[...data.lines,...merge.added]:preview.mode==='append'?[...data.lines,...preview.lines]:preview.lines;
          if(preview.mode==='edit'){
            const old=new Map<string,Line[]>();for(const l of data.lines){const text=plainLine(l);old.set(text,[...(old.get(text)??[]),l]);}
            next=next.map(l=>old.get(plainLine(l))?.shift()??l);
            next=[...next.filter(l=>l.pinned),...next.filter(l=>!l.pinned)];
          }
          if(commit(next)){setPreview(null);setNotice(merge?'Incoming lines merged. Undo is available.':preview.mode==='replace'?'Note restored. Undo brings back the previous note.':'Lines added.');}}}>{merge?'MERGE NEW LINES':preview.mode==='edit'?'APPLY TEXT CHANGES':preview.mode==='replace'?'REPLACE NOTE':'ADD LINES'}</button>{merge&&<button className="secondary" onClick={()=>setPreview({...preview,mode:'replace'})}>CHOOSE REPLACE INSTEAD</button>}<button className="secondary" onClick={()=>setPreview(null)}>CANCEL IMPORT</button></div></div>}
      </section>
      </>}
      {composer==='ask'&&<section className="box ask-box" aria-labelledby="ask">
        <button type="button" className="secondary" onClick={()=>backToNotes()}>BACK TO NOTES</button>
        <h2 id="ask" tabIndex={-1}>ASK YOUR NOTE</h2>
        <p>Ask about anything in your note. Answers run on this device and point to the lines they use.</p>
        <form className="row capture-row" onSubmit={e=>{e.preventDefault();void ask('ask');}}><input aria-label="Question" value={question} onChange={e=>setQuestion(e.target.value)} placeholder="Ask a question…" autoComplete="off" spellCheck={false} maxLength={240}/><button type="submit" disabled={busy || (!setup && !lineCount(question,[]) && !birthdayFromNote(question))}>ASK</button></form>
        {notice&&<p className="notice" role="status">{notice}</p>}
        {scope && data.lines.some(line=>line.id===scope) && <div className="row wrap small"><span>Asking about one line.</span><button className="secondary" onClick={()=>setScope('')}>ASK WHOLE NOTE</button></div>}

        <div className="row wrap small">{(!setup || ai.kind==='error') && <button onClick={()=>void ask('setup')} disabled={busy}>{ai.kind==='error'?'RETRY SETUP':'SET UP OFFLINE AI'}</button>}{setup && <button className="secondary" onClick={()=>void ask('suggest')} disabled={busy || !data.lines.length}>SUGGEST QUESTIONS</button>}{busy&&<button className="secondary" onClick={cancel}>STOP AI</button>}</div>
        {!setup && !busy && <p className="meta">One-time online setup: about {megabytes(EXPECTED_DOWNLOAD_BYTES)} MB. The note works without AI.</p>}
        {setup && !busy && ai.kind !== 'error' && <p className="meta">ON-DEVICE AI SET UP · Works offline while this browser keeps its files.</p>}
        {busy && (ai.kind === 'loading' ? <><progress aria-label="AI setup progress" value={Math.min(ai.loaded,ai.total)} max={ai.total}/><p className="meta">Preparing AI · {megabytes(ai.loaded)} / {megabytes(ai.total)} MB</p></> : <p role="status">{ai.kind==='scanning'?`Checking ${ai.checked} of ${ai.total} lines…`:'Working on this device…'}</p>)}
        {ai.kind==='error' && !busy && <p className="notice app-error" role="status">{ai.message}</p>}
        {suggestions.length > 0 && <div className="row wrap suggestions">{suggestions.map(q=><button key={q} className="secondary" disabled={busy} onClick={()=>{setQuestion(q);void ask('ask',q);}}>{q}</button>)}</div>}
        {countAnswer&&<p className="answer" role="status">{countAnswer} <small>Counted from the note without AI.</small></p>}
        {answer && <div className={`answer ${answer.kind==='low'?'no-evidence':''}`} aria-live="polite">
          {answer.kind==='ok' && <><p className="answer-label">FROM YOUR NOTE</p><p className="answer-text">{answer.answer}</p></>}
          {answer.kind==='conflict' && <p className="answer-text">These lines may disagree. Check both before relying on either.</p>}
          {answer.kind==='low' && <><p className="answer-label">NOT FOUND IN THE NOTE</p><p>I couldn't find enough evidence in your note to answer.</p></>}
          {answer.kind==='empty' && <p>Add a line first.</p>}
          {(answer.kind==='ok' || answer.kind==='conflict') && answer.sources.map(s=><button key={s.id} id={`source-${s.id}`} className="source-line" onClick={()=>jump(s.id)} aria-label={`Jump to source: ${s.text}`}>{s.text}<small>{sourceAge(s.id)}</small></button>)}
          {(answer.kind==='ok'||answer.kind==='conflict') && <div className="row wrap small"><button className="secondary" onClick={()=>void copyAnswer()}>COPY ANSWER</button>{answer.kind==='ok' && <button className="secondary" onClick={saveAnswer}>SAVE ANSWER TO NOTE</button>}</div>}
        </div>}
        {answerLog.length>0 && <details className="answer-log"><summary>Recent answers on this tab</summary>{answerLog.map((item,i)=><div key={`${i}-${item.q}`} className="answer"><strong>{item.q}</strong><p className="log-text">{item.body}</p></div>)}<button className="secondary" onClick={()=>setAnswerLog([])}>DISMISS ANSWER LOG</button></details>}
      </section>}
      {composer==='add'&&<details className="more box" open={showMore} onToggle={e=>setShowMore(e.currentTarget.open)}><summary>MORE</summary>
      {showMore && <><details className="more-group"><summary>View and order</summary><section className="more-tools" aria-label="Note tools"><div className="row wrap small"><button className="secondary" aria-pressed={tasksOnly} onClick={()=>{setView('todos');setTasksOnly(!tasksOnly);setFocusId('');}}>OPEN TO-DOS</button><button className="secondary" aria-pressed={dueOnly} onClick={()=>{setView('todos');setDueOnly(!dueOnly);setFocusId('');}}>DUE SOON</button></div>
        <div className="row wrap small"><button className="secondary" disabled={!open.length && !focusId} aria-pressed={!!focusId} onClick={focusTask}>{focusId?'EXIT FOCUS':'FOCUS ONE TO-DO'}</button><button className="secondary" aria-pressed={heatmap} onClick={()=>{setHeatmap(!heatmap);setSetting('soup-heatmap',heatmap?'no':'yes');}}>USE MARKERS</button><button className="secondary" disabled={!data.lines.some(l=>done(l)&&!l.pinned)} onClick={archive}>ARCHIVE DONE</button></div>
        <div className="row wrap small"><button className="secondary" disabled={data.lines.length < 2} onClick={rankNote}>RANK BY USE</button><button className="secondary" disabled={!data.history.length} onClick={undo}>UNDO</button><label>TEXT SIZE <select aria-label="Text size" value={size} onChange={e=>{setSize(e.target.value);setSetting('soup-text-size',e.target.value);}}><option value="normal">Default</option><option value="large">Large</option><option value="larger">Largest</option></select></label></div>
        {staleLines.length>0 && <p className="meta">{staleLines.length} untouched for 90+ days. {clock-staleSeen>=7*86_400_000 && <strong>WEEKLY REVIEW · </strong>}<button className="secondary" aria-pressed={staleOnly} onClick={()=>{setFilter('');setFocusId('');setTasksOnly(false);setStaleOnly(!staleOnly);const now=Date.now();setStaleSeen(now);setSetting('soup-stale-seen',String(now));}}>{staleOnly?'SHOW ALL':'REVIEW STALE LINES'}</button></p>}<p className="meta">{data.lines.length} total · {doneThisWeek} done this week{data.updated ? ` · ${new Date(data.updated).toLocaleString()}` : ''}</p>
        <div className="row wrap small"><button className="secondary" disabled={!data.lines.length} aria-pressed={multiple} onClick={()=>{setMultiple(!multiple);setSelected([]);}}>{multiple?'EXIT SELECTION':'SELECT LINES'}</button></div>
        </section></details><details className="more-group"><summary>Backup and share</summary>
        <div className="row wrap small"><button className="secondary" onClick={download} disabled={!data.lines.length}>DOWNLOAD .TXT</button><button className="secondary" onClick={()=>void copy()} disabled={!data.lines.length}>{copied?'COPIED':'COPY ALL'}</button><button className="secondary" onClick={()=>importRef.current?.click()}>IMPORT .TXT</button><input hidden type="file" ref={importRef} accept="text/plain,.txt" onChange={async e=>{const el=e.currentTarget;const file=el.files?.[0];el.value='';if(!file)return;if(file.size>maxChars*4) return setNotice('This backup is too large.');try{previewText(await file.text(),'merge');}catch{setNotice('Could not read the backup.');}}}/></div></details>
      <details className="more-group"><summary>Advanced</summary>
      <NoteTools text={textOf(data.lines)} preview={(text,before)=>{previewText(text,'edit',before);requestAnimationFrame(()=>document.querySelector('[aria-label="Preview imported lines"]')?.scrollIntoView({block:'center'}));}}/>
      <BackupTools text={textOf(data.lines)} preview={text=>{previewText(text,'replace');requestAnimationFrame(()=>document.querySelector('[aria-label="Preview imported lines"]')?.scrollIntoView({block:'center'}));}} reset={reset} canReset={!!(data.lines.length||setup)}/><div className="row wrap small"><button className="secondary" onClick={()=>window.print()}>PRINT NOTE</button><details><summary>Keyboard</summary><p>Tab reaches all controls. Alt+A capture, Alt+F find, Alt+Q ask, Alt+R sort, Alt+U undo, Alt+S export, Alt+P print.</p></details></div>{offlineLink && <><button className="secondary" aria-expanded={showHelp} onClick={()=>setShowHelp(!showHelp)}>HOME-SCREEN HELP</button>{showHelp&&<p>Use your browser's install or add-to-home-screen menu. The installed icon opens in quick capture. Offline use needs the first online visit; AI needs its separate setup.</p>}</>}<p className="meta">Version {release.version}</p></details></>}
      </details>}
      <SyncChip open={()=>{setComposer('add');setShowSync(true);requestAnimationFrame(()=>document.querySelector('[aria-label="Sync"]')?.scrollIntoView({block:'start'}));}}/>
      <div className="bottom-bar no-print"><div className="bottom-inner">
        <div className="bottom-modes" aria-label="Capture and question controls">
          <button type="button" className="secondary" aria-pressed={composer==='add'} onClick={()=>backToNotes(true)}>ADD MODE</button>
          <button type="button" className="secondary" aria-pressed={composer==='ask'} onClick={()=>openAsk()}>ASK MODE</button>
          <button type="button" className="secondary" aria-expanded={showSync} onClick={()=>{setComposer('add');setShowSync(!showSync);if(!showSync)requestAnimationFrame(()=>document.querySelector('[aria-label="Sync"]')?.scrollIntoView({block:'start'}));}}>{showSync?'CLOSE SYNC':'SYNC'}</button>
        </div>
        <div hidden={composer!=='add'}>        <form className="row capture-row" onSubmit={e => {e.preventDefault();add();}}>
          <input aria-label="New line" ref={entryRef} value={entry} onChange={e=>{setEntry(e.target.value);setDuplicate(false);}} onPaste={e=>{const text=e.clipboardData.getData('text/plain');if (/\r|\n|\u2028|\u2029/u.test(text.trim())) {e.preventDefault();previewText(text,'append');}}} maxLength={240} autoComplete="off" spellCheck={false} placeholder={view==='todos'?'Add a to-do':'Add a note'} />
          <button type="submit">ADD</button>
        </form>
        {duplicate && <p role="status">This line already exists. <button onClick={()=>add(true)}>ADD ANYWAY</button></p>}

        {entry.trim().split(/\s+/).length>22 && <p className="meta" role="status">Long line. Consider keeping it to one idea.</p>}
</div>
      </div></div>
      <pre className="print-note">{textOf(data.lines)}</pre>
      <footer><p>LOCAL STORAGE / NO ACCOUNT / NO CLOUD AI</p><p>Unencrypted in this browser. Clearing site data can erase your note. Keep a .txt copy.</p></footer>
    </main>
  );
}

function SyncChip({open}:{open:()=>void}){
  const [sync,setSync]=useState(getSyncState());
  useEffect(()=>subscribeSync(setSync),[]);
  if(sync.phase==='idle'&&!sync.auto)return null;
  const total=sync.send.total+sync.receive.total,moved=sync.send.count+sync.receive.count;
  const label=sync.phase==='idle'?`AUTO-SYNC · EVERY ${sync.auto}S`:sync.phase==='done'?'SYNCED · TAP TO VIEW':sync.phase==='error'?'SYNC PROBLEM · TAP TO VIEW':sync.phase==='pairing'?'SYNCING · PAIRING…':total?`SYNCING · ${moved}/${total} CHUNKS`:'SYNCING…';
  return <button type="button" className="sync-chip no-print" onClick={open} role="status">{label}</button>;
}
