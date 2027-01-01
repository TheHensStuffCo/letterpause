'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {readTextString,readLetterFile}=require('../src/main/letter-input');
const {buildGuide}=require('../src/main/guide');
const {buildParts,compact}=require('../src/main/parts');
const {findMarks,MARK_LABELS}=require('../src/main/marks');
const {helpForPart,HARD_WORDS}=require('../src/main/help');
const {makePdf}=require('./helpers/pdf-builder');
const spec=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures','audit-round2-expected.json'),'utf8'));
const TODAY='2026-12-25';
const ROOT=path.join(__dirname,'..');
function read(rel){return fs.readFileSync(path.join(ROOT,rel),'utf8');}
function guideFor(text){return buildGuide(readTextString(text),{today:TODAY});}
function allHelp(guide){return guide.parts.flatMap(p=>p.help.concat(p.moreHelp||[]));}

test('audit2 screens: Letterpause title, intro marks wording, More help, focus and clear hooks',function(){
 assert.equal(require('../src/brand').appName,spec.screens.title);
 const html=read('src/renderer/index.html');
 const app=read('src/renderer/app.js');
 assert.ok(app.includes(spec.screens.introNotice)||html.includes(spec.screens.introNotice));
 assert.ok(html.includes('id="intro-read-button"')&&html.includes('id="intro-stop-button"'));
 assert.ok(html.includes('id="done-read-button"')&&html.includes('id="done-stop-button"'));
 assert.ok(html.includes('id="whole-read-button"')&&html.includes('id="whole-stop-button"'));
 assert.ok(html.includes('id="more-help-button"'));
 assert.match(app,/More help/);
 assert.match(html,/id="part-count"[^>]*>/);
 assert.match(app,/part-count.*focus|focus\(\{ preventScroll: true \}\)[\s\S]*part-count/);
 assert.match(app,/els\['whole-text'\]\.textContent\s*=\s*''/);
 assert.match(read('src/renderer/reader.js'),/clearHighlights/);
 const css=read('src/renderer/styles.css');
 assert.doesNotMatch(css,/\.part-help\s*\{[^}]*overflow-y:\s*auto/);
 assert.match(css,/\.help-item\s*\{[^}]*font-size:\s*24px/);
});

