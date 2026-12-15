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
const irregular:Record<string,string>={
 take:'take|takes|took|taking',go:'go|goes|went|going',eat:'eat|eats|ate|eating',drink:'drink|drinks|drank|drinking',
 have:'have|has|had|having',do:'do|does|did|doing',buy:'buy|buys|bought|buying',make:'make|makes|made|making',
 get:'get|gets|got|getting',see:'see|sees|saw|seeing',know:'know|knows|knew|knowing',wear:'wear|wears|wore|wearing',
 use:'use|uses|used|using',take2:'x',
};
const negation=/\b(?:don't|do not|doesn't|does not|didn't|did not|never|no longer|stopped|quit|gave up|had to stop)\b/i;
export function yesNoQuestion(q:string){
 const clean=tidy(q).replace(/[?.!]+$/,'');
 const m=clean.match(/^(?:do|does|did|am i|is|are|was|were|have|has|had|can i|could|should|will|would)\s+([\p{L}\p{M}][\p{L}\p{M}' -]{1,80})$/iu);
 if(!m)return null;
 const rest=m[1].trim().split(/\s+/);
 if(rest.length<2)return null;
 const first=rest[0].toLowerCase();
 const self=first==='i'||first==='me'||first==='my'||first==='we';
 const verbIndex=self?1:rest.findIndex(w=>w.toLowerCase() in irregular||/e$|s$/.test(w.toLowerCase()));
 if(verbIndex<0||verbIndex>=rest.length-1)return null;
 const who=self?null:rest.slice(0,verbIndex).join(' ');
 const verb=rest[verbIndex].toLowerCase().replace(/s$/,'');
 const object=rest.slice(verbIndex+1).join(' ').replace(/^(?:any|a|an|the|my)\s+/i,'');
 if(!object)return null;
 return {who,verb,object};
}
export function yesNoAnswer<S extends {id:string;text:string}>(q:string,lines:S[]){
 const parsed=yesNoQuestion(q);if(!parsed)return null;
 const verbPattern=new RegExp(`\\b(?:${irregular[parsed.verb]??`${parsed.verb}e?s?|${parsed.verb.replace(/e$/,'')}ing|${parsed.verb}ed`})\\b`,'iu');
 const objectWords=parsed.object.toLowerCase().split(/\s+/).filter(w=>w.length>1);
 if(!objectWords.length)return null;
 let candidates=parsed.who?personNotes(parsed.who,lines):lines;
 const hits=candidates.filter(line=>{
  const text=line.text.toLowerCase();
  return verbPattern.test(text)&&objectWords.every(w=>text.includes(w));
 });
 if(!hits.length)return {kind:'none' as const};
 const negative=hits.filter(l=>negation.test(l.text));
 const positive=hits.filter(l=>!negation.test(l.text));
 if(negative.length&&positive.length)return {kind:'conflict' as const,hits:[positive[0],negative[0]]};
 return {kind:'ok' as const,hits,answer:negative.length?'No':'Yes'};
}
const pastTense:Record<string,string>={drank:'drink',ate:'eat',took:'take',went:'go',had:'have',did:'do',saw:'see',bought:'buy',made:'make',ran:'run',met:'meet',read:'read',wrote:'write',drove:'drive',slept:'sleep',swam:'swim',spoke:'speak',got:'get',gave:'give',came:'come',left:'leave',felt:'feel',drunk:'drink'};
const stem=(w:string)=>{const l=w.toLowerCase();return pastTense[l]??l.replace(/(ing|ed|es|s)$/,'');};
export function lastTimeAnswer<S extends {id:string;text:string;date?:string;created?:string}>(q:string,lines:S[]){
 const clean=tidy(q).replace(/[?.!]+$/,'');
 const m=clean.match(/^(?:when was the last time (?:i|we) (.+)|when did (?:i|we) last (.+))$/iu);
 if(!m)return null;
 const activity=(m[1]??m[2]).trim();
 const words=activity.toLowerCase().split(/[^\p{L}\p{M}]+/u).filter(w=>w.length>2&&!['the','and','with','any','some','that','this','time','last','today','yesterday'].includes(w));
 if(!words.length)return null;
 const stems=words.map(stem);
 const hits=lines.filter(line=>{
  const text=line.text.toLowerCase();
  const lineStems=text.split(/[^\p{L}\p{M}]+/u).filter(Boolean).map(stem);
  return stems.every(s=>lineStems.some(ls=>ls.startsWith(s)||s.startsWith(ls)));
 });
 if(!hits.length)return {kind:'none' as const};
 const stamp=(line:S)=>line.date?Date.parse(`${line.date}T00:00:00`):Date.parse(line.created??'')||0;
 const latest=hits.reduce((a,b)=>stamp(b)>=stamp(a)?b:a);
 const when=latest.date??(Date.parse(latest.created??'')?new Date(latest.created!).toLocaleDateString(undefined,{day:'numeric',month:'long',year:'numeric'}):undefined);
 if(!when)return {kind:'none' as const};
 return {kind:'ok' as const,source:latest,answer:String(when)};
}
export function lastTimeQuestion(q:string){
 return /^when (?:was the last time (?:i|we)|did (?:i|we) last) /iu.test(tidy(q).replace(/[?.!]+$/,''));
}
