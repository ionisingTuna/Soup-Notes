import {useState} from 'react';
export function LineContent({text,tag}:{text:string;tag:(s:string)=>void}){
  return <>{text.split(/(https?:\/\/[^\s<>]+|#[\p{L}\p{N}_-]+)/gu).map((part,i)=>{
    if(/^https?:\/\//.test(part)){
      try{const url=new URL(part);if(url.username||url.password||!['http:','https:'].includes(url.protocol))return part;return <a key={i} href={url.href} target="_blank" rel="noopener noreferrer" title={url.href}>{part}</a>;}catch{return part;}
    }
    if(/^#[\p{L}\p{N}_-]+$/u.test(part))return <button key={i} className="inline-tag" onClick={()=>tag(part)}>{part}</button>;
    return part;
  })}</>;
}
export function NoteTools({text,preview}:{text:string;preview:(text:string,before:string)=>void}){
  const [raw,setRaw]=useState<string|null>(null);
  return <div className="note-tools"><div className="row wrap small"><button className="secondary" onClick={()=>setRaw(raw===null?text:null)}>{raw===null?'EDIT PLAIN TEXT':'CANCEL PLAIN TEXT EDIT'}</button></div>
  {raw!==null&&<form onSubmit={e=>{e.preventDefault();preview(raw,text);}}><label>Entire note<textarea value={raw} onChange={e=>setRaw(e.target.value)} maxLength={120000} spellCheck={false}/></label><button>PREVIEW PLAIN TEXT EDIT</button></form>}
  </div>;
}
