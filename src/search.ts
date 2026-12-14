export function matches(text:string,query:string){
 const q=query.trim().toLocaleLowerCase(),t=text.toLocaleLowerCase();if(t.includes(q))return true;
 if(!/^[\p{L}\p{N}]{4,32}$/u.test(q))return false;
 return (t.match(/[\p{L}\p{N}]+/gu)??[]).some(word=>{
   if(Math.abs(word.length-q.length)>1)return false;
   let i=0,j=0,changes=0;
   while(i<q.length&&j<word.length){if(q[i]===word[j]){i++;j++;continue;}if(++changes>1)return false;
     if(q.length===word.length&&q[i]===word[j+1]&&q[i+1]===word[j]){i+=2;j+=2;}
     else {if(q.length>=word.length)i++;if(word.length>=q.length)j++;}
   }
   return changes+(q.length-i)+(word.length-j)<=1;
 });
}
