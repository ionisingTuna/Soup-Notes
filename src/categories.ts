const categories:Record<string,string[]>={
 women:['woman','women','female','sister','mother','mum','mom','mommy','daughter','wife','aunt','grandmother','grandma','niece','girlfriend','girl','lady','ladies'],
 woman:['woman','women','female','sister','mother','mum','mom','mommy','daughter','wife','aunt','grandmother','grandma','niece','girlfriend','girl','lady','ladies'],
 men:['man','men','male','brother','father','dad','daddy','son','husband','uncle','grandfather','grandpa','nephew','boyfriend','boy'],
 man:['man','men','male','brother','father','dad','daddy','son','husband','uncle','grandfather','grandpa','nephew','boyfriend','boy'],
 family:['family','sister','brother','mother','father','mum','mom','dad','son','daughter','wife','husband','aunt','uncle','grandmother','grandfather','grandma','grandpa','niece','nephew','cousin','parent','parents','sibling','siblings'],
 relatives:['family','sister','brother','mother','father','mum','mom','dad','son','daughter','wife','husband','aunt','uncle','grandmother','grandfather','grandma','grandpa','niece','nephew','cousin','parent','parents','sibling','siblings'],
 pets:['pet','pets','cat','cats','dog','dogs','kitten','puppy','hamster','rabbit','parrot','fish','horse'],
 animals:['animal','animals','pet','pets','cat','cats','dog','dogs','kitten','puppy','hamster','rabbit','parrot','fish','horse','bird'],
};
export function categoryLines<S extends {id:string;text:string;archiveDivider?:boolean}>(q:string,lines:S[]){
 const key=q.trim().replace(/[?.!]+$/,'').toLowerCase();
 if(!/^[\p{L}]{3,15}$/u.test(key))return null;
 const words=categories[key];
 if(!words)return null;
 const pattern=new RegExp(`(?:^|[^\\p{L}])(${words.join('|')})(?:s)?(?:$|[^\\p{L}])`,'iu');
 const hits=lines.filter(line=>!line.archiveDivider&&pattern.test(line.text));
 return hits.length?hits:null;
}
