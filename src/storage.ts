import {lockActive,lockedMarker,readSealedNote,sealNote,passkeySlot} from './note-lock';
export type Line = { id: string; text: string; uses: number; date?: string; pinned?: boolean; doneAt?: string; created?: string; touched?: string; sample?: boolean; archiveDivider?: boolean };
export type Note = { lines: Line[]; history: Line[][]; updated: string | null };
export const key = 'soup-notes:document:v2';
export const sealedKey='soup-notes:encrypted:v1';
export const maxChars = 120_000;
export const maxLines = 500;
const isLine = (line: Line): boolean => !!line && typeof line.id==='string' && typeof line.text==='string' && !/[\r\n\u2028\u2029]/u.test(line.text) && Number.isSafeInteger(line.uses) && line.uses>=0;
export function readNote(): { note: Note; raw: string | null; error: boolean } {
  try {
    const raw = noteRevision();
    const note: Note = raw === null ? { lines: [], history: [], updated: null } : raw.startsWith('SOUPDOC1:')?JSON.parse(readSealedNote(raw)).note:JSON.parse(raw);
    if (!Array.isArray(note.lines) || !Array.isArray(note.history) || !note.lines.every(isLine) || !note.history.every(snapshot=>Array.isArray(snapshot) && snapshot.every(isLine))) throw new Error('Invalid note');
    return { note, raw, error: false };
  } catch {
    return { note: { lines: [], history: [], updated: null }, raw: null, error: true };
  }
}
export function newLine(text: string): Line {
  const now = new Date().toISOString();
  return { id: crypto.randomUUID(), text, uses: 0, created: now, touched: now };
}
export function plainLine(line: Line): string {
  return `${line.date ? `[${line.date}] ` : ''}${line.text}`;
}
export function textOf(lines: Line[]): string {
  return lines.map(plainLine).join('\n');
}
export function parseText(text: string): Line[] {
  const lines = text.split(/\r\n?|\n|\u2028|\u2029/u).map(s => s.trim()).filter(Boolean);
  if (text.length > maxChars || lines.length > maxLines) throw new Error('This list exceeds 500 lines or 120,000 characters.');
  return lines.map(s => {
    const match = s.match(/^\[(\d{4}-\d{2}-\d{2})\] (.+)$/);
    return match ? {...newLine(match[2]), date: match[1]} : newLine(s);
  });
}
export function rank(lines: Line[]): Line[] {
  return [...lines].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || (a.pinned && b.pinned ? 0 : b.uses - a.uses));
}
export function changeTick(text: string): string {
  if (/^\[[xX]\]\s/.test(text)) return `[ ]${text.slice(3)}`;
  if (/^\[ \]\s/.test(text)) return `[x]${text.slice(3)}`;
  return `[ ] ${text}`;
}

export type Tombstone = { text: string; ts: string };
const tombKey = 'soup-notes:tombstones:v1';
export function noteRevision(){return localStorage.getItem(sealedKey)??localStorage.getItem(key);}
export function writeNote(note:Note){
 if(localStorage.getItem(sealedKey)){
  if(!lockActive())throw new Error('Note locked');const raw=sealNote(JSON.stringify({note,tombs:readTombstones()}));localStorage.setItem(sealedKey,raw);return raw;
 }
 throw new Error('Set a passphrase before saving');
}
export function migrateNote(expected:string|null){
 const initial=readNote();
 if(initial.error||initial.raw!==expected||localStorage.getItem(sealedKey))throw new Error('Note changed');
 const contents=JSON.stringify({note:initial.note,tombs:readTombstones()});
 const cipher=sealNote(contents);if(readSealedNote(cipher)!==contents)throw new Error('Could not verify migration');
 // Keep the old note until the verified encrypted envelope is durably written.
 localStorage.setItem(sealedKey,cipher);
 try{finishMigration();}catch(e){if(localStorage.getItem(key)!==lockedMarker)localStorage.removeItem(sealedKey);throw e;}
}
// Also run after unlock, to complete cleanup if the browser closed after the encrypted write.
export function finishMigration(){
 if(!lockActive()||!localStorage.getItem(sealedKey))throw new Error('Missing encrypted note');
 localStorage.setItem(key,lockedMarker);
 for(const k of [tombKey,'soup-sync-last-pair:v1',...Array.from({length:5},(_,i)=>`soup-sound-checkpoint:v${i+1}`)])localStorage.removeItem(k);
}
export function eraseNote(){localStorage.removeItem(passkeySlot);localStorage.removeItem(key);localStorage.removeItem(sealedKey);localStorage.removeItem(tombKey);}

export function readTombstones(): Tombstone[] {
  try {
    const sealed=localStorage.getItem(sealedKey),raw=localStorage.getItem(tombKey);
    const list: unknown=sealed?JSON.parse(readSealedNote(sealed)).tombs:raw?JSON.parse(raw):[];
    return Array.isArray(list) ? list.filter((t): t is Tombstone => !!t && typeof (t as Tombstone).text === 'string' && typeof (t as Tombstone).ts === 'string') : [];
  } catch { return []; }
}
export function recordTombstones(entries: Tombstone[]) {
  if (!entries.length) return;
  const map = new Map(readTombstones().map(t => [t.text, t.ts]));
  for (const e of entries) map.set(e.text, map.has(e.text) && map.get(e.text)! > e.ts ? map.get(e.text)! : e.ts);
  const pruned = [...map.entries()].sort((a, b) => b[1].localeCompare(a[1])).slice(0, 500);
  const tombs=pruned.map(([text,ts])=>({text,ts}));
  const sealed=localStorage.getItem(sealedKey);
  if(sealed){const {note}=JSON.parse(readSealedNote(sealed));const raw=sealNote(JSON.stringify({note,tombs}));localStorage.setItem(sealedKey,raw);return raw;}
  localStorage.setItem(tombKey,JSON.stringify(tombs));return undefined;
}
