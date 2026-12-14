import {checksum} from './sound-protocol.ts';
const encoder=new TextEncoder();
export const canonicalNote=(text:string)=>text.split('\n').map(line=>line.trim()).filter(Boolean).sort().join('\n');
export const verifyCode=(text:string)=>checksum(encoder.encode(canonicalNote(text)));
