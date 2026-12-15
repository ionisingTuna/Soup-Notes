import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const b=await chromium.launch({channel:'chrome'}),p=await b.newPage({viewport:{width:390,height:844}});
const btn=n=>p.getByRole('button',{name:n,exact:true});
try{
 await p.goto(process.env.SOUP_URL??'http://localhost:4173/');
 const entries=['Avery birthday: Dec 4','Blair was born on 1990-09-24','Birthday of Casey: 5/7','Drew birthday: the 8th of March'];
 async function ask(q){await p.getByRole('textbox',{name:'Question'}).fill(q);await btn('ASK').click();}
 await ask('show me all birthdays');assert.equal(await p.getByText('NO BIRTHDAY DATES FOUND',{exact:true}).count(),1);
 for(const text of [...entries,'Ellis birthday: need to ask','The party is on 17 November']){await p.getByRole('textbox',{name:'New line'}).fill(text);await btn('ADD').click();}
 await ask('show me all birthdays');assert.equal(await p.getByText('4 BIRTHDAY ENTRIES',{exact:true}).count(),1);assert.equal(await p.locator('.ask-box .source-line').count(),4);
 for(const t of entries)assert.ok(await btn(`Jump to source: ${t}`).isVisible());
 assert.ok(await p.getByText('Day/month order is unclear.',{exact:true}).isVisible());
 await p.screenshot({path:'/downloads/soup-v67-birthday-list.png',fullPage:true});
 await btn(`Jump to source: ${entries[0]}`).click();await btn('BACK TO ANSWER').click();assert.ok(await btn(`Jump to source: ${entries[0]}`).isVisible());
 await ask('When is Avery’s birthday?');assert.equal(await p.locator('.answer-text').innerText(),'Dec 4');assert.equal(await p.locator('.ask-box .source-line').count(),1);
 console.log('PASS all birthdays: empty and multiple dated people, ISO/abbreviated/ordinal/numeric date as recorded, no invented dates, source jump/back and existing single-person lookup.');
}finally{await b.close();}
