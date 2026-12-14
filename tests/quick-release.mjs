import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const url=process.env.SOUP_URL??'http://localhost:4173/';
const browser=await chromium.launch({channel:process.env.SOUP_CHROME??'chrome'});
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const button=name=>page.getByRole('button',{name,exact:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url);await page.getByRole('textbox',{name:'New line'}).fill('Lou birthday 23 December');await button('ADD').click();
 await button('ASK MODE').click();await page.getByRole('textbox',{name:'Question'}).fill('When is Lou birthday?');await button('ASK').click();await page.getByRole('button',{name:'Jump to source: Lou birthday 23 December'}).waitFor({timeout:8000});
 await button('SYNC').click();for(const name of ['CAMERA','MIXED','COLOUR','WI-FI','SOUND']){await button(name).click();assert.equal(await button(name).getAttribute('aria-pressed'),'true');}
 assert.equal(await page.locator('#recovery').isVisible(),false);assert.deepEqual(errors,[]);console.log('PASS: loads, saves, uses a note citation and opens the five Sync tabs. No media or AI model download exercised.');
}finally{await browser.close();}
