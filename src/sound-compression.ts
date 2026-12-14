import {pairedChunkBytes as chunkBytes} from './sound-protocol.ts';
const enc=new TextEncoder(), prefix='\u001eSOUPZIP:';
const length=(text:string)=>enc.encode(text).length;
const asBlob=(bytes:Uint8Array<ArrayBuffer>)=>new Blob([bytes]);
export async function packSoundNote(note:string){
 if(length(note)<chunkBytes*2||!('CompressionStream' in globalThis))return note;
 try{
  const stream=new Blob([note]).stream().pipeThrough(new CompressionStream('gzip'));
  const bytes=new Uint8Array(await new Response(stream).arrayBuffer());
  let body='';for(let at=0;at<bytes.length;at+=8192)body+=String.fromCharCode(...bytes.subarray(at,at+8192));
  const packed=prefix+btoa(body);
  return Math.ceil(length(packed)/chunkBytes)<Math.ceil(length(note)/chunkBytes)?packed:note;
 }catch{return note;}
}
export async function unpackSoundNote(text:string){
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
