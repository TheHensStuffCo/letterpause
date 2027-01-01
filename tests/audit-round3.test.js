'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {readTextString,readLetterFile}=require('../src/main/letter-input');
const {buildGuide}=require('../src/main/guide');
const {buildParts,compact}=require('../src/main/parts');
const {findMarks}=require('../src/main/marks');
const {HARD_WORDS}=require('../src/main/hard-words');
const {wordHelpForText}=require('../src/main/help');
const {endsWithSentenceEnd}=require('../src/main/sentence-text');
const spec=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures','audit-round3-expected.json'),'utf8'));
const ROOT=path.join(__dirname,'..');
function read(rel){return fs.readFileSync(path.join(ROOT,rel),'utf8');}
function helperText(g){return g.parts.flatMap(p=>p.help.concat(p.moreHelp||[]));}
function guideText(text,today){return buildGuide(readTextString(text),{today:today||spec.today});}

test('audit3 PDF is off by one setting and refused with exact words',async function(){
 const features=require('../src/main/features');
 assert.equal(features.PDF_READING_ENABLED,false);
 const input=await readLetterFile(path.join(__dirname,'fixtures','letters','11-two-page-benefits.pdf'));
 assert.equal(input.ok,false);
 assert.equal(input.code,'pdf_disabled');
 assert.equal(input.message,spec.pdf.message);
 assert.ok(fs.existsSync(path.join(ROOT,'src/main/pdf-worker.js')));
 assert.ok(fs.existsSync(path.join(ROOT,'src/main/pdf-process.js')));
 const main=read('src/main/main.js');
 assert.match(main,/PDF_READING_ENABLED/);
 assert.match(main,/extensions:\s*\['txt'\]/);
 assert.ok(!/extensions:\s*\['pdf'/.test(main));
});

test('audit3 screens: More help screen, normal growing notice, duplicate sentence highlight hooks',function(){
 const html=read('src/renderer/index.html');
 const app=read('src/renderer/app.js');
 const css=read('src/renderer/styles.css');
 for(const id of [spec.screens.helpScreen,spec.screens.helpList]) assert.ok(html.includes('id="'+id+'"'),'missing '+id);
 assert.ok(html.includes('>'+spec.screens.backButton+'<'));
 assert.ok(html.includes('>'+spec.screens.moreHelpButton+'<'));
 assert.match(app,/'help-screen'/);
 assert.match(app,/Back to the letter|back-to-letter-button/);
 assert.match(css,/\.intro-notice\s*\{[^}]*font-size:[^}]*var\(--card-font/);
 assert.match(app,/wholeText|whole-text/);
 assert.ok(app.includes('state.guide.parts')&&app.includes('whole'));
});

test('audit3 marks: new request verbs, not words, ref/case/number exclusions, time expressions',function(){
 for(const line of spec.marks.requests){
  if(spec.marks.requestsFalse.includes(line))continue;
  assert.equal(findMarks(line,'sentence').some(m=>m.id==='ask'),true,'request: '+line);
 }
 for(const line of spec.marks.requestsFalse){
  assert.equal(findMarks(line,'sentence').some(m=>m.id==='ask'),false,'not request: '+line);
 }
 for(const line of spec.marks.notTrue){
  assert.equal(findMarks(line,'sentence').some(m=>m.id==='do-not'),true,'not: '+line);
 }
 for(const line of spec.marks.notFalse){
  assert.equal(findMarks(line,'sentence').some(m=>m.id==='do-not'),false,'not false: '+line);
 }
 for(const line of spec.marks.dates){
  assert.equal(findMarks(line,'sentence').some(m=>m.id==='date-time'),true,'date mark: '+line);
 }
});