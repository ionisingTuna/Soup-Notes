import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const b=await chromium.launch({channel:'chrome'});
try{
const p=await b.newPage({viewport:{width:390,height:844}});await p.goto('http://localhost:4173/');
const button=name=>p.getByRole('button',{name,exact:true});
assert.equal(await p.getByRole('heading',{name:'ASK YOUR NOTE'}).count(),0);
await p.getByRole('textbox',{name:'New line'}).fill('Lou birthday 23 December');await button('ADD').click();
await button('ASK MODE').click();assert.equal(await button('ASK MODE').getAttribute('aria-pressed'),'true');assert.equal(await p.getByRole('heading',{name:'NOTES',exact:true}).count(),0);
await p.screenshot({path:'/downloads/soup-ask-empty-mobile.png'});
await p.getByRole('textbox',{name:'Question'}).fill('When is Lou birthday?');await button('ASK').click();await p.locator('.answer-text').getByText('23 December',{exact:true}).waitFor();
await p.screenshot({path:'/downloads/soup-ask-answer-mobile.png'});
await button('Jump to source: Lou birthday 23 December').click();await button('BACK TO ANSWER').waitFor();assert.equal(await p.evaluate(()=>document.activeElement.tagName),'LI');
await button('BACK TO ANSWER').click();await p.locator('.answer-text').getByText('23 December',{exact:true}).waitFor();
await button('BACK TO NOTES').click();await button('Lou birthday 23 December').waitFor();
console.log('PASS: dedicated Ask page, fixed active navigation, answer, source jump and return.');
}finally{await b.close();}
