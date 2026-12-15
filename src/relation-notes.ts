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
export function selfName<S extends {text:string}>(lines:S[]){
 for(const line of lines){const m=line.text.match(/\bmy name is\s+([\p{L}\p{M}][\p{L}\p{M}'-]*)/iu);if(m)return m[1];}
 return null;
}
export function bornQuestion(q:string){
 const clean=tidy(q).replace(/[?.!]+$/,'');
 const m=clean.match(/^where (?:was|is)\s+([\p{L}\p{M}][\p{L}\p{M}' -]{0,63}?)\s+born$/iu)
  ??clean.match(/^birthplace of\s+([\p{L}\p{M}][\p{L}\p{M}' -]{0,63})$/iu)
  ??clean.match(/^([\p{L}\p{M}][\p{L}\p{M}' -]{0,63}?)['']s birthplace$/iu);
 return m?.[1]?.trim()||null;
}
export function bornAnswer<S extends {id:string;text:string}>(q:string,lines:S[]){
 const who=bornQuestion(q);if(!who)return null;
 const self=selfName(lines),isSelf=!!self&&self.toLowerCase()===who.toLowerCase();
 const candidates=personNotes(who,lines);
 if(isSelf)for(const line of lines){if(!candidates.includes(line)&&/\b(?:i|me|my)\b/i.test(line.text))candidates.push(line);}
 const hits:{source:S;answer:string}[]=[];
 for(const source of candidates){
  const text=source.text.replace(/^\[[\d-]+\]\s*/,'');
  const labeled=text.match(/^([^:]{2,75}):\s*(.+)$/u);
  if(labeled&&/\b(born|birthplace|birth place)\b/i.test(labeled[1])){hits.push({source,answer:labeled[2].trim()});continue;}
  const born=text.match(/\bborn\s+(?:in\s+)?([^.;,]+)/iu);
  if(born)hits.push({source,answer:born[1].trim()});
 }
 if(!hits.length)return {kind:'none' as const};
 const seen=new Map<string,string>();for(const h of hits)if(!seen.has(h.answer.toLowerCase()))seen.set(h.answer.toLowerCase(),h.answer);
 if(seen.size===1)return {kind:'ok' as const,hits:[hits[0]],answer:hits[0].answer};
 if(seen.size<=3)return {kind:'ok' as const,hits,answer:[...seen.values()].reverse().join(', ')};
 return {kind:'conflict' as const,hits};
}
