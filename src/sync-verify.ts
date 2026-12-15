import {checksum} from './sound-protocol.ts';
const encoder=new TextEncoder();
const stripMeta=(line:string)=>{const m=/^\u0002([TD])[0-9a-z]+\|(.*)$/.exec(line);return m?(m[1]==='T'?m[2]:''):line;};
export const canonicalNote=(text:string)=>text.split('\n').map(stripMeta).map(line=>line.trim()).filter(Boolean).sort().join('\n');
export const verifyCode=(text:string)=>checksum(encoder.encode(canonicalNote(text)));
