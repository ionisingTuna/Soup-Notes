const typos:[RegExp,string][]=[
 [/\bteh\b/gi,'the'],[/\bhte\b/gi,'the'],[/\badn\b/gi,'and'],[/\btaht\b/gi,'that'],[/\bthier\b/gi,'their'],
 [/\brecieve\b/gi,'receive'],[/\bseperate\b/gi,'separate'],[/\bdefinately\b/gi,'definitely'],[/\bneccessary\b/gi,'necessary'],
 [/\bbeleive\b/gi,'believe'],[/\bfreind\b/gi,'friend'],[/\bwierd\b/gi,'weird'],[/\bgrammer\b/gi,'grammar'],
 [/\buntill\b/gi,'until'],[/\bbecuase\b/gi,'because'],[/\baccomodate\b/gi,'accommodate'],[/\boccurence\b/gi,'occurrence'],
 [/\btommorow\b/gi,'tomorrow'],[/\bwich\b/gi,'which'],[/\bwritting\b/gi,'writing'],[/\bcouldnt\b/gi,"couldn't"],[/\bdont\b/gi,"don't"],[/\bwont\b/gi,"won't"],[/\bcant\b/gi,"can't"],[/\bdidnt\b/gi,"didn't"],[/\bisnt\b/gi,"isn't"],
];
const keepCase=(found:string,rep:string)=>found[0]===found[0].toUpperCase()?rep[0].toUpperCase()+rep.slice(1):rep;
export function fixGrammar(text:string){
 let body=text,prefix='';
 const todo=body.match(/^(\[[ xX]\]\s+)/);
 if(todo){prefix=todo[1];body=body.slice(prefix.length);}
 body=body.replace(/\s+/g,' ').trim();
 if(!body)return text;
 body=body.replace(/\bi\b/g,'I').replace(/\bi('m|'ve|'ll|'d)\b/gi,(_m,s)=>'I'+s.toLowerCase());
 for(const [pattern,rep] of typos)body=body.replace(pattern,found=>keepCase(found,rep));
 body=body.replace(/(^|[.!?]\s+)([\p{Ll}])/gu,(_m,head,c)=>head+c.toUpperCase());
 if(!/[.!?"')\]]$/u.test(body))body+='.';
 return prefix+body;
}
