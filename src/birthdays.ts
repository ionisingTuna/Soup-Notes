const months=['January','February','March','April','May','June','July','August','September','October','November','December'];
const mon=months.map(m=>`${m.slice(0,3)}(?:${m.slice(3)})?${m==='September'?'(?:t)?':''}`).join('|');
const day='(?:0?[1-9]|[12][0-9]|3[01])';
const date=new RegExp(`(?:^|\\b)(?:(?:${day})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${mon})\\.?(?:,?\\s+\\d{4})?|(?:${mon})\\.?\\s+(?:${day})(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[./-]\\d{1,2}(?:[./-]\\d{4})?)(?![\\p{L}\\d])`,'iu');
const tidy=(s:string)=>s.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g,'').replace(/[’‘]/g,"'").replace(/\s+/g,' ').trim();
const name=(s:string)=>tidy(s).toLowerCase().replace(/'s$/,'');
const person="([\\p{L}\\p{M}][\\p{L}\\p{M} '-]{0,60}?)";
const pattern=(s:string)=>new RegExp(s,'iu');
const sep='(?:\\s*[:=–—-]\\s*|\\s+)';
function canonicalBirthday(answer:string){
 const raw=answer.trim().toLowerCase();
 const iso=/^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
 const numeric=/^(\d{1,2})([./-])(\d{1,2})(?:\2(\d{4}))?$/.exec(raw);
 let m=0,d=0,y:number|undefined;
 if(iso){y=Number(iso[1]);m=Number(iso[2]);d=Number(iso[3]);}
 else if(numeric){const a=Number(numeric[1]),b=Number(numeric[3]);y=numeric[4]?Number(numeric[4]):undefined;
  if(numeric[2]!=='.'&&a<=12&&b<=12&&a!==b&&a>0&&b>0)return {ambiguous:true,key:raw};
  [d,m]=b>12&&numeric[2]!=='.'?[b,a]:[a,b];
 }else{m=months.findIndex(month=>raw.includes(month.slice(0,3).toLowerCase()))+1;d=Number(raw.match(/\b\d{1,2}(?!\d)/)?.[0]);const year=raw.match(/\b\d{4}\b/)?.[0];if(year)y=Number(year);}
 const yr=y??2000,check=new Date(0);check.setUTCFullYear(yr,m-1,d);
 return m>0&&m<=12&&d>0&&check.getUTCMonth()===m-1&&check.getUTCDate()===d?{ambiguous:false,key:`${m}-${d}`,year:y}:null;
}
export function birthdayAnswer<S extends {text:string}>(question:string, lines:S[]) {
 const q=tidy(question).replace(/[?!.,]+$/,'');
 const query=q.replace(/^(?:when(?:\s+is|\s+was|'s)?|what(?:\s+date|\s+day)?(?:\s+is|'s)?|on\s+what\s+date\s+was)\s+/i,'').trim();
 const subject=[pattern(`^${person}\\s+birthday$`),pattern(`^birthday\\s+(?:of\\s+)?${person}$`),pattern(`^${person}\\s+born$`)].map(re=>query.match(re)?.[1]).find(Boolean);
 if(!subject)return null;
 const who=name(subject),targets=new Set([who,who.replace(/s$/,'')]);
 const hits=birthdayEntries(lines).filter(hit=>targets.has(hit.owner));
 const exact=hits.filter(hit=>hit.owner===who);return exact.length?exact:hits;
}
export function isBirthdayList(question:string){
 const q=tidy(question).replace(/[?!.,]+$/,'');
 return /^(?:(?:please )?(?:show(?: me)?|list|find|give me)\s+(?:all\s+(?:the\s+)?)?|(?:all\s+(?:the\s+)?)?)birthdays(?:\s+(?:in|from)\s+(?:(?:my|the)\s+)?notes?)?$/i.test(q);
}
export function birthdayEntries<S extends {text:string}>(lines:S[]){
 const rules=[pattern(`^${person}(?:\\s*[-:–—]\\s*|\\s+)birthday(?:\\s+is)?(?:\\s+on)?${sep}(.+)$`),pattern(`^birthday\\s+(?:of\\s+)?${person}${sep}((?:\\d|${mon}).*)$`),pattern(`^${person}\\s+(?:was\\s+)?born(?:\\s+on)?${sep}(.+)$`)];
 const hits:{source:S;answer:string;owner:string;key:string;year?:number}[]=[];
 for(const source of lines){
  const text=tidy(source.text).replace(/^\[\d{4}-\d{2}-\d{2}\]\s*/,'').replace(/^\[[xX ]\]\s*/,'').replace(/^[-*•]\s+/,'');
  const match=rules.map(rule=>text.match(rule)).find(Boolean);if(!match)continue;
  const owner=name(match[1]);
  const answer=match[2].match(date)?.[0],parsed=answer?canonicalBirthday(answer):null;
  if(answer&&parsed)hits.push({source,answer:parsed.ambiguous?`${answer} (as written; day/month order is unclear)`:answer,owner,key:parsed.key,year:parsed.year});
 }
 return hits;
}
export const hasCalendarDate=(text:string)=>date.test(tidy(text));
