import {checksum} from './sound-protocol.ts';
export const storageKey='soup-sound-checkpoint:v5';
export const resumeLifetime=30*60_000;
export type SoundCheckpoint={id:string;peer:string;outgoing:string;quiet:boolean;slow:boolean;role:'first'|'second';received:string[];sent:number[];touched:number};
export const noteFingerprint=(text:string)=>checksum(new TextEncoder().encode(text));
export function loadSoundCheckpoint():SoundCheckpoint|null {
 try{
  localStorage.removeItem('soup-sound-checkpoint:v1');localStorage.removeItem('soup-sound-checkpoint:v2');localStorage.removeItem('soup-sound-checkpoint:v3');localStorage.removeItem('soup-sound-checkpoint:v4');
  const value=JSON.parse(localStorage.getItem(storageKey)??'null');
  if(value&&/^[a-f0-9]{6}$/.test(value.id)&&/^[a-f0-9]{6}$/.test(value.peer)&&/^[a-f0-9]{8}$/.test(value.outgoing)&&Array.isArray(value.received)&&value.received.length<=6000&&value.received.every((x:unknown)=>typeof x==='string'&&x.length<=138)&&Array.isArray(value.sent)&&value.sent.length<=6000&&Number.isFinite(value.touched)&&Date.now()-value.touched<resumeLifetime)return value;
  if(value)clearSoundCheckpoint();
 }catch{/* storage is unavailable */}
 return null;
}
export function saveSoundCheckpoint(value:SoundCheckpoint){try{localStorage.setItem(storageKey,JSON.stringify(value));return true;}catch{return false;}}
export function clearSoundCheckpoint(){try{localStorage.removeItem(storageKey);}catch{/* storage is unavailable */}}
