import {chromium} from 'playwright';
const browser=await chromium.launch({channel:'chrome'});
const suffix=process.argv[2]??'after';
try {
 for(const [device,viewport,colorScheme] of [['mobile',{width:320,height:820},'light'],['desktop',{width:1200,height:975},'dark']]){
  const ctx=await browser.newContext({viewport,colorScheme});const p=await ctx.newPage();await p.goto('http://localhost:4173/');
  await p.getByRole('button',{name:'TRY A SAMPLE NOTE',exact:true}).click();
  await p.screenshot({path:`/downloads/soup-${suffix}-${device}.png`,fullPage:true});
  if(suffix==='after' && device==='mobile'){await p.getByRole('button',{name:'TODOS',exact:true}).click();await p.screenshot({path:'/downloads/soup-after-todos.png',fullPage:true});}
  await ctx.close();
 }
}finally{await browser.close();}
