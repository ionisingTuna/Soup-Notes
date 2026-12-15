import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const url=process.env.SOUP_URL??'http://localhost:4173/';
const browser=await chromium.launch({channel:process.env.SOUP_CHROME??'chrome'});
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const button=name=>page.getByRole('button',{name:name==='ADD'?/^ADD( NOTE)?$/:name,exact:name!=='ADD'});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url);for(const n of ['Note passphrase','Repeat note passphrase'])await page.getByRole('textbox',{name:n,exact:true}).fill('quick release synthetic phrase');await button('ENCRYPT NOTE').click();await page.getByRole('tab',{name:'NOTES',exact:true}).click().catch(()=>{});await page.waitForTimeout(200);await page.getByRole('textbox',{name:'New line'}).fill('Lou birthday 23 December');await button('ADD').click();
 await page.getByRole('tab',{name:'AI CHAT',exact:true}).click().catch(()=>{});await page.waitForTimeout(200);await page.getByRole('textbox',{name:'Question'}).fill('When is Lou birthday?');await button('ASK').click();await page.getByRole('button',{name:'Jump to source: Lou birthday 23 December'}).waitFor({timeout:8000});
 await page.getByRole('tab',{name:'SETTINGS',exact:true}).click().catch(()=>{});await page.getByRole('heading',{name:'WI-FI SYNC',exact:true}).waitFor();
 for(const name of ['ASK MODE','ADD MODE','SYNC','COLOUR GRID','TAKE TURNS','SOUND'])assert.equal(await button(name).count(),0);
 assert.equal(await page.locator('#recovery').isVisible(),false);assert.deepEqual(errors,[]);console.log('PASS: loads, saves, uses a note citation and opens Wi-Fi Sync only. No media or AI model download exercised.');
}finally{await browser.close();}
