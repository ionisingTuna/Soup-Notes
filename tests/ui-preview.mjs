import {chromium} from 'playwright';
const browser=await chromium.launch({channel:'chrome'});
const suffix=process.argv[2]??'after';
try {
 for(const [device,viewport,colorScheme] of [['mobile',{width:320,height:820},'light'],['desktop',{width:1200,height:975},'dark']]){
  const ctx=await browser.newContext({viewport,colorScheme});const p=await ctx.newPage();await p.goto('http://localhost:4173/');
  await p.getByRole('button',{name:'TRY A SAMPLE NOTE',exact:true}).click();
  await p.screenshot({path:`/downloads/soup-${suffix}-${device}.png`,fullPage:true});
  if(suffix==='after' && device==='mobile'){
    await p.getByRole('button',{name:'SYNC',exact:true}).click();await p.locator('[aria-label="Sync"]').screenshot({path:'/downloads/soup-sync-final.png'});
    await p.getByRole('button',{name:'CLOSE SYNC',exact:true}).click();await p.getByText('MORE',{exact:true}).click();await p.locator('details.more').screenshot({path:'/downloads/soup-more-final.png'});
  }
  await ctx.close();
 }
}finally{await browser.close();}
