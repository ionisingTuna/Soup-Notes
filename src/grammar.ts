const typos:[RegExp,string][]=[
 [/\bteh\b/gi,'the'],[/\bhte\b/gi,'the'],[/\badn\b/gi,'and'],[/\btaht\b/gi,'that'],[/\bthier\b/gi,'their'],
 [/\brecieve\b/gi,'receive'],[/\bseperate\b/gi,'separate'],[/\bdefinately\b/gi,'definitely'],[/\bneccessary\b/gi,'necessary'],
 [/\bbeleive\b/gi,'believe'],[/\bfreind\b/gi,'friend'],[/\bwierd\b/gi,'weird'],[/\bgrammer\b/gi,'grammar'],
 [/\buntill\b/gi,'until'],[/\bbecuase\b/gi,'because'],[/\baccomodate\b/gi,'accommodate'],[/\boccurence\b/gi,'occurrence'],
 [/\btommorow\b/gi,'tomorrow'],[/\bwich\b/gi,'which'],[/\bwritting\b/gi,'writing'],[/\bcouldnt\b/gi,"couldn't"],[/\bdont\b/gi,"don't"],[/\bwont\b/gi,"won't"],[/\bcant\b/gi,"can't"],[/\bdidnt\b/gi,"didn't"],[/\bisnt\b/gi,"isn't"],
];
const proper=[
 // days and months
 'monday','tuesday','wednesday','thursday','friday','saturday','sunday',
 'january','february','march','april','june','july','august','september','october','november','december',
 // countries
 'afghanistan','albania','algeria','andorra','angola','argentina','armenia','australia','austria','azerbaijan',
 'bahamas','bahrain','bangladesh','barbados','belarus','belgium','belize','benin','bhutan','bolivia','bosnia','botswana','brazil','brunei','bulgaria','burundi',
 'cambodia','cameroon','canada','chad','chile','china','colombia','comoros','congo','croatia','cuba','cyprus','czechia',
 'denmark','djibouti','dominica',
 'ecuador','egypt','eritrea','estonia','eswatini','ethiopia',
 'fiji','finland','france',
 'gabon','gambia','georgia','germany','ghana','greece','grenada','guatemala','guinea','guyana',
 'haiti','honduras','hungary',
 'iceland','india','indonesia','iran','iraq','ireland','israel','italy',
 'jamaica','japan','jordan',
 'kazakhstan','kenya','kuwait','kyrgyzstan',
 'laos','latvia','lebanon','lesotho','liberia','libya','liechtenstein','lithuania','luxembourg',
 'madagascar','malawi','malaysia','maldives','mali','malta','mauritania','mauritius','mexico','moldova','monaco','mongolia','montenegro','morocco','mozambique','myanmar',
 'namibia','nepal','netherlands','nicaragua','niger','nigeria','norway',
 'oman',
 'pakistan','palau','panama','paraguay','peru','philippines','poland','portugal',
 'qatar',
 'romania','russia','rwanda',
 'samoa','senegal','serbia','seychelles','singapore','slovakia','slovenia','somalia','spain','sudan','suriname','sweden','switzerland','syria',
 'taiwan','tajikistan','tanzania','thailand','togo','tonga','tunisia','turkey','turkmenistan','tuvalu',
 'uganda','ukraine','uruguay','uzbekistan',
 'vanuatu','vatican','venezuela','vietnam',
 'yemen',
 'zambia','zimbabwe',
 'england','scotland','wales','britain','europe','asia','africa','america','americas',
 // nationalities and languages
 'irish','english','german','french','spanish','italian','portuguese','dutch','polish','swedish','norwegian','danish','finnish','austrian','swiss','belgian','greek','turkish','russian','ukrainian','czech','slovak','hungarian','romanian','bulgarian','croatian','serbian','american','canadian','mexican','brazilian','argentinian','chilean','peruvian','colombian','chinese','japanese','korean','indian','pakistani','indonesian','thai','vietnamese','filipino','australian','egyptian','nigerian','kenyan','moroccan','scottish','welsh','british','european','asian','african','arabic','hebrew','latin',
 // common unambiguous first names (skipping word-collisions like May, Bill, Mark, Grace)
 'orla','kaya','bren','brynn','lou','aisha','aoife','ciara','saoirse','niamh','oisin','cillian','ronan','sinead','padraig','seamus','declan','eoin','fionn','tadhg','liam','noah','oliver','elijah','mateo','theodore','henry','lucas','levi','leo','julian','owen','ezra','asher','felix','atlas','silas','jude','emmett','nora','isla','aurora','ivy','eloise','hazel','violet','clara','freya','juniper','mabel','otis','hugo','stella','wren','otto','ida','edith','ruth','agnes','cecil','maude','alma','ernest','florence','arthur','beatrice','walter','margot','hattie','amos','esther','bram','ines','soren','anouk','lars','astrid','nikolai','elsa','mateusz','zofia','piotr','kasia','tomas','ewa','jakub','agnieszka','giulia','matteo','chiara','lorenzo','alessia','jeroen','sanne','bram','femke','raj','priya','arjun','ananya','yuki','haruto','sakura','ren','amina','yusuf','zara','omar','layla','diego','valentina','mateo','camila','sofia','sebastian','isabella','nikita','dmitri','anya','boris','katya','pavel','irina',
];
const properPattern=new RegExp(`(?:^|[^\\p{L}])(${proper.sort((a,b)=>b.length-a.length).join('|')})(?=$|[^\\p{L}])`,'giu');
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
 body=body.replace(properPattern,(m,name)=>m.replace(name,name[0].toUpperCase()+name.slice(1).toLowerCase()));
 if(!/[.!?"')\]]$/u.test(body))body+='.';
 return prefix+body;
}
