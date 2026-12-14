import {pairedChunkBytes as chunkBytes} from './sound-protocol.ts';
import {dictDeflate,dictInflate} from './dict-deflate.ts';
const enc=new TextEncoder(), prefix='\u001eSOUPZIP:', zprefix='\u001eSOUPDZ1:';
const length=(text:string)=>enc.encode(text).length;
const asBlob=(bytes:Uint8Array<ArrayBuffer>)=>new Blob([bytes]);
const b64=(bytes:Uint8Array)=>{let body='';for(let at=0;at<bytes.length;at+=8192)body+=String.fromCharCode(...bytes.subarray(at,at+8192));return btoa(body);};
export async function packSoundNote(note:string,allowDict=false){
 if(length(note)<chunkBytes*2)return note;
 const best={text:note,size:Math.ceil(length(note)/chunkBytes)};
 if('CompressionStream' in globalThis)try{
  const stream=new Blob([note]).stream().pipeThrough(new CompressionStream('gzip'));
  const packed=prefix+b64(new Uint8Array(await new Response(stream).arrayBuffer()));
  const size=Math.ceil(length(packed)/chunkBytes);if(size<best.size){best.text=packed;best.size=size;}
 }catch{/* gzip unavailable or failed; dictionary path may still apply */}
 if(allowDict)try{
  const packed=zprefix+b64(dictDeflate(note));
  const size=Math.ceil(length(packed)/chunkBytes);if(size<best.size){best.text=packed;best.size=size;}
 }catch{/* keep the gzip or plain candidate */}
 return best.text;
}
export async function unpackSoundNote(text:string){
 if(text.startsWith(zprefix))return dictInflate(Uint8Array.from(atob(text.slice(zprefix.length)),c=>c.charCodeAt(0)));
 if(!text.startsWith(prefix))return text;
 const bytes=Uint8Array.from(atob(text.slice(prefix.length)),c=>c.charCodeAt(0));
 const reader=asBlob(bytes).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
 const decoder=new TextDecoder('utf-8',{fatal:true});let length=0, textOut='';
 try{
  while(true){const {value,done}=await reader.read();if(done)break;
   length+=value.byteLength;if(length>360_000)throw new Error('Expanded note exceeds size limit');
   textOut+=decoder.decode(value,{stream:true});
  }
  return textOut+decoder.decode();
 }catch(error){await reader.cancel().catch(()=>{});throw error;}
}
