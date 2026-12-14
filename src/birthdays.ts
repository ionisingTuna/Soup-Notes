const month='January|February|March|April|May|June|July|August|September|October|November|December';
const date = new RegExp(`\\b(?:(?:0?[1-9]|[12][0-9]|3[01])(?:st|nd|rd|th)?\\s+(?:${month})|(?:${month})\\s+(?:0?[1-9]|[12][0-9]|3[01])(?:st|nd|rd|th)?)\\b(?:,?\\s+\\d{4}\\b)?`,'i');
const tidy=(s:string)=>s.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g,'').replace(/\s+/g,' ').trim();
const name = (s:string) => tidy(s).toLowerCase().replace(/[’']/g,"'").replace(/'s$/,'');
export function birthdayAnswer<S extends {text:string}>(question:string, lines:S[]) {
  const query=tidy(question).replace(/[?!.,]+$/,'').replace(/^(?:when\s+is|what\s+is)\s+/i,'').trim();
  const subject=query.match(/^([\p{L}\p{M}][\p{L}\p{M}\s'’-]{0,60})\s+birthday$/iu)?.[1] ?? query.match(/^birthday\s+(?:of\s+)?([\p{L}\p{M}][\p{L}\p{M}\s'’-]{0,60})$/iu)?.[1];
  if(!subject)return null;
  const who=name(subject), targets=new Set([who,who.replace(/s$/,'')]);
  const hits:{source:S;answer:string;owner:string}[]=[];
  for (const source of lines) {
    const text=tidy(source.text).replace(/^\[\d{4}-\d{2}-\d{2}\]\s*/,'').replace(/^\[[xX ]\]\s*/,'').replace(/^[-*•]\s+/,'');
    const match=text.match(/^([\p{L}\p{M}][\p{L}\p{M}\s'’-]{0,60})\s+birthday(?:\s+is)?(?:\s+on)?(?:\s*[:=–—-]\s*|\s+)(.+)$/iu) ?? text.match(/^birthday\s+(?:of\s+)?([\p{L}\p{M}][\p{L}\p{M}\s'’-]{0,60}?)(?:\s*[:=–—-]\s*|\s+)(\d.*)$/iu);
    if(!match)continue;
    const owner=name(match[1]);
    if(!targets.has(owner))continue;
    const answer=match[2].match(date)?.[0];
    if(answer)hits.push({source,answer,owner});
  }
  const exact=hits.filter(hit=>hit.owner===who);
  return exact.length?exact:hits;
}
export const hasCalendarDate=(text:string)=>date.test(tidy(text));
