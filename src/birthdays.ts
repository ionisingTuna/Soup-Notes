const month='January|February|March|April|May|June|July|August|September|October|November|December';
const date = new RegExp(`\\b(?:(?:0?[1-9]|[12][0-9]|3[01])(?:st|nd|rd|th)?\\s+(?:${month})|(?:${month})\\s+(?:0?[1-9]|[12][0-9]|3[01])(?:st|nd|rd|th)?)\\b(?:,?\\s+\\d{4}\\b)?`,'i');
const name = (s:string) => s.toLowerCase().replace(/[’']/g,"'").trim().replace(/'s$/,'').replace(/\s+/g,' ');
export function birthdayAnswer<S extends {text:string}>(question:string, lines:S[]) {
  const query=question.trim().replace(/[?!.,]+$/,'').replace(/^(?:when\s+is|what\s+is)\s+/i,'');
  const subject=query.match(/^([\p{L}\p{M}][\p{L}\p{M}\s'’-]{0,60})\s+birthday$/iu)?.[1] ?? query.match(/^birthday\s+(?:of\s+)?([\p{L}\p{M}][\p{L}\p{M}\s'’-]{0,60})$/iu)?.[1];
  if(!subject)return null;
  const who=name(subject), targets=new Set([who,who.replace(/s$/,'')]);
  const hits:{source:S;answer:string}[]=[];
  for (const source of lines) {
    const match=source.text.replace(/^\[\d{4}-\d{2}-\d{2}\]\s*/,'').match(/^([\p{L}\p{M}][\p{L}\p{M}\s'’-]{0,60})\s+birthday(?:\s+is)?(?:\s+on)?\s*[:=-]?\s+(.+)$/iu);
    if(!match || !targets.has(name(match[1])))continue;
    const answer=match[2].match(date)?.[0];
    if(answer)hits.push({source,answer});
  }
  const exact=hits.filter(hit=>name(hit.source.text.replace(/^\[\d{4}-\d{2}-\d{2}\]\s*/,'').split(/\s+birthday/i)[0])===who);
  return exact.length?exact:hits;
}
export const hasCalendarDate=(text:string)=>date.test(text);
