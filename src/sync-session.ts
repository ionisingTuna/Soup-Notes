// Persistent sound-sync session. Lives at module scope so a sync keeps running
// while the user moves around the app; screens subscribe to its state.
import {syncSound,type SoundBand} from './sound';
import {clearSoundCheckpoint,saveSoundCheckpoint,noteFingerprint,type SoundCheckpoint} from './sound-checkpoint';

export type SyncPhase='idle'|'pairing'|'syncing'|'done'|'error';
export type SyncState={phase:SyncPhase;status:string;send:{count:number;total:number};receive:{count:number;total:number};quality?:{verified:number;total:number};pace?:number;band:SoundBand;quietOnly:boolean;result?:string;auto:number};
export const soundBands:SoundBand[]=['high','mid','audible'];
export const bandName=(band:SoundBand)=>band==='high'?'High (17–19 kHz)':band==='mid'?'Mid (14–17 kHz)':'Audible';
const bandKey='soup-notes:sound-band';
const initial:SyncState={phase:'idle',status:'',send:{count:0,total:0},receive:{count:0,total:0},band:'high',quietOnly:false,auto:0};
let state:SyncState=initial;
type Listener=(s:SyncState)=>void;
const listeners=new Set<Listener>();
let op:{stop:()=>void;ready:Promise<void>}|null=null,stepTimer:ReturnType<typeof setTimeout>|undefined;
let getNote:()=>string=()=>'' , completer:(text:string)=>string=t=>t;
let wakeLock:{release:()=>Promise<void>}|null=null;
const lastChunk:Partial<Record<'send'|'receive',{count:number;at:number}>>={};
export function subscribeSync(fn:Listener){listeners.add(fn);fn(state);return ()=>{listeners.delete(fn);};}
function set(patch:Partial<SyncState>){state={...state,...pace(),...patch};for(const fn of[...listeners])fn(state);}
export const getSyncState=()=>state;
export function configureSyncSession(note:()=>string,complete:(text:string)=>string){getNote=note;completer=complete;}
function pace(){const now=performance.now();let ema=state.pace;for(const dir of['send','receive'] as const){const cur=dir==='send'?state.send:state.receive,prior=lastChunk[dir];
 if(prior&&cur.count===prior.count+1&&cur.count>1){const elapsed=(now-prior.at)/1000;if(elapsed>=1&&elapsed<=35)ema=ema===undefined?elapsed:ema*.65+elapsed*.35;}
 if(!prior||cur.count>prior.count)lastChunk[dir]={count:cur.count,at:now};}
 return {pace:ema};}
async function holdScreen(){try{const nav=navigator as Navigator&{wakeLock?:{request:(t:'screen')=>Promise<{release:()=>Promise<void>}>}};wakeLock=(await nav.wakeLock?.request('screen'))??null;}catch{wakeLock=null;}}
function releaseScreen(){try{void wakeLock?.release();}catch{/* released */}wakeLock=null;}
if(typeof document!=='undefined')document.addEventListener('visibilitychange',()=>{if(!document.hidden&&op)void holdScreen();});
export function startSoundSync(startIndex?:number,quietOnly=false,resume?:SoundCheckpoint):boolean{
 if(op)return false;
 const note=getNote();
 if(resume&&resume.outgoing!==noteFingerprint(note)){clearSoundCheckpoint();set({phase:'error',status:'Your note changed since this sync. Start a new sync to send the latest lines.'});return false;}
 if(!resume)clearSoundCheckpoint();
 let stored:string|null=null;try{stored=localStorage.getItem(bandKey);}catch{/* default */}
 const index=startIndex??Math.max(0,soundBands.indexOf(stored==='mid'||stored==='audible'?stored:'high'));
 const band=quietOnly?'high':soundBands[index];
 void holdScreen();
 lastChunk.send=undefined;lastChunk.receive=undefined;
 set({phase:'pairing',status:`Opening microphone… ${bandName(band)} tones.`,send:{count:0,total:0},receive:{count:0,total:0},quality:undefined,pace:undefined,band,quietOnly,result:undefined});
 const fail=(message:string)=>{
  op=null;
  const moved=state.send.count+state.receive.count;
  const next=soundBands[index+1];
  if(!moved&&!quietOnly&&next){set({status:`${bandName(band)} tones got no reply. Trying ${bandName(next)}…`});stepTimer=setTimeout(()=>{if(!op)startSoundSync(index+1,quietOnly,resume);},1000);return;}
  releaseScreen();set({phase:'error',status:quietOnly&&!moved?'High tones could not get through on this pair. This is the quietest band the app has; try normal Sync or another mode.':message});
 };
 try{
  op=syncSound(note,text=>set({status:text}),(dir,n,total)=>set({phase:'syncing',[dir]:{count:n,total}}),text=>{
   op=null;releaseScreen();clearSoundCheckpoint();try{localStorage.setItem(bandKey,band);}catch{/* optional */}
   const msg=text?completer(text):'Both transfers finished. No incoming lines.';
   set({phase:'done',status:msg,result:msg});try{navigator.vibrate?.([60,40,60]);}catch{/* optional */}
  },fail,false,band,resume,cp=>{saveSoundCheckpoint(cp);},(verified,total)=>set({quality:{verified,total}}),undefined,quietOnly);
  void op.ready.catch(()=>{if(op)fail('Could not open sound sync. Check microphone permission.');});
 }catch{fail('This sound mode is unavailable in this browser.');}
 return true;
}
export function stopSoundSync(message='Sound canceled. No changes made.'){clearTimeout(stepTimer);op?.stop();op=null;releaseScreen();set({phase:'idle',status:message});}
export function dismissSyncResult(){if(state.phase==='done'||state.phase==='error')set({phase:'idle',status:state.status});}

let autoTimer:ReturnType<typeof setInterval>|undefined;
export function startAutoSync(seconds:number){
 stopAutoSync();
 const every=Math.max(10,Math.floor(seconds)||10);
 set({auto:every,status:`Auto-sync every ${every} seconds with quiet tones while the app stays open.`});
 autoTimer=setInterval(()=>{if(op)return;startSoundSync(undefined,true);},every*1000);
 startSoundSync(undefined,true);
}
export function stopAutoSync(statusText?:string){
 if(autoTimer)clearInterval(autoTimer);autoTimer=undefined;
 if(state.auto)set({auto:0,...(statusText?{status:statusText}:{})});
}