function tempDir(){return fs.mkdtempSync(path.join(os.tmpdir(),'wita-audit2-'));}
async function pdfInput(pdfPages){
 const dir=tempDir();
 try{
  const file=path.join(dir,'letter.pdf');
  fs.writeFileSync(file,makePdf(pdfPages));
  return await readLetterFile(file, { pdfEnabled: true });
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
}

test('audit2 PDF two columns read top to bottom and first screen notice is present',async function(){
 const input=await pdfInput([{columns:{left:['Left column line one.','Left column line two.'],right:['Right column line one.','Right column line two.']}}]);
 assert.equal(input.ok,true);
 const g=buildGuide(input,{today:TODAY});
 assert.equal(g.pdfNotice,spec.pdf.firstScreen);
 assert.ok(!g.warnings.includes(spec.pdf.layoutWarning));
 assert.deepEqual(g.parts.map(p=>p.text),spec.pdf.columnsOrder);
});

test('audit2 PDF filled fields, checkboxes, notes and rotated page appear once',async function(){
 const input=await pdfInput([
  {lines:['Patient form'],formFields:[
   {type:'text',label:'Patient name',value:'Dana Brooks'},
   {type:'checkbox',label:'Agree to terms',checked:true},
   {type:'checkbox',label:'Newsletters',checked:false}
  ],notes:['Please call me Thursday']},
  {lines:['Rotated page line one.','Rotated page line two.'],rotate:90}
 ]);
 assert.equal(input.ok,true);
 const g=buildGuide(input,{today:TODAY});
 const texts=g.parts.map(p=>p.text);
 for(const wanted of spec.pdf.formParts) assert.ok(texts.includes(wanted),'missing form part '+wanted+' in '+texts.join(' | '));
 assert.ok(texts.includes('Patient form'));
 assert.ok(texts.includes('Rotated page line one.'));
 assert.ok(texts.includes('Rotated page line two.'));
 for(const piece of ['Patient form','Dana Brooks','Agree to terms','Newsletters','Please call me Thursday','Rotated page line one.','Rotated page line two.']){
  const joined=compact(texts.join(''));
  const needle=compact(piece);
  let count=0;let at=0;
  while((at=joined.indexOf(needle,at))!==-1){count+=1;at+=needle.length;}
  assert.equal(count,1,'piece appears once: '+piece);
 }
 assert.equal(g.coversLetter,true);
});

test('audit2 PDF unreadable field warns on every part and layout warning text matches',async function(){
 const input=await pdfInput([{lines:['One line.','Two line.'],formFields:[{type:'signature',label:'Signed by',value:'Dana'}]}]);
 assert.equal(input.ok,true);
 const g=buildGuide(input,{today:TODAY});
 assert.ok(g.warnings.some(w=>/filled-in fields or notes.*could not be read/i.test(w)),'unreadable warning: '+g.warnings.join(' | '));
 assert.equal(g.pdfNotice,spec.pdf.firstScreen);
 assert.equal(spec.pdf.layoutWarning,'The order of the words may be wrong. Check your paper letter.');
});
test('audit2 every PDF text piece appears in exactly one part',async function(){
 const files=fs.readdirSync(path.join(__dirname,'fixtures','letters')).filter(n=>n.endsWith('.pdf')).sort();
 const extraInputs=[];
 for(const f of files){const input=await readLetterFile(path.join(__dirname,'fixtures','letters',f));if(input.ok)extraInputs.push({name:f,input});}
 const generated=[
  {lines:['Patient form'],formFields:[{type:'text',label:'Patient name',value:'Dana Brooks'}],notes:['Please call me Thursday']},
  {columns:{left:['Left column line one.','Left column line two.'],right:['Right column line one.','Right column line two.']}},
  {table:{headers:['Date','Description','Amount','Balance'],rows:[['01/01','Rent','900.00','900.00'],['01/02','Late fee','25.00','925.00']]}},
  {lines:['Rotated page line one.','Rotated page line two.'],rotate:90}
 ];
 for(const p of generated)extraInputs.push({name:'generated',input:await pdfInput([p])});
 for(const item of extraInputs){
  assert.equal(item.input.ok,true,item.name);
  const g=buildGuide(item.input,{today:TODAY});
  const joined=g.parts.map(p=>p.text).join('\n');
  const pieces=item.input.pdfTextPieces||[];
  for(const piece of pieces){
   const needle=compact(piece);
   if(!needle)continue;
   const wanted=pieces.filter(x=>compact(x)===needle).length;
   const escaped=piece.split(/\s+/).map(w=>w.replace(/[.*+?^${}()|[\]\\]/g,ch=>'\\'+ch)).join('\\s+');
   const re=new RegExp('(?<![A-Za-z0-9])'+escaped+'(?![A-Za-z0-9])','g');
   const count=(joined.match(re)||[]).length;
   assert.equal(count,wanted,item.name+' piece '+piece);
  }
 }
});
test('audit2 unclear PDF layout adds the exact warning to every part view',async function(){
 const {pageLayoutFromItems}=require('../src/main/pdf-worker');
 const layout=pageLayoutFromItems([
  {str:'Overlapping one',transform:[12,0,0,12,72,720],width:120},
  {str:'Overlapping two',transform:[12,0,0,12,90,720],width:120}
 ]);
 assert.equal(layout.layoutUnclear,true);
 const {buildFromPages}=require('../src/main/letter-input');
 const input=buildFromPages([{pageNumber:1,text:'One line.\nTwo line.',layoutUnclear:true}]);
 const g=buildGuide(input,{today:TODAY});
 assert.ok(g.warnings.includes('The order of the words may be wrong. Check your paper letter.'));
});