'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {readTextString,readLetterFile}=require('../src/main/letter-input');
const {buildGuide}=require('../src/main/guide');
const {buildParts,compact}=require('../src/main/parts');
const {HARD_WORDS}=require('../src/main/hard-words');
const {wordHelpForText}=require('../src/main/help');
const spec=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures','audit-round4-expected.json'),'utf8'));
const ROOT=path.join(__dirname,'..');
function read(rel){return fs.readFileSync(path.join(ROOT,rel),'utf8');}
function guideText(text,today){return buildGuide(readTextString(text),{today:today||spec.today});}
function allHelp(g){return g.parts.flatMap(p=>p.help.concat(p.moreHelp||[]));}

test('audit4 line-break method matches every quoted example',function(){
 for(const c of spec.lines){
  const g=guideText(c.input);
  assert.equal(g.coversLetter,true,c.name);
  assert.deepEqual(g.parts.map(p=>p.text),c.parts,c.name);
 }
});

test('audit4 dates: only four forms with four-digit years 2000 to 2099 get help',function(){
 for(const c of spec.dates){
  const g=guideText(c.text);
  const help=allHelp(g);
  assert.deepEqual(help,c.help,c.name);
  if(typeof c.markDate==='boolean') assert.equal(g.parts.some(p=>p.marks.some(m=>m.id==='date-time')),c.markDate,c.name+' date mark');
 }
 assert.ok(!read('src/main/dates.js').includes('The year is not written.'));
 assert.ok(!read('src/main/help.js').includes('The year is not written.'));
 const before=guideText('Pay by January 5, 2027.','2026-12-26');
 const after=guideText('Pay by January 5, 2027.','2026-12-27');
 assert.deepEqual(allHelp(before),['January 5, 2027 is a Tuesday, in 10 days.']);
 assert.deepEqual(allHelp(after),['January 5, 2027 is a Tuesday, in 9 days.']);
});

test('audit4 word help: only the 35 remaining entries, all saying can mean',function(){
 const words=HARD_WORDS.map(e=>e.word).sort();
 assert.deepEqual(words,spec.words.remaining.slice().sort());
 for(const word of spec.words.removed) assert.ok(!words.includes(word),'removed: '+word);
 for(const entry of HARD_WORDS){
  const lines=wordHelpForText('The '+entry.word+' is here.');
  assert.equal(lines.length,1,entry.word);
  assert.match(lines[0],/ can mean /,entry.word+': '+lines[0]);
  assert.ok(!/ means /.test(lines[0]),entry.word);
 }
 assert.ok(wordHelpForText('A default judgment was entered.').includes(spec.words.defaultJudgment));
});

test('audit4 Be careful detector and screen are gone; trick reminder stays',function(){
 const g=guideText('Buy gift cards today. Read us the code. Do not tell anyone.');
 assert.equal(Object.prototype.hasOwnProperty.call(g,'careful'),false);
 assert.ok(g.parts.every(p=>!Object.prototype.hasOwnProperty.call(p,'careful')));
 const html=read('src/renderer/index.html');
 assert.ok(!html.includes('careful-screen'));
 assert.ok(!html.includes('part-caution'));
 assert.ok(!fs.existsSync(path.join(ROOT,'src/main/careful.js')));
 assert.ok(html.includes(spec.careful.intro));
 const done=html.slice(html.indexOf('done-screen'));
 assert.ok(done.includes(spec.careful.intro));
 assert.ok(!read('README.md').includes('Be careful'));
});

