const tidy=(s:string)=>s.normalize('NFKC').replace(/[’‘]/g,"'").replace(/\s+/g,' ').trim();
const fold=(s:string)=>tidy(s).toLowerCase();
const person=/^[\p{L}\p{M}][\p{L}\p{M}'-]*(?: [\p{L}\p{M}][\p{L}\p{M}'-]*){0,5}$/u;
export function personQuestion(q:string){
 const who=tidy(q).replace(/[?.!]+$/,'').match(/^(?:please )?(?:tell me about|what do (?:i|we) know about|(?:show|list|find)(?: me)? (?:all )?(?:my )?notes (?:about|on)) (.+)$/i)?.[1]?.trim();
 return who&&who.length<=64&&person.test(who)&&!/^(?:me|myself|him|her|them|you|it|everyone|everything|nothing)$/i.test(who)?who:null;
}
export function personNotes<S extends {text:string}>(who:string,lines:S[]){
 const normalized=fold(who),literal=normalized.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 const named=new RegExp(`(?:^|[^\\p{L}\\p{M}\\p{N}'])${literal}(?:'s)?(?=$|[^\\p{L}\\p{M}\\p{N}'])`,'u');
 // An unpunctuated possessive is included only in a labelled fact, not as a substring.
 const unlabeledPossessive=new RegExp(`^(?:\\[[^\\]]+\\] )?(?:[-*•] )?${literal}s (?:address|birthday|favou?rite|birth date|phone|email|name|job|partner|pet|food|film|movie|book)\\b`,'u');
 return lines.filter(source=>{const text=fold(source.text);return named.test(text)||unlabeledPossessive.test(text);});
}
