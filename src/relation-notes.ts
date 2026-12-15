import {personNotes} from './person-notes';
const tidy=(s:string)=>s.normalize('NFKC').replace(/[’‘]/g,"'").replace(/\s+/g,' ').trim();
const word=(s:string)=>s.toLowerCase().replace(/s$/,'');
const synonyms:Record<string,string[]>={
 pet:['pet','cat','dog','animal','bird','fish','rabbit','hamster','horse'],
 address:['address','street','home','location'],
 film:['film','movie'],movie:['movie','film'],
 phone:['phone','number','mobile','telephone'],
 email:['email','mail'],
 job:['job','work','occupation','role','title'],
 food:['food','dish','meal','cuisine'],
 color:['color','colour'],colour:['colour','color'],
 birthday:['birthday','born','birthdate'],
 name:['name','called'],
};
const stop=new Set(['the','a','an','my','their','his','her','favourite','favorite','best','current']);
export function relationQuery(q:string){
 const clean=tidy(q).replace(/[?.!]+$/,'').replace(/^(?:please )?(?:what(?:'s| is| are)?|who(?:'s| is)?|which)\s+(?:is\s+)?(?:the\s+)?/i,'');
 let key='',who='';
 let m=clean.match(/^([\p{L}\p{M}][\p{L}\p{M} -]{0,40}?)\s+of\s+([\p{L}\p{M}][\p{L}\p{M}' -]{0,63})$/iu);
 if(m){key=m[1];who=m[2];}
 else{m=clean.match(/^([\p{L}\p{M}][\p{L}\p{M}' -]{0,63}?)['']s\s+([\p{L}\p{M}][\p{L}\p{M} -]{0,40})$/iu);if(m){who=m[1];key=m[2];}}
 key=tidy(key).toLowerCase();who=tidy(who);
 if(!key||!who||key.split(' ').length>4)return null;
 const terms=new Set<string>();
 for(const raw of key.split(/[ -]+/)){const w=word(raw);if(stop.has(w))continue;terms.add(w);for(const s of synonyms[w]??[])terms.add(s);}
 if(!terms.size)return null;
 return {who,terms};
}
export function relationAnswer<S extends {id:string;text:string}>(q:string,lines:S[]){
 const parsed=relationQuery(q);if(!parsed)return null;
 const named=personNotes(parsed.who,lines);
 const structured=/^\s*(?:\[[\d-]+\]\s*)?(?:[-*•]\s*)?([^:]{2,75}):\s*(.+)$/u;
 const hits:{source:S;answer:string}[]=[];
 for(const source of named){
  const match=source.text.match(structured);if(!match)continue;
  const labelWords=match[1].toLowerCase().split(/[^\p{L}\p{M}]+/u).filter(Boolean).map(word);
  if(labelWords.some(w=>parsed.terms.has(w)))hits.push({source,answer:match[2].trim()});
 }
 if(!hits.length)return {kind:'none' as const};
 const values=new Set(hits.map(h=>h.answer.toLowerCase()));
 return values.size>1?{kind:'conflict' as const,hits}:{kind:'ok' as const,hits:[hits[0]]};
}