test('audit4 PDF and unsupported messages are true',async function(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wita-a4-'));
 try{
  const other=path.join(dir,'letter.docx');fs.writeFileSync(other,'words','utf8');
  const input=await readLetterFile(other);
  assert.equal(input.ok,false);assert.equal(input.code,'unsupported');assert.equal(input.message,spec.pdf.message);
  const pdf=await readLetterFile(path.join(__dirname,'fixtures','letters','11-two-page-benefits.pdf'));
  assert.equal(pdf.ok,false);assert.equal(pdf.code,'pdf_disabled');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
 const readme=read('README.md');
 assert.ok(!readme.includes('This file is a picture of a letter'));
 assert.ok(!readme.includes('.pdf` with embedded text'));
});

test('audit4 small fixes: one part wording, help read/stop, start over clears help lines',function(){
 const html=read('src/renderer/index.html');
 const app=read('src/renderer/app.js');
 assert.ok(html.includes('id="'+spec.screens.helpReadId+'"'));
 assert.ok(html.includes('id="'+spec.screens.helpStopId+'"'));
 assert.ok(html.includes('>Read it to me<'));
 assert.ok(html.includes('>Stop<'));
 assert.ok(html.includes('>'+spec.screens.backLabel+'<'));
 assert.match(app,/totalParts === 1/);
 assert.ok(app.includes('This letter has '));
 assert.match(app,/els\['help-screen-list'\]\.textContent\s*=\s*''/);
});

test('audit4 hand-marked sentences stay whole when wrapped at every width 24 to 80',function(){
 let versions=0;let cuts=0;
 for(const c of spec.lines){
  for(let width=24;width<=80;width+=1){
   const wrapped=wrapOnlyAtSpaces(c.input,width);
   const parts=buildParts(readTextString(wrapped).rawLines).parts.map(p=>compact(p.text));
   for(const expected of c.parts){
    const needle=compact(expected);
    if(!parts.some(p=>p.includes(needle))){cuts+=1;assert.fail(c.name+' width '+width+' cut '+expected+' in '+parts.join(' | '));}
   }
   versions+=1;
  }
 }
 assert.equal(cuts,0);
 assert.ok(versions>=spec.lines.length*(80-24+1));
});

const RANDOM_SENTENCES=[
 'Please call us at 555-0142 by January 5, 2027.',
 'Ask for Lt. Brown at the front desk.',
 'See pg. 2 and Art. 5 for details.',
 'Bring proof, incl. 2 pay slips, to Rte. 9 office.',
 'Take 1 cap. 2 times a day with food.',
 'Dr. Lee will call you before 5 p.m. on Monday.',
 'Pay $1,204.50 by 1/5/2027 or call Hwy. 7 office.',
 'Bring your insurance card and a photo ID.',
 'Do not turn off your computer during the visit.',
 'Your temp. should stay below 101.5 this week.',
 'Call Ph. 555-0100 or Fax 555-0101 for help.',
 'Meet Drs. Lee and Hall at Dist. 4 office.',
 'See Atty. Smith about Form 4-1-24 before May 1.',
 'The bill was paid.',
 'Next notice comes in 10 days.',
 'It is due.',
 'Call us now.',
 'Take 2 tabs. 3 times a day after meals.',
 'Your appointment is January 5, 2027 at 9:30 a.m.',
 'Do not call before 9. 30 minutes is all we need.',
 'Mail the signed form in the enclosed envelope.',
 'Your case number is AB-1234 and the date is 2027-01-05.'
];
function rng(seed){let v=seed>>>0;return function(){v+=0x6D2B79F5;let t=v;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296;};}
function wrapOnlyAtSpaces(text,width){
 return text.split(/\r?\n/).map(function(line){
  const words=line.split(/ /).filter(Boolean);
  if(!words.length)return '';
  const out=[];let row='';
  for(const word of words){
   if(!row)row=word;
   else if((row+' '+word).length<=width)row+=' '+word;
   else{out.push(row);row=word;}
  }
  if(row)out.push(row);
  return out.join('\n');
 }).join('\n');
}
test('audit4 1,000 random known-sentence letters stay whole at every width 24 to 80',function(){
 const r=rng(20261227);let versions=0;let cuts=0;
 for(let n=0;n<1000;n+=1){
  const count=2+Math.floor(r()*3);const chosen=[];
  for(let i=0;i<count;i+=1)chosen.push(RANDOM_SENTENCES[Math.floor(r()*RANDOM_SENTENCES.length)]);
  const block=chosen.join(' ');
  for(let width=24;width<=80;width+=1){
   const wrapped=wrapOnlyAtSpaces(block,width);
   const parts=buildParts(readTextString(wrapped).rawLines).parts.map(p=>compact(p.text));
   for(const sentence of chosen){
    const needle=compact(sentence);
    if(!parts.some(p=>p.includes(needle))){cuts+=1;assert.fail('random '+n+' width '+width+' cut '+sentence+' in '+parts.join(' | '));}
   }
   versions+=1;
  }
 }
 assert.equal(cuts,0);
 assert.equal(versions,57000);
});